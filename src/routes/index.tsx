import { createFileRoute } from "@tanstack/react-router";
import { catalogQuery } from "@/lib/catalog.queries";
import { validateFilters, pageHead } from "@/lib/catalog";
import { CatalogPage, CatalogSkeleton, CatalogError } from "@/components/rumbo/Catalog";
export const Route = createFileRoute("/")({
  validateSearch: validateFilters,
  loaderDeps: ({ search }) => ({ filters: search }),
  loader: ({ context, deps }) =>
    context.queryClient.ensureQueryData(catalogQuery("tv", deps.filters)),
  head: () => pageHead("Canales TV"),
  pendingComponent: CatalogSkeleton,
  errorComponent: CatalogError,
  notFoundComponent: CatalogError,
  component: Index,
});
function Index() {
  const filters = Route.useSearch();
  return <CatalogPage kind="tv" filters={filters} />;
}
