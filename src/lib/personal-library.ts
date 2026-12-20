export type History = {
  id: string;
  position: number;
  duration: number;
  watched: string;
  episodeId?: string;
};

export type RemoteGroup = { id: string; name: string; items: string[] };
export const GROUP_CAP = 20;
export const FAVORITE_CAP = 500;

export function moveFavorite(ids: string[], id: string, offset: -1 | 1) {
  const index = ids.indexOf(id);
  const target = index + offset;
  if (index < 0 || target < 0 || target >= ids.length) return ids;
  const next = [...ids];
  const current = next[index];
  const adjacent = next[target];
  if (current === undefined || adjacent === undefined) return ids;
  next[index] = adjacent;
  next[target] = current;
  return next;
}

export function classifyProgress(history?: History): "pending" | "continuing" | "completed" {
  if (!history || history.position <= 0) return "pending";
  if (
    history.duration > 0 &&
    (history.position / history.duration >= 0.95 || history.duration - history.position <= 0.5)
  )
    return "completed";
  return "continuing";
}

export function groupName(value: string) {
  return value.trim().replace(/\s+/g, " ").slice(0, 40);
}

export function parseRemoteGroups(
  source: string,
  favorites: string[],
  makeId: () => string,
): RemoteGroup[] {
  if (source.length > 200_000) throw new Error("Archivo demasiado grande");
  const parsed = JSON.parse(source);
  if (parsed?.format !== "rumbo-mi-mando" || parsed?.version !== 1 || !Array.isArray(parsed.groups))
    throw new Error("Formato de Mi mando no reconocido");
  if (parsed.groups.length > GROUP_CAP) throw new Error("Hay demasiados grupos");
  const allowed = new Set(favorites);
  const names = new Set<string>();
  return parsed.groups.map((group: { name?: unknown; items?: unknown } | null) => {
    if (!group || typeof group.name !== "string" || !Array.isArray(group.items))
      throw new Error("Grupo incompleto");
    if (group.items.length > FAVORITE_CAP || group.items.some((id) => typeof id !== "string"))
      throw new Error("Favoritos no válidos");
    const name = groupName(group.name);
    const key = name.toLocaleLowerCase("es");
    if (!name || names.has(key)) throw new Error("Nombres de grupo no válidos");
    names.add(key);
    return {
      id: makeId(),
      name,
      items: [...new Set<string>(group.items)].filter((id) => allowed.has(id)),
    };
  });
}
