import { getWahaClient } from "@/lib/waha/client";

/** Esta instalação liga o WhatsApp que a pessoa já usa (QR ou código)? A tela pergunta a capacidade, nunca o provedor. */
export function peloCelularDisponivel(): boolean {
  return getWahaClient() !== null;
}
