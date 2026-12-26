/**
 * QUEM ESTE CONTATO É NO TESTE GRÁTIS — para o botão "criar minha senha" de um modelo
 * de WhatsApp (fork, `lib/channels/meta/variaveis-do-fluxo.ts`).
 *
 * O token dá acesso à conta de OUTRA empresa, a que a pessoa acabou de abrir. Por isso
 * só sai de um negócio do funil que quem administra a INSTALAÇÃO escolheu
 * (`TESTE_GRATIS_FUNIL`, a mesma trava de `funil-do-teste.ts`): sem ela, qualquer
 * empresa hospedada poria o id de outra num negócio e receberia a entrada dela.
 *
 * `null` = nada a criar: sem teste, ou a senha já existe. O passo do fluxo é pulado.
 */
import type pg from "pg";

import { tokenDoPrimeiroAcesso } from "@/lib/auth/primeiro-acesso";

import { recuperacaoDoTeste } from "./configuracao";

export async function tokenDeEntradaDoContato(pool: Pick<pg.Pool, "query">, organizationId: string, contactId: string): Promise<string | null> {
  const { funilId } = await recuperacaoDoTeste();
  if (funilId === null) return null;
  const { rows } = await pool.query<{ id: string }>(
    `select u.id
       from crm_leads l
       join organizations o on o.id::text = coalesce(l.custom_fields->>'cuenta_id', l.custom_fields->>'conta_id')
       join auth.users u on u.id = o.created_by
      where l.organization_id = $1 and l.contact_id = $2 and l.pipeline_id = $3
        and u.raw_app_meta_data->>'senha_pendente' = 'true'
      order by l.created_at desc
      limit 1`,
    [organizationId, contactId, funilId],
  );
  return rows[0] ? tokenDoPrimeiroAcesso(rows[0].id) : null;
}
