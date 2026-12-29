import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import pg from "pg";

/**
 * A limpeza automática (migration 9998, fork) apaga a conta de teste aberta pelo site, suspensa há 30
 * dias e sem pagamento, e SÓ ela. Aqui se prova a trava do banco: cada condição que falta, sozinha,
 * recusa; e a pessoa que clica em "Excluir" segue com a recusa de sempre.
 */
const container = process.env.TEST_DB_CONTAINER;
if (!container) throw new Error("TEST_DB_CONTAINER not set — rode via `pnpm test:db` (scripts/test-db.sh)");

const pool = new pg.Pool({ connectionString: `postgresql://postgres:postgres@127.0.0.1:${Number(process.env.TEST_DB_PORT ?? 54329)}/postgres`, max: 2 });
const ORG = "7e0b0000-0000-4000-8000-0000000000d1";
const VIZINHA = "7e0b0000-0000-4000-8000-0000000000d2";
const PLANO = "7e0b0000-0000-4000-8000-0000000000d9";
const ATOR = "7e0b1111-0000-4000-8000-0000000000fd";
const SLUG = "teste-abandonado";

const excluir = (ator: string | null) => pool.query("select public.fn_excluir_organizacao($1, $2, $3, 'teste sem pagamento há 30 dias')", [ORG, ator, SLUG]);
const existe = async (id: string) => (await pool.query("select 1 from organizations where id = $1", [id])).rowCount === 1;

beforeAll(async () => {
  await pool.query("insert into cobranca_planos (id, nome, preco_cents, moeda, intervalo) values ($1, 'Teste abandonado', 7900, 'USD', 'mes') on conflict do nothing", [PLANO]);
  await pool.query("insert into auth.users (id, email) values ($1, 'teste-abandonado@invariant.test') on conflict do nothing", [ATOR]);
});
beforeEach(async () => {
  await pool.query("delete from cobranca_assinaturas where organization_id = any($1)", [[ORG, VIZINHA]]);
  await pool.query("delete from organizations where id = any($1)", [[ORG, VIZINHA]]);
  for (const [id, slug] of [[ORG, SLUG], [VIZINHA, "teste-abandonado-vizinha"]] as const) {
    await pool.query(
      `insert into organizations (id, slug, legal_name, display_name, settings) values ($1, $2, $3, $3, '{"provisioning": {"integration": "site"}}')`,
      [id, slug, slug],
    );
    await pool.query(
      `insert into cobranca_assinaturas (organization_id, plano_id, estado, trial_ate, vencida_desde) values ($1, $2, 'em_atraso', now() - interval '33 days', now() - interval '33 days')`,
      [id, PLANO],
    );
    await pool.query("select public.fn_suspender_organizacao($1, 'cobranca', 'Falta de pagamento', null)", [id]);
    await pool.query("update organizations set suspended_at = now() - interval '31 days' where id = $1", [id]);
  }
});
afterAll(async () => {
  await pool.query("delete from cobranca_assinaturas where organization_id = any($1)", [[ORG, VIZINHA]]);
  await pool.query("delete from organizations where id = any($1)", [[ORG, VIZINHA]]);
  await pool.query("delete from cobranca_planos where id = $1", [PLANO]);
  await pool.query("delete from auth.users where id = $1", [ATOR]);
  await pool.end();
});

describe("a limpeza automática", () => {
  it("apaga o teste abandonado, deixa a lápide sem ator e não toca na vizinha", async () => {
    await excluir(null);
    expect(await existe(ORG)).toBe(false);
    expect(await existe(VIZINHA)).toBe(true);
    const { rows } = await pool.query(
      "select actor_user_id, acting_as_platform_admin from api_audit_log where action = 'organization.deleted' and resource_id = $1 order by created_at desc limit 1",
      [ORG],
    );
    expect(rows[0]).toEqual({ actor_user_id: null, acting_as_platform_admin: false });
  });

  it.each([
    ["suspensa há 29 dias", "update organizations set suspended_at = now() - interval '29 days' where id = $1"],
    ["suspensa pelo administrador", "update organizations set suspended_kind = 'administrativa' where id = $1"],
    ["não nasceu pelo site", "update organizations set settings = '{}' where id = $1"],
    ["tem cliente no provedor", "update cobranca_assinaturas set provedor = 'polar', provedor_cliente_id = 'cus_1', modo = 'teste' where organization_id = $1"],
    ["já pagou um período", "update cobranca_assinaturas set periodo_pago_desde = now() - interval '90 days' where organization_id = $1"],
    ["tem vencimento de um pagamento à mão", "update cobranca_assinaturas set proximo_vencimento = now() - interval '40 days' where organization_id = $1"],
    ["ganhou prazo", "update cobranca_assinaturas set prazo_extra_ate = now() + interval '3 days' where organization_id = $1"],
    ["isenta: sem assinatura", "delete from cobranca_assinaturas where organization_id = $1"],
  ])("⭐ recusa: %s", async (_nome, sql) => {
    await pool.query(sql, [ORG]);
    await expect(excluir(null)).rejects.toMatchObject({ code: "PT409", message: "organizacao_com_cobranca_pendente" });
    expect(await existe(ORG)).toBe(true);
  });

  it("⭐ quem clica em Excluir segue recusado, mesmo no teste abandonado", async () => {
    await expect(excluir(ATOR)).rejects.toMatchObject({ code: "PT409", message: "organizacao_com_cobranca_pendente" });
    expect(await existe(ORG)).toBe(true);
  });

  it("só o servidor pergunta se a conta foi abandonada", async () => {
    const { rows } = await pool.query(
      `select r, has_function_privilege(r, 'public.fn_teste_abandonado(uuid)', 'execute') as pode from unnest(array['anon','authenticated','service_role']) r order by r`,
    );
    expect(rows).toEqual([{ r: "anon", pode: false }, { r: "authenticated", pode: false }, { r: "service_role", pode: true }]);
  });
});
