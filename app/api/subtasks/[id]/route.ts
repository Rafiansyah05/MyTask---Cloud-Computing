import { store } from "@/lib/store";
import { validateSubtaskUpdate } from "@/lib/validations";
import { readJsonBody } from "@/lib/request";
import { successResponse, errorResponse, serverError } from "@/lib/api-response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: RouteContext) {
  try {
    const { id } = await params;
    const parsed = await readJsonBody(request);
    if (!parsed.ok) return parsed.response;

    const validation = validateSubtaskUpdate(parsed.body);
    if (!validation.isValid) {
      return errorResponse(validation.error, 400);
    }

    const result = await store.updateSubtask(id, validation.data);
    if (!result.success) {
      return errorResponse(result.error || "Gagal memperbarui subtugas", result.status);
    }

    return successResponse(result.data, "Subtugas berhasil diperbarui", 200);
  } catch (error) {
    return serverError(error);
  }
}

export async function DELETE(_request: Request, { params }: RouteContext) {
  try {
    const { id } = await params;
    const result = await store.deleteSubtask(id);
    if (!result.success) {
      return errorResponse(result.error || "Gagal menghapus subtugas", result.status);
    }

    return successResponse(null, "Subtugas berhasil dihapus", 200);
  } catch (error) {
    return serverError(error);
  }
}
