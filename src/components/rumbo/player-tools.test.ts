import { describe, expect, it } from "vitest";
import {
  classifyPlaybackFailure,
  dataSaverLevel,
  directSourceAllowed,
  isHls,
  shiftWebVtt,
} from "./player-tools";

describe("RumboTV direct player", () => {
  it("only accepts direct, credential-free HTTPS on the production page", () => {
    expect(directSourceAllowed("https://example.com/a.m3u8", "https:")).toBe(true);
    expect(directSourceAllowed("http://example.com/a.m3u8", "https:")).toBe(false);
    expect(directSourceAllowed("https://user:pass@example.com/a.m3u8", "https:")).toBe(false);
    expect(directSourceAllowed("data:video/mp4,abc", "https:")).toBe(false);
    expect(isHls("https://example.com/a.M3U8?sig=v")).toBe(true);
    expect(isHls("https://example.com/movie.mp4?a=.m3u8")).toBe(false);
  });

  it("only identifies known failure categories without assuming location restrictions", () => {
    expect(classifyPlaybackFailure(2)).toBe("other");
    expect(classifyPlaybackFailure(2, 403)).toBe("access");
    expect(classifyPlaybackFailure(undefined, 404)).toBe("missing");
    expect(classifyPlaybackFailure(3)).toBe("format");
    expect(classifyPlaybackFailure(2, undefined, true)).toBe("offline");
  });

  it("selects the highest compact quality or the lowest offered quality", () => {
    expect(dataSaverLevel([{ height: 1080 }, { height: 360 }, { height: 540 }])).toBe(2);
    expect(dataSaverLevel([{ height: 1080 }, { height: 720 }])).toBe(1);
    expect(
      dataSaverLevel([
        { height: 0, bitrate: 300000 },
        { height: 0, bitrate: 2500000 },
      ]),
    ).toBe(0);
    expect(dataSaverLevel([])).toBe(-1);
  });

  it("shifts VTT in either direction, keeps positioning and drops expired cues", () => {
    const input =
      "WEBVTT\n\nNOTE comment\n\n1\n00:00.500 --> 00:01.000 line:10%\nA\n\n2\n00:01.200 --> 00:03.250\nB\n";
    expect(shiftWebVtt(input, 0)).toBe(input);
    expect(shiftWebVtt(input, 2)).toContain("00:00:02.500 --> 00:00:03.000 line:10%");
    const earlier = shiftWebVtt(input, -1.5);
    expect(earlier).toContain("NOTE comment");
    expect(earlier).not.toContain("line:10%");
    expect(earlier).toContain("00:00:00.000 --> 00:00:01.750");
  });
});
