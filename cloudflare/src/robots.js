// Contrôle anti-robot Cloudflare Turnstile (gratuit). Actif seulement quand le secret TURNSTILE_SECRET existe sur le Worker (secret du Worker ou Secrets Store).
// Clé publique correspondante : window.SCOUTHUB_TURNSTILE dans config.js. Mise en service : docs/anti-robot.md.
export async function verifierHumain(env, req, jeton) {
  const secret = env.TURNSTILE_SECRET && typeof env.TURNSTILE_SECRET.get === "function" ? await env.TURNSTILE_SECRET.get() : env.TURNSTILE_SECRET;
  if (!secret) return true;
  if (typeof jeton !== "string" || !jeton || jeton.length > 2048) return false;
  try {
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ secret, response: jeton, remoteip: req.headers.get("cf-connecting-ip") || undefined }) });
    return (await r.json()).success === true;
  } catch { return true; }   // panne du contrôle lui-même : les limites d'envoi (par adresse, par heure, par jour) protègent encore
}
export const MSG_ROBOT = "Contrôle anti-robot non validé : rechargez la page et réessayez.";
