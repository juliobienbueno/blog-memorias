// Carrusel por grupos: muestra un grupo de columnas (4 en pantallas grandes, 3 en medianas,
// 2 en celulares), lo deja quieto unos segundos por tarjeta y pasa al grupo siguiente.
// Al terminar vuelve a empezar sin saltos. Avanza siempre, aunque el mouse esté encima.
(function(){
  const carousel=document.getElementById('carousel');
  if(!carousel)return;
  const viewport=document.getElementById('viewport');
  const track=document.getElementById('track');
  const contador=document.getElementById('contador');
  const segPorTarjeta=+carousel.dataset.segundos||10; // segundos de lectura por cada tarjeta visible
  const DUR_PASO=900;                                   // lo que dura el desplazamiento al siguiente grupo (ms)
  // Orden al azar en cada visita (algoritmo Fisher-Yates): cada vez que alguien entra
  // o recarga la portada, las columnas aparecen en un orden distinto.
  const lista=[...track.children];
  for(let i=lista.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1));
    [lista[i],lista[j]]=[lista[j],lista[i]];
  }
  lista.forEach((li,i)=>{
    track.appendChild(li); // al volver a agregarla queda en su nueva posición
    const card=li.querySelector('.card');
    if(card)card.className=card.className.replace(/\bk\d\b/,'k'+(i%4)); // mantiene los colores alternados
  });
  const reales=[...track.children];
  const N=reales.length;
  if(!N)return;

  // Una copia completa de las tarjetas al final: cuando la primera vuelta termina,
  // se vuelve al inicio sin que se note.
  reales.forEach(s=>{const c=s.cloneNode(true);c.setAttribute('aria-hidden','true');c.inert=true;track.appendChild(c);});

  const quieto=matchMedia('(prefers-reduced-motion: reduce)').matches;
  let paso=0,vuelta=0,pv=2,x=0,foco=false,arrastre=null,salto=null,ultimo=null,visibleIdx=-1,espera=0;

  const tiempoGrupo=()=>pv*segPorTarjeta*1000;
  // Bajada de las tarjetas: todas muestran la misma cantidad de líneas completas, la que cabe
  // en la tarjeta más llena sin mover el "Leer columna" (máximo 6; si no cabe ninguna, no se muestra).
  function ajustarBajadas(){
    if(!carousel.closest('.portada'))return;
    carousel.classList.add('midiendo');
    let lineas=6;
    for(const s of reales){
      const k=s.querySelector('.card'),h=k&&k.querySelector('h3'),m=k&&k.querySelector('.more'),p=k&&k.querySelector('p');
      if(!h||!m||!p)continue;
      const cp=getComputedStyle(p),lh=parseFloat(cp.lineHeight)||parseFloat(cp.fontSize)*1.5;
      const libre=m.getBoundingClientRect().top-h.getBoundingClientRect().bottom-(parseFloat(getComputedStyle(h).marginBottom)||0)-(parseFloat(cp.marginBottom)||0);
      lineas=Math.min(lineas,Math.floor(libre/lh+0.05));
    }
    lineas=Math.max(0,lineas);
    carousel.style.setProperty('--lineas',lineas||1);
    carousel.classList.toggle('sin-bajada',!lineas);
    carousel.classList.remove('midiendo');
  }
  function medir(){
    ajustarBajadas();
    pv=parseInt(getComputedStyle(viewport).getPropertyValue('--pv'))||2;
    const idx=paso?Math.round(x/paso):0;
    const a=reales[0].getBoundingClientRect(),b=(reales[1]||track.children[N]).getBoundingClientRect();
    paso=b.left-a.left;vuelta=paso*N;
    x=(((idx*paso)%vuelta)+vuelta)%vuelta||0;
    pintar();
  }
  function pintar(){
    track.style.transform=`translate3d(${-x}px,0,0)`;
    const idx=Math.round(x/paso)%N;
    if(idx!==visibleIdx&&contador){visibleIdx=idx;contador.textContent=N>pv?`Columnas ${idx+1} a ${Math.min(idx+pv,N)} de ${N}`:`${N} columnas`;}
  }
  function normalizar(){if(x>=vuelta)x-=vuelta;if(x<0)x+=vuelta;}

  // Mueve el carrusel suavemente a la tarjeta número "destino" (puede pasar del final: se da la vuelta)
  function moverA(destino){
    let desde=x,hasta=destino*paso;
    if(hasta<0){desde+=vuelta;hasta+=vuelta;}
    salto={desde,hasta,t0:performance.now(),dur:DUR_PASO};
    espera=0;
  }

  function cuadro(t){
    const dt=ultimo===null?0:Math.min(t-ultimo,250);ultimo=t;
    if(N>pv&&paso){
      if(salto){
        const k=Math.min((t-salto.t0)/salto.dur,1),e=k<.5?2*k*k:1-Math.pow(-2*k+2,2)/2;
        x=salto.desde+(salto.hasta-salto.desde)*e;
        if(k>=1){x=salto.hasta;salto=null;espera=0;}
        normalizar();pintar();
      }else if(!enPausa(t)&&!arrastre&&!quieto&&!document.hidden){
        espera+=dt;
        if(espera>=tiempoGrupo())moverA(Math.round(x/paso)+pv);
      }
    }
    requestAnimationFrame(cuadro);
  }

  // Flechas: avanzan o retroceden un grupo completo
  function ir(d){
    if(N<=pv||!paso)return;
    const base=salto?salto.hasta:x;
    moverA(Math.round(base/paso)+d*pv);
  }
  document.getElementById('prev').onclick=()=>ir(-1);
  document.getElementById('next').onclick=()=>ir(1);

  // Sigue avanzando aunque el mouse esté encima. Solo se detiene mientras alguien recorre
  // las tarjetas con el teclado (tecla Tab), para no moverle la tarjeta que está leyendo.
  function enPausa(){return foco;}
  carousel.addEventListener('focusin',e=>{if(e.target.matches(':focus-visible'))foco=true;});
  carousel.addEventListener('focusout',()=>foco=false);
  carousel.addEventListener('keydown',e=>{if(e.key==='ArrowLeft')ir(-1);if(e.key==='ArrowRight')ir(1);});

  // Arrastrar con el dedo o el mouse: al soltar se acomoda en la tarjeta más cercana
  viewport.addEventListener('pointerdown',e=>{if(N<=pv)return;salto=null;arrastre={x0:e.clientX,base:x,movio:false};});
  window.addEventListener('pointermove',e=>{if(!arrastre)return;const dx=e.clientX-arrastre.x0;if(Math.abs(dx)>4)arrastre.movio=true;x=arrastre.base-dx;normalizar();pintar();});
  function soltar(){
    if(!arrastre)return;const m=arrastre.movio,dx=x-arrastre.base;arrastre=null;
    if(m){
      viewport.dataset.arrastrado='1';setTimeout(()=>delete viewport.dataset.arrastrado,0);
      // un gesto corto pasa al grupo siguiente o anterior, como en las flechas
      const i=Math.round(x/paso);
      moverA(Math.abs(dx)<paso*.5?Math.round((x-dx)/paso)+(dx>0?pv:-pv):i);
    }
  }
  window.addEventListener('pointerup',soltar);
  window.addEventListener('pointercancel',soltar);
  viewport.addEventListener('click',e=>{if(viewport.dataset.arrastrado){e.preventDefault();e.stopPropagation();}},true);

  new ResizeObserver(medir).observe(carousel);
  medir();
  // cuando terminan de cargar las letras del sitio, los títulos pueden ocupar otra cantidad de líneas
  if(document.fonts&&document.fonts.ready)document.fonts.ready.then(medir);
  requestAnimationFrame(cuadro);
})();
