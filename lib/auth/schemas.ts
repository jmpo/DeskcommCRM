import { z } from "zod";

import { ehSenhaComum } from "./senhas-comuns";

/**
 * O MÍNIMO DA SENHA — o mesmo que o Supabase exige (6), e nada além dele.
 *
 * Vale para escolher a senha (cadastro, convite, redefinição) E para entrar. É
 * uma constante só de propósito: com 12 na escolha e 8 no texto da tela, a
 * pessoa via tudo verde e era recusada sem entender; e com 6 na escolha e 8 no
 * login, criaria a senha e ficaria trancada do lado de fora.
 */
export const MINIMO_DA_SENHA = 6;

export const MENSAGEM_DA_SENHA_CURTA = "Senha deve ter pelo menos 6 caracteres";

export const loginSchema = z.object({
  email: z.string().email("Email inválido"),
  password: z.string().min(MINIMO_DA_SENHA, MENSAGEM_DA_SENHA_CURTA),
});

export type LoginInput = z.infer<typeof loginSchema>;

/**
 * O nome da empresa, com a MESMA régua nos dois caminhos que o aceitam: o
 * cadastro e a recuperação do primeiro acesso. Enquanto a regra morava dentro
 * do `signupSchema`, a segunda teria de repeti-la — e duas cópias divergem na
 * primeira mudança.
 */
export const organizationNameSchema = z
  .string()
  .trim()
  .min(2, "Nome da empresa deve ter pelo menos 2 caracteres")
  .max(120, "Nome da empresa deve ter no máximo 120 caracteres");

/**
 * A régua da senha — UMA, usada por TODOS os caminhos em que alguém escolhe a
 * própria senha: definir a nova senha, criar conta (com ou sem convite) e a
 * senha provisória que a administração define para outra pessoa (#3876).
 *
 * Duas cópias divergiriam na primeira mudança: um caminho aceitaria a senha
 * que o outro recusa, e a pessoa só descobriria depois de enviar.
 *
 * O TETO DA SENHA É DE 72 BYTES — E É BYTES, NÃO CARACTERES.
 *
 * O bcrypt, que o GoTrue usa por baixo, só considera os primeiros 72 bytes da
 * senha e recusa o resto com "Password cannot be longer than 72 characters"
 * (`error_code: validation_failed`). Medido no GoTrue local: uma senha de 38
 * caracteres com acento (74 bytes) é recusada — o provedor conta bytes. Como
 * acento conta 2 bytes em UTF-8 e emoji conta 4, uma senha de 38 caracteres
 * pode estourar o limite que 72 letras ASCII não estouram — por isso a régua é
 * `TextEncoder`, e não `.max(72)`, que mede caracteres e deixaria o caso
 * multibyte passar até o erro genérico do provedor.
 *
 * `TextEncoder` em vez de `Buffer.byteLength` porque estes schemas também
 * rodam no navegador (são o resolver dos formulários) e `Buffer` não existe no
 * bundle do cliente.
 */
export const LIMITE_DA_SENHA_EM_BYTES = 72;

/**
 * A frase da TELA. Diz "caracteres" porque é o que a pessoa conta, e explica o
 * resto entre parênteses: a régua por baixo continua sendo bytes, e o limite
 * técnico aparece inteiro nos comentários e nos testes — quem lê o código não
 * fica com uma meia-verdade.
 */
export const SENHA_LONGA_DEMAIS =
  "A senha deve ter no máximo 72 caracteres (acentos e emojis contam mais de um)";

/**
 * A frase única para a senha que passa no tamanho, mas é uma
 * escolha previsível: está na lista local (`senhas-comuns.ts`), é o mesmo
 * caractere repetido, ou é uma sequência de teclado/alfabeto.
 */
export const MENSAGEM_DA_SENHA_COMUM = "Essa senha é comum demais; escolha outra";

/**
 * As sequências que aparecem de fato quando alguém "só empurra o dedo":
 * linhas de teclado (na ordem e ao contrário), alfabeto e dígitos.
 */
const SEQUENCIAS_OBVIAS = [
  "0123456789",
  "9876543210",
  "abcdefghijklmnopqrstuvwxyz",
  "zyxwvutsrqponmlkjihgfedcba",
  "qwertyuiop",
  "poiuytrewq",
  "asdfghjkl",
  "lkjhgfdsa",
  "zxcvbnm",
  "mnbvcxz",
  "qazwsxedc",
  "1qaz2wsx",
  "1q2w3e4r",
] as const;

function temUmUnicoCaractereRepetido(valor: string): boolean {
  const caracteres = Array.from(valor.trim());
  return caracteres.length > 0 && caracteres.every((caractere) => caractere === caracteres[0]);
}

/**
 * Só quando a senha INTEIRA é um pedaço da sequência ("234567", "qwertyui").
 * Recusar a sequência no meio de outra coisa barrava "panaderia12345678", que
 * não é comum — é a senha que a pessoa ia lembrar.
 */
function ehSoSequenciaObvia(valor: string): boolean {
  const normalizada = valor.toLowerCase().replace(/\s+/g, "");
  return normalizada.length > 0 && SEQUENCIAS_OBVIAS.some((sequencia) => sequencia.includes(normalizada));
}

