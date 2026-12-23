// Mon compte > Hors ligne : installer l'intranet, télécharger la documentation, les inscriptions et les applications.
(() => {
  "use strict";
  const { $, hl } = Hub; if (!hl || !window.caches) return;
  $("c-tab-hl").hidden = false;
  const mo = n => n >= 1048576 ? Math.round(n / 1048576) + " Mo" : "moins de 1 Mo", message = t => { $("hl-message").textContent = t || ""; };
  const persister = () => { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); };   // le navigateur ne fera pas le ménage tout seul
  async function occuper(b, texte, f) {
    const avant = b.textContent; b.disabled = true; b.textContent = texte; message("");
    try { persister(); await f(); return true; } catch (e) { message(e.name === "TypeError" ? "Réseau indisponible : réessayez une fois connecté." : e.message); return false; } finally { b.disabled = false; b.textContent = avant; }
  }
  function installation() {
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    $("hl-installer").hidden = !hl.invite || hl.installee();
    $("hl-install-etat").textContent = hl.installee() ? "Installée." : hl.invite ? "Ajoute l’intranet à votre écran d’accueil ou à votre bureau."
      : ios ? "Dans Safari : Partager, puis « Sur l’écran d’accueil ». Ouvrez ensuite l’application, connectez-vous et téléchargez depuis cette page."
      : "Dans Chrome ou Edge : menu ⋮, puis « Installer l’application ».";
  }
  function etats() {
    const r = hl.reglages();
    $("hl-portail-etat").textContent = r.tPortail ? "À jour du " + hl.quand(r.tPortail) + "." : "Pas encore téléchargés.";
    $("hl-ins-etat").textContent = r.inscriptions ? r.nInscriptions.toLocaleString("fr-FR") + " fiches, à jour du " + hl.quand(r.tInscriptions) + "." : "Non téléchargées.";
    $("hl-ins").textContent = r.inscriptions ? "Mettre à jour" : "Télécharger"; $("hl-ins-non").hidden = !r.inscriptions;
  }
  $("hl-installer").onclick = async () => { const i = hl.invite; if (!i) return; i.prompt(); await i.userChoice; installation(); };
  addEventListener("hl-invite", installation);
  $("hl-portail").onclick = async e => { await occuper(e.currentTarget, "Mise à jour…", hl.telechargerPortail); etats(); };
  $("hl-ins").onclick = async e => {
    const b = e.currentTarget; if (!hl.reglages().inscriptions && !confirm("Télécharger les fiches d’inscription sur cet appareil ?\n\nElles contiennent des données de mineurs : faites-le seulement sur un appareil personnel et verrouillé.")) return;
    await occuper(b, "En cours…", () => hl.telechargerInscriptions(t => { $("hl-ins-etat").textContent = t; })); etats();
  };
  $("hl-ins-non").onclick = async () => { await hl.oublierInscriptions(); etats(); };

  async function applications() {
    const ul = $("hl-apps"); ul.textContent = "";
    const lignes = await Promise.all(hl.APPS.map(async nom => ({ nom, presente: await hl.appPresente(nom), liste: await hl.listeApp(nom).catch(() => null) })));
    ul.textContent = "";
    for (const { nom, presente, liste } of lignes) {
      if (!presente && !liste) continue;   // pas d'accès à cette application, ou pas de réseau
      const li = document.createElement("li"), d = document.createElement("div"), etat = document.createElement("small"), b = Object.assign(document.createElement("button"), { type: "button", className: "ghost" });
      d.append(Object.assign(document.createElement("strong"), { textContent: nom.replace(/([a-z])([A-Z])/g, "$1 $2") }), etat); li.append(d, b); ul.append(li);
      const perimee = presente && liste && liste.version !== presente.version;
      etat.textContent = perimee ? "Nouvelle version disponible, " + mo(liste.taille) + "." : presente ? "Sur cet appareil, " + mo(presente.taille) + "." : mo(liste.taille) + ".";
      b.textContent = perimee ? "Mettre à jour" : presente ? "Retirer" : "Télécharger"; b.setAttribute("aria-label", b.textContent + " " + nom);
      b.onclick = async () => {
        if (presente && !perimee) { await hl.retirerApp(nom); return applications(); }
        const p = Object.assign(document.createElement("progress"), { max: 1, value: 0 }); p.setAttribute("aria-label", "Téléchargement de " + nom); d.append(p);
        const ok = await occuper(b, "En cours…", () => hl.telechargerApp(nom, v => { p.value = v; etat.textContent = Math.round(v * 100) + " % de " + mo(liste.taille); }));
        p.remove(); if (ok) applications(); else etat.textContent = mo(liste.taille) + ".";
      };
    }
    $("hl-apps-note").textContent = ul.children.length ? "Fichiers volumineux : préférez le Wi-Fi." : navigator.onLine === false ? "Reconnectez-vous au réseau pour télécharger des applications." : "Le téléchargement des applications n’est pas disponible pour le moment.";
  }
  let ouvert = false;
  async function ouvrir() {
    if (ouvert) return; ouvert = true; installation(); etats(); applications().catch(e => message(e.message));
    if (!window.SCOUTHUB_DONNEES_API || Hub.simule()) return;
    let m = null; try { m = await (await fetch(window.SCOUTHUB_DONNEES_API + "/donnees/moi", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: Hub.token }), cache: "no-store" })).json(); } catch {}
    if (hl.reglages().inscriptions || (m && m.ok && m.feuilles.length)) { $("hl-ligne-ins").hidden = false; $("hl-ins-note").hidden = false; }
  }
  addEventListener("hl-ouvrir", ouvrir);
  if (location.hash === "#horsligne") ouvrir();
  addEventListener("hashchange", () => { if (location.hash === "#horsligne") $("c-tab-hl").click(); });
})();
