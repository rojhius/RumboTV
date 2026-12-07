import { createFileRoute } from "@tanstack/react-router";
import { catalogQuery } from "@/lib/catalog.queries";
import { validateFilters, pageHead } from "@/lib/catalog";
import { CatalogPage, CatalogSkeleton, CatalogError } from "@/components/rumbo/Catalog";
export const Route = createFileRoute("/peliculas")({
  validateSearch: validateFilters,
  loaderDeps: ({ search }) => ({ filters: search }),
  loader: ({ context, deps }) =>
    context.queryClient.ensureQueryData(catalogQuery("movie", deps.filters)),
  head: () => pageHead("Películas libres"),
  pendingComponent: CatalogSkeleton,
  errorComponent: CatalogError,
  notFoundComponent: CatalogError,
  component: Movies,
});
function Movies() {
  return <CatalogPage kind="movie" filters={Route.useSearch()} />;
}
