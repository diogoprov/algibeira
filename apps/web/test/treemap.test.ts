import { describe, expect, it } from "vitest";
import { treemap } from "../src/treemap";

describe("treemap", () => {
  const values = [60, 25, 10, 4, 1];
  const tiles = treemap(values, 400, 200);

  it("área proporcional ao valor, dentro da caixa", () => {
    tiles.forEach((t, i) => {
      expect(t.w * t.h).toBeCloseTo((values[i]! / 100) * 400 * 200, 6);
      expect(t.x).toBeGreaterThanOrEqual(0);
      expect(t.y).toBeGreaterThanOrEqual(0);
      expect(t.x + t.w).toBeLessThanOrEqual(400 + 1e-6);
      expect(t.y + t.h).toBeLessThanOrEqual(200 + 1e-6);
    });
  });

  it("nenhum bloco cobre outro", () => {
    for (const [i, a] of tiles.entries()) {
      for (const b of tiles.slice(i + 1)) {
        const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        expect(Math.min(overlapX, overlapY)).toBeLessThan(1e-6);
      }
    }
  });

  it("sem valores: sem blocos", () => {
    expect(treemap([], 400, 200)).toEqual([]);
  });
});
