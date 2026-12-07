import { queryOptions } from "@tanstack/react-query";
import { getCatalog, getMedia } from "./catalog.functions";
import type { Filters } from "./catalog";
export const catalogQuery = (kind = "tv", filters: Filters = {}) =>
  queryOptions({
    queryKey: ["catalog", kind, filters],
    queryFn: () => getCatalog({ data: { kind, filters, offset: 0 } }),
    staleTime: 120000,
  });
export const mediaQuery = (id: string) =>
  queryOptions({
    queryKey: ["media", id],
    queryFn: () => getMedia({ data: { id } }),
    staleTime: 120000,
  });
