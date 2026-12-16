/**
 * Fork (migration 9991): `fn_clientes_atendidos_do_mes` é o número que a
 * empresa vê em «Plano e cobrança» — «1.234 de 3.000 clientes». A régua é a
 * dos planos: um contato que ESCREVEU num dia, no fuso da empresa, fora de
 * grupo, no mês corrente (o mesmo início de mês de `fn_gasto_de_ia_do_mes`:
 * `fn_mes_de_custo`, no fuso da organização — migration 9993).
 *
 * Roda contra o baseline aplicado (a função que o cliente terá), com uma
 * organização própria para não disputar linhas com os arquivos paralelos.
 */
import { beforeAll, describe, expect, it } from "vitest";

import { sql } from "./psql-transporte";

const ORG = "99910000-0000-4000-8000-000000000001";
const OUTRA = "99910000-0000-4000-8000-000000000002";
const SESSAO = "99910000-2222-4000-8000-000000000001";
const SESSAO_OUTRA = "99910000-2222-4000-8000-000000000002";
const C = (n: number) => `99910000-3333-4000-8000-00000000000${n}`;
const CV = (n: number) => `99910000-4444-4000-8000-00000000000${n}`;

/**
 * Instante relativo ao início do mês corrente DA EMPRESA (meia-noite do dia 1 em
 * Assunção = 03:00 UTC), para o teste valer em qualquer dia — inclusive nas
 * primeiras horas de um mês UTC, quando Assunção ainda está no mês anterior.
 */
const MES = (offset: string) =>
  `(select f.inicio from public.fn_mes_de_custo('${ORG}') f) + interval '${offset}'`;

function msg(
  org: string,
  sessao: string,
  conversa: string,
  contato: string,
  direcao: string,
  quando: string,
): string {
  return `insert into public.messages (organization_id, conversation_id, channel_session_id, contact_id, type, direction, status, sent_via, body, sent_at)
    values ('${org}', '${conversa}', '${sessao}', '${contato}', 'text', '${direcao}', '${direcao === "inbound" ? "received" : "sent"}', 'crm', 'x', ${quando});`;
}

beforeAll(() => {
  sql(`
    delete from public.messages where organization_id in ('${ORG}', '${OUTRA}');
    delete from public.conversations where organization_id in ('${ORG}', '${OUTRA}');
    delete from public.contacts where organization_id in ('${ORG}', '${OUTRA}');
    delete from public.channel_sessions where organization_id in ('${ORG}', '${OUTRA}');
    delete from public.organizations where id in ('${ORG}', '${OUTRA}');
    insert into public.organizations (id, slug, legal_name, display_name, timezone) values
      ('${ORG}', 'inv-9991', 'Inv 9991', 'Inv 9991', 'America/Asuncion'),
      ('${OUTRA}', 'inv-9991-b', 'Inv 9991 B', 'Inv 9991 B', 'America/Asuncion');
    insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted) values
      ('${SESSAO}', '${ORG}', 'inv-9991', '\\x00'::bytea),
      ('${SESSAO_OUTRA}', '${OUTRA}', 'inv-9991-b', '\\x00'::bytea);
    insert into public.contacts (id, organization_id, display_name) values
      ('${C(1)}', '${ORG}', 'A'), ('${C(2)}', '${ORG}', 'B'), ('${C(3)}', '${ORG}', 'C'),
      ('${C(4)}', '${ORG}', 'Grupo'), ('${C(5)}', '${ORG}', 'E'), ('${C(6)}', '${ORG}', 'F'),
      ('${C(7)}', '${OUTRA}', 'Outra'), ('${C(8)}', '${ORG}', 'G');
    insert into public.conversations (id, organization_id, contact_id, channel_session_id, status, is_group) values
      ('${CV(1)}', '${ORG}', '${C(1)}', '${SESSAO}', 'open', false),
      ('${CV(2)}', '${ORG}', '${C(2)}', '${SESSAO}', 'open', false),
      ('${CV(3)}', '${ORG}', '${C(3)}', '${SESSAO}', 'open', false),
      ('${CV(4)}', '${ORG}', '${C(4)}', '${SESSAO}', 'open', true),
      ('${CV(5)}', '${ORG}', '${C(5)}', '${SESSAO}', 'open', false),
      ('${CV(6)}', '${ORG}', '${C(6)}', '${SESSAO}', 'open', false),
      ('${CV(7)}', '${OUTRA}', '${C(7)}', '${SESSAO_OUTRA}', 'open', false),
      ('${CV(8)}', '${ORG}', '${C(8)}', '${SESSAO}', 'open', false);
    -- A: 3 mensagens em 2 dias (dia 2 duas vezes) → 2 clientes-dia
    ${msg(ORG, SESSAO, CV(1), C(1), "inbound", MES("1 day 15 hours"))}
    ${msg(ORG, SESSAO, CV(1), C(1), "inbound", MES("1 day 16 hours"))}
    ${msg(ORG, SESSAO, CV(1), C(1), "inbound", MES("2 days 15 hours"))}
    -- B: só no mês passado → 0
    ${msg(ORG, SESSAO, CV(2), C(2), "inbound", MES("-2 days"))}
    -- C: só mensagem que SAIU → 0
    ${msg(ORG, SESSAO, CV(3), C(3), "outbound", MES("3 days 15 hours"))}
    -- grupo → 0
    ${msg(ORG, SESSAO, CV(4), C(4), "inbound", MES("3 days 15 hours"))}
    -- E: 1 → 1
    ${msg(ORG, SESSAO, CV(5), C(5), "inbound", MES("4 days 15 hours"))}
    -- F: 23:00 e 01:00 em Assunção (02:00 e 04:00 UTC do MESMO dia UTC): dois dias da empresa → 2
    ${msg(ORG, SESSAO, CV(6), C(6), "inbound", MES("5 days 23 hours"))}
    ${msg(ORG, SESSAO, CV(6), C(6), "inbound", MES("6 days 1 hour"))}
    -- G: 23:00 do último dia do mês passado em Assunção — já é o mês novo em UTC,
    -- mas não para a empresa nem para o gasto de IA → 0 (a 9991 contava 1)
    ${msg(ORG, SESSAO, CV(8), C(8), "inbound", MES("-1 hour"))}
    -- outra organização → não conta para a primeira
    ${msg(OUTRA, SESSAO_OUTRA, CV(7), C(7), "inbound", MES("1 day 15 hours"))}
  `);
});

