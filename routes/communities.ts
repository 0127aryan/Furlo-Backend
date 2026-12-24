import { Router, Request, Response } from "express";
import type { SupabaseClient } from "@supabase/supabase-js";
import dotenv from "dotenv";
import { paginationFromRows, paginationMeta, parsePagination } from "../lib/pagination.js";
import { resolveRequestUserId } from "../lib/requestAuth.js";
import { getSupabaseAdmin } from "../lib/supabaseAdmin.js";
import { getTtlCache, setTtlCache } from "../lib/ttlCache.js";

dotenv.config();

const router = Router();
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceKey =
  process.env.SUPABASE_SERVICE_KEY ||
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_ANON_KEY;

const PACK_CATEGORIES = ["local", "breed", "nutrition", "training"] as const;
type PackCategory = (typeof PACK_CATEGORIES)[number];

function normalizePackCategory(raw?: string): PackCategory {
  const lower = (raw || "").trim().toLowerCase();
  if (lower.includes("breed")) return "breed";
  if (lower.includes("nutrition") || lower.includes("diet")) return "nutrition";
  if (lower.includes("train")) return "training";
  return "local";
}

const CORE_SELECT =
  "id, name, slug, description, cover_image_url, logo_image_url, member_count, is_active, created_at, status, is_approved, is_verified, is_featured";
const FULL_SELECT =
  "id, name, slug, description, cover_image_url, member_count, is_active, created_at, category, city, created_by_pet_id, rules, logo_image_url, status, is_approved, is_verified, is_featured";

const DEFAULT_PACK_RULES = [
  "Be kind and respectful to all pet parents and pets in the pack.",
  "Keep posts relevant to pack topics, meetups, and pet care.",
  "No commercial spam or unauthorized product sales without mod approval.",
  "Always practice safe, supervised play during offline meetups! 🐾",
];
const MAX_EXTRA_PACK_RULES = 10;
const MAX_PACK_RULE_LENGTH = 200;

function sanitizeExtraPackRules(value: unknown): { rules?: string[]; error?: string } {
  if (value === undefined) return {};
  if (!Array.isArray(value)) return { error: "Pack rules must be a list of extra rules." };
  const defaults = new Set(DEFAULT_PACK_RULES.map((rule) => rule.trim().toLowerCase()));
  const seen = new Set<string>();
  const rules: string[] = [];
  for (const raw of value) {
    if (typeof raw !== "string") return { error: "Each pack rule must be text." };
    const rule = raw.trim().slice(0, MAX_PACK_RULE_LENGTH);
    if (!rule) continue;
    const key = rule.toLowerCase();
    if (defaults.has(key) || seen.has(key)) continue;
    seen.add(key);
    rules.push(rule);
    if (rules.length > MAX_EXTRA_PACK_RULES) {
      return { error: `A pack can have at most ${MAX_EXTRA_PACK_RULES} extra rules.` };
    }
  }
  return { rules };
}

function db(): SupabaseClient {
  return getSupabaseAdmin();
}

function getAccessToken(req: Request): string | null {
  const cookieHeader = req.headers.cookie || "";
  const cookies = Object.fromEntries(
    cookieHeader.split("; ").map((c) => {
      const [key, ...v] = c.split("=");
      return [key, v.join("=")];
    }),
  );
  if (cookies.furlo_session) return cookies.furlo_session;

  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    return authHeader.substring(7);
  }
  return null;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function parsePet(value: unknown) {
  if (!value) return null;
  return Array.isArray(value) ? value[0] || null : value;
}

async function uploadPackImage(
  supabase: SupabaseClient,
  imageData: string,
  slug: string,
  kind: "cover" | "logo" = "cover",
): Promise<string> {
  if (!imageData.startsWith("data:image/")) return imageData;
  const matches = imageData.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
  if (!matches || matches.length < 3) return imageData;
  const mimeType = matches[1];
  const buffer = Buffer.from(matches[2], "base64");
  const extension = mimeType.split("/")[1] || "jpeg";
  const fileName =
    kind === "logo"
      ? `packs/logo_${slug}_${Date.now()}.${extension}`
      : `packs/${slug}_${Date.now()}.${extension}`;
  const { error } = await supabase.storage.from("pet-profiles").upload(fileName, buffer, {
    contentType: mimeType,
    upsert: true,
  });
  if (error) {
    console.warn(`[communities] ${kind} upload fallback:`, error.message);
    return imageData;
  }
  const { data } = supabase.storage.from("pet-profiles").getPublicUrl(fileName);
  return data.publicUrl || imageData;
}

