-- manifest: channel_sessions.zernio_webhook_candidato_secret_encrypted — o segredo do webhook da API v2 do provedor intermediado, criado ao lado do v1 para comparar as entregas antes de trocar (fork).
--
-- 9992 — Fork (jmpo): a troca do webhook do provedor intermediado para a API v2.
--
-- O provedor não converte um webhook da v1 em v2: é preciso criar outro, e ele
-- assina com um segredo que o PRÓPRIO provedor gera (`whsec_…`) e devolve uma
-- vez só, na criação. Durante a troca as duas assinaturas convivem — a principal
-- (`webhook_secret_encrypted`, a de sempre) entrega para a conversa; a candidata
-- é verificada e arquivada, sem processar, para a comparação entre as versões
-- (`conferirEntregaDoCanal`, em lib/channels/inbound.ts). Promover é trocar os
-- dois segredos de lugar; voltar atrás é trocar de novo.
--
-- Mesmo tratamento de `webhook_secret_encrypted`: cifrado, sem gatilho próprio.
-- O segredo só autentica a entrega para a sessão do token do caminho, isto é,
-- para a organização dona da linha — não abre nada de outra.
--
-- Só coluna nullable: não muda linha nenhuma, e a reaplicação é neutra.

alter table public.channel_sessions
  add column if not exists zernio_webhook_candidato_secret_encrypted bytea;

comment on column public.channel_sessions.zernio_webhook_candidato_secret_encrypted is
  'Segredo cifrado do webhook CANDIDATO do provedor intermediado (a troca para a API v2): suas entregas são arquivadas, não processadas. Nulo fora de troca.';
