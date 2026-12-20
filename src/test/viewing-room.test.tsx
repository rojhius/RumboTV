import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlaybackSlot, RetainButton, ViewingRoom } from "@/components/rumbo/ViewingRoom";
import type { Media } from "@/lib/catalog";

const route = vi.hoisted(() => ({ path: "/ver/canal" }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, ...other }: { children: React.ReactNode }) => <a {...other}>{children}</a>,
  useRouterState: () => route.path,
}));
vi.mock("@/components/rumbo/Player", () => ({
  Player: () => <video aria-label="Vídeo de prueba" />,
}));
const item = { id: "canal", title: "Canal de prueba", live: true } as Media;
const request = { id: item.id, key: item.id, item, filters: {} };
const renderPath = (watch: boolean) => (
  <ViewingRoom>
    {watch ? (
      <>
        <PlaybackSlot request={request} />
        <RetainButton />
      </>
    ) : (
      <h1>Catálogo</h1>
    )}
  </ViewingRoom>
);
beforeEach(() => {
  route.path = "/ver/canal";
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function () {
    return {
      left: 40,
      top: 100,
      width: 800,
      height: 450,
      x: 40,
      y: 100,
      right: 840,
      bottom: 550,
      toJSON: () => ({}),
    };
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Rumbo TV viewing room", () => {
  it("keeps the original video mounted while browsing and restores the same instance", () => {
    const { rerender } = render(renderPath(true));
    const original = screen.getByLabelText("Vídeo de prueba");
    fireEvent.click(screen.getByRole("button", { name: "Seguir viendo al navegar" }));
    route.path = "/favoritos";
    rerender(renderPath(false));
    expect(screen.getByLabelText("Minirreproductor")).toContainElement(original);
    route.path = "/ver/canal";
    rerender(renderPath(true));
    expect(screen.getByLabelText("Reproductor de Rumbo TV")).toContainElement(original);
    route.path = "/";
    rerender(renderPath(false));
    fireEvent.click(screen.getByRole("button", { name: "Cerrar minirreproductor" }));
    expect(screen.queryByLabelText("Vídeo de prueba")).not.toBeInTheDocument();
  });

  it("stops playback on navigation unless the viewer opted in", () => {
    const { rerender } = render(renderPath(true));
    route.path = "/cine";
    rerender(renderPath(false));
    expect(screen.queryByLabelText("Vídeo de prueba")).not.toBeInTheDocument();
  });

  it("does not keep playing in administration", () => {
    const { rerender } = render(renderPath(true));
    act(() => fireEvent.click(screen.getByRole("button", { name: "Seguir viendo al navegar" })));
    route.path = "/admin";
    rerender(renderPath(false));
    expect(screen.queryByLabelText("Vídeo de prueba")).not.toBeInTheDocument();
  });
});
