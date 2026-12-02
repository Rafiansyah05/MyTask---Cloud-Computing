import { store } from "@/lib/store";
import { successResponse, serverError } from "@/lib/api-response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return successResponse(await store.getDashboardSummary(), "Data ringkasan dashboard berhasil dimuat");
  } catch (error) {
    return serverError(error);
  }
}
