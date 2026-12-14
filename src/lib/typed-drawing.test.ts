import { describe, expect, it } from "vitest";
import { cleanDrawing, cleanDrawings, drawingArea, drawingSummary, drawnTranscription, drawsAnswer, jpegBytes, MAX_ITEMS } from "./typed-drawing";

const Q = "11111111-1111-4111-8111-111111111111";

describe("drawn answers", () => {
  it("draws only graph and diagram questions that have a box", () => {
    expect(drawsAnswer({ type: "graph_diagram", regions: [{}] })).toBe(true);
    expect(drawsAnswer({ type: "graph_diagram", regions: [] })).toBe(false);
    expect(drawsAnswer({ type: "short", regions: [{}] })).toBe(false);
  });

  it("keeps sound items and drops the rest", () => {
    const d = cleanDrawing([
      { kind: "cross", page: 3, x: 0.5, y: 0.4 },
      { kind: "cross", page: 3, x: 2, y: -1 },
      { kind: "cross", page: 0, x: 0.5, y: 0.5 },
      { kind: "line", page: 3, points: [[0.1, 0.2], [0.3, "x"], [0.4, 0.5]] },
      { kind: "line", page: 3, points: [[0.1, 0.2]] },
      { kind: "label", page: 3, x: 0.2, y: 0.2, text: "  anode   " },
      { kind: "label", page: 3, x: 0.2, y: 0.2, text: "" },
      { kind: "circle", page: 3 },
      null,
    ]);
    expect(d).toEqual([
      { kind: "cross", page: 3, x: 0.5, y: 0.4 },
      { kind: "cross", page: 3, x: 1, y: 0 },
      { kind: "line", page: 3, points: [[0.1, 0.2], [0.4, 0.5]] },
      { kind: "label", page: 3, x: 0.2, y: 0.2, text: "anode" },
    ]);
    expect(cleanDrawing(Array.from({ length: MAX_ITEMS + 50 }, () => ({ kind: "cross", page: 1, x: 0.1, y: 0.1 })))).toHaveLength(MAX_ITEMS);
    expect(cleanDrawings({ [Q]: [{ kind: "cross", page: 1, x: 0.1, y: 0.1 }], other: [{ kind: "cross", page: 1, x: 0.1, y: 0.1 }] }, [Q])).toEqual({ [Q]: [{ kind: "cross", page: 1, x: 0.1, y: 0.1 }] });
    expect(cleanDrawings("nonsense", [Q])).toEqual({});
  });

  it("says what was drawn for the markers and the teacher", () => {
    const items = cleanDrawing([
      { kind: "cross", page: 1, x: 0.1, y: 0.1 }, { kind: "cross", page: 1, x: 0.2, y: 0.2 },
      { kind: "line", page: 1, points: [[0.1, 0.1], [0.2, 0.2]] },
      { kind: "label", page: 1, x: 0.3, y: 0.3, text: 'the "anode"' },
    ]);
    expect(drawingSummary(items)).toBe(`[drawn on the paper: 2 crosses, 1 line; labels: "the 'anode'"]`);
    expect(drawingSummary([])).toBe("");
    expect(drawnTranscription(items.slice(0, 1), " It levels off ")).toBe("[drawn on the paper: 1 cross]\nIt levels off");
  });

  it("shows the box with room for the axes, inside the page", () => {
    const a = drawingArea({ x: 0.2, y: 0.1, w: 0.5, h: 0.5 });
    expect(a.x).toBeLessThan(0.2);
    expect(a.y).toBeLessThan(0.1);
    expect(a.x + a.w).toBeGreaterThan(0.7);
    expect(a.y + a.h).toBeGreaterThan(0.6);
    const edge = drawingArea({ x: 0, y: 0, w: 1, h: 1 });
    expect(edge).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });

  it("accepts only a JPEG", () => {
    const jpeg = btoa(String.fromCharCode(0xff, 0xd8, 0xff, 0xe0, 1, 2, 3));
    expect(jpegBytes(jpeg)?.[0]).toBe(0xff);
    expect(jpegBytes(`data:image/jpeg;base64,${jpeg}`)?.length).toBe(7);
    expect(jpegBytes(btoa("<svg></svg>"))).toBeNull();
    expect(jpegBytes("not base64!")).toBeNull();
  });
});
