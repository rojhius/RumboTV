import { createFileRoute } from "@tanstack/react-router";
import { pageHead } from "@/lib/catalog";
import { WatchList } from "@/components/rumbo/LibraryViews";
export const Route = createFileRoute("/historial")({
  head: () => pageHead("Mi lista"),
  component: WatchList,
});
