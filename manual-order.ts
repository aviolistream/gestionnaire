// ============================================================
// AvioliStream — manual-order
// Traite une commande saisie manuellement depuis le gestionnaire
// (pas de paiement FedaPay associé). Réutilise exactement la même
// logique d'attribution de profil que le webhook automatique.
// ============================================================

import { createClient } from "npm:@supabase/supabase-js@2";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);
const BRAND = "AvioliStream";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...CORS_HEADERS },
  });
}

function generatePin(platform: string): string {
  const digits = platform === "Prime Video" ? 5 : 4;
  const min = 10 ** (digits - 1);
  const max = 10 ** digits - 1;
  return String(Math.floor(min + Math.random() * (max - min + 1)));
}
function shortId(): string {
  return Math.random().toString(36).slice(2, 9);
}
function isFilled(v: string | null | undefined): boolean {
  return !!v && v.trim() !== "";
}
function parseDurationDays(duration: string): number {
  const match = duration.match(/(\d+)/);
  const n = match ? parseInt(match[1], 10) : 1;
  if (/an/i.test(duration)) return n * 365;
  return n * 30;
}
function platformLabel(rawPlatform: string): string {
  const p = rawPlatform.toLowerCase();
  if (p.includes("netflix")) return "Netflix";
  if (p.includes("prime")) return "Prime Video";
  return rawPlatform;
}
function planCapacity(service: string): number {
  return /standard/i.test(service) ? 2 : 1;
}
function displayServiceName(service: string): string {
  return service.replace(/4K\s*UHD/i, "").replace(/\s+/g, " ").trim();
}
function profileDisplayLabel(capacity: number, profileIndex: number, clientName: string): string {
  return capacity === 1 ? clientName : `Invité ${profileIndex}`;
}

function findSlot(profiles: any[], capacity: number) {
  if (capacity === 2) {
    for (let idx = 0; idx < profiles.length; idx++) {
      const slot = profiles[idx];
      const primaryActive = isFilled(slot.clientName);
      const secondaryFree = !isFilled(slot.clientName2);
      if (slot.capacity === 2 && primaryActive && secondaryFree) return { idx, role: "secondary" as const };
    }
  }
  for (let idx = 0; idx < profiles.length; idx++) {
    const slot = profiles[idx];
    if (isFilled(slot.clientName)) continue;
    const secondaryActive = isFilled(slot.clientName2);
    if (capacity === 1 && secondaryActive) continue;
    return { idx, role: "primary" as const };
  }
  return null;
}

