/**
 * E2E — Teste grátis pelo site do revendedor, sem cartão (fork, migration 9997).
 *
 *   1. o dono põe no plano um teto de IA menor para quem está em teste e o usa no cadastro;
 *   2. o formulário do site (um servidor, com o segredo da instalação) pede a conta; a
 *      pessoa entra pelo botão da página de obrigado, no celular, sem criar senha nem
 *      passar pelo e-mail; o negócio dela anda no funil do dono;
 *   2a. chega ao último dia sem ter conectado o WhatsApp e ganha mais dias, uma vez só;
 *   2b. são dois passos: ela conta o que vende e vê o atendente responder. Já dentro, a guia a
 *      leva a conectar com um código (o número já veio do formulário), a escrever preços, a
 *      ligar o atendente e, por último, a criar a senha. O link serve até ali e morre com ela;
 *   3. nos 3 últimos dias e depois do fim, o convite para assinar abre na tela, fecha
 *      com um toque e não tapa a tela do plano; quem assina deixa de vê-lo;
 *   4. quem não assina aparece na lista de contas paradas do dono e, com a chave ligada e o aviso
 *      dado, sai 30 dias depois. O negócio fica no funil.
 *
 * Dublês do 2b: a chave de IA é de mentira (o ensaio roda no provedor dublado do CI; o treino
 * vem gravado, como fica depois que a IA responde) e o
 * WhatsApp exige um celular de verdade — o código é respondido no navegador e o número
 * conectado é uma sessão `WORKING` semeada, em modo de teste, como nasce todo número.
 *
 * O bloqueio é da régua, provado em `cobranca-revendedor.spec.ts`; as contas do teto no
 * Postgres, em `tests/invariants/teto-de-ia-do-teste-gratis.test.ts`.
 */
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";

import pg from "pg";

import { seedPlatformPlaybook } from "../../lib/agent-engine/agent/playbook-seed";
import { credenciaisSupabaseDeTeste } from "../../scripts/lib/env-de-teste";

import { test, expect, esperarARevelacaoNasCargas } from "./helpers/test";
import { cifrarComoOProduto } from "./helpers/credencial-de-ia";
import { ouvirAGravacao, pareceGente } from "./helpers/gravacao";
import { assinaturaDe, criarPessoa, db, entrar, fotografarChaves, inserir, restaurarChaves, rodarCronDaCobranca, senha, type FotoDasChaves } from "./helpers/cobranca";

const sufixo = randomUUID().slice(0, 8);
const EVIDENCIA = "evidence/teste-gratis-sem-cartao";
const PLANO = `Básico teste ${sufixo}`;
const daquiA = (dias: number) => new Date(Date.now() + dias * 86_400_000 - 3_600_000).toISOString();

