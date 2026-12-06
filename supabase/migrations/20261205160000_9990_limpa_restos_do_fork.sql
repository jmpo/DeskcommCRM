-- 9990 — Fork (jmpo): limpa os dois restos que as migrations PRÓPRIAS do fork
-- deixaram nos bancos deste fork e que a upstream, por não conhecê-los, não
-- apaga.
--
-- ═══ De onde vêm ═══
--
-- Antes de chegarem à upstream, duas funções do fork existiam aqui com outra
-- forma:
--   · o lembrete da agenda por modelo aprovado (fork 9500, upstream 9092): o
--     fork criou `reminder_meta_template_id` com uma FK SIMPLES para
--     `meta_templates(id)` (`calendar_event_types_reminder_meta_template_id_fkey`).
--     A 9092 cria a FK COMPOSTA com a organização, que é a que recusa o modelo
--     de outra empresa; a simples sobra ao lado dela;
--   · o aviso de caso por modelo aprovado (fork 0783, upstream 9094): o fork
--     deu a `fn_definir_aviso_de_caso` OITO parâmetros
--     (…, boolean, uuid). A upstream chegou a DEZ (…, boolean, text, jsonb,
--     uuid) e apaga as listas antigas DELA, não a do fork. Duas sobrecargas
--     da mesma função deixam o PostgREST escolhendo pelo nome dos argumentos.
--
-- ═══ O que faz ═══
--
-- Apaga as duas, por nome e assinatura exatos. Num banco que nunca rodou as
-- migrations do fork (instalação nova pelo baseline), as duas já não existem:
-- `if exists` deixa a migration sem efeito. Idempotente.
alter table public.calendar_event_types
  drop constraint if exists calendar_event_types_reminder_meta_template_id_fkey;

drop function if exists public.fn_definir_aviso_de_caso(uuid, uuid, text, text, boolean, boolean, boolean, uuid);
