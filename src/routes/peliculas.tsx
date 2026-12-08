import { createFileRoute, redirect } from "@tanstack/react-router";
// Películas y Series ahora viven juntas en /cine. Se mantiene la dirección antigua para no romper enlaces.
export const Route = createFileRoute("/peliculas")({
  beforeLoad: () => {
    throw redirect({ to: "/cine", search: { categoria: "movies" }, statusCode: 301 });
  },
});
