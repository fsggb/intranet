// Contrôles de sécurité du serveur : session liée à l'appareil, droits des chefs et de l'administrateur, simulation, robots, alertes.
import { d1 } from "./base-d1.mjs"; import { createRequire } from "node:module"; import fs from "node:fs"; import path from "node:path"; import crypto from "node:crypto";
const R=new URL("../..",import.meta.url).pathname, auth=(await import(R+"/cloudflare/auth/index.js")).default, don=(await import(R+"/cloudflare/donnees/index.js")).default;
const A=d1(R+"/cloudflare/schema.sql"), D=d1(R+"/cloudflare/donnees/schema.sql");
for (const c of ["source TEXT","personne TEXT"]) try{A.db.exec("ALTER TABLE habilitations ADD COLUMN "+c)}catch{}
const mails=[]; const vraiFetch=globalThis.fetch; globalThis.fetch=async(u,o)=>{ mails.push(String(u).slice(0,80)); return new Response(JSON.stringify({values:[],access_token:"x",expires_in:3600}),{status:200}) };
const paire=crypto.generateKeyPairSync("rsa",{modulusLength:2048,privateKeyEncoding:{type:"pkcs8",format:"pem"},publicKeyEncoding:{type:"spki",format:"pem"}});
const O="https://fsggb.github.io", eA={DB:A,ORIGINES:O,GOOGLE_DOMAINE:"fsggb.fr",ADMIN_EMAIL:"test-admin@fsggb.fr",DONNEES_ADMINS:"test-admin@fsggb.fr",APPS_AUTORISEES:"boutique",PREUVE_OBLIGATOIRE:process.env.OBLIG||"1",GMAIL_SA_KEY:JSON.stringify({client_email:"x@y",private_key:paire.privateKey,token_uri:"https://oauth2.googleapis.com/token"})};
const eD={DB:D,AUTH_DB:A,ORIGINES:O,SELF_ORIGIN:O,CLE_DONNEES_1:crypto.randomBytes(32).toString("base64"),CLE_ACTIVE:"1",CLASSEUR_ID:"x",PREUVE_OBLIGATOIRE:process.env.OBLIG||"1",GMAIL_SENDER:"test-si@fsggb.fr",GMAIL_SA_KEY:eA.GMAIL_SA_KEY,AUTH:{fetch:(u,o)=>auth.fetch(new Request(u,o),eA)}};
const ctx={waitUntil:p=>{att.push(p)}}, att=[];
const sha=s=>crypto.createHash("sha256").update(s).digest("hex");
const jeton=(mail,age=0)=>{const t=crypto.randomBytes(64).toString("hex");A.db.prepare("INSERT INTO sessions (hash,email,exp,created) VALUES (?,?,?,?)").run(sha(t),mail,Date.now()+36e5,Date.now()-age);return t};
A.db.exec(`INSERT INTO groupes VALUES ('alpha','Alpha');INSERT INTO unites (id,groupe_id,nom) VALUES ('alpha-meute','alpha','Meute')`);
for (const [m,r] of [["test-admin@fsggb.fr","admin"],["test-chef@fsggb.fr","membre"],["test-autre@fsggb.fr","membre"]]) A.db.prepare("INSERT INTO users (email,role,created) VALUES (?,?,0)").run(m,r);
A.db.prepare("INSERT INTO habilitations (email,role,groupe_id,unite_id,maj) VALUES ('test-chef@fsggb.fr','chef_unite','alpha','alpha-meute',0)").run();
let ko=0; const dit=(n,ok,x="")=>{ if(!ok)ko++; console.log((ok?"ok   ":"ECHEC")+" "+n+(ok?"":" → "+JSON.stringify(x).slice(0,300))) };
const cle=async()=>{const k=await crypto.webcrypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},false,["sign","verify"]);const j=await crypto.webcrypto.subtle.exportKey("jwk",k.publicKey);return{k,cle:{x:j.x,y:j.y}}};
const signer=async(k,chemin,data,dt=0)=>{const corps=JSON.stringify(data),t=Date.now()+dt,s=Buffer.from(await crypto.webcrypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},k.k.privateKey,Buffer.from(t+"\n"+chemin+"\n"+corps))).toString("base64url");return corps.slice(0,-1)+","+JSON.stringify({preuve:{t,s}}).slice(1)};
const post=async(w,env,p,body,h={})=>{const r=await w.fetch(new Request("https://"+(w===auth?"auth":"donnees")+".fsggb.workers.dev"+p,{method:"POST",headers:{Origin:O,"content-type":"text/plain",...h},body:typeof body==="string"?body:JSON.stringify(body)}),env,ctx);return{s:r.status,o:await r.json()}};
const code=x=>x.o.error&&x.o.error.code;
const chef=jeton("test-chef@fsggb.fr"), adm=jeton("test-admin@fsggb.fr"), k1=await cle(), k2=await cle(), kA=await cle();
let r=await post(don,eD,"/donnees/moi",{token:chef}); dit("jeton volé seul : refusé",r.s===403&&code(r)==="appareil",r);
r=await post(auth,eA,"/auth/cle/lier",{token:chef,cle:k1.cle}); dit("liaison de l'appareil",r.o.ok,r);
r=await post(auth,eA,"/auth/cle/lier",{token:chef,cle:k2.cle}); dit("seconde clé refusée",r.s===403,r);
r=await post(don,eD,"/donnees/moi",await signer(k1,"/donnees/moi",{token:chef,feuille:"Été « 1 »",n:1.5})); dit("chef avec sa clé : reconnu",r.o.ok&&r.o.acces==="unite",r);
r=await post(don,eD,"/donnees/moi",await signer(k2,"/donnees/moi",{token:chef})); dit("autre clé : refusée",r.s===403,r);
r=await post(don,eD,"/donnees/arbre",await signer(k1,"/donnees/moi",{token:chef,feuille:"Mineurs"})); dit("signature d'une autre adresse : refusée",r.s===403,r);
{const b=JSON.parse(await signer(k1,"/donnees/lire",{token:chef,feuille:"Mineurs"}));b.feuille="Majeurs";r=await post(don,eD,"/donnees/lire",b);dit("contenu modifié après signature : refusé",r.s===403,r)}
r=await post(don,eD,"/donnees/moi",await signer(k1,"/donnees/moi",{token:chef},-3600e3)); dit("vieille signature : heure",code(r)==="heure"&&r.o.error.heure>0,r);
r=await post(don,eD,"/donnees/lire",await signer(k1,"/donnees/lire",{token:chef,feuille:"Mineurs"})); dit("lecture du chef",r.o.ok,r);
r=await post(don,eD,"/donnees/lire",await signer(k1,"/donnees/lire",{token:chef,feuille:"Compta"})); dit("Compta refusée au chef",r.s===403&&!code(r),r);
r=await post(don,eD,"/donnees/journal",await signer(k1,"/donnees/journal",{token:chef})); dit("journal refusé au chef",r.s===403,r);
await post(auth,eA,"/auth/cle/lier",{token:adm,cle:kA.cle});
r=await post(don,eD,"/donnees/journal",await signer(kA,"/donnees/journal",{token:adm})); dit("journal pour l'administrateur",r.o.ok&&r.o.journal.length>1,r);
r=await post(auth,eA,"/auth/admin/list",{token:adm}); dit("administration sans signature : refusée",r.s===403,r);
r=await post(auth,eA,"/auth/admin/list",await signer(kA,"/auth/admin/list",{action:"adminList",token:adm})); dit("administration signée",r.o.ok,r);
r=await post(auth,eA,"/auth/assistants/ajouter",{token:chef,mail:"voleur@exemple.fr"}); dit("partage d'accès avec un jeton volé : refusé",r.s===403,r);
r=await post(don,eD,"/donnees/habilites",await signer(kA,"/donnees/habilites",{token:adm})); dit("adresses simulables",r.o.ok,r);
r=await post(don,eD,"/donnees/moi",await signer(kA,"/donnees/moi",{token:adm,comme:"test-chef@fsggb.fr"})); dit("simulation",r.o.ok&&r.o.simule,r);
const vieux=jeton("test-chef@fsggb.fr",3600e3); A.db.prepare("UPDATE sessions SET created=? WHERE hash=?").run(Date.UTC(2027,0,5),sha(vieux)); const vraiNow=Date.now; Date.now=()=>Date.UTC(2027,0,5)+20*60e3; A.db.prepare("UPDATE sessions SET exp=? WHERE hash=?").run(Date.UTC(2028,0,1),sha(vieux));
r=await post(auth,eA,"/auth/cle/lier",{token:vieux,cle:k2.cle}); dit("après la reprise, liaison tardive refusée",r.s===403,r); Date.now=vraiNow;
const a2=jeton("test-chef@fsggb.fr"); r=await post(auth,eA,"/auth/sessions/fermer",await signer(k1,"/auth/sessions/fermer",{token:chef})); dit("déconnecter ailleurs",r.o.ok&&r.o.n>=1,r);
r=await post(auth,eA,"/auth/me",{token:a2}); dit("autre session fermée",r.s===401,r); r=await post(auth,eA,"/auth/me",{token:chef}); dit("celle-ci reste ouverte",r.o.ok,r);
r=await post(auth,eA,"/auth/admin/deconnecter",await signer(kA,"/auth/admin/deconnecter",{token:adm,email:"test-chef@fsggb.fr"})); dit("administrateur ferme les sessions",r.o.ok&&r.o.n===1,r);
// échange vers une application extérieure
{const h=sha("code1");A.db.prepare("INSERT INTO echanges (hash,email,aud,exp) VALUES (?,?,?,?)").run(h,"test-chef@fsggb.fr","boutique",Date.now()+5e4);r=await post(auth,eA,"/auth/echange/valider",{code:"code1",aud:"boutique",session:true});const t=r.o.token;r=await post(auth,eA,"/auth/cle/lier",{token:t,cle:k2.cle});dit("session d'application : jamais liée aux données",t&&r.s===403,r)}
let n=0; for(let i=0;i<25;i++){r=await post(auth,eA,"/auth/code/demander",{email:"p"+i+"@exemple.fr"},{"cf-connecting-ip":"203.0.113.9"}); if(r.s===429)n++;} dit("robots : "+n+" demandes sur 25 bloquées",n===5,r);
const c2=jeton("test-autre@fsggb.fr"),k3=await cle(); await post(auth,eA,"/auth/cle/lier",{token:c2,cle:k3.cle}); mails.length=0; for(let i=0;i<14;i++) await post(don,eD,"/donnees/lire",await signer(k3,"/donnees/lire",{token:c2,feuille:"Mineurs"})); await Promise.all(att); const al=mails.filter(x=>/messages\/send/.test(x)).length; dit("alerte envoyée une seule fois après des refus répétés",al===1,mails);
console.log(ko?ko+" ÉCHEC(S)":"TOUT PASSE"); process.exit(ko?1:0);
