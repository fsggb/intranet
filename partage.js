// Partage aux assistants : chaque membre partage SON accès (mêmes droits), pour une durée facultative. Le serveur vérifie tout (rôle, limites, durée).
(async () => {
  "use strict";
  const { $, say } = Hub, el = (t, p, ...k) => { const n = Object.assign(document.createElement(t), p || {}); n.append(...k); return n; };
  const fr = ms => new Date(ms).toLocaleDateString("fr-FR", { timeZone: "UTC" });
  const user = await Hub.requireUser(); if (!user) return;
  $("pa-duree").onchange = () => { $("pa-date").hidden = $("pa-duree").value !== "date"; };
  async function charger() {
    try {
      const o = await Hub.call("assistants");
      $("pa-motif").hidden = o.peut; $("pa-motif").textContent = o.motif || ""; $("pa-ajout").hidden = !o.peut;
      const ul = $("pa-liste"); ul.textContent = "";
      if (!o.assistants.length) ul.append(el("li", { className: "muted", textContent: "Vous n’avez encore partagé votre accès avec personne." }));
      o.assistants.forEach(a => {
        const nom = (a.prenom + " " + a.nom).trim(), quand = a.termine ? "terminé le " + fr(a.expire) : a.expire ? "jusqu’au " + fr(a.expire) : "sans limite de durée";
        const b = el("button", { type: "button", className: "ghost small", textContent: "Retirer", ariaLabel: "Retirer l’accès de " + a.mail });
        b.onclick = async () => { if (!confirm("Retirer l’accès de " + a.mail + " ?")) return; try { await Hub.call("assistantRetirer", { mail: a.mail }); charger(); } catch (e) { say($("pa-etat"), e.message, true); } };
        ul.append(el("li", { className: a.termine ? "pa-fini" : "" }, el("span", {}, el("b", { textContent: nom || a.mail }), nom ? " — " + a.mail : "", el("small", { className: "muted", textContent: " · " + quand })), b));
      });
    } catch (e) { $("pa-motif").hidden = false; $("pa-motif").textContent = e.message; $("pa-ajout").hidden = true; }
  }
  $("pa-form").onsubmit = async ev => {
    ev.preventDefault(); say($("pa-etat"), "Partage en cours…");
    const d = $("pa-duree").value; let expire;
    if (d === "date") expire = $("pa-date").value; else if (d) expire = new Date(Date.now() + (+d) * 86400000).toISOString().slice(0, 10);
    try { await Hub.call("assistantAjouter", { mail: $("pa-mail").value, nom: $("pa-nom").value, prenom: $("pa-prenom").value, expire }); $("pa-form").reset(); $("pa-date").hidden = true; say($("pa-etat"), "C’est fait : cette personne peut se connecter dès maintenant avec cette adresse."); charger(); }
    catch (e) { say($("pa-etat"), e.message, true); }
  };
  charger();
})();
