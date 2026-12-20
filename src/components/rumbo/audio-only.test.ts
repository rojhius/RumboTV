import { afterEach, describe, expect, it, vi } from "vitest";
import { chooseStandaloneAudio, discoverStandaloneAudio, parseStandaloneAudio } from "./audio-only";

const source = "https://tv.example.test/live/master.m3u8";
const spanish = "https://tv.example.test/live/audio-es.m3u8";
const hls = [
  "#EXTM3U",
  '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="sound",NAME="Castellano, original",LANGUAGE="es-ES",DEFAULT=YES,URI="audio-es.m3u8"',
  '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="sound",NAME="Català",LANGUAGE="ca",DEFAULT=NO,URI="alternate/cat.M3U8?x=1"',
  '#EXT-X-STREAM-INF:BANDWIDTH=4000000,RESOLUTION=1280x720,CODECS="avc1.42001e,mp4a.40.2",AUDIO="sound"',
  "video.m3u8",
].join("\n");
const audioMedia = [
  "#EXTM3U",
  "#EXT-X-TARGETDURATION:6",
  "#EXT-X-MEDIA-SEQUENCE:420",
  "#EXTINF:6.000,",
  "audio420.aac",
].join("\n");

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Solo audio · señal independiente", () => {
  it("interpreta atributos entre comillas, las rutas y los idiomas sin tocar segmentos", () => {
    const rows = parseStandaloneAudio(hls, source);
    expect(rows).toEqual([
      {
        url: spanish,
        kind: "rendition",
        label: "Castellano, original",
        language: "es-ES",
        isDefault: true,
      },
      {
        url: "https://tv.example.test/live/alternate/cat.M3U8?x=1",
        kind: "rendition",
        label: "Català",
        language: "ca",
        isDefault: false,
      },
    ]);
    expect(chooseStandaloneAudio(rows, ["cat"])?.language).toBe("ca");
    expect(chooseStandaloneAudio(rows, ["eus"])?.language).toBe("es-ES");
  });

  it("admite variantes declaradas solo audio y excluye multiplexado, I-frames, resolución, enlaces inventados o DRM", () => {
    const master = [
      "#EXTM3U",
      '#EXT-X-STREAM-INF:BANDWIDTH=56000,CODECS="mp4a.40.5"',
      "native-audio.m3u8",
      '#EXT-X-STREAM-INF:BANDWIDTH=500000,CODECS="avc1.42e01e,mp4a.40.2"',
      "mixed.m3u8",
      '#EXT-X-STREAM-INF:BANDWIDTH=60000,RESOLUTION=192x108,CODECS="mp4a.40.5"',
      "declared-video.m3u8",
      '#EXT-X-I-FRAME-STREAM-INF:BANDWIDTH=60000,CODECS="mp4a.40.5",URI="iframes.m3u8"',
      '#EXT-X-STREAM-INF:BANDWIDTH=56000,CODECS="mp4a.40.5"',
      "//other.example.test/a.m3u8",
    ].join("\n");
    expect(parseStandaloneAudio(master, source).map((s) => s.url)).toEqual([
      "https://tv.example.test/live/native-audio.m3u8",
    ]);
    expect(
      parseStandaloneAudio(
        hls
          .replace(',URI="audio-es.m3u8"', "")
          .replace("alternate/cat.M3U8?x=1", "http://tv.example.test/live/cat.m3u8"),
        source,
      ),
    ).toEqual([]);
    expect(parseStandaloneAudio(hls.replace('AUDIO="sound"', 'AUDIO="otra"'), source)).toEqual([]);
    expect(
      parseStandaloneAudio(hls + '\n#EXT-X-SESSION-KEY:METHOD=SAMPLE-AES,URI="data:x"', source),
    ).toEqual([]);
    expect(parseStandaloneAudio(hls + "\n#EXT-X-TARGETDURATION:6", source)).toEqual([]);
    expect(parseStandaloneAudio(" " + "x".repeat(132000), source)).toEqual([]);
    expect(parseStandaloneAudio(hls, "https://nxplay.com.br/live/master.m3u8")).toEqual([]);
    expect(parseStandaloneAudio(hls, "https://localhost/live/master.m3u8")).toEqual([]);
    expect(
      parseStandaloneAudio(hls, "https://secure:secret@tv.example.test/live/master.m3u8"),
    ).toEqual([]);
  });

  it("requiere fuente aprobada exacta y solo consulta dos manifiestos sin saltarse CORS", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(hls))
      .mockResolvedValueOnce(new Response(audioMedia));
    vi.stubGlobal("fetch", fetch);
    expect(await discoverStandaloneAudio(source, [])).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
    const returned = await discoverStandaloneAudio(source, [{ url: source }], {
      preferredLanguages: ["spa"],
    });
    expect(returned?.url).toBe(spanish);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenNthCalledWith(
      1,
      source,
      expect.objectContaining({ mode: "cors", redirect: "error", credentials: "omit" }),
    );
    expect(fetch).toHaveBeenNthCalledWith(2, spanish, expect.anything());
  });

  it("no continúa con bloqueos, tamaños excesivos o rendiciones sin fragmentos", async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("CORS"))
      .mockResolvedValueOnce(new Response("x".repeat(140000)))
      .mockResolvedValueOnce(new Response(hls))
      .mockResolvedValueOnce(new Response(hls));
    vi.stubGlobal("fetch", fetch);
    for (let i = 0; i < 3; i++)
      expect(await discoverStandaloneAudio(source, [{ url: source }])).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(4);
    const signal = AbortSignal.abort();
    expect(await discoverStandaloneAudio(source, [{ url: source }], { signal })).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(4);
  });
});
