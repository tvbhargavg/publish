export function parsePerPage(raw: unknown, fallback = 10): number {
  const n = typeof raw === "string" ? Number.parseInt(raw, 10) : Number(raw);
  return n === 10 || n === 25 || n === 50 ? n : fallback;
}

export function parsePage(raw: unknown): number {
  const n = typeof raw === "string" ? Number.parseInt(raw, 10) : Number(raw);
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

export function pickFilter<T extends string>(raw: unknown, allowed: readonly T[]): T | undefined {
  if (typeof raw !== "string") return undefined;
  return (allowed as readonly string[]).includes(raw) ? (raw as T) : undefined;
}

export function normalizeSearch(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const term = raw.trim();
  if (term === "" || term.length > 100) return undefined;
  return term;
}

export function paginateMeta(total: number, page: number, perPage: number) {
  const lastPage = Math.max(1, Math.ceil(total / perPage));
  const currentPage = Math.min(Math.max(1, page), lastPage);
  const from = total === 0 ? 0 : ((currentPage - 1) * perPage) + 1;
  const to = total === 0 ? 0 : Math.min(total, currentPage * perPage);
  return {
    total,
    per_page: perPage,
    current_page: currentPage,
    last_page: lastPage,
    from,
    to,
  };
}