/**
 * O refinamento da ESCOLHA de senha, depois do tamanho: recusa a senha comum,
 * a repetida e a sequência óbvia. Se a senha ainda não chega ao mínimo, sai
 * sem acrescentar nada — a mensagem de tamanho sozinha já explica o problema,
 * e duas frases para o mesmo campo só confundem.
 *
 * Lista local e comparação determinística: nenhuma rede no formulário nem no
 * teste. A consulta de senhas vazadas (HIBP) é outra fatia.
 */
function recusaSenhaFraca(valor: string, ctx: z.RefinementCtx): void {
  if (valor.length < MINIMO_DA_SENHA) return;
  if (ehSenhaComum(valor) || temUmUnicoCaractereRepetido(valor) || ehSoSequenciaObvia(valor)) {
    ctx.addIssue({ code: "custom", message: MENSAGEM_DA_SENHA_COMUM });
  }
}


function bytesDaSenha(valor: string): number {
  return new TextEncoder().encode(valor).byteLength;
}

/** O teto em bytes como refinamento avulso, para quem precisa SÓ do limite. */
function recusaAcimaDoTeto(valor: string, ctx: z.RefinementCtx): void {
  if (bytesDaSenha(valor) > LIMITE_DA_SENHA_EM_BYTES) {
    ctx.addIssue({ code: "custom", message: SENHA_LONGA_DEMAIS });
  }
}

/**
 * A senha do cadastro: mínimo de `MINIMO_DA_SENHA`, a recusa da
 * senha comum (`recusaSenhaFraca`) e o teto que o bcrypt impõe. Sem o teto, uma senha de 80 caracteres passava no formulário e
 * a tela dizia "Não foi possível criar a conta. Tente novamente." — sem dizer
 * que o problema era o tamanho (issue #4313; o GoTrue recusa com 400).
 */
const senhaDoCadastroSchema = z
  .string()
  .min(MINIMO_DA_SENHA, MENSAGEM_DA_SENHA_CURTA)
  .superRefine(recusaSenhaFraca)
  .superRefine(recusaAcimaDoTeto);

export const signupSchema = z
  .object({
    org_name: organizationNameSchema,
    cobranca_plan_id: z.string().uuid().optional(),
    continuar_pagamento: z.boolean().optional(),
    email: z.string().email("Email inválido"),
    password: senhaDoCadastroSchema,
    password_confirm: z.string(),
  })
  .refine((v) => v.password === v.password_confirm, {
    path: ["password_confirm"],
    message: "As senhas não coincidem",
  });

export type SignupInput = z.infer<typeof signupSchema>;

/**
 * Signup de quem foi CONVIDADO: a empresa já existe, então pedir o nome dela
 * seria pedir para a pessoa batizar a organização de outra gente.
 *
 * É um schema à parte, e não `org_name` opcional no de cima, de propósito: o
 * caminho normal continua exigindo o nome, com a mesma mensagem, e nada no
 * fluxo de quem abre a própria empresa afrouxa por causa deste.
 */
export const signupComConviteSchema = z
  .object({
    /**
     * QUEM ENTRA POR CONVITE NUNCA TINHA ONDE DIZER O PRÓPRIO NOME.
     *
     * O dono da instalação preenche o nome no onboarding; quem é convidado pula
     * o onboarding inteiro e ficava sem nome para sempre. Medido em produção em
     * 2026-09-10: no diálogo de transferir conversa, o colega aparecia como
     * "Atendente 528ebd09" — um pedaço do identificador interno, para a equipe
     * toda, indefinidamente.
     *
     * É o campo de UMA linha que fecha isso na origem, em vez de cada tela
     * inventar o próprio remendo para a ausência.
     */
    full_name: z.string().trim().min(2, "Informe seu nome").max(120),
    email: z.string().email("Email inválido"),
    password: senhaDoCadastroSchema,
    password_confirm: z.string(),
  })
  .refine((v) => v.password === v.password_confirm, {
    path: ["password_confirm"],
    message: "As senhas não coincidem",
  });

export type SignupComConviteInput = z.infer<typeof signupComConviteSchema>;

export const forgotPasswordSchema = z.object({
  email: z.string().email("Email inválido"),
});

export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

/**
 * A senha de quem redefine ou recebe uma provisória (#3876): tamanho, lista de
 * senhas comuns e teto. Não pede letra, número nem símbolo — o Supabase também
 * não pede, e cada exigência a mais era gente parada na criação da conta.
 */
export const senhaForteSchema = z
  .string()
  .min(MINIMO_DA_SENHA, MENSAGEM_DA_SENHA_CURTA)
  .superRefine(recusaSenhaFraca)
  .superRefine(recusaAcimaDoTeto);

export const resetPasswordSchema = z
  .object({
    password: senhaForteSchema,
    password_confirm: z.string(),
    // Código TOTP: só exigido quando a conta tem MFA (a sessão de recovery é
    // AAL1 e o GoTrue pede AAL2 para trocar a senha). Opcional no schema; a
    // action decide se é obrigatório.
    mfa_code: z.string().optional(),
  })
  .refine((v) => v.password === v.password_confirm, {
    path: ["password_confirm"],
    message: "As senhas não coincidem",
  });

export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
