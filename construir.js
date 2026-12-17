// Genera el sitio estático en la carpeta "sitio/" con las columnas guardadas en Supabase.
// Vercel lo ejecuta solo cada vez que se publica.
//   node construir.js                      → lee las columnas desde Supabase
//   node construir.js --local respaldo.json → usa un archivo de respaldo (para probar sin internet)
const fs=require('fs');
const path=require('path');
const N=require('./lib/nucleo.js');

const RAIZ=__dirname;
const SALIDA=path.join(RAIZ,'sitio');

const esc=s=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const parrafos=txt=>String(txt||'').trim().split(/\n\s*\n/).filter(Boolean).map(p=>`<p>${esc(p.replace(/\s*\n\s*/g,' '))}</p>`).join('\n');
const recorte=(t,n)=>{t=String(t||'').replace(/\s+/g,' ').trim();return t.length<=n?t:t.slice(0,t.lastIndexOf(' ',n)).replace(/[,;:.]$/,'')+'…';};
// Ícono del título: dos huellas (el andar)
const ICONO_SVG=(extra='')=>`<svg${extra} viewBox="0 0 64 64" aria-hidden="true"><g transform="rotate(-14 22 42)"><ellipse cx="22" cy="38" rx="6.5" ry="10" fill="#1b1a17"/><ellipse cx="22" cy="54.5" rx="4.5" ry="4.5" fill="#1b1a17"/></g><g transform="rotate(12 42 20)"><ellipse cx="42" cy="16" rx="6.5" ry="10" fill="#9c2a22"/><ellipse cx="42" cy="32.5" rx="4.5" ry="4.5" fill="#9c2a22"/></g></svg>`;
const ICONO=ICONO_SVG(' class="ico"');
const flecha=d=>`<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="square"><path d="${d}"/></svg>`;

const ordenar=cols=>cols.sort((a,b)=>((a.anio||9999)-(b.anio||9999))||((a.mes||0)-(b.mes||0))||a.titulo.localeCompare(b.titulo,'es'));

// Trae todas las columnas desde Supabase (de a 500)
async function traerColumnas(CFG){
  const url=(process.env.SUPABASE_URL||CFG.supabaseUrl||'').replace(/\/$/,'');
  const clave=process.env.SUPABASE_KEY||CFG.supabaseKey;
  if(!url||!clave)throw new Error('Falta supabaseUrl o supabaseKey en sitio.config.json');
  const campos='id,titulo,bajada,fecha,anio,mes,tema,notas,epigrafe,cuerpo,texto,actualizado,creado';
  const todas=[];
  for(let desde=0;;desde+=500){
    const r=await fetch(`${url}/rest/v1/columnas?select=${campos}&order=id&offset=${desde}&limit=500`,{headers:{apikey:clave}});
    if(!r.ok)throw new Error(`Supabase respondió ${r.status}: ${await r.text()}`);
    const lote=await r.json();todas.push(...lote);
    if(lote.length<500)break;
  }
  return todas;
}

// Trae los mensajes del día. Si la tabla aún no existe, sigue sin ellos.
async function traerMensajes(CFG){
  const url=(process.env.SUPABASE_URL||CFG.supabaseUrl||'').replace(/\/$/,'');
  const clave=process.env.SUPABASE_KEY||CFG.supabaseKey;
  try{
    const r=await fetch(`${url}/rest/v1/mensajes?select=*&order=id`,{headers:{apikey:clave}});
    if(!r.ok)throw new Error(`Supabase respondió ${r.status}`);
    return await r.json();
  }catch(e){console.warn('Aviso: no se pudieron leer los mensajes del día ('+e.message+'). Se usa el subtítulo de sitio.config.json.');return [];}
}

