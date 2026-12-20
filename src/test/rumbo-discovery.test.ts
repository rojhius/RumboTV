import { describe, expect, it } from "vitest";
import { validateFilters, type Media } from "@/lib/catalog";
import {
  eligibleGuide,
  guideForChannel,
  hasInternalCandidate,
  importGuide,
  programmeCalendar,
  remainingMinutes,
  type VerifiedGuide,
} from "@/lib/rumbo-discovery";

const now = Date.parse("2026-02-01T10:35:00Z");
const reference: VerifiedGuide = {
  sourceName: "Canal de prueba",
  sourceUrl: "https://example.test/guide",
  permissionRef: "LIC-FIXTURE",
  checkedAt: "2026-02-01T09:00:00Z",
  validUntil: "2026-02-01T16:00:00Z",
  programmes: [
    {
      id: "p1",
      channelId: "c1",
      title: "Informativo de la mañana",
      startsAt: "2026-02-01T11:30:00+01:00",
      endsAt: "2026-02-01T11:45:00+01:00",
    },
    {
      id: "p2",
      channelId: "c1",
      title: "Aquí, después; sin salto\nFalso",
      startsAt: "2026-02-01T11:45:00+01:00",
      endsAt: "2026-02-01T12:15:00+01:00",
    },
    {
      id: "p3",
      channelId: "other",
      title: "Otra señal",
      startsAt: "2026-02-01T11:46:00+01:00",
      endsAt: "2026-02-01T12:23:00+01:00",
    },
    {
      id: "bad",
      channelId: "c1",
      title: "Sin hora exacta",
      startsAt: "2026-02-01T12:16:00",
      endsAt: "2026-02-01T12:40:00+01:00",
    },
  ],
};
const media = (urls: string[], episodes: string[] = []): Media => ({
  id: "one",
  title: "Canal",
  live: true,
  country: "ES",
  languages: ["spa"],
  categories: [],
  logo: "",
  featured: false,
  year: null,
  license: "",
  author: "",
  source: "",
  description: "",
  subtitles: [],
  episodes: episodes.map((video_url, index) => ({
    video_url,
    id: String(index),
    title: "Episodio",
    season: 1,
    number: index + 1,
  })),
  streams: urls.map((url, priority) => ({ url, priority, quality: "Auto" })),
});

describe("descubrimiento y guía", () => {
  it("normaliza texto seguro, acentos y el filtro interno en la URL", () => {
    expect(validateFilters({ buscar: "  À  Punt%,|*¡ ", aqui: "1" })).toEqual({
      buscar: "À Punt",
      aqui: "1",
    });
    expect(validateFilters({ buscar: " ) , $ % * ", aqui: "false" })).toEqual({});
  });
  it("acepta formatos seguros incluidos en el catálogo, no webs, señuelos ni hosts excluidos", () => {
    expect(hasInternalCandidate(media(["https://example.test/live/feed.m3u8?x=1"]))).toBe(true);
    expect(hasInternalCandidate(media([], ["https://example.test/movies/film.mp4"]))).toBe(true);
    expect(hasInternalCandidate(media(["https://example.test/watch?file=video.m3u8"]))).toBe(false);
    expect(hasInternalCandidate(media(["https://nxplay.com.br/live/feed.m3u8"]))).toBe(false);
    expect(hasInternalCandidate(media(["https://user:pass@example.test/live/feed.m3u8"]))).toBe(
      false,
    );
    expect(hasInternalCandidate(media(["http://example.test/live/feed.m3u8"]))).toBe(false);
  });
  it("muestra solo horarios vigentes con hora exacta, fuente y permiso", () => {
    expect(eligibleGuide(reference, now)).toHaveLength(3);
    expect(eligibleGuide(undefined, now)).toEqual([]);
    expect(eligibleGuide({ ...reference, permissionRef: "" }, now)).toEqual([]);
    expect(eligibleGuide({ ...reference, checkedAt: "2026-02-01T10:36:00Z" }, now)).toEqual([]);
    expect(eligibleGuide(reference, Date.parse(reference.validUntil))).toEqual([]);
    const { current, next } = guideForChannel(reference, "c1", now);
    expect(current?.id).toBe("p1");
    expect(next?.id).toBe("p2");
    expect(current && remainingMinutes(current, now)).toBe(10);
    expect(next && remainingMinutes(next, now)).toBeNull();
  });
  it("solo exporta emisiones futuras verificadas, con UTC y escape de saltos", () => {
    const file = programmeCalendar(reference, "p2", "c1", "Canal", now);
    expect(file).toContain("DTSTART:20260201T104500Z\r\nDTEND:20260201T111500Z");
    expect(file).toContain("SUMMARY:Aquí\\, después\\; sin salto\\nFalso");
    expect(programmeCalendar(reference, "p1", "c1", "Canal", now)).toBeNull();
    expect(programmeCalendar(reference, "p3", "c1", "Canal", now)).toBeNull();
    expect(programmeCalendar(undefined, "p2", "c1", "Canal", now)).toBeNull();
  });
  it("importa solo los IDs visibles y conserva el origen local al exportar", () => {
    const row = { ...reference.programmes[1], title: "Noticiario local" };
    const catalog = new Set(["c1"]);
    const data = importGuide(JSON.stringify({ programmes: [row] }), catalog, now);
    expect(data).toMatchObject({ imported: true, sourceName: "Guía importada" });
    const next = guideForChannel(data, "c1", now).next;
    expect(next?.title).toBe("Noticiario local");
    expect(next && programmeCalendar(data, next.id, "c1", "Canal", now)).toContain(
      "Horario del archivo",
    );
    expect(() =>
      importGuide(JSON.stringify([{ ...row, channelId: "unknown" }]), catalog, now),
    ).toThrow("el canal no está");
    expect(() =>
      importGuide(JSON.stringify([{ ...row, endsAt: "2026-02-31T12:15:00Z" }]), catalog, now),
    ).toThrow("usa horas ISO");
    expect(() => importGuide(JSON.stringify([row, row]), catalog, now)).toThrow("superpuestos");
    expect(() => importGuide(JSON.stringify([{ ...row, title: "a\nb" }]), catalog, now)).toThrow(
      "título inválido",
    );
  });
});
