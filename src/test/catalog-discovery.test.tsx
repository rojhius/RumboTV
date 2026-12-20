import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DiscoveryPicker, GuidePanel } from "@/components/rumbo/CatalogDiscovery";
import type { Media } from "@/lib/catalog";
import type { VerifiedGuide } from "@/lib/rumbo-discovery";
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a href="/ver/channel">{children}</a>,
}));

describe("controles públicos de descubrimiento", () => {
  it("permite buscar y encender la selección interna sin borrar el país elegido", () => {
    const onChange = vi.fn();
    render(<DiscoveryPicker live filters={{ pais: "ES" }} onChange={onChange} />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "  À Punt " } });
    fireEvent.click(within(screen.getByRole("search")).getByRole("button", { name: "Buscar" }));
    expect(onChange).toHaveBeenLastCalledWith({ pais: "ES", buscar: "À Punt" });
    fireEvent.click(screen.getByRole("button", { name: "Deporte" }));
    expect(onChange).toHaveBeenLastCalledWith({ pais: "ES", categoria: "sports", aqui: "1" });
    fireEvent.click(screen.getByRole("button", { name: "Se ven aquí" }));
    expect(onChange).toHaveBeenLastCalledWith({ pais: "ES", aqui: "1" });
  });

  it("explica cuando faltan fuentes, sin convertirlo en una parrilla inventada", () => {
    const view = render(<GuidePanel filters={{}} channels={[]} />);
    expect(screen.getByText("Ahora y después")).toBeInTheDocument();
    expect(view.container.textContent).toContain("No hay programación verificada");
    expect(view.container.textContent).not.toContain("Añadir al calendario");
  });

  it("solo presenta tiempo restante y calendario con fuente vigente", () => {
    const now = Date.now();
    const iso = (delta: number) => new Date(now + delta * 60000).toISOString();
    const channel: Media = {
      id: "c1",
      title: "Canal de prueba",
      country: "ES",
      languages: ["spa"],
      categories: [],
      logo: "",
      featured: false,
      live: true,
      streams: [{ url: "https://example.test/a.m3u8", quality: "Auto", priority: 0 }],
      episodes: [],
      year: null,
      license: "",
      author: "",
      source: "",
      description: "",
      subtitles: [],
    };
    const guide: VerifiedGuide = {
      sourceName: "Operador autorizado",
      sourceUrl: "https://example.test/guide",
      permissionRef: "fixture",
      checkedAt: iso(-15),
      validUntil: iso(240),
      programmes: [
        { id: "a", channelId: "c1", title: "Actual", startsAt: iso(-10), endsAt: iso(40) },
        { id: "b", channelId: "c1", title: "Siguiente", startsAt: iso(40), endsAt: iso(65) },
      ],
    };
    const view = render(<GuidePanel filters={{}} channels={[channel]} guides={{ c1: guide }} />);
    fireEvent.click(screen.getByText("Ahora y después"));
    expect(screen.getByRole("button", { name: "Añadir al calendario" })).toBeVisible();
    expect(view.container.textContent).toContain("Ahora: Actual");
    expect(view.container.textContent).toContain("Después: Siguiente");
    fireEvent.change(screen.getByLabelText("Tiempo hasta que acabe"), { target: { value: "15" } });
    expect(screen.queryByRole("button", { name: "Añadir al calendario" })).not.toBeInTheDocument();
    expect(screen.getByText("No hay programas con ese tiempo restante confirmado.")).toBeVisible();
  });
  it("importa y quita una guía local sin atribuirla al canal", async () => {
    const row: Media = {
      id: "c1",
      title: "Canal de prueba",
      country: "ES",
      languages: ["spa"],
      categories: [],
      logo: "",
      live: true,
      featured: false,
      streams: [{ url: "https://example.test/a.m3u8", quality: "Auto", priority: 0 }],
      episodes: [],
      year: null,
      license: "",
      author: "",
      source: "",
      description: "",
      subtitles: [],
    };
    render(<GuidePanel filters={{}} channels={[row]} />);
    fireEvent.click(screen.getByText("Ahora y después"));
    fireEvent.click(screen.getByText("Importar guía local"));
    const blob = {
      size: 100,
      text: async () =>
        JSON.stringify({
          programmes: [
            {
              channelId: "c1",
              title: "Programa importado",
              startsAt: new Date(Date.now() + 660000).toISOString(),
              endsAt: new Date(Date.now() + 990000).toISOString(),
            },
          ],
        }),
    };
    fireEvent.change(screen.getByLabelText("Archivo de guía (.json)"), {
      target: { files: [blob] },
    });
    expect(
      await screen.findByText("Fuente: Guía importada · Sin verificación oficial"),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Añadir al calendario" })).toBeVisible();
    expect(screen.queryByLabelText("Tiempo hasta que acabe")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Quitar guía importada" }));
    expect(
      screen.queryByText("Fuente: Guía importada · Sin verificación oficial"),
    ).not.toBeInTheDocument();
    expect(screen.getByText(/No hay programación verificada/)).toBeVisible();
  });
});
