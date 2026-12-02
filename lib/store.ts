import crypto from "crypto";
import { Course, Task, Subtask, TaskWithDetails, DashboardSummary, UpcomingDeadlineTask, TaskPriority, TaskStatus, SubtaskStatus } from "@/types";
import { initialCourses, initialTasks, initialSubtasks } from "./seed";
import { createStorage, Database, DataStorage } from "./storage";

type Result<T = undefined> = {
  success: boolean;
  data?: T;
  error?: string;
  status: number;
};

const MS_PER_DAY = 1000 * 60 * 60 * 24;

function toLocalMidnight(isoDate: string): number {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(year, month - 1, day).getTime();
}

function findCourseByCode(database: Database, code: string): Course | undefined {
  const cleanCode = code.trim().toLowerCase();
  return database.courses.find((c) => c.courseCode.trim().toLowerCase() === cleanCode);
}

function summarizeSubtasks(database: Database, taskId: string) {
  const subtasks = database.subtasks.filter((s) => s.taskId === taskId);
  const totalSubtasks = subtasks.length;
  const completedSubtasks = subtasks.filter((s) => s.status === "Done").length;
  const progressPercentage =
    totalSubtasks > 0 ? Math.round((completedSubtasks / totalSubtasks) * 100) : null;

  return { subtasks, totalSubtasks, completedSubtasks, progressPercentage };
}

function enrichTask(database: Database, task: Task): TaskWithDetails {
  const course = database.courses.find((c) => c.id === task.courseId);
  const { subtasks, totalSubtasks, completedSubtasks, progressPercentage } = summarizeSubtasks(database, task.id);

  return {
    ...task,
    course: course ? { ...course } : undefined,
    subtasks: subtasks.map((s) => ({ ...s })),
    totalSubtasks,
    completedSubtasks,
    progressPercentage,
  };
}

function buildUpcomingDeadlines(database: Database): UpcomingDeadlineTask[] {
  const today = new Date();
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();

  return database.tasks
    .filter((t) => t.status !== "Done")
    .map((t) => {
      const course = database.courses.find((c) => c.id === t.courseId);
      const daysRemaining = Math.round((toLocalMidnight(t.deadline) - startOfToday) / MS_PER_DAY);

      return {
        ...t,
        courseName: course ? course.courseName : "Tidak diketahui",
        courseCode: course ? course.courseCode : "-",
        isOverdue: daysRemaining < 0,
        isDueSoon: daysRemaining >= 0 && daysRemaining <= 3,
        daysRemaining,
      };
    })
    .sort((a, b) => toLocalMidnight(a.deadline) - toLocalMidnight(b.deadline));
}

