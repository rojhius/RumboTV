import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { canPublish } from "./catalog";
import { REPORT_LIMIT } from "./admin-audit";
export const adminStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    if (error) throw error;
    return { admin: data === true };
  });
export const adminData = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({ status: z.string().default("pending"), page: z.number().int().min(0).default(0) }),
  )
  .handler(async ({ context, data }) => {
    const { data: role } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    if (!role) throw new Error("Acceso restringido");
    const [queue, sources, channels, reports, vod] = await Promise.all([
      context.supabase
        .from("import_queue")
        .select("*", { count: "exact" })
        .eq("status", data.status)
        .order("created_at", { ascending: true })
        .range(data.page * 50, data.page * 50 + 49),
      context.supabase.from("sources").select("*").order("name"),
      context.supabase.from("channels").select("*").order("rank").limit(200),
      context.supabase
        .from("stream_reports")
        .select("channel_id,created_at,channels(name)")
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(REPORT_LIMIT + 1),
      context.supabase
        .from("vod_items")
        .select("id,title,kind,audio,license,source,status,created_at")
        .in("status", ["published", "retired"])
        .order("created_at", { ascending: false })
        .limit(500),
    ]);
    const counts: Record<string, number> = {};
    for (const state of ["pending", "missing_subtitle", "rejected"]) {
      const { count } = await context.supabase
        .from("import_queue")
        .select("id", { count: "exact", head: true })
        .eq("status", state);
      counts[state] = count ?? 0;
    }
    for (const result of [queue, sources, channels, reports, vod])
      if (result.error) throw result.error;
    return {
      queue: queue.data ?? [],
      sources: sources.data ?? [],
      channels: channels.data ?? [],
      reports: (reports.data ?? []).slice(0, REPORT_LIMIT),
      reportsHasMore: (reports.data?.length ?? 0) > REPORT_LIMIT,
      reportsReferenceMs: Date.now(),
      vod: vod.data ?? [],
      counts,
      total: queue.count ?? 0,
    };
  });
export const queueAction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      id: z.string().uuid(),
      action: z.enum(["approve", "reject"]),
      license: z.string().optional(),
      audio: z.string().optional(),
      subtitle: z.string().optional(),
      video_url: z.string().optional(),
      author: z.string().optional(),
      source: z.string().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { data: role } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    if (!role) throw new Error("Acceso restringido");
    const { data: row, error } = await context.supabase
      .from("import_queue")
      .select("*")
      .eq("id", data.id)
      .single();
    if (error || !row) throw new Error("Contenido no encontrado");
    if (data.action === "reject") {
      await context.supabase.from("import_queue").update({ status: "rejected" }).eq("id", data.id);
      return { ok: true };
    }
    const { publishQueue } = await import("./admin.server");
    return publishQueue(row, data);
  });
export const updateChannel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      id: z.string(),
      hidden: z.boolean().optional(),
      featured: z.boolean().optional(),
      country: z.string().length(2).optional(),
      language: z.string().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { data: role } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    if (!role) throw new Error("Acceso restringido");
    const patch = {
      ...(data.hidden !== undefined ? { hidden: data.hidden } : {}),
      ...(data.featured !== undefined ? { featured: data.featured } : {}),
      ...(data.country ? { country: data.country } : {}),
      ...(data.language ? { languages: [data.language] } : {}),
    };
    const { error } = await context.supabase.from("channels").update(patch).eq("id", data.id);
    if (error) throw error;
    return { ok: true };
  });
// Retira una película o serie del catálogo público (o la vuelve a publicar). No borra nada:
// "retired" deja de ser visible para los visitantes por la política de lectura de vod_items.
export const updateVod = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string().uuid(), status: z.enum(["published", "retired"]) }))
  .handler(async ({ data, context }) => {
    const { data: role } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    if (!role) throw new Error("Acceso restringido");
    const { error } = await context.supabase
      .from("vod_items")
      .update({ status: data.status })
      .eq("id", data.id);
    if (error) throw error;
    return { ok: true };
  });
