import { createFileRoute } from "@tanstack/react-router";
import { catalogQuery } from "@/lib/catalog.queries";
import { pageHead } from "@/lib/catalog";
import { CatalogPage, CatalogSkeleton, CatalogError } from "@/components/rumbo/Catalog";
export const Route = createFileRoute("/favoritos")({
  loader: ({ context }) => context.queryClient.ensureQueryData(catalogQuery()),
  head: () => pageHead("Favoritos"),
  pendingComponent: CatalogSkeleton,
  errorComponent: CatalogError,
  notFoundComponent: CatalogError,
  component: () => <CatalogPage kind="favorites" />,
});
