export interface Tile {
  x: number;
  y: number;
  w: number;
  h: number;
}

// Treemap "squarified": preenche a caixa em faixas ao longo do lado menor e fecha a faixa quando
// mais um bloco deixaria os blocos mais compridos. `values` positivos, do maior para o menor.
// Só geometria (pixel): os valores exibidos nunca passam por aqui.
export function treemap(values: readonly number[], width: number, height: number): Tile[] {
  const total = values.reduce((s, v) => s + v, 0);
  const areas = values.map((v) => (v / total) * width * height);
  const tiles: Tile[] = [];
  let [x, y, w, h] = [0, 0, width, height];
  let start = 0;
  while (start < areas.length) {
    const side = Math.min(w, h);
    const worst = (row: number[]) => {
      const depth = row.reduce((s, a) => s + a, 0) / side;
      return Math.max(...row.map((a) => Math.max(depth ** 2 / a, a / depth ** 2)));
    };
    let end = start + 1;
    while (end < areas.length && worst(areas.slice(start, end + 1)) <= worst(areas.slice(start, end))) end++;
    const row = areas.slice(start, end);
    const depth = row.reduce((s, a) => s + a, 0) / side;
    let offset = 0;
    for (const a of row) {
      const length = a / depth;
      tiles.push(w >= h ? { x, y: y + offset, w: depth, h: length } : { x: x + offset, y, w: length, h: depth });
      offset += length;
    }
    if (w >= h) [x, w] = [x + depth, w - depth];
    else [y, h] = [y + depth, h - depth];
    start = end;
  }
  return tiles;
}