async function construir(opciones={}){
  const CFG=JSON.parse(fs.readFileSync(path.join(RAIZ,'sitio.config.json'),'utf8'));
  const URL_SITIO=(CFG.urlSitio||(process.env.VERCEL_PROJECT_PRODUCTION_URL?'https://'+process.env.VERCEL_PROJECT_PRODUCTION_URL:'')).replace(/\/$/,'');
  const columnas=ordenar(opciones.local
    ?JSON.parse(fs.readFileSync(opciones.local,'utf8').replace(/^\uFEFF/,''))
    :await traerColumnas(CFG));
  // Mensajes del día: van a la portada los de días especiales desde ayer, los de media semana
  // de las últimas semanas (más el último anterior, por si una media semana queda vacía) y los
  // antiguos sin fecha. El navegador elige el de hoy (hora de Chile), sin volver a publicar.
  const ayer=N.hoyChile(new Date(Date.now()-864e5)),desdeBloques=N.sumarDias(N.inicioBloque(ayer),-28);
  const todosMsj=(opciones.mensajes?JSON.parse(fs.readFileSync(opciones.mensajes,'utf8')):opciones.local?[]:await traerMensajes(CFG))
    .filter(m=>m&&String(m.texto||'').trim()).map(m=>({id:m.id,texto:String(m.texto).trim(),fecha:m.fecha||null,tipo:m.tipo==='bloque'?'bloque':'dia'}));
  const viejoBloque=todosMsj.filter(m=>m.tipo==='bloque'&&m.fecha<desdeBloques).sort((a,b)=>a.fecha<b.fecha?-1:1).pop();
  const mensajes=todosMsj.filter(m=>!m.fecha||(m.tipo==='dia'?m.fecha>=ayer:m.fecha>=desdeBloques)||m===viejoBloque);
  const msjHoy=N.mensajeDelDia(mensajes,N.hoyChile());
  if(!columnas.length)console.warn('Aviso: no hay columnas todavía. Se publica el sitio vacío (con el panel en /admin/).');
  columnas.forEach(c=>{c.resumen=c.bajada||recorte(c.texto,200);});
  const anios=columnas.map(c=>c.anio).filter(Boolean);
  const rango=anios.length?`${Math.min(...anios)} y ${Math.max(...anios)}`:'';
  const urlCol=c=>`columnas/${c.id}.html`;
  const presentacion=fs.existsSync(path.join(RAIZ,'presentacion.md'))?fs.readFileSync(path.join(RAIZ,'presentacion.md'),'utf8').replace(/\r\n?/g,'\n').trim():'';

  // Letras del sitio: se sirven desde el mismo sitio (carpeta fuentes) y se piden apenas empieza
  // a cargar la página, para que las tarjetas no se vean primero con otra letra y luego cambien.
  const FUENTES=pre=>['old-standard-tt-700','libre-baskerville-400','libre-baskerville-400-italic']
    .map(f=>`<link rel="preload" href="${pre}fuentes/${f}.woff2" as="font" type="font/woff2" crossorigin>`).join('\n');
  const ANALITICA=CFG.goatcounter?`<script data-goatcounter="https://${esc(CFG.goatcounter)}.goatcounter.com/count" async src="https://gc.zgo.at/count.js"></script>`:'';
  // Imagen que muestran Google, WhatsApp y Facebook al compartir un enlace (la foto del autor o la de la presentación)
  const IMAGEN=URL_SITIO?(fs.existsSync(path.join(RAIZ,'plantilla','presentacion.jpg'))?`${URL_SITIO}/presentacion.jpg`:fs.existsSync(path.join(RAIZ,'plantilla','autor.jpg'))?`${URL_SITIO}/autor.jpg`:''):'';
  const AUTOR_LD={"@type":"Person",name:CFG.autor,url:URL_SITIO?`${URL_SITIO}/el-autor.html`:undefined};
  const NAV=[['index.html','Portada'],['el-autor.html','El autor'],['buscar.html','Buscar'],['contacto.html','Contacto']];

  function pagina({ruta,titulo,tituloCompleto,descripcion,cuerpo,portada=false,extraHead='',scripts='',tipo='website'}){
    const pre='../'.repeat(ruta.split('/').length-1);
    const canon=URL_SITIO?`${URL_SITIO}/${ruta==='index.html'?'':ruta}`:'';
    const nav=NAV.map(([h,t])=>`<a href="${pre}${h}"${h===ruta?' aria-current="page"':''}>${t}</a>`).join('');
    const mast=portada
      ?`<header class="mast"><h1 class="nombre">${ICONO}${esc(CFG.titulo)}</h1><p class="dia" id="mensaje-dia"${msjHoy||CFG.subtitulo?'':' hidden'}>${esc(msjHoy?msjHoy.texto:CFG.subtitulo)}</p>${mensajes.length?`<script>(function(){const M=${JSON.stringify(mensajes).replace(/</g,'\\u003c')};
${N.hoyChile.toString()}
${N.mensajeDelDia.toString()}
const m=mensajeDelDia(M,hoyChile()),p=document.getElementById('mensaje-dia');if(m&&p){p.textContent=m.texto;p.hidden=false;}})();</script>`:''}${presentacion?'<button type="button" class="abrir-pres" id="abrir-pres" aria-haspopup="dialog">Leer la presentación</button>':''}</header>`
      :`<header class="mast chica"><a class="nombre" href="${pre}index.html">${ICONO}${esc(CFG.titulo)}</a></header>`;
    const desc=descripcion||CFG.descripcion;
    return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(tituloCompleto||(titulo?`${titulo} · ${CFG.titulo}`:CFG.titulo))}</title>
<meta name="description" content="${esc(desc)}">
${canon?`<link rel="canonical" href="${esc(canon)}">\n<meta property="og:url" content="${esc(canon)}">`:''}
<meta property="og:site_name" content="${esc(CFG.titulo)}">
<meta property="og:title" content="${esc(titulo||CFG.titulo)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:locale" content="es_CL">
${tipo==='website'?'<meta property="og:type" content="website">':''}
${IMAGEN?`<meta property="og:image" content="${esc(IMAGEN)}">\n<meta name="twitter:card" content="summary_large_image">`:'<meta name="twitter:card" content="summary">'}
${portada&&CFG.googleVerificacion?`<meta name="google-site-verification" content="${esc(CFG.googleVerificacion)}">`:''}
${FUENTES(pre)}
<link rel="icon" href="${pre}favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${pre}estilos.css">
${extraHead}
${ANALITICA}
</head>
<body${portada?' class="portada"':''}>
<div class="page">
${mast}
<nav class="site-nav" aria-label="Principal">${nav}</nav>
<main>
${cuerpo}
</main>
<footer class="site-foot">${esc(CFG.titulo)}, columnas de ${esc(CFG.autor)}<span class="sep"> · </span><span class="contacto"><a href="${pre}todas.html">Todas las columnas</a></span><span class="sep"> · </span><span class="contacto"><a href="${pre}contacto.html">Escríbanos</a></span></footer>
</div>
<script>try{history.scrollRestoration='manual'}catch(e){}addEventListener('pageshow',()=>{if(!location.hash)scrollTo(0,0)});</script>
${scripts}
</body>
</html>
`;
  }

  fs.rmSync(SALIDA,{recursive:true,force:true});
  fs.mkdirSync(path.join(SALIDA,'columnas'),{recursive:true});
  const escribir=(ruta,html)=>fs.writeFileSync(path.join(SALIDA,ruta),html);
  fs.copyFileSync(path.join(RAIZ,'plantilla','estilos.css'),path.join(SALIDA,'estilos.css'));
  fs.copyFileSync(path.join(RAIZ,'plantilla','carrusel.js'),path.join(SALIDA,'carrusel.js'));
  fs.mkdirSync(path.join(SALIDA,'fuentes'),{recursive:true});
  for(const f of fs.readdirSync(path.join(RAIZ,'plantilla','fuentes')))fs.copyFileSync(path.join(RAIZ,'plantilla','fuentes',f),path.join(SALIDA,'fuentes',f));
  const fotoPres=fs.existsSync(path.join(RAIZ,'plantilla','presentacion.jpg'));
  if(fotoPres)fs.copyFileSync(path.join(RAIZ,'plantilla','presentacion.jpg'),path.join(SALIDA,'presentacion.jpg'));
  fs.writeFileSync(path.join(SALIDA,'favicon.svg'),ICONO_SVG(' xmlns="http://www.w3.org/2000/svg"'));

  // ---------- Portada ----------
  // Carrusel de la portada: la última columna subida primero (si dos tienen la misma fecha de subida, queda el orden por fecha de escritura)
  const porSubida=columnas.map((c,i)=>[c,i]).sort((x,y)=>String(y[0].creado||'').localeCompare(String(x[0].creado||''))||x[1]-y[1]).map(x=>x[0]);
  const tarjetas=porSubida.map((c,i)=>`<li class="slide"><article class="card k${i%4}">${c.anio?`<span class="yr">${esc(c.anio)}</span>`:''}${c.tema?`<span class="tag">${esc(c.tema)}</span>`:''}<h3>${esc(c.titulo)}</h3><p${c.bajada?' class="bj"':''}>${esc(recorte(c.resumen,230))}</p><a class="more" href="${urlCol(c)}">Leer columna</a></article></li>`).join('\n');
  escribir('index.html',pagina({ruta:'index.html',portada:true,cuerpo:`
<section aria-labelledby="t-col">
  <div class="head">
    <div><h2 id="t-col">Columnas</h2>${rango?`<p>Escritas entre ${rango}</p>`:''}</div>
    <div class="arrows">
      <button class="btn" id="prev" aria-label="Columna anterior">${flecha('M13 3L6 10l7 7')}</button>
      <button class="btn" id="next" aria-label="Columna siguiente">${flecha('M7 3l7 7-7 7')}</button>
    </div>
  </div>
  <div class="carousel" id="carousel" role="region" aria-roledescription="carrusel" aria-label="Columnas" data-segundos="${+CFG.segundosPorTarjeta||10}">
    <div class="viewport" id="viewport"><ul class="track" id="track">
${tarjetas}
    </ul></div>
    <script>/* Orden al azar en cada visita (Fisher-Yates). Va justo después de la lista para que
      se ejecute antes de que el navegador la muestre: así no se ve primero el orden por fecha. */
    (function(){const t=document.getElementById('track'),l=[...t.children];
      for(let i=l.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[l[i],l[j]]=[l[j],l[i]];}
      l.forEach((li,i)=>{t.appendChild(li);const c=li.querySelector('.card');if(c)c.className=c.className.replace(/\\bk\\d\\b/,'k'+(i%4));});})();</script>
  </div>
</section>
${presentacion?`<dialog class="pres" id="pres" aria-labelledby="pres-t">
  <div class="cab"><h2 id="pres-t">Presentación</h2><button type="button" class="cerrar" id="cerrar-pres" aria-label="Cerrar la presentación">×</button></div>
  <div class="txt">${fotoPres?`<figure class="foto-pres"><img src="presentacion.jpg" alt="${esc(CFG.autor)} en su casa" width="900" height="1008" loading="lazy" decoding="async"></figure>`:''}${parrafos(presentacion)}</div>
</dialog>`:''}`,scripts:`<script src="carrusel.js"></script>
<script>(function(){const d=document.getElementById('pres'),a=document.getElementById('abrir-pres');if(!d||!a)return;
a.onclick=()=>{d.showModal();d.scrollTop=0;};document.getElementById('cerrar-pres').onclick=()=>d.close();
d.addEventListener('click',e=>{if(e.target===d)d.close();});})();</script>`,
  extraHead:`<script type="application/ld+json">${JSON.stringify({"@context":"https://schema.org","@type":"WebSite",name:CFG.titulo,description:CFG.descripcion,inLanguage:"es-CL",url:URL_SITIO||undefined})}</script>`}));

  // Columnas relacionadas: primero las del mismo tema; si faltan, las escritas en años más cercanos.
  function relacionadas(c,n=4){
    const otras=columnas.filter(o=>o!==c);
    const dist=o=>Math.abs((o.anio||3000)-(c.anio||3000));
    const mismo=c.tema?otras.filter(o=>o.tema===c.tema).sort((a,b)=>dist(a)-dist(b)):[];
    const resto=otras.filter(o=>!mismo.includes(o)).sort((a,b)=>dist(a)-dist(b)||a.titulo.localeCompare(b.titulo,'es'));
    return [...mismo,...resto].slice(0,n);
  }
  // ---------- Una página por columna ----------
  columnas.forEach((c,i)=>{
    const ant=columnas[i-1],sig=columnas[i+1];
    const fechaISO=c.anio?`${c.anio}${c.mes?'-'+String(c.mes).padStart(2,'0'):''}`:undefined;
    const ld={"@context":"https://schema.org","@type":"Article",headline:c.titulo,description:c.resumen,author:AUTOR_LD,image:IMAGEN||undefined,
      dateModified:c.actualizado||undefined,keywords:c.tema||undefined,isPartOf:{"@type":"WebSite",name:CFG.titulo,url:URL_SITIO||undefined},
      datePublished:fechaISO,articleSection:c.tema||undefined,inLanguage:"es-CL",wordCount:(c.texto||'').split(/\s+/).length,
      publisher:{"@type":"Organization",name:CFG.titulo},mainEntityOfPage:URL_SITIO?`${URL_SITIO}/${urlCol(c)}`:undefined};
    // Una cita o nota de varios párrafos (mismo "grupo") va en un solo recuadro, con un <p> por párrafo.
    const bloques=[];
    for(const b of c.cuerpo||[]){
      const prev=bloques[bloques.length-1];
      if(b.grupo!=null&&prev&&prev.tipo===b.tipo&&prev.grupo===b.grupo)prev.html.push(b.html);
      else bloques.push({tipo:b.tipo,grupo:b.grupo,html:[b.html]});
    }
    const dentro=b=>b.html.length>1?b.html.map(h=>`<p>${h}</p>`).join(''):b.html[0];
    const cuerpoHtml=bloques.map(b=>b.tipo==='h'?`<h2>${b.html[0]}</h2>`:b.tipo==='nota'?`<aside class="nota">${dentro(b)}</aside>`:b.tipo==='cita'?`<blockquote>${dentro(b)}</blockquote>`:`<p>${b.html[0]}</p>`).join('\n');
    escribir(urlCol(c),pagina({ruta:urlCol(c),titulo:c.titulo,tituloCompleto:`${c.titulo} · ${CFG.autor} | ${CFG.titulo}`,tipo:'article',descripcion:recorte(c.resumen,160),
      extraHead:`<meta property="og:type" content="article">\n<script type="application/ld+json">${JSON.stringify(ld).replace(/</g,'\\u003c')}</script>`,
      cuerpo:`
<article class="columna">
  <div class="meta">${c.tema?`<span class="tag">${esc(c.tema)}</span>`:''}${c.fecha&&c.anio?`<span>${esc(c.fecha)}</span>`:''}</div>
  <h1>${esc(c.titulo)}</h1>
  ${c.bajada?`<p class="bajada">${esc(c.bajada)}</p>`:''}
  ${(c.epigrafe||[]).length?`<blockquote class="epigrafe">${c.epigrafe.map(e=>`<p>${e}</p>`).join('')}</blockquote>`:''}
  ${(c.notas||[]).map(n=>`<aside class="nota">${esc(n)}</aside>`).join('\n')}
  <div class="cuerpo">
${cuerpoHtml}
  </div>
</article>
${(()=>{const rel=relacionadas(c);return rel.length?`<aside class="relacionadas" aria-labelledby="rel-${i}"><h2 id="rel-${i}">${c.tema?`Más sobre ${esc(c.tema)}`:'También de esos años'}</h2><ul>${rel.map(o=>`<li><a href="${o.id}.html">${esc(o.titulo)}</a>${o.anio?` <span>${esc(o.anio)}</span>`:''}</li>`).join('')}</ul></aside>`:'';})()}
<nav class="navcol" aria-label="Otras columnas">
  ${ant?`<a href="${ant.id}.html">← Anterior<b>${esc(ant.titulo)}</b></a>`:'<span></span>'}
  ${sig?`<a class="sig" href="${sig.id}.html">Siguiente →<b>${esc(sig.titulo)}</b></a>`:''}
</nav>`}));
  });

  // ---------- El autor (texto en autor.md) ----------
  const autorTxt=fs.existsSync(path.join(RAIZ,'autor.md'))?fs.readFileSync(path.join(RAIZ,'autor.md'),'utf8').replace(/\r\n?/g,'\n'):'';
  // Si hay foto (plantilla/autor.jpg), el primer párrafo de autor.md es su pie de foto y el resto va debajo.
  const hayFoto=fs.existsSync(path.join(RAIZ,'plantilla','autor.jpg'));
  if(hayFoto)fs.copyFileSync(path.join(RAIZ,'plantilla','autor.jpg'),path.join(SALIDA,'autor.jpg'));
  const [pie,...restoAutor]=autorTxt.trim().split(/\n\s*\n/);
  // Entrevista (entrevista.md): "# título", "> bajada", párrafos de introducción y luego, por cada pregunta,
  // "## N. Título", "P: pregunta" y "R: respuesta" (la respuesta puede seguir en más párrafos). Sin respuesta: "pendiente".
  const entrevista=(()=>{
    const f=path.join(RAIZ,'entrevista.md');
    if(!fs.existsSync(f))return '';
    const bloques=fs.readFileSync(f,'utf8').replace(/\r\n?/g,'\n').split(/\n\s*\n/).map(b=>b.trim().replace(/\s*\n\s*/g,' ')).filter(Boolean);
    let titulo='',bajada='',fecha='';const intro=[],preguntas=[];let q=null,enRespuesta=false;
    for(const b of bloques){
      let m;
      if((m=b.match(/^#\s+(.+)$/))&&!b.startsWith('##')){titulo=m[1];continue;}
      if((m=b.match(/^>\s*(.+)$/))){bajada=m[1];continue;}
      if(!q&&(m=b.match(/^Fecha:\s*(.+)$/i))){fecha=m[1];continue;}
      if((m=b.match(/^##\s+(?:(\d+)\.\s*)?(.+)$/))){q={n:m[1]||'',t:m[2],p:'',r:[]};preguntas.push(q);enRespuesta=false;continue;}
      if(q&&(m=b.match(/^P:\s*(.*)$/i))){q.p=m[1];enRespuesta=false;continue;}
      if(q&&(m=b.match(/^R:\s*(.*)$/i))){if(m[1])q.r.push(m[1]);enRespuesta=true;continue;}
      if(q){if(enRespuesta)q.r.push(b);else if(!q.p)q.p=b;else{q.r.push(b);enRespuesta=true;}continue;}
      intro.push(b);
    }
    if(!titulo&&!preguntas.length)return '';
    const p=t=>`<p>${esc(t)}</p>`;
    return `<section class="entrevista" id="entrevista" aria-labelledby="ent-t">
  <p class="kicker">Entrevista${fecha?` · ${esc(fecha)}`:''}</p>
  <h2 id="ent-t">${esc(titulo)}</h2>
  ${bajada?`<p class="bajada">${esc(bajada)}</p>`:''}
  <div class="intro">${intro.map(p).join('')}</div>
  <ol class="preguntas">
${preguntas.map(x=>`    <li><h3>${x.n?`<span class="n">${esc(x.n)}</span>`:''}${esc(x.t)}</h3>
      ${x.p?`<p class="pregunta">${esc(x.p)}</p>`:''}
      ${x.r.length?`<div class="respuesta">${x.r.map(p).join('')}</div>`:'<p class="pendiente">Respuesta pendiente</p>'}</li>`).join('\n')}
  </ol>
</section>`;
  })();
  // Página del autor: foto (con su pie) a la izquierda; a la derecha el nombre, el resto de autor.md y la entrevista.
  escribir('el-autor.html',pagina({ruta:'el-autor.html',titulo:'El autor',tituloCompleto:`${CFG.autor}, el autor · ${CFG.titulo}`,tipo:'profile',
    extraHead:`<meta property="og:type" content="profile">\n<script type="application/ld+json">${JSON.stringify({"@context":"https://schema.org","@type":"ProfilePage",mainEntity:{...AUTOR_LD,image:hayFoto&&URL_SITIO?`${URL_SITIO}/autor.jpg`:undefined,description:pie?recorte(pie,300):undefined}}).replace(/</g,'\\u003c')}</script>`,descripcion:hayFoto&&pie?recorte(pie,160):`Sobre ${CFG.autor}.`,cuerpo:`
<article class="columna autor">
  <div class="autor-2col">
    ${hayFoto?`<figure class="foto-autor-lat"><img src="autor.jpg" alt="${esc(pie||CFG.autor)}" width="720" height="1378" decoding="async">${pie?`<figcaption>${esc(pie.replace(/\s*\n\s*/g,' '))}</figcaption>`:''}</figure>`:''}
    <div class="autor-cuerpo">
      <h1>${esc(CFG.autor)}</h1>
      ${parrafos((hayFoto?restoAutor.join('\n\n'):autorTxt)||'')}
      ${entrevista}
    </div>
  </div>
</article>`}));

  // ---------- Contacto: formulario. El mensaje se guarda en Supabase (se lee en el panel → Contacto)
  // y además se envía un aviso por correo con FormSubmit (formsubmit.co) a CFG.avisoContacto o CFG.contacto.
  const urlSB=(process.env.SUPABASE_URL||CFG.supabaseUrl||'').replace(/\/$/,''),claveSB=process.env.SUPABASE_KEY||CFG.supabaseKey;
  const aviso=String(CFG.avisoContacto||CFG.contacto||'').trim();
  escribir('contacto.html',pagina({ruta:'contacto.html',titulo:'Contacto',descripcion:`Escríbale a ${CFG.autor}.`,cuerpo:`
<article class="columna contacto-pag">
  <h1>Contacto</h1>
  <p class="bajada">¿Quiere comentar una columna, proponer un tema o simplemente saludar? Escriba aquí su mensaje y le responderemos al correo que nos indique.</p>
  <form class="form-contacto" id="f-contacto" novalidate>
    <label for="c-nombre">Nombre</label>
    <input id="c-nombre" name="nombre" type="text" autocomplete="name" maxlength="120" required>
    <label for="c-correo">Correo <span class="opc">(para poder responderle)</span></label>
    <input id="c-correo" name="correo" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" maxlength="200" required aria-describedby="c-correo-ayuda">
    <p class="ayuda-campo" id="c-correo-ayuda" aria-live="polite"></p>
    <label for="c-mensaje">Mensaje</label>
    <textarea id="c-mensaje" name="mensaje" rows="5" maxlength="5000" required></textarea>
    <div class="trampa" aria-hidden="true"><label for="c-web">No completar</label><input id="c-web" name="web" type="text" tabindex="-1" autocomplete="off"></div>
    <button class="boton" type="submit" id="c-enviar">Enviar mensaje</button>
    <p class="msg-form" id="c-msg" role="status" aria-live="polite"></p>
  </form>
  <div class="gracias" id="c-gracias" hidden>
    <h2>¡Gracias por escribir!</h2>
    <p>Su mensaje llegó bien. Le responderemos al correo que nos indicó.</p>
    <p><a class="boton claro" href="index.html">Volver a la portada</a></p>
  </div>
</article>`,scripts:`<script>(function(){
const SB=${JSON.stringify({url:urlSB,clave:claveSB,aviso})};
const f=document.getElementById('f-contacto'),msg=document.getElementById('c-msg'),btn=document.getElementById('c-enviar');
const t0=Date.now();
function error(t,campo){msg.className='msg-form error';msg.textContent=t;if(campo)campo.focus();}
// Revisión del correo: formato válido y sugerencia si el dominio parece mal escrito (gmial.com → gmail.com)
const DOMINIOS={'gmail.com':['gmial.com','gmai.com','gmal.com','gnail.com','gmaill.com','gamil.com','gmail.co','gmail.con','gmail.cl','gmail.cm','gmail.om','gmail.comm','gmil.com'],
  'hotmail.com':['hotmial.com','hotmal.com','hotmai.com','hotmail.co','hotmail.con','hotmil.com','hotamil.com','hotmail.cm'],
  'outlook.com':['outlok.com','outlook.co','outlook.con','outllok.com'],'yahoo.com':['yaho.com','yahoo.co','yahoo.con','yahooo.com'],
  'yahoo.es':['yaho.es'],'live.cl':['live.cll'],'icloud.com':['iclod.com','icloud.co','icloud.con']};
const correo=f.correo,ayuda=document.getElementById('c-correo-ayuda');let tocado=false;
function revisarCorreo(mostrar){
  const v=correo.value.trim().toLowerCase();let txt='',ok=true,sug='';
  if(!v){ok=false;txt='Escriba su correo para poder responderle.';}
  else if(/\\s/.test(v)){ok=false;txt='El correo no puede tener espacios.';}
  else if(!v.includes('@')){ok=false;txt='Al correo le falta la @ (por ejemplo: nombre@gmail.com).';}
  else if(!/^[^@]+@[^@]+$/.test(v)){ok=false;txt='El correo tiene más de una @.';}
  else if(!/^[a-z0-9._%+-]+@[a-z0-9-]+(\\.[a-z0-9-]+)*\\.[a-z]{2,}$/.test(v)){ok=false;txt='Revise el correo: debe ser como nombre@gmail.com';}
  if(ok){const d=v.split('@')[1];for(const [bueno,malos] of Object.entries(DOMINIOS))if(malos.includes(d))sug=v.split('@')[0]+'@'+bueno;}
  correo.setAttribute('aria-invalid',ok?'false':'true');correo.classList.toggle('mal',!ok&&mostrar);correo.classList.toggle('bien',ok&&!sug&&!!v);
  if(mostrar){ayuda.className='ayuda-campo'+(ok?'':' error');
    ayuda.innerHTML='';if(!ok)ayuda.textContent=txt;
    else if(sug){ayuda.append('¿Quiso decir ');const b=document.createElement('button');b.type='button';b.className='sugerencia';b.textContent=sug;
      b.onclick=()=>{correo.value=sug;revisarCorreo(true);correo.focus();};ayuda.append(b,'?');}}
  return ok;
}
correo.addEventListener('blur',()=>{if(correo.value.trim()){tocado=true;revisarCorreo(true);}});
correo.addEventListener('input',()=>{if(tocado)revisarCorreo(true);});
f.addEventListener('submit',async e=>{
  e.preventDefault();
  const nombre=f.nombre.value.trim(),correo=f.correo.value.trim(),mensaje=f.mensaje.value.trim();
  if(!nombre)return error('Escriba su nombre.',f.nombre);
  tocado=true;if(!revisarCorreo(true))return error('Revise el correo antes de enviar.',f.correo);
  if(!mensaje)return error('Escriba su mensaje.',f.mensaje);
  // trampa para programas de spam: un campo oculto que las personas no llenan, o un envío demasiado rápido
  if(f.web.value||Date.now()-t0<3000){f.hidden=true;document.getElementById('c-gracias').hidden=false;return;}
  btn.disabled=true;msg.className='msg-form';msg.textContent='Enviando…';
  try{
    const r=await fetch(SB.url+'/rest/v1/contactos',{method:'POST',headers:{apikey:SB.clave,'Content-Type':'application/json',Prefer:'return=minimal'},body:JSON.stringify({nombre,correo,mensaje})});
    if(!r.ok)throw new Error(r.status);
    if(SB.aviso)fetch('https://formsubmit.co/ajax/'+encodeURIComponent(SB.aviso),{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},
      body:JSON.stringify({_subject:'Nuevo mensaje en Camino al andar',_template:'table',_captcha:'false',_replyto:correo,Nombre:nombre,Correo:correo,Mensaje:mensaje})}).catch(()=>{});
    f.hidden=true;const g=document.getElementById('c-gracias');g.hidden=false;g.querySelector('h2').setAttribute('tabindex','-1');g.querySelector('h2').focus();
  }catch(err){btn.disabled=false;error('No se pudo enviar. Revise su conexión a internet e inténtelo de nuevo en unos minutos.');}
});
})();</script>`}));

  // ---------- Buscar (en el navegador, sin servidor) ----------
  const indice=columnas.map(c=>({t:c.titulo,a:c.anio||'',f:c.fecha||'',r:recorte(c.resumen,200),u:urlCol(c),x:`${c.bajada||''} ${c.tema||''} ${c.texto||''}`}));
  escribir('buscar.html',pagina({ruta:'buscar.html',titulo:'Buscar',descripcion:`Buscar entre las columnas de ${CFG.autor}.`,cuerpo:`
