import { MAX_PAGE_SIZE } from './constants';

export interface PaginationInput {
  page: number;
  limit: number;
}

export interface PaginatedResult<T> {
  data: T[];
  meta: { total: number; page: number; limit: number; totalPages: number };
}

/** Runs the page query and the count together; callers pass Prisma `skip`/`take` through. */
export async function paginate<T>(
  query: PaginationInput,
  fetchPage: (window: { skip: number; take: number }) => Promise<T[]>,
  count: () => Promise<number>,
): Promise<PaginatedResult<T>> {
  const page = Math.max(1, Math.trunc(query.page));
  const limit = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.trunc(query.limit)));
  const [data, total] = await Promise.all([
    fetchPage({ skip: (page - 1) * limit, take: limit }),
    count(),
  ]);
  return { data, meta: { total, page, limit, totalPages: Math.ceil(total / limit) } };
}
