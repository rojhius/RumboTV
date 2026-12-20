import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { PictureInPicture2, Maximize2, X } from "lucide-react";
import { Player } from "./Player";
import type { Filters, Media } from "@/lib/catalog";

type ChannelSession = {
  id: string;
  key: string;
  item: Media;
  filters: Filters;
  onNext?: (() => void) | undefined;
  onPrevious?: (() => void) | undefined;
};
type ShellGeometry = { left: number; top: number; width: number };
type ViewingRoomValue = {
  mount: (node: HTMLDivElement, request: ChannelSession) => () => void;
  retain: boolean;
  toggleRetain: () => void;
};
const Context = createContext<ViewingRoomValue | null>(null);
export function useViewingRoom() {
  const value = useContext(Context);
  if (!value) throw new Error("Missing ViewingRoom");
  return value;
}

export function ViewingRoom({ children }: { children: ReactNode }) {
  const path = useRouterState({ select: (state) => state.location.pathname });
  const isWatch = path.startsWith("/ver/");
  const isAdmin = path === "/admin" || path.startsWith("/admin/");
  const [session, setSession] = useState<ChannelSession | null>(null);
  const [retain, setRetain] = useState(false);
  const [box, setBox] = useState<ShellGeometry | null>(null);
  const current = useRef<HTMLDivElement | null>(null);
  const mount = useCallback((node: HTMLDivElement, request: ChannelSession) => {
    current.current = node;
    setSession(request);
    let frame = 0;
    const measure = () => {
      if (current.current !== node) return;
      const rect = node.getBoundingClientRect();
      const geometry = {
        left: rect.left + window.scrollX,
        top: rect.top + window.scrollY,
        width: rect.width,
      };
      if (rect.width <= 0) return;
      setBox((old) =>
        old?.left === geometry.left && old.top === geometry.top && old.width === geometry.width
          ? old
          : geometry,
      );
    };
    const position = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    measure();
    const observer =
      typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(position);
    observer?.observe(node);
    if (node.parentElement) observer?.observe(node.parentElement);
    observer?.observe(document.body);
    window.addEventListener("resize", position);
    window.visualViewport?.addEventListener("resize", position);
    return () => {
      observer?.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", position);
      window.visualViewport?.removeEventListener("resize", position);
      if (current.current === node) current.current = null;
    };
  }, []);
  const toggleRetain = useCallback(() => setRetain((enabled) => !enabled), []);
  const context = useMemo(() => ({ mount, retain, toggleRetain }), [mount, retain, toggleRetain]);
  useEffect(() => {
    if (isAdmin || (!isWatch && (!retain || !session?.item.live))) {
      setSession(null);
      setBox(null);
    }
  }, [isAdmin, isWatch, retain, session?.item.live]);

  const floating = !isWatch && retain && !isAdmin && session?.item.live;
  const display = Boolean(floating || (isWatch && box));
  return (
    <Context.Provider value={context}>
      {children}
      {session && display && (
        <aside
          className={floating ? "rumbo-viewing-room docked" : "rumbo-viewing-room anchored"}
          style={floating ? undefined : (box ?? undefined)}
          id="rumbo-reproductor"
          tabIndex={-1}
          aria-label={floating ? "Minirreproductor" : "Reproductor de Rumbo TV"}
        >
          {floating && (
            <div className="rumbo-dock-bar">
              <strong>{session.item.title}</strong>
              <Link
                to="/ver/$id"
                params={{ id: session.id }}
                search={session.filters}
                aria-label="Volver a la emisión"
                className="icon-button"
              >
                <Maximize2 size={15} aria-hidden="true" />
              </Link>
              <button
                type="button"
                className="icon-button"
                aria-label="Cerrar minirreproductor"
                onClick={() => {
                  setRetain(false);
                  setSession(null);
                  setBox(null);
                }}
              >
                <X size={17} aria-hidden="true" />
              </button>
            </div>
          )}
          <Player
            key={session.key}
            item={session.item}
            onNext={floating ? undefined : session.onNext}
            onPrevious={floating ? undefined : session.onPrevious}
          />
        </aside>
      )}
    </Context.Provider>
  );
}

export function PlaybackSlot({ request }: { request: ChannelSession }) {
  const ref = useRef<HTMLDivElement>(null);
  const { mount } = useViewingRoom();
  useEffect(() => {
    return ref.current ? mount(ref.current, request) : undefined;
  }, [mount, request]);
  return <div ref={ref} className="rumbo-player-slot" aria-hidden="true" />;
}

export function RetainButton() {
  const { retain, toggleRetain } = useViewingRoom();
  return (
    <button type="button" className="secondary-button" aria-pressed={retain} onClick={toggleRetain}>
      <PictureInPicture2 size={16} aria-hidden="true" />
      {retain ? "Minirreproductor activado" : "Seguir viendo al navegar"}
    </button>
  );
}
