import { unofficialStream, type Media } from "./catalog";

/** Format support alone is not a successful live playback test. Only use published catalog rows. */
export function hasInternalCandidate(media: Media) {
  const sources = [
    ...media.streams.map(({ url }) => url),
    ...media.episodes.map(({ video_url }) => video_url),
  ];
  return sources.some((url) => {
    try {
      const parsed = new URL(url);
      return (
        parsed.protocol === "https:" &&
        !parsed.username &&
        !parsed.password &&
        !unofficialStream(url) &&
        /\.(m3u8|mp4)$/i.test(parsed.pathname)
      );
    } catch {
      return false;
    }
  });
}

export const viewingIntents = [
  { label: "Entérame", code: "news" },
  { label: "Ponme música", code: "music" },
  { label: "Deporte", code: "sports" },
  { label: "Quiero descubrir", code: "documentary" },
  { label: "En familia", code: "kids" },
] as const;

export type VerifiedGuide = {
  sourceName: string;
  sourceUrl: string;
  permissionRef: string;
  checkedAt: string;
  validUntil: string;
  programmes: GuideProgramme[];
};

export type ImportedGuide = {
  imported: true;
  sourceName: "Guía importada";
  checkedAt: string;
  validUntil: string;
  programmes: GuideProgramme[];
};

export type GuideData = VerifiedGuide | ImportedGuide;

export type GuideProgramme = {
  id: string;
  channelId: string;
  title: string;
  startsAt: string;
  endsAt: string;
};

function exactTime(value: string) {
  const match =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.exec(
      value,
    );
  if (!match) return NaN;
  const [year, month, day, hour, minute, second] = match.slice(1).map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  if (month < 1 || month > 12 || day < 1 || hour > 23 || minute > 59 || second > 59) return NaN;
  const calendar = new Date(Date.UTC(year, month - 1, day));
  return calendar.getUTCMonth() === month - 1 && calendar.getUTCDate() === day
    ? Date.parse(value)
    : NaN;
}

export function importGuide(
  content: string,
  allowedChannelIds: ReadonlySet<string>,
  now: number,
): ImportedGuide {
  if (new TextEncoder().encode(content).length > 512_000)
    throw new Error("El archivo supera 512 KB.");
  const value: unknown = JSON.parse(content);
  const object = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const raw = Array.isArray(value) ? value : object["programmes"];
  if (!Array.isArray(raw) || !raw.length || raw.length > 2000)
    throw new Error("El archivo debe tener entre 1 y 2.000 programas.");
  const programmes = raw
    .map((entry: unknown, index): GuideProgramme => {
      const row = entry && typeof entry === "object" ? (entry as Record<string, unknown>) : {};
      const channelId = row["channelId"];
      const title = row["title"];
      const startsAt = row["startsAt"];
      const endsAt = row["endsAt"];
      const start = typeof startsAt === "string" ? exactTime(startsAt) : NaN;
      const end = typeof endsAt === "string" ? exactTime(endsAt) : NaN;
      if (typeof channelId !== "string" || !allowedChannelIds.has(channelId))
        throw new Error(`Programa ${index + 1}: el canal no está en esta selección del catálogo.`);
      if (
        typeof title !== "string" ||
        !title.trim() ||
        title.length > 180 ||
        /[\x00-\x1f\x7f]/.test(title)
      )
        throw new Error(`Programa ${index + 1}: título inválido.`);
      if (!(
        start < end &&
        end - start <= 86400000 &&
        start > now - 7 * 86400000 &&
        end < now + 31 * 86400000
      ))
        throw new Error(
          `Programa ${index + 1}: usa horas ISO con zona horaria, inicio anterior al final y fechas próximas.`,
        );
      return {
        id: `archivo-${index + 1}`,
        channelId,
        title: title.trim(),
        startsAt: new Date(start).toISOString(),
        endsAt: new Date(end).toISOString(),
      };
    })
    .sort((a, b) => exactTime(a.startsAt) - exactTime(b.startsAt));
  const ending = new Map<string, number>();
  for (const entry of programmes) {
    if ((ending.get(entry.channelId) ?? -Infinity) > exactTime(entry.startsAt))
      throw new Error("El archivo contiene programas superpuestos para un mismo canal.");
    ending.set(entry.channelId, exactTime(entry.endsAt));
  }
  return {
    imported: true,
    sourceName: "Guía importada",
    checkedAt: new Date(now).toISOString(),
    validUntil: new Date(Math.max(now + 60000, ...ending.values())).toISOString(),
    programmes,
  };
}

export function eligibleGuide(verified: GuideData | undefined, now: number) {
  if (
    !verified?.sourceName.trim() ||
    (!("imported" in verified) &&
      (!verified.sourceUrl.startsWith("https://") || !verified.permissionRef.trim())) ||
    !(exactTime(verified.checkedAt) <= now && now < exactTime(verified.validUntil))
  )
    return [];
  return verified.programmes
    .filter(
      (entry) =>
        entry.id &&
        entry.channelId &&
        entry.title.trim() &&
        exactTime(entry.startsAt) < exactTime(entry.endsAt),
    )
    .sort((a, b) => exactTime(a.startsAt) - exactTime(b.startsAt));
}

export function guideForChannel(verified: GuideData | undefined, channelId: string, now: number) {
  const entries = eligibleGuide(verified, now).filter((entry) => entry.channelId === channelId);
  return {
    current: entries.find(
      (entry) => exactTime(entry.startsAt) <= now && now < exactTime(entry.endsAt),
    ),
    next: entries.find((entry) => now < exactTime(entry.startsAt)),
  };
}

export function remainingMinutes(entry: GuideProgramme, now: number) {
  if (!(exactTime(entry.startsAt) <= now && now < exactTime(entry.endsAt))) return null;
  return Math.ceil((exactTime(entry.endsAt) - now) / 60000);
}

const safe = (value: string) =>
  value
    .replace(/\\/g, "\\\\")
    .replace(/[\r\n]+/g, "\\n")
    .replace(/([,;])/g, "\\$1");
const stamp = (value: number) => new Date(value).toISOString().replace(/[:-]|\.\d{3}/g, "");
function fold(line: string) {
  const utf8 = new TextEncoder();
  const lines: string[] = [];
  let part = "";
  let used = 0;
  for (const char of line) {
    const size = utf8.encode(char).length;
    if (used + size > 75) {
      lines.push(part);
      part = " ";
      used = 1;
    }
    part += char;
    used += size;
  }
  return [...lines, part].join("\r\n");
}

export function programmeCalendar(
  verified: GuideData | undefined,
  programmeId: string,
  channelId: string,
  channelLabel: string,
  now: number,
) {
  const entry = eligibleGuide(verified, now).find(
    (row) => row.id === programmeId && row.channelId === channelId && exactTime(row.startsAt) > now,
  );
  if (!entry || !verified) return null;
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//RumboTV//Programacion//ES",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:${encodeURIComponent(channelId)}-${encodeURIComponent(entry.id)}-${stamp(exactTime(entry.startsAt))}@rumbotv`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(exactTime(entry.startsAt))}`,
    `DTEND:${stamp(exactTime(entry.endsAt))}`,
    `SUMMARY:${safe(entry.title)}`,
    `DESCRIPTION:${safe(`${channelLabel} · Fuente: ${verified.sourceName}. ${"imported" in verified ? "Horario del archivo, sin verificación oficial." : "Horario sujeto a cambios."}`)}`,
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ]
    .map(fold)
    .join("\r\n");
}
