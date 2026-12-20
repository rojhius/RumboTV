import { useEffect, useRef, useState, type ReactNode } from "react";

export const RUMBO_COVER = "/rumbo-tv-portada.webp";
export const RUMBO_OPENING_MS = 5000;
export const RUMBO_COVER_LOAD_LIMIT_MS = 4000;

/** The document shell mounts this once per visit, not when switching internal routes. */
export function StartupCover({ children }: { children: ReactNode }) {
  const [visible, setVisible] = useState(true);
  const [enhanced, setEnhanced] = useState(false);
  const [artwork, setArtwork] = useState<"pending" | "ready" | "failed">("pending");
  const poster = useRef<HTMLImageElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const skip = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);

  const dismiss = () => {
    restoreFocus.current = document.activeElement === skip.current;
    setVisible(false);
  };

  useEffect(() => {
    setEnhanced(true);
    if (!visible) return;

    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    skip.current?.focus({ preventScroll: true });

    return () => {
      document.body.style.overflow = before;
    };
  }, [visible]);

  useEffect(() => {
    if (!visible || artwork !== "pending") return;
    if (poster.current?.complete && poster.current.naturalWidth > 0) {
      // The preloaded image can finish while the server-rendered cover is waiting for hydration.
      setArtwork("ready");
      return;
    }
    const timeout = window.setTimeout(() => setArtwork("failed"), RUMBO_COVER_LOAD_LIMIT_MS);
    return () => window.clearTimeout(timeout);
  }, [visible, artwork]);

  useEffect(() => {
    if (!visible || artwork === "pending") return;
    const countdown = window.setTimeout(dismiss, RUMBO_OPENING_MS);
    return () => window.clearTimeout(countdown);
  }, [visible, artwork]);

  useEffect(() => {
    if (visible || !restoreFocus.current) return;
    const target = content.current?.querySelector<HTMLElement>("main") ?? content.current;
    if (!target) return;
    const original = target.getAttribute("tabindex");
    if (original === null) target.tabIndex = -1;
    target.focus({ preventScroll: true });
    if (original === null) target.removeAttribute("tabindex");
  }, [visible]);

  return (
    <>
      {visible && (
        <section
          className="rumbo-startup-cover fixed inset-0 z-[1000] grid place-items-center overflow-hidden bg-black text-white"
          role="dialog"
          aria-modal="true"
          aria-label="Portada de Rumbo TV"
          onKeyDown={(e) => {
            if (e.key === "Escape") dismiss();
          }}
        >
          {artwork === "failed" ? (
            <p className="text-center text-4xl font-semibold">Rumbo TV</p>
          ) : (
            <img
              ref={poster}
              src={RUMBO_COVER}
              alt="Rumbo TV"
              width={1254}
              height={1254}
              fetchPriority="high"
              decoding="sync"
              className="block h-full max-h-[100svh] w-full max-w-[1254px] object-contain"
              onLoad={() => setArtwork("ready")}
              onError={() => setArtwork("failed")}
            />
          )}
          <button
            ref={skip}
            type="button"
            onClick={dismiss}
            className="absolute right-[max(1rem,env(safe-area-inset-right))] bottom-[max(1rem,env(safe-area-inset-bottom))] min-h-11 rounded-full border border-white/40 bg-black px-4 text-sm text-white hover:border-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Saltar portada
          </button>
        </section>
      )}
      <div ref={content} className="contents" inert={enhanced && visible}>
        {children}
      </div>
    </>
  );
}
