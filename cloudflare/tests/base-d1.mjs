// Imitation de la base D1 (SQLite en mémoire) pour les tests.
import { DatabaseSync } from "node:sqlite"; import { readFileSync } from "node:fs";
export function d1(...schemas){ const db=new DatabaseSync(":memory:"); for(const s of schemas) for (const q of readFileSync(s,"utf8").replace(/--.*$/gm,"").split(";")) if(q.trim()) try{db.exec(q)}catch(e){}
 const conv=(sql,a)=>{ if(/\?\d/.test(sql)){const o={};a.forEach((v,i)=>{ if(new RegExp("\\?"+(i+1)+"(?!\\d)").test(sql)) o["?"+(i+1)]=v??null});return [o]} return a.map(v=>v??null)};
 const st=(sql,a=[])=>({bind:(...b)=>st(sql,b),run:async()=>{const r=db.prepare(sql).run(...conv(sql,a));return{meta:{changes:Number(r.changes)}}},first:async()=>db.prepare(sql).get(...conv(sql,a))??null,all:async()=>({results:db.prepare(sql).all(...conv(sql,a))})});
 return {db,prepare:s=>st(s),batch:async l=>{const o=[];for(const x of l)o.push(await x.run());return o}} }
