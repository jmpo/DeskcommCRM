-- manifest: fn_teste_abandonado e a exclusão automática da conta de teste aberta pelo site, suspensa há 30 dias e sem pagamento (fork).
--
-- 9998 — Fork (jmpo): a conta de teste que termina sem pagamento fica suspensa para sempre, com os
-- dados de alguém que não voltou, e a exclusão (0614) recusa toda suspensão por cobrança para não deixar
-- assinatura cobrando no provedor. Aqui não há provedor nem assinatura: nada a proteger.
--
-- A porta que se abre é só a da limpeza automática (`p_actor` nulo) e só para o teste abandonado, conferido
-- DENTRO da transação que apaga: nasceu pelo site (`settings.provisioning`), suspensa por cobrança
-- há 30 dias ou mais, sem provedor, sem período pago, sem vencimento e sem prazo concedido. Uma pessoa
-- que clica em "Excluir" segue recebendo as mesmas recusas de antes, e a automática não alcança
-- nenhuma outra empresa. O resto do corpo de `fn_excluir_organizacao` é o da 0614.

create or replace function public.fn_teste_abandonado(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $f$
  select exists (
    select 1
      from public.organizations o
      join public.cobranca_assinaturas a on a.organization_id = o.id
     where o.id = p_org
       and o.status = 'suspended'
       and o.suspended_kind = 'cobranca'
       and o.suspended_at <= now() - interval '30 days'
       and o.settings ? 'provisioning'
       and a.estado in ('em_atraso', 'cancelada')
       and a.trial_ate is not null
       and a.provedor is null
       and a.assinaturas_vivas = 0
       and a.periodo_pago_desde is null
       and a.proximo_vencimento is null
       and (a.prazo_extra_ate is null or a.prazo_extra_ate <= now())
  );
$f$;

revoke execute on function public.fn_teste_abandonado(uuid) from public, anon, authenticated;
grant execute on function public.fn_teste_abandonado(uuid) to service_role;

create or replace function public.fn_excluir_organizacao(
  p_org uuid,
  p_actor uuid,
  p_confirmacao text,
  p_motivo text,
  p_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $f$
declare
  v_org record;
  v_membros uuid[];
  v_removiveis uuid[];
  v_contagens jsonb;
  v_lgpd jsonb;
  v_suporte jsonb;
  v_auditoria jsonb;
  v_inventario jsonb;
  v_tabela regclass;
  v_sobra bigint;
begin
  if auth.uid() is not null then
    raise exception 'organizacao_exclusao_so_pelo_servidor' using errcode = '42501';
  end if;
  if p_motivo is null or length(btrim(p_motivo)) < 10 then
    raise exception 'organizacao_exclusao_sem_motivo' using errcode = '22023';
  end if;

  select id, slug, display_name, legal_name, cnpj, status, suspended_kind, suspended_at, created_at
    into v_org
    from public.organizations
   where id = p_org
   for update;
  if not found then
    raise exception 'organizacao_inexistente' using errcode = 'PT404';
  end if;
  if v_org.status <> 'suspended' then
    raise exception 'organizacao_nao_suspensa' using errcode = 'PT409';
  end if;
  -- Fork (9998): sem ator é a limpeza automática, e ela só alcança o teste abandonado.
  if p_actor is null and not public.fn_teste_abandonado(p_org) then
    raise exception 'organizacao_com_cobranca_pendente' using errcode = 'PT409';
  end if;
  if p_actor is not null and (coalesce(v_org.suspended_kind, 'administrativa') = 'cobranca'
     or exists (select 1 from public.event_log e
                 where e.organization_id = p_org
                   and e.event_type = 'tenant.suspended'
                   and e.payload->>'kind' = 'cobranca'
                   and e.created_at >= v_org.suspended_at)) then
    raise exception 'organizacao_com_cobranca_pendente' using errcode = 'PT409';
  end if;
  if p_confirmacao is distinct from v_org.slug then
    raise exception 'organizacao_confirmacao_divergente' using errcode = '22023';
  end if;

  select coalesce(array_agg(user_id), '{}') into v_membros
    from public.user_organizations where organization_id = p_org;

  select jsonb_build_object(
    'membros', coalesce(array_length(v_membros, 1), 0),
    'contatos', (select count(*) from public.contacts where organization_id = p_org),
    'conversas', (select count(*) from public.conversations where organization_id = p_org),
    'mensagens', (select count(*) from public.messages where organization_id = p_org),
    'leads', (select count(*) from public.crm_leads where organization_id = p_org),
    'canais', (select count(*) from public.channel_sessions where organization_id = p_org)
  ) into v_contagens;

  -- O que a LGPD exige guardar e o cascade apagaria: o atendimento a titular
  -- (tipo, situação, prazos). Sem conteúdo nem contato — só a prova de que o
  -- pedido existiu e como terminou.
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'tipo', request_type, 'escopo', scope, 'origem', source,
           'situacao', status, 'recebido_em', received_at, 'prazo', due_at,
           'concluido_em', completed_at) order by received_at), '[]'::jsonb)
    into v_lgpd
    from public.lgpd_requests where organization_id = p_org;

  -- Quem da plataforma entrou nesta organização: o registro some com o cascade.
  select coalesce(jsonb_agg(jsonb_build_object(
           'ator', actor_user_id, 'modo', access_mode,
           'inicio', created_at, 'fim', ended_at) order by created_at), '[]'::jsonb)
    into v_suporte
    from public.platform_support_sessions where organization_id = p_org;

  -- O que o app vai desligar lá fora, sem credencial: é a memória da retomada.
  select jsonb_build_object(
           'canais', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'id', id, 'provider', provider,
                      'waha_session_name', waha_session_name,
                      'meta_phone_number_id', meta_phone_number_id,
                      'wacalls_session_id', wacalls_session_id,
                      'archived_at', archived_at) order by id)
               from public.channel_sessions where organization_id = p_org), '[]'::jsonb),
           'nuvemshop_store_id', (
             select store_metadata->>'store_id' from public.tenant_integrations
              where organization_id = p_org and provider = 'nuvemshop' limit 1))
    into v_inventario;

  -- A trilha que vai perder a org no SET NULL: quantas linhas e de quando.
  select jsonb_build_object('linhas', count(*), 'primeira_em', min(created_at),
                            'ultima_em', max(created_at))
    into v_auditoria
    from public.api_audit_log where organization_id = p_org;

  -- A lápide: `organization_id` nulo de propósito (a linha sobrevive à
  -- exclusão sem depender do SET NULL), `resource_id` = a organização.
  insert into public.api_audit_log
    (organization_id, actor_user_id, acting_as_platform_admin, action,
     resource_type, resource_id, request_id, bypassed_rls, metadata)
  values
    (null, p_actor, p_actor is not null, 'organization.deleted', 'organization', p_org,
     p_request_id, true,
     jsonb_build_object(
       'slug', v_org.slug, 'display_name', v_org.display_name,
       'legal_name', v_org.legal_name, 'cnpj', v_org.cnpj,
       'criada_em', v_org.created_at, 'motivo', btrim(p_motivo),
       'suspended_kind', coalesce(v_org.suspended_kind, 'administrativa'),
       'contagens', v_contagens, 'lgpd_requests', v_lgpd,
       'acompanhamentos_de_suporte', v_suporte,
       'membros', to_jsonb(v_membros), 'auditoria', v_auditoria,
       'inventario_externo', v_inventario));

  -- R1: tira o caminho agente → lead → event_log da cascata.
  delete from public.crm_leads where organization_id = p_org;

  -- Sem FK para organizations: sairia órfã com o corpo cru dos webhooks.
  delete from public.webhook_events_log
   where organization_id = p_org
      or channel_session_id in (select id from public.channel_sessions where organization_id = p_org);

  delete from public.organizations where id = p_org;

  -- Conferência: nenhuma tabela pode guardar linha desta organização — vale
  -- também para as tabelas que módulos criam em runtime (ADR-0002).
  for v_tabela in
    select a.attrelid::regclass
      from pg_attribute a
      join pg_class c on c.oid = a.attrelid and c.relkind = 'r'
      join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
     where a.attname = 'organization_id' and not a.attisdropped
  loop
    execute format('select count(*) from %s where organization_id = $1', v_tabela)
      into v_sobra using p_org;
    if v_sobra > 0 then
      raise exception 'organizacao_exclusao_incompleta: % linha(s) em %', v_sobra, v_tabela
        using errcode = 'P0001';
    end if;
  end loop;

  -- Logins que pertenciam SÓ a esta organização (régua em fn_logins_sem_vinculo).
  v_removiveis := public.fn_logins_sem_vinculo(v_membros);

  return jsonb_build_object(
    'organizacao', p_org,
    'slug', v_org.slug,
    'contagens', v_contagens,
    'membros', to_jsonb(v_membros),
    'usuarios_removiveis', to_jsonb(v_removiveis));
end;
$f$;

revoke execute on function public.fn_excluir_organizacao(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.fn_excluir_organizacao(uuid, uuid, text, text, text) to service_role;
