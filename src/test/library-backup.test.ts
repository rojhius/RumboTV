import { describe, expect, it } from "vitest";
import {
  makeLibraryBackup,
  readLibraryBackup,
  mergeLibrary,
  mergeGroups,
  mergeLibraryWithStore,
  type LibraryState,
} from "../lib/library-backup";

const old = "2026-12-20T08:00:00.000Z";
const newer = "2026-12-21T08:00:00.000Z";
const at = (id: string, position: number, watched = old) => ({
  id,
  position,
  duration: 100,
  watched,
});
const current: LibraryState = {
  favorites: ["first", "same"],
  history: [at("old", 20), at("shared", 35, newer)],
  theme: "dark",
};
const incoming: LibraryState = {
  favorites: ["same", "second"],
  history: [
    at("shared", 15, old),
    { ...at("old", 44, newer), episodeId: "episode-2" },
    at("new", 60, newer),
  ],
  theme: "light",
};
const groups = [{ id: "private-group-key", name: "Mi grupo", items: ["same", "second"] }];
function fixture() {
  return makeLibraryBackup(incoming, groups, newer);
}
describe("transferencia explícita de biblioteca personal", () => {
  it("exporta sólo los campos de biblioteca; no incluye capacidad, hash ni IDs locales de grupos", () => {
    const source = {
      ...incoming,
      token: "NO-EXPORTAR",
      token_hash: "NO-EXPORTAR",
      password: "NO-EXPORTAR",
    };
    const file = makeLibraryBackup(source, groups, newer);
    expect(file).not.toContain("NO-EXPORTAR");
    expect(file).not.toContain("private-group-key");
    expect(readLibraryBackup(file)).toEqual({
      format: "rumbo-biblioteca",
      version: 1,
      exportedAt: newer,
      ...incoming,
      groups: [{ name: "Mi grupo", items: ["same", "second"] }],
    });
  });
  it("rechaza datos extra, versiones, fechas, IDs, progreso y grupos inválidos", () => {
    const data = JSON.parse(fixture());
    for (const bad of [
      { ...data, token: "should-not-enter" },
      { ...data, version: 2 },
      { ...data, history: [{ ...data.history[0], password: "x" }] },
      { ...data, history: [{ ...data.history[0], watched: "2026-02-30T00:00:00.000Z" }] },
      { ...data, history: [{ ...data.history[0], position: -1 }] },
      { ...data, history: [{ ...data.history[0], position: 1e300 }] },
      { ...data, favorites: ["\u0000"] },
      { ...data, favorites: Array.from({ length: 501 }, (_, i) => String(i)) },
      { ...data, groups: [{ name: "a", items: ["nonmember"] }] },
      {
        ...data,
        groups: [
          { name: "a", items: [] },
          { name: "A", items: [] },
        ],
      },
    ])
      expect(() => readLibraryBackup(JSON.stringify(bad))).toThrow();
    expect(() => readLibraryBackup(" ".repeat(2_000_001))).toThrow();
    expect(() => readLibraryBackup("not JSON")).toThrow();
  });
  it("añade favoritos, conserva orden y usa el progresos más reciente; mantiene tema salvo elección", () => {
    const result = mergeLibrary(current, incoming, false);
    expect(result.state.favorites).toEqual(["first", "same", "second"]);
    expect(result.state.history.find((x) => x.id === "shared")?.position).toBe(35);
    expect(result.state.history.find((x) => x.id === "old")).toMatchObject({
      position: 44,
      episodeId: "episode-2",
    });
    expect(result.state.theme).toBe("dark");
    expect(mergeLibrary(current, incoming, true).state.theme).toBe("light");
    expect(result.stats).toEqual({
      addedFavorites: 1,
      addedHistory: 1,
      updatedHistory: 1,
      skippedFavorites: 0,
      skippedHistory: 0,
    });
  });
  it("nunca expulsa favoritos ni historial actual cuando no quedan plazas", () => {
    const full: LibraryState = {
      favorites: Array.from({ length: 500 }, (_, i) => `a-${i}`),
      history: Array.from({ length: 100 }, (_, i) => at(`h-${i}`, 1)),
      theme: "dark",
    };
    const result = mergeLibrary(full, incoming, false);
    expect(result.state.favorites).toEqual(full.favorites);
    expect(result.state.history).toEqual(full.history);
    expect(result.stats.skippedFavorites).toBe(2);
    expect(result.stats.skippedHistory).toBe(3);
  });
  it("fusiona grupos por nombre sin borrar los actuales ni crear duplicados", () => {
    const r = mergeGroups(
      [{ id: "existing", name: "Mi grupo", items: ["first"] }],
      [
        { name: "mi grupo", items: ["same"] },
        { name: "Otro", items: ["second", "skipped"] },
      ],
      ["first", "same", "second"],
      () => "new",
    );
    expect(r.groups).toEqual([
      { id: "existing", name: "Mi grupo", items: ["first", "same"] },
      { id: "new", name: "Otro", items: ["second"] },
    ]);
    expect(r.skippedGroupItems).toBe(1);
  });
  it("si una escritura concurrente llega entre lectura y guardado, vuelve a leer y conserva el progreso nuevo", async () => {
    let store = { state: current, revision: "v1" };
    let attempts = 0;
    const r = await mergeLibraryWithStore(
      incoming,
      false,
      async () => store,
      async (snapshot, next) => {
        if (++attempts === 1) {
          store = {
            state: {
              ...current,
              favorites: [...current.favorites, "concurrent"],
              history: [...current.history, at("new", 90, "2026-12-22T00:00:00.000Z")],
            },
            revision: "v2",
          };
          return false;
        }
        expect(snapshot.revision).toBe(store.revision);
        store = { state: next, revision: "v3" };
        return true;
      },
    );
    expect(attempts).toBe(2);
    expect(r.state.favorites).toContain("concurrent");
    expect(r.state.history.find((x) => x.id === "new")?.position).toBe(90);
  });
  it("abandona tras cuatro conflictos sin confirmar una escritura", async () => {
    let writes = 0;
    await expect(
      mergeLibraryWithStore(
        incoming,
        false,
        async () => ({ state: current, revision: "v" }),
        async () => {
          writes++;
          return false;
        },
      ),
    ).rejects.toThrow("cambió");
    expect(writes).toBe(4);
  });
});
