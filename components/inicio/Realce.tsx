/** Acima disto o trecho pode quebrar de linha: um nome de empresa comprido não cabe inteiro num celular. */
const CABE_NUMA_LINHA = 16;

/**
 * «Sua conta [já está pronta]» → o trecho entre colchetes ganha o marca-texto da página
 * de venda. O nome entra DEPOIS da divisão: colchete no nome da empresa é texto, não marca.
 */
export function Realce({ texto, nome = "" }: { texto: string; nome?: string }) {
  const [antes = "", resto = ""] = texto.split("[", 2);
  const [dentro = "", depois = ""] = resto.split("]", 2);
  const com = (parte: string) => parte.replace("{nome}", () => nome);
  if (!resto) return <>{com(texto)}</>;
  const marcado = com(dentro);
  return (
    <>
      {com(antes)}
      <span className={`ini-realce${marcado.length <= CABE_NUMA_LINHA ? " ini-realce-curto" : ""}`}>{marcado}</span>
      {com(depois)}
    </>
  );
}
