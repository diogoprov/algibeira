import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { askLocalModel } from "../src/localModel.js";

// ⚠️ Modelo e comando falsos: o teste não liga o Bionic nem usa a rede.
const commands: string[] = [];
let running = false;
let installed = true;
vi.mock("node:child_process", () => ({
  execFile: (_file: string, args: string[], _options: unknown, done: (e: Error | null, out?: string) => void) => {
    commands.push(args.slice(0, 2).join(" "));
    if (!installed) return done(new Error("ENOENT"));
    running = args[1] === "start";
    done(null, "");
  },
}));

const services = [{ name: "Alfa", category: "Software" }, { name: "Beta", category: "Lazer" }] as unknown as Parameters<typeof askLocalModel>[0];
let models: string[];
let reply: () => Response;
let sent: { url: string; body: string }[];
beforeEach(() => {
  commands.length = 0;
  [running, installed, models, sent] = [false, true, ["qwen/qwen3.8-27b"], []];
  reply = () => Response.json({ choices: [{ message: { content: '{"grupos":[]}' } }] });
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (!running) throw new Error("ECONNREFUSED");
    if (url.endsWith("/models")) return Response.json({ data: models.map((id) => ({ id })) });
    sent.push({ url, body: String(init?.body) });
    return reply();
  });
});
afterEach(() => vi.unstubAllGlobals());

it("já ligado: pergunta só neste computador, com nomes e categorias, e não desliga", async () => {
  running = true;
  expect(await askLocalModel(services)).toEqual({ grupos: [] });
  expect(sent).toHaveLength(1);
  expect(new URL(sent[0]!.url).hostname).toBe("127.0.0.1");
  expect(JSON.parse(sent[0]!.body).messages[1].content).toBe("- Alfa [Software]\n- Beta [Lazer]");
  expect(commands).toEqual([]);
});

it("desligado: liga, pergunta e desliga", async () => {
  expect(await askLocalModel(services)).toEqual({ grupos: [] });
  expect(commands).toEqual(["server start", "server stop"]);
  expect(running).toBe(false);
});

it("desliga o que ligou também quando a resposta falha", async () => {
  reply = () => new Response("", { status: 500 });
  await expect(askLocalModel(services)).rejects.toThrow("erro 500");
  expect(running).toBe(false);
});

it("sem o programa ou sem o modelo, diz o que falta", async () => {
  models = [];
  await expect(askLocalModel(services)).rejects.toThrow(/falta baixar nele o modelo/);
  expect(sent).toEqual([]);
  installed = false;
  await expect(askLocalModel(services)).rejects.toThrow(/precisa estar instalado/);
});
