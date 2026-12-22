import { makeLibraryBackup, readLibraryBackup, type LibraryState } from "./library-backup";
import type { RemoteGroup } from "./personal-library";

// Separate from the visitor capability and the remote service. Never store or export a token here.
export const LOCAL_LIBRARY_KEY = "rumbo-library-local-v1";
type Store = Pick<Storage, "getItem" | "setItem">;
export type LocalSnapshot = { state: LibraryState; groups: RemoteGroup[] };
export type LocalRead =
  { kind: "valid"; snapshot: LocalSnapshot } | { kind: "empty" | "blocked" | "invalid" };
export function readLocalLibrary(store: Store, makeId: () => string): LocalRead {
  let raw: string | null;
  try {
    raw = store.getItem(LOCAL_LIBRARY_KEY);
  } catch {
    return { kind: "blocked" };
  }
  if (raw === null) return { kind: "empty" };
  try {
    const backup = readLibraryBackup(raw);
    return {
      kind: "valid",
      snapshot: {
        state: { favorites: backup.favorites, history: backup.history, theme: backup.theme },
        groups: backup.groups.map((g) => ({ ...g, id: makeId() })),
      },
    };
  } catch {
    return { kind: "invalid" };
  }
}
export function writeLocalLibrary(store: Store, snapshot: LocalSnapshot) {
  // Invalid/corrupted old data is preserved, rather than silently replaced.
  const previous = readLocalLibrary(store, () => "");
  if (previous.kind === "invalid" || previous.kind === "blocked") return false;
  try {
    const serialized = makeLibraryBackup(snapshot.state, snapshot.groups);
    store.setItem(LOCAL_LIBRARY_KEY, serialized);
    return store.getItem(LOCAL_LIBRARY_KEY) === serialized;
  } catch {
    return false;
  }
}
