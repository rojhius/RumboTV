import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { makeLibraryBackup } from "../lib/library-backup";
const mock = vi.hoisted(() => ({ library: vi.fn() }));
vi.mock("../components/rumbo/Library", () => ({ useLibrary: mock.library }));
import { LibraryTransfer } from "../components/rumbo/LibraryTransfer";
const fileText = makeLibraryBackup(
  { favorites: ["news"], history: [], theme: "light" },
  [],
  "2026-12-22T00:00:00.000Z",
);
const stats = {
  addedFavorites: 1,
  addedHistory: 0,
  updatedHistory: 0,
  skippedFavorites: 0,
  skippedHistory: 0,
  addedGroups: 0,
  skippedGroups: 0,
  skippedGroupItems: 0,
};
function prepare(text = fileText, loadFailed = false) {
  const importBackup = vi.fn().mockResolvedValue(stats);
  mock.library.mockReturnValue({
    favorites: [],
    history: [],
    theme: "dark",
    groups: [],
    importing: false,
    loadFailed,
    importBackup,
  });
  render(<LibraryTransfer />);
  fireEvent.click(screen.getByText("Copia de mi biblioteca"));
  const file = new File([text], "backup.json", { type: "application/json" });
  Object.defineProperty(file, "text", { value: () => Promise.resolve(text) });
  fireEvent.change(screen.getByLabelText("Elegir copia de mi biblioteca"), {
    target: { files: [file] },
  });
  return importBackup;
}
describe("selector de copia local", () => {
  it("sólo restaura cuando el visitante confirma, y no aplica tema por defecto", async () => {
    const action = prepare();
    await screen.findByText(/La copia contiene 1 favorito/);
    expect(action).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Fusionar con mi biblioteca" }));
    await screen.findByText(/Biblioteca fusionada/);
    expect(action).toHaveBeenCalledWith(
      expect.objectContaining({ favorites: ["news"], theme: "light" }),
      false,
    );
  });
  it("rechaza una copia con token antes de enviar nada", async () => {
    const action = prepare(JSON.stringify({ ...JSON.parse(fileText), token: "secret" }));
    await screen.findByText(/campos no permitidos/);
    expect(action).not.toHaveBeenCalled();
  });
  it("permite cancelar sin hacer ninguna escritura", async () => {
    const action = prepare();
    await screen.findByText(/La copia contiene/);
    fireEvent.click(screen.getByRole("button", { name: "Cancelar recuperación" }));
    expect(screen.getByText(/Recuperación cancelada/)).toBeVisible();
    expect(action).not.toHaveBeenCalled();
  });
});
