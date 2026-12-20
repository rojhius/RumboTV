import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import type { Media } from "../lib/catalog";

const mock = vi.hoisted(() => ({ library: vi.fn(), data: vi.fn() }));
vi.mock("../components/rumbo/Library", () => ({ useLibrary: mock.library }));
vi.mock("../components/rumbo/MediaCard", () => ({
  MediaCard: ({ item }: { item: Media }) => <article>{item.title}</article>,
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, className }: { children: ReactNode; to: string; className?: string }) => (
    <a className={className} href={to}>
      {children}
    </a>
  ),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
vi.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryKey }: { queryKey: string[] }) => ({
    data: mock.data(queryKey[1]),
    refetch: vi.fn(),
    isError: false,
    isPending: false,
  }),
}));
vi.mock("../lib/library.functions", () => ({
  getLibraryMedia: vi.fn(),
  getSessionLibraryMedia: vi.fn(),
}));

import { RemoteLibrary, WatchList, WatchlistButton } from "../components/rumbo/LibraryViews";
const item = (id: string, title: string, live = false) => ({ id, title, live, episodes: [] });
const news = item("news", "Noticias", true);
const travel = item("travel", "Viaje");
const film = item("film", "Película");
const play = item("play", "Documental");
const seen = item("seen", "Corto");
const createGroup = vi.fn(() => true);
const move = vi.fn();
const toggleFavorite = vi.fn();
const clearHistory = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  mock.library.mockReturnValue({
    ready: true,
    error: "",
    token: "fixture",
    favorites: ["film", "news", "travel"],
    history: [
      { id: "play", position: 40, duration: 100 },
      { id: "seen", position: 98, duration: 100 },
      { id: "news", position: 0, duration: 0 },
    ],
    groups: [{ id: "a", name: "Mis noticias", items: ["news"] }],
    addGroup: createGroup,
    move,
    toggleFavorite,
    clearHistory,
  });
  mock.data.mockImplementation((mode) =>
    mode === "favorites" ? [news, travel, film] : [news, seen, play],
  );
});

describe("library entry points", () => {
  it("uses saved order and filters named groups, with keyboard-accessible move buttons", () => {
    render(<RemoteLibrary />);
    expect(screen.getAllByRole("article").map((article) => article.textContent)).toEqual([
      "Película",
      "Noticias",
      "Viaje",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Subir Noticias" }));
    expect(move).toHaveBeenCalledWith("news", -1);
    fireEvent.click(screen.getByRole("button", { name: /Mis noticias/ }));
    expect(screen.getAllByRole("article").map((article) => article.textContent)).toEqual([
      "Noticias",
    ]);
    fireEvent.change(screen.getByLabelText("Nombre del grupo"), { target: { value: "Finde" } });
    fireEvent.click(screen.getByRole("button", { name: "Crear grupo" }));
    expect(createGroup).toHaveBeenCalledWith("Finde");
  });
  it("separates saved VOD, playback status and recent live channels", () => {
    render(<WatchList />);
    expect(screen.getByRole("article").textContent).toBe("Documental");
    fireEvent.click(screen.getByRole("button", { name: /Por ver/ }));
    expect(screen.getAllByRole("article").map((article) => article.textContent)).toEqual([
      "Película",
      "Viaje",
    ]);
    fireEvent.click(screen.getByRole("button", { name: /^Vistos/ }));
    expect(screen.getByRole("article").textContent).toBe("Corto");
    fireEvent.click(screen.getByRole("button", { name: /^Canales recientes/ }));
    expect(screen.getByRole("article").textContent).toBe("Noticias");
    fireEvent.click(screen.getByRole("button", { name: "Borrar historial" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar borrado" }));
    expect(clearHistory).toHaveBeenCalledOnce();
  });
  it("keeps the session library visible with a clear warning when cloud storage is unavailable", () => {
    const retryLoad = vi.fn();
    mock.library.mockReturnValue({
      ...mock.library(),
      loadFailed: true,
      retryLoad,
      error: "Cambios solo en esta pestaña",
    });
    render(<RemoteLibrary />);
    expect(screen.getByText("Cambios solo en esta pestaña")).toBeVisible();
    expect(screen.getByText("Noticias")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar conexión" }));
    expect(retryLoad).toHaveBeenCalledOnce();
  });
  it("exposes a detail action for on-demand titles only", () => {
    const { container, rerender } = render(<WatchlistButton item={news} />);
    expect(within(container).queryByRole("button")).toBeNull();
    rerender(<WatchlistButton item={seen} />);
    const action = within(container).getByRole("button", { name: "Guardar en Mi lista" });
    fireEvent.click(action);
    expect(toggleFavorite).toHaveBeenCalledWith("seen");
  });
});