class DataStore {
  private readonly storage: DataStorage;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(storage: DataStorage) {
    this.storage = storage;
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async load(): Promise<Database> {
    const saved = await this.storage.load();
    if (saved) return saved;

    const seeded: Database = {
      courses: structuredClone(initialCourses),
      tasks: structuredClone(initialTasks),
      subtasks: structuredClone(initialSubtasks),
    };
    await this.storage.save(seeded);
    return seeded;
  }

  private read<T>(query: (database: Database) => T): Promise<T> {
    return this.enqueue(async () => query(await this.load()));
  }

  private mutate<T extends { success: boolean }>(change: (database: Database) => T): Promise<T> {
    return this.enqueue(async () => {
      const database = await this.load();
      const result = change(database);
      if (result.success) await this.storage.save(database);
      return result;
    });
  }

  public getCourses(): Promise<Course[]> {
    return this.read((db) => [...db.courses].sort((a, b) => a.courseCode.localeCompare(b.courseCode)));
  }

  public getCourseById(id: string): Promise<Course | null> {
    return this.read((db) => {
      const course = db.courses.find((c) => c.id === id);
      return course ? { ...course } : null;
    });
  }

  public createCourse(payload: {
    courseCode: string;
    courseName: string;
    lecturer?: string;
    semester: string;
  }): Promise<Result<Course>> {
    return this.mutate((db): Result<Course> => {
      const trimmedCode = payload.courseCode.trim();
      if (findCourseByCode(db, trimmedCode)) {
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

      db.courses.push(newCourse);
      return { success: true, data: { ...newCourse }, status: 201 };
    });
  }

  public updateCourse(
    id: string,
    payload: {
      courseCode?: string;
      courseName?: string;
      lecturer?: string;
      semester?: string;
    }
  ): Promise<Result<Course>> {
    return this.mutate((db): Result<Course> => {
      const index = db.courses.findIndex((c) => c.id === id);
      if (index === -1) {
        return { success: false, error: "Mata kuliah tidak ditemukan", status: 404 };
      }

      if (payload.courseCode) {
        const trimmedCode = payload.courseCode.trim();
        const existing = findCourseByCode(db, trimmedCode);
        if (existing && existing.id !== id) {
          return {
            success: false,
            error: `Kode mata kuliah "${trimmedCode}" sudah digunakan oleh mata kuliah lain.`,
            status: 409,
          };
        }
      }

      const current = db.courses[index];
      const updated: Course = {
        ...current,
        courseCode: payload.courseCode ? payload.courseCode.trim().toUpperCase() : current.courseCode,
        courseName: payload.courseName !== undefined ? payload.courseName.trim() : current.courseName,
        lecturer: payload.lecturer !== undefined ? payload.lecturer.trim() : current.lecturer,
        semester: payload.semester !== undefined ? payload.semester.trim() : current.semester,
        updatedAt: new Date().toISOString(),
      };

      db.courses[index] = updated;
      return { success: true, data: { ...updated }, status: 200 };
    });
  }

  public deleteCourse(id: string): Promise<Result> {
    return this.mutate((db): Result => {
      if (!db.courses.some((c) => c.id === id)) {
        return { success: false, error: "Mata kuliah tidak ditemukan", status: 404 };
      }

      if (db.tasks.some((t) => t.courseId === id)) {
        return {
          success: false,
          error: "Mata kuliah tidak dapat dihapus karena masih memiliki tugas terkait. Hapus atau pindahkan tugas terlebih dahulu.",
          status: 409,
        };
      }

      db.courses = db.courses.filter((c) => c.id !== id);
      return { success: true, status: 200 };
    });
  }

  public getTasks(filters?: { courseId?: string; status?: string; priority?: string }): Promise<TaskWithDetails[]> {
    return this.read((db) => {
      let result = [...db.tasks];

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
        .map((t) => enrichTask(db, t))
        .sort((a, b) => toLocalMidnight(a.deadline) - toLocalMidnight(b.deadline));
    });
  }

  public getTaskById(id: string): Promise<TaskWithDetails | null> {
    return this.read((db) => {
      const task = db.tasks.find((t) => t.id === id);
      return task ? enrichTask(db, task) : null;
    });
  }

  public createTask(payload: {
    courseId: string;
    title: string;
    description?: string;
    deadline: string;
    priority?: TaskPriority;
    status?: TaskStatus;
  }): Promise<Result<TaskWithDetails>> {
    return this.mutate((db): Result<TaskWithDetails> => {
      if (!db.courses.some((c) => c.id === payload.courseId)) {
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

      db.tasks.push(newTask);
      return { success: true, data: enrichTask(db, newTask), status: 201 };
    });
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
  ): Promise<Result<TaskWithDetails>> {
    return this.mutate((db): Result<TaskWithDetails> => {
      const index = db.tasks.findIndex((t) => t.id === id);
      if (index === -1) {
        return { success: false, error: "Tugas tidak ditemukan", status: 404 };
      }

      if (payload.courseId && !db.courses.some((c) => c.id === payload.courseId)) {
        return { success: false, error: "Mata kuliah terkait tidak ditemukan", status: 400 };
      }

      const current = db.tasks[index];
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

      db.tasks[index] = updated;
      return { success: true, data: enrichTask(db, updated), status: 200 };
    });
  }

  public deleteTask(id: string): Promise<Result> {
    return this.mutate((db): Result => {
      const index = db.tasks.findIndex((t) => t.id === id);
      if (index === -1) {
        return { success: false, error: "Tugas tidak ditemukan", status: 404 };
      }

      db.subtasks = db.subtasks.filter((s) => s.taskId !== id);
      db.tasks.splice(index, 1);
      return { success: true, status: 200 };
    });
  }

  public getSubtasksByTaskId(taskId: string): Promise<Subtask[]> {
    return this.read((db) =>
      db.subtasks
        .filter((s) => s.taskId === taskId)
        .map((s) => ({ ...s }))
        .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
    );
  }

  public createSubtask(
    taskId: string,
    payload: {
      title: string;
      status?: SubtaskStatus;
    }
  ): Promise<Result<Subtask>> {
    return this.mutate((db): Result<Subtask> => {
      if (!db.tasks.some((t) => t.id === taskId)) {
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

      db.subtasks.push(newSubtask);
      return { success: true, data: { ...newSubtask }, status: 201 };
    });
  }

  public updateSubtask(
    id: string,
    payload: {
      title?: string;
      status?: SubtaskStatus;
    }
  ): Promise<Result<Subtask>> {
    return this.mutate((db): Result<Subtask> => {
      const index = db.subtasks.findIndex((s) => s.id === id);
      if (index === -1) {
        return { success: false, error: "Subtugas tidak ditemukan", status: 404 };
      }

      const current = db.subtasks[index];
      const updated: Subtask = {
        ...current,
        title: payload.title !== undefined ? payload.title.trim() : current.title,
        status: payload.status || current.status,
        updatedAt: new Date().toISOString(),
      };

      db.subtasks[index] = updated;
      return { success: true, data: { ...updated }, status: 200 };
    });
  }

  public deleteSubtask(id: string): Promise<Result> {
    return this.mutate((db): Result => {
      const index = db.subtasks.findIndex((s) => s.id === id);
      if (index === -1) {
        return { success: false, error: "Subtugas tidak ditemukan", status: 404 };
      }

      db.subtasks.splice(index, 1);
      return { success: true, status: 200 };
    });
  }

  public getDashboardSummary(): Promise<DashboardSummary> {
    return this.read((db) => {
      const totalTasks = db.tasks.length;
      const completedTasks = db.tasks.filter((t) => t.status === "Done").length;

      const taskProgressList = db.tasks.map((task) => {
        const course = db.courses.find((c) => c.id === task.courseId);
        const { totalSubtasks, completedSubtasks, progressPercentage } = summarizeSubtasks(db, task.id);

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
        totalCourses: db.courses.length,
        totalTasks,
        pendingTasks: totalTasks - completedTasks,
        completedTasks,
        upcomingDeadlines: buildUpcomingDeadlines(db),
        taskProgressList,
      };
    });
  }
}

const globalForStore = globalThis as unknown as { dataStore?: DataStore };

export const store = globalForStore.dataStore ?? new DataStore(createStorage());

globalForStore.dataStore = store;