async function resolvePackImageUrl(
  supabase: SupabaseClient,
  raw: string | undefined,
  slug: string,
  kind: "cover" | "logo",
  fallback: string,
): Promise<string> {
  if (!raw) return fallback;
  if (!raw.startsWith("data:image/")) return raw;
  return uploadPackImage(supabase, raw, slug, kind);
}

function ilikeSafe(value: string) {
  return value.replace(/[%_,()]/g, " ").trim();
}

function applyCommunityFilters(query: any, q: string, categoryRaw: string) {
  let next = query.or("status.is.null,status.neq.rejected");

  if (q) {
    const needle = ilikeSafe(q);
    if (needle) {
      next = next.or(
        `name.ilike.%${needle}%,description.ilike.%${needle}%,city.ilike.%${needle}%`,
      );
    }
  }

  if (categoryRaw && categoryRaw !== "all packs" && categoryRaw !== "all") {
    if (categoryRaw.includes("breed")) {
      next = next.or(
        "category.ilike.%breed%,name.ilike.%retriever%,name.ilike.%indie%,description.ilike.%breed%",
      );
    } else if (categoryRaw.includes("local")) {
      next = next.or(
        "category.ilike.%local%,name.ilike.%bangalore%,description.ilike.%bangalore%",
      );
    } else if (categoryRaw.includes("nutrition")) {
      next = next.or(
        "category.ilike.%nutrition%,description.ilike.%feed%,description.ilike.%diet%",
      );
    } else if (categoryRaw.includes("train")) {
      next = next.or("category.ilike.%train%,description.ilike.%puppy%");
    } else if (categoryRaw.includes("senior")) {
      next = next.or("category.ilike.%senior%,description.ilike.%senior%");
    } else {
      const category = ilikeSafe(categoryRaw);
      if (category) next = next.ilike("category", `%${category}%`);
    }
  }

  return next;
}

async function fetchCommunitiesPage(
  supabase: SupabaseClient,
  withExtras: boolean,
  q: string,
  categoryRaw: string,
  offset: number,
  limit: number,
): Promise<{ data: any[] | null; error: any }> {
  const columns = withExtras ? FULL_SELECT : CORE_SELECT;
  const query = applyCommunityFilters(
    supabase
      .from("communities")
      .select(columns)
      .eq("is_active", true)
      .order("member_count", { ascending: false }),
    q,
    categoryRaw,
  );
  return query.range(offset, offset + limit);
}

function mapCommunity(
  row: Record<string, unknown>,
  extras: {
    joined?: boolean;
    trending?: boolean;
    sampleMembers?: unknown[];
  } = {},
) {
  const isApproved = row.is_approved === true || row.status === "approved" || row.is_verified === true;
  const isVerified = Boolean(row.is_verified || row.is_approved || row.status === "approved");
  const status = (row.status as string) || (isApproved ? "approved" : "pending");

  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description ?? "",
    cover_image_url: row.cover_image_url ?? null,
    logo_image_url: row.logo_image_url ?? null,
    member_count: row.member_count ?? 0,
    category: (row.category as string) || (row.requested_category as string) || "General",
    requested_category: (row.requested_category as string) || (row.category as string) || "General",
    city: (row.city as string) || null,
    created_by_pet_id: row.created_by_pet_id ?? null,
    rules: Array.isArray(row.rules) ? row.rules : [],
    is_featured: row.is_featured === true,
    is_active: row.is_active,
    status,
    is_approved: isApproved,
    is_verified: isVerified,
    created_at: row.created_at,
    joined: Boolean(extras.joined),
    is_joined: Boolean(extras.joined),
    trending: Boolean(extras.trending),
    sample_members: extras.sampleMembers || [],
  };
}

async function requireUser(req: Request, _supabase: SupabaseClient) {
  const userId = await resolveRequestUserId(req);
  if (!userId) return { error: "Unauthorized" as const, user: null };
  return { error: null, user: { id: userId } };
}

