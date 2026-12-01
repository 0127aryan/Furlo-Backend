import type { SupabaseClient } from "@supabase/supabase-js";

const HASHTAG_CAPTURE_REGEX = /(?:^|[^a-zA-Z0-9_/&])#([a-zA-Z0-9_]{1,50})/g;
const VALID_TAG_BODY_REGEX = /^[a-z0-9_]{1,50}$/;
export const MAX_HASHTAGS_PER_POST = 15;

/**
 * Extracts normalized lowercase `#hashtags` from a post caption.
 * Deduplicates preserving first-seen order and caps at MAX_HASHTAGS_PER_POST.
 */
export function extractHashtags(caption?: string | null): string[] {
  if (!caption || typeof caption !== "string") return [];

  const seen = new Set<string>();
  const result: string[] = [];

  for (const match of caption.matchAll(HASHTAG_CAPTURE_REGEX)) {
    const rawBody = match[1];
    if (!rawBody) continue;
    const normalized = `#${rawBody.toLowerCase()}`;
    if (!seen.has(normalized)) {
      seen.add(normalized);
      result.push(normalized);
      if (result.length >= MAX_HASHTAGS_PER_POST) break;
    }
  }

  return result;
}

/**
 * Normalizes a query parameter such as `"golden"` or `"#Golden"` into `"#golden"`.
 * Returns `null` if empty or invalid.
 */
export function normalizeHashtagParam(raw?: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;

  const stripped = trimmed.replace(/^#+/, "").toLowerCase();
  if (!VALID_TAG_BODY_REGEX.test(stripped)) return null;

  return `#${stripped}`;
}

/**
 * Upserts extracted hashtags into `public.hashtags` and links them in `public.post_hashtags`.
 * The Postgres trigger `sync_hashtag_usage_count` automatically increments `usage_count`.
 */
export async function syncPostHashtags(
  supabase: SupabaseClient<any, any, any>,
  postId: string,
  caption?: string | null,
): Promise<string[]> {
  const tags = extractHashtags(caption);
  if (tags.length === 0) return [];

  const { error: upsertTagsError } = await supabase
    .from("hashtags")
    .upsert(
      tags.map((name) => ({ name })),
      { onConflict: "name", ignoreDuplicates: true },
    );

  if (upsertTagsError) {
    console.error("[hashtags] Upsert hashtags error:", upsertTagsError.message);
    return [];
  }

  const { data: hashtagRows, error: fetchTagsError } = await supabase
    .from("hashtags")
    .select("id, name")
    .in("name", tags);

  if (fetchTagsError || !hashtagRows?.length) {
    if (fetchTagsError) {
      console.error("[hashtags] Fetch hashtags error:", fetchTagsError.message);
    }
    return [];
  }

  const { error: linkError } = await supabase
    .from("post_hashtags")
    .upsert(
      hashtagRows.map((row: { id: string }) => ({
        post_id: postId,
        hashtag_id: row.id,
      })),
      { onConflict: "post_id,hashtag_id", ignoreDuplicates: true },
    );

  if (linkError) {
    console.error("[hashtags] Link post_hashtags error:", linkError.message);
    return [];
  }

  return tags;
}
