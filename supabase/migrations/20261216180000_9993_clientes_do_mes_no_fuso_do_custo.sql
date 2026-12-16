-- manifest: fn_clientes_atendidos_do_mes passa a cortar o mês e o dia por fn_mes_de_custo (fuso da empresa), o mesmo corte que o gasto de IA ganhou na upstream (9711), para «clientes» e «IA» do painel virarem juntos (fork).
--
-- 9993 — Fork (jmpo): a 9991 contava o mês a partir de date_trunc('month', now())
-- — o relógio do banco, em UTC — porque era esse o corte de fn_gasto_de_ia_do_mes.
-- A upstream mudou o gasto para o mês da organização (#5021, migration 9711,
-- fn_mes_de_custo). Sem esta troca, numa empresa de Assunção (UTC-3) o contador
-- de clientes viraria às 21h do último dia e o de IA à meia-noite: três horas
-- por mês em que as duas linhas do painel discordam.
--
-- O dia do cliente também passa a sair do fuso de fn_mes_de_custo, que cai no
-- padrão do produto quando o fuso é vazio ou inválido (antes: UTC). Mesma
-- assinatura e mesmo retorno: create or replace basta, e os grants continuam.

create or replace function public.fn_clientes_atendidos_do_mes(p_org uuid)
returns integer
language sql
stable
security invoker
set search_path to 'public', 'pg_temp'
as $fn$
  select count(*)::integer
    from (
      select distinct m.contact_id, (m.sent_at at time zone f.fuso)::date
        from public.fn_mes_de_custo(p_org) f
        join public.messages m
          on m.organization_id = p_org
         and m.sent_at >= f.inicio
        join public.conversations c
          on c.id = m.conversation_id and c.organization_id = m.organization_id
       where m.direction = 'inbound'
         and not c.is_group
    ) d;
$fn$;

comment on function public.fn_clientes_atendidos_do_mes(uuid) is
  'Fork (9991, 9993): clientes atendidos no mês corrente — contato distinto por dia, com mensagem recebida, fora de grupo. Mês e dia saem de fn_mes_de_custo (fuso da empresa), o mesmo corte de fn_gasto_de_ia_do_mes. security invoker: recebe a organização por argumento e não valida membership, então definer aqui seria leitura cross-tenant; só service_role executa.';

revoke execute on function public.fn_clientes_atendidos_do_mes(uuid) from public, anon, authenticated;
grant execute on function public.fn_clientes_atendidos_do_mes(uuid) to service_role;
