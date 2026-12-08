export type Stream = { url: string; quality: string; priority: number };
export type Subtitle = { url: string; label: string; language: string; episode_id?: string | null };
export const defaultSubtitles = (audio: string) => audio !== "spa";
export const isCreativeCommons = (license: string) =>
  /^CC\b/i.test(license) || license.includes("creativecommons.org/licenses/");
export type Media = {
  id: string;
  title: string;
  country: string;
  languages: string[];
  categories: string[];
  logo: string;
  live: boolean;
  featured: boolean;
  streams: Stream[];
  year: number | null;
  license: string;
  author: string;
  source: string;
  description: string;
  subtitles: Subtitle[];
  episodes: { id: string; title: string; season: number; number: number; video_url: string }[];
};
export type Filters = {
  pais?: string;
  idioma?: string;
  categoria?: string;
  subtitulos?: string;
  orden?: string;
};
export type Catalog = {
  items: Media[];
  featured: Media[];
  total: number;
  countries: { code: string; name: string; flag: string; continent: string; count: number }[];
  languages: { code: string; name: string }[];
};
export const categories = [
  { code: "news", name: "Noticias" },
  { code: "sports", name: "Deportes" },
  { code: "kids", name: "Infantil" },
  { code: "music", name: "Música" },
  { code: "documentary", name: "Documentales" },
  { code: "movies", name: "Cine" },
  { code: "general", name: "Generalista" },
  { code: "culture", name: "Cultura" },
];
export const languageName = (code: string) =>
  ({
    spa: "Castellano",
    cat: "Catalán",
    val: "Valenciano",
    glg: "Gallego",
    eus: "Euskera",
    eng: "Inglés",
    fra: "Francés",
    deu: "Alemán",
    ita: "Italiano",
    por: "Portugués",
    ara: "Árabe",
    jpn: "Japonés",
    zxx: "Sin diálogos",
    silent: "Mudo",
    vose: "V.O. con subtítulos en castellano",
    fin: "Finés",
    und: "Idioma no especificado",
  })[code] ?? code.toUpperCase();
export const countryName = (code: string) => {
  try {
    return new Intl.DisplayNames(["es"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
};
export const flag = (code: string) =>
  /^[A-Z]{2}$/.test(code)
    ? String.fromCodePoint(...[...code].map((c) => 127397 + c.charCodeAt(0)))
    : "";
export const categoryName = (code: string) =>
  categories.find((c) => c.code === code)?.name ??
  {
    public: "Televisión pública",
    entertainment: "Entretenimiento",
    animation: "Animación",
    classic: "Clásicos",
    series: "Series",
    weather: "Tiempo",
  }[code] ??
  "Generalista";
export function validateFilters(s: Record<string, unknown>): Filters {
  const out: Filters = {};
  for (const key of ["pais", "idioma", "categoria", "subtitulos", "orden"] as const) {
    if (typeof s[key] === "string" && s[key]) out[key] = s[key];
  }
  return out;
}
export function regionalLanguage(name: string, region = ""): string {
  const n = normalizeName(name);
  const r = normalizeName(region);
  if (["tv3", "324", "sx3", "33", "esport3", "ib3", "beteve"].some((x) => n === x)) return "cat";
  if (n === "apunt") return "val";
  if (n === "tvg" || n === "tvg2" || n === "televisiondegalicia") return "glg";
  if (n === "etb1" || n === "etb3") return "eus";
  // Marcas de las televisiones públicas en lengua cooficial (3Cat, TVG Xabarín, ETB On…).
  if (/^(3cat|super3|la2cat|24hcatalunya)/.test(n)) return "cat";
  if (/^apunt/.test(n)) return "val";
  if (/^tvg(?!2$)/.test(n) || /^galiciatv/.test(n)) return "glg";
  if (/^(etb1|etb3|hamaika|guka|goierri|oizmendi|urola|durangaldeko|xaloa)/.test(n)) return "eus";
  // TDTChannels agrupa los canales locales por comunidad: en Cataluña y Baleares emiten en catalán.
  if (/catalu|balear/.test(r)) return "cat";
  return "spa";
}
export function normalizeName(s: string) {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}
export function allowedChannel(
  c: { id: string; is_nsfw?: boolean; categories?: string[] },
  blocked: Set<string>,
  urls: string[],
) {
  return (
    !c.is_nsfw &&
    !c.categories?.some((x) => ["xxx", "adult"].includes(x.toLowerCase())) &&
    !blocked.has(c.id) &&
    urls.some((u) => u.startsWith("https://"))
  );
}
export function canPublish(
  kind: string,
  audio: string,
  license: string,
  spanishSubtitles: boolean,
) {
  if (!license.trim()) return false;
  if (kind === "series") return ["spa", "cat", "val"].includes(audio) || spanishSubtitles;
  return ["spa", "cat", "val", "zxx", "silent", "vose"].includes(audio);
}
export function srtToVtt(srt: string) {
  return (
    "WEBVTT\n\n" +
    srt
      .replace(/^\uFEFF/, "")
      .replace(/\r/g, "")
      .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, "$1.$2")
  );
}
export function spanishSubtitle(filename: string) {
  return /(?:^|[._\-\s])(es|spa|esp|spanish|español|castellano)(?:[._\-\s]|$)/i.test(filename);
}
export const pageHead = (
  title: string,
  description = "Televisión en abierto, películas y series libres. Sin registro y con reproducción integrada.",
) => ({
  meta: [
    { title: `${title} · RumboTV` },
    { name: "description", content: description },
    { property: "og:title", content: `${title} · RumboTV` },
    { property: "og:description", content: description },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary_large_image" },
  ],
});
