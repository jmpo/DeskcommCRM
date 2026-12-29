/**
 * O serviço de gravação, de mentira: responde como o de verdade e guarda tudo o que o
 * navegador manda, já aberto. O gravador comprime duas vezes (o envio e, dentro dele, cada
 * retrato da tela); procurar um dado sem abrir as duas camadas daria sempre "não saiu".
 */
import { gunzipSync } from "node:zlib";

import type { BrowserContext, Request } from "@playwright/test";

const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };

/** O painel do serviço pedindo o MÁXIMO: sem máscara, com console, rede e cliques. O navegador tem de ignorar
 *  (a rede fica com `lib/gravacao/gravador-painel.test.ts`: em `localhost` a biblioteca nunca a grava). */
const PEDINDO_TUDO = {
  token: "phc_e2e",
  supportedCompression: ["gzip", "gzip-js"],
  hasFeatureFlags: false,
  captureDeadClicks: true,
  capturePerformance: { network_timing: true, web_vitals: true },
  autocapture_opt_out: false,
  autocaptureExceptions: true,
  analytics: { endpoint: "/i/v0/e/" },
  elementsChainAsString: true,
  heatmaps: true,
  surveys: false,
  defaultIdentifiedOnly: true,
  sessionRecording: {
    endpoint: "/s/",
    consoleLogRecordingEnabled: true,
    recorderVersion: "v2",
    recordCanvas: true,
    canvasFps: 4,
    canvasQuality: "0.4",
    networkPayloadCapture: { recordBody: true, recordHeaders: true },
    masking: { maskAllInputs: false, maskTextSelector: ".nada" },
  },
};

/**
 * O gravador não grava robô, e o navegador dos testes se apresenta como um. Sem isto ele
 * fica mudo, e "nada vazou" seria verdade por não ter gravado nada.
 */
export const pareceGente = {
  userAgent: "Mozilla/5.0 (Linux; Android 14; SM-A155M) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36",
};

const comprimido = (b: Buffer) => b[0] === 0x1f && b[1] === 0x8b;

function aberto(valor: unknown): unknown {
  if (typeof valor === "string") {
    const bytes = Buffer.from(valor, "latin1");
    return comprimido(bytes) ? aberto(JSON.parse(gunzipSync(bytes).toString("utf8"))) : valor;
  }
  if (Array.isArray(valor)) return valor.map(aberto);
  if (valor && typeof valor === "object") return Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, aberto(v)]));
  return valor;
}

function corpo(pedido: Request): unknown {
  const cru = pedido.postDataBuffer();
  if (!cru) return null;
  if (comprimido(cru)) return aberto(JSON.parse(gunzipSync(cru).toString("utf8")));
  const texto = cru.toString("utf8");
  const deFormulario = new URLSearchParams(texto).get("data");
  return aberto(JSON.parse(deFormulario ? Buffer.from(deFormulario, "base64").toString("utf8") : texto));
}

interface Evento {
  event?: string;
  distinct_id?: string;
  properties?: { distinct_id?: string };
}

export async function ouvirAGravacao(contexto: BrowserContext) {
  const enderecos: string[] = [];
  const recebidos: unknown[] = [];
  await contexto.addInitScript(() => {
    Object.defineProperty(navigator, "webdriver", { get: () => false });
    Object.defineProperty(navigator, "userAgentData", { get: () => undefined });
  });
  await contexto.route("https://gravacao.invalid/**", async (rota) => {
    const pedido = rota.request();
    if (pedido.method() === "OPTIONS") return rota.fulfill({ status: 204, headers: CORS });
    enderecos.push(pedido.url());
    if (pedido.method() === "POST") recebidos.push(corpo(pedido));
    return rota.fulfill({ status: 200, headers: CORS, json: /\/config/.test(pedido.url()) ? PEDINDO_TUDO : { status: 1 } });
  });
  const eventos = (): Evento[] => recebidos.flatMap((r) => (Array.isArray(r) ? r : ((r as { batch?: Evento[] } | null)?.batch ?? [r]))) as Evento[];
  return {
    texto: () => JSON.stringify([enderecos, recebidos]),
    eventos: () => new Set(eventos().map((e) => e.event)),
    contas: () => [...new Set(eventos().map((e) => e.properties?.distinct_id ?? e.distinct_id))],
  };
}