<div class="buscar-cab">
  <div><h1>Buscar</h1><p>Busca por palabra, título o año</p></div>
  <form class="buscar-form" role="search" onsubmit="return false"><label class="oculto" for="q">Buscar columnas</label>
    <input class="buscador" id="q" type="search" placeholder="Escribe una palabra…" autocomplete="off"></form>
</div>
<p class="contador" id="n" aria-live="polite"></p>
<ul class="lista" id="res"></ul>
<nav class="paginas" id="pag" aria-label="Páginas de resultados"></nav>`,scripts:`<script>
const POR_PAGINA=10;
const D=${JSON.stringify(indice).replace(/</g,'\\u003c')};
const norm=s=>String(s).normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').toLowerCase();
D.forEach(d=>d.z=norm([d.t,d.a,d.f,d.x].join(' ')));
const q=document.getElementById('q'),res=document.getElementById('res'),n=document.getElementById('n'),pag=document.getElementById('pag');
const e=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
let pagina=1;
// Lista de números a mostrar: siempre la primera, la última y las vecinas de la actual (1 … 4 5 6 … 15)
function numeros(actual,total){const s=new Set([1,total,actual-1,actual,actual+1]);const l=[...s].filter(x=>x>=1&&x<=total).sort((a,b)=>a-b);
  const out=[];l.forEach((x,i)=>{if(i&&x-l[i-1]>1)out.push('…');out.push(x);});return out;}
