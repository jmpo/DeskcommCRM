/** Só quando parece nome de gente: "Olá, 595981." ou "Olá, 🌸." é pior que nenhuma saudação. */
export function primeiroNome(bruto: unknown): string | null {
  const palavra = typeof bruto === "string" ? (bruto.trim().split(/\s+/)[0] ?? "") : "";
  if (!/^\p{L}[\p{L}'’-]+$/u.test(palavra)) return null;
  return palavra.charAt(0).toLocaleUpperCase() + palavra.slice(1).toLocaleLowerCase();
}
