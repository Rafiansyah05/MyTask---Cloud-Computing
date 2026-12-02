import { errorResponse } from "./api-response";

export type JsonBody = Record<string, unknown>;

export type JsonBodyResult = { ok: true; body: JsonBody } | { ok: false; response: Response };

export async function readJsonBody(request: Request): Promise<JsonBodyResult> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return { ok: false, response: errorResponse("Content-Type harus application/json", 415) };
  }

  try {
    const parsed: unknown = await request.json();
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return { ok: false, response: errorResponse("Payload data tidak valid", 400) };
    }
    return { ok: true, body: parsed as JsonBody };
  } catch {
    return { ok: false, response: errorResponse("Body request bukan JSON yang valid", 400) };
  }
}
