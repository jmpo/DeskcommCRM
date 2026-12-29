/** Onde quem administra assiste ao que uma empresa fez: o serviço guarda a gravação pelo `id` dela. */
export function enderecoDasGravacoes(host: string, organizationId: string): string {
  return `${host.trim().replace(/\/+$/, "").replace(".i.posthog.com", ".posthog.com")}/person/${encodeURIComponent(organizationId)}`;
}
