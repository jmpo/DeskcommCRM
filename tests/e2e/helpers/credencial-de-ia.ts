import { createCipheriv, randomBytes } from "node:crypto";

/**
 * A credencial cifrada como `lib/crypto/aes_gcm.ts` cifra (sem importar o
 * módulo, que puxa `lib/env` para o processo do Playwright). Mexer na VERSÃO
 * para o ensaio funcionar estragaria a prova: o gatilho
 * `trg_agent_provisioning_origin` zera a procedência a cada UPDATE.
 */
export function cifrarComoOProduto(texto: string): Record<string, string> {
  const chave = Buffer.from(process.env.AI_CRED_AES_KEY ?? "", "base64");
  if (chave.length !== 32)
    throw new Error("AI_CRED_AES_KEY ausente ou inválida no ambiente do e2e");
  const iv = randomBytes(12);
  const cifra = createCipheriv("aes-256-gcm", chave, iv);
  const texto_ = Buffer.concat([cifra.update(texto, "utf8"), cifra.final()]);
  const hex = (b: Buffer) => `\\x${b.toString("hex")}`;
  return {
    api_key_encrypted: hex(texto_),
    api_key_iv: hex(iv),
    api_key_tag: hex(cifra.getAuthTag()),
  };
}
