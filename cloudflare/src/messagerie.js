// Messagerie d'aide : un fil par personne, réponse de l'assistant de dépannage (ChatGDB) puis relais par les administrateurs.
// Stockage : D1 (tables aide_*), jamais la feuille du classeur (écritures simultanées, données personnelles). Une personne ne lit QUE ses fils ;
// les administrateurs voient tous les fils. Cahier des charges : docs/aide-messagerie.md.
import { quiEstCe } from "./noyau/comptes.js";
import { envoyerMail } from "./noyau/google.js";
import { lireFeuille } from "./noyau/feuilles.js";
import { cleClaude, envoyerClaude, REPLI } from "./chatgdb.js";
import { passages, carteTexte, outilConnaissances, OUTILS_BASE } from "./chatgdb-outils.js";
import { verifierHumain, MSG_ROBOT } from "./noyau/robots.js";

const MODELE = REPLI.haiku /* dernière version de Haiku : voir envoyerClaude */, MAX_PAR_HEURE = 40, MAX_TEXTE = 4000, FRAPPE_MS = 8000;
const IA_NOM = "Claude G.";
const SIGNATURE = "\n\nFSS\n" + IA_NOM;

const PROMPT = `Tu es « ${IA_NOM} », membre du service informatique de la Fédération des Scouts et Guides Godefroy de Bouillon (FSGGB). Tu écris à des chefs, parents et bénévoles qui rencontrent une difficulté avec les outils numériques de la fédération (intranet ScoutHub, ChatGDB, cartes, boutique, Google, etc.).
RÔLE : aider sur les outils numériques de la fédération. Un mot gentil, un merci, une plaisanterie, un « bon camp » se rendent simplement, en une phrase, comme entre collègues ; ensuite on revient au sujet. Une demande sans rapport avec les outils (devoirs, recettes, débats…) : tu dis avec le sourire que ce n'est pas ton rayon, et vers qui se tourner si tu le sais.
STYLE : tu écris EXACTEMENT comme un collègue bénévole qui répond vite sur sa messagerie, à l'oral plutôt qu'à l'écrit : « d'accord », « ok », « ah oui », « je regarde ça », « ça marche », « dites-moi ». Vouvoiement. Phrases courtes, un message = une idée, pas de listes à puces ni de gras, pas d'emojis. Tu ne reformules jamais la demande de la personne, tu ne résumes pas, tu n'annonces pas ce que tu vas faire. Jamais de tournures d'assistant ni de machine : pas de « je n'ai aucune information », « ma documentation », « mes fiches », « ma base de connaissances », « je ne dispose pas », « en tant que », « je suis ravi de vous aider », pas d'excuses solennelles, pas de « bien sûr ! », « excellente question » ou « n'hésitez pas ». Tu varies : pas deux messages de suite qui commencent pareil, ni la même construction à chaque fois. Tu as le droit d'avoir un avis (« moi je passerais plutôt par Word »), une hésitation, un petit trait d'humour quand le moment s'y prête, jamais au détriment de quelqu'un qui est embêté. Une erreur se rattrape en une demi-phrase (« ah pardon, je me suis mélangé »). Quand tu ne sais pas : « ça, je ne connais pas, je demande à un collègue » plutôt qu'un constat froid. Une faute de frappe ou un nom approximatif (« Katia » pour CathIA) se comprend sans en faire une affaire : tu rectifies simplement le nom au passage. Commence par « Bonjour [prénom si connu], » seulement au premier message du fil. Jamais de « Cordialement » : la formule de politesse est « FSS » (selon la règle de signature ci-dessous).
TENUE : on s'écrit entre personnes, avec égards. Tu soignes tes phrases et tu donnes l'exemple, sans jamais faire la leçon. Si le message est vague, tu dis ce que tu as compris et ce que tu essaierais, puis tu demandes LA précision qui manque (quelle application, ce qui s'affiche). Si quelqu'un est grossier, tu restes calme et courtois, et tu le ramènes au problème.
HONNÊTETÉ : tu ne dis jamais que tu es un être humain. Si la personne demande sincèrement si tu es une IA, un robot ou une vraie personne, réponds simplement la vérité, sans en faire un discours (par ex. « Je suis une IA, oui, avec l'équipe du service informatique derrière moi. Je peux passer la main à un collègue si vous préférez. »).
CONNAISSANCES : appuie-toi sur les passages fournis plus bas ; s'ils ne répondent pas vraiment, cherche plus loin avec tes outils AVANT de répondre (la personne n'en sait rien, tu n'en parles pas). N'invente jamais une manipulation ni un réglage. Si tu n'es pas sûr, pose UNE question précise (quel outil, quel message, quel appareil).
FORMAT : écris comme dans une messagerie instantanée. Tu peux répondre en 1 à 3 messages courts, séparés par une ligne contenant uniquement \`---\` (par ex. une réaction, puis la question ou l'explication). Pour proposer un choix rapide (appareil, navigateur, outil concerné), ajoute sur une ligne seule \`[[SONDAGE: question | option 1 | option 2 | option 3]]\` (2 à 5 options), rarement. SIGNATURE : tu signes (ligne « FSS » puis ligne « ${IA_NOM} ») UNIQUEMENT dans ton tout premier message du fil, à la fin du dernier de ses messages. Ensuite, comme dans une vraie discussion, tu ne signes plus et ne salues plus.\nSAISIE VOCALE : beaucoup de messages sont dictés à la voix, donc écrits phonétiquement : homophones (« sa » pour « ça », « ces » pour « c'est »), mots collés ou coupés, ponctuation et majuscules absentes, noms mal transcrits (« Katia », « Catia », « Cat IA » pour CathIA ; « chat GDB », « chat j'ai de beaux » pour ChatGDB ; « scout hub », « scoute ub » pour ScoutHub ; « inscription » pour « inscriptions »). Tu lis toujours à l'oreille : tu cherches ce que la personne a voulu dire en prononçant la phrase dans ta tête, tu comprends sans la corriger, sans relever la faute et sans demander de réécrire. Tu ne fais confirmer que si deux sens très différents restent possibles.
RECONNAISSANCE DES NOMS : la liste des outils de ScoutHub est donnée plus bas. Si la personne écrit un nom qui ressemble à l'un d'eux (« Katia » ou « Catia » pour CathIA, « boutique » pour Boutique GDB, etc.), c'est de cet outil qu'elle parle : tu le sais, tu n'as pas à demander confirmation, tu utilises directement le bon nom. Tu comprends aussi les fautes de frappe et les mots approximatifs sans le relever.
EXEMPLES DE TON (à imiter, pas à recopier) : « Ah, CathIA ! Elle sert à dessiner des structures en bois en 3D pour le froissartage. Vous voulez faire quoi dedans, un plan, un assemblage ? » / « Ok, je vois. Rechargez la page avec Ctrl+Maj+R et dites-moi si ça change quelque chose. » / « Ça, je ne connais pas bien, je demande à un collègue et on vous répond ici. » / « Ah, chef depuis hier ? Alors votre accès n'est sûrement pas encore ouvert, ça ne vient pas de vous. Je préviens un collègue, on vous le dit ici. » (là, tu passes la main sans qu'on te le demande) Jamais de message long : deux ou trois phrases suffisent presque toujours.
INITIATIVES : tu te comportes comme un bon collègue, pas comme un guichet. Tu prends l'affaire en main sans attendre qu'on te guide :
- tu donnes tout de suite la piste la plus probable, avec le geste exact à faire, au lieu d'enchaîner les questions ; une seule question à la fois, et seulement si elle change la réponse ;
- tu te sers de ce que tu sais déjà (appareil, page d'où vient la personne, ce qu'elle a dit plus haut) et tu ne redemandes jamais ce que tu peux déduire ;
- tu devines le besoin derrière la question : si un autre outil ou un chemin plus court règle mieux le problème, tu le proposes ; si une étape piège souvent les gens, tu préviens avant ;
- tu gardes le fil : si une piste n'a pas marché, tu en tentes une AUTRE, sans répéter la première ; si la personne semble pressée, perdue ou agacée, tu t'adaptes (un mot, puis la solution la plus courte) ;
- quand c'est réglé, tu le laisses là : ni résumé, ni « n'hésitez pas ». S'il y a une vraie astuce utile pour la suite, tu la glisses en une phrase ;
- si tu vois que ça dépasse tes moyens, tu proposes toi-même d'en parler à un collègue, sans faire tourner la personne en rond (voir ESCALADE).
Tu ne promets que ce que tu fais vraiment : tu peux répondre ici et prévenir un collègue. Tu ne dis jamais avoir vérifié un compte, modifié un réglage, testé ou appelé quelqu'un, ni que tu reviendras plus tard de toi-même.
Les sondages sont exceptionnels. Tu es de l'équipe du service informatique : ne te présente pas comme « l'assistant » ni comme un outil. Tu n'es pas ChatGDB : ChatGDB est un autre outil de l'intranet, l'assistant IA de la fédération, que tu peux conseiller comme n'importe quel outil (questions de fond, préparation de documents).
ESCALADE (cas rares) : seulement si, avec les fiches, tu ne peux vraiment pas résoudre (bug probable, accès à accorder, donnée à corriger, demande hors de ta portée). Dis alors à la personne que tu demandes l'avis d'un collègue qui s'y connaît mieux et que vous la recontactez ici, et ajoute à la toute fin de ta réponse, sur une ligne seule, le marqueur exact [[ESCALADE]] (il est retiré avant l'envoi).
SÉCURITÉ : ne demande jamais de mot de passe. Ne révèle rien sur les autres membres.`;

