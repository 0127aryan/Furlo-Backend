import type { SupabaseClient } from "@supabase/supabase-js";
import {
  authBackoffMaxMs,
  publicIpWindowMs,
  rateLimitConfig,
  userWindowMs,
} from "./rateLimitConfig.js";
import { getSupabaseAdmin } from "./supabaseAdmin.js";

export type ConsumeRateLimitResult = {
  allowed: boolean;
  tokensRemaining: number;
  retryAfterMs: number;
  isAdmin: boolean | null;
  rateLimitTier: string | null;
};

function getRateLimitClient(): SupabaseClient | null {
  try {
    return getSupabaseAdmin();
  } catch {
    return null;
  }
}

const ALLOWED_CACHE_MS = 1500;
const allowedCache = new Map<string, { expiresAt: number; result: ConsumeRateLimitResult }>();
const inflight = new Map<string, Promise<ConsumeRateLimitResult | null>>();

function readAllowedCache(key: string): ConsumeRateLimitResult | null {
  const hit = allowedCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    allowedCache.delete(key);
    return null;
  }
  return hit.result;
}

type RpcRow = {
  allowed: boolean;
  tokens_remaining: number;
  retry_after_ms: number;
  is_admin: boolean | null;
  rate_limit_tier: string | null;
};

function mapRow(row: RpcRow): ConsumeRateLimitResult {
  return {
    allowed: Boolean(row.allowed),
    tokensRemaining: Number(row.tokens_remaining),
    retryAfterMs: Number(row.retry_after_ms),
    isAdmin: row.is_admin,
    rateLimitTier: row.rate_limit_tier,
  };
}

const HTML_ERROR = /^\s*(<!doctype\s+html|<html[\s>])/i;

/** Cloudflare/Supabase gateway failures arrive as an HTML page in error.message. */
export function summarizeSupabaseError(message: unknown): string {
  const text = (typeof message === "string" ? message : String(message ?? "unknown error")).trim();
  if (!HTML_ERROR.test(text)) {
    return text.length > 400 ? `${text.slice(0, 400)}…` : text;
  }

  const title = text.match(/<title>\s*([^<]+?)\s*<\/title>/i)?.[1]?.replace(/\s+/g, " ");
  if (title) return title;

  const code = text.match(/error code\s+(\d{3})/i)?.[1];
  if (code) return `Supabase gateway error ${code}`;

  return "Supabase returned an HTML error page";
}

export async function consumeRateLimitBucket(params: {
  key: string;
  capacity: number;
  windowMs: number;
  cost?: number;
  userId?: string | null;
}): Promise<ConsumeRateLimitResult | null> {
  const supabase = getRateLimitClient();
  if (!supabase) {
    console.error("[rate-limit] Supabase env missing — skipping limit check");
    return { allowed: true, tokensRemaining: 0, retryAfterMs: 0, isAdmin: null, rateLimitTier: null };
  }

  const { data, error } = await supabase.rpc("consume_rate_limit_bucket", {
    p_key: params.key,
    p_capacity: params.capacity,
    p_window_ms: params.windowMs,
    p_cost: params.cost ?? 1,
    p_capacity_free: rateLimitConfig.userFreePerMin,
    p_capacity_paid: rateLimitConfig.userPaidPerMin,
    p_capacity_admin: rateLimitConfig.userAdminPerMin,
    p_backoff_max_ms: authBackoffMaxMs(),
    p_user_id: params.userId ?? null,
  });

  if (error) {
    console.error(
      "[rate-limit] consume_rate_limit_bucket RPC error:",
      summarizeSupabaseError(error.message),
    );
    return null;
  }

  const row = (Array.isArray(data) ? data[0] : data) as RpcRow | undefined;
  if (!row) {
    return null;
  }
  return mapRow(row);
}

async function consumeCachedLimit(
  key: string,
  run: () => Promise<ConsumeRateLimitResult | null>,
): Promise<ConsumeRateLimitResult | null> {
  const cached = readAllowedCache(key);
  if (cached) return cached;

  const pending = inflight.get(key);
  if (pending) return pending;

  const promise = (async () => {
    const result = await run();
    if (result?.allowed) {
      allowedCache.set(key, { expiresAt: Date.now() + ALLOWED_CACHE_MS, result });
    }
    return result;
  })().finally(() => {
    inflight.delete(key);
  });

  inflight.set(key, promise);
  return promise;
}

export async function consumePublicIpLimit(clientIp: string): Promise<ConsumeRateLimitResult | null> {
  const key = `public:ip:${clientIp}`;
  return consumeCachedLimit(key, () =>
    consumeRateLimitBucket({
      key,
      capacity: rateLimitConfig.publicIpPerMin,
      windowMs: publicIpWindowMs(),
    }),
  );
}

export async function consumeUserLimit(userId: string): Promise<ConsumeRateLimitResult | null> {
  const key = `user:${userId}`;
  return consumeCachedLimit(key, () =>
    consumeRateLimitBucket({
      key,
      capacity: rateLimitConfig.userFreePerMin,
      windowMs: userWindowMs(),
      userId,
    }),
  );
}

export async function consumeAuthEmailLimit(email: string): Promise<ConsumeRateLimitResult | null> {
  return consumeRateLimitBucket({
    key: `auth:email:${email}`,
    capacity: rateLimitConfig.authEmailCapacity,
    windowMs: rateLimitConfig.authEmailWindowMs,
  });
}

export async function consumeAuthIpLimit(clientIp: string): Promise<ConsumeRateLimitResult | null> {
  return consumeRateLimitBucket({
    key: `auth:ip:${clientIp}`,
    capacity: rateLimitConfig.authIpCapacity,
    windowMs: rateLimitConfig.authIpWindowMs,
  });
}

export async function resetAuthEmailStrikes(email: string): Promise<void> {
  const supabase = getRateLimitClient();
  if (!supabase) {
    return;
  }
  const normalized = email.trim().toLowerCase();
  const { error } = await supabase.rpc("reset_rate_limit_strikes", {
    p_key: `auth:email:${normalized}`,
  });
  if (error) {
    console.warn(
      "[rate-limit] reset_rate_limit_strikes failed:",
      summarizeSupabaseError(error.message),
    );
  }
}
