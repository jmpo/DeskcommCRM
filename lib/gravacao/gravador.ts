/**
 * O gravador das telas de início, carregado SÓ por elas e só quando a instalação tem a
 * chave (`POSTHOG_KEY`). Vem empacotado (`no-external`): nenhum script de fora roda aqui.
 *
 * A conta é o `id` da empresa: nome, e-mail e telefone não viajam. Quem administra chega à
 * gravação pela página da empresa (`enderecoDasGravacoes`).
 */
import "posthog-js/dist/posthog-recorder";
import posthog from "posthog-js/dist/module.no-external";

import { limparPropriedades, taparAtributo, taparTexto } from "./mascara";

export interface Gravacao {
  chave: string;
  endereco: string;
  conta: string;
}

/** Só isto sai daqui. O resto (cliques com o texto, erros, enquetes…) o serviço nem recebe. */
const EVENTOS = new Set(["$snapshot", "$identify", "$pageview"]);

export const OPCOES_DA_GRAVACAO = {
  maskAllInputs: true,
  maskTextSelector: "*",
  maskTextFn: (texto: string, elemento?: HTMLElement | null) => taparTexto(texto, elemento ?? null),
  maskInputFn: (texto: string) => texto.replace(/\S/g, "*"),
  maskAttributeFn: taparAtributo,
  // O QR e o código são a chave do WhatsApp da pessoa: nem tapados, só o espaço que ocupam.
  blockSelector: ".ini-qr, canvas, video, iframe, [data-nao-gravar]",
  // Explícito, e não omitido: o que falta aqui o PAINEL do serviço decide, e um clique lá em
  // "gravar rede" levava o corpo de cada resposta — a página inteira, sem tapar.
  recordHeaders: false,
  recordBody: false,
  maskCapturedNetworkRequestFn: () => null,
  captureCanvas: { recordCanvas: false },
  maskAllElementAttributes: false,
};

let iniciado = false;

function iniciar({ chave, endereco, conta }: Gravacao): void {
  if (!iniciado) {
    iniciado = true;
    posthog.init(chave, {
      api_host: endereco,
      persistence: "sessionStorage",
      // Já nasce com a conta: sem isto cada aba criava um anônimo e o juntava depois, e há um limite de quantos.
      bootstrap: { distinctID: conta, isIdentifiedID: true },
      respect_dnt: true,
      person_profiles: "identified_only",
      autocapture: false,
      capture_pageview: false,
      capture_pageleave: false,
      capture_performance: false,
      capture_dead_clicks: false,
      capture_exceptions: false,
      capture_heatmaps: false,
      rageclick: false,
      save_referrer: false,
      save_campaign_params: false,
      disable_surveys: true,
      disable_external_dependency_loading: true,
      advanced_disable_feature_flags: true,
      enable_recording_console_log: false,
      disable_session_recording: true,
      session_recording: OPCOES_DA_GRAVACAO as never,
      before_send: (evento) => {
        if (!evento || !EVENTOS.has(evento.event)) return null;
        evento.properties = { ...limparPropriedades(evento.properties), $geoip_disable: true };
        delete evento.$set_once;
        return evento;
      },
    });
  }
  if (posthog.get_distinct_id() !== conta) posthog.identify(conta);
}

/** Começa a gravar e devolve quem para. Entrar e sair de uma tela continua a mesma gravação. */
export function gravar(gravacao: Gravacao): () => void {
  iniciar(gravacao);
  posthog.startSessionRecording();
  return () => posthog.stopSessionRecording();
}

export function marcarTela(): void {
  if (iniciado) posthog.capture("$pageview");
}
