import { createFileRoute } from "@tanstack/react-router";
import { pageHead } from "@/lib/catalog";
import { RemoteLibrary } from "@/components/rumbo/LibraryViews";
export const Route = createFileRoute("/favoritos")({
  head: () => pageHead("Mi mando"),
  component: RemoteLibrary,
});
