// Revisa si hay columnas repetidas en Supabase (solo lee, no cambia nada).
// Uso, en una terminal abierta en esta carpeta:   node revisar-repetidas.js
const C=require('./sitio.config.json');
const N=require('./lib/nucleo.js');
(async()=>{
  const url=C.supabaseUrl.replace(/\/$/,''),t=[];
  for(let d=0;;d+=500){
    const r=await fetch(`${url}/rest/v1/columnas?select=id,titulo,fecha,texto&order=id&offset=${d}&limit=500`,{headers:{apikey:C.supabaseKey}});
    if(!r.ok)throw new Error(`Supabase respondió ${r.status}: ${await r.text()}`);
    const l=await r.json();t.push(...l);if(l.length<500)break;
  }
  const H=t.map(c=>N.huella(c.texto)),pares=[];
  for(let i=0;i<t.length;i++)for(let j=i+1;j<t.length;j++){
    const x=N.parecidoTexto(H[i],H[j]),y=N.parecidoTitulo(t[i].titulo,t[j].titulo);
    if(x>=0.4||y>=0.85)pares.push({a:t[i],b:t[j],x});
  }
  pares.sort((p,q)=>q.x-p.x);
  console.log(`\nColumnas en el sitio: ${t.length}`);
  if(!pares.length){console.log('No hay columnas repetidas.\n');return;}
  console.log(`Posibles repetidas: ${pares.length}\n`);
  for(const p of pares){
    console.log(`${Math.round(p.x*100)}% del texto igual`);
    console.log(`   1) ${p.a.titulo} · ${p.a.fecha||'sin fecha'}   [${p.a.id}]`);
    console.log(`   2) ${p.b.titulo} · ${p.b.fecha||'sin fecha'}   [${p.b.id}]\n`);
  }
})().catch(e=>{console.error('No se pudo revisar: '+e.message);process.exit(1);});
