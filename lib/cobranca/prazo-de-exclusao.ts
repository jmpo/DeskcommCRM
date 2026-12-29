/**
 * QUANDO A CONTA DE TESTE ABANDONADA SAI (fork). Puro: quem lê, escreve e apaga é
 * `limpeza-do-teste.ts`; a tela e o funil mostram a mesma data.
 *
 * Conta 30 dias da suspensão, ou da última vez que a pessoa deu sinal depois dela: entrou na conta
 * ou escreveu a quem vende. Quem responde ao aviso não é apagado enquanto a equipe não atende. O aviso
 * sai 7 dias antes. Ligar a chave tarde não apaga nada de surpresa: sem aviso dado, a data
 * nunca fica a menos de 7 dias de agora.
 */
import { tipoDaSuspensao } from "@/lib/organizacao/operante";

import type { SituacaoDoTeste } from "./recuperacao-do-teste";

const DIA_MS = 24 * 3_600_000;
/** O mesmo piso está no banco (`fn_teste_abandonado`, migration 9998): aqui a data, lá a trava. */
export const DIAS_ATE_EXCLUIR = 30;
export const DIAS_DE_AVISO = 7;

export interface PrazoDeExclusao {
  /** De onde contam os 30 dias. */
  readonly desde: Date;
  /** O aviso que vale para ESTE prazo; o de antes de a pessoa voltar a dar sinal não conta. */
  readonly avisadaEm: Date | null;
  readonly excluiEm: Date;
}

/** `null` = não está parada por ter acabado o teste. */
export function prazoDeExclusao(s: SituacaoDoTeste, agora: Date, { semAviso = false, escreveuEm = null }: { semAviso?: boolean; escreveuEm?: Date | null } = {}): PrazoDeExclusao | null {
  if (tipoDaSuspensao(s.status, s.suspendedKind) !== "cobranca" || s.suspensaEm === null) return null;
  const desde = new Date(Math.max(s.suspensaEm.getTime(), s.ultimoAcesso?.getTime() ?? 0, escreveuEm?.getTime() ?? 0));
  const aviso = Date.parse(s.enviadas.apagar ?? "");
  const avisadaEm = aviso >= desde.getTime() ? new Date(aviso) : null;
  const fim = desde.getTime() + DIAS_ATE_EXCLUIR * DIA_MS;
  const piso = semAviso ? 0 : (avisadaEm ?? agora).getTime() + DIAS_DE_AVISO * DIA_MS;
  return { desde, avisadaEm, excluiEm: new Date(Math.max(fim, piso)) };
}

export function cabeAvisar(p: PrazoDeExclusao, agora: Date): boolean {
  return p.avisadaEm === null && agora.getTime() >= p.desde.getTime() + (DIAS_ATE_EXCLUIR - DIAS_DE_AVISO) * DIA_MS;
}

/** `semAviso`: quem pediu para não receber mais nada sai no prazo, calado. */
export function cabeExcluir(p: PrazoDeExclusao, agora: Date, semAviso: boolean): boolean {
  return (semAviso || p.avisadaEm !== null) && agora.getTime() >= p.excluiEm.getTime();
}
