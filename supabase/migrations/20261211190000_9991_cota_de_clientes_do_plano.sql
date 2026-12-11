-- manifest: cota de clientes atendidos por mês no plano (cobranca_planos.cota_clientes_mes) e fn_clientes_atendidos_do_mes, para o painel da empresa mostrar «x de N clientes» e a IA em %, sem dólares (fork).
--
-- 9991 — Fork (jmpo): o plano vendido por CLIENTES ATENDIDOS.
--
-- O dono desta instalação vende os planos por clientes atendidos no mês
-- («Empresa · 3.000»), e quem corta é o teto de IA em dólares
-- (teto_ia_usd_cents) — que é CUSTO, sem margem. O painel da empresa mostrava
-- esse custo («US$ 412 de US$ 900») e não a unidade que ela comprou.
--
-- A cota é INFORMATIVA: nada corta por ela (quem corta segue sendo o teto de
-- IA), por isso não entra em RECURSOS / fn_limite_do_plano. null = o plano não
-- é vendido por clientes, e o painel segue exatamente como antes.
--
-- «Cliente atendido» = um contato que escreveu num dia (no fuso da empresa),
-- fora de grupo: a mesma régua com que os planos foram precificados
-- (cliente-dia). O mês é o de fn_gasto_de_ia_do_mes (date_trunc no relógio do
-- banco), para as duas linhas do painel virarem juntas.

alter table public.cobranca_planos
  add column if not exists cota_clientes_mes integer;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'cobranca_planos_cota_clientes_mes_check'
       and conrelid = 'public.cobranca_planos'::regclass
  ) then
    alter table public.cobranca_planos
      add constraint cobranca_planos_cota_clientes_mes_check
      check (cota_clientes_mes is null or cota_clientes_mes >= 1);
  end if;
end $$;

comment on column public.cobranca_planos.cota_clientes_mes is
  'Fork (9991): clientes atendidos por mês que o plano inclui, para o painel da empresa. INFORMATIVA — quem corta é teto_ia_usd_cents. Nulo = plano que não é vendido por clientes (o painel mostra a IA em dólares, como antes).';

create or replace function public.fn_clientes_atendidos_do_mes(p_org uuid)
returns integer
language plpgsql
stable
security invoker
set search_path to 'public', 'pg_temp'
as $$
declare
  v_fuso text;
  v_n integer;
begin
  -- Fuso da empresa; ilegível ou ausente = UTC. Testar com `at time zone`, e não
  -- com pg_timezone_names: aquela visão lê os arquivos de fuso a cada chamada
  -- (medido em produção: ~900 ms contra ~10 ms da contagem).
  select o.timezone into v_fuso from public.organizations o where o.id = p_org;
  v_fuso := coalesce(v_fuso, 'UTC');
  begin
    perform now() at time zone v_fuso;
  exception when invalid_parameter_value then
    v_fuso := 'UTC';
  end;

  select count(*)::integer into v_n
    from (
      select distinct m.contact_id, (m.sent_at at time zone v_fuso)::date
        from public.messages m
        join public.conversations c
          on c.id = m.conversation_id and c.organization_id = m.organization_id
       where m.organization_id = p_org
         and m.direction = 'inbound'
         and not c.is_group
         and m.sent_at >= date_trunc('month', now())
    ) d;
  return v_n;
end;
$$;

comment on function public.fn_clientes_atendidos_do_mes(uuid) is
  'Fork (9991): clientes atendidos no mês corrente — contato distinto por dia (fuso da empresa; ilegível ou ausente = UTC) com mensagem recebida, fora de grupo. Mesmo início de mês que fn_gasto_de_ia_do_mes. security invoker: recebe a organização por argumento e não valida membership, então definer aqui seria leitura cross-tenant; só service_role executa.';

revoke execute on function public.fn_clientes_atendidos_do_mes(uuid) from public, anon, authenticated;
grant execute on function public.fn_clientes_atendidos_do_mes(uuid) to service_role;