function mostrar({subir=false,guardar=true}={}){
  const p=norm(q.value).split(/\\s+/).filter(Boolean);const r=p.length?D.filter(d=>p.every(w=>d.z.includes(w))):D;
  const total=Math.max(1,Math.ceil(r.length/POR_PAGINA));if(pagina>total)pagina=total;if(pagina<1)pagina=1;
  const desde=(pagina-1)*POR_PAGINA,trozo=r.slice(desde,desde+POR_PAGINA);
  n.textContent=r.length?(p.length?r.length+' resultado'+(r.length===1?'':'s'):r.length+' columnas')+(total>1?' · mostrando '+(desde+1)+' a '+(desde+trozo.length):''):'No hay columnas con esas palabras.';
  res.innerHTML=trozo.map(d=>'<li><span class="a">'+e(d.a)+'</span><span><a href="'+d.u+'">'+e(d.t)+'</a><small>'+e(d.r)+'</small></span></li>').join('');
  pag.innerHTML=total>1?'<button type="button" data-p="'+(pagina-1)+'"'+(pagina===1?' disabled':'')+' aria-label="Página anterior">← Anterior</button><span class="nums">'+
    numeros(pagina,total).map(x=>x==='…'?'<span class="puntos">…</span>':'<button type="button" data-p="'+x+'"'+(x===pagina?' aria-current="page"':'')+' aria-label="Página '+x+'">'+x+'</button>').join('')+
    '</span><button type="button" data-p="'+(pagina+1)+'"'+(pagina===total?' disabled':'')+' aria-label="Página siguiente">Siguiente →</button>':'';
  if(guardar){const u=new URLSearchParams();if(q.value.trim())u.set('q',q.value.trim());if(pagina>1)u.set('p',pagina);
    history.replaceState(null,'',location.pathname+(u.toString()?'?'+u:''));}
  if(subir)document.querySelector('.buscar-cab').scrollIntoView({behavior:'smooth',block:'start'});
}
let espera;
q.addEventListener('input',()=>{clearTimeout(espera);espera=setTimeout(()=>{pagina=1;mostrar();},150);});
pag.addEventListener('click',ev=>{const b=ev.target.closest('button[data-p]');if(!b||b.disabled)return;pagina=+b.dataset.p;mostrar({subir:true});});
const u=new URLSearchParams(location.search);if(u.get('q'))q.value=u.get('q');pagina=+u.get('p')||1;mostrar({guardar:false});
</script>`}));

  // ---------- Todas las columnas, por año (página fija: Google llega así a cada columna) ----------
  const porAnio=new Map();columnas.forEach(c=>{const k=c.anio||'Sin fecha';if(!porAnio.has(k))porAnio.set(k,[]);porAnio.get(k).push(c);});
  escribir('todas.html',pagina({ruta:'todas.html',titulo:'Todas las columnas',tituloCompleto:`Todas las columnas de ${CFG.autor} · ${CFG.titulo}`,
    descripcion:`Índice de las ${columnas.length} columnas de ${CFG.autor}${rango?`, escritas entre ${rango}`:''}, ordenadas por año.`,cuerpo:`
