import type { History, RemoteGroup } from "./personal-library";

export const LIBRARY_FILE_CAP = 2_000_000;
const FAVORITE_CAP = 500;
const HISTORY_CAP = 100;
const GROUP_CAP = 20;
const MAX_MEDIA_SECONDS = 31_536_000;

// A backup contains ordinary library data, never its visitor capability,
// any account credentials, network identifiers, or a token hash.
export type LibraryState = { favorites: string[]; history: History[]; theme: "dark" | "light" };
export type BackupGroup = { name: string; items: string[] };
export type LibraryBackup = LibraryState & {
  format: "rumbo-biblioteca";
  version: 1;
  exportedAt: string;
  groups: BackupGroup[];
};

function object(value: unknown): Record<string, unknown> {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value))
  )
    throw new Error("Formato de biblioteca no válido.");
  return value as Record<string, unknown>;
}
function keys(row: Record<string, unknown>, required: string[], optional: string[] = []) {
  if (
    required.some((key) => !Object.hasOwn(row, key)) ||
    Object.keys(row).some((key) => !required.includes(key) && !optional.includes(key))
  )
    throw new Error("La copia contiene campos no permitidos o incompletos.");
}
function boundedArray(value: unknown, limit: number, message: string): unknown[] {
  if (!Array.isArray(value) || value.length > limit) throw new Error(message);
  return value;
}
export function validMediaId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length >= 1 &&
    value.length <= 120 &&
    /^[A-Za-z0-9._:/@+\-]+$/.test(value)
  );
}
function mediaId(value: unknown) {
  if (!validMediaId(value)) throw new Error("Identificador de contenido no válido.");
  return value;
}
function date(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value))
    throw new Error("Fecha de visionado no válida.");
  const time = Date.parse(value);
  if (!Number.isFinite(time) || new Date(time).toISOString() !== value)
    throw new Error("Fecha de visionado no válida.");
  return value;
}
function seconds(value: unknown) {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > MAX_MEDIA_SECONDS
  )
    throw new Error("Progreso de reproducción no válido.");
  return value;
}
function unique<T>(values: T[]) {
  return [...new Set(values)];
}
function readHistory(value: unknown): History[] {
  const values = boundedArray(
    value,
    HISTORY_CAP,
    "La copia admite hasta 100 entradas de historial.",
  );
  const seen = new Set<string>();
  return values.map((entry) => {
    const row = object(entry);
    keys(row, ["id", "position", "duration", "watched"], ["episodeId"]);
    const id = mediaId(row["id"]);
    if (seen.has(id)) throw new Error("La copia contiene entradas de historial duplicadas.");
    seen.add(id);
    return {
      id,
      position: seconds(row["position"]),
      duration: seconds(row["duration"]),
      watched: date(row["watched"]),
      ...(Object.hasOwn(row, "episodeId") ? { episodeId: mediaId(row["episodeId"]) } : {}),
    };
  });
}
function readFavorites(value: unknown) {
  return unique(
    boundedArray(value, FAVORITE_CAP, "La copia admite hasta 500 favoritos.").map(mediaId),
  );
}
export function readLibraryState(value: unknown): LibraryState {
  const row = object(value);
  keys(row, ["favorites", "history", "theme"]);
  if (row["theme"] !== "dark" && row["theme"] !== "light")
    throw new Error("Tema de biblioteca no válido.");
  return {
    favorites: readFavorites(row["favorites"]),
    history: readHistory(row["history"]),
    theme: row["theme"],
  };
}
function readGroups(value: unknown, favorites: string[]) {
  const seen = new Set<string>();
  const favoriteIds = new Set(favorites);
  return boundedArray(value, GROUP_CAP, "La copia admite hasta 20 grupos.").map(
    (entry): BackupGroup => {
      const row = object(entry);
      keys(row, ["name", "items"]);
      const raw = row["name"];
      if (typeof raw !== "string" || raw.length > 40 || /[\u0000-\u001f\u007f]/.test(raw))
        throw new Error("Nombre de grupo no válido.");
      const name = raw.trim().replace(/\s+/g, " ");
      const key = name.toLocaleLowerCase("es");
      if (!name || seen.has(key)) throw new Error("Nombres de grupo no válidos o repetidos.");
      seen.add(key);
      const items = unique(
        boundedArray(row["items"], FAVORITE_CAP, "Grupo demasiado grande.").map(mediaId),
      );
      if (items.some((id) => !favoriteIds.has(id)))
        throw new Error("Un grupo contiene favoritos que faltan en la copia.");
      return { name, items };
    },
  );
}
export function readLibraryBackup(text: string): LibraryBackup {
  if (text.length > LIBRARY_FILE_CAP || new TextEncoder().encode(text).length > LIBRARY_FILE_CAP)
    throw new Error("El archivo supera el límite de 2 MB.");
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("No se pudo leer el archivo JSON.");
  }
  const row = object(data);
  keys(row, ["format", "version", "exportedAt", "favorites", "history", "theme", "groups"]);
  if (row["format"] !== "rumbo-biblioteca" || row["version"] !== 1)
    throw new Error("No es una copia completa de RumboTV.");
  const state = readLibraryState({
    favorites: row["favorites"],
    history: row["history"],
    theme: row["theme"],
  });
  return {
    ...state,
    format: "rumbo-biblioteca",
    version: 1,
    exportedAt: date(row["exportedAt"]),
    groups: readGroups(row["groups"], state.favorites),
  };
}
export function makeLibraryBackup(
  state: LibraryState,
  groups: RemoteGroup[],
  exportedAt = new Date().toISOString(),
) {
  // Select exact allowed fields. Do not spread the provider's context (which contains the token).
  const text = JSON.stringify({
    format: "rumbo-biblioteca",
    version: 1,
    exportedAt,
    favorites: state.favorites,
    history: state.history.map(({ id, position, duration, watched, episodeId }) => ({
      id,
      position,
      duration,
      watched,
      ...(episodeId ? { episodeId } : {}),
    })),
    theme: state.theme,
    groups: groups.map(({ name, items }) => ({ name, items })),
  });
  return JSON.stringify(readLibraryBackup(text));
}

