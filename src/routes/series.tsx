import { createFileRoute } from "@tanstack/react-router";
import { catalogQuery } from "@/lib/catalog.queries";
import { validateFilters, pageHead } from "@/lib/catalog";
import { CatalogPage, CatalogSkeleton, CatalogError } from "@/components/rumbo/Catalog";
export const Route = createFileRoute("/series")({
  validateSearch: validateFilters,
  loaderDeps: ({ search }) => ({ filters: search }),
  loader: ({ context, deps }) =>
    context.queryClient.ensureQueryData(catalogQuery("series", deps.filters)),
  head: () => pageHead("Series libres"),
  pendingComponent: CatalogSkeleton,
  errorComponent: CatalogError,
  notFoundComponent: CatalogError,
  component: Series,
});
function Series() {
  return <CatalogPage kind="series" filters={Route.useSearch()} />;
}
