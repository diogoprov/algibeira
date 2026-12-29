import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { Service } from "@finapp/core";

// Modelo local do LM Studio/Bionic, neste computador. Só fala com 127.0.0.1: nada vai para a internet.
const URL_BASE = "http://127.0.0.1:1234";
const MODEL = "qwen/qwen3.8-27b"; // o modelo testado
const LMS = join(homedir(), ".lmstudio", "bin", "lms");
const UNLOAD_AFTER = 300; // segundos sem uso até liberar a memória

// Mensagem que pode ir para a tela.
export class LocalModelError extends Error {}

const SYSTEM = `Você recebe a lista de serviços que uma pessoa paga, com a categoria de cada um. Encontre grupos de serviços que oferecem uma mesma função, mesmo que só em parte: talvez a pessoa pague duas vezes pela mesma coisa.
- Considere tudo o que cada serviço inclui, não só o nome. Um pacote de escritório, por exemplo, costuma incluir espaço para arquivos.
- Compare entre categorias diferentes.
- Sociedades científicas, revistas, lojas e serviços de vídeo com catálogos diferentes não são a mesma função: deixe de fora.
- Primeiro, em "servicos", diga em até 8 palavras o que cada serviço da lista oferece, um por um, na ordem. Depois forme os grupos.
- "funcao": uma frase curta com o que eles têm em comum.
- "pergunta": uma pergunta curta e gentil que ajude a pessoa a ver se precisa de todos. Você não sabe o que ela usa. Não mande cancelar, não julgue e não fale de valores.
- Sem nada em comum, devolva a lista vazia.
- Português do Brasil.`;

const object = (properties: Record<string, unknown>) => ({ type: "object", additionalProperties: false, required: Object.keys(properties), properties });
// "servicos" vem antes, e completo, de propósito: sem descrever cada serviço, o modelo quase não encontra grupos.
const schema = (names: string[]) => object({
  servicos: { type: "array", minItems: names.length, maxItems: names.length, items: object({ nome: { type: "string", enum: names }, oferece: { type: "string" } }) },
  grupos: {
    type: "array", maxItems: 5,
    items: object({ funcao: { type: "string" }, itens: { type: "array", minItems: 2, items: { type: "string", enum: names } }, pergunta: { type: "string" } }),
  },
});

const listModels = async (): Promise<string[] | null> => {
  const r = await fetch(`${URL_BASE}/v1/models`, { signal: AbortSignal.timeout(3000) }).catch(() => null);
  if (!r?.ok) return null;
  return ((await r.json()) as { data: { id: string }[] }).data.map((m) => m.id);
};
const lms = (...args: string[]) => promisify(execFile)(LMS, args, { timeout: 30_000 });

// O comando às vezes diz que o servidor já parou com ele ainda aberto: confere e repete.
async function stopServer(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await lms("server", "stop").catch(() => {});
    if ((await listModels()) === null) return;
    await new Promise((r) => setTimeout(r, 1000));
  }
}

// Pergunta ao modelo e devolve o JSON como veio; quem chama confere.
export async function askLocalModel(services: readonly Service[]): Promise<unknown> {
  let models = await listModels();
  const started = models === null;
  if (started) {
    await lms("server", "start", "--port", "1234", "--bind", "127.0.0.1").catch(() => {
      throw new LocalModelError("Não consegui ligar o Bionic. Ele precisa estar instalado neste computador.");
    });
    models = await listModels();
  }
  try {
    if (!models?.includes(MODEL)) throw new LocalModelError(`O Bionic está ligado, mas falta baixar nele o modelo ${MODEL}.`);
    const r = await fetch(`${URL_BASE}/v1/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: AbortSignal.timeout(180_000),
      body: JSON.stringify({
        model: MODEL, ttl: UNLOAD_AFTER, max_tokens: 3000, temperature: 0,
        reasoning_effort: "none", // com raciocínio, a resposta vem no campo errado
        messages: [{ role: "system", content: SYSTEM }, { role: "user", content: services.map((s) => `- ${s.name} [${s.category}]`).join("\n") }],
        response_format: { type: "json_schema", json_schema: { name: "servicos", strict: true, schema: schema(services.map((s) => s.name)) } },
      }),
    });
    if (!r.ok) throw new Error(`o modelo respondeu com erro ${r.status}`);
    const body = (await r.json()) as { choices: { message: { content: string } }[] };
    return JSON.parse(body.choices[0]!.message.content);
  } finally {
    if (started) await stopServer(); // desliga só o que ligou
  }
}
