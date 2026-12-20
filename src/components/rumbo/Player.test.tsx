import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Media } from "@/lib/catalog";
import { Player } from "./Player";

const { discover } = vi.hoisted(() => ({ discover: vi.fn() }));
vi.mock("./audio-only", () => ({ discoverStandaloneAudio: discover }));

const { library } = vi.hoisted(() => ({
  library: {
    ready: true,
    token: "",
    history: [] as { id: string; position: number; duration: number; episodeId?: string }[],
    remember: vi.fn(),
  },
}));
vi.mock("./Library", () => ({ useLibrary: () => library }));
vi.mock("@tanstack/react-query", () => ({
  useMutation: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: () => vi.fn() }));
vi.mock("@/lib/library.functions", () => ({ reportStream: vi.fn() }));

const episodes = [
  {
    id: "ep1",
    title: "Primer episodio",
    season: 1,
    number: 1,
    video_url: "https://example.com/1.mp4",
  },
  {
    id: "ep2",
    title: "Segundo episodio",
    season: 1,
    number: 2,
    video_url: "https://example.com/2.mp4",
  },
];
function item(part: number): Media {
  return {
    id: "serie-de-prueba",
    title: episodes[part]!.title,
    live: false,
    streams: [{ quality: "Auto", priority: 0, url: episodes[part]!.video_url }],
    episodes,
    languages: ["spa"],
    subtitles: [],
    country: "ES",
    categories: [],
    logo: "",
    featured: false,
    year: null,
    license: "CC BY 4.0",
    author: "",
    source: "",
    description: "",
  };
}
const video = () => document.querySelector("video")!;
describe("embedded player controls", () => {
  beforeEach(() => {
    library.history = [];
    library.remember.mockReset();
    vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("tries the next approved source after a bounded retry without navigation", () => {
    vi.useFakeTimers();
    const media = item(0);
    media.streams.push({
      quality: "Alternativa",
      priority: 1,
      url: "https://example.com/alternative.mp4",
    });
    const onNext = vi.fn();
    render(<Player item={media} onNext={onNext} />);
    expect(video().getAttribute("src")).toBe("https://example.com/1.mp4");
    fireEvent.error(video());
    act(() => vi.advanceTimersByTime(1100));
    fireEvent.error(video());
    expect(video().getAttribute("src")).toBe("https://example.com/alternative.mp4");
    expect(onNext).not.toHaveBeenCalled();
  });

  it("offers a real next episode manually without auto-advancing by default", () => {
    vi.useFakeTimers();
    const onNext = vi.fn();
    render(<Player item={item(0)} onNext={onNext} />);
    Object.defineProperty(video(), "duration", { value: 120 });
    fireEvent.ended(video());
    act(() => vi.advanceTimersByTime(10500));
    expect(onNext).not.toHaveBeenCalled();
    expect(library.remember).toHaveBeenLastCalledWith("serie-de-prueba", 120, 120, "ep1");
    fireEvent.click(screen.getByRole("button", { name: "Ver siguiente" }));
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it("does not restore a legacy or different episode's timestamp into a later episode", () => {
    library.history = [{ id: "serie-de-prueba", position: 58, duration: 120, episodeId: "ep1" }];
    const a = render(<Player item={item(1)} />);
    Object.defineProperty(video(), "duration", { value: 120 });
    fireEvent.loadedMetadata(video());
    expect(video().currentTime).toBe(0);
    a.unmount();
    library.history = [{ id: "serie-de-prueba", position: 58, duration: 120, episodeId: "ep2" }];
    render(<Player item={item(1)} />);
    Object.defineProperty(video(), "duration", { value: 120 });
    fireEvent.loadedMetadata(video());
    expect(video().currentTime).toBe(58);
  });
});

describe("DVR on a native live signal", () => {
  beforeEach(() => {
    library.history = [];
    vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  function setup() {
    render(<Player item={{ ...item(0), live: true, episodes: [] }} />);
    const v = video();
    let bounds = { start: 150, end: 175 };
    Object.defineProperties(v, {
      duration: { value: Infinity },
      readyState: { value: 4 },
      seekable: { get: () => ({ length: 1, start: () => bounds.start, end: () => bounds.end }) },
    });
    v.currentTime = 173;
    fireEvent.canPlay(v);
    fireEvent.timeUpdate(v);
    return {
      v,
      move: (start: number, end: number) => {
        bounds = { start, end };
        fireEvent.progress(v);
      },
    };
  }

  it("only exposes rewind after a real usable buffer becomes available", () => {
    const { v, move } = setup();
    expect(screen.queryByRole("slider", { name: "Posición dentro del directo" })).toBeNull();
    move(150, 210);
    fireEvent.playing(v);
    const slider = screen.getByRole("slider", { name: "Posición dentro del directo" });
    fireEvent.change(slider, { target: { value: "165" } });
    expect(v.currentTime).toBe(165);
    expect(screen.getByText("EN DIFERIDO")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Volver al directo" }));
    expect(v.currentTime).toBe(208);
  });

  it("clamps a rewind to the new oldest position as the window rolls", () => {
    const { v, move } = setup();
    move(150, 210);
    v.currentTime = 162;
    fireEvent.timeUpdate(v);
    move(168, 228);
    fireEvent.click(screen.getByRole("button", { name: "Retroceder 10 segundos en el directo" }));
    expect(v.currentTime).toBe(168);
  });
});

describe("standalone live audio", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    discover.mockReset();
  });

  it("replaces the full media source only after an independent track is confirmed and chosen", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("iPhone AppleWebKit");
    vi.spyOn(HTMLMediaElement.prototype, "canPlayType").mockReturnValue("maybe");
    vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
    const main = "https://example.com/canal/master.m3u8";
    const audio = "https://example.com/canal/audio.m3u8";
    discover.mockResolvedValue({ url: audio, label: "Català" });
    render(
      <Player
        item={{
          ...item(0),
          live: true,
          episodes: [],
          streams: [{ url: main, priority: 0, quality: "Auto" }],
        }}
      />,
    );
    expect(video().getAttribute("src")).toBe(main);
    fireEvent.click(screen.getByRole("button", { name: "Ajustes de reproducción" }));
    fireEvent.click(screen.getByRole("button", { name: "Comprobar si ofrece solo audio" }));
    const listen = await screen.findByRole("button", { name: "Escuchar solo audio · Català" });
    expect(video().getAttribute("src")).toBe(main);
    fireEvent.click(listen);
    expect(video().getAttribute("src")).toBe(audio);
    expect(video().querySelectorAll("track")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Ajustes de reproducción" }));
    fireEvent.click(screen.getByRole("button", { name: "Volver al vídeo" }));
    expect(video().getAttribute("src")).toBe(main);
  });
});
