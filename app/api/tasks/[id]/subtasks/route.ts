import { store } from "@/lib/store";
import { validateSubtaskCreate } from "@/lib/validations";
import { readJsonBody } from "@/lib/request";
import { successResponse, errorResponse, serverError } from "@/lib/api-response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: RouteContext) {
  try {
    const { id: taskId } = await params;
    if (!(await store.getTaskById(taskId))) {
      return errorResponse("Tugas induk tidak ditemukan", 404);
    }

    return successResponse(await store.getSubtasksByTaskId(taskId), "Daftar subtugas berhasil diambil");
  } catch (error) {
    return serverError(error);
  }
}

export async function POST(request: Request, { params }: RouteContext) {
  try {
    const { id: taskId } = await params;
    const parsed = await readJsonBody(request);
    if (!parsed.ok) return parsed.response;

    const validation = validateSubtaskCreate(parsed.body);
    if (!validation.isValid) {
      return errorResponse(validation.error, 400);
    }

    const result = await store.createSubtask(taskId, validation.data);
    if (!result.success) {
      return errorResponse(result.error || "Gagal menambahkan subtugas", result.status);
    }

    return successResponse(result.data, "Subtugas berhasil ditambahkan", 201);
  } catch (error) {
    return serverError(error);
  }
}
