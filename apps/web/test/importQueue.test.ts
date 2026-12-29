import { expect, it } from "vitest";
import { add, EMPTY, go, next, saved, stateOf, waiting } from "../src/importQueue";

const file = (name: string, lastModified = 1) => ({ name, size: 10, lastModified });
const names = (q: typeof EMPTY) => q.items.map((i) => i.file.name);

it("abre o primeiro em ordem de nome; os outros esperam a vez", () => {
  const q = add(EMPTY, [file("f-10.csv"), file("f-2.csv"), file("f-1.csv")]);
  expect(names(q)).toEqual(["f-1.csv", "f-2.csv", "f-10.csv"]);
  expect(q.items.map((_, i) => stateOf(q, i))).toEqual(["open", "waiting", "waiting"]);
  expect(waiting(q)).toBe(2);
});

it("passar adiante sem gravar é diferente de gravar", () => {
  let q = add(EMPTY, [file("a"), file("b"), file("c")]);
  q = next(saved(q, q.items[0]!.file))!;
  q = next(q)!;
  expect(q.items.map((_, i) => stateOf(q, i))).toEqual(["saved", "skipped", "open"]);
  expect(next(q)).toBeNull();
  q = go(q, 1);
  expect(q.items.map((_, i) => stateOf(q, i))).toEqual(["saved", "open", "skipped"]);
});

it("arquivos novos entram no fim sem tirar a prévia da tela enquanto houver fila", () => {
  let q = add(EMPTY, [file("b"), file("c")]);
  q = add(q, [file("a"), file("b")]); // b já está na fila
  expect(names(q)).toEqual(["b", "c", "a"]);
  expect(q.current).toBe(0);
});

it("no fim da fila, o arquivo solto abre na hora; repetido volta a abrir; versão nova do mesmo nome é outro arquivo", () => {
  let q = add(EMPTY, [file("a")]);
  q = add(q, [file("b")]);
  expect(q.current).toBe(1);
  q = add(q, [file("a")]);
  expect([names(q), q.current]).toEqual([["a", "b"], 0]);
  const { visit } = q;
  q = add(q, [file("a")]); // o mesmo que já está na tela: nova prévia
  expect([q.current, q.visit]).toEqual([0, visit + 1]);
  q = add(q, [file("a", 2)]);
  expect([names(q), q.current]).toEqual([["a", "b", "a"], 2]);
  expect(add(q, [])).toBe(q);
});
