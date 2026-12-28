import { fonteDoInicio } from "@/app/fonte-do-inicio";
import { trocarIdiomaNoOnboarding } from "@/app/actions/onboarding/trocarIdiomaNoOnboarding";
import { SeletorDeIdioma } from "@/components/shell/SeletorDeIdioma";

import { AjudaPeloWhatsApp } from "./AjudaPeloWhatsApp";
import { OutrasOrganizacoes } from "./OutrasOrganizacoes";

import "@/components/inicio/inicio.css";

/**
 * A moldura dos dois passos do início curto: a tela é da pessoa, sem cabeçalho nem
 * indicador de etapas em cima. A ajuda e o idioma ficam embaixo, sempre à vista.
 */
export function CascaDoInicio({
  children,
  empresa,
  passos,
  ajuda,
  outras,
  previa = false,
}: {
  children: React.ReactNode;
  empresa: string;
  passos: { segmento: string; rotulo: string }[];
  ajuda: string | null;
  outras: { id: string; nome: string }[];
  /** No painel de quem administra: o rodapé aparece e não responde (trocar o idioma ali trocaria o dele). */
  previa?: boolean;
}) {
  return (
    <div className={`inicio ini-casca ${fonteDoInicio.variable}`}>
      <main className="ini-coluna">{children}</main>
      <footer className="ini-rodape" inert={previa}>
        {ajuda && <AjudaPeloWhatsApp numero={ajuda} empresa={empresa} passos={passos} curta />}
        <span className="ini-rodape-lado">
          <SeletorDeIdioma trocar={trocarIdiomaNoOnboarding} />
          <OutrasOrganizacoes outras={outras} />
        </span>
      </footer>
    </div>
  );
}
