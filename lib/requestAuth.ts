import type { Request } from "express";
import {
  extractAccessTokenFromRequest,
  verifySupabaseAccessToken,
} from "./supabaseJwt.js";
import { getSupabaseAdmin } from "./supabaseAdmin.js";

function bearerFirstToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith("Bearer ")) {
    const token = authHeader.substring(7).trim();
    if (token) return token;
  }
  return extractAccessTokenFromRequest(req.headers.cookie, undefined);
}

/**
 * Resolve the signed-in user id from the request.
 * Prefers local JWT verification (no Auth API round-trip). Falls back to
 * supabase.auth.getUser when the JWT secret is missing or the token is a
 * non-JWT session cookie.
 */
export async function resolveRequestUserId(req: Request): Promise<string | null> {
  const token = bearerFirstToken(req);
  if (!token) return null;

  const verified = await verifySupabaseAccessToken(token);
  if (verified?.sub) return verified.sub;

  try {
    const {
      data: { user },
      error,
    } = await getSupabaseAdmin().auth.getUser(token);
    if (error || !user?.id) return null;
    return user.id;
  } catch {
    return null;
  }
}