export type MergeStats = {
  addedFavorites: number;
  addedHistory: number;
  updatedHistory: number;
  skippedFavorites: number;
  skippedHistory: number;
};
export function mergeLibrary(current: LibraryState, incoming: LibraryState, applyTheme: boolean) {
  const stats: MergeStats = {
    addedFavorites: 0,
    addedHistory: 0,
    updatedHistory: 0,
    skippedFavorites: 0,
    skippedHistory: 0,
  };
  const favorites = [...current.favorites];
  const known = new Set(favorites);
  for (const id of incoming.favorites) {
    if (known.has(id)) continue;
    if (favorites.length >= FAVORITE_CAP) {
      stats.skippedFavorites++;
      continue;
    }
    favorites.push(id);
    known.add(id);
    stats.addedFavorites++;
  }
  const historyById = new Map(current.history.map((entry) => [entry.id, entry]));
  // Current IDs never disappear. For the same ID, retain the most recent record.
  // Additional history is added newest-first into free slots; overflow is reported.
  for (const entry of [...incoming.history].sort(
    (a, b) => Date.parse(b.watched) - Date.parse(a.watched),
  )) {
    const previous = historyById.get(entry.id);
    if (previous) {
      if (Date.parse(entry.watched) > Date.parse(previous.watched)) {
        historyById.set(entry.id, entry);
        stats.updatedHistory++;
      }
    } else if (historyById.size < HISTORY_CAP) {
      historyById.set(entry.id, entry);
      stats.addedHistory++;
    } else stats.skippedHistory++;
  }
  const history = [...historyById.values()].sort(
    (a, b) => Date.parse(b.watched) - Date.parse(a.watched),
  );
  const state: LibraryState = {
    favorites,
    history,
    theme: applyTheme ? incoming.theme : current.theme,
  };
  return { state, stats };
}
export function mergeGroups(
  current: RemoteGroup[],
  incoming: BackupGroup[],
  favorites: string[],
  makeId: () => string,
) {
  const groups = current.map((group) => ({ ...group, items: [...group.items] }));
  const allowed = new Set(favorites);
  let addedGroups = 0,
    skippedGroups = 0,
    skippedGroupItems = 0;
  for (const group of incoming) {
    const existing = groups.find(
      (g) => g.name.toLocaleLowerCase("es") === group.name.toLocaleLowerCase("es"),
    );
    if (!existing && groups.length >= GROUP_CAP) {
      skippedGroups++;
      continue;
    }
    const items = group.items.filter((id) => allowed.has(id));
    skippedGroupItems += group.items.length - items.length;
    if (existing) existing.items = unique([...existing.items, ...items]);
    else {
      groups.push({ id: makeId(), name: group.name, items });
      addedGroups++;
    }
  }
  return { groups, addedGroups, skippedGroups, skippedGroupItems };
}

// Optimistic concurrency without a schema migration; the backing store writes
// only if the row still has the revision we just read, or creates it if absent.
export type LibrarySnapshot = { state: LibraryState; revision: string | null };
export async function mergeLibraryWithStore(
  incoming: LibraryState,
  applyTheme: boolean,
  read: () => Promise<LibrarySnapshot>,
  write: (snapshot: LibrarySnapshot, state: LibraryState) => Promise<boolean>,
) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const snapshot = await read();
    const result = mergeLibrary(snapshot.state, incoming, applyTheme);
    if (JSON.stringify(result.state) === JSON.stringify(snapshot.state)) return result;
    if (await write(snapshot, result.state)) return result;
  }
  throw new Error(
    "La biblioteca cambió durante la importación. Vuelve a intentarlo; no se han sobrescrito sus datos.",
  );
}