async function userIsAdmin(supabase: SupabaseClient, userId: string): Promise<boolean> {
  const { data: userRow } = await supabase
    .from("users")
    .select("id, role, is_admin, email")
    .eq("id", userId)
    .maybeSingle();

  return Boolean(
    userRow?.is_admin === true ||
      userRow?.is_admin === "true" ||
      userRow?.role === "super_admin" ||
      userRow?.role === "admin" ||
      userRow?.email === "admin@furlo.com" ||
      userRow?.email === "aryan@furlo.com" ||
      userRow?.email === "aryankhandelwal0127@gmail.com",
  );
}

async function userCanEditCommunity(
  supabase: SupabaseClient,
  userId: string,
  community: { created_by_pet_id?: string | null },
): Promise<boolean> {
  if (await userIsAdmin(supabase, userId)) return true;
  const creatorPetId = community.created_by_pet_id;
  if (!creatorPetId) return false;
  const { data: pet } = await supabase
    .from("pets")
    .select("id, owner_id")
    .eq("id", creatorPetId)
    .maybeSingle();
  return pet?.owner_id === userId;
}

/**
 * GET /communities/categories
 * Dynamically fetch only approved community category types from database
 */
router.get("/categories", async (_req: Request, res: Response): Promise<void> => {
  try {
    const cached = getTtlCache<string[]>("community-categories");
    if (cached) {
      res.status(200).json(cached);
      return;
    }

    const supabase = db();
    let { data, error } = await supabase
      .from("communities")
      .select("category, status, is_approved, is_verified")
      .eq("is_active", true);

    if (error) {
      const retry = await supabase
        .from("communities")
        .select("category, status, is_approved, is_verified")
        .eq("is_active", true);
      data = retry.data;
    }

    // Only include categories from communities approved by Super Admin (or legacy rows without status)
    const approvedRows = (data || []).filter((r: any) => {
      return (
        r.is_approved === true ||
        r.status === "approved" ||
        r.is_verified === true ||
        r.status === null ||
        r.status === undefined
      );
    });

    const rawCategories = approvedRows
      .map((r: any) => String(r.category || "").trim())
      .filter((cat) => cat && cat.toLowerCase() !== "general" && cat.toLowerCase() !== "pending approval");

    const mapCategoryLabel = (cat: string) => {
      const lower = cat.toLowerCase();
      if (lower === "breed" || lower === "dog breeds") return "Dog Breeds";
      if (lower === "local" || lower === "bangalore local" || lower === "local meetups") return "Bangalore Local";
      if (lower === "nutrition" || lower === "nutrition & diet") return "Nutrition & Diet";
      if (lower === "training" || lower === "puppy training") return "Puppy Training";
      if (lower === "senior" || lower === "senior dogs") return "Senior Dogs";
      return cat;
    };

    const uniqueApprovedCategories = Array.from(new Set(rawCategories.map(mapCategoryLabel)));

    // Return "All Packs" + ONLY categories that belong to approved communities
    const payload = ["All Packs", ...uniqueApprovedCategories];
    setTtlCache("community-categories", payload, 60_000);
    res.status(200).json(payload);
  } catch (err) {
    console.error("[communities] Categories fetch error:", err);
    res.status(200).json(["All Packs"]);
  }
});

/**
 * GET /communities
 */
