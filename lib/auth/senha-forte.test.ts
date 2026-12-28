/**
 * A senha que a PESSOA escolhe: o mínimo é o do Supabase (6), sem exigir letra,
 * número ou símbolo, e as escolhas que todo mundo faz continuam recusadas.
 *
 * Os TRÊS caminhos em que a pessoa escolhe a própria senha têm a mesma régua
 * (cadastro, convite, redefinição) e o LOGIN aceita tudo o que eles aceitam:
 * uma senha que se cria e com a qual não se entra tranca a pessoa do lado de fora.
 *
 * A lista de senhas comuns é local e determinística — nenhum teste aqui toca a
 * rede (a consulta ao Have I Been Pwned é outra fatia).
 */
import { describe, expect, it } from "vitest";

import {
  loginSchema,
  MENSAGEM_DA_SENHA_COMUM,
  MENSAGEM_DA_SENHA_CURTA,
  MINIMO_DA_SENHA,
  resetPasswordSchema,
  SENHA_LONGA_DEMAIS,
  senhaForteSchema,
  signupComConviteSchema,
  signupSchema,
} from "./schemas";
import { ehSenhaComum, SENHAS_COMUNS } from "./senhas-comuns";

/** Um a menos que o mínimo. */
const SENHA_CURTA = "chipa";
/** No mínimo exato, só letras: sem número nem símbolo. */
const SENHA_BOA = "chipas";
/** 73 bytes: 4 caracteres + 69 "b" (um byte cada). */
const SENHA_73_BYTES = `Aa1!${"b".repeat(69)}`;

const cadastro = (senha: string) => ({
  org_name: "Empresa Medida",
  email: "medida@example.com",
  password: senha,
  password_confirm: senha,
});

const convite = (senha: string) => ({
  full_name: "Ana Medida",
  email: "medida@example.com",
  password: senha,
  password_confirm: senha,
});

const redefinicao = (senha: string) => ({ password: senha, password_confirm: senha });

/** Os três caminhos, para o mesmo caso rodar em todos sem repetir o corpo. */
const CAMINHOS = [
  ["cadastro", signupSchema, cadastro],
  ["convite", signupComConviteSchema, convite],
  ["redefinição", resetPasswordSchema, redefinicao],
] as const;

function errosDaSenha(schema: (typeof CAMINHOS)[number][1], senha: string): string[] {
  const entrada =
    schema === signupSchema
      ? cadastro(senha)
      : schema === signupComConviteSchema
        ? convite(senha)
        : redefinicao(senha);
  const parsed = schema.safeParse(entrada);
  return parsed.success ? [] : (parsed.error.flatten().fieldErrors.password ?? []);
}

describe("senha escolhida — o mínimo do Supabase e as senhas comuns", () => {
  it("(a) um caractere a menos que o mínimo é recusado com a mensagem de tamanho nos três caminhos", () => {
    expect(MINIMO_DA_SENHA).toBe(6);
    expect(SENHA_CURTA).toHaveLength(MINIMO_DA_SENHA - 1);

    for (const [nome, schema] of CAMINHOS) {
      const parsed = schema.safeParse(
        schema === signupSchema
          ? cadastro(SENHA_CURTA)
          : schema === signupComConviteSchema
            ? convite(SENHA_CURTA)
            : redefinicao(SENHA_CURTA),
      );
      expect(parsed.success, `${nome} deveria recusar 5 caracteres`).toBe(false);
      expect(parsed.error?.flatten().fieldErrors.password, nome).toContain(
        MENSAGEM_DA_SENHA_CURTA,
      );
    }
  });

  it("(b) as que atingem o mínimo porém comuns são recusadas com a mensagem de senha comum", () => {
    const comuns = ["123456", "qwerty", "123456789012", "senha1234567"];

    for (const senha of comuns) {
      expect(senha.length).toBeGreaterThanOrEqual(MINIMO_DA_SENHA);
      expect(ehSenhaComum(senha), `${senha} deveria estar na lista local`).toBe(true);

      for (const [nome, schema] of CAMINHOS) {
        const erros = errosDaSenha(schema, senha);
        expect(erros, `${nome} deveria recusar "${senha}"`).toContain(MENSAGEM_DA_SENHA_COMUM);
      }
    }
  });

  it("(b) a lista local tem pelo menos 200 entradas e compara sem caixa e sem espaços nas pontas", () => {
    expect(SENHAS_COMUNS.length).toBeGreaterThanOrEqual(200);
    expect(ehSenhaComum("  SENHA123  ")).toBe(true);
    expect(ehSenhaComum(SENHA_BOA)).toBe(false);
  });

  it("(c) seis letras, sem número nem símbolo, são aceitas nos três caminhos", () => {
    expect(SENHA_BOA).toHaveLength(MINIMO_DA_SENHA);

    for (const [nome, schema] of CAMINHOS) {
      const parsed = schema.safeParse(
        schema === signupSchema
          ? cadastro(SENHA_BOA)
          : schema === signupComConviteSchema
            ? convite(SENHA_BOA)
            : redefinicao(SENHA_BOA),
      );
      expect(parsed.success, `${nome} deveria aceitar "${SENHA_BOA}"`).toBe(true);
    }
  });

  it("(d) o login aceita toda senha que a escolha aceita", () => {
    const entrar = (password: string) =>
      loginSchema.safeParse({ email: "pessoa@example.com", password }).success;

    expect(resetPasswordSchema.safeParse(redefinicao(SENHA_BOA)).success).toBe(true);
    expect(entrar(SENHA_BOA)).toBe(true);
    expect(entrar(SENHA_CURTA)).toBe(false);
  });

  it("(e) 73 bytes continuam recusados com SENHA_LONGA_DEMAIS nos três caminhos", () => {
    expect(Buffer.byteLength(SENHA_73_BYTES, "utf8")).toBe(73);

    for (const [nome, schema] of CAMINHOS) {
      const erros = errosDaSenha(schema, SENHA_73_BYTES);
      expect(erros, `${nome} deveria recusar 73 bytes`).toContain(SENHA_LONGA_DEMAIS);
    }
  });

  it("recusa caractere repetido e a senha que é só uma sequência", () => {
    for (const senha of ["zzzzzzz", "cdefgh", "wertyu", "765432"]) {
      expect(ehSenhaComum(senha), `${senha} provaria a lista, não a sequência`).toBe(false);
      for (const [nome, schema] of CAMINHOS) {
        expect(errosDaSenha(schema, senha), `${nome} deveria recusar "${senha}"`).toContain(
          MENSAGEM_DA_SENHA_COMUM,
        );
      }
    }
  });

  it("aceita a sequência no meio de outra coisa", () => {
    for (const senha of ["panaderia12345678", "maria123456", "abcdefghijkl1!"]) {
      expect(senhaForteSchema.safeParse(senha).success, senha).toBe(true);
    }
  });
});
