import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";
import { z } from "zod";
export const Route = createFileRoute("/api/public/catalog-sync")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const auth = await authenticateCronRequest(request);
        if (auth) return auth;
        const parsed = z
          .object({ kind: z.enum(["channels", "archive", "discovery"]) })
          .safeParse(await request.json());
        if (!parsed.success)
          return Response.json({ error: "Solicitud no válida" }, { status: 400 });
        const { runImport } = await import("@/lib/import.server");
        try {
          return Response.json(await runImport(parsed.data.kind));
        } catch (error) {
          console.error("Catalog sync failed", error);
          return Response.json(
            { error: "No se ha podido actualizar el catálogo" },
            { status: 502 },
          );
        }
      },
    },
  },
});
