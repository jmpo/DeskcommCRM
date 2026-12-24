/**
 * O WhatsApp de quem ajuda (fork): aparece em todo passo do wizard, em Primeiros
 * passos e nos e-mails de ajuda. Quem trava numa tela não procura suporte: fecha a
 * aba. A mensagem já vai escrita com a empresa e o passo, para quem atende não
 * precisar perguntar. Sem número configurado, nada aparece.
 */
import { doBanco } from "@/lib/cobranca/configuracao";
import { valorDaInstalacao } from "@/lib/instalacao/config";

import { numeroDeAjuda } from "./link-de-ajuda";

/** Nunca lança: a ajuda some, a tela não. */
export async function ajudaDeQuemComeca(): Promise<string | null> {
  try {
    return numeroDeAjuda(doBanco(await valorDaInstalacao("AJUDA_WHATSAPP")));
  } catch {
    return null;
  }
}
