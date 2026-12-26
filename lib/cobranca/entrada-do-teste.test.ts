import { beforeEach, describe, expect, it, vi } from "vitest";

const config = vi.hoisted(() => vi.fn());
vi.mock("@/lib/env", () => ({ env: { INTERNAL_SECRET: "s".repeat(40), NEXT_PUBLIC_APP_URL: "https://app.exemplo.com/" } }));
vi.mock("./configuracao", () => ({ recuperacaoDoTeste: config }));

import { donoDoPrimeiroAcesso, prefixoDoBotaoDeEntrada } from "@/lib/auth/primeiro-acesso";

import { tokenDeEntradaDoContato } from "./entrada-do-teste";

const USUARIO = "11111111-1111-4111-8111-111111111111";
const query = vi.fn();
const pool = { query } as never;

describe("tokenDeEntradaDoContato", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    config.mockResolvedValue({ emails: false, funilId: "funil" });
    query.mockResolvedValue({ rows: [{ id: USUARIO }] });
  });

  it("⭐ sem funil escolhido por quem administra a instalação: nem lê o banco", async () => {
    config.mockResolvedValue({ emails: true, funilId: null });
    expect(await tokenDeEntradaDoContato(pool, "org", "contato")).toBeNull();
    expect(query).not.toHaveBeenCalled();
  });

  it("⭐ procura só no funil escolhido, na empresa de quem envia e com a senha por criar", async () => {
    const token = await tokenDeEntradaDoContato(pool, "org", "contato");
    expect(donoDoPrimeiroAcesso(token)).toBe(USUARIO);
    const [sql, parametros] = query.mock.calls[0]!;
    expect(parametros).toEqual(["org", "contato", "funil"]);
    expect(sql).toMatch(/l\.organization_id = \$1 and l\.contact_id = \$2 and l\.pipeline_id = \$3/);
    expect(sql).toMatch(/senha_pendente' = 'true'/);
  });

  it("já criou a senha, ou não é do teste: nada a mandar", async () => {
    query.mockResolvedValue({ rows: [] });
    expect(await tokenDeEntradaDoContato(pool, "org", "contato")).toBeNull();
  });

  it("o endereço do botão não duplica a barra", () => expect(prefixoDoBotaoDeEntrada()).toBe("https://app.exemplo.com/entrar/"));
});
