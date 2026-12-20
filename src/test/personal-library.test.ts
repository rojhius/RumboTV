import { describe, expect, it } from "vitest";
import {
  classifyProgress,
  groupName,
  moveFavorite,
  parseRemoteGroups,
} from "../lib/personal-library";

describe("Mi mando", () => {
  it("moves only one step, without mutating its input", () => {
    const original = ["one", "two", "three"];
    expect(moveFavorite(original, "two", -1)).toEqual(["two", "one", "three"]);
    expect(moveFavorite(original, "two", 1)).toEqual(["one", "three", "two"]);
    expect(moveFavorite(original, "one", -1)).toBe(original);
    expect(moveFavorite(original, "missing", 1)).toBe(original);
    expect(original).toEqual(["one", "two", "three"]);
  });
  it("imports only known favorites and regenerates group identifiers", () => {
    const contents = JSON.stringify({
      format: "rumbo-mi-mando",
      version: 1,
      groups: [
        { id: "external", name: " Mis   noticias ", items: ["one", "unknown", "one", "two"] },
      ],
    });
    expect(parseRemoteGroups(contents, ["one", "two"], () => "local")).toEqual([
      { id: "local", name: "Mis noticias", items: ["one", "two"] },
    ]);
  });
  it("rejects foreign versions, duplicate groups, large and invalid members", () => {
    const make = (groups: unknown[]) =>
      JSON.stringify({ format: "rumbo-mi-mando", version: 1, groups });
    expect(() => parseRemoteGroups("{}", [], () => "local")).toThrow();
    expect(() => parseRemoteGroups(" ".repeat(200001), [], () => "local")).toThrow();
    expect(() =>
      parseRemoteGroups(
        make([
          { name: "Cine", items: [] },
          { name: " cine ", items: [] },
        ]),
        [],
        () => "local",
      ),
    ).toThrow();
    expect(() =>
      parseRemoteGroups(make([{ name: "Cine", items: [7] }]), [], () => "local"),
    ).toThrow();
    expect(groupName(" x ".repeat(80)).length).toBe(40);
  });
});

describe("Mi lista", () => {
  const watch = { id: "film", watched: "2026-12-20" };
  it("classifies unseen, incomplete, unknown-duration and completed recordings", () => {
    expect(classifyProgress()).toBe("pending");
    expect(classifyProgress({ ...watch, position: 0, duration: 0 })).toBe("pending");
    expect(classifyProgress({ ...watch, position: 43, duration: 100 })).toBe("continuing");
    expect(classifyProgress({ ...watch, position: 7, duration: 0 })).toBe("continuing");
    expect(classifyProgress({ ...watch, position: 95, duration: 100, episodeId: "e1" })).toBe(
      "completed",
    );
  });
});
