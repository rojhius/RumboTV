import { createFileRoute } from "@tanstack/react-router";
import { catalogQuery } from "@/lib/catalog.queries";
import { validateFilters, pageHead } from "@/lib/catalog";
import { CatalogPage, CatalogSkeleton, CatalogError } from "@/components/rumbo/Catalog";
export const Route = createFileRoute("/cine")({
  validateSearch: validateFilters,
  loaderDeps: ({ search }) => ({ filters: search }),
  loader: ({ context, deps }) =>
    context.queryClient.ensureQueryData(catalogQuery("cine", deps.filters)),
  head: () => pageHead("Cine y series"),
  pendingComponent: CatalogSkeleton,
  errorComponent: CatalogError,
  notFoundComponent: CatalogError,
  component: Cine,
});
function Cine() {
  return <CatalogPage kind="cine" filters={Route.useSearch()} />;
}