router.get("/", async (req: Request, res: Response): Promise<void> => {
  try {
    const supabase = db();
    const q = String(req.query.q || "").trim();
    const categoryRaw = String(req.query.category || "").trim().toLowerCase();
    const petId = String(req.query.petId || "").trim();
    const { page, limit, offset } = parsePagination(req.query);

    let { data: rows, error } = await fetchCommunitiesPage(
      supabase,
      true,
      q,
      categoryRaw,
      offset,
      limit,
    );
    if (error) {
      const retry = await fetchCommunitiesPage(supabase, false, q, categoryRaw, offset, limit);
      rows = retry.data;
      error = retry.error;
    }

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    const paged = paginationFromRows(rows, page, limit);
    const list = paged.items;
    const pageIds = list.map((row) => String(row.id));

    const joinedIds = new Set<string>();
    if (petId && pageIds.length > 0) {
      const { data: memberships } = await supabase
        .from("community_members")
        .select("community_id")
        .eq("pet_id", petId)
        .in("community_id", pageIds);
      for (const row of memberships || []) joinedIds.add(row.community_id);
    }

    const formatted = list.map((row, index) => {
      const cId = String(row.id);
      return mapCommunity(row as Record<string, unknown>, {
        joined: joinedIds.has(cId),
        trending: page === 1 && index < 5,
      });
    });

    let featured = formatted.find((pack) => pack.is_featured) || null;
    if (!featured) {
      const featuredQuery = await supabase
        .from("communities")
        .select(FULL_SELECT)
        .eq("is_featured", true)
        .eq("is_active", true)
        .maybeSingle();
      if (!featuredQuery.error && featuredQuery.data) {
        const featuredId = String(featuredQuery.data.id);
        let featuredJoined = joinedIds.has(featuredId);
        if (petId && !featuredJoined) {
          const { data: membership } = await supabase
            .from("community_members")
            .select("id")
            .eq("community_id", featuredId)
            .eq("pet_id", petId)
            .maybeSingle();
          featuredJoined = Boolean(membership);
        }
        featured = mapCommunity(featuredQuery.data as Record<string, unknown>, { joined: featuredJoined });
      }
    }

    res.status(200).json({
      communities: formatted,
      featured,
      page: paged.page,
      limit: paged.limit,
      totalCount: paged.totalCount,
      hasMore: paged.hasMore,
    });
  } catch (err) {
    console.error("[communities] List error:", err);
    res.status(500).json({ error: "Failed to fetch communities" });
  }
});

/**
 * GET /communities/mine
 */
router.get("/mine", async (req: Request, res: Response): Promise<void> => {
  try {
    const supabase = db();
    const petId = String(req.query.petId || "").trim();
    if (!petId) {
      res.status(200).json([]);
      return;
    }

    const { data: memberships, error } = await supabase
      .from("community_members")
      .select(
        "community:community_id (id, name, slug, description, cover_image_url, member_count, category, city, logo_image_url, status, is_approved, is_verified)",
      )
      .eq("pet_id", petId);

    if (error) {
      const retry = await supabase
        .from("community_members")
        .select(
          "community:community_id (id, name, slug, description, cover_image_url, logo_image_url, member_count, status, is_approved, is_verified)",
        )
        .eq("pet_id", petId);
      if (retry.error) {
        res.status(500).json({ error: retry.error.message });
        return;
      }
      res.status(200).json(
        (retry.data || [])
          .map((row: { community?: unknown }) => parsePet(row.community))
          .filter(Boolean)
          .map((row) => mapCommunity(row as Record<string, unknown>, { joined: true })),
      );
      return;
    }

    res.status(200).json(
      (memberships || [])
        .map((row: { community?: unknown }) => parsePet(row.community))
        .filter(Boolean)
        .map((row) => mapCommunity(row as Record<string, unknown>, { joined: true })),
    );
  } catch (err) {
    console.error("[communities] Mine error:", err);
    res.status(500).json({ error: "Failed to fetch joined packs" });
  }
});

/**
 * POST /communities & POST /communities/create
 */
