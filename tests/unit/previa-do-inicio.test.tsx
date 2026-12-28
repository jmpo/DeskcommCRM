/**
 * A PRÉVIA DO INÍCIO não pode gravar nada: são as telas de verdade, abertas por quem
 * administra, e «Criar minha senha» ali trocaria a senha DELE. Duas camadas, as duas aqui:
 * a moldura (o toque vira «próxima tela») e o navegador (a CSP da rota recusa a rede).
 */
import { readFileSync } from "node:fs";

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import nextConfig from "../../next.config";
import { GuiaDoInicioCurto } from "@/app/app/primeiros-passos/_curta";
import { ConectarWhatsapp } from "@/app/app/primeiros-passos/conectar/_client";
import { MolduraDaPrevia } from "@/app/admin/previa-do-inicio/_moldura";
import { VejaEleAtender } from "@/app/onboarding/testar/_curto";
import { ContarOQueVende } from "@/app/onboarding/welcome/_curto";
import { guiaDeExemplo } from "@/lib/onboarding/guia-de-exemplo";
import { ROTA_DA_PREVIA, TELAS_DA_PREVIA, telaDaPrevia, vizinhaDaPrevia, type TelaDaPrevia } from "@/lib/onboarding/previa-do-inicio";

const acoes = vi.hoisted(() => ({ gravou: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/admin/previa-do-inicio",
}));
vi.mock("@/app/fonte-do-inicio", () => ({ fonteDoInicio: { variable: "" } }));
vi.mock("@/app/actions/auth/updatePassword", () => ({ updatePassword: acoes.gravou }));
vi.mock("@/app/actions/onboarding/ativarAgente", () => ({ ativarAgente: acoes.gravou }));
vi.mock("@/app/actions/onboarding/entrarNoSistema", () => ({ marcarAssistenteVisto: acoes.gravou, entrarNoSistema: acoes.gravou }));
vi.mock("@/app/actions/onboarding/acceptWelcome", () => ({ acceptWelcome: acoes.gravou }));
vi.mock("@/app/actions/onboarding/dispensarGuiaDeInicio", () => ({ dispensarGuiaDeInicio: acoes.gravou }));
vi.mock("@/app/actions/onboarding/registrarNumeroDaGuia", () => ({ registrarNumeroDaGuia: acoes.gravou }));

const ir = vi.fn();
const rede = vi.fn(() => Promise.reject(new Error("a prévia tentou falar com o servidor")));

beforeEach(() => {
  acoes.gravou.mockReset();
  ir.mockReset();
  rede.mockClear();
  vi.stubGlobal("fetch", rede);
  // O jsdom não traz os dois: o ponteiro que o mascote segue e a rolagem da conversa.
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo;
  vi.stubGlobal("location", { ...window.location, assign: ir });
});
afterEach(() => vi.unstubAllGlobals());

const guia = (tela: Parameters<typeof guiaDeExemplo>[0]) => (
  <MolduraDaPrevia tela={tela}>
    <GuiaDoInicioCurto guia={guiaDeExemplo(tela)} idioma="pt-BR" empresa="Aurora" nomeCompleto="Ana Silva" email="ana@example.com" diasDeTeste={12} telefoneExemplo="+595 961 456 789" linkDaAjuda="https://wa.me/1" podeOcultar />
  </MolduraDaPrevia>
);
const foiPara = (tela: TelaDaPrevia) => expect(ir).toHaveBeenLastCalledWith(`${ROTA_DA_PREVIA}?tela=${tela}`);
const nadaSaiu = () => {
  expect(acoes.gravou).not.toHaveBeenCalled();
  expect(rede).not.toHaveBeenCalled();
};

describe("a ordem das telas", () => {
  it("endereço sem tela, ou com uma inventada, começa do começo", () => {
    expect(telaDaPrevia(undefined)).toBe("entrada");
    expect(telaDaPrevia("constructor")).toBe("entrada");
    expect(telaDaPrevia("senha")).toBe("senha");
  });

  it("as pontas não têm vizinha", () => {
    expect(vizinhaDaPrevia("entrada", -1)).toBeNull();
    expect(vizinhaDaPrevia("pronto", 1)).toBeNull();
    expect(vizinhaDaPrevia(TELAS_DA_PREVIA[0].id, 1)).toBe("contar");
  });

  it("cada tela da guia abre no passo que lhe dá o nome, com os anteriores feitos", () => {
    const pendente = (t: Parameters<typeof guiaDeExemplo>[0]) => guiaDeExemplo(t).passos.find((p) => !p.feito)?.id;
    expect(["numero", "conhecimento", "ativar", "senha"].map((t) => pendente(t as "numero"))).toEqual(["numero", "conhecimento", "ativar", "senha"]);
    expect(guiaDeExemplo("pronto").completa).toBe(true);
  });
});