describe("fn_clientes_atendidos_do_mes (fork 9991)", () => {
  it("conta contato distinto por dia da empresa, só o que entrou, fora de grupo e do mês corrente", () => {
    expect(sql(`select public.fn_clientes_atendidos_do_mes('${ORG}');`)).toBe("5");
  });

  it("não mistura organizações", () => {
    expect(sql(`select public.fn_clientes_atendidos_do_mes('${OUTRA}');`)).toBe("1");
  });

  it("organização sem mensagem no mês dá zero, não nulo", () => {
    expect(
      sql(`select public.fn_clientes_atendidos_do_mes('99910000-0000-4000-8000-0000000000ff');`),
    ).toBe("0");
  });

  it("só service_role executa: a anon key e a sessão do navegador não alcançam", () => {
    const pode = (papel: string) =>
      sql(
        `select has_function_privilege('${papel}', 'public.fn_clientes_atendidos_do_mes(uuid)', 'execute');`,
      );
    expect(pode("anon")).toBe("f");
    expect(pode("authenticated")).toBe("f");
    expect(pode("service_role")).toBe("t");
  });

  it("a cota do plano aceita um número e nulo, e recusa zero", () => {
    // Primeiro a linha válida entra — senão o toThrow abaixo passaria por qualquer outro motivo.
    expect(
      sql(`delete from public.cobranca_planos where nome = 'inv-9991';
           insert into public.cobranca_planos (nome, preco_cents, intervalo, trial_dias, cota_clientes_mes)
             values ('inv-9991', 1000, 'mes', 0, 3000) returning cota_clientes_mes;`),
    ).toContain("3000");
    expect(
      sql(
        `update public.cobranca_planos set cota_clientes_mes = null where nome = 'inv-9991' returning coalesce(cota_clientes_mes, -1);`,
      ),
    ).toContain("-1");
    expect(() =>
      sql(`update public.cobranca_planos set cota_clientes_mes = 0 where nome = 'inv-9991';`),
    ).toThrow(/cota_clientes_mes/);
    sql(`delete from public.cobranca_planos where nome = 'inv-9991';`);
  });
});
