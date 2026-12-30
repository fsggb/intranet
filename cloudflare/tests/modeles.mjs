// Choix de la dernière version de Claude : liste des modèles, repli, réflexions écartées. Aucun appel réel.
import assert from "node:assert/strict";
import { envoyerClaude, modelesProposes } from "../src/chatgdb.js";
const env = { ANTHROPIC_KEY: "inventée" }, envois = []; let repondre = () => new Response("{}"), liste = null;
globalThis.fetch = async (a, o = {}) => {
  if (/\/v1\/models/.test(a)) return liste ? Response.json({ data: liste }) : new Response("", { status: 500 });
  const c = JSON.parse(o.body); envois.push({ ...c, beta: o.headers["anthropic-beta"] }); return repondre(c);
};
const refus = t => new Response(JSON.stringify({ error: { message: t } }), { status: 400 });
const demander = async (model, plus) => { envois.length = 0; const corps = { model, ...plus }, r = await envoyerClaude(env, "x", corps); return [r.status, corps.model]; };
// Liste indisponible : versions sûres
assert.deepEqual((await modelesProposes(env, true)).map(m => m.nom), ["Haiku 5.5", "Sonnet 5.5", "Opus 5.5"]);
assert.deepEqual(await demander("claude-sonnet-5-5"), [200, "claude-sonnet-5-5"]);
// Numéro le plus grand, quel que soit l'ordre ; instantanés datés et variantes ignorés
liste = ["claude-sonnet-5-5", "claude-sonnet-5-10", "claude-sonnet-5-9", "claude-sonnet-4-20250514", "claude-haiku-6", "claude-haiku-5-5", "claude-opus-5-6", "claude-opus-7-1-fast"].map(id => ({ id, display_name: "Claude " + id }));
assert.deepEqual((await modelesProposes(env, true)).map(m => m.id), ["claude-haiku-6", "claude-sonnet-5-10", "claude-opus-5-6"]);
assert.deepEqual((await modelesProposes(env, false)).map(m => m.famille), ["haiku", "sonnet"]);
assert.deepEqual(await demander("claude-sonnet-5-5"), [200, "claude-sonnet-5-10"]);
// Début de conversation modifié : même version, réflexions écartées
repondre = c => c.thinking && c.thinking.block_binding ? new Response("{}") : refus("The block is bound to a different conversation.");
assert.deepEqual(await demander("claude-sonnet-5-5", { thinking: { type: "adaptive" } }), [200, "claude-sonnet-5-10"]);
assert.equal(envois.length, 2); assert.equal(envois[1].beta, "thinking-binding-controls-2026-08-01"); assert.equal(envois[1].thinking.type, "adaptive");
// Dernière version refusée : version sûre, sans le réglage ajouté
repondre = c => c.model === "claude-sonnet-5-5" ? new Response("{}") : refus("autre"); console.log = () => {};
assert.deepEqual(await demander("claude-sonnet-5-10"), [200, "claude-sonnet-5-5"]);
repondre = () => refus("autre"); assert.deepEqual(await demander("claude-opus-5-5"), [400, "claude-opus-5-5"]); assert.equal(envois.length, 2);
process.stdout.write("ok\n");
