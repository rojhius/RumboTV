export type LiveWindow = { start: number; edge: number; live: number };
export type SeekRanges = Pick<TimeRanges, "length" | "start" | "end">;
export type HlsWindow = { live: boolean; totalduration: number; liveSyncPosition: number | null };

// Smaller seekable windows frequently represent only the ordinary playback buffer.
const MIN_DVR = 30;

export function lastSeekRange(ranges: SeekRanges): { start: number; end: number } | null {
  if (!ranges.length) return null;
  try {
    const i = ranges.length - 1;
    const start = ranges.start(i);
    const end = ranges.end(i);
    return Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end > start
      ? { start, end }
      : null;
  } catch {
    // The browser may refresh a live TimeRanges snapshot between calls.
    return null;
  }
}

export function liveWindow(
  range: { start: number; end: number } | null,
  context: { ready: boolean; nativeLive: boolean; hls: HlsWindow | null; usesHls: boolean },
): LiveWindow | null {
  if (!range || !context.ready) return null;
  const { hls, usesHls, nativeLive } = context;
  if (
    usesHls &&
    (!hls?.live || !Number.isFinite(hls.totalduration) || hls.totalduration < MIN_DVR)
  ) {
    return null;
  }
  if (!usesHls && !nativeLive) return null;
  const edge = range.end;
  const start = usesHls && hls ? Math.max(range.start, edge - hls.totalduration) : range.start;
  const proposed = hls?.liveSyncPosition;
  const nearEdge = edge - 2;
  const live =
    typeof proposed === "number" && Number.isFinite(proposed)
      ? Math.min(nearEdge, Math.max(start, proposed))
      : nearEdge;
  return live - start >= MIN_DVR ? { start, edge, live } : null;
}

export function clampLivePosition(win: LiveWindow, target: number) {
  return Math.min(win.live, Math.max(win.start, Number.isFinite(target) ? target : win.live));
}

export function secondsBehindLive(win: LiveWindow, position: number) {
  return Math.max(0, Math.round(win.live - clampLivePosition(win, position)));
}

export function spanLabel(seconds: number) {
  const n = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(n / 60);
  const rest = n % 60;
  return minutes ? `${minutes} min${rest ? ` ${rest} s` : ""}` : `${rest} s`;
}
