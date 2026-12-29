import { env } from "@/lib/env";
import type { AuthUser } from "@/lib/auth/types";

import { GravarInicio } from "./GravarInicio";

/**
 * Grava as telas de início de quem está TESTANDO, para ver onde a pessoa trava. Quem chama
 * já sabe que a empresa começa pelo início curto (`comecaCurto`): empresa isenta não passa
 * por aqui. Quem administra a plataforma e quem está em acompanhamento também não: o vídeo
 * seria o da nossa equipe, na conta do cliente.
 */
export function GravacaoDoInicio({ orgId, user }: { orgId: string; user: Pick<AuthUser, "support" | "is_platform_admin"> }) {
  if (!env.POSTHOG_KEY || user.support || user.is_platform_admin) return null;
  return <GravarInicio chave={env.POSTHOG_KEY} endereco={env.POSTHOG_HOST} conta={orgId} />;
}
