/**
 * Toda aba de Conexões abre ao ser tocada — e a do QR abre também sem número nenhum.
 *
 * O defeito (visto pelo dono em 26/12/2026, dentro da conta de um cliente em
 * teste): a empresa sem número abria em "Provedor parceiro", e tocar em "Números
 * por QR" punha `?aba=numeros` na URL, valor que a tela não reconhecia — caía de
 * novo na aba inicial. Quem pulou o telefone no onboarding não chegava ao QR.
 *
 * Por isso o teste percorre TODAS as abas montadas, e não só a que quebrou.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const url = vi.hoisted(() => ({ atual: "", avisar: (): void => {} }));

vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useRouter: () => ({
      replace: (destino: string) => {
        url.atual = destino.split("?")[1] ?? "";
        url.avisar();
      },
    }),
    useSearchParams: () =>
      new URLSearchParams(
        useSyncExternalStore(
          (aviso) => {
            url.avisar = aviso;
            return () => {};
          },
          () => url.atual,
        ),
      ),
  };
});
vi.mock("@/components/connections/RedesSociaisClient", () => ({ RedesSociaisClient: () => null }));
vi.mock("@/components/connections/CanalBotClient", () => ({ CanalBotClient: () => null }));
vi.mock("@/components/connections/CanalChatClient", () => ({ CanalChatClient: () => null }));
vi.mock("@/components/connections/CanalGraphParceiroClient", () => ({ CanalGraphParceiroClient: () => null }));
vi.mock("@/components/connections/CanalOficialClient", () => ({ CanalOficialClient: () => null }));
vi.mock("@/components/connections/CanalParceiroClient", () => ({ CanalParceiroClient: () => null }));
vi.mock("@/components/connections/CanalVozClient", () => ({ CanalVozClient: () => null }));
vi.mock("@/components/connections/TemplatesClient", () => ({ TemplatesClient: () => null }));
vi.mock("@/components/connections/TemplatesParceiroClient", () => ({ TemplatesParceiroClient: () => null }));
vi.mock("@/components/connections/TelefoniaClient", () => ({ TelefoniaClient: () => null }));
vi.mock("@/components/connections/ConnectionsClient", () => ({
  ConnectionsClient: ({ aoVerOficial }: { aoVerOficial?: () => void }) =>
    aoVerOficial ? <button onClick={aoVerOficial}>ir ao oficial</button> : <p>sem oficial</p>,
}));

import { ConexoesShell } from "@/components/connections/ConexoesShell";
import { IdiomaProvider } from "@/lib/i18n/IdiomaProvider";

const montar = (oficialUmClique: boolean) =>
  render(
    <IdiomaProvider locale="pt-BR">
      <ConexoesShell
        wahaConfigured
        wacallsConfigured
        podeCriarAgenteDeVoz
        oficialUmClique={oficialUmClique}
        graphParceiro={{ label: "Graph" }}
        bot={{ label: "Robô" }}
        chat={{ label: "Chat no site" }}
      />
    </IdiomaProvider>,
  );
/** As abas do canal, sem as sub-abas (Conexão / Modelos) que aparecem dentro de algumas. */
const abas = () => [...screen.getAllByRole("tablist")[0]!.querySelectorAll<HTMLElement>('[role="tab"]')];
const abertas = () => abas().filter((a) => a.getAttribute("aria-selected") === "true").map((a) => a.textContent);

beforeEach(() => {
  url.atual = "";
});
afterEach(cleanup);

it.each([true, false])("sem ?aba= abre em Números por QR (oficial por um clique: %s)", (umClique) => {
  montar(umClique);
  expect(abertas()).toEqual(["Números por QR"]);
});

it("toda aba tocada abre, e dá para voltar ao QR depois de cada uma", () => {
  montar(true);
  const nomes = abas().map((a) => a.textContent!);
  expect(nomes.length).toBeGreaterThanOrEqual(8);
  for (const nome of nomes) {
    for (const alvo of [nome, "Números por QR"]) {
      fireEvent.mouseDown(abas().find((a) => a.textContent === alvo)!);
      expect(abertas()).toEqual([alvo]);
    }
  }
});

it("um link com ?aba=numeros abre o QR", () => {
  url.atual = "aba=numeros";
  montar(true);
  expect(abertas()).toEqual(["Números por QR"]);
});

it("a aba do QR leva ao oficial só quando a instalação o conecta por um clique", () => {
  montar(true);
  fireEvent.click(screen.getByText("ir ao oficial"));
  expect(abertas()).toEqual(["Provedor parceiro"]);
  cleanup();
  url.atual = "";
  montar(false);
  expect(screen.getByText("sem oficial")).toBeTruthy();
});