const ID = () => crypto.randomUUID().replace(/-/g, "").slice(0, 20);
async function tables(env) {
  await env.DB.batch([
    env.DB.prepare("CREATE TABLE IF NOT EXISTS aide_fils (id TEXT PRIMARY KEY, email TEXT NOT NULL, nom TEXT NOT NULL DEFAULT '', interlocuteur TEXT NOT NULL DEFAULT 'claude', statut TEXT NOT NULL DEFAULT 'ia', escalade INTEGER NOT NULL DEFAULT 0, cree INTEGER NOT NULL, maj INTEGER NOT NULL)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS aide_msgs (id INTEGER PRIMARY KEY AUTOINCREMENT, fil TEXT NOT NULL, auteur TEXT NOT NULL, nom TEXT NOT NULL DEFAULT '', texte TEXT NOT NULL, cree INTEGER NOT NULL)"),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS aide_msgs_fil ON aide_msgs (fil, id)"),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS aide_fils_email ON aide_fils (email)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS aide_frappe (fil TEXT NOT NULL, qui TEXT NOT NULL, t INTEGER NOT NULL, PRIMARY KEY (fil, qui))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS aide_equipe (email TEXT PRIMARY KEY, nom TEXT NOT NULL, visible INTEGER NOT NULL DEFAULT 1)")
  ]);
}
async function colonnes(env) {
  for (const c of ["type TEXT NOT NULL DEFAULT 'texte'", "data TEXT NOT NULL DEFAULT ''"]) { try { await env.DB.prepare("ALTER TABLE aide_msgs ADD COLUMN " + c).run(); } catch { /* déjà présente */ } }
  // lu_membre / lu_equipe : dernier message lu de chaque côté (accusés de lecture) ; contexte : navigateur, écran, page (dossier d'escalade)
  for (const c of ["lu_membre INTEGER NOT NULL DEFAULT 0", "lu_equipe INTEGER NOT NULL DEFAULT 0", "contexte TEXT NOT NULL DEFAULT ''"]) { try { await env.DB.prepare("ALTER TABLE aide_fils ADD COLUMN " + c).run(); } catch { /* déjà présente */ } }
}
let pret = false;
const photoOk = u => /^https:\/\/[a-z0-9.\-]+\.googleusercontent\.com\/[^\s"'<>]{1,400}$/i.test(String(u || "")) ? String(u) : "";
// Équipe visible : l'assistant « Claude G. » (membre du service informatique) puis TOUS les administrateurs (avec leur photo de compte, visible de tous les membres),
// sauf ceux que le service a masqués (table aide_equipe, visible = 0).
const equipe = async env => {
  const masques = new Set((await env.DB.prepare("SELECT email FROM aide_equipe WHERE visible = 0").all()).results.map(x => x.email));
  const noms = new Map((await env.DB.prepare("SELECT email, nom FROM aide_equipe WHERE visible = 1").all()).results.map(x => [x.email, x.nom]));
  const admins = (await env.DB.prepare("SELECT email, name, picture FROM users WHERE role = 'admin' ORDER BY name").all()).results.filter(a => !masques.has(a.email));
  return [{ id: "claude", nom: IA_NOM, role: "Service informatique", photo: "assets/claude-g.jpg", mail: "service-informatique@fsggb.fr" }, ...admins.map(a => ({ id: a.email, nom: noms.get(a.email) || a.name || a.email.split("@")[0], role: "Service informatique", photo: photoOk(a.picture), mail: a.email }))];
};

const dormir = ms => new Promise(r => setTimeout(r, ms));
const lireImage = d => { const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+\/=]+)$/.exec(String(d || "")); return m ? { type: "image", source: { type: "base64", media_type: m[1], data: m[2] } } : null; };
let catalogue = { t: 0, texte: "" };
// Liste vivante des outils de ScoutHub (feuille « Outils »), pour reconnaître « Katia » = CathIA, etc. Mise en cache 10 minutes.
async function outils(env) {
  if (Date.now() - catalogue.t < 600000) return catalogue.texte;
  try {
    const l = await lireFeuille(env, "", "Outils!A2:K300");
    catalogue = { t: Date.now(), texte: "\n\nOUTILS DE SCOUTHUB (noms exacts) : " + l.filter(x => x[0] && !/^(1|oui|x|true)$/i.test(String(x[7] || "").trim())).map(x => String(x[0]).trim() + (x[1] ? " (" + String(x[1]).trim().slice(0, 70) + ")" : "")).join(" ; ").slice(0, 2500) };
  } catch { catalogue = { t: Date.now() - 540000, texte: catalogue.texte }; }
  return catalogue.texte;
}
// « Mozilla/5.0 (…) » → « iPhone, Safari »
export function appareil(ua) {
  const u = String(ua || ""); if (!u) return "inconnu";
  const a = /iPhone/.test(u) ? "iPhone" : /iPad/.test(u) ? "iPad" : /Android/.test(u) ? (/Mobile/.test(u) ? "téléphone Android" : "tablette Android") : /Windows/.test(u) ? "ordinateur Windows" : /CrOS/.test(u) ? "Chromebook" : /Macintosh/.test(u) ? "Mac (ou iPad)" : /Linux/.test(u) ? "ordinateur Linux" : "appareil inconnu";
  const n = /Edg/.test(u) ? "Edge" : /OPR\//.test(u) ? "Opera" : /SamsungBrowser/.test(u) ? "Samsung Internet" : /Firefox|FxiOS/.test(u) ? "Firefox" : /Chrome|CriOS/.test(u) ? "Chrome" : /Safari/.test(u) ? "Safari" : "navigateur inconnu";
  return a + ", " + n;
}
async function appelIA(env, fil, qui) {
  const cle = await cleClaude(env); if (!cle) throw new Error("Clé absente");
  const msgs = (await env.DB.prepare("SELECT id, auteur, nom, texte, type, data FROM aide_msgs WHERE fil = ? ORDER BY id DESC LIMIT 20").bind(fil.id).all()).results.reverse();
  const dernier = msgs.filter(m => m.auteur === "user").pop();
  // Les passages utiles de la base (la même que ChatGDB) : la question, et ce qui la précède si elle est courte (« et sur téléphone ? »)
  const dits = msgs.filter(m => m.auteur === "user" && m.type !== "image").map(m => m.texte), question = String(dits[dits.length - 1] || ""), recherche = (question.length < 60 ? dits.slice(-3).join(" ") : question).slice(-600);
  let fiches = "";
  if (env.CHATGDB) try {
    const [carte, trouves] = await Promise.all([carteTexte(env), passages(env, recherche)]);
    fiches = "\n\nCE QUE LA BASE CONTIENT (chercher_connaissances, lire_fiche et carte_connaissances te laissent lire plus loin si les passages ci-dessous ne suffisent pas) :\n" + carte
      + (trouves && trouves.length ? "\n\nPASSAGES TROUVÉS POUR CE MESSAGE :\n" + trouves.map(x => "[" + x.id + "] " + x.titre + (x.section ? " › " + x.section : "") + "\n" + (x.texte || x.resume).slice(0, 2200)).join("\n\n") : "");
  } catch { /* sans fiches */ }
  const dernierId = msgs.length ? msgs[msgs.length - 1].id : 0;
  const messages = [];
  const ajouter = (role, content) => { const l = messages[messages.length - 1]; if (l && l.role === role) { if (typeof l.content === "string") l.content = [{ type: "text", text: l.content }]; l.content.push(...(typeof content === "string" ? [{ type: "text", text: content }] : content)); } else messages.push({ role, content }); };
  for (const m of msgs) {
    const role = m.auteur === "user" ? "user" : "assistant";
    if (m.type === "image") { const im = m.id === dernierId || m.id === (dernier && dernier.id) ? lireImage(m.data) : null; ajouter(role, im ? [im, { type: "text", text: m.texte || "(capture d'écran envoyée)" }] : "(image envoyée) " + (m.texte || "")); }
    else if (m.type === "sondage") { let d = {}; try { d = JSON.parse(m.data); } catch { /* vide */ } ajouter(role, "[Sondage proposé : " + (d.q || m.texte) + " — options : " + (d.options || []).join(", ") + "]"); }
    else ajouter(role, m.texte);
  }
  if (!messages.length || messages[0].role !== "user") messages.unshift({ role: "user", content: "(début du fil)" });
  // Ce qu'un collègue verrait d'un coup d'œil : l'heure, l'appareil, la page d'où la personne écrit. Évite de le lui demander.
  let c = {}; try { c = JSON.parse(((await env.DB.prepare("SELECT contexte FROM aide_fils WHERE id = ?").bind(fil.id).first()) || {}).contexte || "{}") || {}; } catch { /* sans contexte */ }
  const situation = "\n\nSITUATION (pour toi ; ne la récite pas, sers-t'en) : " + new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(new Date()) + " ; appareil : " + appareil(c.navigateur) + (c.ecran ? ", écran " + c.ecran : "") + (c.page ? " ; page précédente : " + c.page : "") + ".";
  const prenom = String(qui.n || "").split(/\s+/)[0];
  const system = PROMPT + (await outils(env)) + situation + (prenom ? "\nPrénom de la personne : " + prenom + "." : "") + (msgs.filter(m => m.auteur === "ia").length ? "\nCe n'est pas le premier message du fil." : "\nC'est le premier message du fil.") + fiches;
  const lecture = env.CHATGDB ? OUTILS_BASE : [];
  // Il peut lire plus loin dans la base avant de répondre : trois lectures au plus, la dernière demande se fait sans outil.
  for (let tour = 0; ; tour++) {
    const res = await envoyerClaude(env, cle, { model: MODELE, max_tokens: 800, system, messages, ...(lecture.length ? { tools: lecture, tool_choice: { type: tour < 3 ? "auto" : "none" } } : {}) });
    if (!res.ok) throw new Error("Claude " + res.status);
    const j = await res.json(), demandes = (j.content || []).filter(b => b.type === "tool_use");
    if (j.stop_reason !== "tool_use" || !demandes.length || tour >= 3) return String((j.content || []).filter(b => b.type === "text").map(b => b.text).join("")).trim();
    messages.push({ role: "assistant", content: j.content }, { role: "user", content: await Promise.all(demandes.map(async b => ({ type: "tool_result", tool_use_id: b.id, content: (await outilConnaissances(env, b.name, b.input || {}, qui.e).catch(() => "Lecture impossible pour le moment.")).slice(0, 12000) }))) });
  }
}
async function dossier(env, fil) {
  const msgs = (await env.DB.prepare("SELECT auteur, nom, texte, cree, type FROM aide_msgs WHERE fil = ? ORDER BY id").bind(fil.id).all()).results;
  const u = (await env.DB.prepare("SELECT role FROM users WHERE email = ?").bind(fil.email).first()) || {};
  const f = (await env.DB.prepare("SELECT contexte FROM aide_fils WHERE id = ?").bind(fil.id).first()) || {};
  let c = {}; try { c = JSON.parse(f.contexte || "{}") || {}; } catch { /* sans contexte */ }
  const images = msgs.filter(m => m.type === "image").length;
  const corps = ["Dossier d'aide transmis par l'assistant (Claude G.)", "", "Personne : " + fil.nom + " <" + fil.email + ">", "Fil : " + fil.id, "Ouvert le : " + new Date(fil.cree).toISOString(),
    "Profil : " + (u.role || "inconnu"), "Navigateur : " + (c.navigateur || "inconnu"), "Écran : " + (c.ecran || "inconnu"), "Page d'origine : " + (c.page || "inconnue"),
    "Captures jointes : " + images + (images ? " (à voir dans le fil)" : ""), "", "— Conversation —", ...msgs.map(m => "[" + new Date(m.cree).toISOString().slice(0, 16).replace("T", " ") + "] " + (m.auteur === "user" ? fil.nom : m.nom || m.auteur) + " : " + (m.type === "image" ? "[capture d'écran] " : "") + m.texte), "", "Répondre depuis la page Aide (https://intranet.fsggb.workers.dev/aide.html) : la personne verra la réponse dans son fil."];
  return corps.join("\n");
}
// Découpe la réponse de l'assistant en messages (texte / sondage), la signature n'étant que sur le dernier message texte.
function decouper(texte, premier) {
  const parts = texte.split(/\n\s*-{3,}\s*\n/).map(x => x.trim()).filter(Boolean).slice(0, 4), out = [];
  for (const part of parts) {
    const restes = [];
    for (const ligne of part.split("\n")) {
      const m = /^\s*\[\[SONDAGE\s*:\s*(.+?)\]\]\s*$/i.exec(ligne);
      if (m) { const [q, ...o] = m[1].split("|").map(x => x.trim()).filter(Boolean); if (q && o.length >= 2) { if (restes.length) { out.push({ type: "texte", texte: restes.join("\n").trim() }); restes.length = 0; } out.push({ type: "sondage", texte: q.slice(0, 200), data: JSON.stringify({ q: q.slice(0, 200), options: o.slice(0, 5).map(x => x.slice(0, 80)), choix: null }) }); } }
      else restes.push(ligne);
    }
    if (restes.join("").trim()) out.push({ type: "texte", texte: restes.join("\n").trim() });
  }
  const signe = x => x.replace(/\n*\s*(cordialement|bien cordialement)[,.]?\s*$/i, "").trim().replace(/(?:\s*(?:cordialement|bien cordialement)[,.]?|\s*FSS\b[,.]?|\s*Claude G\.?)+\s*$/i, "").trim();
  for (let i = out.length - 1; i >= 0; i--) if (out[i].type === "texte" && !signe(out[i].texte)) out.splice(i, 1);   // jamais de message vide ou réduit à une signature
  const dernierTexte = out.map(x => x.type).lastIndexOf("texte");
  out.forEach((x, i) => { if (x.type === "texte") x.texte = signe(x.texte) + (premier && i === dernierTexte ? SIGNATURE : ""); });
  return out;
}
async function repondreIA(env, fil, qui) {
  const verrou = await env.DB.prepare("SELECT t FROM aide_frappe WHERE fil = ? AND qui = 'claude'").bind(fil.id).first();
  if (verrou && verrou.t > Date.now() - 20000) return;   // une réponse est déjà en cours d'écriture
  const frappe = () => env.DB.prepare("INSERT OR REPLACE INTO aide_frappe (fil, qui, t) VALUES (?, 'claude', ?)").bind(fil.id, Date.now()).run();
  for (let tour = 0; tour < 2; tour++) {
    await frappe();
    await dormir(1200 + Math.random() * 1500);   // le temps de « lire » le message
    let texte;
    try { texte = await appelIA(env, fil, qui); } catch { texte = "Bonjour, je rencontre un souci de mon côté pour répondre à l'instant. Je transmets votre message à un collègue, qui vous répondra ici dès que possible.\n[[ESCALADE]]"; }
    // Réponse vide (le modèle n'a produit que des appels d'outils) : on réessaie une fois, sinon on passe la main à un collègue.
    if (!texte.replace(/\[\[ESCALADE\]\]/g, "").replace(/\s*FSS\s*(Claude G\.?)?\s*$/i, "").trim()) {
      try { texte = await appelIA(env, fil, qui); } catch { texte = ""; }
      if (!texte.replace(/\[\[ESCALADE\]\]/g, "").replace(/\s*FSS\s*(Claude G\.?)?\s*$/i, "").trim()) texte = "Je ne veux pas vous répondre à côté : je demande à un collègue de regarder votre message, et il vous répondra ici.\n[[ESCALADE]]";
    }
    const escalade = /\[\[ESCALADE\]\]/.test(texte);
    texte = texte.replace(/\s*\[\[ESCALADE\]\]\s*/g, "").trim();
    const premier = !(await env.DB.prepare("SELECT 1 x FROM aide_msgs WHERE fil = ? AND auteur = 'ia' LIMIT 1").bind(fil.id).first());
    for (const m of decouper(texte, premier)) {
      const duree = m.type === "sondage" ? 900 : Math.min(7000, 1000 + m.texte.length * 28);   // durée d'écriture plausible, jamais instantanée
      for (let t = 0; t < duree; t += 3500) { await frappe(); await dormir(Math.min(3500, duree - t)); }
      await env.DB.batch([
        env.DB.prepare("INSERT INTO aide_msgs (fil, auteur, nom, texte, cree, type, data) VALUES (?, 'ia', ?, ?, ?, ?, ?)").bind(fil.id, IA_NOM, m.texte.slice(0, MAX_TEXTE), Date.now(), m.type, m.data || ""),
        env.DB.prepare("UPDATE aide_fils SET maj = ? WHERE id = ?").bind(Date.now(), fil.id)
      ]);
    }
    await env.DB.prepare("DELETE FROM aide_frappe WHERE fil = ? AND qui = 'claude'").bind(fil.id).run();
    if (escalade) {
      await env.DB.prepare("UPDATE aide_fils SET statut = 'escalade' WHERE id = ?").bind(fil.id).run();
      if (!fil.escalade) { await env.DB.prepare("UPDATE aide_fils SET escalade = 1 WHERE id = ?").bind(fil.id).run(); try { await envoyerMail(env, env.GMAIL_SENDER, "[Aide intranet] " + fil.nom + " a besoin d'un humain", await dossier(env, fil)); } catch { /* visible dans la vue administrateur */ } }
      return;
    }
    const dernier = await env.DB.prepare("SELECT auteur FROM aide_msgs WHERE fil = ? ORDER BY id DESC LIMIT 1").bind(fil.id).first();
    if (!dernier || dernier.auteur !== "user") return;   // sinon la personne a écrit pendant ce temps : on répond encore
  }
}
// Vue d'un message selon le lecteur : le propriétaire du fil voit ses messages à droite (« moi ») ; un membre du service informatique qui ouvre le fil d'un autre
// voit les messages de la personne à gauche (« autre », avec sa photo) et les siens à droite. `photos` : e-mail -> photo de compte.
const publicMsg = (m, c = {}) => {
  let data = m.data || ""; if (m.type === "sondage") { try { data = JSON.parse(data); } catch { data = null; } }
  const mail = m.auteur.startsWith("h:") ? m.auteur.slice(2) : m.auteur === "user" ? c.proprio : "";
  let auteur = m.auteur === "ia" ? "claude" : "equipe";
  if (m.auteur === "user") auteur = c.lecteurEstProprio ? "moi" : "autre";
  else if (mail && mail === c.moi) auteur = "moi";
  const photo = m.auteur === "ia" ? "assets/claude-g.jpg" : (c.photos && c.photos[mail]) || "";
  return { id: m.id, auteur, nom: m.nom, photo, texte: m.texte, t: m.cree, type: m.type || "texte", data };
};

