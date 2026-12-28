import { SimboloDoProduto } from "@/components/branding/MarcaDoProduto";
import { marcaEhADoProduto } from "@/lib/branding";
import { ICONE_DESENHADO, iconeDaAba } from "@/lib/branding/icone";
import { marcaDaInstalacao } from "@/lib/branding/instalacao";
import { baseDoStorage } from "@/lib/branding/logo";
import { marcaDaSaida } from "@/lib/branding/saida";

/** O ícone e o nome da INSTALAÇÃO, com a mesma resolução do cabeçalho do wizard (`app/onboarding/layout.tsx`). */
export async function MarcaDoInicio() {
  const [linha, marca] = await Promise.all([marcaDaInstalacao(), marcaDaSaida(null)]);
  const icone = iconeDaAba(linha?.favicon_path, baseDoStorage());
  return (
    <p className="ini-marca">
      {icone === ICONE_DESENHADO && marcaEhADoProduto({ name: marca.nome, logoUrl: marca.logoUrl }) ? (
        <SimboloDoProduto nome={marca.nome} decorativo />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- a URL é de quem hospeda, fora da lista de domínios fechada no build.
        <img src={icone} alt="" aria-hidden decoding="async" />
      )}
      {marca.nome}
    </p>
  );
}
