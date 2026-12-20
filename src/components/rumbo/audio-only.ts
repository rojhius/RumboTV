import { unofficialStream } from "@/lib/catalog";

export type StandaloneAudio = {
  url: string;
  kind: "rendition" | "variant";
  label: string;
  language: string;
  isDefault: boolean;
};

const manifestLimits = { bytes: 128 * 1024, lines: 2500, timeoutMs: 4800 };
const audioCodecs = /^(?:mp4a\.[0-9a-f.]+|aac|ac-3|ec-3|ac-4|opus|flac|mp3|alac|vorbis)$/i;
const languageAlias: Record<string, string> = {
  spa: "es",
  cat: "ca",
  val: "ca",
  eng: "en",
  fra: "fr",
  fre: "fr",
  deu: "de",
  ger: "de",
  por: "pt",
  ita: "it",
  eus: "eu",
  glg: "gl",
  ara: "ar",
  jpn: "ja",
};
const languageKey = (language: string) => {
  const part = language.toLowerCase().split(/[-_]/)[0] ?? "";
  return languageAlias[part] ?? part;
};

function trustedHttps(raw: string, base?: URL) {
  try {
    const url = new URL(raw, base);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.hash ||
      url.hostname === "localhost" ||
      url.hostname.endsWith(".localhost") ||
      url.hostname.endsWith(".local") ||
      url.hostname.includes(":") ||
      /^\d+\.\d+\.\d+\.\d+$/.test(url.hostname) ||
      unofficialStream(url.href) ||
      (base && url.origin !== base.origin)
    )
      return null;
    return url;
  } catch {
    return null;
  }
}

/** Strict, bounded RFC 8216 attribute lists. Do not split quoted CODECS or channel names on commas. */
function attributes(value: string) {
  const result = new Map<string, string>();
  const token = /([A-Z0-9-]+)=("[^"\r\n]*"|[^",\s]+)(,|$)/y;
  let index = 0;
  while (index < value.length) {
    token.lastIndex = index;
    const match = token.exec(value);
    if (!match) return new Map<string, string>();
    const [, key, raw] = match;
    if (!key || !raw || result.has(key)) return new Map<string, string>();
    result.set(key, raw.startsWith('"') ? raw.slice(1, -1) : raw);
    index = token.lastIndex;
    if (match[3] === "," && index === value.length) return new Map<string, string>();
  }
  return result;
}

function readLines(manifest: string) {
  if (new TextEncoder().encode(manifest).length > manifestLimits.bytes) return [];
  const lines = manifest
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.trim());
  return lines[0] === "#EXTM3U" && lines.length <= manifestLimits.lines ? lines : [];
}