function findRenewalSlot(accounts: any[], wantedPlatform: string, phone: string, customerName: string) {
  const normalizedName = customerName.trim().toLowerCase();
  for (const account of accounts) {
    if (account.brand !== BRAND) continue;
    if (account.platform !== wantedPlatform) continue;
    for (let idx = 0; idx < account.profiles.length; idx++) {
      const slot = account.profiles[idx];
      if (isFilled(phone) && isFilled(slot.phone) && slot.phone === phone) return { account, idx, role: "primary" as const };
      if (isFilled(phone) && isFilled(slot.phone2) && slot.phone2 === phone) return { account, idx, role: "secondary" as const };
      if (!isFilled(slot.phone) && isFilled(slot.clientName) && slot.clientName.trim().toLowerCase() === normalizedName) return { account, idx, role: "primary" as const };
      if (!isFilled(slot.phone2) && isFilled(slot.clientName2) && slot.clientName2.trim().toLowerCase() === normalizedName) return { account, idx, role: "secondary" as const };
    }
  }
  return null;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  let body: any;
  try {
    body = await req.json();
  } catch {
    return json({ error: "JSON invalide" }, 400);
  }

  const { customer_name, customer_phone, platform: rawPlatform, service, duration, price, account_label } = body;
  if (!customer_name || !customer_phone || !rawPlatform || !service || !duration || !price) {
    return json({ error: "Champs manquants" }, 400);
  }

  const wantedPlatform = platformLabel(String(rawPlatform));
  const capacity = planCapacity(String(service));
  const durationDays = parseDurationDays(String(duration));
  const now = new Date();
  const reference = `MANUEL-${Date.now()}`;

  await supabase.from("orders").insert({
    reference,
    items: [{ service, platform: String(rawPlatform).toLowerCase(), duration, profiles: 1, price }],
    total: price,
    customer_name,
    customer_phone,
    customer_email: null,
    status: "payee",
    fedapay_transaction_id: "manuel",
  });

  const { data: accountsRow } = await supabase.from("kv_store").select("value").eq("key", "gs_accounts").single();
  const { data: ordersRow } = await supabase.from("kv_store").select("value").eq("key", "gs_orders").single();
  const accounts = accountsRow?.value as any[] || [];
  const gsOrders = ordersRow?.value || [];

  let assignment: any = null;
  let isRenewal = false;

  const renewal = findRenewalSlot(accounts, wantedPlatform, customer_phone, customer_name);
  if (renewal) {
    const { account, idx, role } = renewal;
    const slot = account.profiles[idx];
    const currentExpiry = role === "primary" ? slot.expiry : slot.expiry2;
    const base = currentExpiry && new Date(currentExpiry) > now ? new Date(currentExpiry) : now;
    const newExpiry = new Date(base.getTime() + durationDays * 86400000).toISOString();
    const pin = slot.pin ?? generatePin(account.platform);
    slot.pin = pin;
    if (role === "primary") { slot.expiry = newExpiry; if (!isFilled(slot.phone)) slot.phone = customer_phone; }
    else { slot.expiry2 = newExpiry; if (!isFilled(slot.phone2)) slot.phone2 = customer_phone; }
    isRenewal = true;
    assignment = { accountLabel: account.label, accountEmail: account.email ?? null, accountPassword: account.password ?? null, platform: account.platform, profileIndex: idx + 1, role, pin, expiry: newExpiry, service, capacity };
    gsOrders.unshift({ id: shortId(), brand: BRAND, phone: customer_phone, expiry: newExpiry, platform: account.platform, accountLabel: account.label, profileIndex: idx + 1, role, pin, service, renewal: true, client: customer_name, orderReference: reference });
  } else {
    for (const account of accounts) {
      if (account.brand !== BRAND || account.platform !== wantedPlatform) continue;
      if (account_label && account.label !== account_label) continue;
      const found = findSlot(account.profiles, capacity);
      if (!found) continue;
      const slot = account.profiles[found.idx];
      const expiry = new Date(now.getTime() + durationDays * 86400000).toISOString();
      let pin: string;
      if (found.role === "secondary") {
        pin = slot.pin ?? generatePin(account.platform);
        slot.pin = pin;
        slot.clientName2 = customer_name;
        slot.phone2 = customer_phone;
        slot.expiry2 = expiry;
      } else {
        const secondaryStillActive = isFilled(slot.clientName2);
        pin = secondaryStillActive && slot.pin ? slot.pin : generatePin(account.platform);
        slot.pin = pin;
        slot.clientName = customer_name;
        slot.phone = customer_phone;
        slot.expiry = expiry;
        slot.capacity = capacity;
        if (!secondaryStillActive) { slot.clientName2 = null; slot.phone2 = null; slot.expiry2 = null; }
      }
      assignment = { accountLabel: account.label, accountEmail: account.email ?? null, accountPassword: account.password ?? null, platform: account.platform, profileIndex: found.idx + 1, role: found.role, pin, expiry, service, capacity };
      gsOrders.unshift({ id: shortId(), brand: BRAND, phone: customer_phone, expiry, platform: account.platform, accountLabel: account.label, profileIndex: found.idx + 1, role: found.role, pin, service, client: customer_name, orderReference: reference });
      break;
    }
  }

  if (!assignment) {
    return json({ error: `Aucun profil ${wantedPlatform} disponible` }, 409);
  }

  await supabase.from("kv_store").update({ value: accounts, updated_at: now.toISOString() }).eq("key", "gs_accounts");
  await supabase.from("kv_store").update({ value: gsOrders, updated_at: now.toISOString() }).eq("key", "gs_orders");

  const dateStr = new Date(assignment.expiry).toLocaleDateString("fr-FR", { day: "numeric", month: "long" });
  const profileLabel = profileDisplayLabel(assignment.capacity, assignment.profileIndex, customer_name);
  let block: string[];
  if (isRenewal) {
    block = [
      `🎉 Votre abonnement ${displayServiceName(service)} a bien été renouvelé !`,
      `👤 Profil : ${profileLabel}`,
      `🔢 PIN : ${assignment.pin} (inchangé)`,
      `📅 Nouvelle date d'expiration : ${dateStr}`,
    ];
  } else if (assignment.platform === "Prime Video") {
    block = [
      `ℹ️ Vos accès ${displayServiceName(service)}`,
      `📧 Login : ${assignment.accountEmail ?? "—"}`,
      `🔐Mot de passe : ${assignment.accountPassword ?? "—"}`,
      `👤 Profil : ${profileLabel}`,
      `🔢 PIN : ${assignment.pin}`,
      `📅 Expire le : ${dateStr}`,
    ];
  } else {
    block = [
      `🔐 Vos accès ${displayServiceName(service)}`,
      `📧 Login : ${assignment.accountEmail ?? "—"}`,
      `ℹ️ Cliquez sur "code d'identification" pour recevoir votre code`,
      `👤 Profil : ${profileLabel}`,
      `🔢 PIN : ${assignment.pin}`,
      `📅 Expire le : ${dateStr}`,
    ];
  }
  const waMessage = isRenewal
    ? `Bonjour ${customer_name} 👋\n\n${block.join("\n")}\n\nMerci de votre fidélité 🙏\nL'équipe AvioliStream ✨`
    : `Bonjour ${customer_name} 👋 Merci pour votre achat chez AvioliStream ! 🎬\n\n${block.join("\n")}\n\n⚠️ Compte non partageable — tout partage ou modification entraîne la fin de la souscription sans remboursement.\n\nBon streaming à vous 🙏\nL'équipe AvioliStream ✨`;

  return json({ ok: true, isRenewal, assignment, profileLabel, waMessage, reference });
});
