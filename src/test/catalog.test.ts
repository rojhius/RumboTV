import { describe, it, expect } from "vitest";
import {
  allowedChannel,
  regionalLanguage,
  unofficialStream,
  canPublish,
  srtToVtt,
  spanishSubtitle,
  validateFilters,
  normalizeName,
  defaultSubtitles,
  isCreativeCommons,
} from "@/lib/catalog";
describe("Reglas del catálogo de RumboTV", () => {
  it("activa subtítulos por defecto para el audio no castellano", () => {
    expect(defaultSubtitles("eng")).toBe(true);
    expect(defaultSubtitles("cat")).toBe(true);
    expect(defaultSubtitles("spa")).toBe(false);
  });
  it("identifica la licencia CC también desde su URL", () => {
    expect(isCreativeCommons("http://creativecommons.org/licenses/by/4.0/")).toBe(true);
    expect(isCreativeCommons("CC BY-SA")).toBe(true);
    expect(isCreativeCommons("Dominio público")).toBe(false);
  });
  it("las películas con audio extranjero no se publican solo por tener subtítulos", () =>
    expect(canPublish("movie", "eng", "CC BY", true)).toBe(false));
  it("nunca permite canales de la blocklist", () =>
    expect(
      allowedChannel({ id: "blocked", categories: ["general"] }, new Set(["blocked"]), [
        "https://example.org/live.m3u8",
      ]),
    ).toBe(false));
  it("excluye canales NSFW", () =>
    expect(
      allowedChannel({ id: "adult", is_nsfw: true }, new Set(), ["https://example.org/live.m3u8"]),
    ).toBe(false));
  it("excluye la categoría XXX", () =>
    expect(
      allowedChannel({ id: "adult", categories: ["XXX"] }, new Set(), [
        "https://example.org/live.m3u8",
      ]),
    ).toBe(false));
  it("solo acepta HTTPS", () => {
    expect(allowedChannel({ id: "tv" }, new Set(), ["http://example.org/live.m3u8"])).toBe(false);
    expect(allowedChannel({ id: "tv" }, new Set(), ["https://example.org/live.m3u8"])).toBe(true);
  });
  it.each([
    ["TV3", "cat"],
    ["3/24", "cat"],
    ["SX3", "cat"],
    ["33", "cat"],
    ["Esport3", "cat"],
    ["IB3", "cat"],
    ["À Punt", "val"],
    ["TVG", "glg"],
    ["TVG2", "glg"],
    ["ETB1", "eus"],
    ["ETB3", "eus"],
    ["ETB2", "spa"],
  ])("asigna el idioma de %s", (name, language) => expect(regionalLanguage(name)).toBe(language));
  it("una serie inglesa sin subtítulos castellanos no se publica", () =>
    expect(canPublish("series", "eng", "CC BY", false)).toBe(false));
  it("una serie inglesa con subtítulos castellanos puede revisarse", () =>
    expect(canPublish("series", "eng", "CC BY", true)).toBe(true));
  it("una serie catalana no necesita subtítulos castellanos", () =>
    expect(canPublish("series", "cat", "CC BY", false)).toBe(true));
  it("la licencia es obligatoria", () => expect(canPublish("movie", "spa", "", false)).toBe(false));
  it("una película muda puede publicarse con licencia", () =>
    expect(canPublish("movie", "zxx", "Dominio público", false)).toBe(true));
  it("convierte los tiempos de SRT en VTT", () =>
    expect(srtToVtt("1\r\n00:00:01,000 --> 00:00:03,100\r\nHola")).toBe(
      "WEBVTT\n\n1\n00:00:01.000 --> 00:00:03.100\nHola",
    ));
  it("detecta pistas castellanas sin confundir el texto del nombre", () => {
    expect(spanishSubtitle("episode.es.srt")).toBe(true);
    expect(spanishSubtitle("episode.spanish.vtt")).toBe(true);
    expect(spanishSubtitle("episode.en.srt")).toBe(false);
    expect(spanishSubtitle("series.srt")).toBe(false);
  });
  it("mantiene los filtros compartibles en la URL", () =>
    expect(validateFilters({ pais: "ES", idioma: "cat", categoria: "sports", otro: "x" })).toEqual({
      pais: "ES",
      idioma: "cat",
      categoria: "sports",
    }));
  it("normaliza nombres para eliminar duplicados", () =>
    expect(normalizeName("À Punt")).toBe(normalizeName("A Punt")));
});
describe("retransmisiones no autorizadas", () => {
  it("descarta servidores que reemiten canales de pago", () => {
    expect(unofficialStream("https://rundle.tv/proxy5.php?src=https://x.cfd/a.m3u8")).toBe(true);
    expect(unofficialStream("https://cdnbarinas.tvzamora.com/axn/index.m3u8")).toBe(true);
  });
  it("mantiene las emisiones oficiales", () => {
    expect(unofficialStream("https://jmp2.uk/plu-5dcde437229eff00091b6c30.m3u8")).toBe(false);
    expect(unofficialStream("https://rtvelivestream.rtve.es/la1.m3u8")).toBe(false);
  });
});
