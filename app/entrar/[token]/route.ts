/**
 * GET /entrar/<token> — o link do primeiro acesso no formato que cabe no botão de um
 * modelo de WhatsApp: ali só o fim da URL pode variar.
 *
 * Só encaminha para a tela com o botão "Continuar" (`/login/continuar`), a mesma do
 * link do e-mail. Abrir não gasta nada nem abre sessão: quem confere o token é o POST
 * de `/auth/confirm`, e um token torto termina lá em "link inválido".
 */
import { NextResponse, type NextRequest } from "next/server";

import { TIPO_DO_PRIMEIRO_ACESSO } from "@/lib/auth/primeiro-acesso";
import { env } from "@/lib/env";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const destino = new URL("/login/continuar", env.NEXT_PUBLIC_APP_URL);
  destino.searchParams.set("type", TIPO_DO_PRIMEIRO_ACESSO);
  destino.searchParams.set("token_hash", token);
  return NextResponse.redirect(destino);
}