router.post(["/", "/create"], async (req: Request, res: Response): Promise<void> => {
  try {
    const supabase = db();
    const auth = await requireUser(req, supabase);
    if (auth.error || !auth.user) {
      res.status(401).json({ error: auth.error || "Unauthorized" });
      return;
    }

    const { petId, name, category, city, location_city, description, coverData, cover_image_url, logoData, logo_image_url, rules } = req.body as {
      petId?: string;
      name?: string;
      category?: string;
      city?: string;
      location_city?: string;
      description?: string;
      coverData?: string;
      cover_image_url?: string;
      logoData?: string;
      logo_image_url?: string;
      rules?: unknown;
    };

    const parsedRules = sanitizeExtraPackRules(rules);
    if (parsedRules.error) {
      res.status(400).json({ error: parsedRules.error });
      return;
    }

    if (!name || name.trim().length < 2) {
      res.status(400).json({ error: "Pack name must be at least 2 characters" });
      return;
    }

    const packCategory = normalizePackCategory(category);

    let activePetId = petId;
    if (!activePetId) {
      const { data: myPets } = await supabase
        .from("pets")
        .select("id")
        .eq("owner_id", auth.user.id)
        .limit(1);
      activePetId = myPets?.[0]?.id;
    }
    if (!activePetId) {
      res.status(400).json({ error: "A pet profile is required to create a pack" });
      return;
    }

    let slug = slugify(name);
    if (!slug) slug = `pack-${Date.now()}`;
    const { data: existing } = await supabase.from("communities").select("id").eq("slug", slug).limit(1);
    if (existing && existing.length > 0) {
      slug = `${slug}-${Math.floor(100 + Math.random() * 900)}`;
    }

    const defaultCover =
      "https://images.unsplash.com/photo-1548199973-03cce0bbc87b?auto=format&fit=crop&w=1200&q=80";
    const coverUrl = await resolvePackImageUrl(
      supabase,
      coverData || cover_image_url,
      slug,
      "cover",
      defaultCover,
    );
    const logoRaw = logoData || logo_image_url;
    const logoUrl = logoRaw
      ? await resolvePackImageUrl(supabase, logoRaw, slug, "logo", "")
      : null;

    const requestedCategory = category?.trim() || packCategory;
    const packCity = city?.trim() || location_city?.trim() || null;

    const insertCore = {
      name: name.trim(),
      slug,
      description: (description || "").trim().slice(0, 300) || "A new pack on Furlo.",
      cover_image_url: coverUrl,
      member_count: 1,
      is_active: true,
      status: "pending",
      is_approved: false,
      is_verified: false,
    };

    const insertFull = {
      ...insertCore,
      category: packCategory,
      requested_category: requestedCategory,
      city: packCity,
      created_by_pet_id: activePetId,
      logo_image_url: logoUrl || null,
      rules: parsedRules.rules || [],
    };

    const insertWithLogo = {
      ...insertCore,
      category: packCategory,
      city: packCity,
      created_by_pet_id: activePetId,
      logo_image_url: logoUrl || null,
    };

    const insertBare = {
      name: name.trim(),
      slug,
      description: (description || "").trim().slice(0, 300) || "A new pack on Furlo.",
      cover_image_url: coverUrl,
      member_count: 1,
      is_active: true,
    };

    let created = (
      await supabase.from("communities").insert(insertFull).select().single()
    );
    if (created.error) {
      console.warn("[communities] insertFull failed, retrying without optional columns:", created.error.message);
      created = await supabase.from("communities").insert(insertWithLogo).select().single();
    }
    if (created.error) {
      console.warn("[communities] insertWithLogo failed, retrying core insert:", created.error.message);
      created = await supabase.from("communities").insert(insertCore).select().single();
    }
    if (created.error) {
      console.warn("[communities] insertCore failed, retrying bare insert:", created.error.message);
      created = await supabase.from("communities").insert(insertBare).select().single();
    }

    if (created.error || !created.data) {
      res.status(500).json({ error: created.error?.message || "Failed to create pack" });
      return;
    }

    await supabase.from("community_members").insert({
      community_id: created.data.id,
      pet_id: activePetId,
    });

    res.status(201).json({
      success: true,
      community: mapCommunity(created.data as Record<string, unknown>, { joined: true }),
    });
  } catch (err) {
    console.error("[communities] Create error:", err);
    res.status(500).json({ error: "Failed to create pack" });
  }
});

/**
 * PATCH /communities/:id
 * Update pack details, banner, and profile pic. Admins and the pack creator only.
 */
