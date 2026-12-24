import type { DeliveryAddress } from "@mesaflow/shared";

/** (11) 98888-7777 enquanto a pessoa digita. */
export function mascaraTelefone(texto: string) {
  const d = texto.replace(/\D/g, "").slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : "";
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

export function linkWhatsapp(numero: string, texto?: string) {
  const d = numero.replace(/\D/g, "");
  // DDD + número tem 10 ou 11 dígitos (o DDD 55 existe, no RS); com mais que isso já veio com o país.
  const comPais = d.length <= 11 ? `55${d}` : d;
  return `https://wa.me/${comPais}${texto ? `?text=${encodeURIComponent(texto)}` : ""}`;
}

/** Abre um endereço no Google Maps. Sem complemento nem referência, que atrapalham a busca. */
export function linkMapa(lugar: string | DeliveryAddress) {
  const texto = typeof lugar === "string" ? lugar : `${lugar.street}, ${lugar.number}, ${lugar.district}, ${lugar.city}/${lugar.state}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(texto)}`;
}
