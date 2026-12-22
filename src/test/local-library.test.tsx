import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { readLocalLibrary, writeLocalLibrary, LOCAL_LIBRARY_KEY } from "../lib/local-library";
import { makeLibraryBackup, readLibraryBackup } from "../lib/library-backup";
const remote = vi.hoisted(() => ({
  load: vi.fn(),
  restore: vi.fn(),
  mutate: vi.fn(),
  client: { invalidateQueries: vi.fn() },
}));
vi.mock("@tanstack/react-router", () => ({ useHydrated: () => true }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => remote.client,
  useMutation: () => ({ mutate: remote.mutate, mutateAsync: remote.restore }),
}));
vi.mock("@/lib/library.functions", () => ({
  libraryAction: remote.load,
  importPersonalLibrary: remote.restore,
}));
import { LibraryProvider, useLibrary } from "../components/rumbo/Library";
const empty = { favorites: [], history: [], theme: "dark" as const };
const imported = readLibraryBackup(
  makeLibraryBackup(
    { favorites: ["imported"], history: [], theme: "light" },
    [],
    "2026-12-22T00:00:00.000Z",
  ),
);
function Probe() {
  const l = useLibrary();
  return (
    <div>
      <span>
        {l.ready ? (l.loadFailed ? (l.localDurable ? "local" : "volatile") : "remote") : "loading"}
      </span>
      <span data-testid="favs">{l.favorites.join(",")}</span>
      <span data-testid="groups">{l.groups.map((g) => g.name).join(",")}</span>
      <button onClick={() => l.toggleFavorite("local-new")}>favorite</button>
      <button onClick={() => l.addGroup("Cultura")}>group</button>
      <button onClick={() => void l.importBackup(imported, false)}>import</button>
      <button onClick={l.retryLoad}>consult remote</button>
      <button onClick={l.openLocal}>local again</button>
    </div>
  );
}
beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  remote.load.mockRejectedValue(new Error("unavailable"));
});
afterEach(cleanup);
describe("browser-local library fallback", () => {
  it("persists only strict library fields; leaves the capability separate and preserves corrupt data", () => {
    localStorage.setItem("rumbo-visitor", "x".repeat(64));
    expect(writeLocalLibrary(localStorage, { state: empty, groups: [] })).toBe(true);
    expect(localStorage.getItem(LOCAL_LIBRARY_KEY)).not.toContain("visitor");
    expect(readLocalLibrary(localStorage, () => "test").kind).toBe("valid");
    localStorage.setItem(LOCAL_LIBRARY_KEY, '{"token":"bad"}');
    expect(writeLocalLibrary(localStorage, { state: empty, groups: [] })).toBe(false);
    expect(localStorage.getItem(LOCAL_LIBRARY_KEY)).toBe('{"token":"bad"}');
  });
  it("reports blocked storage without a write", () => {
    const blocked = {
      getItem: () => {
        throw Error("denied");
      },
      setItem: vi.fn(),
    };
    expect(readLocalLibrary(blocked, () => "x").kind).toBe("blocked");
    expect(writeLocalLibrary(blocked, { state: empty, groups: [] })).toBe(false);
    expect(blocked.setItem).not.toHaveBeenCalled();
  });
  it("merges local files, groups and favorites across remount without sending anything to remote", async () => {
    let ui = render(
      <LibraryProvider>
        <Probe />
      </LibraryProvider>,
    );
    await screen.findByText("local");
    fireEvent.click(screen.getByText("favorite"));
    fireEvent.click(screen.getByText("group"));
    await waitFor(() => expect(localStorage.getItem(LOCAL_LIBRARY_KEY)).toContain("Cultura"));
    fireEvent.click(screen.getByText("import"));
    await waitFor(() => expect(screen.getByTestId("favs")).toHaveTextContent("local-new,imported"));
    expect(remote.restore).not.toHaveBeenCalled();
    expect(remote.mutate).not.toHaveBeenCalled();
    ui.unmount();
    remote.load.mockResolvedValue({ ...empty, favorites: ["remote-old"] });
    remote.load.mockClear();
    ui = render(
      <LibraryProvider>
        <Probe />
      </LibraryProvider>,
    );
    await screen.findByText("local");
    expect(screen.getByTestId("groups")).toHaveTextContent("Cultura");
    expect(screen.getByTestId("favs")).toHaveTextContent("local-new,imported");
    expect(remote.load).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("consult remote"));
    await screen.findByText("remote");
    expect(screen.getByTestId("favs")).toHaveTextContent("remote-old");
    expect(localStorage.getItem(LOCAL_LIBRARY_KEY)).toContain("imported");
    expect(remote.mutate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("local again"));
    await screen.findByText("local");
    expect(screen.getByTestId("favs")).toHaveTextContent("local-new,imported");
  });
});
