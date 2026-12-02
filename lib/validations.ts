import { TaskPriority, TaskStatus, SubtaskStatus } from "@/types";
import { JsonBody } from "./request";

export type ValidationResult<T> = { isValid: true; data: T } | { isValid: false; error: string };

export type CourseInput = {
  courseCode: string;
  courseName: string;
  lecturer?: string;
  semester: string;
};

export type TaskInput = {
  courseId: string;
  title: string;
  description?: string;
  deadline: string;
  priority?: TaskPriority;
  status?: TaskStatus;
};

export type SubtaskInput = {
  title: string;
  status?: SubtaskStatus;
};

const TASK_PRIORITIES: readonly TaskPriority[] = ["Low", "Medium", "High"];
const TASK_STATUSES: readonly TaskStatus[] = ["Todo", "In Progress", "Done"];
const SUBTASK_STATUSES: readonly SubtaskStatus[] = ["Todo", "Done"];

const MAX_LENGTH = {
  id: 100,
  courseCode: 20,
  courseName: 120,
  lecturer: 120,
  semester: 30,
  taskTitle: 150,
  taskDescription: 2000,
  subtaskTitle: 150,
};

class InputError extends Error {}

function readString(
  body: JsonBody,
  key: string,
  label: string,
  max: number,
  allowEmpty = false
): string | undefined {
  const value = body[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new InputError(`${label} harus berupa teks`);

  const trimmed = value.trim();
  if (!trimmed && !allowEmpty) throw new InputError(`${label} tidak boleh kosong`);
  if (trimmed.length > max) throw new InputError(`${label} maksimal ${max} karakter`);
  return trimmed;
}

function requireString(body: JsonBody, key: string, label: string, max: number): string {
  const value = readString(body, key, label, max);
  if (value === undefined) throw new InputError(`${label} wajib diisi`);
  return value;
}

function readEnum<T extends string>(
  body: JsonBody,
  key: string,
  label: string,
  allowed: readonly T[]
): T | undefined {
  const value = body[key];
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    throw new InputError(`${label} harus salah satu dari: ${allowed.join(", ")}`);
  }
  return value as T;
}

function readDate(body: JsonBody, key: string, label: string): string | undefined {
  const value = readString(body, key, label, 10);
  if (value === undefined) return undefined;

  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const invalid = new InputError(`Format ${label.toLowerCase()} tidak valid (gunakan format YYYY-MM-DD)`);
  if (!match) throw invalid;

  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    throw invalid;
  }
  return value;
}

function run<T>(build: () => T): ValidationResult<T> {
  try {
    return { isValid: true, data: build() };
  } catch (error) {
    if (error instanceof InputError) return { isValid: false, error: error.message };
    throw error;
  }
}

function withoutUndefined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}

export function validateCourseCreate(body: JsonBody): ValidationResult<CourseInput> {
  return run(() => ({
    courseCode: requireString(body, "courseCode", "Kode mata kuliah", MAX_LENGTH.courseCode),
    courseName: requireString(body, "courseName", "Nama mata kuliah", MAX_LENGTH.courseName),
    lecturer: readString(body, "lecturer", "Nama dosen", MAX_LENGTH.lecturer, true),
    semester: requireString(body, "semester", "Semester", MAX_LENGTH.semester),
  }));
}

export function validateCourseUpdate(body: JsonBody): ValidationResult<Partial<CourseInput>> {
  return run(() =>
    withoutUndefined({
      courseCode: readString(body, "courseCode", "Kode mata kuliah", MAX_LENGTH.courseCode),
      courseName: readString(body, "courseName", "Nama mata kuliah", MAX_LENGTH.courseName),
      lecturer: readString(body, "lecturer", "Nama dosen", MAX_LENGTH.lecturer, true),
      semester: readString(body, "semester", "Semester", MAX_LENGTH.semester),
    })
  );
}

export function validateTaskCreate(body: JsonBody): ValidationResult<TaskInput> {
  return run(() => {
    const deadline = readDate(body, "deadline", "Tenggat waktu");
    if (deadline === undefined) throw new InputError("Tenggat waktu wajib diisi");

    return {
      courseId: requireString(body, "courseId", "Mata kuliah", MAX_LENGTH.id),
      title: requireString(body, "title", "Judul tugas", MAX_LENGTH.taskTitle),
      description: readString(body, "description", "Deskripsi tugas", MAX_LENGTH.taskDescription, true),
      deadline,
      priority: readEnum(body, "priority", "Prioritas", TASK_PRIORITIES),
      status: readEnum(body, "status", "Status", TASK_STATUSES),
    };
  });
}

export function validateTaskUpdate(body: JsonBody): ValidationResult<Partial<TaskInput>> {
  return run(() =>
    withoutUndefined({
      courseId: readString(body, "courseId", "Mata kuliah", MAX_LENGTH.id),
      title: readString(body, "title", "Judul tugas", MAX_LENGTH.taskTitle),
      description: readString(body, "description", "Deskripsi tugas", MAX_LENGTH.taskDescription, true),
      deadline: readDate(body, "deadline", "Tenggat waktu"),
      priority: readEnum(body, "priority", "Prioritas", TASK_PRIORITIES),
      status: readEnum(body, "status", "Status", TASK_STATUSES),
    })
  );
}

export function validateSubtaskCreate(body: JsonBody): ValidationResult<SubtaskInput> {
  return run(() => ({
    title: requireString(body, "title", "Judul subtugas", MAX_LENGTH.subtaskTitle),
    status: readEnum(body, "status", "Status subtugas", SUBTASK_STATUSES),
  }));
}

export function validateSubtaskUpdate(body: JsonBody): ValidationResult<Partial<SubtaskInput>> {
  return run(() =>
    withoutUndefined({
      title: readString(body, "title", "Judul subtugas", MAX_LENGTH.subtaskTitle),
      status: readEnum(body, "status", "Status subtugas", SUBTASK_STATUSES),
    })
  );
}