router.patch("/:id", async (req: Request, res: Response): Promise<void> => {
  try {
    const supabase = db();
    const auth = await requireUser(req, supabase);
    if (auth.error || !auth.user) {
      res.status(401).json({ error: auth.error || "Unauthorized" });
      return;
    }

    const communityId = String(req.params.id || "").trim();
    const { data: existing, error: loadError } = await supabase
      .from("communities")
      .select(FULL_SELECT)
      .eq("id", communityId)
      .maybeSingle();

    if (loadError || !existing) {
      res.status(404).json({ error: "Community not found" });
      return;
    }

    const allowed = await userCanEditCommunity(supabase, auth.user.id, existing);
    if (!allowed) {
      res.status(403).json({ error: "Only the pack creator or an admin can edit this pack." });
      return;
    }

    const { name, category, city, location_city, description, coverData, cover_image_url, logoData, logo_image_url, rules } =
      req.body as {
        name?: string;
        category?: string;
        city?: string;
        location_city?: string;
        description?: string;
        coverData?: string;
        cover_image_url?: string;
        logoData?: string;
        logo_image_url?: string | null;
        rules?: unknown;
      };

    const updates: Record<string, unknown> = {};
    if (typeof name === "string") {
      if (name.trim().length < 2) {
        res.status(400).json({ error: "Pack name must be at least 2 characters" });
        return;
      }
      updates.name = name.trim();
    }
    if (typeof description === "string") {
      updates.description = description.trim().slice(0, 300);
    }
    if (typeof category === "string" && category.trim()) {
      updates.category = normalizePackCategory(category);
      updates.requested_category = category.trim();
    }
    if (typeof city === "string" || typeof location_city === "string") {
      updates.city = (city ?? location_city ?? "").trim() || null;
    }

    const slug = String(existing.slug || communityId);
    if (coverData || cover_image_url) {
      updates.cover_image_url = await resolvePackImageUrl(
        supabase,
        coverData || cover_image_url,
        slug,
        "cover",
        String(existing.cover_image_url || ""),
      );
    }
    if (logoData || (typeof logo_image_url === "string" && logo_image_url)) {
      updates.logo_image_url = await resolvePackImageUrl(
        supabase,
        logoData || logo_image_url || "",
        slug,
        "logo",
        "",
      );
    } else if (logo_image_url === null) {
      updates.logo_image_url = null;
    }

    if (rules !== undefined) {
      const parsedRules = sanitizeExtraPackRules(rules);
      if (parsedRules.error) {
        res.status(400).json({ error: parsedRules.error });
        return;
      }
      updates.rules = parsedRules.rules || [];
    }

    if (Object.keys(updates).length === 0) {
      res.status(400).json({ error: "No pack changes were provided." });
      return;
    }

    const { data: updated, error: updateError } = await supabase
      .from("communities")
      .update(updates)
      .eq("id", communityId)
      .select(FULL_SELECT)
      .maybeSingle();

    if (updateError || !updated) {
      res.status(500).json({ error: updateError?.message || "Failed to update pack" });
      return;
    }

    res.status(200).json({
      success: true,
      community: {
        ...mapCommunity(updated as Record<string, unknown>),
        can_edit: true,
      },
    });
  } catch (err) {
    console.error("[communities] Update error:", err);
    res.status(500).json({ error: "Failed to update pack" });
  }
});

/**
 * POST /communities/:id/join
 */
router.post("/:id/join", async (req: Request, res: Response): Promise<void> => {
  try {
    const supabase = db();
    const auth = await requireUser(req, supabase);
    if (auth.error || !auth.user) {
      res.status(401).json({ error: auth.error || "Unauthorized" });
      return;
    }

    const communityId = String(req.params.id);
    let activePetId = String(req.body?.petId || "").trim();
    if (!activePetId) {
      const { data: myPets } = await supabase
        .from("pets")
        .select("id")
        .eq("owner_id", auth.user.id)
        .limit(1);
      activePetId = myPets?.[0]?.id || "";
    }
    if (!activePetId) {
      res.status(400).json({ error: "No active pet profile found to join pack" });
      return;
    }

    const { data: existing } = await supabase
      .from("community_members")
      .select("id")
      .eq("community_id", communityId)
      .eq("pet_id", activePetId)
      .maybeSingle();

    let joined = false;
    if (existing) {
      await supabase.from("community_members").delete().eq("id", existing.id);
      joined = false;
    } else {
      await supabase.from("community_members").insert({
        community_id: communityId,
        pet_id: activePetId,
      });
      joined = true;
    }

    const { count } = await supabase
      .from("community_members")
      .select("id", { count: "exact", head: true })
      .eq("community_id", communityId);

    await supabase
      .from("communities")
      .update({ member_count: count ?? 0 })
      .eq("id", communityId);

    res.status(200).json({
      success: true,
      joined,
      is_joined: joined,
      member_count: count ?? 0,
    });
  } catch (err) {
    console.error("[communities] Join error:", err);
    res.status(500).json({ error: "Failed to update pack membership" });
  }
});

/**
 * GET /communities/:slug
 */
