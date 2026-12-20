import { useEffect, useRef, useState } from "react";
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize,
  PictureInPicture2,
  Settings,
  Subtitles,
  SkipForward,
  SkipBack,
  RotateCcw,
  RotateCw,
  Radio,
  AlertCircle,
  Flag,
  Airplay,
} from "lucide-react";
import { discoverStandaloneAudio, type StandaloneAudio } from "./audio-only";
import type Hls from "hls.js";
import type { Media } from "@/lib/catalog";
import { srtToVtt, languageName, defaultSubtitles } from "@/lib/catalog";
import { useLibrary } from "./Library";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { reportStream } from "@/lib/library.functions";
import {
  classifyPlaybackFailure,
  dataSaverLevel,
  directSourceAllowed,
  isHls,
  playbackFailureText,
  shiftWebVtt,
  type PlaybackFailure,
  type QualityLevel,
} from "./player-tools";

import {
  clampLivePosition,
  lastSeekRange,
  liveWindow,
  secondsBehindLive,
  spanLabel,
  type LiveWindow,
} from "./live-dvr";

type NativeVideo = HTMLVideoElement & {
  webkitSupportsFullscreen?: boolean;
  webkitDisplayingFullscreen?: boolean;
  webkitEnterFullscreen?: () => void;
  webkitExitFullscreen?: () => void;
  webkitShowPlaybackTargetPicker?: () => void;
  webkitSupportsPresentationMode?: (mode: string) => boolean;
  webkitSetPresentationMode?: (mode: string) => void;
  webkitPresentationMode?: string;
};
type PlayerPrefs = {
  compactData: boolean;
  touch: boolean;
  autoNext: boolean;
  subtitles: "auto" | "on" | "off";
  subtitleSize: "small" | "normal" | "large";
  subtitleLanguage: string | null;
};
const defaults: PlayerPrefs = {
  compactData: false,
  touch: false,
  autoNext: false,
  subtitles: "auto",
  subtitleSize: "normal",
  subtitleLanguage: null,
};
// Only in-memory preferences in the current app session; never browser storage or shared SSR data.
let browserPrefs: PlayerPrefs = defaults;
function playPreference<K extends keyof PlayerPrefs>(key: K, value: PlayerPrefs[K]) {
  browserPrefs = { ...browserPrefs, [key]: value };
}
const native = (v: HTMLVideoElement | null) => v as NativeVideo | null;
const time = (seconds: number) => {
  const n = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
};
export function Player({
  item,
  onNext,
  onPrevious,
  preview = false,
}: {
  item: Media;
  onNext?: (() => void) | undefined;
  onPrevious?: (() => void) | undefined;
  preview?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const wrapper = useRef<HTMLDivElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const [dvrWindow, setDvrWindow] = useState<LiveWindow | null>(null);
  const liveProbe = useRef({ firstEdge: null as number | null, advancing: false });
  const library = useLibrary();
  const episode = !item.live
    ? item.episodes.find((e) => e.title === item.title && e.video_url === item.streams[0]?.url)
    : undefined;
  const playbackKey = episode?.id ?? item.id;
  const [prefs, setPrefs] = useState<PlayerPrefs>(defaults);
  const preference = <K extends keyof PlayerPrefs>(key: K, value: PlayerPrefs[K]) => {
    playPreference(key, value);
    setPrefs(browserPrefs);
  };
  const latestPosition = useRef(0);
  const wantPlayback = useRef(true);
  const [failure, setFailure] = useState<PlaybackFailure>("other");
  const [expanded, setExpanded] = useState(false);
  const [canPip, setCanPip] = useState(false);
  const [saverAvailable, setSaverAvailable] = useState(false);
  const [airplay, setAirplay] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [streamIndex, setStreamIndex] = useState(0);
  const [status, setStatus] = useState("loading");
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const [volume, setVolume] = useState(1);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [menu, setMenu] = useState<"quality" | "subtitles" | null>(null);
  const [levels, setLevels] = useState<QualityLevel[]>([]);
  const [quality, setQuality] = useState(-1);
  const [speed, setSpeed] = useState(1);
  const [subOn, setSubOn] = useState(defaultSubtitles(item.languages[0] ?? "und"));
  const [trackIndex, setTrackIndex] = useState(0);
  const [subtitleOffset, setSubtitleOffset] = useState(0);
  const [subtitleFiles, setSubtitleFiles] = useState<
    { text: string; label: string; language: string }[]
  >([]);
  const [tracks, setTracks] = useState<{ url: string; label: string; language: string }[]>([]);
  const [message, setMessage] = useState("");
  const [countdown, setCountdown] = useState<number | null>(null);
  const lastSaved = useRef(0);
  const resume = useRef(0);
  const historyReady = useRef(false);
  const appliedPrefs = useRef<PlayerPrefs>(defaults);
  const [ended, setEnded] = useState(false);
  const report = useServerFn(reportStream);
  const reportMutation = useMutation({
    mutationFn: report,
    onSuccess: () => setMessage("Aviso enviado. Gracias por ayudarnos a mejorar la señal."),
    onError: () => setMessage("No se ha podido enviar el aviso. Inténtalo de nuevo."),
  });
  useEffect(() => {
    setPrefs(browserPrefs);
    appliedPrefs.current = browserPrefs;
  }, []);
  useEffect(() => {
    setStreamIndex(0);
    setAttempt(0);
    setPosition(0);
    setDuration(0);
    setStatus("loading");
    setCountdown(null);
    setEnded(false);
    setMessage("");
    setSubtitleOffset(0);
    lastSaved.current = 0;
    latestPosition.current = 0;
    wantPlayback.current = true;
    resume.current = 0;
    historyReady.current = false;
    const settings = appliedPrefs.current;
    setSubOn(
      settings.subtitles === "auto"
        ? defaultSubtitles(item.languages[0] ?? "und")
        : settings.subtitles === "on",
    );
  }, [playbackKey]);
  useEffect(() => {
    if (!library.ready || preview || historyReady.current) return;
    historyReady.current = true;
    if (item.live) {
      library.remember(item.id, 0, 0);
      return;
    }
    const record = library.history.find((h) => h.id === item.id);
    const legacy = !record?.episodeId && (!episode || item.episodes[0]?.id === episode.id);
    if (!record || (!legacy && record.episodeId !== episode?.id)) return;
    const v = videoRef.current;
    const p = record.position;
    if (p > 0 && latestPosition.current < 10 && (!record.duration || p < record.duration - 5)) {
      resume.current = p;
      lastSaved.current = p;
      if (v && Number.isFinite(v.duration) && p < v.duration - 5) v.currentTime = p;
    }
  }, [library.ready, playbackKey, item.id, item.live, preview]);
  const readDvr = (video: HTMLVideoElement): LiveWindow | null => {
    if (!item.live) return null;
    const hls = hlsRef.current;
    const details = hls?.latestLevelDetails;
    const range = lastSeekRange(video.seekable);
    if (!hls && range && video.readyState >= 2) {
      const probe = liveProbe.current;
      if (probe.firstEdge === null) probe.firstEdge = range.end;
      else if (range.end >= probe.firstEdge + 2) probe.advancing = true;
    }
    return liveWindow(range, {
      ready: video.readyState >= 2,
      nativeLive: video.duration === Infinity || liveProbe.current.advancing,
      usesHls: hls != null,
      hls:
        hls && details
          ? {
              live: details.live,
              totalduration: details.totalduration,
              liveSyncPosition: hls.liveSyncPosition,
            }
          : null,
    });
  };
  const syncDvr = (video: HTMLVideoElement) => {
    const next = readDvr(video);
    setDvrWindow((previous) =>
      previous?.start === next?.start &&
      previous?.edge === next?.edge &&
      previous?.live === next?.live
        ? previous
        : next,
    );
  };
  const streamUrl = item.streams[streamIndex]?.url;
  const streamCount = item.streams.length;
  const [audioResult, setAudioResult] = useState<{
    key: string;
    track: StandaloneAudio | null;
  } | null>(null);
  const [audioWanted, setAudioWanted] = useState<string | null>(null);
  const [audioCheckingKey, setAudioCheckingKey] = useState<string | null>(null);
  const audioProbe = useRef<AbortController | null>(null);
  const audioProbeKey = playbackKey + "|" + (streamUrl ?? "");
  const audioChecking = audioCheckingKey === audioProbeKey;
  const matchedAudio = audioResult?.key === audioProbeKey ? audioResult : null;
  const activeAudio =
    matchedAudio?.track && audioWanted === audioProbeKey ? matchedAudio.track : null;
  const playbackUrl = activeAudio?.url ?? streamUrl;
  useEffect(() => {
    return () => {
      audioProbe.current?.abort();
      audioProbe.current = null;
    };
  }, [audioProbeKey]);
  const checkAudio = async () => {
    if (!item.live || !streamUrl || !isHls(streamUrl)) return;
    audioProbe.current?.abort();
    const ctl = new AbortController();
    audioProbe.current = ctl;
    setAudioCheckingKey(audioProbeKey);
    const track = await discoverStandaloneAudio(streamUrl, item.streams, {
      preferredLanguages: item.languages,
      signal: ctl.signal,
    });
    if (audioProbe.current !== ctl || ctl.signal.aborted) return;
    audioProbe.current = null;
    setAudioResult({ key: audioProbeKey, track });
    setAudioCheckingKey(null);
  };
  const setAudioMode = (only: boolean) => {
    if (only && !matchedAudio?.track) return;
    wantPlayback.current = true;
    if (only) {
      const current = videoRef.current;
      if (current) {
        current.pause();
        current.muted = false;
      }
      setMuted(false);
    }
    setPlaying(false);
    setMenu(null);
    setAudioWanted(only ? audioProbeKey : null);
  };
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let cancelled = false,
      switched = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    let retries = 0;
    liveProbe.current = { firstEdge: null, advancing: false };
    setDvrWindow(null);
    const observeDvr = () => {
      if (!cancelled && !switched && item.live && !activeAudio) syncDvr(video);
    };
    const dvrEvents = [
      "loadedmetadata",
      "durationchange",
      "progress",
      "canplay",
      "timeupdate",
      "seeked",
      "pause",
    ];
    if (item.live) dvrEvents.forEach((e) => video.addEventListener(e, observeDvr));
    // Native paused playback can keep advancing the live window without timeupdate events.
    const dvrTimer = item.live ? setInterval(observeDvr, 1000) : undefined;

    const clearWatchdog = () => {
      if (watchdog) clearTimeout(watchdog);
      watchdog = undefined;
    };
    const snapshot = () => {
      if (!item.live && Number.isFinite(video.currentTime) && video.currentTime > 0) {
        latestPosition.current = video.currentTime;
        resume.current = video.currentTime;
      }
    };
    const failover = (reason: PlaybackFailure) => {
      if (cancelled || switched) return;
      switched = true;
      if (retryTimer) clearTimeout(retryTimer);
      clearWatchdog();
      snapshot();
      setDvrWindow(null);
      setFailure(reason);
      if (!activeAudio && reason !== "offline" && streamIndex + 1 < streamCount) {
        setStatus("retrying");
        setStreamIndex(streamIndex + 1);
      } else {
        setPlaying(false);
        setStatus("error");
      }
    };
    const startWatchdog = () => {
      clearWatchdog();
      watchdog = setTimeout(
        () => failover(navigator.onLine === false ? "offline" : "timeout"),
        14000,
      );
    };
    const requestPlay = () => {
      if (!wantPlayback.current || cancelled || switched) return;
      if (typeof video.play !== "function") return;
      void video.play().catch((e: unknown) => {
        if (cancelled || switched) return;
        if (e instanceof DOMException && e.name === "NotAllowedError") {
          wantPlayback.current = false;
          clearWatchdog();
          setStatus("ready");
        }
      });
    };
    setStatus("loading");
    setFailure("other");
    setLevels([]);
    setQuality(-1);
    setSaverAvailable(false);
    setAirplay(false);
    const recover = (reason: PlaybackFailure, media = false) => {
      if (cancelled || switched || retryTimer) return;
      if (["access", "missing", "offline"].includes(reason) || retries >= 1) {
        failover(reason);
        return;
      }
      retries += 1;
      snapshot();
      setStatus("retrying");
      setDvrWindow(null);
      liveProbe.current = { firstEdge: null, advancing: false };
      retryTimer = setTimeout(() => {
        retryTimer = undefined;
        if (cancelled || switched) return;
        const hls = hlsRef.current;
        if (media && hls) hls.recoverMediaError();
        else if (hls && playbackUrl) hls.loadSource(playbackUrl);
        else {
          video.load();
          requestPlay();
        }
      }, 1000);
    };
    const nativeError = () =>
      recover(classifyPlaybackFailure(video.error?.code, undefined, navigator.onLine === false));
    const onReady = () => {
      if (cancelled || switched) return;
      clearWatchdog();
      retries = 0;
      if (retryTimer) clearTimeout(retryTimer);
      retryTimer = undefined;
      setStatus("ready");
    };
    const onMetadata = () => {
      if (cancelled || switched) return;
      const from = Math.max(resume.current, latestPosition.current);
      if (!item.live && from > 0 && from < video.duration - 5) video.currentTime = from;
      if (!wantPlayback.current) onReady();
      const v = native(video);
      setCanPip(
        Boolean(
          (document.pictureInPictureEnabled &&
            typeof video.requestPictureInPicture === "function") ||
          v?.webkitSupportsPresentationMode?.("picture-in-picture"),
        ),
      );
      setAirplay(!hlsRef.current && Boolean(v?.webkitShowPlaybackTargetPicker));
    };
    const onWaiting = () => {
      if (cancelled || switched || video.paused || !wantPlayback.current) return;
      setStatus("buffering");
      if (!watchdog) startWatchdog();
    };
    const onPlay = () => {
      if (cancelled || switched) return;
      if (!watchdog) startWatchdog();
    };
    const onPause = () => {
      if (!wantPlayback.current) clearWatchdog();
    };
    video.addEventListener("error", nativeError);
    video.addEventListener("playing", onReady);
    video.addEventListener("canplay", onReady);
    video.addEventListener("loadedmetadata", onMetadata);
    video.addEventListener("waiting", onWaiting);
    video.addEventListener("play", onPlay);
    video.addEventListener("pause", onPause);
    const start = async () => {
      if (!playbackUrl || !directSourceAllowed(playbackUrl, location.protocol)) {
        failover("format");
        return;
      }
      const nativeHls = !!video.canPlayType("application/vnd.apple.mpegurl");
      const appleWebkit =
        /AppleWebKit/.test(navigator.userAgent) &&
        /iP(?:ad|hone|od)|Macintosh/.test(navigator.userAgent) &&
        nativeHls;
      if (!isHls(playbackUrl) || appleWebkit) {
        video.src = playbackUrl;
        video.load();
        requestPlay();
        return;
      }
      try {
        const { default: HlsClass } = await import("hls.js");
        if (cancelled || switched) return;
        if (!HlsClass.isSupported()) {
          if (!nativeHls) {
            failover("format");
            return;
          }
          video.src = playbackUrl;
          video.load();
          requestPlay();
          return;
        }
        const hls = new HlsClass({
          maxBufferLength: appliedPrefs.current.compactData ? 12 : 30,
          manifestLoadingTimeOut: 9000,
          manifestLoadingMaxRetry: 1,
          levelLoadingMaxRetry: 1,
          fragLoadingMaxRetry: 2,
        });
        hlsRef.current = hls;
        hls.on(HlsClass.Events.MANIFEST_PARSED, () => {
          if (cancelled || switched) return;
          const offered = hls.levels.map((l) => ({ height: l.height, bitrate: l.bitrate }));
          hls.autoLevelCapping = appliedPrefs.current.compactData ? dataSaverLevel(offered) : -1;
          setLevels(offered);
          setSaverAvailable(offered.length > 1);
          requestPlay();
        });
        hls.on(HlsClass.Events.LEVEL_UPDATED, observeDvr);
        hls.on(HlsClass.Events.ERROR, (_, data) => {
          if (!data.fatal) return;
          const reason = classifyPlaybackFailure(
            data.type === HlsClass.ErrorTypes.MEDIA_ERROR ? 3 : undefined,
            data.response?.code,
            navigator.onLine === false,
          );
          recover(reason, data.type === HlsClass.ErrorTypes.MEDIA_ERROR);
        });
        hls.loadSource(playbackUrl);
        hls.attachMedia(video);
      } catch {
        if (!cancelled) failover("format");
      }
    };
    startWatchdog();
    void start();
    return () => {
      cancelled = true;
      if (dvrTimer) clearInterval(dvrTimer);
      if (item.live) dvrEvents.forEach((e) => video.removeEventListener(e, observeDvr));
      if (retryTimer) clearTimeout(retryTimer);
      clearWatchdog();
      video.removeEventListener("error", nativeError);
      video.removeEventListener("playing", onReady);
      video.removeEventListener("canplay", onReady);
      video.removeEventListener("loadedmetadata", onMetadata);
      video.removeEventListener("waiting", onWaiting);
      video.removeEventListener("play", onPlay);
      video.removeEventListener("pause", onPause);
      hlsRef.current?.destroy();
      hlsRef.current = null;
      video.removeAttribute("src");
      video.load();
    };
  }, [playbackKey, streamIndex, playbackUrl, streamCount, attempt, item.live, activeAudio]);
  useEffect(() => {
    appliedPrefs.current = prefs;
    if (!prefs.autoNext) setCountdown(null);
    const hls = hlsRef.current;
    if (hls) {
      hls.config.maxBufferLength = prefs.compactData ? 12 : 30;
      hls.autoLevelCapping = prefs.compactData ? dataSaverLevel(levels) : -1;
      if (prefs.compactData && quality !== -1) {
        hls.currentLevel = -1;
        setQuality(-1);
      }
    }
  }, [prefs, levels]);
  const subtitlesKey = JSON.stringify(item.subtitles);
  useEffect(() => {
    let cancelled = false;
    const ctl = new AbortController();
    const timeout = setTimeout(() => ctl.abort(), 10000);
    setSubtitleFiles([]);
    Promise.all(
      (JSON.parse(subtitlesKey) as Media["subtitles"]).map(async (s) => {
        try {
          if (!directSourceAllowed(s.url, location.protocol)) return null;
          const res = await fetch(s.url, { signal: ctl.signal });
          if (!res.ok) return null;
          const text = (await res.text()).replace(/^\uFEFF/, "");
          return {
            label: s.label,
            language: s.language,
            text: text.startsWith("WEBVTT") ? text : srtToVtt(text),
          };
        } catch {
          return null;
        }
      }),
    ).then((t) => {
      if (!cancelled) setSubtitleFiles(t.filter((x): x is NonNullable<typeof x> => x !== null));
      clearTimeout(timeout);
    });
    return () => {
      cancelled = true;
      ctl.abort();
      clearTimeout(timeout);
    };
  }, [playbackKey, subtitlesKey]);
  useEffect(() => {
    const blobs = subtitleFiles.map((s) => ({
      label: s.label,
      language: s.language,
      url: URL.createObjectURL(
        new Blob([shiftWebVtt(s.text, subtitleOffset)], { type: "text/vtt" }),
      ),
    }));
    setTracks(blobs);
    return () => blobs.forEach((s) => URL.revokeObjectURL(s.url));
  }, [subtitleFiles, subtitleOffset]);
  useEffect(() => {
    const requested = prefs.subtitleLanguage;
    const match = requested ? tracks.findIndex((t) => t.language === requested) : -1;
    const spanish = tracks.findIndex((t) => ["spa", "es", "es-ES"].includes(t.language));
    setTrackIndex(match >= 0 ? match : spanish >= 0 ? spanish : 0);
  }, [tracks, prefs.subtitleLanguage]);
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const update = () => {
      for (let i = 0; i < v.textTracks.length; i++) {
        const track = v.textTracks[i];
        if (track) track.mode = subOn && i === trackIndex ? "showing" : "disabled";
      }
    };
    update();
    v.addEventListener("loadeddata", update);
    return () => v.removeEventListener("loadeddata", update);
  }, [subOn, tracks, trackIndex]);
  const seekLive = (
    positionFor: (window: LiveWindow, current: number) => number,
    resumeLive = false,
  ) => {
    const video = videoRef.current;
    if (!video) return;
    const win = readDvr(video);
    if (!win) return;
    try {
      const target = clampLivePosition(win, positionFor(win, video.currentTime));
      video.currentTime = target;
      setPosition(target);
      syncDvr(video);
      setMessage("");
      if (resumeLive && video.paused) {
        wantPlayback.current = true;
        void video.play().catch(() => setMessage("Pulsa Reproducir para reanudar el directo."));
      }
    } catch {
      setMessage("La ventana de la emisión se ha movido. Prueba de nuevo.");
      syncDvr(video);
    }
  };
  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      wantPlayback.current = true;
      setMessage("");
      if (status === "error") {
        if (activeAudio) setAttempt((n) => n + 1);
        else retry();
        return;
      }
      const win = activeAudio ? null : readDvr(v);
      if (win && v.currentTime < win.start && v.currentTime > 0) {
        try {
          v.currentTime = win.start;
          setMessage("Ese momento ya no está disponible. Se reanuda desde el punto más antiguo.");
        } catch {
          /* the browser can still resume playback autonomously */
        }
      }
      void v
        .play()
        .catch(() =>
          setMessage("No se pudo iniciar. Si la señal sigue sin responder, prueba Reintentar."),
        );
    } else {
      wantPlayback.current = false;
      v.pause();
      if (status === "buffering") setStatus("ready");
    }
  };
  const jump = (delta: number) => {
    const v = videoRef.current;
    if (v && Number.isFinite(v.duration))
      v.currentTime = Math.max(0, Math.min(v.duration, v.currentTime + delta));
  };
  const fullscreen = () => {
    const v = native(videoRef.current);
    const el = wrapper.current;
    if (expanded) {
      setExpanded(false);
      return;
    }
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
      return;
    }
    if (v?.webkitDisplayingFullscreen) {
      try {
        v.webkitExitFullscreen?.();
      } catch {
        setExpanded(false);
      }
      return;
    }
    if (el?.requestFullscreen && document.fullscreenEnabled) {
      void el.requestFullscreen().catch(() => setExpanded(true));
      return;
    }
    if (v?.webkitEnterFullscreen && v.webkitSupportsFullscreen && v.readyState > 0) {
      try {
        v.webkitEnterFullscreen();
        return;
      } catch {
        /* use the in-page view below */
      }
    }
    setExpanded(true);
  };
  const togglePip = () => {
    const v = native(videoRef.current);
    if (!v || v.readyState === 0) return;
    if (document.pictureInPictureElement) {
      void document.exitPictureInPicture().catch(() => {});
    } else if (
      document.pictureInPictureEnabled &&
      typeof v.requestPictureInPicture === "function"
    ) {
      void v
        .requestPictureInPicture()
        .catch(() => setMessage("No se pudo abrir la imagen flotante en este momento."));
    } else if (v.webkitSupportsPresentationMode?.("picture-in-picture")) {
      try {
        v.webkitSetPresentationMode?.(
          v.webkitPresentationMode === "picture-in-picture" ? "inline" : "picture-in-picture",
        );
      } catch {
        setMessage("No se pudo abrir la imagen flotante en este momento.");
      }
    }
  };
  const openAirplay = () => {
    try {
      native(videoRef.current)?.webkitShowPlaybackTargetPicker?.();
    } catch {
      setMessage("No se pudo abrir el selector de AirPlay.");
    }
  };
  const toggleSubtitles = () => {
    if (!tracks.length) return;
    preference("subtitles", subOn ? "off" : "on");
    setSubOn(!subOn);
  };
  const toggleMute = () => {
    const v = videoRef.current;
    if (v) {
      v.muted = !v.muted;
      setMuted(v.muted);
    }
  };
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (expanded && e.key === "Escape") {
        setExpanded(false);
        return;
      }
      if (!target || !wrapper.current?.contains(target)) return;
      if (e.key === "Escape" && menu) {
        setMenu(null);
        return;
      }
      if (
        ["INPUT", "SELECT", "TEXTAREA", "BUTTON", "A"].includes(target.tagName) ||
        target.closest('[contenteditable], [role="dialog"]')
      )
        return;
      switch (e.key.toLowerCase()) {
        case " ":
          e.preventDefault();
          togglePlay();
          break;
        case "f":
          fullscreen();
          break;
        case "m":
          toggleMute();
          break;
        case "c":
          toggleSubtitles();
          break;
        case "arrowright":
          if (!item.live || dvrWindow) {
            e.preventDefault();
            if (item.live) seekLive((_, current) => current + 10);
            else jump(10);
          }
          break;
        case "arrowleft":
          if (!item.live || dvrWindow) {
            e.preventDefault();
            if (item.live) seekLive((_, current) => current - 10);
            else jump(-10);
          }
          break;
        case "end":
          if (item.live && dvrWindow) {
            e.preventDefault();
            seekLive((win) => win.live, true);
          }
          break;
        case "arrowup":
          if (item.live) {
            e.preventDefault();
            onPrevious?.();
          }
          break;
        case "arrowdown":
          if (item.live) {
            e.preventDefault();
            onNext?.();
          }
          break;
      }
    };
    document.addEventListener("keydown", handle);
    return () => document.removeEventListener("keydown", handle);
  }, [playbackKey, onNext, onPrevious, expanded, menu, tracks.length, subOn, status, dvrWindow]);
  useEffect(() => {
    if (countdown === null || !prefs.autoNext || !episode || !onNext) return;
    if (countdown === 0) {
      onNext?.();
      setCountdown(null);
      return;
    }
    const t = setTimeout(() => setCountdown((s) => (s === null ? null : s - 1)), 1000);
    return () => clearTimeout(t);
  }, [countdown, prefs.autoNext, episode?.id, onNext]);
  const retry = (index = 0) => {
    wantPlayback.current = true;
    setStreamIndex(index);
    setAttempt((n) => n + 1);
    setStatus("loading");
  };
  const largeTouch = prefs.touch
    ? " [&_.controls-row]:flex-wrap [&_.controls-row>button]:!h-11 [&_.controls-row>button]:!min-w-11 [&_.player-menu_button]:!min-h-11"
    : "";
  const fullView = expanded ? " !fixed !inset-0 z-[120] !aspect-auto !rounded-none !border-0" : "";
  const dvr =
    item.live && !activeAudio && (status === "ready" || status === "buffering") ? dvrWindow : null;
  const delayed = dvr ? secondsBehindLive(dvr, position) : 0;
  const dvrSliderStart = dvr ? Math.ceil(dvr.start) : 0;
  const dvrSliderEnd = dvr ? Math.floor(dvr.live) : 1;
  const liveBadge =
    status === "error"
      ? "SIN SEÑAL"
      : status !== "ready" && status !== "buffering"
        ? "SINTONIZANDO"
        : !playing
          ? "PAUSADO"
          : dvr && delayed > 4
            ? "EN DIFERIDO"
            : "EN DIRECTO";
  return (
    <div
      className={`player-wrapper subtitles-${prefs.subtitleSize} max-sm:[&_.controls-row]:flex-wrap max-sm:[&_.controls-row>button]:!h-11 max-sm:[&_.controls-row>button]:!min-w-10 max-sm:[&_.volume-range]:hidden${largeTouch}${fullView}`}
      ref={wrapper}
      data-testid="video-player"
      role="group"
      aria-label="Controles del reproductor; enfoca este marco para usar los atajos"
      tabIndex={0}
    >
      <video
        ref={videoRef}
        aria-label={activeAudio ? `Audio de ${item.title}` : `Reproductor de ${item.title}`}
        playsInline
        x-webkit-airplay="allow"
        muted={muted}
        preload="none"
        onClick={togglePlay}
        onPlaying={() => {
          setPlaying(true);
          setEnded(false);
        }}
        onPause={() => setPlaying(false)}
        onLoadedMetadata={() => {
          const v = videoRef.current;
          if (v) {
            setDuration(Number.isFinite(v.duration) ? v.duration : 0);
            v.playbackRate = speed;
          }
        }}
        onTimeUpdate={() => {
          const v = videoRef.current;
          if (!v) return;
          setPosition(v.currentTime);
          latestPosition.current = v.currentTime;
          if (!item.live && !preview && v.currentTime - lastSaved.current > 10) {
            lastSaved.current = v.currentTime;
            library.remember(
              item.id,
              v.currentTime,
              Number.isFinite(v.duration) ? v.duration : 0,
              episode?.id,
            );
          }
        }}
        onEnded={() => {
          setPlaying(false);
          const v = videoRef.current;
          if (!item.live && !preview && v && Number.isFinite(v.duration) && v.duration > 0) {
            library.remember(item.id, v.duration, v.duration, episode?.id);
          }
          if (onNext && episode && !preview) {
            setEnded(true);
            if (prefs.autoNext) setCountdown(10);
          }
        }}
      >
        {(activeAudio ? [] : tracks).map((s, i) => (
          <track
            key={s.url}
            src={s.url}
            kind="subtitles"
            srcLang={s.language === "spa" ? "es" : s.language}
            label={s.label}
            default={subOn && i === trackIndex}
          />
        ))}
      </video>
      {activeAudio && (
        <div
          className="pointer-events-none absolute inset-0 grid place-content-center gap-2 text-center"
          aria-hidden="true"
        >
          <Radio size={30} className="mx-auto text-primary" />
          <span className="text-sm font-bold">
            {playing ? "Solo audio · En directo" : "Solo audio"}
          </span>
          <span className="text-xs text-muted-foreground">{item.title}</span>
        </div>
      )}
      {status === "error" ? (
        <div
          className="player-state overflow-auto justify-start max-sm:!pb-2 max-sm:!pt-2 sm:justify-center"
          role="status"
        >
          <AlertCircle size={32} />
          <h2>
            {activeAudio
              ? "No se ha podido reproducir la pista de audio"
              : item.live
                ? "Este canal no está disponible ahora mismo"
                : "No se ha podido cargar el vídeo"}
          </h2>
          <p>{playbackFailureText[failure]}</p>
          <div className="player-error-actions">
            {activeAudio ? (
              <button onClick={() => setAudioMode(false)}>Volver al vídeo</button>
            ) : (
              <button onClick={() => retry()}>
                <RotateCcw size={15} /> Reintentar
              </button>
            )}
            {onNext && item.live && (
              <button onClick={onNext}>
                <SkipForward size={15} /> Siguiente canal
              </button>
            )}
          </div>
          {item.live && !preview && !library.loadFailed && library.token && (
            <button
              className="report-button"
              disabled={reportMutation.isPending}
              onClick={() => reportMutation.mutate({ data: { id: item.id, token: library.token } })}
            >
              <Flag size={12} /> Avisar de que no funciona
            </button>
          )}
        </div>
      ) : ["loading", "retrying", "buffering"].includes(status) ? (
        <div className="player-state loading-state">
          <Radio size={30} />
          <span>
            {status === "retrying"
              ? "Reconectando con la emisión…"
              : status === "buffering"
                ? "Cargando la señal…"
                : "Sintonizando…"}
          </span>
          <small>{item.title}</small>
          {item.streams.length > 1 && (
            <small>
              Señal {streamIndex + 1} de {item.streams.length}
            </small>
          )}
        </div>
      ) : (
        !playing && (
          <button className="big-play" aria-label="Reproducir vídeo" onClick={togglePlay}>
            <Play size={32} fill="currentColor" />
          </button>
        )
      )}
      {ended && onNext && episode && (
        <div className="next-countdown" role="status">
          <span>
            {countdown !== null
              ? `Siguiente episodio en ${countdown} s`
              : "Siguiente episodio disponible"}
          </span>
          <button
            onClick={() => {
              setEnded(false);
              setCountdown(null);
              onNext();
            }}
          >
            Ver siguiente
          </button>
          <button
            onClick={() => {
              setEnded(false);
              setCountdown(null);
            }}
          >
            Cerrar
          </button>
        </div>
      )}
      {message && (
        <div className="player-message" role="status">
          {message}
        </div>
      )}
      <div className="player-controls">
        {!item.live && (
          <input
            type="range"
            className="progress-range max-sm:!h-4"
            aria-label="Posición de reproducción"
            min={0}
            max={duration || 1}
            step={1}
            value={position}
            onChange={(e) => {
              if (videoRef.current) videoRef.current.currentTime = Number(e.target.value);
            }}
          />
        )}
        {dvr && (
          <section
            aria-label="Pausa en directo"
            className="border-b border-border px-1 pb-1 text-[11px]"
          >
            <div className="flex items-center justify-between gap-2">
              <strong>Pausa en directo</strong>
              <span className="text-muted-foreground" aria-label="Posición en la emisión">
                {delayed > 4 ? `Hace ${spanLabel(delayed)}` : "Punto de directo"}
              </span>
            </div>
            <input
              type="range"
              className="progress-range !my-0 !h-5 touch-pan-x"
              aria-label="Posición dentro del directo"
              aria-valuetext={
                delayed > 4
                  ? `Hace ${spanLabel(delayed)}; ${spanLabel(dvr.live - dvr.start)} disponibles`
                  : "Punto de directo"
              }
              min={dvrSliderStart}
              max={dvrSliderEnd}
              step={1}
              value={Math.max(dvrSliderStart, Math.min(dvrSliderEnd, Math.round(position)))}
              onChange={(e) => {
                const target = Number(e.currentTarget.value);
                seekLive((win) => (target >= dvrSliderEnd ? win.live : target));
              }}
            />
            <div className="flex items-center gap-1">
              <small className="mr-auto text-muted-foreground">
                {spanLabel(dvr.live - dvr.start)} disponibles
              </small>
              <button
                type="button"
                className="inline-flex min-h-8 items-center gap-1 rounded px-2 hover:bg-secondary max-sm:min-h-10"
                aria-label="Retroceder 10 segundos en el directo"
                onClick={() => seekLive((_, current) => current - 10)}
              >
                <RotateCcw size={14} aria-hidden="true" /> −10 s
              </button>
              <button
                type="button"
                className="min-h-8 rounded px-2 font-semibold text-primary hover:bg-secondary max-sm:min-h-10"
                onClick={() => seekLive((win) => win.live, true)}
              >
                Volver al directo
              </button>
            </div>
          </section>
        )}
        <div className="controls-row">
          <button
            aria-label={
              dvr
                ? playing
                  ? "Pausar el directo"
                  : "Reanudar la emisión"
                : playing
                  ? "Pausar"
                  : "Reproducir"
            }
            onClick={togglePlay}
          >
            {playing ? <Pause size={20} /> : <Play size={20} />}
          </button>
          {item.live ? (
            <>
              <button aria-label="Canal anterior" disabled={!onPrevious} onClick={onPrevious}>
                <SkipBack size={18} />
              </button>
              <button aria-label="Siguiente canal" disabled={!onNext} onClick={onNext}>
                <SkipForward size={18} />
              </button>
            </>
          ) : (
            <>
              <button aria-label="Retroceder 10 segundos" onClick={() => jump(-10)}>
                <RotateCcw size={18} />
              </button>
              <button aria-label="Avanzar 10 segundos" onClick={() => jump(10)}>
                <RotateCw size={18} />
              </button>
            </>
          )}
          <button aria-label={muted ? "Activar sonido" : "Silenciar"} onClick={toggleMute}>
            {muted ? <VolumeX size={19} /> : <Volume2 size={19} />}
          </button>
          <input
            type="range"
            className="volume-range"
            aria-label="Volumen"
            min="0"
            max="1"
            step="0.05"
            value={muted ? 0 : volume}
            onChange={(e) => {
              const n = Number(e.target.value);
              setVolume(n);
              setMuted(n === 0);
              if (videoRef.current) {
                videoRef.current.volume = n;
                videoRef.current.muted = n === 0;
              }
            }}
          />
          {item.live ? (
            <span className="player-live px-1">
              <i aria-hidden="true" />{" "}
              {activeAudio ? (playing ? "SOLO AUDIO" : "PISTA DE AUDIO") : liveBadge}
            </span>
          ) : (
            <span className="player-time">
              {time(position)} / {time(duration)}
            </span>
          )}
          <div className="controls-spacer" />
          {!item.live && (
            <select
              className="speed-select"
              aria-label="Velocidad de reproducción"
              value={speed}
              onChange={(e) => {
                const s = Number(e.target.value);
                setSpeed(s);
                if (videoRef.current) videoRef.current.playbackRate = s;
              }}
            >
              {[0.5, 1, 1.25, 1.5, 2].map((n) => (
                <option key={n} value={n}>
                  {n}×
                </option>
              ))}
            </select>
          )}
          {!activeAudio && tracks.length > 0 && (
            <button
              aria-label="Opciones de subtítulos"
              aria-expanded={menu === "subtitles"}
              className={subOn ? "control-active" : ""}
              onClick={() => setMenu((m) => (m === "subtitles" ? null : "subtitles"))}
            >
              <Subtitles size={20} />
            </button>
          )}
          <button
            aria-label="Ajustes de reproducción"
            aria-expanded={menu === "quality"}
            onClick={() => setMenu((m) => (m === "quality" ? null : "quality"))}
          >
            <Settings size={19} />
          </button>
          <button
            aria-label={expanded ? "Cerrar vista ampliada" : "Pantalla completa"}
            onClick={fullscreen}
          >
            <Maximize size={19} />
          </button>
        </div>
      </div>
      {menu && (
        <div
          className={`player-menu !z-20 !w-[min(calc(100%_-_24px),270px)] ${dvr ? "!bottom-[115px] max-sm:!bottom-[132px]" : "max-sm:!bottom-[85px]"}`}
          aria-label="Opciones de reproducción"
        >
          <div className="player-menu-heading">
            {menu === "quality" ? "Reproducción" : "Subtítulos"}
          </div>
          {menu === "quality" ? (
            <>
              <button aria-pressed={prefs.touch} onClick={() => preference("touch", !prefs.touch)}>
                Controles grandes: {prefs.touch ? "sí" : "no"}
              </button>
              <button
                aria-pressed={prefs.compactData}
                onClick={() => preference("compactData", !prefs.compactData)}
              >
                Ahorro de datos: {prefs.compactData ? "sí" : "no"}
              </button>
              <p className="px-2.5 pb-2 text-[10px] text-muted-foreground">
                {saverAvailable
                  ? "Prefiere hasta 540p si la señal ofrece esa calidad."
                  : "Esta señal no permite ajustar la calidad desde aquí."}
              </p>
              {episode && onNext && !preview && (
                <button
                  aria-pressed={prefs.autoNext}
                  onClick={() => preference("autoNext", !prefs.autoNext)}
                >
                  Siguiente episodio automático: {prefs.autoNext ? "sí" : "no"}
                </button>
              )}
              {item.live && streamUrl && isHls(streamUrl) && (
                <div className="border-t border-border pt-1">
                  {activeAudio ? (
                    <button type="button" onClick={() => setAudioMode(false)}>
                      Volver al vídeo
                    </button>
                  ) : matchedAudio?.track ? (
                    <button type="button" onClick={() => setAudioMode(true)}>
                      Escuchar solo audio · {matchedAudio.track.label}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void checkAudio()}
                      disabled={audioChecking}
                    >
                      {audioChecking
                        ? "Buscando una pista de audio…"
                        : matchedAudio
                          ? "Comprobar de nuevo solo audio"
                          : "Comprobar si ofrece solo audio"}
                    </button>
                  )}
                  {matchedAudio && !matchedAudio.track && (
                    <p className="px-2.5 pb-2 text-[10px] text-muted-foreground" role="status">
                      No se pudo verificar una pista separada compatible para esta señal.
                    </p>
                  )}
                  {activeAudio && (
                    <p className="px-2.5 pb-2 text-[10px] text-muted-foreground">
                      Pista: {activeAudio.label}. No se carga el vídeo.
                    </p>
                  )}
                </div>
              )}
              {canPip && !activeAudio && (
                <button className="!flex items-center gap-2" onClick={togglePip}>
                  <PictureInPicture2 size={16} />
                  Imagen flotante
                </button>
              )}
              {airplay && (
                <button className="!flex items-center gap-2" onClick={openAirplay}>
                  <Airplay size={16} />
                  Elegir dispositivo AirPlay
                </button>
              )}
              {!activeAudio && item.streams.length > 1 && (
                <>
                  <div className="player-menu-heading">Señales publicadas</div>
                  {item.streams.map((_, i) => (
                    <button
                      key={i}
                      aria-pressed={streamIndex === i}
                      className={streamIndex === i ? "control-active" : ""}
                      onClick={() => {
                        resume.current = item.live ? 0 : latestPosition.current;
                        retry(i);
                        setMenu(null);
                      }}
                    >
                      Señal {i + 1}
                      {streamIndex === i ? " · seleccionada" : ""}
                    </button>
                  ))}
                </>
              )}
              {!activeAudio && levels.length > 1 && !prefs.compactData && (
                <>
                  <div className="player-menu-heading">Calidad de vídeo</div>
                  <button
                    className={quality === -1 ? "control-active" : ""}
                    aria-pressed={quality === -1}
                    onClick={() => {
                      setQuality(-1);
                      if (hlsRef.current) hlsRef.current.currentLevel = -1;
                    }}
                  >
                    Auto
                  </button>
                  {levels.map((l, i) => (
                    <button
                      key={i}
                      aria-pressed={quality === i}
                      onClick={() => {
                        setQuality(i);
                        if (hlsRef.current) hlsRef.current.currentLevel = i;
                      }}
                      className={quality === i ? "control-active" : ""}
                    >
                      {l.height ? `${l.height}p` : `Calidad ${i + 1}`}
                    </button>
                  ))}
                </>
              )}
              <button onClick={() => setMenu(null)}>Cerrar ajustes</button>
            </>
          ) : (
            <>
              <button
                onClick={() => {
                  setSubOn(false);
                  preference("subtitles", "off");
                }}
                className={!subOn ? "control-active" : ""}
              >
                Desactivados
              </button>
              {tracks.map((t, i) => (
                <button
                  key={t.url}
                  onClick={() => {
                    setTrackIndex(i);
                    playPreference("subtitleLanguage", t.language);
                    preference("subtitles", "on");
                    setSubOn(true);
                  }}
                  className={subOn && trackIndex === i ? "control-active" : ""}
                >
                  {t.label || languageName(t.language)}
                </button>
              ))}
              <div className="player-menu-heading">Tamaño del texto</div>
              {[
                { v: "small", l: "Pequeño" },
                { v: "normal", l: "Normal" },
                { v: "large", l: "Grande" },
              ].map((s) => (
                <button
                  key={s.v}
                  onClick={() => preference("subtitleSize", s.v as PlayerPrefs["subtitleSize"])}
                  className={prefs.subtitleSize === s.v ? "control-active" : ""}
                >
                  {s.l}
                </button>
              ))}
              <div className="player-menu-heading">Sincronización</div>
              <p className="px-2.5 pb-1 text-[11px]" aria-live="polite">
                {subtitleOffset === 0
                  ? "Sin desfase"
                  : `${subtitleOffset > 0 ? "+" : ""}${subtitleOffset.toLocaleString("es-ES")} s`}
              </p>
              <button
                disabled={subtitleOffset <= -10}
                onClick={() => setSubtitleOffset((x) => Math.max(-10, x - 0.5))}
              >
                Adelantar 0,5 s
              </button>
              <button
                disabled={subtitleOffset >= 10}
                onClick={() => setSubtitleOffset((x) => Math.min(10, x + 0.5))}
              >
                Retrasar 0,5 s
              </button>
              <button disabled={!subtitleOffset} onClick={() => setSubtitleOffset(0)}>
                Restablecer desfase
              </button>
              <button onClick={() => setMenu(null)}>Cerrar subtítulos</button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
