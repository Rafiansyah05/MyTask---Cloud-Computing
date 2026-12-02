import { store } from "@/lib/store";
import { validateCourseCreate } from "@/lib/validations";
import { readJsonBody } from "@/lib/request";
import { successResponse, errorResponse, serverError } from "@/lib/api-response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return successResponse(await store.getCourses(), "Daftar mata kuliah berhasil diambil");
  } catch (error) {
    return serverError(error);
  }
}

export async function POST(request: Request) {
  try {
    const parsed = await readJsonBody(request);
    if (!parsed.ok) return parsed.response;

    const validation = validateCourseCreate(parsed.body);
    if (!validation.isValid) {
      return errorResponse(validation.error, 400);
    }

    const result = await store.createCourse(validation.data);
    if (!result.success) {
      return errorResponse(result.error || "Gagal menambahkan mata kuliah", result.status);
    }

    return successResponse(result.data, "Mata kuliah berhasil ditambahkan", 201);
  } catch (error) {
    return serverError(error);
  }
}