describe("o que o navegador carrega", () => {
  it("a lista de telas não importa nada: um módulo do servidor ali derruba a página inteira", () => {
    expect(readFileSync("lib/onboarding/previa-do-inicio.ts", "utf8")).not.toMatch(/^import /m);
  });
});

describe("nada do que se toca na prévia sai dela", () => {
  it("criar a senha leva à próxima tela e não troca a senha de ninguém", () => {
    render(guia("senha"));
    fireEvent.change(screen.getByLabelText("Sua senha"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Mostrar" })); // só mexe na tela: segue valendo
    expect(screen.getByLabelText("Sua senha")).toHaveAttribute("type", "text");
    fireEvent.submit(screen.getByLabelText("Sua senha").closest("form")!);
    foiPara("pronto");
    nadaSaiu();
  });

  it("ligar para todos abre a confirmação, e confirmar só avança", async () => {
    render(guia("ativar"));
    fireEvent.click(screen.getByRole("button", { name: "Colocar para atender todos os meus clientes" }));
    fireEvent.click(await screen.findByRole("button", { name: "Sim, ligar" }));
    foiPara("senha");
    nadaSaiu();
  });

  it("os atalhos para o sistema e o «ocultar» não fazem nada", () => {
    render(guia("numero"));
    fireEvent.click(screen.getByRole("link", { name: /Inbox/ }));
    fireEvent.click(screen.getByRole("link", { name: /Travou em algum passo/ }));
    for (const b of screen.getAllByRole("button").filter((x) => x.closest(".ini-pe"))) fireEvent.click(b);
    expect(ir).not.toHaveBeenCalled();
    nadaSaiu();
  });

  it("contar o que vende avança sem gravar", () => {
    render(
      <MolduraDaPrevia tela="contar">
        <ContarOQueVende orgId="previa" nome="Aurora" fuso="America/Asuncion" jaContou="" />
      </MolduraDaPrevia>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Comida" }));
    fireEvent.submit(screen.getByRole("textbox").closest("form")!);
    foiPara("atender");
    nadaSaiu();
  });

  it("a conversa responde com o exemplo, sem preparar assistente nem gastar IA", async () => {
    render(
      <MolduraDaPrevia tela="atender">
        <VejaEleAtender negocio="Aurora" />
      </MolduraDaPrevia>,
    );
    fireEvent.submit(screen.getByLabelText("Mensagem").closest("form")!);
    await waitFor(() => expect(screen.getByText("Olá! Claro que sim. O que você gostaria de pedir?")).toBeInTheDocument(), { timeout: 3000 });
    fireEvent.click(screen.getByRole("button", { name: "Entrar no meu sistema" }));
    foiPara("numero");
    nadaSaiu();
  });

  it("o código é de exemplo, e o número oficial não abre janela nenhuma", async () => {
    render(
      <MolduraDaPrevia tela="conectar">
        <ConectarWhatsapp sessionName="previa" peloCelular oficial qrDireto={false} concluindoOficial={false} telefoneExemplo="+595 961 456 789" telefoneDoCadastro="+595 961 456 789" />
      </MolduraDaPrevia>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Pedir meu código" }));
    fireEvent.submit((await screen.findByLabelText("Telefone com código do país e DDD")).closest("form")!);
    expect(await screen.findByText("ABCD-1234")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Outras formas" }));
    fireEvent.click(screen.getByRole("radio", { name: /WhatsApp oficial/ }));
    fireEvent.click(screen.getByRole("button", { name: "Continuar com o Facebook" }));
    foiPara("conhecimento");
    nadaSaiu();
  });
});

describe("o navegador é quem garante", () => {
  it("a rota da prévia recusa rede e formulário, e só o painel a emoldura", async () => {
    const grupos = (await nextConfig.headers?.()) ?? [];
    const i = grupos.findIndex((g) => g.source === ROTA_DA_PREVIA);
    // A última chave vence: antes do bloco geral, o DENY dele apagaria a moldura e a trava.
    expect(i).toBeGreaterThan(grupos.findIndex((g) => g.source === "/((?!chat/).*)"));
    const porNome = new Map(grupos[i]!.headers.map((h) => [h.key, h.value]));
    expect(porNome.get("X-Frame-Options")).toBe("SAMEORIGIN");
    const csp = porNome.get("Content-Security-Policy") ?? "";
    for (const trava of ["frame-ancestors 'self'", "connect-src 'none'", "form-action 'none'", "object-src 'none'", "base-uri 'self'"]) expect(csp).toContain(trava);
  });
});
