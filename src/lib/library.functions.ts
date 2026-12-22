import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { History } from "./personal-library";
import { setResponseHeader } from "@tanstack/react-start/server";
import { mergeLibraryWithStore, readLibraryState, validMediaId } from "./library-backup";
const historyItem = z.object({
  id: z.string(),
  position: z.number().nonnegative(),
  duration: z.number().nonnegative(),
  watched: z.string(),
  episodeId: z.string().min(1).max(128).optional(),
});
const input = z.object({
  token: z.string().regex(/^[a-f0-9]{64}$/),
  favorites: z.array(z.string()).max(500).optional(),
  history: z.array(historyItem).max(100).optional(),
  theme: z.enum(["dark", "light"]).optional(),
});
export const libraryAction = createServerFn({ method: "POST" })
  .inputValidator(input)
  .handler(async ({ data }) => {
    setResponseHeader("Cache-Control", "private, no-store");
    const { createHash } = await import("node:crypto");
    const token_hash = createHash("sha256").update(data.token).digest("hex");
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const patch = {
      token_hash,
      ...(data.favorites ? { favorites: data.favorites } : {}),
      ...(data.history ? { history: data.history } : {}),
      ...(data.theme ? { theme: data.theme } : {}),
      updated_at: new Date().toISOString(),
    };
    if (data.favorites || data.history || data.theme) {
      const { error } = await db.from("visitor_libraries").upsert(patch);
      if (error) throw error;
    }
    const { data: row, error } = await db
      .from("visitor_libraries")
      .select("favorites,history,theme")
      .eq("token_hash", token_hash)
      .maybeSingle();
    if (error) throw error;
    return {
      favorites: row?.favorites ?? [],
      history: (row?.history ?? []) as History[],
      theme: row?.theme ?? "dark",
    };
  });
// A deliberate, authenticated-on-this-device merge. The backup data never
// contains the source capability, and the destination capability is not exported.
const transferableId = z.string().min(1).max(120).refine(validMediaId);
const transferableHistory = z
  .object({
    id: transferableId,
    position: z.number().nonnegative().max(31_536_000),
    duration: z.number().nonnegative().max(31_536_000),
    watched: z.string().min(24).max(24),
    episodeId: transferableId.optional(),
  })
  .strict();
const transferPayload = z
  .object({
    token: z.string().regex(/^[a-f0-9]{64}$/),
    state: z
      .object({
        favorites: z.array(transferableId).max(500),
        history: z.array(transferableHistory).max(100),
        theme: z.enum(["dark", "light"]),
      })
      .strict(),
    applyTheme: z.boolean(),
  })
  .strict();
export const importPersonalLibrary = createServerFn({ method: "POST" })
  .inputValidator(transferPayload)
  .handler(async ({ data }) => {
    setResponseHeader("Cache-Control", "private, no-store");
    const incoming = readLibraryState(data.state);
    const { createHash } = await import("node:crypto");
    const token_hash = createHash("sha256").update(data.token).digest("hex");
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    // CAS prevents the import itself from overwriting a concurrent write
    // between its read and write. All access remains scoped to the token hash.
    return mergeLibraryWithStore(
      incoming,
      data.applyTheme,
      async () => {
        const { data: row, error } = await db
          .from("visitor_libraries")
          .select("favorites,history,theme,updated_at")
          .eq("token_hash", token_hash)
          .maybeSingle();
        if (error) throw new Error("No se pudo consultar la biblioteca; no se ha importado nada.");
        return {
          state: row
            ? readLibraryState({ favorites: row.favorites, history: row.history, theme: row.theme })
            : { favorites: [], history: [], theme: "dark" },
          revision: row?.updated_at ?? null,
        };
      },
      async (snapshot, state) => {
        const previousTime = snapshot.revision ? Date.parse(snapshot.revision) : 0;
        const updated_at = new Date(
          Math.max(Date.now(), Number.isFinite(previousTime) ? previousTime + 1 : 0),
        ).toISOString();
        const patch = {
          favorites: state.favorites,
          history: state.history,
          theme: state.theme,
          updated_at,
        };
        if (snapshot.revision !== null) {
          const { data: row, error } = await db
            .from("visitor_libraries")
            .update(patch)
            .eq("token_hash", token_hash)
            .eq("updated_at", snapshot.revision)
            .select("updated_at")
            .maybeSingle();
          if (error) throw new Error("No se pudo guardar la copia en tu biblioteca.");
          return Boolean(row);
        }
        const { error } = await db.from("visitor_libraries").insert({ token_hash, ...patch });
        if (error?.code === "23505") return false;
        if (error) throw new Error("No se pudo guardar la copia en tu biblioteca.");
        return true;
      },
    );
  });
export const reportStream = createServerFn({ method: "POST" })
  .inputValidator(z.object({ id: z.string(), token: z.string().regex(/^[a-f0-9]{64}$/) }))
  .handler(async ({ data }) => {
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const { data: channel } = await db
      .from("channels")
      .select("id")
      .eq("id", data.id)
      .eq("hidden", false)
      .maybeSingle();
    if (!channel) throw new Error("Canal no encontrado");
    const { error } = await db.from("stream_reports").insert({ channel_id: data.id });
    if (error) throw error;
    return { ok: true };
  });
export const getLibraryMedia = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({ token: z.string().regex(/^[a-f0-9]{64}$/), mode: z.enum(["favorites", "history"]) }),
  )
  .handler(async ({ data }) => {
    setResponseHeader("Cache-Control", "private, no-store");
    const { createHash } = await import("node:crypto");
    const hash = createHash("sha256").update(data.token).digest("hex");
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const { data: library, error } = await db
      .from("visitor_libraries")
      .select("favorites,history")
      .eq("token_hash", hash)
      .maybeSingle();
    if (error) throw error;
    const history = (library?.history ?? []) as History[];
    const ids = data.mode === "favorites" ? (library?.favorites ?? []) : history.map((h) => h.id);
    const { readSavedMedia } = await import("./catalog.server");
    return readSavedMedia(ids);
  });

// Public catalogue lookup only. Session libraries never send a visitor capability
// or write their favourites/history when the private store is unavailable.
export const getSessionLibraryMedia = createServerFn({ method: "GET" })
  .inputValidator(z.object({ ids: z.array(z.string().max(120)).max(100) }))
  .handler(async ({ data }) => {
    setResponseHeader("Cache-Control", "private, no-store");
    const { readSavedMedia } = await import("./catalog.server");
    return readSavedMedia([...new Set(data.ids)]);
  });
