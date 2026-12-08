import { createFileRoute, useHydrated } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import {
  ShieldCheck,
  Radio,
  Film,
  ListChecks,
  Globe2,
  Plus,
  LogOut,
  RefreshCw,
  Check,
  X,
  Eye,
  EyeOff,
  Star,
  AlertCircle,
  ChevronRight,
  Download,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import {
  adminStatus,
  adminData,
  enrollAdmin,
  queueAction,
  updateChannel,
  updateVod,
  sourceAction,
  manualImport,
  addContent,
} from "@/lib/admin.functions";
import { pageHead, languageName, countryName } from "@/lib/catalog";
import { Player } from "@/components/rumbo/Player";
import { z } from "zod";
import { SubtitleUpload } from "@/components/rumbo/SubtitleUpload";
export const Route = createFileRoute("/admin")({
  head: () => pageHead("Administración"),
  component: Admin,
});
const licenses = [
  "CC BY 4.0",
  "CC BY-SA 4.0",
  "CC BY-NC 4.0",
  "CC BY-NC-SA 4.0",
  "CC BY-ND 4.0",
  "CC BY-NC-ND 4.0",
  "CC0",
  "Dominio público",
];
function Admin() {
  const hydrated = useHydrated();
  const [signedIn, setSignedIn] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [notice, setNotice] = useState("");
  const [signup, setSignup] = useState(false);
  const [busy, setBusy] = useState(false);
  const queryClient = useQueryClient();
  const getStatus = useServerFn(adminStatus);
  const getData = useServerFn(adminData);
  const enroll = useServerFn(enrollAdmin);
  const [tab, setTab] = useState("queue");
  const [queueTab, setQueueTab] = useState("pending");
  const [queuePage, setQueuePage] = useState(0);
  useEffect(() => {
    if (!hydrated) return;
    supabase.auth.getSession().then(({ data }) => {
      setSignedIn(!!data.session);
      setAuthReady(true);
    });
  }, [hydrated]);
  const status = useQuery({
    queryKey: ["admin-status"],
    queryFn: () => getStatus(),
    enabled: signedIn,
    retry: false,
  });
  const data = useQuery({
    queryKey: ["admin-data", queueTab, queuePage],
    queryFn: () => getData({ data: { status: queueTab, page: queuePage } }),
    enabled: status.data?.admin === true,
    retry: false,
  });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin-data"] });
    void queryClient.invalidateQueries({ queryKey: ["catalog"] });
  };
  const qAction = useServerFn(queueAction);
  const qMutation = useMutation({
    mutationFn: qAction,
    onSuccess: () => {
      setNotice("Contenido actualizado.");
      refresh();
    },
    onError: (e) => setNotice(e.message),
  });
  const channelFn = useServerFn(updateChannel);
  const channelMutation = useMutation({
    mutationFn: channelFn,
    onSuccess: refresh,
    onError: (e) => setNotice(e.message),
  });
  const vodFn = useServerFn(updateVod);
  const vodMutation = useMutation({
    mutationFn: vodFn,
    onSuccess: (_r, v) => {
      setNotice(
        v.data.status === "retired"
          ? "Retirado del catálogo. Ya no lo ve nadie."
          : "Publicado de nuevo en el catálogo.",
      );
      refresh();
    },
    onError: (e) => setNotice(e.message),
  });
  const sourceFn = useServerFn(sourceAction);
  const sourceMutation = useMutation({
    mutationFn: sourceFn,
    onSuccess: () => {
      setNotice("Fuente guardada.");
      refresh();
    },
    onError: (e) => setNotice(e.message),
  });
  const importFn = useServerFn(manualImport);
  const importMutation = useMutation({
    mutationFn: importFn,
    onSuccess: (r) => {
      setNotice("Actualización terminada. Revisa las propuestas en la cola.");
      refresh();
    },
    onError: (e) => setNotice(e.message),
  });
  // El catálogo base se carga por pasos para no superar el tiempo máximo del servidor.
  const [seeding, setSeeding] = useState(false);
  async function loadSeed() {
    setSeeding(true);
    let step: number | null = 0;
    try {
      while (step !== null) {
        const r = (await importFn({ data: { kind: "seed", step } })) as {
          next: number | null;
          total: number;
          message: string;
        };
        setNotice(r.next === null ? r.message : `Paso ${step + 1} de ${r.total}. ${r.message}`);
        step = r.next;
      }
      refresh();
    } catch (e) {
      setNotice(
        (e instanceof Error ? e.message : "No se ha podido cargar el catálogo.") +
          ` Pulsa de nuevo «Cargar catálogo base» para continuar; lo ya cargado no se duplica.`,
      );
    } finally {
      setSeeding(false);
    }
  }
  const addFn = useServerFn(addContent);
  const addMutation = useMutation({
    mutationFn: addFn,
    onSuccess: () => {
      setNotice("Contenido guardado en la cola de revisión.");
      refresh();
      setTab("queue");
    },
    onError: (e) => setNotice(e.message),
  });
  async function authenticate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setNotice("");
    try {
      if (signup) {
        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: window.location.origin + "/admin" },
        });
        if (error) throw error;
        setNotice("Revisa tu correo y confirma la cuenta. Después podrás iniciar sesión.");
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        await enroll();
        setSignedIn(true);
        void queryClient.invalidateQueries({ queryKey: ["admin-status"] });
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se ha podido iniciar sesión.");
    } finally {
      setBusy(false);
    }
  }
  async function signOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    setSignedIn(false);
    setNotice("");
  }
  if (!authReady)
    return (
      <main className="admin-page">
        <div className="empty-state">
          <ShieldCheck size={36} />
          <p>Comprobando acceso…</p>
        </div>
      </main>
    );
  if (!signedIn || !status.data?.admin)
    return (
      <main className="admin-page">
        <section className="admin-login">
          <ShieldCheck size={30} />
          <div className="eyebrow">ACCESO RESTRINGIDO</div>
          <h1>
            La sala de control<span className="heading-dot">.</span>
          </h1>
          <p>Solo la cuenta administradora puede revisar y publicar contenido.</p>
          {signedIn ? (
            <>
              <p>
                {status.isPending
                  ? "Comprobando permisos…"
                  : "Esta cuenta todavía no tiene permisos de administración."}
              </p>
              <button
                className="primary-button"
                onClick={async () => {
                  try {
                    await enroll();
                    await queryClient.invalidateQueries({ queryKey: ["admin-status"] });
                  } catch (e) {
                    setNotice(e instanceof Error ? e.message : "Acceso restringido");
                  }
                }}
              >
                Verificar acceso
              </button>
              <button className="text-button" onClick={() => void signOut()}>
                Cerrar sesión
              </button>
            </>
          ) : (
            <form onSubmit={authenticate}>
              <label>
                Correo electrónico
                <input
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
              <label>
                Contraseña
                <input
                  type="password"
                  autoComplete={signup ? "new-password" : "current-password"}
                  minLength={8}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
              <button type="submit" className="primary-button" disabled={busy}>
                {busy
                  ? "Comprobando…"
                  : signup
                    ? "Crear cuenta administradora"
                    : "Entrar en administración"}
                <ChevronRight size={16} />
              </button>
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  setSignup(!signup);
                  setNotice("");
                }}
              >
                {signup ? "Ya tengo cuenta" : "Activar mi cuenta por primera vez"}
              </button>
            </form>
          )}
          {notice && (
            <p className="inline-notice" role="status">
              {notice}
            </p>
          )}
        </section>
      </main>
    );
  const tabs = [
    { id: "queue", label: "Cola de revisión", icon: ListChecks },
    { id: "add", label: "Añadir contenido", icon: Plus },
    { id: "sources", label: "Fuentes", icon: Globe2 },
    { id: "channels", label: "Canales", icon: Radio },
    { id: "vod", label: "Películas y series", icon: Film },
    { id: "reports", label: "Avisos", icon: AlertCircle },
  ];
  return (
    <main className="admin-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">ADMINISTRACIÓN</div>
          <h1>
            La sala de control<span className="heading-dot">.</span>
          </h1>
          <p>Revisa, organiza y mantén la señal en marcha.</p>
        </div>
        <button className="secondary-button" onClick={() => void signOut()}>
          <LogOut size={15} /> Cerrar sesión
        </button>
      </div>
      <nav className="admin-tabs" aria-label="Secciones de administración">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => {
              setTab(t.id);
              setNotice("");
            }}
            className={tab === t.id ? "active" : ""}
          >
            <t.icon size={16} />
            {t.label}
          </button>
        ))}
      </nav>
      {notice && (
        <div className="inline-notice" role="status">
          {notice}
        </div>
      )}
      {data.isPending ? (
        <p className="admin-loading">Cargando sala de control…</p>
      ) : data.error ? (
        <p className="inline-notice">
          No se han podido cargar los datos.{" "}
          <button onClick={() => void data.refetch()}>Reintentar</button>
        </p>
      ) : (
        <>
          {tab === "queue" && (
            <>
              <div className="queue-tabs">
                {[
                  { id: "pending", label: "Pendientes" },
                  { id: "missing_subtitle", label: "Falta subtítulo" },
                  { id: "rejected", label: "Rechazados" },
                ].map((t) => (
                  <button
                    className={queueTab === t.id ? "active" : ""}
                    key={t.id}
                    onClick={() => {
                      setQueueTab(t.id);
                      setQueuePage(0);
                    }}
                  >
                    {t.label}
                    <span>{data.data?.counts[t.id] ?? 0}</span>
                  </button>
                ))}
              </div>
              <div className="queue-list">
                {data.data?.queue
                  .filter((q) => q.status === queueTab)
                  .map((q) => (
                    <QueueRow
                      key={q.id}
                      row={q}
                      onAction={(action, patch) =>
                        qMutation.mutate({ data: { id: q.id, action, ...patch } })
                      }
                      busy={qMutation.isPending}
                    />
                  ))}
                {!data.data?.queue.some((q) => q.status === queueTab) && (
                  <div className="empty-state">
                    <ListChecks size={36} />
                    <h2>La cola está al día.</h2>
                    <p>
                      No hay elementos en esta pestaña. Puedes importar nuevas propuestas desde
                      Fuentes.
                    </p>
                    <button className="secondary-button" onClick={() => setTab("sources")}>
                      Ver fuentes
                    </button>
                  </div>
                )}
              </div>
              <div className="queue-pagination">
                <button
                  className="secondary-button"
                  disabled={queuePage === 0}
                  onClick={() => setQueuePage((p) => p - 1)}
                >
                  Anterior
                </button>
                <span>
                  Página {queuePage + 1} de {Math.max(1, Math.ceil((data.data?.total ?? 0) / 50))}
                </span>
                <button
                  className="secondary-button"
                  disabled={(queuePage + 1) * 50 >= (data.data?.total ?? 0)}
                  onClick={() => setQueuePage((p) => p + 1)}
                >
                  Siguiente página
                </button>
              </div>
            </>
          )}
          {tab === "vod" && (
            <div className="admin-table">
              <div className="admin-table-heading">
                <h2>Películas y series publicadas</h2>
                <span>
                  {data.data?.vod.filter((v) => v.status === "published").length} publicadas
                </span>
              </div>
              {data.data?.vod.map((v) => (
                <div className="channel-row" key={v.id}>
                  <div>
                    <strong style={v.status === "retired" ? { opacity: 0.5 } : undefined}>
                      {v.title}
                    </strong>
                    <small>
                      {v.kind === "series" ? "Serie" : "Película"} · {languageName(v.audio)} ·{" "}
                      {v.source}
                      {v.status === "retired" ? " · Retirado" : ""}
                    </small>
                  </div>
                  <button
                    className="secondary-button"
                    disabled={vodMutation.isPending}
                    onClick={() =>
                      vodMutation.mutate({
                        data: {
                          id: v.id,
                          status: v.status === "retired" ? "published" : "retired",
                        },
                      })
                    }
                  >
                    {v.status === "retired" ? (
                      <>
                        <Eye size={15} /> Volver a publicar
                      </>
                    ) : (
                      <>
                        <EyeOff size={15} /> Retirar
                      </>
                    )}
                  </button>
                </div>
              ))}
            </div>
          )}
          {tab === "channels" && (
            <div className="admin-table">
              <div className="admin-table-heading">
                <h2>Canales del catálogo</h2>
                <span>{data.data?.channels.length} canales</span>
              </div>
              {data.data?.channels.map((c) => (
                <div className="channel-row" key={c.id}>
                  <div>
                    <strong>{c.name}</strong>
                    <small>
                      {countryName(c.country)} · {c.languages.map(languageName).join(", ")}
                    </small>
                  </div>
                  <input
                    aria-label={`País de ${c.name}`}
                    defaultValue={c.country}
                    maxLength={2}
                    onBlur={(e) => {
                      if (e.target.value !== c.country)
                        channelMutation.mutate({
                          data: { id: c.id, country: e.target.value.toUpperCase() },
                        });
                    }}
                  />
                  <select
                    aria-label={`Idioma de ${c.name}`}
                    value={c.languages[0] ?? "und"}
                    onChange={(e) =>
                      channelMutation.mutate({ data: { id: c.id, language: e.target.value } })
                    }
                  >
                    {[
                      "spa",
                      "cat",
                      "val",
                      "glg",
                      "eus",
                      "eng",
                      "fra",
                      "deu",
                      "ita",
                      "ara",
                      "und",
                    ].map((l) => (
                      <option key={l} value={l}>
                        {languageName(l)}
                      </option>
                    ))}
                  </select>
                  <button
                    className={`icon-button ${c.featured ? "favorite-active" : ""}`}
                    aria-label={`${c.featured ? "Quitar destacado de" : "Destacar"} ${c.name}`}
                    onClick={() =>
                      channelMutation.mutate({ data: { id: c.id, featured: !c.featured } })
                    }
                  >
                    <Star size={16} fill={c.featured ? "currentColor" : "none"} />
                  </button>
                  <button
                    className="icon-button"
                    aria-label={`${c.hidden ? "Mostrar" : "Ocultar"} ${c.name}`}
                    onClick={() =>
                      channelMutation.mutate({ data: { id: c.id, hidden: !c.hidden } })
                    }
                  >
                    {c.hidden ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              ))}
            </div>
          )}
          {tab === "sources" && (
            <>
              <div className="source-update-actions">
                <button
                  className="secondary-button"
                  disabled={importMutation.isPending || seeding}
                  onClick={() => void loadSeed()}
                >
                  <Download size={15} /> {seeding ? "Cargando catálogo…" : "Cargar catálogo base"}
                </button>
                <button
                  className="secondary-button"
                  disabled={importMutation.isPending}
                  onClick={() => importMutation.mutate({ data: { kind: "channels" } })}
                >
                  <RefreshCw size={15} /> Actualizar canales
                </button>
                <button
                  className="secondary-button"
                  disabled={importMutation.isPending}
                  onClick={() => importMutation.mutate({ data: { kind: "archive" } })}
                >
                  <Film size={15} /> Importar películas y series
                </button>
                <button
                  className="secondary-button"
                  disabled={importMutation.isPending}
                  onClick={() => importMutation.mutate({ data: { kind: "discovery" } })}
                >
                  <Globe2 size={15} /> Buscar nuevas fuentes
                </button>
              </div>
              {importMutation.isPending && (
                <p className="inline-notice">
                  Consultando fuentes. La actualización puede tardar unos minutos.
                </p>
              )}
              <div className="source-grid">
                {data.data?.sources.map((s) => (
                  <article className="source-card" key={s.id}>
                    <div>
                      <h3>{s.name}</h3>
                      <button
                        className={`source-switch ${s.enabled ? "enabled" : ""}`}
                        aria-label={`${s.enabled ? "Desactivar" : "Activar"} ${s.name}`}
                        onClick={() =>
                          sourceMutation.mutate({ data: { id: s.id, enabled: !s.enabled } })
                        }
                      >
                        {s.enabled ? "Activa" : "Inactiva"}
                      </button>
                    </div>
                    <p className="source-url">{s.url}</p>
                    <p>{s.note}</p>
                    <div className="source-stats">
                      <span>{s.item_count} elementos</span>
                      <span>{s.error_count} fallos</span>
                    </div>
                    <small>
                      {s.last_updated
                        ? "Actualizada: " + new Date(s.last_updated).toLocaleString("es-ES")
                        : "Pendiente de primera actualización"}
                    </small>
                  </article>
                ))}
              </div>
              <form
                className="admin-form source-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  sourceMutation.mutate({
                    data: {
                      name: String(f.get("name")),
                      url: String(f.get("url")),
                      type: String(f.get("type")),
                      country: String(f.get("country")),
                      language: String(f.get("language")),
                    },
                  });
                }}
              >
                <h2>Añadir una fuente</h2>
                <label>
                  Nombre
                  <input name="name" required />
                </label>
                <label>
                  URL HTTPS
                  <input name="url" type="url" required />
                </label>
                <div className="form-pair">
                  <label>
                    Tipo
                    <select name="type">
                      <option value="m3u">M3U / M3U8</option>
                      <option value="json">JSON</option>
                      <option value="archive">Internet Archive</option>
                      <option value="wikidata">Wikidata</option>
                    </select>
                  </label>
                  <label>
                    País por defecto
                    <input name="country" placeholder="ES" maxLength={2} />
                  </label>
                </div>
                <label>
                  Idioma por defecto
                  <select name="language">
                    {["und", "spa", "cat", "val", "glg", "eus", "eng", "fra"].map((l) => (
                      <option key={l} value={l}>
                        {languageName(l)}
                      </option>
                    ))}
                  </select>
                </label>
                <button className="primary-button" disabled={sourceMutation.isPending}>
                  Guardar fuente
                </button>
              </form>
            </>
          )}
          {tab === "add" && (
            <ContentForm
              busy={addMutation.isPending}
              onSubmit={(values) => addMutation.mutate({ data: values })}
            />
          )}
          {tab === "reports" && (
            <div className="admin-table">
              {data.data?.reports.map((r) => (
                <div className="channel-row" key={r.id}>
                  <AlertCircle size={18} />
                  <div>
                    <strong>{r.channels?.name ?? r.channel_id}</strong>
                    <small>{new Date(r.created_at).toLocaleString("es-ES")}</small>
                  </div>
                  <span>Aviso de señal</span>
                </div>
              ))}
              {!data.data?.reports.length && (
                <div className="empty-state">
                  <Check size={36} />
                  <h2>No hay avisos de señal.</h2>
                  <p>Los avisos de los espectadores aparecerán aquí.</p>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </main>
  );
}
const previewPayload = z
  .object({
    audio: z.string().optional(),
    license: z.string().optional(),
    video_url: z.string().optional(),
    author: z.string().optional(),
    source: z.string().optional(),
    subtitles: z
      .array(z.object({ url: z.string(), label: z.string(), language: z.string() }))
      .optional(),
    streams: z
      .array(z.object({ url: z.string(), quality: z.string(), priority: z.number() }))
      .optional(),
  })
  .passthrough();
function QueueRow({
  row,
  onAction,
  busy,
}: {
  row: { id: string; title: string; kind: string; payload: unknown; reason: string };
  onAction: (
    action: "approve" | "reject",
    patch: {
      license?: string;
      audio?: string;
      subtitle?: string;
      video_url?: string;
      author?: string;
      source?: string;
    },
  ) => void;
  busy: boolean;
}) {
  const parsed = previewPayload.safeParse(row.payload);
  const p = parsed.success ? parsed.data : {};
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [license, setLicense] = useState(p.license ?? "");
  const [audio, setAudio] = useState(p.audio ?? "und");
  const [subtitle, setSubtitle] = useState("");
  const [videoUrl, setVideoUrl] = useState(p.video_url ?? "");
  const [author, setAuthor] = useState(p.author ?? "");
  const [source, setSource] = useState(p.source ?? "");
  return (
    <article className="queue-row">
      <div className="queue-row-heading">
        <div className="queue-icon">
          {row.kind === "channel" ? <Radio size={20} /> : <Film size={20} />}
        </div>
        <div>
          <h3>{row.title}</h3>
          <p>
            {row.kind === "channel" ? "Canal TV" : row.kind === "series" ? "Serie" : "Película"} ·{" "}
            {languageName(audio)}
            {license && ` · ${license}`}
          </p>
        </div>
        <button className="secondary-button" onClick={() => setExpanded(!expanded)}>
          <Eye size={14} /> Vista previa
        </button>
      </div>
      <p className="queue-reason">{row.reason}</p>
      {expanded && (
        <Player
          preview
          item={{
            id: row.id,
            title: row.title,
            country: "",
            languages: [audio],
            categories: [],
            logo: "",
            live: row.kind === "channel",
            featured: false,
            streams:
              p.streams ??
              (p.video_url ? [{ url: p.video_url, quality: "Auto", priority: 0 }] : []),
            year: null,
            license,
            author: p.author ?? "",
            source: p.source ?? "",
            description: "",
            subtitles: p.subtitles ?? [],
            episodes: [],
          }}
        />
      )}
      {editing && (
        <div className="admin-form queue-edit">
          <label>
            Licencia
            <input value={license} onChange={(e) => setLicense(e.target.value)} required />
          </label>
          <label>
            Audio
            <select value={audio} onChange={(e) => setAudio(e.target.value)}>
              {["spa", "cat", "eng", "zxx", "und"].map((l) => (
                <option value={l} key={l}>
                  {languageName(l)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Vídeo HTTPS
            <input type="url" value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} />
          </label>
          <label>
            Autor
            <input value={author} onChange={(e) => setAuthor(e.target.value)} />
          </label>
          <label>
            Fuente
            <input value={source} onChange={(e) => setSource(e.target.value)} />
          </label>
          <label>
            Subtítulos en castellano (URL)
            <input type="text" value={subtitle} onChange={(e) => setSubtitle(e.target.value)} />
          </label>
          <SubtitleUpload onUpload={setSubtitle} />
        </div>
      )}
      <div className="queue-row-actions">
        <button
          className="primary-button"
          disabled={busy}
          onClick={() =>
            onAction("approve", {
              ...(license ? { license } : {}),
              audio,
              ...(subtitle ? { subtitle } : {}),
              ...(videoUrl ? { video_url: videoUrl } : {}),
              ...(author ? { author } : {}),
              ...(source ? { source } : {}),
            })
          }
        >
          <Check size={14} /> Aprobar
        </button>
        <button className="secondary-button" disabled={busy} onClick={() => onAction("reject", {})}>
          <X size={14} /> Rechazar
        </button>
        <button className="text-button" onClick={() => setEditing(!editing)}>
          {editing ? "Cerrar edición" : "Editar"}
        </button>
      </div>
    </article>
  );
}
type ContentValues = {
  title: string;
  kind: "movie" | "series";
  year: number | null;
  audio: string;
  license: string;
  author: string;
  source: string;
  video_url: string;
  poster: string;
  subtitle?: string;
  season?: number;
  episode?: number;
  series_id?: string;
};
function ContentForm({
  busy,
  onSubmit,
}: {
  busy: boolean;
  onSubmit: (values: ContentValues) => void;
}) {
  const [mode, setMode] = useState("movie");
  const [uploadedSubtitle, setUploadedSubtitle] = useState("");
  return (
    <form
      className="admin-form content-form"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        onSubmit({
          title: String(f.get("title")),
          kind: mode === "movie" ? "movie" : "series",
          year: Number(f.get("year")) || null,
          audio: String(f.get("audio")),
          license: String(f.get("license")),
          author: String(f.get("author")),
          source: String(f.get("source")),
          video_url: String(f.get("video_url")),
          poster: String(f.get("poster")),
          ...(uploadedSubtitle || f.get("subtitle")
            ? { subtitle: uploadedSubtitle || String(f.get("subtitle")) }
            : {}),
          ...(mode === "episode"
            ? {
                series_id: String(f.get("series_id")),
                season: Number(f.get("season")) || 1,
                episode: Number(f.get("episode")) || 1,
              }
            : {}),
        });
      }}
    >
      <h2>Añadir contenido libre</h2>
      <p>
        El contenido se guarda como pendiente. Revisa su licencia y sus idiomas antes de aprobarlo.
      </p>
      <label>
        Tipo
        <select value={mode} onChange={(e) => setMode(e.target.value)}>
          <option value="movie">Película</option>
          <option value="series">Serie</option>
          <option value="episode">Episodio</option>
        </select>
      </label>
      <label>
        Título
        <input name="title" required />
      </label>
      <div className="form-pair">
        <label>
          Año
          <input name="year" type="number" min={1880} max={2100} />
        </label>
        <label>
          Idioma del audio
          <select name="audio">
            {["spa", "cat", "val", "eng", "fra", "zxx", "und"].map((l) => (
              <option key={l} value={l}>
                {languageName(l)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label>
        URL de vídeo HTTPS
        <input name="video_url" type="url" required />
      </label>
      <label>
        Subtítulos en castellano (URL SRT o VTT)
        <input name="subtitle" type="url" />
      </label>
      <SubtitleUpload onUpload={setUploadedSubtitle} />
      <label>
        Licencia obligatoria
        <select name="license" required>
          <option value="">Selecciona una licencia</option>
          {licenses.map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
      </label>
      <div className="form-pair">
        <label>
          Autor
          <input name="author" required />
        </label>
        <label>
          Fuente
          <input name="source" required />
        </label>
      </div>
      <label>
        Póster (URL)
        <input name="poster" type="url" />
      </label>
      {mode === "episode" && (
        <>
          <label>
            Identificador de la serie
            <input name="series_id" required />
          </label>
          <div className="form-pair">
            <label>
              Temporada
              <input name="season" type="number" defaultValue={1} />
            </label>
            <label>
              Episodio
              <input name="episode" type="number" defaultValue={1} />
            </label>
          </div>
        </>
      )}
      <button className="primary-button" disabled={busy}>
        Guardar para revisión
      </button>
    </form>
  );
}