function playlistUrl(uri: string, url: URL) {
  if (!uri || uri.length > 2000 || uri.includes("{") || /^#/.test(uri)) return null;
  const target = trustedHttps(uri, url);
  // A URL without this suffix could be HLS (by MIME type) but may not be routed to HLS by this player.
  return target && /\.m3u8$/i.test(target.pathname) ? target : null;
}

function protectedPlaylist(lines: string[]) {
  return lines.some((line) => {
    const tag = line.startsWith("#EXT-X-SESSION-KEY:")
      ? "#EXT-X-SESSION-KEY:"
      : line.startsWith("#EXT-X-KEY:")
        ? "#EXT-X-KEY:"
        : "";
    return !!tag && attributes(line.slice(tag.length)).get("METHOD") !== "NONE";
  });
}

/** Standalone audio must be explicit in the broadcaster's master; muxed or guessed URLs never qualify. */
export function parseStandaloneAudio(manifest: string, sourceUrl: string): StandaloneAudio[] {
  const base = trustedHttps(sourceUrl);
  const lines = readLines(manifest);
  if (
    !base ||
    !lines.length ||
    protectedPlaylist(lines) ||
    lines.some((line) => /^#EXTINF:|^#EXT-X-(?:TARGETDURATION|MEDIA-SEQUENCE):/.test(line))
  )
    return [];

  const referenced = new Set<string>();
  const renditions: { group: string; audio: StandaloneAudio }[] = [];
  const variants: StandaloneAudio[] = [];
  for (const [index, line] of lines.entries()) {
    if (line.startsWith("#EXT-X-STREAM-INF:")) {
      const props = attributes(line.slice("#EXT-X-STREAM-INF:".length));
      const target = playlistUrl(lines[index + 1] ?? "", base);
      const bandwidth = props.get("BANDWIDTH") ?? "";
      if (!target || target.href === base.href || !/^[1-9]\d{0,12}$/.test(bandwidth)) continue;
      const group = props.get("AUDIO");
      if (group) referenced.add(group);
      const codecs = (props.get("CODECS") ?? "").split(",").map((codec) => codec.trim());
      if (
        group ||
        props.has("VIDEO") ||
        props.has("RESOLUTION") ||
        props.has("FRAME-RATE") ||
        !codecs.every((codec) => audioCodecs.test(codec))
      )
        continue;
      variants.push({
        url: target.href,
        kind: "variant",
        label: "Audio original",
        language: "",
        isDefault: false,
      });
    } else if (line.startsWith("#EXT-X-MEDIA:")) {
      const props = attributes(line.slice("#EXT-X-MEDIA:".length));
      const group = props.get("GROUP-ID");
      const label = props.get("NAME");
      const target = playlistUrl(props.get("URI") ?? "", base);
      if (props.get("TYPE") !== "AUDIO" || !group || !label || !target || target.href === base.href)
        continue;
      renditions.push({
        group,
        audio: {
          url: target.href,
          kind: "rendition",
          label: label.slice(0, 100),
          language: (props.get("LANGUAGE") ?? "").slice(0, 32),
          isDefault: props.get("DEFAULT") === "YES",
        },
      });
    }
  }
  const sources = [
    ...renditions.filter(({ group }) => referenced.has(group)).map(({ audio }) => audio),
    ...variants,
  ];
  return sources.filter(
    (source, i) => sources.findIndex((other) => other.url === source.url) === i,
  );
}

export function chooseStandaloneAudio(
  candidates: StandaloneAudio[],
  preferredLanguages: readonly string[] = [],
) {
  const valid = preferredLanguages.map(languageKey).filter(Boolean);
  for (const language of valid) {
    const match =
      candidates.find(
        (candidate) => languageKey(candidate.language) === language && candidate.isDefault,
      ) ?? candidates.find((candidate) => languageKey(candidate.language) === language);
    if (match) return match;
  }
  return candidates.find((candidate) => candidate.isDefault) ?? candidates[0] ?? null;
}

function isStandaloneMedia(text: string) {
  const lines = readLines(text);
  if (
    !lines.length ||
    protectedPlaylist(lines) ||
    lines.some((line) =>
      /^#EXT-X-(?:STREAM-INF|I-FRAME-STREAM-INF|I-FRAMES-ONLY|SESSION-KEY|MEDIA:)/.test(line),
    )
  )
    return false;
  return lines.some((line, i) => {
    const length = /^#EXTINF:([\d.]+),/.exec(line)?.[1];
    if (!length || !(Number(length) > 0)) return false;
    const uri = lines.slice(i + 1).find((part) => part && !part.startsWith("#"));
    return !!uri && !/\.(?:m4v|webm|mov)(?:[?#]|$)/i.test(uri);
  });
}

async function smallManifest(url: URL, signal: AbortSignal) {
  const response = await fetch(url.href, {
    method: "GET",
    signal,
    mode: "cors",
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
  });
  if (
    !response.ok ||
    response.redirected ||
    !response.body ||
    (response.url && response.url !== url.href) ||
    Number(response.headers.get("content-length")) > manifestLimits.bytes
  ) {
    if (response.body) await response.body.cancel().catch(() => undefined);
    return "";
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let text = "";
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) return text + decoder.decode();
      bytes += next.value.byteLength;
      if (bytes > manifestLimits.bytes) {
        void reader.cancel().catch(() => undefined);
        return "";
      }
      text += decoder.decode(next.value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

/**
 * Browser-only opt-in probe. At most two playlist requests total, no segments, no proxies,
 * no redirects, no DRM, and no retry on blocked or unavailable hosts. The caller must pass the
 * selected item’s approved source list, not user-entered URLs. Playback capability is not implied.
 */
export async function discoverStandaloneAudio(
  sourceUrl: string,
  approvedSources: readonly { url: string }[],
  options: { preferredLanguages?: readonly string[]; signal?: AbortSignal } = {},
): Promise<StandaloneAudio | null> {
  const base = trustedHttps(sourceUrl);
  if (
    !base ||
    !/\.m3u8$/i.test(base.pathname) ||
    !approvedSources.some((source) => source.url === sourceUrl) ||
    options.signal?.aborted
  )
    return null;
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, manifestLimits.timeoutMs);
  options.signal?.addEventListener("abort", abort, { once: true });
  try {
    const picked = chooseStandaloneAudio(
      parseStandaloneAudio(await smallManifest(base, controller.signal), base.href),
      options.preferredLanguages,
    );
    if (!picked || controller.signal.aborted) return null;
    const target = trustedHttps(picked.url, base);
    if (!target) return null;
    const audio = await smallManifest(target, controller.signal);
    return !controller.signal.aborted && isStandaloneMedia(audio) ? picked : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", abort);
  }
}
