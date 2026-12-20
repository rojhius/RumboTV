import { createContext, useContext, useEffect, useState, useRef, type ReactNode } from "react";
import { useQueryClient, useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useHydrated } from "@tanstack/react-router";
import { libraryAction } from "@/lib/library.functions";
import {
  FAVORITE_CAP,
  GROUP_CAP,
  groupName,
  moveFavorite,
  type History,
  type RemoteGroup,
} from "@/lib/personal-library";
type State = { favorites: string[]; history: History[]; theme: string };
type Library = State & {
  ready: boolean;
  token: string;
  error: string;
  loadFailed: boolean;
  retryLoad: () => void;
  toggleFavorite: (id: string) => void;
  remember: (id: string, position: number, duration: number, episodeId?: string) => void;
  move: (id: string, offset: -1 | 1) => void;
  groups: RemoteGroup[];
  addGroup: (name: string) => boolean;
  renameGroup: (id: string, name: string) => boolean;
  removeGroup: (id: string) => void;
  toggleGroupItem: (group: string, item: string) => void;
  replaceGroups: (groups: RemoteGroup[]) => void;
  toggleTheme: () => void;
  clearHistory: () => void;
};
const Context = createContext<Library | null>(null);
export function LibraryProvider({ children }: { children: ReactNode }) {
  const hydrated = useHydrated();
  const [state, setState] = useState<State>({ favorites: [], history: [], theme: "dark" });
  const [groups, setGroups] = useState<RemoteGroup[]>([]);
  const queryClient = useQueryClient();
  const [ready, setReady] = useState(false);
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const tokenRef = useRef("");
  const stateRef = useRef(state);
  stateRef.current = state;
  const action = useServerFn(libraryAction);
  const mutation = useMutation({
    mutationFn: action,
    scope: { id: "visitor-library" },
    onSuccess: (_, { data }) => {
      if (data.favorites || data.history)
        void queryClient.invalidateQueries({ queryKey: ["saved-media"] });
    },
    onError: () => setError("No se han podido guardar tus cambios. Comprueba tu conexión."),
  });
  useEffect(() => {
    if (!hydrated) return;
    let active = true;
    setLoadFailed(false);
    setError("");
    let key = tokenRef.current;
    try {
      key ||= localStorage.getItem("rumbo-visitor") ?? "";
    } catch {
      // The volatile capability can still be used until this tab closes.
    }
    if (!/^[a-f0-9]{64}$/.test(key)) {
      key = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join("");
      try {
        localStorage.setItem("rumbo-visitor", key);
      } catch {
        setError("Tu navegador no permite recordar este dispositivo.");
      }
    }
    tokenRef.current = key;
    setToken(key);
    action({ data: { token: key } })
      .then((s) => {
        if (!active) return;
        stateRef.current = s;
        setState(s);
        setReady(true);
      })
      .catch(() => {
        if (!active) return;
        setLoadFailed(true);
        setReady(true);
        setError(
          "La biblioteca no está conectada. Los cambios solo se guardan mientras esta pestaña siga abierta.",
        );
      });
    return () => {
      active = false;
    };
  }, [hydrated, action, attempt]);
  useEffect(() => {
    document.documentElement.classList.toggle("light", state.theme === "light");
  }, [state.theme]);
  const save = (patch: Partial<State>) => {
    if (!ready) return;
    const next = { ...stateRef.current, ...patch };
    stateRef.current = next;
    setState(next);
    if (token && !loadFailed)
      mutation.mutate({
        data: {
          token,
          ...(patch.favorites !== undefined ? { favorites: next.favorites } : {}),
          ...(patch.history !== undefined ? { history: next.history } : {}),
          ...(patch.theme !== undefined
            ? { theme: next.theme === "light" ? "light" : "dark" }
            : {}),
        },
      });
  };
  return (
    <Context.Provider
      value={{
        ...state,
        ready,
        token,
        error,
        loadFailed,
        retryLoad: () => setAttempt((n) => n + 1),
        toggleFavorite: (id) => {
          const { favorites } = stateRef.current;
          if (!ready) return;
          if (favorites.includes(id)) {
            save({ favorites: favorites.filter((x) => x !== id) });
            setGroups((all) =>
              all.map((g) => ({ ...g, items: g.items.filter((item) => item !== id) })),
            );
          } else if (favorites.length < FAVORITE_CAP) {
            save({ favorites: [...favorites, id] });
          } else {
            setError("Tu biblioteca admite hasta 500 favoritos.");
          }
        },
        move: (id, offset) => {
          const { favorites } = stateRef.current;
          const next = moveFavorite(favorites, id, offset);
          if (next !== favorites) save({ favorites: next });
        },
        groups,
        addGroup: (value) => {
          const name = groupName(value);
          if (
            !name ||
            groups.length >= GROUP_CAP ||
            groups.some((g) => g.name.toLocaleLowerCase("es") === name.toLocaleLowerCase("es"))
          )
            return false;
          setGroups((all) => [...all, { id: crypto.randomUUID(), name, items: [] }]);
          return true;
        },
        renameGroup: (id, value) => {
          const name = groupName(value);
          if (
            !name ||
            groups.some(
              (g) => g.id !== id && g.name.toLocaleLowerCase("es") === name.toLocaleLowerCase("es"),
            )
          )
            return false;
          setGroups((all) => all.map((g) => (g.id === id ? { ...g, name } : g)));
          return true;
        },
        removeGroup: (id) => setGroups((all) => all.filter((g) => g.id !== id)),
        toggleGroupItem: (group, id) => {
          if (!stateRef.current.favorites.includes(id)) return;
          setGroups((all) =>
            all.map((g) =>
              g.id === group
                ? {
                    ...g,
                    items: g.items.includes(id)
                      ? g.items.filter((item) => item !== id)
                      : [...g.items, id],
                  }
                : g,
            ),
          );
        },
        replaceGroups: setGroups,
        remember: (id, position, duration, episodeId) => {
          if (
            !ready ||
            !Number.isFinite(position) ||
            !Number.isFinite(duration) ||
            position < 0 ||
            duration < 0
          )
            return;
          save({
            history: [
              {
                id,
                position,
                duration,
                watched: new Date().toISOString(),
                ...(episodeId ? { episodeId } : {}),
              },
              ...stateRef.current.history.filter((x) => x.id !== id),
            ].slice(0, 100),
          });
        },
        toggleTheme: () => save({ theme: state.theme === "dark" ? "light" : "dark" }),
        clearHistory: () => save({ history: [] }),
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function useLibrary() {
  const ctx = useContext(Context);
  if (!ctx) throw new Error("LibraryProvider missing");
  return ctx;
}
