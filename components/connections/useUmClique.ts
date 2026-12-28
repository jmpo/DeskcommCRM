"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";

/** O que a volta do provedor deixou na URL — conferido pelo servidor, nunca aqui. */
const PARAMS_DA_VOLTA = ["parceiro_estado", "parceiro_conta", "parceiro_perfil", "parceiro_erro"] as const;

const ROTA = "/api/v1/channels/partner/um-clique";

/**
 * Conectar o número oficial com UM CLIQUE: abre a janela da Meta e, na volta, conclui.
 * Uma lógica só para Conexões (`CanalParceiroClient`) e para a guia de início.
 *
 * A volta traz a conta pela URL e quem confere é o SERVIDOR (`acao: "concluir"`).
 */
export function useUmClique({
  aoConcluir,
  aoFalhar,
}: {
  /** `agente` = "publicado" quando a conexão também pôs o atendente no ar. */
  aoConcluir: (agente: string | undefined) => void | Promise<void>;
  aoFalhar: (mensagem: string) => void;
}) {
  const t = useT();
  const router = useRouter();
  const params = useSearchParams();
  const [abrindo, setAbrindo] = useState(false);
  const [concluindo, setConcluindo] = useState(false);
  const voltaTratada = useRef(false);

  // Conclui UMA vez e limpa a URL, para um recarregar da página não tentar concluir
  // de novo com o mesmo estado.
  useEffect(() => {
    const estadoDaVolta = params.get("parceiro_estado");
    if (!estadoDaVolta || voltaTratada.current) return;
    voltaTratada.current = true;
    const corpo = {
      acao: "concluir",
      estado: estadoDaVolta,
      account_id: params.get("parceiro_conta") ?? undefined,
      profile_id: params.get("parceiro_perfil") ?? undefined,
      erro: params.get("parceiro_erro") ?? undefined,
    };
    const limpa = new URLSearchParams(params.toString());
    for (const p of PARAMS_DA_VOLTA) limpa.delete(p);
    router.replace(`?${limpa.toString()}`, { scroll: false });
    setConcluindo(true);
    void apiClient
      .post<{ data: { agente?: string } }>(ROTA, corpo)
      .then(
        (r) => aoConcluir(r?.data?.agente),
        (e: unknown) => aoFalhar(e instanceof Error ? t(e.message) : t("Não foi possível conectar.")),
      )
      .finally(() => setConcluindo(false));
    // As duas funções ficam fora das dependências de propósito: a volta é tratada UMA vez
    // (`voltaTratada`), e uma função nova a cada render não pode re-disparar a conclusão.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, router, t]);

  async function abrir(corpo: { coexistencia: boolean; adicionar?: true; sessao_id?: string }) {
    setAbrindo(true);
    try {
      const r = await apiClient.post<{ data: { url: string } }>(ROTA, { acao: "iniciar", ...corpo });
      window.location.assign(r.data.url);
    } catch (e) {
      aoFalhar(e instanceof Error ? t(e.message) : t("Não foi possível abrir a conexão."));
      setAbrindo(false);
    }
  }

  return { abrindo, concluindo, abrir };
}