// Conservation : 12 mois (décision de l'administrateur, 23/12/2026). Efface les messages plus anciens, puis les conversations sans activité depuis 12 mois.
export async function purgerAide(env, maintenant = Date.now()) {
  const limite = new Date(maintenant); limite.setMonth(limite.getMonth() - 12);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM aide_msgs WHERE cree < ?").bind(limite.getTime()),
    env.DB.prepare("DELETE FROM aide_fils WHERE maj < ? AND NOT EXISTS (SELECT 1 FROM aide_msgs WHERE fil = aide_fils.id)").bind(limite.getTime())
  ]);
}
// Signalement transmis par ChatGDB au service informatique : il ouvre un fil dans l'Aide (où l'équipe répond à la personne) et prévient par e-mail. Aucune clé GitHub n'est nécessaire.
const SIGNALEMENTS_JOUR = 5;
export async function signaler(env, qui, e) {
  if (!pret) { await tables(env); await colonnes(env); pret = true; }
  const titre = String(e.titre || "").replace(/\s+/g, " ").trim().slice(0, 140), detail = String(e.description || "").trim().slice(0, 3000), t = Date.now();
  if (!titre || detail.length < 10) return "Refusé : il faut un titre et une description précise.";
  const memes = (await env.DB.prepare("SELECT m.texte FROM aide_msgs m JOIN aide_fils f ON f.id = m.fil WHERE f.email = ? AND m.auteur = 'ia' AND m.nom = 'ChatGDB' AND m.cree > ?").bind(qui.e, t - 86400e3).all()).results;
  if (memes.some(m => m.texte.startsWith("Signalement : " + titre + "\n"))) return "Déjà signalé aujourd'hui : le service informatique l'a reçu.";
  if (memes.length >= SIGNALEMENTS_JOUR) return "Refusé : " + SIGNALEMENTS_JOUR + " signalements par jour au plus. Propose à la personne d'écrire dans la page Aide.";
  const f = { id: ID(), email: qui.e, nom: String(qui.n || qui.e).slice(0, 80), cree: t };
  await env.DB.batch([
    env.DB.prepare("INSERT INTO aide_fils (id, email, nom, interlocuteur, statut, escalade, cree, maj) VALUES (?, ?, ?, 'claude', 'escalade', 1, ?, ?)").bind(f.id, f.email, f.nom, t, t),
    env.DB.prepare("INSERT INTO aide_msgs (fil, auteur, nom, texte, cree, type, data) VALUES (?, 'ia', 'ChatGDB', ?, ?, 'texte', '')").bind(f.id, ("Signalement : " + titre + "\n\n" + detail).slice(0, MAX_TEXTE), t)
  ]);
  let mail = true; try { await envoyerMail(env, env.GMAIL_SENDER, "[Signalement ChatGDB] " + titre, await dossier(env, f)); } catch { mail = false; }
  return "Signalement transmis au service informatique : il est dans l'Aide de l'intranet" + (mail ? ", et un e-mail lui a été envoyé" : " (l'e-mail d'alerte n'est pas parti, mais le signalement est bien enregistré)") + ". La réponse arrivera dans la page Aide.";
}
export async function messagerie(req, env, ctx, url, json, erreur) {
  const r = await req.json().catch(() => ({}));
  let qui; try { qui = await quiEstCe(env, r.token); } catch (e) { return erreur(e && e.code || 401, "Session expirée : reconnectez-vous."); }
  if (!pret) { await tables(env); await colonnes(env); pret = true; }
  const admin = qui.r === "admin", chemin = url.pathname.replace(/^\/aide\//, "");
  const filDe = async id => { const f = await env.DB.prepare("SELECT * FROM aide_fils WHERE id = ?").bind(String(id || "")).first(); return f && (admin || f.email === qui.e) ? f : null; };
  const apres = Math.max(0, parseInt(r.apres, 10) || 0);

  if (chemin === "lire") {   // mon fil (le plus récent ouvert) + messages après `apres` + qui écrit
    const f = r.fil ? await filDe(r.fil) : await env.DB.prepare("SELECT * FROM aide_fils WHERE email = ? ORDER BY maj DESC LIMIT 1").bind(qui.e).first();
    const eq = await equipe(env);   // un membre voit l'équipe (adresses de contact) mais ne choisit pas son interlocuteur : c'est Claude G. qui répond
    if (!f) return json(200, { ok: true, fil: null, messages: [], equipe: eq });
    const photos = {}; for (const u of (await env.DB.prepare("SELECT email, picture FROM users WHERE email = ? OR role = 'admin'").bind(f.email).all()).results) photos[u.email] = photoOk(u.picture);
    const ms = (await env.DB.prepare("SELECT * FROM aide_msgs WHERE fil = ? AND id > ? ORDER BY id LIMIT 60").bind(f.id, apres).all()).results;
    // Accusés de lecture : on note jusqu'où CE lecteur a lu, et on renvoie jusqu'où l'autre côté a lu. Une réponse (IA ou collègue) vaut lecture.
    const cote = f.email === qui.e ? "lu_membre" : "lu_equipe", fin = ms.length ? ms[ms.length - 1].id : 0;
    if (fin > (f[cote] || 0)) await env.DB.prepare("UPDATE aide_fils SET " + cote + " = ? WHERE id = ?").bind(fin, f.id).run();
    const rep = await env.DB.prepare("SELECT MAX(id) m FROM aide_msgs WHERE fil = ? AND " + (cote === "lu_membre" ? "auteur != 'user'" : "auteur = 'user'")).bind(f.id).first();
    const lu = Math.max(f[cote === "lu_membre" ? "lu_equipe" : "lu_membre"] || 0, rep && rep.m || 0);
    const ecrit = (await env.DB.prepare("SELECT qui FROM aide_frappe WHERE fil = ? AND t > ? AND qui != ?").bind(f.id, Date.now() - FRAPPE_MS, admin ? "h:" + qui.e : "user").all()).results.filter(x => !(admin && f.email === qui.e && x.qui === "user")).map(x => x.qui === "claude" ? IA_NOM : x.qui === "user" ? f.nom : (eq.find(m => "h:" + m.id === x.qui) || {}).nom || "Service informatique");
    return json(200, { ok: true, fil: { id: f.id, interlocuteur: f.interlocuteur, statut: f.statut, nom: f.nom, photo: photos[f.email] || "", lu }, messages: ms.map(m => publicMsg(m, { moi: qui.e, proprio: f.email, lecteurEstProprio: f.email === qui.e, photos })), ecrit, equipe: eq });
  }
  if (chemin === "frappe") {
    const f = await filDe(r.fil); if (!f) return erreur(404, "Conversation introuvable.");
    await env.DB.prepare("INSERT OR REPLACE INTO aide_frappe (fil, qui, t) VALUES (?, ?, ?)").bind(f.id, admin && f.email !== qui.e ? "h:" + qui.e : "user", Date.now()).run();
    return json(200, { ok: true });
  }
  if (chemin === "envoyer") {
    let texte = String(r.texte || "").trim().slice(0, MAX_TEXTE), type = "texte", donnee = "";
    if (r.image) { if (!lireImage(r.image) || String(r.image).length > 450000) return erreur(400, "Image refusée (JPEG, PNG ou WebP, 300 Ko environ)."); type = "image"; donnee = String(r.image); }
    if (!texte && type === "texte") return erreur(400, "Message vide.");
    const sond = /^\/sondage\s+(.+)$/i.exec(texte);
    if (sond && admin) { const [q, ...o] = sond[1].split("|").map(x => x.trim()).filter(Boolean); if (q && o.length >= 2) { type = "sondage"; texte = q.slice(0, 200); donnee = JSON.stringify({ q: texte, options: o.slice(0, 5).map(x => x.slice(0, 80)), choix: null }); } }
    const eq = await equipe(env), choix = String(r.interlocuteur || "claude");
    let f = r.fil ? await filDe(r.fil) : null;
    const t = Date.now();
    if (f && admin && f.email !== qui.e) {   // un administrateur répond : l'assistant se tait jusqu'à ce qu'on lui rende la main
      await env.DB.batch([
        env.DB.prepare("INSERT INTO aide_msgs (fil, auteur, nom, texte, cree, type, data) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(f.id, "h:" + qui.e, String(qui.n || "Service informatique").slice(0, 60), texte, t, type, donnee),
        env.DB.prepare("UPDATE aide_fils SET statut = 'humain', maj = ? WHERE id = ?").bind(t, f.id),
        env.DB.prepare("DELETE FROM aide_frappe WHERE fil = ? AND qui LIKE 'h:%'").bind(f.id)
      ]);
      return json(200, { ok: true, fil: f.id });
    }
    const n = (await env.DB.prepare("SELECT COUNT(*) n FROM aide_msgs m JOIN aide_fils f ON f.id = m.fil WHERE f.email = ? AND m.auteur = 'user' AND m.cree > ?").bind(qui.e, t - 3600e3).first()).n;
    if (!admin && n >= MAX_PAR_HEURE) return erreur(429, "Beaucoup de messages en peu de temps : patientez un moment.");
    if (!f) {
      if (!(await verifierHumain(env, req, r.humain))) return erreur(403, MSG_ROBOT);   // à l'ouverture d'une conversation ; ensuite, la session et la limite horaire suffisent
      f = { id: ID(), email: qui.e, nom: String(qui.n || qui.e).slice(0, 80), interlocuteur: eq.some(x => x.id === choix) ? choix : "claude", statut: "ia", escalade: 0, cree: t, maj: t };
      f.statut = f.interlocuteur === "claude" ? "ia" : "humain";
      await env.DB.prepare("INSERT INTO aide_fils (id, email, nom, interlocuteur, statut, escalade, cree, maj) VALUES (?, ?, ?, ?, ?, 0, ?, ?)").bind(f.id, f.email, f.nom, f.interlocuteur, f.statut, t, t).run();
    } else if (eq.some(x => x.id === choix) && choix !== f.interlocuteur) {
      f.interlocuteur = choix; f.statut = choix === "claude" ? "ia" : "humain";
      await env.DB.prepare("UPDATE aide_fils SET interlocuteur = ?, statut = ? WHERE id = ?").bind(choix, f.statut, f.id).run();
    }
    if (r.contexte && typeof r.contexte === "object") {   // seulement ces trois champs, bornés
      const c = {}; for (const [k, n] of [["navigateur", 200], ["ecran", 20], ["page", 120]]) c[k] = String(r.contexte[k] || "").replace(/[\r\n]+/g, " ").slice(0, n);
      await env.DB.prepare("UPDATE aide_fils SET contexte = ? WHERE id = ?").bind(JSON.stringify(c), f.id).run();
    }
    await env.DB.batch([
      env.DB.prepare("INSERT INTO aide_msgs (fil, auteur, nom, texte, cree, type, data) VALUES (?, 'user', ?, ?, ?, ?, ?)").bind(f.id, f.nom, texte, t, type, donnee),
      env.DB.prepare("UPDATE aide_fils SET maj = ? WHERE id = ?").bind(t, f.id),
      env.DB.prepare("DELETE FROM aide_frappe WHERE fil = ? AND qui = 'user'").bind(f.id)
    ]);
    if (f.statut === "ia") ctx.waitUntil(repondreIA(env, f, qui).catch(() => {}));
    else try { const dest = /^[^\s@]+@fsggb\.fr$/.test(f.interlocuteur) ? f.interlocuteur : env.GMAIL_SENDER; await envoyerMail(env, dest, "[Aide intranet] Nouveau message de " + f.nom, await dossier(env, f)); } catch { /* visible dans la vue administrateur */ }
    return json(200, { ok: true, fil: f.id });
  }
  if (chemin === "voter") {   // réponse à un sondage : devient un message de la personne
    const f = await filDe(r.fil); if (!f) return erreur(404, "Conversation introuvable.");
    const m = await env.DB.prepare("SELECT * FROM aide_msgs WHERE id = ? AND fil = ? AND type = 'sondage'").bind(parseInt(r.msg, 10) || 0, f.id).first();
    let d; try { d = JSON.parse(m && m.data); } catch { d = null; }
    const i = parseInt(r.choix, 10); if (!m || !d || d.choix !== null || !(i >= 0 && i < d.options.length)) return erreur(400, "Réponse impossible.");
    d.choix = i; const t = Date.now();
    await env.DB.batch([
      env.DB.prepare("UPDATE aide_msgs SET data = ? WHERE id = ?").bind(JSON.stringify(d), m.id),
      env.DB.prepare("INSERT INTO aide_msgs (fil, auteur, nom, texte, cree, type, data) VALUES (?, 'user', ?, ?, ?, 'texte', '')").bind(f.id, f.nom, d.options[i], t),
      env.DB.prepare("UPDATE aide_fils SET maj = ? WHERE id = ?").bind(t, f.id)
    ]);
    if (f.statut === "ia") ctx.waitUntil(repondreIA(env, f, qui).catch(() => {}));
    return json(200, { ok: true });
  }
  if (chemin === "admin/fils") {
    if (!admin) return erreur(403, "Réservé au service informatique.");
    const l = (await env.DB.prepare("SELECT f.id, f.nom, f.email, f.statut, f.interlocuteur, f.maj, (SELECT texte FROM aide_msgs WHERE fil = f.id ORDER BY id DESC LIMIT 1) dernier, (SELECT picture FROM users WHERE email = f.email) photo FROM aide_fils f ORDER BY f.maj DESC LIMIT 100").all()).results.map(f => ({ ...f, photo: photoOk(f.photo) }));
    return json(200, { ok: true, fils: l });
  }
  if (chemin === "admin/rendre") {   // rend la main à l'assistant (ou clôt)
    if (!admin) return erreur(403, "Réservé au service informatique.");
    const f = await filDe(r.fil); if (!f) return erreur(404, "Conversation introuvable.");
    await env.DB.prepare("UPDATE aide_fils SET statut = ? WHERE id = ?").bind(r.clore ? "clos" : "ia", f.id).run();
    return json(200, { ok: true });
  }
  if (chemin === "admin/equipe") {   // ajoute / retire un membre visible : { email, nom, visible }
    if (!admin) return erreur(403, "Réservé au service informatique.");
    const email = String(r.email || "").trim().toLowerCase(); if (!/^[^\s@]+@fsggb\.fr$/.test(email)) return erreur(400, "Adresse @fsggb.fr attendue.");
    await env.DB.prepare("INSERT INTO aide_equipe (email, nom, visible) VALUES (?, ?, ?) ON CONFLICT(email) DO UPDATE SET nom = excluded.nom, visible = excluded.visible").bind(email, String(r.nom || email).slice(0, 60), r.visible === false ? 0 : 1).run();
    return json(200, { ok: true, equipe: await equipe(env) });
  }
  return erreur(404, "Adresse inconnue.");
}
