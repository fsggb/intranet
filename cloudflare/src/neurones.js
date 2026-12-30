// Budget gratuit de Workers AI (dictée vocale) : compté dans la base, partagé par tous les usages.
import { jourUtc } from "./noyau/base.js";
import { tables } from "./noyau/tables.js";

// Tarifs Workers AI en Neurons par minute d'audio : partagés par la dictée de tous (chatgdb.js, /dictee) et le
// laboratoire de l'administrateur (laboratoire.js, /ia/dictee et /ia/voix) — une seule valeur à tenir à jour.
export const NEURONS_PAR_MINUTE = { dictee: 46.6, voix: 18.6 };

// Budget gratuit Workers AI (10 000 Neurons/jour pour tout le compte, remise à zéro à 00 h UTC) : compté dans D1
// (table neurons), partagé par le laboratoire de l'administrateur (/ia/*) et la dictée de tous (/dictee).
export async function neuronsJour(env) {
  await tables(env, "neurons");
  const r = await env.DB.prepare("SELECT n, appels FROM neurons WHERE jour = ?").bind(jourUtc()).first();
  return { jour: jourUtc(), utilises: Math.round((r && r.n || 0) * 10) / 10, appels: r ? r.appels : 0, budget: +env.NEURONS_JOUR || 10000, coupure: 0.8 };
}
export async function neuronsAjouter(env, n) {
  await env.DB.prepare("INSERT INTO neurons (jour, n, appels) VALUES (?, ?, 1) ON CONFLICT(jour) DO UPDATE SET n = n + excluded.n, appels = appels + 1").bind(jourUtc(), n).run();
}
