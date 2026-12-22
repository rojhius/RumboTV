import { createContext, useContext, useEffect, useState, useRef, type ReactNode } from "react";
import { useQueryClient, useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useHydrated } from "@tanstack/react-router";
import { importPersonalLibrary, libraryAction } from "@/lib/library.functions";
import { mergeGroups, type LibraryBackup, type MergeStats } from "@/lib/library-backup";
import {
  FAVORITE_CAP,
  GROUP_CAP,
  groupName,
  moveFavorite,
  type History,
  type RemoteGroup,
} from "@/lib/personal-library";
type State = { favorites: string[]; history: History[]; theme: string };
type ImportStats = MergeStats & {
  addedGroups: number;
  skippedGroups: number;
  skippedGroupItems: number;
};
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
  importing: boolean;
  importBackup: (backup: LibraryBackup, applyTheme: boolean) => Promise<ImportStats>;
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
  const [importing, setImporting] = useState(false);
  const importingRef = useRef(false);
  const saveFailedRef = useRef(false);
  const groupsRef = useRef(groups);
  groupsRef.current = groups;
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
    onError: () => {
      saveFailedRef.current = true;
      setError("No se han podido guardar tus cambios. Comprueba tu conexión.");
    },
  });
  const importAction = useServerFn(importPersonalLibrary);
  const importMutation = useMutation({
    mutationFn: (args: Parameters<typeof importAction>[0]) => {
      if (saveFailedRef.current)
        throw new Error("Antes debes recuperar la conexión de tu biblioteca.");
      return importAction(args);
    },
    // Wait for earlier saves from this tab; ordinary saves are suspended while restoring.
    scope: { id: "visitor-library" },
  });
  const importBackup = async (backup: LibraryBackup, applyTheme: boolean): Promise<ImportStats> => {
    if (!ready || loadFailed || !tokenRef.current || importingRef.current)
      throw new Error("Conecta primero tu biblioteca para recuperar la copia.");
    if (saveFailedRef.current)
      throw new Error(
        "Primero descarga una copia de los cambios visibles. Vuelve a abrir RumboTV con conexión y recupera la copia.",
      );
    importingRef.current = true;
    setImporting(true);
    setError("");
    try {
      // Only data fields are sent to the destination's existing private API.
      // Source file and group names stay on this device.
      const result = await importMutation.mutateAsync({
        data: {
          token: tokenRef.current,
          state: { favorites: backup.favorites, history: backup.history, theme: backup.theme },
          applyTheme,
        },
      });
      const restored = result.state;
      const merged = mergeGroups(groupsRef.current, backup.groups, restored.favorites, () =>
        crypto.randomUUID(),
      );
      stateRef.current = restored;
      setState(restored);
      setGroups(merged.groups);
      void queryClient.invalidateQueries({ queryKey: ["saved-media"] });
      const { addedGroups, skippedGroups, skippedGroupItems } = merged;
      return { ...result.stats, addedGroups, skippedGroups, skippedGroupItems };
    } catch (error) {
      // Do not display arbitrary backend error bodies or a capability.
      throw new Error(
        "No hemos podido confirmar la recuperación. Conserva tu archivo y vuelve a intentar. Tu copia original no se modifica.",
      );
    } finally {
      importingRef.current = false;
      setImporting(false);
    }
  };
  useEffect(() => {
    if (!hydrated) return;
    let active = true;
    setLoadFailed(false);
    setReady(false);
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
        saveFailedRef.current = false;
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
    if (!ready || importingRef.current) return;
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
        retryLoad: () => {
          if (!importingRef.current) setAttempt((n) => n + 1);
        },
        importing,
        importBackup,
        toggleFavorite: (id) => {
          const { favorites } = stateRef.current;
          if (!ready || importingRef.current) return;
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
          if (importingRef.current) return;
          const { favorites } = stateRef.current;
          const next = moveFavorite(favorites, id, offset);
          if (next !== favorites) save({ favorites: next });
        },
        groups,
        addGroup: (value) => {
          if (importingRef.current) return false;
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
          if (importingRef.current) return false;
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
        removeGroup: (id) => {
          if (!importingRef.current) setGroups((all) => all.filter((g) => g.id !== id));
        },
        toggleGroupItem: (group, id) => {
          if (importingRef.current || !stateRef.current.favorites.includes(id)) return;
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
        replaceGroups: (next) => {
          if (!importingRef.current) setGroups(next);
        },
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