<article class="columna todas">
  <h1>Todas las columnas</h1>
  <p class="bajada">${columnas.length} columnas de ${esc(CFG.autor)}${rango?`, escritas entre ${rango}`:''}.</p>
  ${[...porAnio].map(([a,l])=>`<section><h2>${esc(a)}</h2><ul>${l.map(c=>`<li><a href="${urlCol(c)}">${esc(c.titulo)}</a>${c.tema?` <span class="tag">${esc(c.tema)}</span>`:''}</li>`).join('')}</ul></section>`).join('\n  ')}
</article>`}));

  // ---------- SEO: sitemap y robots ----------
  if(URL_SITIO){
    const hoy=new Date().toISOString().slice(0,10),dia=t=>t?String(t).slice(0,10):hoy;
    const urls=[['',hoy],['todas.html',hoy],['el-autor.html'],['contacto.html'],...columnas.map(c=>[urlCol(c),dia(c.actualizado)])];
    escribir('sitemap.xml',`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(([u,f])=>`  <url><loc>${esc(URL_SITIO+'/'+u)}</loc>${f?`<lastmod>${f}</lastmod>`:''}</url>`).join('\n')}\n</urlset>\n`);
  }
  escribir('robots.txt',`User-agent: *\nAllow: /\nDisallow: /admin/\n${URL_SITIO?`Sitemap: ${URL_SITIO}/sitemap.xml\n`:''}`);
  // ---------- Panel de administración (/admin/) ----------
  fs.mkdirSync(path.join(SALIDA,'admin'),{recursive:true});
  for(const f of ['index.html','panel.js'])fs.copyFileSync(path.join(RAIZ,'admin',f),path.join(SALIDA,'admin',f));
  fs.copyFileSync(path.join(RAIZ,'lib','nucleo.js'),path.join(SALIDA,'admin','nucleo.js'));
  escribir('admin/config.js',`window.CONFIG=${JSON.stringify({supabaseUrl:(process.env.SUPABASE_URL||CFG.supabaseUrl||'').replace(/\/$/,''),supabaseKey:process.env.SUPABASE_KEY||CFG.supabaseKey,sitio:CFG.titulo,advertencia:CFG.advertencia||'',correo:CFG.avisoContacto||CFG.contacto||''})};\n`);
  return columnas.length;
}

module.exports={construir};
if(require.main===module){
  const k=process.argv.indexOf('--local'),j=process.argv.indexOf('--mensajes');
  construir({local:k>0?process.argv[k+1]:undefined,mensajes:j>0?process.argv[j+1]:undefined})
    .then(n=>console.log(`Listo: ${n} columnas → carpeta "sitio".`))
    .catch(e=>{console.error('No se pudo armar el sitio: '+e.message);process.exit(1);});
}
