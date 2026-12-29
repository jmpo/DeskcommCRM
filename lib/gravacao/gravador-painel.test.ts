// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://app.example.com/app/primeiros-passos"}
/**
 * O painel do serviço também configura a gravação, e o que o nosso lado não fecha ele abre.
 * Aqui ele pede tudo — rede com corpo e cabeçalhos, console, desenhos, nada tapado — e o que
 * se mede é com que opções a biblioteca acaba ligando o gravador.
 * O endereço não é `localhost` de propósito: ali ela nunca grava rede, e a prova passaria
 * sem medir nada.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const PEDINDO_TUDO = {
  supportedCompression: ["gzip-js"],
  hasFeatureFlags: false,
  capturePerformance: { network_timing: true, web_vitals: true },
  sessionRecording: {
    endpoint: "/s/",
    consoleLogRecordingEnabled: true,
    recorderVersion: "v2",
    recordCanvas: true,
    canvasFps: 4,
    canvasQuality: "0.4",
    networkPayloadCapture: { recordBody: true, recordHeaders: true, capturePerformance: true },
    masking: { maskAllInputs: false, maskTextSelector: ".nada", blockSelector: ".nada", maskAllElementAttributes: true },
  },
};

type Opcoes = Record<string, unknown> & { plugins?: { name: string }[] };
type Gravador = { record: ((o: Opcoes) => () => void) & Record<string, unknown> };
const buscar = window.fetch;

beforeEach(() => {
  window.fetch = vi.fn(async (alvo: RequestInfo | URL) => Response.json(String(alvo).includes("/config") ? PEDINDO_TUDO : { status: 1 })) as never;
});
afterEach(() => {
  window.fetch = buscar;
});

it("o painel pedindo tudo não abre a rede, o console, os desenhos nem a máscara", async () => {
  const { gravar, OPCOES_DA_GRAVACAO } = await import("./gravador");
  const { rrweb } = (globalThis as unknown as { __PosthogExtensions__: { rrweb: Gravador } }).__PosthogExtensions__;
  const ligou = vi.spyOn(rrweb, "record");
  const parar = gravar({ chave: "phc_teste", endereco: "https://gravacao.invalid", conta: "org-1" });
  await vi.waitFor(() => {
    expect(vi.mocked(window.fetch).mock.calls.some(([u]) => String(u).includes("/config")), "leu o painel").toBe(true);
    expect(ligou).toHaveBeenCalled();
  }, { timeout: 10_000 });
  await new Promise((r) => setTimeout(r, 300));
  parar();

  const { default: posthog } = await import("posthog-js/dist/module.no-external");
  expect(posthog.get_distinct_id(), "nasce com a conta, e não com um anônimo").toBe("org-1");
  for (const [opcoes] of ligou.mock.calls) {
    expect((opcoes.plugins ?? []).map((p) => p.name)).toEqual([]);
    expect(opcoes.recordCanvas ?? false).toBe(false);
    expect(opcoes).toMatchObject({ maskAllInputs: true, maskTextSelector: "*", blockSelector: OPCOES_DA_GRAVACAO.blockSelector, maskAllElementAttributes: false });
    expect(opcoes.maskAttributeFn).toBe(OPCOES_DA_GRAVACAO.maskAttributeFn);
  }
}, 20_000);