export const sourceAction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      id: z.string().uuid().optional(),
      enabled: z.boolean().optional(),
      name: z.string().optional(),
      url: z.string().url().optional(),
      type: z.string().optional(),
      country: z.string().optional(),
      language: z.string().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { data: role } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    if (!role) throw new Error("Acceso restringido");
    if (data.id) {
      const { error } = await context.supabase
        .from("sources")
        .update({ enabled: data.enabled ?? true })
        .eq("id", data.id);
      if (error) throw error;
    } else {
      if (!data.url?.startsWith("https://") || !data.name)
        throw new Error("Introduce un nombre y una fuente HTTPS.");
      const { safeSourceFetch } = await import("./import.server");
      await safeSourceFetch(data.url);
      const { error } = await context.supabase.from("sources").insert({
        name: data.name,
        url: data.url,
        type: data.type ?? "m3u",
        country: data.country ?? null,
        language: data.language ?? null,
        note: "Fuente añadida manualmente. Todos los contenidos nuevos requieren revisión.",
      });
      if (error) throw error;
    }
    return { ok: true };
  });
export const manualImport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      kind: z.enum(["channels", "archive", "discovery", "seed"]),
      step: z.number().int().min(0).max(100).default(0),
    }),
  )
  .handler(async ({ data, context }) => {
    const { data: role } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    if (!role) throw new Error("Acceso restringido");
    if (data.kind === "seed") {
      const { runSeedStep } = await import("./seed.server");
      return runSeedStep(data.step);
    }
    const { runImport } = await import("./import.server");
    return runImport(data.kind);
  });
export const addContent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      title: z.string().min(1),
      kind: z.enum(["movie", "series"]),
      year: z.number().nullable(),
      audio: z.string(),
      license: z.string().min(1),
      author: z.string().min(1),
      source: z.string().min(1),
      video_url: z.string().url(),
      poster: z.string(),
      subtitle: z.string().optional(),
      season: z.number().optional(),
      episode: z.number().optional(),
      series_id: z.string().uuid().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { data: role } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    if (!role) throw new Error("Acceso restringido");
    if (!data.video_url.startsWith("https://")) throw new Error("Solo se permiten vídeos HTTPS.");
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    if (data.series_id) {
      const { data: parent } = await db
        .from("vod_items")
        .select("id,audio,license")
        .eq("id", data.series_id)
        .eq("kind", "series")
        .maybeSingle();
      if (!parent) throw new Error("Serie no encontrada");
      if (!canPublish("series", parent.audio, parent.license, !!data.subtitle))
        throw new Error("Cada episodio en otro idioma necesita sus subtítulos en castellano.");
      const { data: episode, error } = await db
        .from("episodes")
        .insert({
          series_id: data.series_id,
          title: data.title,
          video_url: data.video_url,
          season: data.season ?? 1,
          number: data.episode ?? 1,
        })
        .select("id")
        .single();
      if (error) throw error;
      if (data.subtitle && episode) {
        const { error: subtitleError } = await db.from("subtitles").insert({
          vod_id: parent.id,
          episode_id: episode.id,
          language: "spa",
          label: "Castellano",
          url: data.subtitle,
        });
        if (subtitleError) throw subtitleError;
      }
      return { ok: true };
    }
    const status = canPublish(data.kind, data.audio, data.license, !!data.subtitle)
      ? "pending"
      : "missing_subtitle";
    const { data: item, error } = await db
      .from("vod_items")
      .insert({
        title: data.title,
        kind: data.kind,
        year: data.year,
        audio: data.audio,
        license: data.license,
        author: data.author,
        source: data.source,
        video_url: data.video_url,
        poster: data.poster,
        status,
      })
      .select("id")
      .single();
    if (error || !item) throw new Error("No se ha podido guardar");
    await db.from("import_queue").insert({
      identifier: item.id,
      title: data.title,
      kind: data.kind,
      status,
      payload: { ...data, vod_id: item.id },
      reason: "Contenido manual pendiente de aprobación.",
    });
    return { ok: true };
  });
export const enrollAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const {
      data: { user },
      error,
    } = await context.supabase.auth.getUser();
    if (error || !user?.email || !user.email_confirmed_at)
      throw new Error("Verifica tu correo antes de entrar.");
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const { data: enrollment } = await db
      .from("admin_enrollment")
      .select("email")
      .eq("id", true)
      .single();
    if (user.email.toLowerCase() !== enrollment?.email.toLowerCase())
      throw new Error("Esta cuenta no tiene permiso para administrar RumboTV.");
    const { data: existing } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    if (existing) return { ok: true };
    const { error: insertError } = await db
      .from("user_roles")
      .insert({ user_id: context.userId, role: "admin" });
    if (insertError) throw new Error("La cuenta administradora ya está asignada.");
    return { ok: true };
  });
