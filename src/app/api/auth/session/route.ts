import { NextRequest } from "next/server";
import { jsonData, jsonError } from "@/lib/api-response";
import { permissionsFor, type RoleCode } from "@/lib/access-control";
import { getSessionUserFromRequest } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

/** The client never decides its own role — it asks the server who it is. */
export async function GET(request: NextRequest) {
  try {
    const user = await getSessionUserFromRequest(request);
    if (!user) return jsonData({ session: null });

    return jsonData({
      session: {
        username: user.username,
        displayName: user.displayName,
        role: user.role,
        vehicleId: user.vehicleId,
        mustChangePassword: user.mustChangePassword
      },
      permissions: permissionsFor(user.role as RoleCode)
    });
  } catch (error) {
    return jsonError(error);
  }
}
