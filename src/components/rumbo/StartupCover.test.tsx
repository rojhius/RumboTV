import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RUMBO_COVER, StartupCover } from "./StartupCover";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("StartupCover", () => {
  it("includes the full official artwork in the initial document before hydration", () => {
    const html = renderToStaticMarkup(
      <StartupCover>
        <main>Canales</main>
      </StartupCover>,
    );
    expect(html).toContain(RUMBO_COVER);
    expect(html).toContain("Portada de Rumbo TV");
    expect(html).toContain("object-contain");
    expect(html.indexOf("Portada de Rumbo TV")).toBeLessThan(html.indexOf("Canales"));
  });

  it("leaves the cover for exactly five seconds without repeating after internal navigation", () => {
    vi.useFakeTimers();
    const page = render(
      <StartupCover>
        <main>Canales</main>
      </StartupCover>,
    );
    expect(screen.getByRole("dialog", { name: "Portada de Rumbo TV" })).toBeVisible();
    expect(screen.getByText("Canales").parentElement).toHaveAttribute("inert");
    act(() => vi.advanceTimersByTime(2800));
    fireEvent.load(screen.getByRole("img", { name: "Rumbo TV" }));
    act(() => vi.advanceTimersByTime(4999));
    expect(screen.getByRole("dialog")).toBeVisible();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("Canales").parentElement).not.toHaveAttribute("inert");
    page.rerender(
      <StartupCover>
        <main>Cine y series</main>
      </StartupCover>,
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("Cine y series")).toBeVisible();
  });

  it("allows skipping with the keyboard and restores focus without waiting", () => {
    vi.useFakeTimers();
    render(
      <StartupCover>
        <main>Canales</main>
      </StartupCover>,
    );
    expect(screen.getByRole("button", { name: "Saltar portada" })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole("button", { name: "Saltar portada" }), { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("Canales")).toHaveFocus();
  });

  it("shows it again on a fresh document", () => {
    vi.useFakeTimers();
    const first = render(
      <StartupCover>
        <main>Canales</main>
      </StartupCover>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Saltar portada" }));
    first.unmount();
    render(
      <StartupCover>
        <main>Canales</main>
      </StartupCover>,
    );
    expect(screen.getByRole("dialog", { name: "Portada de Rumbo TV" })).toBeVisible();
  });

  it("uses a bounded title fallback if the artwork never finishes loading", () => {
    vi.useFakeTimers();
    render(
      <StartupCover>
        <main>Canales</main>
      </StartupCover>,
    );
    act(() => vi.advanceTimersByTime(4000));
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.getByText("Rumbo TV")).toBeVisible();
    act(() => vi.advanceTimersByTime(5000));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
