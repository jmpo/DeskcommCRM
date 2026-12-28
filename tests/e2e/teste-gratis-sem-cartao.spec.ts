/**
 * E2E — Teste grátis pelo site do revendedor, sem cartão (fork, migration 9997).
 *
 *   1. o dono põe no plano um teto de IA menor para quem está em teste e o usa no cadastro;
 *   2. o formulário do site (um servidor, com o segredo da instalação) pede a conta; a
 *      pessoa cria a senha pelo botão da página de obrigado e cai no assistente, sem
 *      passar pelo e-mail nem pagar nada; o negócio dela anda no funil do dono;
 *   2a. chega ao último dia sem ter conectado o WhatsApp e ganha mais dias, uma vez só;
 *   2b. no celular, o primeiro passo já traz o nome, o ramo e o país do formulário, e o do telefone já traz o número;
 *      ela lê o treino que a IA escreveu com o que ela contou, vê o atendente responder ANTES de conectar o WhatsApp, conecta com um
 *      código, tem a ajuda à mão em todo passo e liga o atendente no fim, sem sair do assistente;
 *   3. nos 3 últimos dias e depois do fim, o convite para assinar abre na tela, fecha
 *      com um toque e não tapa a tela do plano; quem assina deixa de vê-lo.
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
import { seguirLinkDeAcesso } from "./helpers/auth";
import { cifrarComoOProduto } from "./helpers/credencial-de-ia";
import { assinaturaDe, criarPessoa, db, entrar, fotografarChaves, inserir, restaurarChaves, rodarCronDaCobranca, senha, type FotoDasChaves } from "./helpers/cobranca";

const sufixo = randomUUID().slice(0, 8);
const EVIDENCIA = "evidence/teste-gratis-sem-cartao";
const PLANO = `Básico teste ${sufixo}`;
const daquiA = (dias: number) => new Date(Date.now() + dias * 86_400_000 - 3_600_000).toISOString();

test("[P0] o formulário do site cria a conta em teste, sem cartão, e o sistema convida a assinar no fim", async ({ page, browser, request }) => {
  test.setTimeout(300_000);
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
    expect(await passoNoNegocio()).toBe("Criar a senha e entrar");

    // O botão da página de obrigado: o link que a rota devolveu, sem passar pelo e-mail.
    const link = corpo.data.access_link ?? "";
    expect(link).toContain("/auth/confirm?type=primeiro_acesso&token_hash=");

    // "Não me chegou o e-mail": quem administra copia o link na ficha da empresa e manda por onde a pessoa responde.
    await page.goto(`/admin/tenants/${org}`);
    const inicio = page.getByRole("region", { name: "Onde o cliente parou" });
    await expect(inicio.getByText("Criar a senha e entrar")).toBeVisible();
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

    const pessoa = await ctx.newPage();
    pessoa.setDefaultTimeout(20_000);
    // O mesmo token no endereço curto, o do botão do WhatsApp.
    const noBotao = (url: string) => url.replace("/auth/confirm?type=primeiro_acesso&token_hash=", "/entrar/");
    await seguirLinkDeAcesso(pessoa, noBotao(linkDoPainel));
    await expect(pessoa).toHaveURL(/\/login\/reset/);
    await pessoa.locator("#password").fill(senha);
    await pessoa.locator("#password_confirm").fill(senha);
    await pessoa.locator('button[type="submit"]').click();
    // A primeira senha entra direto: nada de digitar tudo de novo no login.
    await pessoa.waitForURL(/\/onboarding\//, { timeout: 60_000 });
    await expect(pessoa.getByRole("heading").first()).toBeVisible();
    await pessoa.screenshot({ path: `${EVIDENCIA}/assistente-de-inicio.png`, fullPage: true });
    await rodarCronDaCobranca(request);
    expect(await etapaDoNegocio(), "entrou: o negócio anda sozinho no funil do dono").toBe(entrou);
    expect(await passoNoNegocio()).toBe("Contar o que o negócio faz");
    // O link antigo não abre mais a conta de quem já tem senha.
    const curiosa = await browser.newContext({ locale: "es-CO" });
    curiosa.on("page", esperarARevelacaoNasCargas);
    const depois = await curiosa.newPage();
    await seguirLinkDeAcesso(depois, link);
    await expect(depois).toHaveURL(/\/login\?acesso=ja_criado$/);
    await expect(depois.getByRole("status")).toBeVisible();
    await depois.screenshot({ path: `${EVIDENCIA}/link-velho-ja-criou-a-senha.png` });
    await curiosa.close();
    // E o painel já não oferece o link: só a redefinição, para o e-mail da pessoa.
    await page.goto(`/admin/tenants/${org}`);
    await expect(page.getByRole("button", { name: "Enviar redefinição de senha" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Copiar link de acesso" })).toHaveCount(0);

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
    const celular = await browser.newContext({
      storageState: await ctx.storageState(), locale: "es-CO", timezoneId: "America/Bogota",
      viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    });
    celular.on("page", esperarARevelacaoNasCargas);
    const cel = await celular.newPage();
    cel.setDefaultTimeout(30_000);
    const foto = (nome: string) => cel.screenshot({ path: `${EVIDENCIA}/cel-${nome}.png`, fullPage: true });
    const ajuda = cel.getByTestId("ajuda-pelo-whatsapp");

    const instrucoes = "- Pregunta qué prenda busca, la talla y el color\n- Muestra las opciones disponibles y lleva la conversación al pedido\n- Pasa la conversación a una persona si piden un cambio";
    const nasceu = await db.from("organizations").select("onboarding_state").eq("id", org).single();
    if (nasceu.error) throw nasceu.error;
    expect(nasceu.data.onboarding_state, "o que o formulário já perguntou nasce com a conta").toEqual({ cadastro: { ramo: "Comercio / Retail", telefone: "+573001112233" } });
    const semear = await db.from("organizations").update({ onboarding_state: { ...(nasceu.data.onboarding_state as object), treino: { do_que: "Tienda de ropa por WhatsApp", instrucoes, perguntas: [{ rotulo: "Horario", pergunta: "¿En qué horario atiende?" }, { rotulo: "Entrega", pergunta: "¿Hace entregas? ¿A qué zonas?" }] } } } as never).eq("id", org);
    if (semear.error) throw semear.error;
    await cel.goto("/onboarding");
    await cel.waitForURL(/\/onboarding\/welcome/);
    // O nome, o ramo e o país vieram do formulário: a tela os mostra e faz UMA pergunta.
    const doCadastro = cel.getByTestId("do-seu-cadastro");
    for (const dado of [`Tienda ${sufixo}`, "Comercio / Retail", "Colombia"]) await expect(doCadastro.getByText(dado, { exact: true })).toBeVisible();
    await expect(cel.locator("#display_name")).toBeHidden();
    await expect(cel.locator("#timezone")).toBeHidden();
    await expect(cel.locator('input[type="checkbox"]')).toBeHidden();
    const continuar = cel.getByRole("button", { name: "Continuar" });
    await expect(continuar).toBeEnabled();
    await foto("0-su-negocio-con-los-datos-del-registro");
    // Quem se enganou no formulário corrige aqui mesmo.
    await cel.getByRole("button", { name: "Cambiar", exact: true }).click();
    await expect(cel.locator("#display_name")).toHaveValue(`Tienda ${sufixo}`);
    await expect(cel.locator("#timezone")).toContainText("Colombia");
    await cel.reload();
    await expect(doCadastro).toBeVisible();
    await cel.locator("#o_que_faz").fill("Tienda de ropa por WhatsApp");
    await continuar.click();

    // Treinar e ver responder vêm antes do telefone.
    await cel.waitForURL(/\/onboarding\/setup-ai/, { timeout: 60_000 });
    await expect(cel.getByLabel("Así va a atender")).toHaveValue(instrucoes);
    await cel.getByLabel("¿En qué horario atiende?").fill("Lunes a sábado, de 9 a 18");
    await cel.locator("#name").fill("Lucía");
    await foto("0-entrenar");
    await cel.getByRole("button", { name: "Crear y continuar" }).click();
    await cel.waitForURL(/\/onboarding\/testar/, { timeout: 60_000 });
    await cel.getByRole("button", { name: "Enviar mensaje", exact: true }).click();
    await expect(cel.getByText(/respondió/)).toBeVisible({ timeout: 90_000 });
    await foto("1-ver-responder-antes-de-conectar");
    await cel.getByRole("button", { name: "Continuar" }).click();

    await cel.waitForURL(/\/onboarding\/connect-whatsapp/, { timeout: 60_000 });
    await expect(cel.locator('[data-testid^="forma-"]').first()).toHaveAttribute("data-testid", "forma-qr");
    const conversa = new URL((await ajuda.getAttribute("href")) ?? "");
    expect(conversa.origin + conversa.pathname).toBe("https://wa.me/595974000111");
    expect(conversa.searchParams.get("text")).toContain(`(Tienda ${sufixo})`);
    await foto("2-como-conectar");

    // Do outro lado, quem oferece o teste vê onde ela está e o que já contou.
    await page.goto(`/admin/tenants/${org}`);
    await expect(inicio.getByText("Conectar o WhatsApp")).toBeVisible();
    await expect(passo("Seu negócio").getByText("Tienda de ropa por WhatsApp", { exact: true })).toBeVisible();
    const treinar = passo("Atendente de IA");
    await expect(treinar.getByText("Lucía", { exact: true })).toBeVisible();
    await expect(treinar.getByText("Lunes a sábado, de 9 a 18", { exact: true })).toBeVisible();
    await expect(treinar.getByText("Pregunta qué prenda busca")).toBeVisible();
    await inicio.screenshot({ path: `${EVIDENCIA}/painel-onde-o-cliente-parou.png` });
    await page.goto(`/admin/tenants?q=${sufixo}`);
    await expect(page.getByRole("row", { name: new RegExp(`Tienda ${sufixo}`) })).toContainText("Falta: Conectar o WhatsApp");
    await page.screenshot({ path: `${EVIDENCIA}/painel-lista-com-o-passo.png` });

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
    await cel.getByTestId("forma-qr").locator("input").click();
    // No próprio celular abre no código: ninguém escaneia a própria tela.
    // O número já veio do formulário: é só pedir o código.
    await expect(cel.getByLabel("Teléfono con código de país y área")).toHaveValue("+573001112233");
    await cel.getByRole("button", { name: "Generar código" }).click();
    await expect(cel.getByText("ABCD-1234")).toBeVisible();
    await foto("3-codigo-en-el-celular");
    const ligado = await db.from("channel_sessions").update({ status: "WORKING" }).eq("id", canalId);
    if (ligado.error) throw ligado.error;
    conectado = true;

    await cel.waitForURL(/\/onboarding\/funil/, { timeout: 60_000 });
    await cel.getByRole("button", { name: "Omitir por ahora" }).click();
    await cel.waitForURL(/\/onboarding\/invite-team/, { timeout: 60_000 });
    await cel.getByRole("button", { name: "Omitir por ahora" }).click();
    await cel.waitForURL(/\/onboarding\/done/, { timeout: 60_000 });

    // O último toque, sem sair do assistente: testar com outro celular e ligar para todos.
    const ultimoToque = cel.getByTestId("ligar-atendente");
    await expect(ultimoToque).toBeVisible();
    await expect(cel.getByText("¡Todo listo!"), "ainda não responde a ninguém").toHaveCount(0);
    await expect(ultimoToque.locator("input")).toHaveAttribute("placeholder", /^\+57 /);
    await foto("4-falta-un-toque");
    await ultimoToque.getByLabel("Probar primero con otro celular").fill("+57 301 444 5566");
    await ultimoToque.getByRole("button", { name: "Autorizar este número" }).click();
    await expect(ultimoToque.getByRole("link", { name: "Abrir la conversación" })).toHaveAttribute("href", "https://wa.me/573001112233");
    const acesso = async () => (await db.from("channel_sessions").select("metadata").eq("id", canalId).single()).data?.metadata as Record<string, unknown>;
    expect(await acesso()).toMatchObject({ ai_gate_mode: "pre_go_live" });
    await ultimoToque.getByRole("button", { name: "Encenderlo para todos mis clientes" }).click();
    await cel.getByRole("button", { name: "Sí, encenderlo" }).click();
    await expect(ultimoToque).toHaveCount(0);
    await expect(cel.getByText("¡Todo listo!")).toBeVisible();
    expect((await acesso()).ai_gate_mode, "o número saiu do modo de teste").not.toBe("pre_go_live");
    // "Empezar a usar" fica antes das explicações: no celular, embaixo delas, ninguém o via.
    const comecar = cel.getByRole("button", { name: "Empezar a usar" });
    const pecas = cel.getByText("Qué más hay aquí");
    expect((await comecar.boundingBox())!.y).toBeLessThan((await pecas.boundingBox())!.y);
    await foto("5-empezar-a-usar");
    await comecar.click();
    await cel.waitForURL(/\/app\/primeiros-passos/, { timeout: 60_000 });
    await expect(cel.getByRole("heading").first()).toBeVisible();
    await foto("6-primeros-pasos");
    await celular.close();
    expect((await db.from("organizations").select("onboarded_at").eq("id", org).single()).data?.onboarded_at, "a empresa saiu do assistente").not.toBeNull();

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
