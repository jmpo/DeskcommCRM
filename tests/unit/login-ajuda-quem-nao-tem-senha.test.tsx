import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { IdiomaProvider } from "@/lib/i18n/IdiomaProvider";

/**
 * Quem entrou pelo link do cadastro ainda não tem senha. Se volta pela tela de entrar, ela
 * pede uma senha que não existe: a frase diz por onde criar a primeira.
 */
const h = vi.hoisted(() => ({ abreTestes: true, idioma: "es" }));

vi.mock("@/lib/branding/saida", () => ({ marcaDaSaida: vi.fn(async () => ({ nome: "Marca" })) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: null } }) } }) }));
vi.mock("@/lib/instalacao/modulos", () => ({ moduloLigado: async (_db: unknown, modulo: string) => modulo === "cobranca" && h.abreTestes }));
vi.mock("@/lib/i18n/idiomaAnonimo", () => ({ idiomaDoVisitante: async () => h.idioma }));
vi.mock("@/components/auth/LoginForm", () => ({ LoginForm: () => null }));
vi.mock("@/components/auth/EntrarComGoogle", () => ({ EntrarComGoogle: () => null }));

const login = async () => {
  const { default: Pagina } = await import("@/app/(public)/login/page");
  return renderToStaticMarkup(await Pagina({ searchParams: Promise.resolve({}) }));
};
const recuperar = async (primeira?: string) => {
  const { default: Pagina } = await import("@/app/(public)/login/forgot/page");
  return renderToStaticMarkup(<IdiomaProvider locale="es">{await Pagina({ searchParams: Promise.resolve({ primeira }) })}</IdiomaProvider>);
};

beforeEach(() => {
  h.abreTestes = true;
  h.idioma = "es";
});

describe("a tela de entrar para quem ainda não tem senha", () => {
  it("⭐ mostra por onde criar a primeira, em espanhol", async () => {
    const html = await login();
    expect(html).toContain("¿Entró con un enlace y todavía no tiene contraseña?");
    expect(html).toMatch(/href="\/login\/forgot\?primeira=1"[^>]*>Créela aquí</);
  });

  it("instalação que não abre testes não mostra: ali toda conta nasce com senha", async () => {
    h.abreTestes = false;
    expect(await login()).not.toContain("primeira=1");
  });

  it("a tela do e-mail fala em criar, e não em recuperar o que nunca existiu", async () => {
    const primeira = await recuperar("1");
    expect(primeira).toContain("Cree su contraseña");
    expect(primeira).toContain("Enviar el enlace");
    expect(primeira).not.toContain("Recuperar contraseña");
    expect(await recuperar()).toContain("Recuperar contraseña");
  });
});
