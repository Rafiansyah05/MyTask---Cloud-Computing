import { store } from "@/lib/store";
import { validateCourseUpdate } from "@/lib/validations";
import { readJsonBody } from "@/lib/request";
import { successResponse, errorResponse, serverError } from "@/lib/api-response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: RouteContext) {
  try {
    const { id } = await params;
    const course = await store.getCourseById(id);
    if (!course) {
      return errorResponse("Mata kuliah tidak ditemukan", 404);
    }

    return successResponse(course, "Detail mata kuliah berhasil diambil");
  } catch (error) {
    return serverError(error);
  }
}

export async function PUT(request: Request, { params }: RouteContext) {
  try {
    const { id } = await params;
    const parsed = await readJsonBody(request);
    if (!parsed.ok) return parsed.response;

    const validation = validateCourseUpdate(parsed.body);
    if (!validation.isValid) {
      return errorResponse(validation.error, 400);
    }

    const result = await store.updateCourse(id, validation.data);
    if (!result.success) {
      return errorResponse(result.error || "Gagal memperbarui mata kuliah", result.status);
    }

    return successResponse(result.data, "Mata kuliah berhasil diperbarui", 200);
  } catch (error) {
    return serverError(error);
  }
}

export async function DELETE(_request: Request, { params }: RouteContext) {
  try {
    const { id } = await params;
    const result = await store.deleteCourse(id);
    if (!result.success) {
      return errorResponse(result.error || "Gagal menghapus mata kuliah", result.status);
    }

    return successResponse(null, "Mata kuliah berhasil dihapus", 200);
  } catch (error) {
    return serverError(error);
  }
}
