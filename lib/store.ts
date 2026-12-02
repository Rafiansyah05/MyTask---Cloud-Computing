import fs from "fs";
import path from "path";
import crypto from "crypto";
import { Course, Task, Subtask, TaskWithDetails, DashboardSummary, UpcomingDeadlineTask, TaskPriority, TaskStatus, SubtaskStatus } from "@/types";
import { initialCourses, initialTasks, initialSubtasks } from "./seed";

const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(process.cwd(), "data");
const DATA_FILE = path.join(DATA_DIR, "mytask.json");

type Database = {
  courses: Course[];
  tasks: Task[];
  subtasks: Subtask[];
};

type Result<T = undefined> = {
  success: boolean;
  data?: T;
  error?: string;
  status?: number;
};

function isDatabase(value: unknown): value is Database {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return Array.isArray(candidate.courses) && Array.isArray(candidate.tasks) && Array.isArray(candidate.subtasks);
}

function readDatabaseFile(): Database | null {
  if (!fs.existsSync(DATA_FILE)) return null;
  const parsed: unknown = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
  if (!isDatabase(parsed)) {
    throw new Error(`Format data tidak valid: ${DATA_FILE}`);
  }
  return parsed;
}

function toLocalMidnight(isoDate: string): number {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(year, month - 1, day).getTime();
}

class JsonStore {
  private courses: Course[] = [];
  private tasks: Task[] = [];
  private subtasks: Subtask[] = [];

  constructor() {
    const saved = readDatabaseFile();
    if (saved) {
      this.courses = saved.courses;
      this.tasks = saved.tasks;
      this.subtasks = saved.subtasks;
    } else {
      this.courses = structuredClone(initialCourses);
      this.tasks = structuredClone(initialTasks);
      this.subtasks = structuredClone(initialSubtasks);
      this.persist();
    }
  }

