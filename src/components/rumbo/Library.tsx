import { createContext, useContext, useEffect, useState, useRef, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useHydrated } from "@tanstack/react-router";
import { libraryAction } from "@/lib/library.functions";
type History = { id: string; position: number; duration: number; watched: string };
type State = { favorites: string[]; history: History[]; theme: string };
type Library = State & {
  ready: boolean;
  token: string;
  error: string;
  toggleFavorite: (id: string) => void;
  remember: (id: string, position: number, duration: number) => void;
  toggleTheme: () => void;
  clearHistory: () => void;
};
const Context = createContext<Library | null>(null);
export function LibraryProvider({ children }: { children: ReactNode }) {
  const hydrated = useHydrated();
  const [state, setState] = useState<State>({ favorites: [], history: [], theme: "dark" });
  const [ready, setReady] = useState(false);
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  const stateRef = useRef(state);
  stateRef.current = state;
  const action = useServerFn(libraryAction);
  const mutation = useMutation({
    mutationFn: action,
    onError: () => setError("No se han podido guardar tus cambios. Comprueba tu conexión."),
  });
  useEffect(() => {
    if (!hydrated) return;
    let key = "";
    try {
      key = localStorage.getItem("rumbo-visitor") ?? "";
    } catch {}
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
    setToken(key);
    action({ data: { token: key } })
      .then((s) => {
        setState(s);
        setReady(true);
      })
      .catch(() => {
        setReady(true);
        setError("Tus favoritos no se han podido cargar.");
      });
  }, [hydrated, action]);
  useEffect(() => {
    document.documentElement.classList.toggle("light", state.theme === "light");
  }, [state.theme]);
  const save = (patch: Partial<State>) => {
    const next = { ...stateRef.current, ...patch };
    stateRef.current = next;
    setState(next);
    if (token)
      mutation.mutate({
        data: {
          token,
          favorites: next.favorites,
          history: next.history,
          theme: next.theme === "light" ? "light" : "dark",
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
        toggleFavorite: (id) =>
          save({
            favorites: stateRef.current.favorites.includes(id)
              ? stateRef.current.favorites.filter((x) => x !== id)
              : [...stateRef.current.favorites, id],
          }),
        remember: (id, position, duration) =>
          save({
            history: [
              { id, position, duration, watched: new Date().toISOString() },
              ...stateRef.current.history.filter((x) => x.id !== id),
            ].slice(0, 100),
          }),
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
