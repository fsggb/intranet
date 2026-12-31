// Thème clair ou sombre, commun aux applications de la fédération. À charger dans <head>, avant les styles (pas d'éclair blanc au chargement).
// Réglage partagé par les applications d'une même adresse : localStorage « fsggb.theme » = light (par défaut), dark ou auto.
// FSGGB_THEME.choix() · FSGGB_THEME.sombre() · FSGGB_THEME.mettre("dark") · événement « fsggb-theme » sur document à chaque changement.
(function () {
  "use strict";
  var CLE = "fsggb.theme", R = document.documentElement, mq = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null, memoire = "light";
  function choix() { try { var c = localStorage.getItem(CLE); if (c === "dark" || c === "auto" || c === "light") return c; } catch (e) { /* stockage bloqué */ } return memoire; }
  function sombre() { var c = choix(); return c === "dark" || c === "auto" && !!mq && mq.matches; }
  function appliquer() {
    var s = sombre(); R.setAttribute("data-theme", s ? "dark" : "light");
    var m = document.querySelectorAll('meta[name="theme-color"]'), i; for (i = 0; i < m.length; i++) m[i].setAttribute("content", s ? "#14171d" : "#000761");
    var e; try { e = new CustomEvent("fsggb-theme", { detail: { sombre: s } }); document.dispatchEvent(e); } catch (x) { /* vieux navigateur */ }
  }
  function mettre(c) { memoire = c; try { localStorage.setItem(CLE, c); } catch (e) { /* stockage bloqué : réglage gardé pour cette page */ } appliquer(); }
  window.FSGGB_THEME = { choix: choix, sombre: sombre, mettre: mettre, basculer: function () { mettre(sombre() ? "light" : "dark"); } };
  appliquer();
  if (mq && mq.addEventListener) mq.addEventListener("change", appliquer);
  window.addEventListener("storage", function (e) { if (e.key === CLE) appliquer(); });
})();
