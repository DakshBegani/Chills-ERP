import { NextRequest } from "next/server";
import { jsonData, jsonError } from "@/lib/api-response";
import { changeOwnPassword } from "@/lib/auth/accounts";
import { requireSession } from "@/lib/auth/guard";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const user = await requireSession(request);
    const body = (await request.json().catch(() => ({}))) as {
      currentPassword?: string;
      newPassword?: string;
    };

    await changeOwnPassword(user.accountId, body.currentPassword ?? "", body.newPassword ?? "");
    return jsonData({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
