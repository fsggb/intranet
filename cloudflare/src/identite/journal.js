// Journal des actions de l'administration et des partages.
import { tables } from "../noyau/tables.js";

// Journal des actions de l'administration et des partages (qui, quoi, avant/après) : consultable dans Administration > Historique.
export async function journaliserAction(env, email, type, detail) {
  try {
    await tables(env, "actions");
    await env.DB.prepare("INSERT INTO actions (ts, email, type, detail) VALUES (?1, ?2, ?3, ?4)").bind(Date.now(), email, type, JSON.stringify(detail).slice(0, 1500)).run();
    await env.DB.prepare("DELETE FROM actions WHERE id < (SELECT MAX(id) - 5000 FROM actions)").run();
  } catch { /* le journal ne doit jamais empêcher l'action */ }
}