  private persist(): void {
    const payload: Database = {
      courses: this.courses,
      tasks: this.tasks,
      subtasks: this.subtasks,
    };

    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tempFile = `${DATA_FILE}.tmp`;
      fs.writeFileSync(tempFile, JSON.stringify(payload, null, 2), "utf8");
      fs.renameSync(tempFile, DATA_FILE);
    } catch (error) {
      console.error(`Gagal menyimpan data ke ${DATA_FILE}. Perubahan hanya tersimpan di memori.`, error);
    }
  }

  public getCourses(): Course[] {
    return [...this.courses].sort((a, b) => a.courseCode.localeCompare(b.courseCode));
  }

  public getCourseById(id: string): Course | null {
    const course = this.courses.find((c) => c.id === id);
    return course ? { ...course } : null;
  }

  public getCourseByCode(code: string): Course | null {
    const cleanCode = code.trim().toLowerCase();
    const course = this.courses.find((c) => c.courseCode.trim().toLowerCase() === cleanCode);
    return course ? { ...course } : null;
  }

  public createCourse(payload: {
    courseCode: string;
    courseName: string;
    lecturer?: string;
    semester: string;
  }): Result<Course> & { status: number } {
    const trimmedCode = payload.courseCode.trim();
    if (this.getCourseByCode(trimmedCode)) {
      return {
        success: false,
        error: `Kode mata kuliah "${trimmedCode}" sudah terdaftar. Gunakan kode yang unik.`,
        status: 409,
      };
    }

    const now = new Date().toISOString();
    const newCourse: Course = {
      id: `course-${crypto.randomUUID()}`,
      courseCode: trimmedCode.toUpperCase(),
      courseName: payload.courseName.trim(),
      lecturer: payload.lecturer ? payload.lecturer.trim() : "",
      semester: payload.semester.trim(),
      createdAt: now,
      updatedAt: now,
    };

    this.courses.push(newCourse);
    this.persist();
    return { success: true, data: { ...newCourse }, status: 201 };
  }

  public updateCourse(
    id: string,
    payload: {
      courseCode?: string;
      courseName?: string;
      lecturer?: string;
      semester?: string;
    }
  ): Result<Course> & { status: number } {
    const index = this.courses.findIndex((c) => c.id === id);
    if (index === -1) {
      return { success: false, error: "Mata kuliah tidak ditemukan", status: 404 };
    }

    if (payload.courseCode) {
      const trimmedCode = payload.courseCode.trim();
      const existing = this.getCourseByCode(trimmedCode);
      if (existing && existing.id !== id) {
        return {
          success: false,
          error: `Kode mata kuliah "${trimmedCode}" sudah digunakan oleh mata kuliah lain.`,
          status: 409,
        };
      }
    }

    const current = this.courses[index];
    const updated: Course = {
      ...current,
      courseCode: payload.courseCode ? payload.courseCode.trim().toUpperCase() : current.courseCode,
      courseName: payload.courseName !== undefined ? payload.courseName.trim() : current.courseName,
      lecturer: payload.lecturer !== undefined ? payload.lecturer.trim() : current.lecturer,
      semester: payload.semester !== undefined ? payload.semester.trim() : current.semester,
      updatedAt: new Date().toISOString(),
    };

    this.courses[index] = updated;
    this.persist();
    return { success: true, data: { ...updated }, status: 200 };
  }

  public deleteCourse(id: string): Result & { status: number } {
    const course = this.getCourseById(id);
    if (!course) {
      return { success: false, error: "Mata kuliah tidak ditemukan", status: 404 };
    }

    const hasTasks = this.tasks.some((t) => t.courseId === id);
    if (hasTasks) {
      return {
        success: false,
        error: "Mata kuliah tidak dapat dihapus karena masih memiliki tugas terkait. Hapus atau pindahkan tugas terlebih dahulu.",
        status: 409,
      };
    }

    this.courses = this.courses.filter((c) => c.id !== id);
    this.persist();
    return { success: true, status: 200 };
  }

  public getTasks(filters?: { courseId?: string; status?: string; priority?: string }): TaskWithDetails[] {
    let result = [...this.tasks];

    if (filters?.courseId) {
      result = result.filter((t) => t.courseId === filters.courseId);
    }
    if (filters?.status) {
      result = result.filter((t) => t.status === filters.status);
    }
    if (filters?.priority) {
      result = result.filter((t) => t.priority === filters.priority);
    }

    return result
      .map((t) => this.enrichTask(t))
      .sort((a, b) => toLocalMidnight(a.deadline) - toLocalMidnight(b.deadline));
  }

  public getTaskById(id: string): TaskWithDetails | null {
    const task = this.tasks.find((t) => t.id === id);
    if (!task) return null;
    return this.enrichTask(task);
  }

  public createTask(payload: {
    courseId: string;
    title: string;
    description?: string;
    deadline: string;
    priority?: TaskPriority;
    status?: TaskStatus;
  }): Result<TaskWithDetails> & { status: number } {
    const course = this.getCourseById(payload.courseId);
    if (!course) {
      return { success: false, error: "Mata kuliah terkait tidak ditemukan", status: 400 };
    }

    const now = new Date().toISOString();
    const newTask: Task = {
      id: `task-${crypto.randomUUID()}`,
      courseId: payload.courseId,
      title: payload.title.trim(),
      description: payload.description ? payload.description.trim() : "",
      deadline: payload.deadline.trim(),
      priority: payload.priority || "Medium",
      status: payload.status || "Todo",
      createdAt: now,
      updatedAt: now,
    };

    this.tasks.push(newTask);
    this.persist();
    return { success: true, data: this.enrichTask(newTask), status: 201 };
  }

  public updateTask(
    id: string,
    payload: {
      courseId?: string;
      title?: string;
      description?: string;
      deadline?: string;
      priority?: TaskPriority;
      status?: TaskStatus;
    }
  ): Result<TaskWithDetails> & { status: number } {
    const index = this.tasks.findIndex((t) => t.id === id);
    if (index === -1) {
      return { success: false, error: "Tugas tidak ditemukan", status: 404 };
    }

    if (payload.courseId) {
      const course = this.getCourseById(payload.courseId);
      if (!course) {
        return { success: false, error: "Mata kuliah terkait tidak ditemukan", status: 400 };
      }
    }

    const current = this.tasks[index];
    const updated: Task = {
      ...current,
      courseId: payload.courseId || current.courseId,
      title: payload.title !== undefined ? payload.title.trim() : current.title,
      description: payload.description !== undefined ? payload.description.trim() : current.description,
      deadline: payload.deadline !== undefined ? payload.deadline.trim() : current.deadline,
      priority: payload.priority || current.priority,
      status: payload.status || current.status,
      updatedAt: new Date().toISOString(),
    };

    this.tasks[index] = updated;
    this.persist();
    return { success: true, data: this.enrichTask(updated), status: 200 };
  }

  public deleteTask(id: string): Result & { status: number } {
    const index = this.tasks.findIndex((t) => t.id === id);
    if (index === -1) {
      return { success: false, error: "Tugas tidak ditemukan", status: 404 };
    }

    this.subtasks = this.subtasks.filter((s) => s.taskId !== id);
    this.tasks.splice(index, 1);
    this.persist();
    return { success: true, status: 200 };
  }

  public getSubtasksByTaskId(taskId: string): Subtask[] {
    return this.subtasks
      .filter((s) => s.taskId === taskId)
      .map((s) => ({ ...s }))
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  }

  public getSubtaskById(id: string): Subtask | null {
    const subtask = this.subtasks.find((s) => s.id === id);
    return subtask ? { ...subtask } : null;
  }

  public createSubtask(
    taskId: string,
    payload: {
      title: string;
      status?: SubtaskStatus;
    }
  ): Result<Subtask> & { status: number } {
    const task = this.tasks.find((t) => t.id === taskId);
    if (!task) {
      return { success: false, error: "Tugas induk tidak ditemukan", status: 404 };
    }

    const now = new Date().toISOString();
    const newSubtask: Subtask = {
      id: `subtask-${crypto.randomUUID()}`,
      taskId,
      title: payload.title.trim(),
      status: payload.status || "Todo",
      createdAt: now,
      updatedAt: now,
    };

    this.subtasks.push(newSubtask);
    this.persist();
    return { success: true, data: { ...newSubtask }, status: 201 };
  }

  public updateSubtask(
    id: string,
    payload: {
      title?: string;
      status?: SubtaskStatus;
    }
  ): Result<Subtask> & { status: number } {
    const index = this.subtasks.findIndex((s) => s.id === id);
    if (index === -1) {
      return { success: false, error: "Subtugas tidak ditemukan", status: 404 };
    }

    const current = this.subtasks[index];
    const updated: Subtask = {
      ...current,
      title: payload.title !== undefined ? payload.title.trim() : current.title,
      status: payload.status || current.status,
      updatedAt: new Date().toISOString(),
    };

    this.subtasks[index] = updated;
    this.persist();
    return { success: true, data: { ...updated }, status: 200 };
  }

  public deleteSubtask(id: string): Result & { status: number } {
    const index = this.subtasks.findIndex((s) => s.id === id);
    if (index === -1) {
      return { success: false, error: "Subtugas tidak ditemukan", status: 404 };
    }

    this.subtasks.splice(index, 1);
    this.persist();
    return { success: true, status: 200 };
  }

  public getDashboardSummary(): DashboardSummary {
    const totalCourses = this.courses.length;
    const totalTasks = this.tasks.length;
    const completedTasks = this.tasks.filter((t) => t.status === "Done").length;
    const pendingTasks = totalTasks - completedTasks;

    const upcomingDeadlines = this.getUpcomingDeadlines();

    const taskProgressList = this.tasks.map((task) => {
      const course = this.courses.find((c) => c.id === task.courseId);
      const subtasks = this.subtasks.filter((s) => s.taskId === task.id);
      const totalSubtasks = subtasks.length;
      const completedSubtasks = subtasks.filter((s) => s.status === "Done").length;
      const progressPercentage =
        totalSubtasks > 0 ? Math.round((completedSubtasks / totalSubtasks) * 100) : null;

      return {
        id: task.id,
        title: task.title,
        courseCode: course ? course.courseCode : "-",
        status: task.status,
        totalSubtasks,
        completedSubtasks,
        progressPercentage,
      };
    });

    return {
      totalCourses,
      totalTasks,
      pendingTasks,
      completedTasks,
      upcomingDeadlines,
      taskProgressList,
    };
  }

  public getUpcomingDeadlines(): UpcomingDeadlineTask[] {
    const today = new Date();
    const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();

    const pendingTasks = this.tasks.filter((t) => t.status !== "Done");

    return pendingTasks
      .map((t) => {
        const course = this.courses.find((c) => c.id === t.courseId);
        const diffTime = toLocalMidnight(t.deadline) - startOfToday;
        const daysRemaining = Math.round(diffTime / (1000 * 60 * 60 * 24));

        const isOverdue = daysRemaining < 0;
        const isDueSoon = daysRemaining >= 0 && daysRemaining <= 3;

        return {
          ...t,
          courseName: course ? course.courseName : "Tidak diketahui",
          courseCode: course ? course.courseCode : "-",
          isOverdue,
          isDueSoon,
          daysRemaining,
        };
      })
      .sort((a, b) => toLocalMidnight(a.deadline) - toLocalMidnight(b.deadline));
  }

  private enrichTask(task: Task): TaskWithDetails {
    const course = this.courses.find((c) => c.id === task.courseId);
    const subtasks = this.subtasks.filter((s) => s.taskId === task.id);
    const totalSubtasks = subtasks.length;
    const completedSubtasks = subtasks.filter((s) => s.status === "Done").length;
    const progressPercentage =
      totalSubtasks > 0 ? Math.round((completedSubtasks / totalSubtasks) * 100) : null;

    return {
      ...task,
      course: course ? { ...course } : undefined,
      subtasks: subtasks.map((s) => ({ ...s })),
      totalSubtasks,
      completedSubtasks,
      progressPercentage,
    };
  }
}

const globalForStore = globalThis as unknown as { jsonStore?: JsonStore };

export const store = globalForStore.jsonStore ?? new JsonStore();

if (process.env.NODE_ENV !== "production") {
  globalForStore.jsonStore = store;
}
