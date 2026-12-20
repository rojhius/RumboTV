import { describe, expect, it } from "vitest";
import { clampLivePosition, lastSeekRange, liveWindow, secondsBehindLive } from "./live-dvr";

const native = { ready: true, nativeLive: true, hls: null, usesHls: false };
describe("real limits of live pause", () => {
  it("uses only the most recent contiguous native seek range", () => {
    const ranges = {
      length: 2,
      start: (i: number) => [5, 120][i]!,
      end: (i: number) => [80, 190][i]!,
    };
    expect(lastSeekRange(ranges)).toEqual({ start: 120, end: 190 });
    expect(liveWindow(lastSeekRange(ranges), native)).toEqual({ start: 120, edge: 190, live: 188 });
  });

  it("does not mistake live metadata on its own, a small buffer or a VOD source for real DVR", () => {
    expect(liveWindow(null, native)).toBeNull();
    expect(liveWindow({ start: 0, end: 25 }, native)).toBeNull();
    expect(liveWindow({ start: 0, end: 300 }, { ...native, nativeLive: false })).toBeNull();
    expect(liveWindow({ start: 0, end: 300 }, { ...native, ready: false })).toBeNull();
    expect(liveWindow({ start: 0, end: 300 }, { ...native, usesHls: true })).toBeNull();
  });

  it("limits the usable HLS window to the loaded live playlist", () => {
    const hls = { live: true, totalduration: 90, liveSyncPosition: 192 };
    expect(liveWindow({ start: 0, end: 200 }, { ...native, usesHls: true, hls })).toEqual({
      start: 110,
      edge: 200,
      live: 192,
    });
    expect(
      liveWindow(
        { start: 0, end: 200 },
        { ...native, usesHls: true, hls: { ...hls, totalduration: 20 } },
      ),
    ).toBeNull();
    expect(
      liveWindow(
        { start: 0, end: 200 },
        { ...native, usesHls: true, hls: { ...hls, live: false } },
      ),
    ).toBeNull();
  });

  it("clamps stale positions after the window advances", () => {
    const win = { start: 120, edge: 190, live: 188 };
    expect(clampLivePosition(win, 116)).toBe(120);
    expect(clampLivePosition(win, 191)).toBe(188);
    expect(secondsBehindLive(win, 146)).toBe(42);
    expect(secondsBehindLive(win, 110)).toBe(68);
  });
});