async function resolveCommunity(supabase: SupabaseClient, param: string) {
  const isUuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(param);

  let result: any = isUuid
    ? await supabase.from("communities").select(FULL_SELECT).eq("id", param).limit(1)
    : await supabase.from("communities").select(FULL_SELECT).eq("slug", param).limit(1);

  if (result.error) {
    result = isUuid
      ? await supabase.from("communities").select(CORE_SELECT).eq("id", param).limit(1)
      : await supabase.from("communities").select(CORE_SELECT).eq("slug", param).limit(1);
  }

  const communityRow = result.data?.[0];
  if (result.error || !communityRow || communityRow.is_active === false) {
    return null;
  }
  return communityRow;
}

router.get("/:slug/members", async (req: Request, res: Response): Promise<void> => {
  try {
    const supabase = db();
    const communityRow = await resolveCommunity(supabase, String(req.params.slug));
    if (!communityRow) {
      res.status(404).json({ error: "Community not found" });
      return;
    }

    const { page, limit, offset } = parsePagination(req.query);
    const { data: memberRows, count, error } = await supabase
      .from("community_members")
      .select("pet:pet_id (id, name, username, breed, city, profile_image_url)", { count: "exact" })
      .eq("community_id", communityRow.id)
      .range(offset, offset + limit - 1);

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    const members = (memberRows || []).map((row) => parsePet(row.pet)).filter(Boolean);
    res.status(200).json({
      members,
      ...paginationMeta(page, limit, count || 0),
    });
  } catch (err) {
    console.error("[communities] Members error:", err);
    res.status(500).json({ error: "Failed to fetch community members" });
  }
});

router.get("/:slug", async (req: Request, res: Response): Promise<void> => {
  try {
    const supabase = db();
    const param = String(req.params.slug);
    const petId = String(req.query.petId || "").trim();
    const communityRow = await resolveCommunity(supabase, param);
    if (!communityRow) {
      res.status(404).json({ error: "Community not found" });
      return;
    }

    let joined = false;
    if (petId) {
      const { data: memberRow } = await supabase
        .from("community_members")
        .select("id")
        .eq("community_id", communityRow.id)
        .eq("pet_id", petId)
        .maybeSingle();
      joined = Boolean(memberRow);
    }

    const { data: memberRows, count: totalMemberCount } = await supabase
      .from("community_members")
      .select("pet:pet_id (id, name, username, breed, city, profile_image_url)", { count: "exact" })
      .eq("community_id", communityRow.id)
      .limit(10);

    const members = (memberRows || []).map((row) => parsePet(row.pet)).filter(Boolean);
    const liveCount = totalMemberCount ?? members.length;

    let announcement: { title: string; content: string } | null = null;
    const pinned = await supabase
      .from("community_announcements")
      .select("title, content")
      .eq("community_id", communityRow.id)
      .eq("is_pinned", true)
      .order("created_at", { ascending: false })
      .limit(1);
    if (!pinned.error && pinned.data?.[0]) {
      announcement = {
        title: pinned.data[0].title,
        content: pinned.data[0].content,
      };
    } else {
      const latest = await supabase
        .from("community_announcements")
        .select("title, content")
        .eq("community_id", communityRow.id)
        .order("created_at", { ascending: false })
        .limit(1);
      if (!latest.error && latest.data?.[0]) {
        announcement = {
          title: latest.data[0].title,
          content: latest.data[0].content,
        };
      }
    }

    let admins: unknown[] = [];
    const createdBy = (communityRow as { created_by_pet_id?: string }).created_by_pet_id;
    if (createdBy) {
      const { data: adminPets } = await supabase
        .from("pets")
        .select("id, name, username, breed, city, profile_image_url")
        .eq("id", createdBy)
        .limit(1);
      admins = adminPets || [];
    }
    if (admins.length === 0) admins = members.slice(0, 1);

    const mapped = mapCommunity(
      { ...communityRow, member_count: liveCount } as Record<string, unknown>,
      { joined },
    );

    let canEdit = false;
    const viewerId = await resolveRequestUserId(req);
    if (viewerId) {
      canEdit = await userCanEditCommunity(supabase, viewerId, communityRow);
    }

    res.status(200).json({
      community: { ...mapped, can_edit: canEdit },
      joined,
      members,
      memberCount: liveCount,
      admins,
      announcement,
      rules: mapped.rules,
      posts: [],
    });
  } catch (err) {
    console.error("[communities] Detail error:", err);
    res.status(500).json({ error: "Failed to fetch community details" });
  }
});

export default router;
