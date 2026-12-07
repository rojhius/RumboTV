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
} from "lucide-react";
import type Hls from "hls.js";
import type { Media } from "@/lib/catalog";
import { srtToVtt, languageName, defaultSubtitles } from "@/lib/catalog";
import { useLibrary } from "./Library";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { reportStream } from "@/lib/library.functions";
const time = (seconds: number) => {
  const n = Math.max(0, Math.floor(seconds));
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
  const library = useLibrary();
  const [attempt, setAttempt] = useState(0);
  const [streamIndex, setStreamIndex] = useState(0);
  const [status, setStatus] = useState("loading");
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const [volume, setVolume] = useState(1);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [menu, setMenu] = useState<"quality" | "subtitles" | null>(null);
  const [levels, setLevels] = useState<{ height: number }[]>([]);
  const [quality, setQuality] = useState(-1);
  const [speed, setSpeed] = useState(1);
  const [subOn, setSubOn] = useState(defaultSubtitles(item.languages[0] ?? "und"));
  const [trackIndex, setTrackIndex] = useState(0);
  const [subtitleSize, setSubtitleSize] = useState("normal");
  const [tracks, setTracks] = useState<{ url: string; label: string; language: string }[]>([]);
  const [message, setMessage] = useState("");
  const [countdown, setCountdown] = useState<number | null>(null);
  const lastSaved = useRef(0);
  const resume = useRef(0);
  const [browserReady, setBrowserReady] = useState(false);
  const report = useServerFn(reportStream);
  const reportMutation = useMutation({
    mutationFn: report,
    onSuccess: () => setMessage("Aviso enviado. Gracias por ayudarnos a mejorar la señal."),
    onError: () => setMessage("No se ha podido enviar el aviso. Inténtalo de nuevo."),
  });
  useEffect(() => {
    setBrowserReady(true);
  }, []);
  useEffect(() => {
    setStreamIndex(0);
    setAttempt(0);
    setPosition(0);
    setStatus("loading");
    setCountdown(null);
    setMessage("");
    resume.current = library.history.find((h) => h.id === item.id)?.position ?? 0;
    if (item.live && !preview) library.remember(item.id, 0, 0);
  }, [item.id]);
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let retries = 0;
    const video = videoRef.current;
    if (!video) return;
    const stream = item.streams[streamIndex];
    setStatus("loading");
    setLevels([]);
    setQuality(-1);
    const fail = () => {
      if (cancelled) return;
      if (retries < 2) {
        retries++;
        setStatus("retrying");
        timer = setTimeout(
          () => {
            const hls=hlsRef.current;
            if(hls&&!hls.levels.length&&stream)hls.loadSource(stream.url);
            else hls?.startLoad();
            if (!hlsRef.current) video.load();
          },
          Math.pow(2, retries) * 1000,
        );
      } else if (streamIndex + 1 < item.streams.length) {
        setStreamIndex((s) => s + 1);
      } else setStatus("error");
    };
    const nativeError = () => fail();
    video.addEventListener("error", nativeError);
    const start = async () => {
      if (!stream) {
        setStatus("error");
        return;
      }
      const nativeSafari =
        /Safari/.test(navigator.userAgent) &&
        !/Chrome|Chromium|Edg/.test(navigator.userAgent) &&
        !!video.canPlayType("application/vnd.apple.mpegurl");
      if (stream.url.includes(".m3u8") && !nativeSafari) {
        const { default: HlsClass } = await import("hls.js");
        if (cancelled) return;
        if (!HlsClass.isSupported()) {
          if (video.canPlayType("application/vnd.apple.mpegurl")) {
            video.src = stream.url;
            video.load();
            void video.play().catch(() => setPlaying(false));
          } else setStatus("error");
          return;
        }
        const hls = new HlsClass({
          maxBufferLength: 30,
          manifestLoadingTimeOut: 10000,
          manifestLoadingMaxRetry: 1,
          levelLoadingMaxRetry: 1,
          fragLoadingMaxRetry: 2,
        });
        hlsRef.current = hls;
        hls.on(HlsClass.Events.MANIFEST_PARSED, () => {
          if (cancelled) return;
          setLevels(hls.levels.map((l) => ({ height: l.height })));
          setStatus("ready");
          void video.play().catch(() => setPlaying(false));
        });
        hls.on(HlsClass.Events.ERROR, (_, data) => {
          if (data.fatal) {
            if (data.type === HlsClass.ErrorTypes.MEDIA_ERROR && retries < 2) {
              retries++;
              hls.recoverMediaError();
            } else fail();
          }
        });
        hls.loadSource(stream.url);
        hls.attachMedia(video);
      } else {
        video.src = stream.url;
        video.load();
        void video.play().catch(() => setPlaying(false));
      }
    };
    void start();
    const watchdog = setTimeout(() => {
      if (!cancelled && video.readyState < 2) {
        if (timer) clearTimeout(timer);
        if (streamIndex + 1 < item.streams.length) setStreamIndex((s) => s + 1);
        else setStatus("error");
      }
    }, 14000);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      clearTimeout(watchdog);
      video.removeEventListener("error", nativeError);
      hlsRef.current?.destroy();
      hlsRef.current = null;
      video.removeAttribute("src");
      video.load();
    };
  }, [item.id, streamIndex, attempt]);
  useEffect(() => {
    let cancelled = false;
    const blobs: string[] = [];
    setTracks([]);
    Promise.all(
      item.subtitles.map(async (s) => {
        try {
          const res = await fetch(s.url, { signal: AbortSignal.timeout(10000) });
          if (!res.ok) throw new Error();
          const text = await res.text();
          const blob = URL.createObjectURL(
            new Blob([text.startsWith("WEBVTT") ? text : srtToVtt(text)], { type: "text/vtt" }),
          );
          blobs.push(blob);
          return { ...s, url: blob };
        } catch {
          return null;
        }
      }),
    ).then((t) => {
      if (!cancelled) setTracks(t.filter((x): x is NonNullable<typeof x> => x !== null));
    });
    return () => {
      cancelled = true;
      blobs.forEach(URL.revokeObjectURL);
    };
  }, [item.id, item.subtitles]);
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
  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused)
      void v.play().catch(() => setMessage("Pulsa Reintentar para volver a cargar la emisión."));
    else v.pause();
  };
  const jump = (delta: number) => {
    const v = videoRef.current;
    if (v) v.currentTime = Math.max(0, v.currentTime + delta);
  };
  const fullscreen = () => {
    const el = wrapper.current;
    if (document.fullscreenElement) void document.exitFullscreen();
    else if (el)
      void el
        .requestFullscreen()
        .catch(() => setMessage("La pantalla completa no está disponible en este navegador."));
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
      const target = e.target as HTMLElement;
      if (
        ["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName) ||
        target.closest('[role="dialog"]')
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
          setSubOn((s) => !s);
          break;
        case "arrowright":
          e.preventDefault();
          jump(10);
          break;
        case "arrowleft":
          e.preventDefault();
          jump(-10);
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
  }, [item.id, onNext, onPrevious]);
  useEffect(() => {
    if (countdown === null) return;
    if (countdown === 0) {
      onNext?.();
      setCountdown(null);
      return;
    }
    const t = setTimeout(() => setCountdown((s) => (s === null ? null : s - 1)), 1000);
    return () => clearTimeout(t);
  }, [countdown, onNext]);
  const retry = () => {
    setStreamIndex(0);
    setAttempt((n) => n + 1);
    setStatus("loading");
  };
  return (
    <div
      className={`player-wrapper subtitles-${subtitleSize}`}
      ref={wrapper}
      data-testid="video-player"
    >
      <video
        ref={videoRef}
        aria-label={`Reproductor de ${item.title}`}
        playsInline
        muted={muted}
        preload="none"
        onClick={togglePlay}
        onPlaying={() => {
          setPlaying(true);
          setStatus("ready");
        }}
        onPause={() => setPlaying(false)}
        onWaiting={() => {
          if (status !== "error") setStatus("buffering");
        }}
        onCanPlay={() => setStatus("ready")}
        onLoadedMetadata={() => {
          const v = videoRef.current;
          if (v) {
            setDuration(Number.isFinite(v.duration) ? v.duration : 0);
            if (!item.live && resume.current > 0 && resume.current < v.duration - 10)
              v.currentTime = resume.current;
          }
        }}
        onTimeUpdate={() => {
          const v = videoRef.current;
          if (!v) return;
          setPosition(v.currentTime);
          if (!item.live && !preview && v.currentTime - lastSaved.current > 10) {
            lastSaved.current = v.currentTime;
            library.remember(item.id, v.currentTime, Number.isFinite(v.duration) ? v.duration : 0);
          }
        }}
        onEnded={() => {
          setPlaying(false);
          if (onNext && !item.live) setCountdown(10);
        }}
      >
        {tracks.map((s, i) => (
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
      {status === "error" ? (
        <div className="player-state">
          <AlertCircle size={32} />
          <h2>
            {item.live
              ? "Este canal no está disponible ahora mismo"
              : "No se ha podido cargar el vídeo"}
          </h2>
          <p>La señal puede estar interrumpida o restringida en tu ubicación.</p>
          <div className="player-error-actions">
            <button onClick={retry}>
              <RotateCcw size={15} /> Reintentar
            </button>
            {onNext && (
              <button onClick={onNext}>
                <SkipForward size={15} /> Siguiente canal
              </button>
            )}
          </div>
          {item.live && !preview && (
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
          {item.streams.length>1&&<small>Señal {streamIndex+1} de {item.streams.length}</small>}
        </div>
      ) : (
        !playing && (
          <button className="big-play" aria-label="Reproducir vídeo" onClick={togglePlay}>
            <Play size={32} fill="currentColor" />
          </button>
        )
      )}
      {countdown !== null && (
        <div className="next-countdown">
          <span>Siguiente episodio en {countdown} s</span>
          <button onClick={onNext}>Ver ahora</button>
          <button onClick={() => setCountdown(null)}>Cancelar</button>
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
            className="progress-range"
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
        <div className="controls-row">
          <button aria-label={playing ? "Pausar" : "Reproducir"} onClick={togglePlay}>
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
            <button
              className="go-live"
              onClick={() => {
                const v = videoRef.current;
                if (v && v.seekable.length)
                  v.currentTime = v.seekable.end(v.seekable.length - 1) - 2;
              }}
            >
              <span className="player-live">
                <i /> EN DIRECTO
              </span>
              <span className="go-live-text">Ir al directo</span>
            </button>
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
          {tracks.length > 0 && (
            <button
              aria-label="Opciones de subtítulos"
              className={subOn ? "control-active" : ""}
              onClick={() => setMenu((m) => (m === "subtitles" ? null : "subtitles"))}
            >
              <Subtitles size={20} />
            </button>
          )}
          <button
            aria-label="Seleccionar calidad"
            onClick={() => setMenu((m) => (m === "quality" ? null : "quality"))}
          >
            <Settings size={19} />
          </button>
          {browserReady && document.pictureInPictureEnabled && (
            <button
              aria-label="Imagen dentro de imagen"
              onClick={() => {
                const v = videoRef.current;
                if (v && v.readyState > 0)
                  void v
                    .requestPictureInPicture()
                    .catch(() => setMessage("Imagen dentro de imagen no disponible."));
              }}
            >
              <PictureInPicture2 size={19} />
            </button>
          )}
          <button aria-label="Pantalla completa" onClick={fullscreen}>
            <Maximize size={19} />
          </button>
        </div>
      </div>
      {menu && (
        <div className="player-menu">
          <div className="player-menu-heading">
            {menu === "quality" ? "Calidad de vídeo" : "Subtítulos"}
          </div>
          {menu === "quality" ? (
            <>
              <button
                className={quality === -1 ? "control-active" : ""}
                onClick={() => {
                  setQuality(-1);
                  if (hlsRef.current) hlsRef.current.currentLevel = -1;
                  setMenu(null);
                }}
              >
                Auto
              </button>
              {levels.map((l, i) => (
                <button
                  key={i}
                  onClick={() => {
                    setQuality(i);
                    if (hlsRef.current) hlsRef.current.currentLevel = i;
                    setMenu(null);
                  }}
                  className={quality === i ? "control-active" : ""}
                >
                  {l.height}p
                </button>
              ))}
            </>
          ) : (
            <>
              <button onClick={() => setSubOn(false)} className={!subOn ? "control-active" : ""}>
                Desactivados
              </button>
              {tracks.map((t, i) => (
                <button
                  key={t.url}
                  onClick={() => {
                    setTrackIndex(i);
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
                  onClick={() => setSubtitleSize(s.v)}
                  className={subtitleSize === s.v ? "control-active" : ""}
                >
                  {s.l}
                </button>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}
