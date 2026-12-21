import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let adminClient: SupabaseClient | null = null;

function readAdminEnv(): { url: string; key: string } {
  const url = process.env.SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("SUPABASE_URL or SUPABASE_SERVICE_KEY is missing");
  }
  return { url, key };
}

/**
 * supabase-js uses the current auth session as the REST Authorization header.
 * A user refresh on this client would otherwise make rate-limit RPCs run as
 * `authenticated` and fail after EXECUTE was revoked from client roles.
 */
function serviceRoleFetch(serviceKey: string): typeof fetch {
  return (input, init) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    const headers = new Headers(init?.headers);
    if (url.includes("/rest/v1") || url.includes("/storage/v1")) {
      headers.set("apikey", serviceKey);
      headers.set("Authorization", `Bearer ${serviceKey}`);
    }
    return fetch(input, { ...init, headers });
  };
}

function createAdminClient(): SupabaseClient {
  const { url, key } = readAdminEnv();
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: serviceRoleFetch(key) },
  });
}

/** Reuse one service-role client per process instead of opening a new one per request. */
export function getSupabaseAdmin(): SupabaseClient {
  if (adminClient) return adminClient;
  adminClient = createAdminClient();
  return adminClient;
}

/** One-off client for session refresh so the shared admin client never stores a user session. */
export function createSupabaseAuthClient(): SupabaseClient {
  return createAdminClient();
}