test("[P0] o formulário do site cria a conta em teste, sem cartão, e o sistema convida a assinar no fim", async ({ page, browser, request }) => {
  test.setTimeout(360_000);
  page.setDefaultTimeout(20_000);
  mkdirSync(EVIDENCIA, { recursive: true });
  const segredo = process.env.TENANT_PROVISIONING_SECRET ?? "";
  expect(segredo.length, "TENANT_PROVISIONING_SECRET falta no .env.e2e — rode `pnpm e2e:env`").toBeGreaterThanOrEqual(32);
  const foto: FotoDasChaves = await fotografarChaves();
  const pessoas: string[] = [];
  const orgs: string[] = [];
  let falhaDoCenario: unknown;
  const ctx = await browser.newContext({ locale: "es-CO", timezoneId: "America/Bogota" });
  ctx.on("page", esperarARevelacaoNasCargas);

  try {
    const ligar = await db.from("platform_config").upsert(
      { chave: "MODULO_COBRANCA", valor: "ligado", eh_segredo: false, semeado_do_env: false },
      { onConflict: "chave" },
    );
    if (ligar.error) throw ligar.error;
    const dono = await criarPessoa("dono-teste", sufixo);
    pessoas.push(dono.id);
    const casa = await inserir("organizations", { slug: `teste-dono-${sufixo}`, display_name: `Casa do dono ${sufixo}`, legal_name: "Casa do dono", onboarded_at: new Date().toISOString() });
    orgs.push(casa);
    const vinculo = await db.from("user_organizations").insert({ organization_id: casa, user_id: dono.id, role: "admin", accepted_at: new Date().toISOString() });
    if (vinculo.error) throw vinculo.error;
    const pa = await db.from("platform_admins").insert({ user_id: dono.id, granted_by: dono.id, scope: "full", mfa_required: false, reason: "E2E teste grátis" });
    if (pa.error) throw pa.error;

    // ── 1. O plano: teto do teste menor que o do plano ──────────────────────
    await entrar(page, dono.email);
    await page.goto("/admin/cobranca");
    await page.getByRole("tab", { name: "Planos" }).click();
    await page.getByLabel("Nome do plano").fill(PLANO);
    await page.getByLabel("Moeda").selectOption("USD");
    await page.getByLabel("Preço (USD)").fill("79,00");
    await page.getByLabel("Dias de teste grátis").fill("14");
    await page.getByLabel("Teto de uso de IA por mês (US$)").fill("57");
    await page.getByLabel("Teto de IA no teste grátis (US$)").fill("15");
    await page.screenshot({ path: `${EVIDENCIA}/plano-com-teto-do-teste.png`, fullPage: true });
    await page.getByRole("button", { name: "Salvar plano" }).click();
    const linha = page.getByRole("listitem").filter({ hasText: PLANO }).or(page.locator("tr", { hasText: PLANO })).first();
    await expect(linha).toContainText("no teste: US$ 15,00");
    await linha.getByRole("button", { name: "Usar no cadastro" }).click();
    await expect.poll(async () => (await db.from("cobranca_planos").select("padrao_no_cadastro").eq("nome", PLANO).single()).data?.padrao_no_cadastro).toBe(true);
    const plano = await db.from("cobranca_planos").select("id, teto_ia_usd_cents, teto_ia_teste_usd_cents").eq("nome", PLANO).single();
    if (plano.error) throw plano.error;
    expect(plano.data).toMatchObject({ teto_ia_usd_cents: 5700, teto_ia_teste_usd_cents: 1500 });

    // ── 1b. Recuperar quem parou no meio: e-mails e o funil do dono ─────────
    const funil = await inserir("crm_pipelines", { organization_id: casa, name: `Testes ${sufixo}`, slug: `testes-${sufixo}`, settings: { fields: [{ key: "ramo", label: "Ramo", type: "text" }, { key: "passo_que_falta", label: "Passo que falta", type: "text" }, { key: "teste_ampliado_em", label: "Teste ampliado em", type: "text" }] } });
    const etapa = (name: string, slug: string, position: number) => inserir("crm_stages", { organization_id: casa, pipeline_id: funil, name, slug, position });
    const registrado = await etapa("Registrado", "registrado", 1000);
    const entrou = await etapa("Entrou", "entrou", 2000);
    await page.goto("/admin/cobranca");
    await page.getByRole("tab", { name: "Régua" }).click();
    await page.getByRole("switch", { name: "E-mails de ajuda" }).click();
    await page.getByRole("combobox", { name: "Funil que acompanha cada teste" }).click();
    await page.getByRole("option", { name: `Casa do dono ${sufixo} · Testes ${sufixo}` }).click();
    await page.getByLabel("WhatsApp de ajuda").fill("+595 974 000 111");
    await page.getByLabel("Dias a mais para quem não conectou").fill("7");
    await page.getByRole("button", { name: "Salvar recuperação" }).click();
    await expect(page.getByText("Recuperação salva.")).toBeVisible();
    await page.reload();
    await page.getByRole("tab", { name: "Régua" }).click();
    await expect(page.getByRole("switch", { name: "E-mails de ajuda" })).toBeChecked();
    await expect(page.getByRole("combobox", { name: "Funil que acompanha cada teste" })).toContainText(`Testes ${sufixo}`);
    await expect(page.getByLabel("Dias a mais para quem não conectou")).toHaveValue("7");
    await page.screenshot({ path: `${EVIDENCIA}/regua-recuperar-quem-parou.png`, fullPage: true });

    // ── 2. O formulário do site ─────────────────────────────────────────────
    const email = `teste-site-${sufixo}@invariant.test`;
    const whatsapp = `57300${Date.now().toString().slice(-7)}`;
    const pedir = () =>
      request.post("/api/v1/tenants/provision", {
        headers: { Authorization: `Bearer ${segredo}` },
        data: {
          integration: "site-e2e", external_id: whatsapp, organization_name: `Tienda ${sufixo}`, owner_email: email, owner_name: "Ana Ruiz",
          access_email: true, access_link: true, locale: "es", timezone: "America/Bogota", country: "CO",
          business_type: "Comercio / Retail", owner_phone: "+573001112233",
        },
      });
    const criada = await pedir();
    expect(criada.status(), await criada.text()).toBe(201);
    const corpo = (await criada.json()) as { data: { organization_id: string; replay: boolean; trial_ends_at: string | null; access_link?: string; api_key?: string } };
    const org = corpo.data.organization_id;
    orgs.push(org);
    expect(corpo.data.api_key, "a chave de API foi para o site").toBeUndefined();
    expect(Math.round((Date.parse(corpo.data.trial_ends_at ?? "") - Date.now()) / 86_400_000)).toBe(14);
    const nova = await db.from("organizations").select("created_by, locale, currency, timezone").eq("id", org).single();
    if (nova.error) throw nova.error;
    pessoas.push(nova.data.created_by as string);
    expect(nova.data).toMatchObject({ locale: "es", currency: "COP", timezone: "America/Bogota" });
    expect(await assinaturaDe(org)).toMatchObject({ estado: "trial", plano_id: plano.data.id, provedor: null });
    const outraVez = await pedir();
    expect(outraVez.status()).toBe(200);
    const repetida = ((await outraVez.json()) as { data: Record<string, unknown> }).data;
    expect(repetida).toMatchObject({ organization_id: org, replay: true });
    expect(repetida, "repetir o pedido não pode dar a conta a quem só sabe o número").not.toHaveProperty("access_link");
    const contato = await inserir("contacts", { organization_id: casa, name: "Ana Ruiz" });
    const negocio = await inserir("crm_leads", { organization_id: casa, pipeline_id: funil, stage_id: registrado, contact_id: contato, title: `Tienda ${sufixo}`, position_in_stage: 1000, custom_fields: { conta_id: org, ramo: "Ropa" } });
    const etapaDoNegocio = async () => (await db.from("crm_leads").select("stage_id").eq("id", negocio).single()).data?.stage_id;
    const camposDoNegocio = async () => (await db.from("crm_leads").select("custom_fields").eq("id", negocio).single()).data?.custom_fields as Record<string, unknown>;
    const passoNoNegocio = async () => (await camposDoNegocio())?.passo_que_falta;
    await rodarCronDaCobranca(request);
    expect(await etapaDoNegocio(), "ainda não entrou: o negócio fica onde nasceu").toBe(registrado);
    expect(await passoNoNegocio()).toBe("Entrar na conta");

    // O botão da página de obrigado: o link que a rota devolveu, sem passar pelo e-mail.
    const link = corpo.data.access_link ?? "";
    expect(link).toContain("/auth/confirm?type=primeiro_acesso&token_hash=");

    // "Não me chegou o e-mail": quem administra copia o link na ficha da empresa e manda por onde a pessoa responde.
    await page.goto(`/admin/tenants/${org}`);
    const inicio = page.getByRole("region", { name: "Onde o cliente parou" });
    await expect(inicio.getByText("Entrar na conta")).toBeVisible();
    const passo = (nome: string) => inicio.getByRole("listitem").filter({ hasText: nome });
    // O cadastro junta o que veio do formulário do site, com o rótulo do funil do dono.
    for (const dado of ["Ana Ruiz", email, "Ropa", "Ainda não criou"]) await expect(passo("Cadastro").getByText(dado, { exact: true })).toBeVisible();
    await expect(page.getByText("Nunca entrou")).toHaveCount(2);
    await page.getByRole("button", { name: "Copiar link de acesso" }).click();
    const doPainel = page.getByRole("textbox", { name: "Link de acesso" });
    await expect(doPainel).toHaveValue(/\/auth\/confirm\?type=primeiro_acesso&token_hash=/);
    const linkDoPainel = await doPainel.inputValue();
    await page.getByRole("button", { name: "Copiar", exact: true }).click();
    await expect(page.getByText("Link copiado.")).toBeVisible();
    await page.screenshot({ path: `${EVIDENCIA}/painel-copiar-link-de-acesso.png`, mask: [doPainel] });

    const celular = await browser.newContext({
      ...pareceGente, locale: "es-CO", timezoneId: "America/Bogota", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    });
    celular.on("page", esperarARevelacaoNasCargas);
    const gravacao = await ouvirAGravacao(celular);
    const cel = await celular.newPage();
    cel.setDefaultTimeout(30_000);
    const foto = (nome: string) => cel.screenshot({ path: `${EVIDENCIA}/cel-${nome}.png`, fullPage: true });
    // O mesmo token no endereço curto, o do botão do WhatsApp.
    const noBotao = (url: string) => url.replace("/auth/confirm?type=primeiro_acesso&token_hash=", "/entrar/");
    await cel.goto(noBotao(linkDoPainel));
    await expect(cel).toHaveURL(/\/login\/continuar/);
    await expect(cel.getByRole("heading", { name: "Su cuenta ya está lista" })).toBeVisible();
    await expect(cel.getByText("¡Hola, Ana! Qué bueno que vino.")).toBeVisible();
    await foto("0-entrar-sin-contrasena");
    await cel.getByRole("button", { name: "Entrar" }).click();
    await cel.waitForURL(/\/onboarding\/welcome/, { timeout: 60_000 });
    await rodarCronDaCobranca(request);
    expect(await etapaDoNegocio(), "entrou: o negócio anda sozinho no funil do dono").toBe(entrou);
    expect(await passoNoNegocio()).toBe("Contar o que o negócio faz");

    // ── 2a. Último dia sem conectar o WhatsApp: ganha 7 dias, uma vez só ────
    const fimDoTeste = async () => Date.parse(String((await db.from("cobranca_assinaturas").select("trial_ate").eq("organization_id", org).single()).data?.trial_ate));
    const encurtar = async () => {
      const r = await db.from("cobranca_assinaturas").update({ trial_ate: daquiA(1) }).eq("organization_id", org);
      if (r.error) throw r.error;
      return fimDoTeste();
    };
    const ultimoDia = await encurtar();
    await rodarCronDaCobranca(request);
    expect(await fimDoTeste()).toBe(ultimoDia + 7 * 86_400_000);
    expect((await camposDoNegocio()).teste_ampliado_em).toBe(new Date().toISOString().slice(0, 10));
    const segundaVez = await encurtar();
    await rodarCronDaCobranca(request);
    expect(await fimDoTeste(), "os dias a mais são uma vez só").toBe(segundaVez);
    // Daqui em diante ela está no começo do teste, sem o aviso dos últimos dias na frente.
    const recomecar = await db.from("cobranca_assinaturas").update({ trial_ate: daquiA(12) }).eq("organization_id", org);
    if (recomecar.error) throw recomecar.error;

    // ── 2b. O primeiro uso, no celular ──────────────────────────────────────
    const chave = await db.from("ai_provider_credentials").insert({
      organization_id: org, provider: "anthropic", label: "E2E teste grátis", ...cifrarComoOProduto("sk-ant-e2e-teste-gratis"),
      api_key_last4: "atis", is_active: true, validated_at: new Date().toISOString(),
    } as never);
    if (chave.error) throw chave.error;
    const pool = new pg.Pool({ connectionString: credenciaisSupabaseDeTeste().dbUrl, max: 2 });
    try {
      await seedPlatformPlaybook(pool);
    } finally {
      await pool.end();
    }
    const nasceu = await db.from("organizations").select("onboarding_state").eq("id", org).single();
    if (nasceu.error) throw nasceu.error;
    expect(nasceu.data.onboarding_state, "o que o formulário já perguntou nasce com a conta").toEqual({ cadastro: { ramo: "Comercio / Retail", telefone: "+573001112233" } });
    const instrucoes = "- Pregunta qué prenda busca, la talla y el color\n- Muestra las opciones disponibles y lleva la conversación al pedido";
    const semear = await db.from("organizations").update({ onboarding_state: { ...(nasceu.data.onboarding_state as object), treino: { do_que: "Tienda de ropa por WhatsApp", instrucoes, perguntas: [{ rotulo: "Horario", pergunta: "¿En qué horario atiende?" }, { rotulo: "Entrega", pergunta: "¿Hace entregas? ¿A qué zonas?" }] } } } as never).eq("id", org);
    if (semear.error) throw semear.error;

    // Passo 1: uma pergunta só. Nome e país vieram do formulário e não são pedidos de novo.
    await cel.goto("/onboarding");
    await expect(cel.getByRole("heading", { name: `¿Qué vende Tienda ${sufixo}?` })).toBeVisible();
    await expect(cel.locator("form").getByRole("textbox")).toHaveCount(1);
    const preparar = cel.getByRole("button", { name: "Preparar mi asistente" });
    await expect(preparar).toBeDisabled();
    await cel.getByRole("button", { name: "Ropa", exact: true }).click();
    await expect(cel.locator("#o_que_faz")).toHaveValue(/^Ropa de mujer/);
    await foto("1-que-vende");
    await cel.locator("#o_que_faz").fill("Tienda de ropa por WhatsApp");
    await preparar.click();

    // Passo 2: a mensagem já vem escrita, e quem envia é ela.
    await cel.waitForURL(/\/onboarding\/testar/, { timeout: 60_000 });
    await expect(cel.getByRole("textbox", { name: "Mensaje" })).toHaveValue("Hola, quiero hacer un pedido");
    await foto("2-toque-enviar");
    await cel.getByRole("button", { name: "Enviar", exact: true }).click();
    await expect(cel.getByText("Así contesta, con lo que usted escribió.")).toBeVisible({ timeout: 90_000 });
    await foto("2-su-asistente-contesta");
    await cel.getByRole("button", { name: "Entrar a mi sistema" }).click();
    await cel.waitForURL(/\/app\/primeiros-passos$/, { timeout: 60_000 });
    expect((await db.from("organizations").select("onboarded_at").eq("id", org).single()).data?.onboarded_at, "a empresa saiu do início").not.toBeNull();

    // Dentro: dois feitos, e o próximo aberto.
    const guia = cel.getByTestId("guia-do-inicio-curto");
    const progresso = cel.getByTestId("progresso-da-guia");
    await expect(guia.getByRole("heading", { name: "¡Hola, Ana!" })).toBeVisible();
    await expect(progresso).toHaveText("2 de 6 listos");
    await expect(guia.getByText("12 días de prueba")).toBeVisible();
    await expect(cel.getByTestId("painel-numero")).toBeVisible();
    await foto("3-primeros-pasos");
    const conversa = new URL((await guia.getByRole("link", { name: /Escríbanos por WhatsApp/ }).getAttribute("href")) ?? "");
    expect(conversa.origin + conversa.pathname).toBe("https://wa.me/595974000111");
    expect(conversa.searchParams.get("text")).toContain(`(Tienda ${sufixo})`);

    // Quem fecha tudo volta pelo mesmo link enquanto não tem senha, e a tela o reconhece.
    const outroAparelho = await browser.newContext({ locale: "es-CO", timezoneId: "America/Bogota", viewport: { width: 1440, height: 900 } });
    outroAparelho.on("page", esperarARevelacaoNasCargas);
    const pc = await outroAparelho.newPage();
    pc.setDefaultTimeout(30_000);
    await pc.goto(noBotao(link));
    await expect(pc.getByRole("heading", { name: "Siga donde se quedó" })).toBeVisible();
    await pc.screenshot({ path: `${EVIDENCIA}/pc-0-siga-donde-se-quedo.png` });
    await pc.getByRole("button", { name: "Entrar" }).click();
    await pc.waitForURL(/\/app\/primeiros-passos$/, { timeout: 60_000 });
    await expect(pc.getByTestId("painel-numero").getByRole("link", { name: "Escanear el QR" })).toBeVisible();
    await pc.screenshot({ path: `${EVIDENCIA}/pc-1-primeros-pasos.png`, fullPage: true });
    await pc.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
    await pc.screenshot({ path: `${EVIDENCIA}/pc-2-tema-oscuro.png`, fullPage: true });
    await outroAparelho.close();

    // Do outro lado, quem oferece o teste vê onde ela está e o que já contou.
    await page.goto(`/admin/tenants/${org}`);
    await expect(passo("Seu negócio").getByText("Tienda de ropa por WhatsApp", { exact: true })).toBeVisible();
    await expect(passo("Ver ele atender").getByText("Pregunta qué prenda busca")).toBeVisible();
    await expect(passo("Cadastro").getByText("Ainda não criou", { exact: true })).toBeVisible();
    await expect(passo("Ligar o atendente")).toBeVisible();
    await expect(inicio.getByRole("link", { name: "Assistir às gravações do início" })).toHaveAttribute("href", `https://gravacao.invalid/person/${org}`);
    await inicio.screenshot({ path: `${EVIDENCIA}/painel-onde-o-cliente-parou.png` });
    await page.goto(`/admin/tenants?q=${sufixo}`);
    await expect(page.getByRole("row", { name: new RegExp(`Tienda ${sufixo}`) })).toContainText("Falta: Conectar o WhatsApp");
    await page.screenshot({ path: `${EVIDENCIA}/painel-lista-com-o-passo.png` });

    // O dono percorre as mesmas telas sem abrir uma conta: tudo de exemplo, e nada sai dali.
    await page.goto("/admin/dashboard");
    await page.getByRole("link", { name: "Início do cliente" }).click();
    // Alta o bastante para o celular desenhado: a tela da entrada é `fixed`, e o Playwright não rola a página de fora por ela.
    const janela = page.viewportSize()!;
    await page.setViewportSize({ width: 1440, height: 1200 });
    const visor = page.getByTestId("inicio-do-cliente");
    const previa = page.frameLocator("iframe");
    await expect(previa.getByRole("heading", { name: "Sua conta já está pronta" })).toBeVisible();
    await page.screenshot({ path: `${EVIDENCIA}/painel-ver-o-inicio-no-celular.png`, fullPage: true });
    const saiu: string[] = [];
    page.on("request", (r) => void (r.method() !== "GET" && r.frame() !== page.mainFrame() && saiu.push(r.url())));
    await previa.getByRole("button", { name: "Entrar" }).click();
    await expect(visor).toContainText("2. Conta o que vende");
    await previa.getByRole("button", { name: "Comida" }).click();
    await previa.getByRole("button", { name: "Preparar meu assistente" }).click();
    await previa.getByRole("button", { name: "Enviar" }).click();
    await expect(previa.getByText("Olá! Claro que sim. O que você gostaria de pedir?")).toBeVisible();
    await previa.getByRole("button", { name: "Entrar no meu sistema" }).click();
    await previa.getByRole("link", { name: "Conectar agora" }).click();
    await previa.getByRole("button", { name: "Pedir meu código" }).click();
    await previa.getByRole("button", { name: "Gerar código" }).click();
    await expect(previa.getByText("ABCD-1234")).toBeVisible();
    await page.getByRole("button", { name: "Cria a senha" }).click();
    await previa.getByLabel("Sua senha").fill("123456");
    await previa.getByRole("button", { name: "Criar minha senha" }).click();
    await expect(previa.getByTestId("guia-completa")).toBeVisible();
    await page.getByRole("button", { name: "Entra no sistema" }).click();
    await page.getByRole("button", { name: "No computador" }).click();
    await expect(previa.getByRole("link", { name: "Escanear o QR" })).toBeVisible();
    await page.screenshot({ path: `${EVIDENCIA}/painel-ver-o-inicio-no-computador.png`, fullPage: true });
    // O navegador é quem garante: mesmo um pedido feito de dentro da prévia não sai.
    const dentro = page.frames().find((f) => f.url().includes("/admin/previa-do-inicio"))!;
    expect(await dentro.evaluate(() => fetch("/api/v1/health").then(() => "saiu", () => "recusado"))).toBe("recusado");
    expect(saiu).toEqual([]);
    await page.setViewportSize(janela);

    // Conectar com um código: o número já veio do formulário.
    let conectado = false;
    const canal = await db.from("channel_sessions").insert({
      organization_id: org, waha_session_name: `e2e-teste-${sufixo}`, display_name: "Tienda", phone_number: "+573001112233", status: "SCAN_QR_CODE",
      webhook_secret_encrypted: "\\x00", metadata: { ai_gate: "allowlist", ai_gate_mode: "pre_go_live" },
    } as never).select("id").single();
    if (canal.error) throw canal.error;
    const canalId = (canal.data as { id: string }).id;
    await cel.route("**/api/v1/onboarding/whatsapp/session*", (r) =>
      r.fulfill({ json: { data: { status: conectado ? "WORKING" : "SCAN_QR_CODE", session: `e2e-teste-${sufixo}`, channel_session_id: canalId } } }),
    );
    await cel.route("**/pairing-code", (r) => r.fulfill({ json: { data: { code: "ABCD-1234" } } }));
    await cel.getByRole("link", { name: "Conectar ahora" }).click();
    await cel.waitForURL(/\/app\/primeiros-passos\/conectar$/, { timeout: 60_000 });
    await expect(cel.getByRole("radio").first()).toHaveAttribute("aria-checked", "true");
    await foto("4-como-conectar");
    await cel.getByRole("button", { name: "Pedir mi código" }).click();
    await expect(cel.getByLabel("Teléfono con código de país y área")).toHaveValue("+573001112233");
    await cel.getByRole("button", { name: "Generar código" }).click();
    await expect(cel.getByText("ABCD-1234")).toBeVisible();
    await foto("5-codigo-en-el-celular");
    const ligado = await db.from("channel_sessions").update({ status: "WORKING" }).eq("id", canalId);
    if (ligado.error) throw ligado.error;
    conectado = true;
    await cel.waitForURL(/\/app\/primeiros-passos$/, { timeout: 60_000 });
    await expect(progresso).toHaveText("3 de 6 listos");

    // Preços e horários vão para a memória que o atendente lê; linha em branco não.
    const precos = cel.getByTestId("painel-conhecimento");
    await expect(precos.getByRole("textbox")).toHaveValue("Horario: \nEntrega: ");
    await precos.getByRole("textbox").fill("Horario: lunes a sábado, de 9 a 18\nEntrega: ");
    await foto("6-precios-y-horarios");
    await precos.getByRole("button", { name: "Guardar", exact: true }).click();
    await expect(progresso).toHaveText("4 de 6 listos");
    const memoria = await db.from("org_memory_versions").select("content").eq("organization_id", org);
    expect(memoria.data?.map((m) => (m as { content: string }).content)).toEqual(["Horario: lunes a sábado, de 9 a 18"]);

    // Testar com outro celular e ligar para todos, sem sair da guia.
    const ultimoToque = cel.getByTestId("ligar-atendente");
    await expect(ultimoToque).toBeVisible();
    await expect(ultimoToque.locator("input")).toHaveAttribute("placeholder", /^\+57 /);
    await foto("7-active-las-respuestas");
    await ultimoToque.getByLabel("Probar primero con otro celular").fill("+57 301 444 5566");
    await ultimoToque.getByRole("button", { name: "Autorizar este número" }).click();
    await expect(ultimoToque.getByRole("link", { name: "Abrir la conversación" })).toHaveAttribute("href", "https://wa.me/573001112233");
    const acesso = async () => (await db.from("channel_sessions").select("metadata").eq("id", canalId).single()).data?.metadata as Record<string, unknown>;
    expect(await acesso()).toMatchObject({ ai_gate_mode: "pre_go_live" });
    await ultimoToque.getByRole("button", { name: "Encenderlo para todos mis clientes" }).click();
    await cel.getByRole("button", { name: "Sí, encenderlo" }).click();
    await expect(progresso).toHaveText("5 de 6 listos");
    expect((await acesso()).ai_gate_mode, "o número saiu do modo de teste").not.toBe("pre_go_live");

    // A senha, por último: a regra é a do Supabase, 6 caracteres e nada mais.
    const painelDaSenha = cel.getByTestId("painel-senha");
    await expect(painelDaSenha.getByText(email)).toBeVisible();
    const criarSenha = painelDaSenha.getByRole("button", { name: "Crear mi contraseña" });
    await painelDaSenha.locator("#nova-senha").fill("12345");
    await expect(criarSenha).toBeDisabled();
    await painelDaSenha.locator("#nova-senha").fill(senha);
    await foto("8-cree-su-contrasena");
    await criarSenha.click();
    await expect(cel.getByTestId("guia-completa")).toBeVisible({ timeout: 60_000 });
    await expect(progresso).toHaveText("6 de 6 listos");
    await foto("9-todo-listo");

    // O vídeo que quem administra assiste mostra a tela, e não a pessoa. Aqui está tudo o que saiu do navegador dela.
    await expect.poll(() => gravacao.texto(), { timeout: 30_000 }).toContain("Crear mi contraseña");
    // Os lotes chegam fora de ordem: o da primeira tela pode vir depois do da última.
    await expect.poll(() => gravacao.texto(), { timeout: 30_000 }).toContain("Preparar mi asistente");
    const saiuNoVideo = gravacao.texto();
    expect(gravacao.contas()).toEqual([org]);
    expect([...gravacao.eventos()].sort()).toEqual(["$pageview", "$snapshot"]);
    const token = new URL(linkDoPainel).searchParams.get("token_hash")!;
    for (const dado of [sufixo, "Ana Ruiz", "¡Hola, Ana", "3001112233", "444 5566", "974000111", "ABCD-1234", senha, "Tienda de ropa", "lunes a sábado", token, "/entrar/", "Hola, quiero hacer"])
      expect(saiuNoVideo.includes(dado), `a gravação levou: ${dado === senha || dado === token ? "um segredo" : dado}`).toBe(false);
    await celular.close();

    // Com senha, o link deixa de abrir a conta.
    const curiosa = await browser.newContext({ locale: "es-CO" });
    curiosa.on("page", esperarARevelacaoNasCargas);
    const depois = await curiosa.newPage();
    await depois.goto(link);
    await expect(depois).toHaveURL(/\/login\?acesso=ja_criado$/);
    await expect(depois.getByRole("status")).toBeVisible();
    await depois.screenshot({ path: `${EVIDENCIA}/link-velho-ja-criou-a-senha.png` });

    // Quem volta sem o link lê na própria tela de entrar por onde criar a primeira senha.
    await depois.getByRole("link", { name: "Créela aquí" }).click();
    await expect(depois.getByRole("heading", { name: "Cree su contraseña" })).toBeVisible();
    await depois.screenshot({ path: `${EVIDENCIA}/pedir-el-enlace-de-la-primera-contrasena.png` });

    // Quem largou tudo antes da senha também a cria por «Olvidé mi contraseña»: é a primeira, então entra direto.
    const semSenha = await db.auth.admin.updateUserById(nova.data.created_by as string, { password: `x${randomUUID()}`, app_metadata: { senha_pendente: true } });
    if (semSenha.error) throw semSenha.error;
    // O botão do e-mail de fim do teste: sem senha e sem sessão, para na tela de pagar.
    await depois.context().clearCookies();
    await depois.goto(`${link}&para=plano`);
    await depois.getByRole("button", { name: "Entrar" }).click();
    await depois.waitForURL(/\/app\/settings\/billing$/, { timeout: 60_000 });
    await expect(depois.getByRole("button", { name: /Suscribir/ }).first()).toBeVisible();
    await depois.context().clearCookies();
    const recuperar = await db.auth.admin.generateLink({ type: "recovery", email });
    if (recuperar.error) throw recuperar.error;
    await depois.goto(`/auth/confirm?type=recovery&token_hash=${recuperar.data.properties.hashed_token}`);
    await depois.getByRole("button", { name: "Continuar" }).click();
    await depois.waitForURL(/\/login\/reset$/, { timeout: 60_000 });
    await depois.locator("#password").fill(senha);
    await depois.locator("#password_confirm").fill(senha);
    await depois.locator('button[type="submit"]').click();
    await expect(depois.getByTestId("guia-completa")).toBeVisible({ timeout: 60_000 });
    await curiosa.close();
    // E o painel já não oferece o link: só a redefinição, para o e-mail da pessoa.
    await page.goto(`/admin/tenants/${org}`);
    await expect(page.getByRole("button", { name: "Enviar redefinição de senha" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Copiar link de acesso" })).toHaveCount(0);

    // A senha que ela criou abre a conta em outro aparelho.
    const pessoa = await ctx.newPage();
    pessoa.setDefaultTimeout(20_000);
    await pessoa.goto("/login");
    await pessoa.locator('input[type="email"]').fill(email);
    await pessoa.locator('input[type="password"]').fill(senha);
    await pessoa.locator('button[type="submit"]').first().click();
    await pessoa.waitForURL((url) => url.pathname.startsWith("/app"), { timeout: 60_000 });

    // ── 3. O fim do teste ───────────────────────────────────────────────────
    const assinatura = async (campos: Record<string, unknown>) => {
      const r = await db.from("cobranca_assinaturas").update(campos).eq("organization_id", org);
      if (r.error) throw r.error;
    };
    const aviso = pessoa.getByTestId("aviso-do-fim-do-teste");
    // Faltam 5 dias: a faixa do topo já diz, e nada abre na frente.
    await assinatura({ trial_ate: daquiA(5) });
    await pessoa.goto("/app/inbox");
    await expect(pessoa.getByText("Su prueba gratis termina en 5 días.")).toBeVisible();
    await expect(aviso).toHaveCount(0);

    await assinatura({ trial_ate: daquiA(2) });
    await pessoa.goto("/app/inbox");
    await expect(aviso).toContainText("Su prueba gratis termina en 2 días.");
    await pessoa.screenshot({ path: `${EVIDENCIA}/aviso-faltan-2-dias.png` });
    await aviso.getByRole("button", { name: "Más tarde" }).click();
    await expect(aviso).toHaveCount(0);
    await pessoa.reload();
    await expect(pessoa.getByText("Su prueba gratis termina en 2 días.")).toBeVisible();
    await expect(aviso, "fechado hoje, não volta na mesma sessão").toHaveCount(0);

    // Acabou: o que a rodada da cobrança grava ao passar o teste vencido para a régua.
    await assinatura({ trial_ate: daquiA(-1), estado: "em_atraso", vencida_desde: daquiA(-1) });
    await pessoa.goto("/app/inbox");
    await expect(aviso).toContainText("Su prueba gratis terminó");
    await pessoa.screenshot({ path: `${EVIDENCIA}/aviso-prueba-terminada.png` });
    await aviso.getByRole("link", { name: "Activar mi plan" }).click();
    await pessoa.waitForURL(/\/app\/settings\/billing/);
    await expect(aviso, "não tapa a tela do plano").toHaveCount(0);

    // Assinou nos últimos dias: a 1ª cobrança está agendada, não há o que pedir.
    await assinatura({ trial_ate: daquiA(1), estado: "trial", vencida_desde: null, assinaturas_vivas: 1 });
    await pessoa.goto("/app/inbox");
    await expect(pessoa.getByText("Su prueba gratis termina en las próximas 24 horas.")).toBeVisible();
    await expect(aviso).toHaveCount(0);

    // ── 4. Não assinou: a conta parada aparece na lista e, com a chave ligada, sai ──
    const usuario = nova.data.created_by as string;
    const parar = async (dias: number, avisadaHa: number | null) => {
      await assinatura({ trial_ate: daquiA(-dias - 2), estado: "em_atraso", vencida_desde: daquiA(-dias - 2), assinaturas_vivas: 0 });
      const { data } = await db.from("organizations").select("settings").eq("id", org).single();
      const settings = { ...(data?.settings as object), ajuda_do_teste: avisadaHa === null ? {} : { apagar: daquiA(-avisadaHa) } };
      const r = await db.from("organizations").update({ status: "suspended", suspended_kind: "cobranca", suspended_at: daquiA(-dias), settings }).eq("id", org);
      if (r.error) throw r.error;
      const banco = new pg.Client({ connectionString: credenciaisSupabaseDeTeste().dbUrl });
      await banco.connect();
      await banco.query("update auth.users set last_sign_in_at = now() - interval '60 days' where id = $1", [usuario]);
      await banco.end();
    };
    const verRegua = async () => {
      await page.goto("/admin/cobranca");
      await page.getByRole("tab", { name: "Régua" }).click();
    };
    const parada = page.getByRole("row").filter({ hasText: `Tienda ${sufixo}` });
    const interruptor = page.getByRole("switch", { name: "Apagar as contas de teste abandonadas" });
    const existe = async () => (await db.from("organizations").select("id").eq("id", org)).data?.length === 1;

    await parar(40, 8);
    await verRegua();
    await expect(interruptor, "nasce desligada").not.toBeChecked();
    await expect(page.getByRole("columnheader", { name: "Seria apagada em" })).toBeVisible();
    await expect(parada).toBeVisible();
    await page.screenshot({ path: `${EVIDENCIA}/contas-paradas-desligado.png`, fullPage: true });
    await rodarCronDaCobranca(request);
    expect(await existe(), "desligada, nada se apaga").toBe(true);

    await interruptor.click();
    await page.getByRole("button", { name: "Salvar recuperação" }).click();
    await expect(page.getByText("Recuperação salva.")).toBeVisible();
    // Sem o aviso dado, nem ligada apaga.
    await parar(40, null);
    await rodarCronDaCobranca(request);
    expect(await existe(), "sem aviso, nada se apaga").toBe(true);

    // Respondeu ao aviso e ninguém atendeu ainda: os 30 dias recomeçam.
    await parar(40, 8);
    const canalDaCasa = await inserir("channel_sessions", { organization_id: casa, waha_session_name: `casa-${sufixo}`, webhook_secret_encrypted: "\\x00", status: "STOPPED" });
    const conversaDaCasa = await inserir("conversations", { organization_id: casa, contact_id: contato, channel_session_id: canalDaCasa, last_inbound_at: daquiA(-1) });
    await rodarCronDaCobranca(request);
    expect(await existe(), "respondeu há um dia: não se apaga").toBe(true);
    const calou = await db.from("conversations").update({ last_inbound_at: null }).eq("id", conversaDaCasa);
    if (calou.error) throw calou.error;

    await parar(40, 8);
    await verRegua();
    await expect(page.getByRole("columnheader", { name: "Será apagada em" })).toBeVisible();
    await expect(parada).toBeVisible();
    await page.screenshot({ path: `${EVIDENCIA}/contas-paradas-ligado.png`, fullPage: true });
    await rodarCronDaCobranca(request);
    expect(await existe(), "avisada há 8 dias e parada há 40: sai").toBe(false);
    const login = await db.auth.admin.getUserById(usuario);
    expect(login.data.user, "o login que era só dela sai junto").toBeNull();
    pessoas.splice(pessoas.indexOf(usuario), 1);
    expect(await etapaDoNegocio(), "o negócio continua no funil de quem vende").toBeTruthy();
    await verRegua();
    await expect(page.getByText("Nenhuma conta de teste parada por enquanto.")).toBeVisible();
  } catch (e) {
    falhaDoCenario = e;
    throw e;
  } finally {
    await ctx.close();
    try {
      await restaurarChaves(foto);
      for (const id of orgs) {
        await db.from("cobranca_assinaturas").delete().eq("organization_id", id);
        const o = await db.from("organizations").delete().eq("id", id);
        if (o.error) throw o.error;
      }
      const p = await db.from("cobranca_planos").delete().eq("nome", PLANO);
      if (p.error) throw p.error;
      for (const id of pessoas) {
        await db.from("platform_admins").delete().eq("user_id", id);
        const u = await db.auth.admin.deleteUser(id);
        if (u.error) throw u.error;
      }
    } catch (e) {
      test.info().annotations.push({ type: "cleanup", description: `limpeza incompleta: ${e instanceof Error ? e.message : String(e)}` });
      if (!falhaDoCenario) throw e;
    }
  }
});
