import type { Request } from "express";

export type Pagination = {
  page: number;
  limit: number;
  offset: number;
};

export type PaginationMeta = {
  page: number;
  limit: number;
  totalCount: number;
  hasMore: boolean;
};

const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 50;

export function parsePagination(
  query: Request["query"] | Record<string, unknown>,
  defaults: { page?: number; limit?: number } = {},
): Pagination {
  const defaultPage = defaults.page ?? 1;
  const defaultLimit = defaults.limit ?? DEFAULT_LIMIT;

  const rawPage = Number.parseInt(String(query.page ?? defaultPage), 10);
  const rawLimit = Number.parseInt(String(query.limit ?? defaultLimit), 10);

  const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : defaultPage;
  const limit = Number.isFinite(rawLimit)
    ? Math.min(MAX_LIMIT, Math.max(1, rawLimit))
    : defaultLimit;
  const offset = (page - 1) * limit;

  return { page, limit, offset };
}

export function paginationMeta(
  page: number,
  limit: number,
  totalCount: number,
): PaginationMeta {
  const safeTotal = Math.max(0, totalCount || 0);
  return {
    page,
    limit,
    totalCount: safeTotal,
    hasMore: page * limit < safeTotal,
  };
}

/** Infer pagination from a limit+1 fetch instead of an exact COUNT(*). */
export function paginationFromRows<T>(
  rows: T[] | null | undefined,
  page: number,
  limit: number,
): { items: T[] } & PaginationMeta {
  const list = rows || [];
  const hasMore = list.length > limit;
  const items = hasMore ? list.slice(0, limit) : list;
  const totalCount = (page - 1) * limit + items.length + (hasMore ? 1 : 0);
  return { items, ...paginationMeta(page, limit, totalCount) };
}
