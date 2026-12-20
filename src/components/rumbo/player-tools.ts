export type PlaybackFailure = "offline" | "access" | "missing" | "format" | "timeout" | "other";
export type QualityLevel = { height: number; bitrate?: number };

export function classifyPlaybackFailure(
  code?: number,
  http?: number,
  offline = false,
): PlaybackFailure {
  if (offline) return "offline";
  if (http === 401 || http === 403) return "access";
  if (http === 404 || http === 410) return "missing";
  if (http === 408 || http === 504) return "timeout";
  if (code === 3 || code === 4) return "format";
  return "other";
}

export const playbackFailureText: Record<PlaybackFailure, string> = {
  offline: "El navegador indica que no hay conexión. Conéctate y vuelve a intentarlo.",
  access: "El proveedor no ha aceptado el acceso a esta señal desde el reproductor.",
  missing: "El proveedor indica que esta señal ya no está en la dirección publicada.",
  format: "El navegador no ha podido reproducir el formato de la señal.",
  timeout: "La señal ha tardado demasiado en iniciar o ha dejado de responder.",
  other: "No se ha podido abrir la señal en este reproductor. No conocemos la causa.",
};

export function dataSaverLevel(levels: QualityLevel[]) {
  if (!levels.length) return -1;
  const byQuality = levels
    .map((l, index) => ({ index, height: l.height || Infinity, bitrate: l.bitrate || Infinity }))
    .sort((a, b) => a.height - b.height || a.bitrate - b.bitrate);
  const fitting = byQuality.filter((l) =>
    Number.isFinite(l.height) ? l.height <= 540 : l.bitrate <= 1000000,
  );
  return fitting.at(-1)?.index ?? byQuality[0]?.index ?? -1;
}

export function isHls(url: string) {
  try {
    return /\.m3u8(?:\/|$)/i.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

export function directSourceAllowed(url: string, pageProtocol: string) {
  try {
    const source = new URL(url);
    return (
      !source.username &&
      !source.password &&
      (source.protocol === "https:" || (pageProtocol === "http:" && source.protocol === "http:"))
    );
  } catch {
    return false;
  }
}

const cueTime = /^(?:(\d{2,}):)?(\d{2}):(\d{2})\.(\d{3})$/;
function millis(t: string) {
  const match = cueTime.exec(t);
  if (!match) return NaN;
  const [, hours, mins, secs, thousandths] = match;
  return (
    3600000 * Number(hours ?? 0) + 60000 * Number(mins) + 1000 * Number(secs) + Number(thousandths)
  );
}
function displayTime(n: number) {
  const pad = (value: number, length = 2) => String(value).padStart(length, "0");
  return `${pad(Math.floor(n / 3600000))}:${pad(Math.floor((n / 60000) % 60))}:${pad(
    Math.floor((n / 1000) % 60),
  )}.${pad(n % 1000, 3)}`;
}

/** Apply an offset to a WebVTT track without modifying note/style blocks or cue settings. */
export function shiftWebVtt(vtt: string, seconds: number) {
  if (!Number.isFinite(seconds) || seconds === 0) return vtt;
  const offset = Math.round(seconds * 1000);
  return vtt
    .replace(/\r\n?/g, "\n")
    .split(/\n{2,}/)
    .flatMap((block, index) => {
      if (!index || /^(NOTE(?:\s|$)|STYLE(?:\s|$)|REGION(?:\s|$))/.test(block)) return [block];
      const lines = block.split("\n");
      const at = lines[0]?.includes("-->") ? 0 : 1;
      const match = /^(\S+)[ \t]+-->[ \t]+(\S+)(.*)$/.exec(lines[at] ?? "");
      if (!match) return [block];
      const start = millis(match[1] ?? "") + offset;
      const end = millis(match[2] ?? "") + offset;
      if (!Number.isFinite(start) || !Number.isFinite(end)) return [block];
      if (end <= 0 || end <= start) return [];
      lines[at] = `${displayTime(Math.max(0, start))} --> ${displayTime(end)}${match[3] ?? ""}`;
      return [lines.join("\n")];
    })
    .join("\n\n");
}
