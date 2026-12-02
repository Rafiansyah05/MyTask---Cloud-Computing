import { store } from "@/lib/store";
import { validateTaskCreate } from "@/lib/validations";
import { readJsonBody } from "@/lib/request";
import { successResponse, errorResponse, serverError } from "@/lib/api-response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const courseId = searchParams.get("courseId") || undefined;
    const status = searchParams.get("status") || undefined;
    const priority = searchParams.get("priority") || undefined;

    const tasks = await store.getTasks({ courseId, status, priority });
    return successResponse(tasks, "Daftar tugas berhasil diambil");
  } catch (error) {
    return serverError(error);
  }
}

export async function POST(request: Request) {
  try {
    const parsed = await readJsonBody(request);
    if (!parsed.ok) return parsed.response;

    const validation = validateTaskCreate(parsed.body);
    if (!validation.isValid) {
      return errorResponse(validation.error, 400);
    }

    const result = await store.createTask(validation.data);
    if (!result.success) {
      return errorResponse(result.error || "Gagal menambahkan tugas", result.status);
    }

    return successResponse(result.data, "Tugas berhasil ditambahkan", 201);
  } catch (error) {
    return serverError(error);
  }
}
