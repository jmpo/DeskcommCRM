/** Puro e sem banco: é importado por tela. */

/** Só os dígitos, com o código do país; `null` = não é um telefone que o wa.me abra. */
export function numeroDeAjuda(bruto: string | null | undefined): string | null {
  const digitos = (bruto ?? "").replace(/\D/g, "");
  return /^[1-9]\d{7,14}$/.test(digitos) ? digitos : null;
}

export function linkDeAjuda(numero: string, mensagem: string): string {
  return `https://wa.me/${numero}?text=${encodeURIComponent(mensagem)}`;
}
