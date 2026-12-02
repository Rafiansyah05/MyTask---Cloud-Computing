import { store } from "@/lib/store";
import { validateTaskUpdate } from "@/lib/validations";
import { readJsonBody } from "@/lib/request";
import { successResponse, errorResponse, serverError } from "@/lib/api-response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: RouteContext) {
  try {
    const { id } = await params;
    const task = await store.getTaskById(id);
    if (!task) {
      return errorResponse("Tugas tidak ditemukan", 404);
    }

    return successResponse(task, "Detail tugas berhasil diambil");
  } catch (error) {
    return serverError(error);
  }
}

export async function PUT(request: Request, { params }: RouteContext) {
  try {
    const { id } = await params;
    const parsed = await readJsonBody(request);
    if (!parsed.ok) return parsed.response;

    const validation = validateTaskUpdate(parsed.body);
    if (!validation.isValid) {
      return errorResponse(validation.error, 400);
    }

    const result = await store.updateTask(id, validation.data);
    if (!result.success) {
      return errorResponse(result.error || "Gagal memperbarui tugas", result.status);
    }

    return successResponse(result.data, "Tugas berhasil diperbarui", 200);
  } catch (error) {
    return serverError(error);
  }
}

export async function DELETE(_request: Request, { params }: RouteContext) {
  try {
    const { id } = await params;
    const result = await store.deleteTask(id);
    if (!result.success) {
      return errorResponse(result.error || "Gagal menghapus tugas", result.status);
    }

    return successResponse(null, "Tugas dan seluruh subtugas terkait berhasil dihapus", 200);
  } catch (error) {
    return serverError(error);
  }
}
