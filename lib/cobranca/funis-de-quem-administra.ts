import type { SupabaseClient } from "@supabase/supabase-js";

export interface FunilOferecido {
  id: string;
  nome: string;
  empresa: string;
}

/** Os funis das empresas em que a pessoa é administradora — nunca os de um cliente da instalação. */
export async function funisDeQuemAdministra(admin: SupabaseClient, userId: string): Promise<FunilOferecido[]> {
  const { data: vinculos, error } = await admin
    .from("user_organizations")
    .select("organization_id")
    .eq("user_id", userId)
    .eq("role", "admin")
    .eq("provisional_until_handover", false)
    .is("revoked_at", null);
  if (error) throw new Error(`funis: vínculos ilegíveis (${error.code ?? "sem_codigo"})`);
  const orgs = ((vinculos ?? []) as { organization_id: string }[]).map((v) => v.organization_id);
  if (orgs.length === 0) return [];
  const { data: funis, error: erroDosFunis } = await admin
    .from("crm_pipelines")
    .select("id, name, organizations!inner(display_name)")
    .in("organization_id", orgs)
    .eq("is_archived", false)
    .order("name");
  if (erroDosFunis) throw new Error(`funis ilegíveis (${erroDosFunis.code ?? "sem_codigo"})`);
  return ((funis ?? []) as unknown as { id: string; name: string; organizations: { display_name: string } }[]).map((f) => ({
    id: f.id,
    nome: f.name,
    empresa: f.organizations.display_name,
  }));
}
