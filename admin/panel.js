// Panel de "Camino al andar": habla directamente con Supabase (sin librerías externas).
// La seguridad la dan los usuarios de Supabase y las reglas de la base de datos:
// sin sesión iniciada, nadie puede crear, editar ni borrar columnas.
(function(){
'use strict';
const C=window.CONFIG, N=window.Nucleo;
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const norm=s=>String(s).normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();

// ================= Supabase =================
// La sesión de Supabase es un JWT de 1 hora más un token de renovación. Si se marca "Mantener la sesión
// abierta en este equipo" se guarda en localStorage (sobrevive al cerrar el navegador); si no, en
// sessionStorage (se borra al cerrar la pestaña). "Salir" la borra de ambos y la cierra en Supabase.
// Por seguridad, la sesión dura como máximo 30 días desde que se entró con la contraseña
// (aunque se haya marcado "Mantener la sesión abierta"). Después hay que volver a entrar.
const CLAVE_SESION='cal-sesion',DIAS_SESION=30;
let recordar=false,vencida=false;
const sesionVencida=v=>v&&Date.now()-(v.inicio||0)>DIAS_SESION*864e5;
function leerSesion(){
  for(const st of ['localStorage','sessionStorage']){
    try{const v=JSON.parse(window[st].getItem(CLAVE_SESION)||'null');if(v&&v.refresh_token){
      if(sesionVencida(v)){window[st].removeItem(CLAVE_SESION);vencida=true;return null;}
      recordar=st==='localStorage';return v;}}catch{}
  }
  return null;
}
let sesion=leerSesion();
function guardarSesion(d){
  sesion=d?{access_token:d.access_token,refresh_token:d.refresh_token,expira:Date.now()+(d.expires_in||3600)*1000,email:(d.user&&d.user.email)||(sesion&&sesion.email)||'',inicio:(sesion&&sesion.inicio)||Date.now()}:null;
  try{
    localStorage.removeItem(CLAVE_SESION);sessionStorage.removeItem(CLAVE_SESION);
    if(sesion)(recordar?localStorage:sessionStorage).setItem(CLAVE_SESION,JSON.stringify(sesion));
  }catch{}
}
// Si el panel está abierto en otra pestaña y renueva el token o sale, esta pestaña se entera.
addEventListener('storage',e=>{
  if(e.key!==CLAVE_SESION||e.storageArea!==localStorage)return;
  if(e.newValue){try{sesion=JSON.parse(e.newValue);}catch{}}
  else if(sesion&&recordar){sesion=null;salirForzado();}
});
async function leerRespuesta(r){
  const t=await r.text();let d=null;try{d=t?JSON.parse(t):null;}catch{}
  if(!r.ok){
    const m=d&&(d.msg||d.message||d.error_description||d.error)||t||('Error '+r.status);
    const e=new Error(traducir(m));e.status=r.status;throw e;
  }
  return d;
}
function traducir(m){
  m=String(m);
  if(/invalid login credentials/i.test(m))return 'Correo o contraseña incorrectos.';
  if(/email not confirmed/i.test(m))return 'Este correo aún no está confirmado.';
  if(/password should be at least/i.test(m))return 'La contraseña es muy corta.';
  if(/same.*password|different from the old/i.test(m))return 'La contraseña nueva debe ser distinta de la actual.';
  if(/rate limit|too many/i.test(m))return 'Demasiados intentos. Espera unos minutos.';
  if(/jwt expired|invalid jwt/i.test(m))return 'Tu sesión terminó. Vuelve a entrar.';
  if(/row-level security|permission denied/i.test(m))return 'No tienes permiso para hacer esto. Vuelve a entrar.';
  if(/mensajes\.tipo|column.*tipo/i.test(m)&&/does not exist|could not find/i.test(m))return 'Falta actualizar la tabla de mensajes en Supabase: ejecuta el archivo supabase/mensajes-semanas.sql en el SQL Editor.';
  if(/mensajes/.test(m)&&/does not exist|could not find the table|PGRST205/i.test(m))return 'Falta crear la tabla de mensajes en Supabase: ejecuta el archivo supabase/mensajes.sql en el SQL Editor.';
  if(/mensajes_bloque_unico|duplicate key/i.test(m))return 'Otra persona guardó esa media semana recién. Recarga la página para ver su mensaje.';
  if(/failed to fetch|networkerror/i.test(m))return 'No hay conexión con el servidor. Revisa tu internet.';
  return m;
}
async function auth(ruta,cuerpo,{metodo='POST',conSesion=false}={}){
  const h={apikey:C.supabaseKey,'Content-Type':'application/json'};
  if(conSesion)h.Authorization='Bearer '+(await token());
  const r=await fetch(C.supabaseUrl+'/auth/v1/'+ruta,{method:metodo,headers:h,body:cuerpo?JSON.stringify(cuerpo):undefined});
  return leerRespuesta(r);
}
let renovando=null;
async function token(){
  if(!sesion)throw Object.assign(new Error('Tu sesión terminó. Vuelve a entrar.'),{status:401});
  if(sesionVencida(sesion)){guardarSesion(null);vencida=true;throw Object.assign(new Error(`Por seguridad, la sesión se cierra cada ${DIAS_SESION} días. Vuelve a entrar.`),{status:401});}
  if(Date.now()>sesion.expira-60000){
    const otra=leerSesion();if(otra&&otra.expira>sesion.expira)sesion=otra; // otra pestaña ya lo renovó
  }
  if(Date.now()>sesion.expira-60000){
    renovando=renovando||auth('token?grant_type=refresh_token',{refresh_token:sesion.refresh_token}).then(guardarSesion).finally(()=>renovando=null);
    try{await renovando;}catch(e){guardarSesion(null);throw Object.assign(new Error('Tu sesión terminó. Vuelve a entrar.'),{status:401});}
  }
  return sesion.access_token;
}
async function rest(ruta,{metodo='GET',cuerpo,prefer,headers={}}={}){
  const h={apikey:C.supabaseKey,Authorization:'Bearer '+(await token()),...headers};
  if(cuerpo!==undefined)h['Content-Type']='application/json';
  if(prefer)h.Prefer=prefer;
  const r=await fetch(C.supabaseUrl+'/rest/v1/'+ruta,{method:metodo,headers:h,body:cuerpo!==undefined?JSON.stringify(cuerpo):undefined});
  try{return await leerRespuesta(r);}catch(e){if(e.status===401)salirForzado();throw e;}
}
async function subirOriginal(id,archivo){
  const r=await fetch(`${C.supabaseUrl}/storage/v1/object/originales/${encodeURIComponent(id)}.docx`,{method:'POST',
    headers:{apikey:C.supabaseKey,Authorization:'Bearer '+(await token()),'x-upsert':'true','Content-Type':'application/vnd.openxmlformats-officedocument.wordprocessingml.document'},body:archivo});
  return leerRespuesta(r);
}
async function borrarOriginal(id){
  try{await fetch(`${C.supabaseUrl}/storage/v1/object/originales`,{method:'DELETE',
    headers:{apikey:C.supabaseKey,Authorization:'Bearer '+(await token()),'Content-Type':'application/json'},body:JSON.stringify({prefixes:[id+'.docx']})});}catch{}
}
const DB={
  lista:()=>rest('columnas?select=id,titulo,bajada,fecha,anio,mes,archivo,avisos,editado_en_panel,creado&order=anio.asc.nullslast,mes.asc.nullsfirst,titulo.asc'),
  textos:()=>rest('columnas?select=id,titulo,fecha,texto,editado_en_panel'),
  una:async id=>(await rest('columnas?select=*&id=eq.'+encodeURIComponent(id)))[0]||null,
  guardar:regs=>rest('columnas?on_conflict=id',{metodo:'POST',cuerpo:regs,prefer:'resolution=merge-duplicates,return=representation'}),
  cambiar:async(id,campos)=>(await rest('columnas?id=eq.'+encodeURIComponent(id),{metodo:'PATCH',cuerpo:campos,prefer:'return=representation'}))[0],
  borrar:id=>rest('columnas?id=eq.'+encodeURIComponent(id),{metodo:'DELETE'}),
  todas:async()=>{const t=[];for(let d=0;;d+=500){const l=await rest(`columnas?select=*&order=id&offset=${d}&limit=500`);t.push(...l);if(l.length<500)return t;}},
  ajuste:async k=>((await rest('ajustes?select=valor&clave=eq.'+k))[0]||{}).valor||'',
  mensajes:()=>rest('mensajes?select=id,texto,fecha,tipo,actualizado_por&order=id'),
  nuevoMensaje:m=>rest('mensajes',{metodo:'POST',cuerpo:[m],prefer:'return=representation'}),
  cambiarMensaje:async(id,m)=>(await rest('mensajes?id=eq.'+id,{metodo:'PATCH',cuerpo:m,prefer:'return=representation'}))[0],
  borrarMensaje:id=>rest('mensajes?id=eq.'+id,{metodo:'DELETE'}),
  contactos:()=>rest('contactos?select=id,nombre,correo,mensaje,leido,creado&order=creado.desc'),
  sinLeer:async()=>(await rest('contactos?select=id&leido=eq.false')).length,
  marcarContacto:(id,leido)=>rest('contactos?id=eq.'+id,{metodo:'PATCH',cuerpo:{leido}}),
  borrarContacto:id=>rest('contactos?id=eq.'+id,{metodo:'DELETE'}),
  fijarAjuste:(k,v)=>rest('ajustes?on_conflict=clave',{metodo:'POST',cuerpo:[{clave:k,valor:v}],prefer:'resolution=merge-duplicates'})
};

// ================= Publicación en Vercel =================
let hook='',timerPub=null,cuentaPub=0;
const ESPERA_PUB=20;
function barraPub(txt,clase,boton=true){const b=$('#publicar');b.hidden=false;b.className='publicar '+(clase||'');$('#pub-txt').textContent=txt;$('#pub-ahora').hidden=!boton;}
function hayCambios(){
  olvidarTextos(); // el buscador vuelve a pedir los textos con los cambios
  if(!hook){barraPub('Los cambios quedaron guardados. Para que el sitio se actualice solo, agrega la dirección de publicación en Ajustes.','error',false);return;}
  clearInterval(timerPub);cuentaPub=ESPERA_PUB;
  const tic=()=>{if(cuentaPub<=0){clearInterval(timerPub);publicar();return;}barraPub(`Cambios guardados. Se publicarán en el sitio en ${cuentaPub} s…`,'pendiente');cuentaPub--;};
  tic();timerPub=setInterval(tic,1000);
}
async function publicar(){
  clearInterval(timerPub);
  if(!hook){barraPub('Falta la dirección de publicación (Ajustes).','error',false);return;}
  try{
    await fetch(hook,{method:'POST',mode:'no-cors'});
    barraPub('Publicando… el sitio estará al día en uno o dos minutos.','ok',false);
    setTimeout(()=>{if($('#publicar').classList.contains('ok'))$('#publicar').hidden=true;},90000);
  }catch(e){barraPub('No se pudo avisar a Vercel: '+traducir(e.message),'error');}
}
$('#pub-ahora').onclick=publicar;
addEventListener('beforeunload',e=>{if(cuentaPub>0||sucio||[...document.querySelectorAll('#m-semanas textarea')].some(t=>t.value!==t.dataset.orig)){e.preventDefault();e.returnValue='';}});

// ================= Vistas =================
function mostrar(v){
  for(const id of ['v-acceso','v-lista','v-editor','v-mensajes','v-contacto'])$('#'+id).hidden=id!==v;
  $('#acciones').hidden=v==='v-acceso';
  // la sección en la que estás queda marcada en oscuro
  const marcado=v==='v-mensajes'?'#b-mensajes':v==='v-contacto'?'#b-contacto':'#b-columnas';
  for(const b of ['#b-columnas','#b-mensajes','#b-contacto'])b===marcado?$(b).setAttribute('aria-current','page'):$(b).removeAttribute('aria-current');
}
function formAcceso(f){for(const id of ['f-entrar','f-recuperar','f-nueva'])$('#'+id).hidden=id!==f;mostrar('v-acceso');const i=$('#'+f+' input');if(i)i.focus();}
function salirForzado(){guardarSesion(null);formAcceso('f-entrar');$('#a-msg').textContent=vencida?`Por seguridad, la sesión se cierra cada ${DIAS_SESION} días. Vuelve a entrar.`:'Tu sesión terminó. Vuelve a entrar.';vencida=false;}

$('#f-entrar').addEventListener('submit',async e=>{
  e.preventDefault();$('#a-msg').textContent='';$('#a-boton').disabled=true;
  recordar=$('#a-recordar').checked;
  try{const d=await auth('token?grant_type=password',{email:$('#a-correo').value.trim(),password:$('#a-clave').value});sesion=null;guardarSesion(d);$('#a-clave').value='';await iniciar();}
  catch(err){$('#a-msg').textContent=err.message;}
  finally{$('#a-boton').disabled=false;}
});
$('#a-olvide').onclick=()=>{$('#r-correo').value=$('#a-correo').value;$('#r-msg').textContent='';formAcceso('f-recuperar');};
$('#r-volver').onclick=()=>formAcceso('f-entrar');
$('#f-recuperar').addEventListener('submit',async e=>{
  e.preventDefault();const m=$('#r-msg');m.className='msg';m.textContent='';
  try{await auth('recover?redirect_to='+encodeURIComponent(location.origin+location.pathname),{email:$('#r-correo').value.trim()});
    m.className='msg ok';m.textContent='Listo. Si el correo está registrado, te llegará un enlace en unos minutos (revisa también la carpeta de spam).';}
  catch(err){m.textContent=err.message;}
});
$('#f-nueva').addEventListener('submit',async e=>{
  e.preventDefault();const m=$('#n-msg');m.textContent='';
  if($('#n-clave').value!==$('#n-clave2').value){m.textContent='Las contraseñas no coinciden.';return;}
  try{await auth('user',{password:$('#n-clave').value},{metodo:'PUT',conSesion:true});await iniciar();}
  catch(err){m.textContent=err.message;}
});
$('#b-salir').onclick=async()=>{
  if(sucio){estado('Guarda los cambios antes de salir.','error');return;}
  try{await auth('logout',null,{conSesion:true});}catch{}
  guardarSesion(null);location.hash='';formAcceso('f-entrar');
};

// Cambiar contraseña
const dc=$('#d-clave'),da=$('#d-ajustes');
document.querySelectorAll('[data-cerrar]').forEach(b=>b.onclick=()=>b.closest('dialog').close());
$('#b-clave').onclick=()=>{$('#f-clave').reset();$('#c-msg').textContent='';dc.showModal();};
$('#f-clave').addEventListener('submit',async e=>{
  e.preventDefault();
  if($('#c-nueva').value!==$('#c-nueva2').value){$('#c-msg').textContent='Las contraseñas no coinciden.';return;}
  try{await auth('user',{password:$('#c-nueva').value},{metodo:'PUT',conSesion:true});dc.close();nota('ok','Contraseña cambiada.');}
  catch(err){$('#c-msg').textContent=err.message;}
});

// Ajustes y respaldo
$('#b-ajustes').onclick=async()=>{$('#j-msg').textContent='';$('#j-resp').textContent='';$('#j-hook').value=hook;da.showModal();};
$('#f-ajustes').addEventListener('submit',async e=>{
  e.preventDefault();const v=$('#j-hook').value.trim(),m=$('#j-msg');m.className='msg';
  if(v&&!/^https:\/\/api\.vercel\.com\//.test(v)){m.textContent='Debe ser una dirección de Vercel que empiece con https://api.vercel.com/';return;}
  try{await DB.fijarAjuste('vercel_deploy_hook',v);hook=v;m.className='msg ok';m.textContent='Guardado.';}catch(err){m.textContent=err.message;}
});
$('#j-bajar').onclick=async()=>{
  const m=$('#j-resp');m.className='msg';m.textContent='Preparando…';
  try{const t=await DB.todas();const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([JSON.stringify(t,null,1)],{type:'application/json'}));
    a.download=`camino-al-andar-respaldo-${new Date().toISOString().slice(0,10)}.json`;a.click();
    m.className='msg ok';m.textContent=`Respaldo con ${t.length} columnas descargado.`;}
  catch(err){m.textContent=err.message;}
};
const CAMPOS_DB=['id','titulo','bajada','fecha','fecha_original','fecha_manual','anio','mes','tema','notas','epigrafe','cuerpo','texto','archivo','avisos','editado_en_panel'];
function aRegistro(x){
  // acepta el formato de la base de datos y el de la versión de escritorio (columnas.json)
  const r={id:x.id,titulo:x.titulo,bajada:x.bajada||'',fecha:x.fecha||'',fecha_original:x.fecha_original??x.fechaOriginal??'',
    fecha_manual:x.fecha_manual??x.fechaManual??null,anio:x.anio||null,mes:x.mes||null,tema:x.tema||'',notas:x.notas||[],epigrafe:x.epigrafe||[],
    cuerpo:x.cuerpo||[],texto:x.texto||'',archivo:x.archivo||'',avisos:x.avisos||[],editado_en_panel:x.editado_en_panel??x.editadoEnPanel??null,
    actualizado_por:sesion&&sesion.email};
  return r;
}
$('#j-subir').onchange=async e=>{
  const f=e.target.files[0];e.target.value='';if(!f)return;const m=$('#j-resp');m.className='msg';
  try{
    let datos=JSON.parse((await f.text()).replace(/^﻿/,''));
    if(!Array.isArray(datos))throw new Error('El archivo no tiene el formato de un respaldo.');
    datos=datos.filter(x=>x&&x.id&&x.titulo&&!x.ejemplo).map(aRegistro);
    if(!datos.length)throw new Error('El respaldo no trae columnas.');
    for(let i=0;i<datos.length;i+=20){m.textContent=`Cargando ${Math.min(i+20,datos.length)} de ${datos.length}…`;await DB.guardar(datos.slice(i,i+20));}
    m.className='msg ok';m.textContent=`Listo: ${datos.length} columnas cargadas.`;await cargar();hayCambios();
  }catch(err){m.textContent='No se pudo cargar: '+err.message;}
};

// ================= Lista =================
let cols=[];
// Buscador: busca en título, bajada y fecha, y también dentro del texto completo de cada columna.
// Los textos se piden a Supabase la primera vez que se busca algo y se vuelven a pedir tras cualquier cambio.
let textos=null,pidiendoTextos=false,errorTextos=false;
function olvidarTextos(){textos=null;errorTextos=false;}
function pedirTextos(){
  if(textos||pidiendoTextos)return;
  pidiendoTextos=true;
  DB.textos().then(l=>{
    textos=new Map(l.map(c=>{const t=String(c.texto||'').normalize('NFC');
      // mismo largo que el original, para poder mostrar el fragmento donde aparece la palabra
      return [c.id,{t,n:t.split('').map(ch=>norm(ch)[0]||' ').join('')}];}));
  }).catch(()=>{textos=new Map();errorTextos=true;})
    .finally(()=>{pidiendoTextos=false;pintar();});
}
// Fragmento del texto alrededor de la primera palabra buscada que aparezca en él, con las palabras resaltadas
function fragmento(id,palabras){
  const x=textos&&textos.get(id);if(!x)return '';
  let i=-1;for(const w of palabras){const k=x.n.indexOf(w);if(k>=0&&(i<0||k<i))i=k;}
  if(i<0)return '';
  let a=Math.max(0,i-70),b=Math.min(x.t.length,i+130);
  if(a>0){const e=x.t.indexOf(' ',a);if(e>=0&&e<i)a=e+1;}
  if(b<x.t.length){const e=x.t.lastIndexOf(' ',b);if(e>i)b=e;}
  const t=x.t.slice(a,b),n=x.n.slice(a,b),marcas=new Array(t.length).fill(false);
  for(const w of palabras){let k=n.indexOf(w);while(k>=0){for(let j=k;j<k+w.length;j++)marcas[j]=true;k=n.indexOf(w,k+w.length);}}
  let html='',abierto=false;
  for(let j=0;j<t.length;j++){if(marcas[j]!==abierto){html+=marcas[j]?'<mark>':'</mark>';abierto=marcas[j];}html+=esc(t[j]);}
  if(abierto)html+='</mark>';
  return `<small class="frag">En el texto: ${a>0?'…':''}${html.replace(/\s+/g,' ')}${b<x.t.length?'…':''}</small>`;
}
function nota(clase,html){const li=document.createElement('li');li.className=clase;li.innerHTML=html;$('#log').prepend(li);return li;}
async function cargar(){
  try{cols=await DB.lista();olvidarTextos();calcularNuevas();pintar();}
  catch(err){$('#filas').innerHTML=`<tr><td colspan="5" class="vacio">${esc(err.message)}</td></tr>`;$('#c-pag').innerHTML='';}
}
// Etiquetas: "nueva" en las 5 columnas subidas más recientemente (sin contar la carga inicial de todas
// juntas, que se hizo de una vez) y "editada en el panel" solo durante los 7 días siguientes a la edición.
const DIAS_EDITADA=7,CUANTAS_NUEVAS=5;
let nuevas=new Set();
function calcularNuevas(){
  const fechas=cols.map(c=>Date.parse(c.creado)).filter(Boolean);
  if(!fechas.length){nuevas=new Set();return;}
  const cargaInicial=Math.min(...fechas)+60*60*1000; // lo creado en la primera hora es la carga inicial
  nuevas=new Set(cols.filter(c=>Date.parse(c.creado)>cargaInicial).sort((a,b)=>Date.parse(b.creado)-Date.parse(a.creado)).slice(0,CUANTAS_NUEVAS).map(c=>c.id));
}
const editadaReciente=c=>c.editado_en_panel&&Date.now()-Date.parse(c.editado_en_panel)<DIAS_EDITADA*864e5;
// Tabla tipo planilla: se ordena con un clic en el encabezado (otro clic invierte el orden) y se muestra por páginas.
const POR_PAGINA=20;
let orden={campo:'fecha',dir:1},pagCol=1;
try{const o=JSON.parse(sessionStorage.getItem('orden-columnas'));if(o&&o.campo)orden=o;}catch{}
const fechaCorta=iso=>iso?new Date(iso).toLocaleDateString('es-CL',{day:'numeric',month:'short',year:'numeric'}).replace('.',''):'';
const fechaLarga=iso=>iso?new Date(iso).toLocaleString('es-CL',{dateStyle:'long',timeStyle:'short'}):'';
const CLAVES={
  titulo:c=>norm(c.titulo),
  fecha:c=>c.anio?c.anio*100+(c.mes||0):null,
  creado:c=>Date.parse(c.creado)||null,
  editado:c=>Date.parse(c.editado_en_panel)||null};
function comparar(a,b){
  const k=CLAVES[orden.campo],x=k(a),y=k(b);
  if(x===null||y===null){if(x===y)return norm(a.titulo).localeCompare(norm(b.titulo),'es');return x===null?1:-1;} // vacíos siempre al final
  const r=typeof x==='string'?x.localeCompare(y,'es'):x-y;
  return r*orden.dir||norm(a.titulo).localeCompare(norm(b.titulo),'es');
}
function pintarEncabezados(){
  const sel=$('#orden-movil'),v=orden.campo+':'+orden.dir;
  sel.value=v;
  document.querySelectorAll('th[data-orden]').forEach(th=>{
    const activo=th.dataset.orden===orden.campo;
    th.setAttribute('aria-sort',activo?(orden.dir>0?'ascending':'descending'):'none');
    th.querySelector('.flecha').textContent=activo?(orden.dir>0?'▲':'▼'):'↕';
  });
}
function pintar(){
  const palabras=norm($('#filtro').value).split(/\s+/).filter(Boolean),solo=$('#soloAvisos').checked;
  if(palabras.length&&!textos)pedirTextos();
  // Cada palabra tiene que aparecer en el título, la bajada, la fecha o el texto (no importan tildes ni mayúsculas)
  const enFicha=c=>norm(`${c.titulo} ${c.bajada||''} ${c.fecha||''}`);
  const coincide=c=>{if(!palabras.length)return true;const f=enFicha(c),x=textos&&textos.get(c.id);
    return palabras.every(w=>f.includes(w)||(x&&x.n.includes(w)));};
  const vis=cols.filter(c=>(!solo||(c.avisos||[]).length)&&coincide(c)).sort(comparar);
  const conAviso=cols.filter(c=>(c.avisos||[]).length).length;
  const estado=!palabras.length?'':pidiendoTextos||!textos?' · buscando también dentro de los textos…':errorTextos?' · no se pudo buscar dentro de los textos (solo título y bajada)':'';
  $('#cuenta').textContent=` · ${cols.length} columna${cols.length===1?'':'s'}${conAviso?` · ${conAviso} por revisar`:''}${palabras.length?` · ${vis.length} coinciden`:''}${estado}`;
  const total=Math.max(1,Math.ceil(vis.length/POR_PAGINA));
  pagCol=Math.min(Math.max(1,pagCol),total);
  const ini=(pagCol-1)*POR_PAGINA,trozo=vis.slice(ini,ini+POR_PAGINA);
  pintarEncabezados();
  $('#filas').innerHTML=trozo.length?trozo.map(c=>`<tr data-id="${esc(c.id)}">
    <td class="t"><a href="/columnas/${esc(c.id)}.html" target="_blank">${esc(c.titulo)}</a>${c.bajada?`<small>${esc(c.bajada)}</small>`:''}${palabras.length&&!palabras.every(w=>enFicha(c).includes(w))?fragmento(c.id,palabras):''}
      ${nuevas.has(c.id)?'<span class="chip nueva">nueva</span> ':''}${editadaReciente(c)?'<span class="chip ed">editada en el panel</span> ':''}${(c.avisos||[]).map(a=>`<span class="chip">${esc(a)}</span>`).join(' ')}</td>
    <td><input data-campo="fecha" value="${esc(c.fecha)}" placeholder="Julio de 1990" aria-label="Fecha"></td>
    <td class="f" data-et="Subida" title="${esc(fechaLarga(c.creado))}">${esc(fechaCorta(c.creado))}</td>
    <td class="f" data-et="Editada" title="${esc(fechaLarga(c.editado_en_panel))}">${c.editado_en_panel?esc(fechaCorta(c.editado_en_panel)):'<span class="nada">—</span>'}</td>
    <td class="acc"><button class="btn chico" data-editar type="button">Editar</button><button class="btn chico peligro" data-quitar type="button">Quitar</button></td></tr>`).join('')
    :`<tr><td colspan="5" class="vacio">${cols.length?'Ninguna coincide.':'Aún no hay columnas. Arrastra los Word arriba.'}</td></tr>`;
  // paginación
  const pag=$('#c-pag');
  if(total<=1){pag.innerHTML=vis.length?`<span class="pag-info">${vis.length} de ${cols.length}</span>`:'';return;}
  const nums=[];
  for(let i=1;i<=total;i++){if(i===1||i===total||Math.abs(i-pagCol)<=1)nums.push(i);else if(nums[nums.length-1]!=='…')nums.push('…');}
  pag.innerHTML=`<span class="pag-info">Mostrando ${ini+1} a ${ini+trozo.length} de ${vis.length}</span>
    <div class="pag-botones"><button class="btn chico" type="button" data-pag="${pagCol-1}" ${pagCol===1?'disabled':''}>← Anterior</button>
    ${nums.map(n=>n==='…'?'<span class="puntos">…</span>':`<button class="btn chico" type="button" data-pag="${n}" ${n===pagCol?'aria-current="page"':''} aria-label="Página ${n}">${n}</button>`).join('')}
    <button class="btn chico" type="button" data-pag="${pagCol+1}" ${pagCol===total?'disabled':''}>Siguiente →</button></div>`;
}
$('#c-pag').addEventListener('click',e=>{
  const b=e.target.closest('button[data-pag]');if(!b||b.disabled||b.getAttribute('aria-current'))return;
  pagCol=+b.dataset.pag;pintar();
  const tabla=$('#filas').closest('table');if(tabla.getBoundingClientRect().top<0)tabla.scrollIntoView({block:'start'});
});
document.querySelectorAll('th[data-orden] button').forEach(b=>b.onclick=()=>{
  const campo=b.closest('th').dataset.orden;
  // primer clic: lo más reciente primero en las fechas de subida y edición; A→Z y lo más antiguo primero en lo demás
  orden=orden.campo===campo?{campo,dir:-orden.dir}:{campo,dir:campo==='creado'||campo==='editado'?-1:1};
  try{sessionStorage.setItem('orden-columnas',JSON.stringify(orden));}catch{}
  pagCol=1;pintar();
});
$('#orden-movil').onchange=e=>{const [campo,dir]=e.target.value.split(':');orden={campo,dir:+dir};
  try{sessionStorage.setItem('orden-columnas',JSON.stringify(orden));}catch{}pagCol=1;pintar();};
$('#filtro').oninput=()=>{pagCol=1;pintar();};$('#soloAvisos').onchange=()=>{pagCol=1;pintar();};
$('#filas').addEventListener('change',async e=>{
  const inp=e.target.closest('input[data-campo]');if(!inp)return;
  const id=inp.closest('tr').dataset.id,c=cols.find(x=>x.id===id);
  const r0=N.aplicarFecha({avisos:c.avisos},inp.value);
  const campos={fecha:r0.fecha,fecha_manual:r0.fecha_manual,anio:r0.anio,mes:r0.mes,avisos:r0.avisos,editado_en_panel:new Date().toISOString()};
  try{
    {const full=await DB.una(id);const ep=full&&conFechaNueva(full.epigrafe,campos);if(ep)campos.epigrafe=ep;}
    const r=await DB.cambiar(id,{...campos,actualizado_por:sesion.email});Object.assign(c,r);inp.classList.add('guardado');setTimeout(pintar,700);hayCambios();}
  catch(err){nota('error',esc(err.message));}
});
$('#filas').addEventListener('click',async e=>{
  const ed=e.target.closest('[data-editar]');
  if(ed){location.hash='editar/'+ed.closest('tr').dataset.id;return;}
  const b=e.target.closest('[data-quitar]');if(!b)return;
  if(!b.classList.contains('si')){b.classList.add('si');b.textContent='¿Seguro?';setTimeout(()=>{if(b.isConnected){b.classList.remove('si');b.textContent='Quitar';}},3000);return;}
  const id=b.closest('tr').dataset.id;
  try{await DB.borrar(id);borrarOriginal(id);cols=cols.filter(c=>c.id!==id);pintar();hayCambios();}catch(err){nota('error',esc(err.message));}
});

// ================= Carga de Word =================
function advertencia(r){
  const t=String(C.advertencia||'').trim().replace(/[.:]$/,'');
  if(!t)return null;
  const f=r.fecha&&r.anio?': '+r.fecha.charAt(0).toLowerCase()+r.fecha.slice(1):'';
  return esc(t+f+'.');
}
// Si el epígrafe tiene la advertencia tal como la puso el panel (con o sin fecha), la actualiza con la fecha nueva.
// Si alguien la editó a mano, no la toca. Devuelve la lista nueva, o null si no hubo cambio.
function conFechaNueva(lista,r){
  const t=String(C.advertencia||'').trim().replace(/[.:]$/,'');
  if(!t||!Array.isArray(lista))return null;
  const re=new RegExp('^'+esc(t).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(: [^.<]+)?\\.$');
  let cambio=false;
  const out=lista.map(e=>{if(re.test(String(e).trim())){const n=advertencia(r);if(n&&n!==e){cambio=true;return n;}}return e;});
  return cambio?out:null;
}
async function inflar(datos){
  const s=new Blob([datos]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
const zona=$('#zona');
['dragenter','dragover'].forEach(ev=>zona.addEventListener(ev,e=>{e.preventDefault();zona.classList.add('encima');}));
['dragleave','drop'].forEach(ev=>zona.addEventListener(ev,e=>{e.preventDefault();zona.classList.remove('encima');}));
zona.addEventListener('drop',e=>subir([...e.dataTransfer.files]));
$('#archivo').onchange=e=>{subir([...e.target.files]);e.target.value='';};
// ---- Columnas repetidas ----
// Antes de guardar cada Word se compara su texto con todas las columnas que ya están en el sitio
// (y con los Word cargados en la misma tanda). Si coincide con otra, se pregunta qué hacer en vez de guardarla sola.
const pct=x=>Math.round(x*100)+'%';
function preguntar(li,html,opciones){
  return new Promise(res=>{
    li.className='duda';
    li.innerHTML=html+`<div class="opciones">${opciones.map((o,i)=>`<button type="button" class="btn chico${o.principal?'':' sec'}" data-i="${i}">${esc(o.txt)}</button>`).join('')}</div>`;
    li.querySelectorAll('button[data-i]').forEach(b=>b.addEventListener('click',()=>res(opciones[+b.dataset.i].valor)));
    const p=li.querySelector('button[data-i]');if(p)p.focus();
  });
}
const enlaceCol=c=>`<a href="#editar/${encodeURIComponent(c.id)}" target="_blank">${esc(c.titulo)}</a>${c.fecha?` · ${esc(c.fecha)}`:''}`;
async function subir(archivos){
  archivos=archivos.filter(f=>/\.docx?$/i.test(f.name)&&!f.name.startsWith('~$'));
  if(!archivos.length)return;
  let alguno=false,pool=null;
  try{pool=await DB.textos();}catch(err){nota('aviso',`No se pudo revisar si hay columnas repetidas<small>${esc(err.message)}</small>`);pool=[];}
  for(const f of archivos){
    const li=nota('',`Cargando ${esc(f.name)}…`);
    try{
      if(/\.doc$/i.test(f.name))throw new Error('Está en el formato antiguo .doc. Ábrelo en Word y usa «Guardar como» → Documento de Word (.docx).');
      const d=await N.leerWord(new Uint8Array(await f.arrayBuffer()),inflar);
      const id=N.slug(d.titulo);
      const previa=await DB.una(id);
      // 1) ¿Se parece a otra columna (con otro título)?
      const otras=N.buscarRepetidas({titulo:d.titulo,texto:d.texto},pool.filter(o=>o.id!==id));
      if(otras.length){
        const r=otras[0];
        const que=r.texto>=0.4?`el ${pct(r.texto)} del texto coincide con`:'tiene casi el mismo título que';
        const eleccion=await preguntar(li,`<b>¿Repetida?</b> «${esc(d.titulo)}» ${que}: ${enlaceCol(r.col)}`+
          (otras.length>1?`<small>También se parece a: ${otras.slice(1,4).map(o=>enlaceCol(o.col)).join('; ')}</small>`:'')+
          `<small>${esc(f.name)}</small>`,
          [{txt:'No subir',valor:'omitir',principal:true},{txt:'Subir igual, como columna nueva',valor:'subir'}]);
        if(eleccion==='omitir'){li.className='omitida';li.innerHTML=`No se subió (repetida): <b>${esc(d.titulo)}</b><small>Ya está como ${enlaceCol(r.col)} · ${esc(f.name)}</small>`;continue;}
      }
      // 2) ¿Ya existe una columna con el mismo título? Antes se reemplazaba sin avisar.
      if(previa){
        const igual=N.parecidoTexto(d.texto,previa.texto||'');
        const editada=previa.editado_en_panel?` Ojo: fue corregida en el panel el ${esc(fechaLarga(previa.editado_en_panel))}; esas correcciones se perderían.`:'';
        const eleccion=await preguntar(li,`<b>Ya existe:</b> ${enlaceCol(previa)}<small>${igual>=0.999?'El texto es idéntico.':`El texto coincide en un ${pct(igual)}.`}${editada} · ${esc(f.name)}</small>`,
          [{txt:'Dejar la que está',valor:'omitir',principal:true},{txt:'Reemplazar con este Word',valor:'reemplazar'}]);
        if(eleccion==='omitir'){li.className='omitida';li.innerHTML=`Sin cambios: <b>${esc(previa.titulo)}</b><small>Ya estaba en el sitio · ${esc(f.name)}</small>`;continue;}
        li.className='';li.textContent='Guardando…';
      }
      const reg={id,titulo:d.titulo,bajada:d.bajada,notas:d.notas,epigrafe:d.epigrafe,fecha:d.fecha,fecha_original:d.fechaOriginal,anio:d.anio,mes:d.mes,
        texto:d.texto,cuerpo:d.cuerpo,archivo:f.name,avisos:d.avisos,editado_en_panel:null,tema:previa?previa.tema:'',
        fecha_manual:previa?previa.fecha_manual:null,actualizado_por:sesion.email};
      // si antes se corrigió la fecha a mano y el Word sigue sin año válido, se mantiene la corrección
      if(reg.fecha_manual&&(!d.anio||d.avisos.some(a=>/año/.test(a))))N.aplicarFecha(reg,reg.fecha_manual);
      // La advertencia sobre el presentismo va como primer epígrafe. En una columna nueva se agrega con su fecha;
      // al volver a subir el Word de una que ya existía, se conserva la que tenía (editada o no), o ninguna si se quitó.
      const advPrevia=previa&&(previa.epigrafe||[]).find(e=>/presentismo/i.test(e));
      const adv=!previa?advertencia(reg):advPrevia||null;
      if(adv&&!(reg.epigrafe||[]).some(e=>/presentismo/i.test(e)))reg.epigrafe=[adv,...(reg.epigrafe||[])];
      await DB.guardar([reg]);alguno=true;
      // queda en la lista de comparación, por si en la misma tanda viene otro Word igual
      pool=pool.filter(o=>o.id!==id);pool.push({id,titulo:reg.titulo,fecha:reg.fecha,texto:reg.texto});
      let aviso='';try{await subirOriginal(id,f);}catch(err){aviso=' · No se guardó una copia del Word original: '+err.message;}
      li.className=reg.avisos.length?'aviso':'ok';
      li.innerHTML=`${previa?'Reemplazada':'Nueva'}: <b>${esc(reg.titulo)}</b>${reg.fecha?` · ${esc(reg.fecha)}`:''}<small>${esc(f.name)}${reg.avisos.length?' · Revisar: '+esc(reg.avisos.join('; ')):''}${esc(aviso)}</small>`;
    }catch(err){li.className='error';li.innerHTML=`No se pudo cargar <b>${esc(f.name)}</b><small>${esc(err.message)}</small>`;}
  }
  if(alguno){await cargar();hayCambios();}
}
// Revisar todo el sitio en busca de columnas que ya estén repetidas
$('#revisar-rep').addEventListener('click',async()=>{
  const b=$('#revisar-rep');b.disabled=true;const li=nota('','Revisando columnas repetidas…');
  try{
    const t=await DB.textos(),H=t.map(c=>N.huella(c.texto)),pares=[];
    for(let i=0;i<t.length;i++)for(let j=i+1;j<t.length;j++){
      const x=N.parecidoTexto(H[i],H[j]),y=N.parecidoTitulo(t[i].titulo,t[j].titulo);
      if(x>=0.4||y>=0.85)pares.push({a:t[i],b:t[j],x});
    }
    pares.sort((p,q)=>q.x-p.x);
    li.className=pares.length?'aviso':'ok';
    li.innerHTML=pares.length
      ?`<b>${pares.length} ${pares.length===1?'par parece repetido':'pares parecen repetidos'}</b> (de ${t.length} columnas). Abre cada una y quita la que sobre:<small>${pares.map(p=>`${pct(p.x)} igual: ${enlaceCol(p.a)} ↔ ${enlaceCol(p.b)}`).join('<br>')}</small>`
      :`Sin repetidas: se revisaron las ${t.length} columnas.`;
  }catch(err){li.className='error';li.innerHTML=`No se pudo revisar<small>${esc(err.message)}</small>`;}
  b.disabled=false;
});

// ================= Editor =================
const CAMPOS={titulo:'#e-titulo',bajada:'#e-bajada',fecha:'#e-fecha',tema:'#e-tema',epigrafe:'#e-epigrafe',notas:'#e-nota',cuerpo:'#e-cuerpo'};
let actual=null,registro=null,original={},sucio=false;
function estado(txt,clase=''){for(const e of [$('#ed-estado'),$('#ed-estado2')]){e.textContent=txt;e.className='estado '+clase;}}
function crecer(t){t.style.height='auto';t.style.height=Math.max(t.scrollHeight+4,t.id==='e-cuerpo'?innerHeight*.65:0)+'px';}
function valores(){const v={};for(const [k,s] of Object.entries(CAMPOS))v[k]=$(s).value;return v;}
function editable(r){return {titulo:r.titulo,bajada:r.bajada||'',fecha:r.fecha||'',tema:r.tema||'',
  epigrafe:N.listaAEditable(r.epigrafe),notas:N.listaAEditable(r.notas),cuerpo:N.cuerpoAEditable(r.cuerpo)};}
function llenar(r){
  registro=r;actual=r.id;original=editable(r);
  for(const [k,s] of Object.entries(CAMPOS))$(s).value=original[k];
  $('#ed-ver').href='/columnas/'+r.id+'.html';
  const quien=r.actualizado_por?` por ${r.actualizado_por}`:'';
  $('#ed-origen').textContent=(r.archivo?`Cargada desde «${r.archivo}».`:'')+(r.editado_en_panel?` Editada en el panel el ${new Date(r.editado_en_panel).toLocaleString('es-CL')}${quien}.`:'');
  sucio=false;estado((r.avisos||[]).length?'Revisar: '+r.avisos.join('; '):'Sin cambios');
  document.querySelectorAll('.editor textarea').forEach(crecer);
}
async function abrirEditor(id){
  mostrar('v-editor');scrollTo(0,0);estado('Cargando…');
  try{const r=await DB.una(id);if(!r)throw new Error('No existe esa columna.');llenar(r);$('#e-cuerpo').setSelectionRange(0,0);}
  catch(err){estado(err.message,'error');}
}
function cerrarEditor(){mostrar('v-lista');actual=null;registro=null;cargar();}
$('#v-editor').addEventListener('input',e=>{
  if(e.target.matches('textarea'))crecer(e.target);
  const v=valores();sucio=Object.keys(CAMPOS).some(k=>v[k]!==original[k]);
  estado(sucio?'Cambios sin guardar':'Sin cambios',sucio?'sucio':'');
});
async function guardar(){
  if(!actual||!sucio)return;
  const v=valores(),c={};
  if(v.titulo!==original.titulo){if(!v.titulo.trim()){estado('El título no puede quedar vacío.','error');return;}c.titulo=v.titulo.replace(/\s+/g,' ').trim();}
  if(v.bajada!==original.bajada)c.bajada=v.bajada.replace(/\s+/g,' ').trim();
  if(v.tema!==original.tema)c.tema=v.tema.trim();
  if(v.fecha!==original.fecha){const r=N.aplicarFecha({avisos:registro.avisos},v.fecha);Object.assign(c,{fecha:r.fecha,fecha_manual:r.fecha_manual,anio:r.anio,mes:r.mes,avisos:r.avisos});}
  if(v.notas!==original.notas)c.notas=N.editableALista(v.notas);
  if(v.epigrafe!==original.epigrafe)c.epigrafe=N.editableALista(v.epigrafe,{html:true});
  if('fecha' in c){const ep=conFechaNueva(c.epigrafe||registro.epigrafe,c);if(ep)c.epigrafe=ep;}
  if(v.cuerpo!==original.cuerpo){c.cuerpo=N.editableACuerpo(v.cuerpo);c.texto=N.cuerpoATexto(c.cuerpo);}
  if(['titulo','bajada','notas','epigrafe','cuerpo'].some(k=>k in c))c.editado_en_panel=new Date().toISOString();
  c.actualizado_por=sesion.email;
  $('#ed-guardar').disabled=$('#ed-guardar2').disabled=true;estado('Guardando…');
  try{const pos=$('#e-cuerpo').selectionStart;llenar(await DB.cambiar(actual,c));$('#e-cuerpo').setSelectionRange(pos,pos);
    estado('Guardado.','ok');hayCambios();}
  catch(err){estado('No se guardó: '+err.message,'error');}
  finally{$('#ed-guardar').disabled=$('#ed-guardar2').disabled=false;}
}
$('#ed-guardar').onclick=$('#ed-guardar2').onclick=guardar;
addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'&&actual){e.preventDefault();guardar();}});
let avisoSalir=false;
$('#ed-volver').onclick=()=>{
  if(sucio&&!avisoSalir){avisoSalir=true;estado('Tienes cambios sin guardar. Pulsa de nuevo «Volver» para descartarlos.','error');setTimeout(()=>avisoSalir=false,4000);return;}
  avisoSalir=false;sucio=false;location.hash='';
};
function ruta(){const m=location.hash.match(/^#editar\/([\w-]+)$/);if(m)abrirEditor(m[1]);else if(location.hash==='#mensajes'){actual=null;abrirMensajes();}else if(location.hash==='#contacto'){actual=null;abrirContacto();}else if(actual||$('#v-lista').hidden)cerrarEditor();}
addEventListener('hashchange',()=>{
  if(!sesion)return;
  if(sucio&&!location.hash.startsWith('#editar/'+actual)){history.replaceState(null,'','#editar/'+actual);estado('Tienes cambios sin guardar. Guarda o pulsa dos veces «Volver» para descartarlos.','error');return;}
  ruta();
});

// ================= Mensajes del día =================
// Cada semana tiene dos mensajes (tipo "bloque"): lunes a miércoles (fecha = el lunes) y
// jueves a domingo (fecha = el jueves). Además hay mensajes para un día especial (tipo "dia").
let msjs=[],semanasVisibles=4;
const LARGO_IDEAL=160;
const diaLargo=iso=>{const [y,m,d]=iso.split('-').map(Number);return new Date(Date.UTC(y,m-1,d,12)).toLocaleDateString('es-CL',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});};
const diaCorto=iso=>{const [y,m,d]=iso.split('-').map(Number);return new Date(Date.UTC(y,m-1,d,12)).toLocaleDateString('es-CL',{day:'numeric',month:'long',timeZone:'UTC'});};
const mayus=t=>t.replace(/^./,c=>c.toUpperCase());
const sumarDias=N.sumarDias;
const lunesDe=iso=>{const b=N.inicioBloque(iso);const [y,m,d]=b.split('-').map(Number);return new Date(Date.UTC(y,m-1,d)).getUTCDay()===1?b:sumarDias(b,-3);};
const bloque=f=>msjs.find(x=>x.tipo==='bloque'&&x.fecha===f);
async function abrirMensajes(){
  mostrar('v-mensajes');scrollTo(0,0);
  try{msjs=await DB.mensajes();pintarMensajes();}
  catch(err){$('#m-semanas').innerHTML=`<p class="vacio">${esc(err.message)}</p>`;$('#m-hoy').textContent='';$('#m-prox').innerHTML='';$('#m-lista').innerHTML='';}
}
function pintarMensajes(){
  const hoy=N.hoyChile(),m=N.mensajeDelDia(msjs,hoy);
  const nb=msjs.filter(x=>x.tipo==='bloque').length,nd=msjs.filter(x=>x.tipo!=='bloque').length;
  $('#m-cuenta').textContent=` · ${nb} de semana · ${nd} de día especial`;
  $('#m-hoy').innerHTML=m?`Hoy, ${esc(diaLargo(hoy))}, se muestra: <q>${esc(m.texto)}</q>`:'Todavía no hay mensajes: bajo el título de la portada no aparece nada. Escribe el de esta semana aquí abajo.';
  pintarSemanas(hoy);pintarEspeciales(hoy);
  $('#m-prox').innerHTML=[...Array(7)].map((_,i)=>{const d=sumarDias(hoy,i),x=N.mensajeDelDia(msjs,d);
    return `<li><b>${i===0?'Hoy':i===1?'Mañana':esc(mayus(diaLargo(d).replace(/ de \d{4}$/,'')))}</b><span>${x?esc(x.texto):'<i>(nada)</i>'}${x&&x.tipo!=='bloque'&&x.fecha?' <span class="chip">día especial</span>':''}</span></li>`;}).join('');
}
// Una tarjeta por semana, desde la actual, con sus dos mitades
function pintarSemanas(hoy){
  const lunes0=lunesDe(hoy),cont=$('#m-semanas');
  // conserva lo que se esté escribiendo sin guardar
  const borradores={};cont.querySelectorAll('textarea[data-f]').forEach(t=>{if(t.dataset.orig!==t.value)borradores[t.dataset.f]=t.value;});
  cont.innerHTML=[...Array(semanasVisibles)].map((_,k)=>{
    const lun=sumarDias(lunes0,7*k),jue=sumarDias(lun,3),dom=sumarDias(lun,6);
    const mitad=(f,nombre,desde,hasta)=>{const r=bloque(f),v=r?r.texto:'',ahora=hoy>=desde&&hoy<=hasta;
      return `<div><label for="mb-${f}">${nombre}${ahora?' <span class="hoy">· se está mostrando</span>':''}</label>
        <textarea id="mb-${f}" data-f="${f}" data-orig="${esc(v)}" maxlength="400" placeholder="${r?'':'Sin mensaje (sigue el anterior)'}">${esc(borradores[f]??v)}</textarea></div>`;};
    return `<div class="m-semana${k===0?' actual':''}" data-lun="${lun}">
      <h4>${k===0?'Esta semana':k===1?'La próxima semana':'Semana'} <small>del lunes ${esc(diaCorto(lun))} al domingo ${esc(diaCorto(dom))}</small></h4>
      <div class="m-mitades">${mitad(lun,'Lunes a miércoles',lun,sumarDias(lun,2))}${mitad(jue,'Jueves a domingo',jue,dom)}</div>
      <div class="pie"><span class="estado" data-estado></span><button class="btn chico" type="button" data-guardar-semana>Guardar semana</button></div></div>`;
  }).join('');
}
$('#m-mas').onclick=()=>{semanasVisibles+=4;pintarSemanas(N.hoyChile());};
$('#m-semanas').addEventListener('input',e=>{
  const sem=e.target.closest('.m-semana');if(!sem)return;
  const sucia=[...sem.querySelectorAll('textarea')].some(t=>t.value!==t.dataset.orig);
  const est=sem.querySelector('[data-estado]');est.textContent=sucia?'Cambios sin guardar':'';est.className='estado'+(sucia?' sucio':'');
});
$('#m-semanas').addEventListener('click',async e=>{
  const b=e.target.closest('[data-guardar-semana]');if(!b)return;
  const sem=b.closest('.m-semana'),est=sem.querySelector('[data-estado]');
  b.disabled=true;est.className='estado';est.textContent='Guardando…';let cambio=false;
  try{
    for(const t of sem.querySelectorAll('textarea')){
      const f=t.dataset.f,v=t.value.replace(/\s+/g,' ').trim(),r=bloque(f);
      if(r&&!v){await DB.borrarMensaje(r.id);msjs=msjs.filter(x=>x!==r);cambio=true;}
      else if(r&&v!==r.texto){Object.assign(r,await DB.cambiarMensaje(r.id,{texto:v,actualizado_por:sesion.email}));cambio=true;}
      else if(!r&&v){const [n]=await DB.nuevoMensaje({texto:v,fecha:f,tipo:'bloque',actualizado_por:sesion.email});msjs.push(n);cambio=true;}
      t.dataset.orig=v;t.value=v;t.classList.add('guardado');
    }
    est.className='estado ok';est.textContent=cambio?'Guardado.':'Sin cambios.';
    if(cambio){hayCambios();setTimeout(pintarMensajes,900);}
  }catch(err){est.className='estado error';est.textContent='No se guardó: '+err.message;}
  finally{b.disabled=false;}
});
// Mensajes para un día especial (y los antiguos sin fecha, si quedó alguno)
function pintarEspeciales(hoy){
  const lista=msjs.filter(x=>x.tipo!=='bloque').sort((a,b)=>(a.fecha?0:1)-(b.fecha?0:1)||String(b.fecha||'').localeCompare(String(a.fecha||''))||a.id-b.id);
  $('#m-lista').innerHTML=lista.map(x=>`<li data-id="${x.id}">
    <div><textarea data-c="texto" maxlength="400" aria-label="Texto del mensaje">${esc(x.texto)}</textarea>
      ${x.fecha&&x.fecha<hoy?'<span class="chip">ese día ya pasó</span>':''}${!x.fecha?'<span class="chip">sin fecha: se usa solo si no hay mensajes de semana</span>':''}${x.texto.length>LARGO_IDEAL?' <span class="chip">largo: en el celular puede quedar cortado</span>':''}</div>
    <input data-c="fecha" type="date" value="${esc(x.fecha||'')}" aria-label="Día">
    <div class="acc"><button class="btn chico" data-guardar type="button">Guardar</button><button class="btn chico peligro" data-quitar type="button">Quitar</button></div></li>`).join('');
}
function largoNuevo(){const n=$('#m-texto').value.trim().length;$('#m-largo').textContent=n?`${n} caracteres${n>LARGO_IDEAL?' · un poco largo: en el celular puede quedar cortado':''}`:'';}
$('#m-texto').addEventListener('input',largoNuevo);
$('#f-msj').addEventListener('submit',async e=>{
  e.preventDefault();const t=$('#m-texto').value.replace(/\s+/g,' ').trim(),f=$('#m-fecha').value||null,msg=$('#m-msg');msg.className='msg';msg.textContent='';
  if(!t||!f){msg.textContent='Escribe el mensaje y elige el día.';return;}
  try{const [r]=await DB.nuevoMensaje({texto:t,fecha:f,tipo:'dia',actualizado_por:sesion.email});msjs.push(r);
    $('#f-msj').reset();largoNuevo();pintarMensajes();msg.className='msg ok';msg.textContent='Mensaje agregado.';hayCambios();}
  catch(err){msg.textContent=err.message;}
});
$('#m-lista').addEventListener('click',async e=>{
  const li=e.target.closest('li[data-id]');if(!li)return;const id=+li.dataset.id;
  if(e.target.closest('[data-guardar]')){
    const t=li.querySelector('[data-c=texto]').value.replace(/\s+/g,' ').trim(),f=li.querySelector('[data-c=fecha]').value||null;
    if(!t){alertaMsj(li,'El mensaje no puede quedar vacío. Usa «Quitar» para borrarlo.');return;}
    try{const r=await DB.cambiarMensaje(id,{texto:t,fecha:f,actualizado_por:sesion.email});Object.assign(msjs.find(x=>x.id===id),r);
      li.querySelectorAll('textarea,input').forEach(x=>x.classList.add('guardado'));setTimeout(pintarMensajes,700);hayCambios();}
    catch(err){alertaMsj(li,err.message);}
    return;
  }
  const b=e.target.closest('[data-quitar]');if(!b)return;
  if(!b.classList.contains('si')){b.classList.add('si');b.textContent='¿Seguro?';setTimeout(()=>{if(b.isConnected){b.classList.remove('si');b.textContent='Quitar';}},3000);return;}
  try{await DB.borrarMensaje(id);msjs=msjs.filter(x=>x.id!==id);pintarMensajes();hayCambios();}catch(err){alertaMsj(li,err.message);}
});
function alertaMsj(li,t){let p=li.querySelector('.msg');if(!p){p=document.createElement('p');p.className='msg';li.firstElementChild.append(p);}p.textContent=t;}

// ================= Inicio =================
// ================= Contacto (mensajes de lectores) =================
let contactos=[];
async function actualizarGlobo(n){
  try{if(n==null)n=await DB.sinLeer();}catch{n=0;}
  const g=$('#c-sinleer');g.hidden=!n;g.textContent=n;g.title=n+' sin leer';
}
async function abrirContacto(){
  mostrar('v-contacto');scrollTo(0,0);
  try{contactos=await DB.contactos();pintarContacto();}
  catch(err){$('#ct-lista').innerHTML=`<li class="vacio">${esc(/contactos/.test(err.message)&&/does not exist|could not find/i.test(err.message)?'Falta crear la tabla de contactos en Supabase: ejecuta el archivo supabase/contacto.sql en el SQL Editor.':err.message)}</li>`;}
}
// Bandeja tipo Gmail: cada mensaje es una fila cerrada (nombre, comienzo del mensaje y fecha).
// Al abrirlo se marca como leído; "Responder" abre Gmail en la cuenta del sitio con el correo ya escrito.
const abiertos=new Set();
const CUENTA=(C.correo||'').trim();
const urlGmail=(extra='')=>`https://mail.google.com/mail/${CUENTA?'u/'+encodeURIComponent(CUENTA).replace('%40','@')+'/':''}${extra}`;
function urlResponder(c){
  const cuando=new Date(c.creado).toLocaleString('es-CL',{dateStyle:'long',timeStyle:'short'});
  const cita=`\n\n\n— El ${cuando}, ${c.nombre} escribió desde Camino al andar:\n`+c.mensaje.split('\n').map(l=>'> '+l).join('\n');
  return urlGmail('?view=cm&fs=1&to='+encodeURIComponent(c.correo)+'&su='+encodeURIComponent('Re: su mensaje en Camino al andar')+'&body='+encodeURIComponent(cita));
}
function fechaBandeja(iso){
  const d=new Date(iso),hoy=new Date();
  if(d.toDateString()===hoy.toDateString())return d.toLocaleTimeString('es-CL',{hour:'2-digit',minute:'2-digit'});
  return d.toLocaleDateString('es-CL',{day:'numeric',month:'short',...(d.getFullYear()!==hoy.getFullYear()?{year:'numeric'}:{})}).replace('.','');
}
function pintarContacto(){
  const solo=$('#ct-solo').checked,sin=contactos.filter(c=>!c.leido).length;
  $('#ct-cuenta').textContent=` · ${contactos.length} mensaje${contactos.length===1?'':'s'}${sin?` · ${sin} sin leer`:''}`;
  $('#ct-gmail').href=urlGmail('#inbox');
  const vis=contactos.filter(c=>!solo||!c.leido||abiertos.has(c.id));
  $('#ct-lista').innerHTML=vis.length?vis.map(c=>{const ab=abiertos.has(c.id);return `<li data-id="${c.id}" class="${c.leido?'leido':'nuevo'}${ab?' abierto':''}">
    <button class="fila" type="button" data-abrir aria-expanded="${ab}">
      <span class="punto" aria-hidden="true"></span>
      <span class="de">${esc(c.nombre)}</span>
      <span class="resumen">${esc(c.mensaje.replace(/\s+/g,' '))}</span>
      <time datetime="${esc(c.creado)}">${esc(fechaBandeja(c.creado))}</time>
      ${c.leido?'':'<span class="oculto">(sin leer)</span>'}
    </button>
    ${ab?`<div class="detalle">
      <div class="cab"><b>${esc(c.nombre)}</b><span>&lt;${esc(c.correo)}&gt;</span><small>${esc(new Date(c.creado).toLocaleString('es-CL',{dateStyle:'full',timeStyle:'short'}))}</small></div>
      <p class="txt">${esc(c.mensaje)}</p>
      <div class="acc"><a class="btn chico osc" href="${esc(urlResponder(c))}" target="_blank" rel="noopener">Responder en Gmail ↗</a>
        <button class="btn chico" type="button" data-leido>${c.leido?'Marcar como no leído':'Marcar como leído'}</button>
        <button class="btn chico peligro" type="button" data-quitar>Quitar</button></div></div>`:''}</li>`;}).join('')
    :`<li class="vacio">${contactos.length?'No hay mensajes sin leer.':'Todavía no llegan mensajes.'}</li>`;
  actualizarGlobo(sin);
}
$('#ct-solo').onchange=pintarContacto;
$('#ct-lista').addEventListener('click',async e=>{
  const li=e.target.closest('li[data-id]');if(!li)return;const id=+li.dataset.id,c=contactos.find(x=>x.id===id);
  try{
    if(e.target.closest('[data-abrir]')){
      if(abiertos.has(id))abiertos.delete(id);else abiertos.add(id);
      const marcar=!c.leido&&abiertos.has(id);if(marcar)c.leido=true;
      pintarContacto();
      if(marcar)await DB.marcarContacto(id,true);
      return;}
    if(e.target.closest('[data-leido]')){await DB.marcarContacto(id,!c.leido);c.leido=!c.leido;if(!c.leido)abiertos.delete(id);pintarContacto();return;}
    const b=e.target.closest('[data-quitar]');if(!b)return;
    if(!b.classList.contains('si')){b.classList.add('si');b.textContent='¿Seguro?';setTimeout(()=>{if(b.isConnected){b.classList.remove('si');b.textContent='Quitar';}},3000);return;}
    await DB.borrarContacto(id);contactos=contactos.filter(x=>x.id!==id);abiertos.delete(id);pintarContacto();
  }catch(err){nota('error',esc(err.message));}
});

async function iniciar(){
  $('#quien').textContent=sesion.email;
  mostrar('v-lista');
  try{hook=await DB.ajuste('vercel_deploy_hook');}catch{hook='';}
  actualizarGlobo();
  await cargar();ruta();
}
(function arrancar(){
  if(!C||!C.supabaseUrl||!C.supabaseKey){document.body.innerHTML='<p style="padding:30px">Falta configurar Supabase en sitio.config.json.</p>';return;}
  // regreso desde el correo de recuperación de contraseña: #access_token=…&type=recovery
  const h=new URLSearchParams(location.hash.slice(1));
  if(h.get('access_token')){
    sesion=null;guardarSesion({access_token:h.get('access_token'),refresh_token:h.get('refresh_token'),expires_in:+h.get('expires_in')||3600});
    history.replaceState(null,'',location.pathname);
    auth('user',null,{metodo:'GET',conSesion:true}).then(u=>{sesion.email=u.email;guardarSesion({...sesion,expires_in:(sesion.expira-Date.now())/1000,user:u});}).catch(()=>{});
    if(h.get('type')==='recovery'){formAcceso('f-nueva');return;}
  }
  if(h.get('error_description')){history.replaceState(null,'',location.pathname);formAcceso('f-entrar');$('#a-msg').textContent='El enlace no es válido o ya venció. Pide uno nuevo.';return;}
  if(sesion)iniciar().catch(()=>salirForzado());else{formAcceso('f-entrar');if(vencida){$('#a-msg').textContent=`Por seguridad, la sesión se cierra cada ${DIAS_SESION} días. Vuelve a entrar.`;vencida=false;}}
})();
})();
