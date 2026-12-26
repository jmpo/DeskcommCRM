import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ env: { INTERNAL_SECRET: "s".repeat(40), NEXT_PUBLIC_APP_URL: "https://app.exemplo.com" } }));

import { tokenDoPrimeiroAcesso } from "@/lib/auth/primeiro-acesso";
import { isPublicPath } from "@/lib/auth/public-paths";

import { GET } from "./route";

const TOKEN = tokenDoPrimeiroAcesso("11111111-1111-4111-8111-111111111111");

describe("GET /entrar/<token>", () => {
  it("leva à tela do botão, no endereço público, sem gastar nada", async () => {
    const res = await GET(new NextRequest(`http://0.0.0.0:3000/entrar/${TOKEN}`), { params: Promise.resolve({ token: TOKEN }) });
    const destino = new URL(res.headers.get("location")!);
    expect(destino.origin + destino.pathname).toBe("https://app.exemplo.com/login/continuar");
    expect(Object.fromEntries(destino.searchParams)).toEqual({ type: "primeiro_acesso", token_hash: TOKEN });
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("⭐ quem toca ainda não tem sessão: o proxy deixa passar o token, e só o token", () => {
    expect(isPublicPath(`/entrar/${TOKEN}`)).toBe(true);
    for (const p of ["/entrar", "/entrar/", "/entrar/admin", `/entrar/${TOKEN}/mais`]) expect(isPublicPath(p)).toBe(false);
  });
});
