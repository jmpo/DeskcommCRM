// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {}, push() {} }), usePathname: () => "/app/primeiros-passos" }));
vi.mock("@/app/actions/auth/updatePassword", () => ({ updatePassword: vi.fn() }));
vi.mock("@/app/actions/onboarding/ativarAgente", () => ({ ativarAgente: vi.fn() }));
vi.mock("@/app/actions/onboarding/entrarNoSistema", () => ({ marcarAssistenteVisto: vi.fn(), entrarNoSistema: vi.fn() }));

import { PassosDaGuia } from "@/app/app/primeiros-passos/_passos";
import { PairingOptions } from "@/components/connections/PairingOptions";

import { enderecoDasGravacoes } from "./endereco";
import { OPCOES_DA_GRAVACAO } from "./gravador";
import { enderecoSemDados, limparPropriedades } from "./mascara";

/** O gravador DE VERDADE, o mesmo que vai ao navegador: a prova é o que ele emitiria. */
type Gravador = (opcoes: Record<string, unknown>) => () => void;
const gravador = (globalThis as unknown as { __PosthogExtensions__: { rrweb: { record: Gravador } } }).__PosthogExtensions__.rrweb.record;

const EMPRESA = "Ferretería Aurora";
const EMAIL = "ana@example.com";
const TELEFONE = "+595981000111";
const CODIGO = "WXYZ-7788";

function gravado(tela: () => void): string {
  const eventos: unknown[] = [];
  const parar = gravador({
    ...OPCOES_DA_GRAVACAO,
    emit: (e: unknown) => {
      eventos.push(e);
    },
  });
  tela();
  // Um retrato novo da tela já montada: o mesmo que o gravador faz ao começar.
  (gravador as unknown as { takeFullSnapshot: (c?: boolean) => void }).takeFullSnapshot(true);
  parar();
  return JSON.stringify(eventos);
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("o que a gravação do início leva", () => {
  const passos = [
    { id: "numero", titulo: "Conecte o seu WhatsApp", feito: true },
    { id: "senha", titulo: "Crie a sua senha", feito: false },
  ] as never;

  it("mostra os passos e os botões, e tapa quem é a pessoa", () => {
    const saida = gravado(() => {
      render(
        <PassosDaGuia passos={passos} empresa={EMPRESA} email={EMAIL} esqueleto={[]} canal={{ id: "c1", telefone: TELEFONE }} publicado telefoneExemplo={TELEFONE} />,
      );
    });
    expect(saida).toContain("Crie a sua senha");
    expect(saida).toContain("Criar minha senha");
    for (const dado of [EMPRESA, "Aurora", EMAIL, "ana@", TELEFONE, "981000111"]) expect(saida).not.toContain(dado);
  });

  it("não leva o número, o código nem o QR da conexão", () => {
    const saida = gravado(() => {
      render(
        <div className="ini-caixa">
          <PairingOptions sessionId="s1" modo="code" telefoneInicial={TELEFONE} telefoneExemplo={TELEFONE} telefoneDoCadastro={TELEFONE} qr={null} />
          <p className="font-mono">{CODIGO}</p>
          <p role="alert">O número {TELEFONE} já está em uso</p>
          <img className="ini-qr" src="/api/v1/onboarding/whatsapp/qr?t=1" alt={`QR de ${EMPRESA}`} />
          <a href={`https://wa.me/595981000111?text=${EMPRESA}`}>{EMPRESA}</a>
          <input type="hidden" name="display_name" value={EMPRESA} readOnly />
        </div>,
      );
    });
    expect(saida).toContain("Gerar código");
    expect(saida).toContain("já está em uso");
    for (const dado of [EMPRESA, "Aurora", TELEFONE, "981000111", CODIGO, "WXYZ", "whatsapp/qr"]) expect(saida).not.toContain(dado);
  });

  it("o que a pessoa escreve sai tapado, letra por letra", () => {
    const { container } = render(<textarea className="ini-campo" defaultValue="" />);
    const saida = gravado(() => {
      const campo = container.querySelector("textarea")!;
      campo.value = "vendo tornillos a 5000";
      campo.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(saida).toContain('"source":5,"text":"***** ********* * ****"');
    expect(saida).not.toContain("tornillos");
    expect(saida).not.toContain("5000");
  });
});

describe("o endereço das telas", () => {
  it("perde a consulta, e a chave de entrada nunca sai", () => {
    expect(enderecoSemDados("https://app.example.com/app/primeiros-passos/conectar?code=abc#x")).toBe("https://app.example.com/app/primeiros-passos/conectar");
    expect(enderecoSemDados("https://app.example.com/entrar/SEGREDO?x=1")).toBe("https://app.example.com");
    expect(enderecoSemDados("nada")).toBe("");
  });

  it("limpa as propriedades do evento, inclusive as de dentro", () => {
    const p = limparPropriedades({
      $current_url: "https://app.example.com/onboarding/testar?a=1",
      $referrer: "https://app.example.com/entrar/SEGREDO",
      title: EMPRESA,
      $browser: "Chrome",
      $set: { $initial_current_url: "https://app.example.com/entrar/SEGREDO", $initial_referring_domain: "x" },
    });
    expect(p).toEqual({ $current_url: "https://app.example.com/onboarding/testar", $browser: "Chrome", $set: { $initial_current_url: "https://app.example.com" } });
  });

  it("leva quem administra à gravação da empresa", () => {
    expect(enderecoDasGravacoes("https://us.i.posthog.com", "a-1")).toBe("https://us.posthog.com/person/a-1");
    expect(enderecoDasGravacoes("https://eu.i.posthog.com/", "a-1")).toBe("https://eu.posthog.com/person/a-1");
  });
});
