/* =====================================================================
   SANTA SAZÓN · LÓGICA DE LA PÁGINA
   No necesitas editar este archivo para cambiar platos o precios:
   los datos están en data/menu.json y se editan desde el panel /admin/
   ===================================================================== */
(async () => {
  "use strict";

  /* Datos del menú (se cargan de data/menu.json) */
  let MENU = [], BEBIDAS = [], NEGOCIO = {}, HOTELES = [], ANUNCIOS = [];
  const SS = window.SS;
  const CLAVE_SEDE = "santasazon-sede";
  const BORRADOR = new URLSearchParams(location.search).get("vista") === "borrador";
  let SEDE = null; // id de la sede escogida (abejorral, itagui…)
  const sedeActual = () => NEGOCIO.sedes?.find(s => s.id === SEDE) || null;

  const $ = (sel, ctx = document) => ctx.querySelector(sel);
  const $$ = (sel, ctx = document) => [...ctx.querySelectorAll(sel)];
  const pesos = n => "$" + Number(n).toLocaleString("es-CO");
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const normalizar = s => String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const RUTA_FOTOS = "img/platos/";
  const RUTA_HOTELES = "img/hoteles/";
  /* Una foto puede ser un archivo de la carpeta o una dirección web completa (https://...) */
  const rutaFoto = (ruta, f) => /^https?:\/\//i.test(f) ? f : ruta + f;
  /* Solo enlaces web normales (evita enlaces raros si los datos se editan desde el panel) */
  const urlSegura = u => /^https:\/\//i.test(String(u || "")) ? u : "";
  const CLAVE_CARRITO = "santasazon-carrito-v2";

  /* Índice plano de todo lo que se puede pedir (platos + jugos) */
  const platos = [];

  /* Un valor de opción puede ser texto o { nombre, precio } / { nombre, extra } */
  const valorNombre = v => typeof v === "string" ? v : v.nombre;

  /* Íconos de los platos */
  let ICONOS = new Map(); // se llena con los de fábrica + los propios del restaurante
  const iconos = p => (p.iconos || []).map(k => ICONOS.get(k)).filter(Boolean)
    .map(i => `<span class="icono-plato" title="${esc(i.texto)}"><span aria-hidden="true">${esc(i.emoji || "•")}</span> ${esc(i.texto)}</span>`).join("");

  /* ¿Está agotado? Depende de la sede escogida. Sin sede: solo si se acabó en todas */
  function estaAgotado(it) {
    if (!it || typeof it !== "object") return false;
    if (it.disponible === false) return true;
    if (SEDE) return SS.agotadoEn(it, SEDE);
    const sedes = NEGOCIO.sedes || [];
    return sedes.length > 0 && sedes.every(s => SS.agotadoEn(it, s.id));
  }

  /* Foto pequeña para las tarjetas (las .webp tienen una copia liviana en mini/) */
  const fotoMini = f => !f || /^https?:\/\//i.test(f) || !/\.webp$/i.test(f) ? rutaFoto(RUTA_FOTOS, f || "") : RUTA_FOTOS + "mini/" + f;

  /* ---------- Estadísticas (Umami: gratis, sin cookies y sin datos personales) ---------- */
  const medir = (evento, datos = {}) => { try { window.umami?.track(evento, { sede: sedeActual()?.nombre || "Sin escoger", ...datos }); } catch { /* */ } };
  const dm = (evento, datos = {}) => `data-medir="${esc(evento)}" data-medir-datos="${esc(JSON.stringify(datos))}"`;
  function cargarEstadisticas() {
    const id = NEGOCIO.estadisticas?.umami;
    if (!/^[0-9a-f-]{36}$/i.test(id || "") || BORRADOR || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return;
    const sc = document.createElement("script");
    sc.defer = true; sc.src = "https://cloud.umami.is/script.js"; sc.dataset.websiteId = id;
    /* Si llegó por un QR o enlace con ?sede=, se anota apenas cargue */
    const pedida = new URLSearchParams(location.search).get("sede");
    if (pedida && sedeActual()) sc.addEventListener("load", () => medir("Llegó por QR o enlace"), { once: true });
    document.head.appendChild(sc);
  }

  /* Todas las fotos de un plato: la principal ("foto") + las extra ("fotos") */
  const fotosDe = p => [p.foto, ...(p.fotos || [])].filter(Boolean);

  /* ---------- Carrusel de fotos (detalle del plato y galería de hoteles) ---------- */
  function carrusel(fotos, alt, ruta) {
    const varias = fotos.length > 1;
    return `
      <div class="carousel">
        <div class="carousel__track">
          ${fotos.map((f, i) => `
            <div class="carousel__slide">
              <span class="carousel__fondo" style="background-image:url('${esc(rutaFoto(ruta, f))}')" aria-hidden="true"></span>
              <img src="${esc(rutaFoto(ruta, f))}" alt="${esc(alt)}${varias ? ` · foto ${i + 1}` : ""}" decoding="async" ${i ? 'loading="lazy"' : ""}>
              <div class="placeholder"><svg class="icon"><use href="#i-plato"/></svg>Foto próximamente</div>
            </div>`).join("")}
        </div>
        ${varias ? `
          <button class="carousel__nav carousel__nav--prev" type="button" aria-label="Foto anterior">‹</button>
          <button class="carousel__nav carousel__nav--next" type="button" aria-label="Foto siguiente">›</button>
          <div class="carousel__dots">${fotos.map((_, i) => `<button type="button" aria-label="Ver foto ${i + 1}"></button>`).join("")}</div>` : ""}
      </div>`;
  }

  /* Activa un carrusel ya insertado: puntos, flechas y aviso del slide visible */
  function initCarrusel(root, inicio = 0, alCambiar = () => {}) {
    const track = $(".carousel__track", root);
    const slides = $$(".carousel__slide", root);
    const dots = $$(".carousel__dots button", root);
    slides.forEach(s => {
      const img = $("img", s);
      const marcar = () => s.classList.add("is-empty");
      if (img.complete && img.naturalWidth === 0) marcar();
      img.addEventListener("error", marcar, { once: true });
      /* En pantalla completa no se agranda una foto más de 1,5 veces su tamaño real:
         así una foto pequeña no se ve borrosa (el fondo se llena con la misma foto difuminada) */
      if (root.closest(".gallery")) {
        const tope = () => { if (img.naturalWidth) { img.style.maxWidth = img.naturalWidth * 1.5 + "px"; img.style.maxHeight = img.naturalHeight * 1.5 + "px"; } };
        if (img.complete) tope(); else img.addEventListener("load", tope, { once: true });
      }
    });
    const actual = () => Math.round(track.scrollLeft / (track.clientWidth || 1));
    const ir = (i, suave = true) => track.scrollTo({ left: i * track.clientWidth, behavior: suave ? "smooth" : "auto" });
    const marcar = () => {
      const i = actual();
      dots.forEach((d, j) => d.classList.toggle("is-active", i === j));
      root.classList.toggle("is-first", i === 0);
      root.classList.toggle("is-last", i === slides.length - 1);
      alCambiar(i);
    };
    let t;
    track.addEventListener("scroll", () => { clearTimeout(t); t = setTimeout(marcar, 60); }, { passive: true });
    dots.forEach((d, i) => d.addEventListener("click", () => ir(i)));
    $(".carousel__nav--prev", root)?.addEventListener("click", () => ir(Math.max(0, actual() - 1)));
    $(".carousel__nav--next", root)?.addEventListener("click", () => ir(Math.min(slides.length - 1, actual() + 1)));
    requestAnimationFrame(() => { ir(inicio, false); marcar(); });
    return { ir, actual, total: slides.length };
  }

  /* ---------- Tarjeta de plato ---------- */
  function tarjeta(p, idx) {
    const clases = ["dish"];
    if (p.destacado) clases.push("dish--featured");
    if (p.agotado) clases.push("dish--soldout");
    if (p.fuera) clases.push("dish--later");
    const pr = p.agotado || p.fuera ? null : p.promoActiva;
    const precio = p.agotado ? `<span class="price price--soon">Agotado por hoy</span>` : p.precio != null ? precioHTML(p, pr) : `<span class="price price--soon">${esc(p.precioTexto || "Próximamente")}</span>`;
    if (pr) clases.push("dish--promo");
    const accion = p.precio == null || p.agotado ? "" : p.fuera ? `<span class="dish__later">${esc(p.fuera)}</span>` : `<span class="dish__add">+ Agregar</span>`;
    return `
      <article class="${clases.join(" ")}" data-idx="${idx}" tabindex="0" role="button" aria-label="Ver ${esc(p.nombre)}">
        <div class="dish__media">
          <img src="${esc(fotoMini(p.foto))}" data-full="${esc(rutaFoto(RUTA_FOTOS, p.foto || ""))}" alt="${esc(p.nombre)}" loading="lazy" decoding="async" width="800" height="600">
          <div class="placeholder"><svg class="icon"><use href="#i-plato"/></svg>Foto próximamente</div>
          ${p.etiqueta ? `<span class="tag">${esc(p.etiqueta)}</span>` : ""}
          ${pr ? `<span class="sello" title="Promoción">${esc(SS.selloPromo(pr))}</span>` : ""}
          ${fotosDe(p).length > 1 ? `<span class="photo-count" title="${fotosDe(p).length} fotos"><svg class="icon" aria-hidden="true"><use href="#i-camara"/></svg>${fotosDe(p).length}</span>` : ""}
        </div>
        <div class="dish__body">
          <h3 class="dish__name">${esc(p.nombre)}</h3>
          ${p.iconos?.length ? `<p class="dish__icons">${iconos(p)}</p>` : ""}
          ${pr ? `<p class="dish__promo">🔥 ${pr.tipo === "2x1" ? "Pide 2 y paga 1" : "Promoción"}${SS.textoPromo(pr) ? " · " + esc(SS.textoPromo(pr)) : ""}</p>`
            : p.promoLuego && !p.agotado ? `<p class="dish__promo dish__promo--luego">⏰ Promo ${esc(p.promoLuego)}</p>` : ""}
          <p class="dish__desc">${esc(p.descripcion)}</p>
          <div class="dish__footer">${precio}${accion}</div>
        </div>
      </article>`;
  }

  /* Precio para mostrar: con promoción sale el anterior tachado */
  function precioHTML(p, pr) {
    const desde = p.desde ? "<small>desde</small> " : "";
    if (!pr || pr.tipo === "2x1") return `<span class="price">${desde}${pesos(p.precio)}</span>`;
    return `<span class="price price--promo">${desde}<s>${pesos(p.precio)}</s> ${pesos(SS.precioPromo(p.precio, pr))}</span>`;
  }

  /* Precio mínimo si las opciones definen el precio (para mostrar "desde") */
  function prepararPlato(p, sec) {
    const hz = SS.categoriaDisponible(sec);
    p = { ...p, agotado: estaAgotado(p), fuera: hz.ok ? "" : hz.texto };
    const ep = SS.estadoPromo(p.promo, SEDE);
    p.promoActiva = ep?.estado === "activa" ? p.promo : null;
    p.promoLuego = ep?.estado === "mas-tarde" ? `${SS.selloPromo(p.promo)} · ${ep.texto}` : "";
    const opcPrecio = (p.opciones || []).find(o => !o.multiple && o.valores.some(v => typeof v === "object" && v.precio != null));
    if (opcPrecio) {
      const precios = opcPrecio.valores.map(v => v.precio).filter(n => n != null);
      const min = Math.min(...precios);
      return { ...p, precio: min, desde: precios.some(n => n !== min) };
    }
    return p;
  }

  /* ---------- Secciones del menú ---------- */
  /* Texto del horario de una categoría (ej. "Se pide de 6:00 a.m. a 11:00 a.m.") */
  function textoHorarioCategoria(sec) {
    if (!sec.horario) return "";
    return SS.categoriaDisponible(sec, { dia: -1, minutos: -1 }).texto || "";
  }

  function renderMenu() {
    const html = MENU.map(sec => {
      const hz = SS.categoriaDisponible(sec);
      const grupos = sec.grupos.map(g => {
        const items = g.platos.map(p => { platos.push({ ...prepararPlato(p, sec), seccion: sec.id }); return tarjeta(platos[platos.length - 1], platos.length - 1); }).join("");
        const cols = g.platos[0]?.destacado ? "grid grid--featured" : (g.platos.length >= 5 ? "grid grid--3" : "grid");
        return `
          <div class="group">
            ${g.subtitulo ? `<h3 class="group__title">${esc(g.subtitulo)}</h3>` : ""}
            ${g.nota ? `<p class="group__note">${esc(g.nota)}</p>` : ""}
            <div class="${cols}">${items}</div>
          </div>`;
      }).join("");
      return `
        <section class="section menu-section" id="${esc(sec.id)}">
          <div class="container">
            <header class="section-head">
              <p class="section-head__kicker">${esc(sec.antetitulo)}</p>
              <h2 class="section-head__title">${esc(sec.titulo)}</h2>
              ${sec.nota ? `<p class="section-head__note">${esc(sec.nota)}</p>` : ""}
              ${sec.horario ? `<p class="section-head__hours ${hz.ok ? "" : "is-closed"}"><svg class="icon" aria-hidden="true"><use href="#i-clock"/></svg>${esc(textoHorarioCategoria(sec))}${hz.ok ? "" : " · ahora no está disponible"}</p>` : ""}
              <div class="divider" aria-hidden="true"><span>✦</span></div>
            </header>
            ${grupos}
          </div>
        </section>`;
    }).join("");
    const enPromo = platos.map((p, i) => [p, i]).filter(([p]) => p.promoActiva && !p.agotado && !p.fuera && p.precio != null);
    const promos = !enPromo.length ? "" : `
        <section class="section menu-section section--promos" id="promociones">
          <div class="container">
            <header class="section-head">
              <p class="section-head__kicker">Aprovecha</p>
              <h2 class="section-head__title">Promociones de hoy</h2>
              <div class="divider" aria-hidden="true"><span>✦</span></div>
            </header>
            <div class="grid ${enPromo.length >= 3 ? "grid--3" : ""}">${enPromo.map(([p, i]) => tarjeta({ ...p, destacado: false }, i)).join("")}</div>
          </div>
        </section>`;
    $("#secciones").innerHTML = promos + html;

    /* Foto que no existe → muestra el marcador "Foto próximamente" */
    $$("#secciones .dish__media img").forEach(img => {
      /* Si no hay foto pequeña se usa la grande; si tampoco hay, "Foto próximamente" */
      const fallo = () => {
        if (img.dataset.full && !img.src.endsWith(img.dataset.full)) { img.src = img.dataset.full; return; }
        img.removeEventListener("error", fallo);
        img.parentElement.classList.add("is-empty");
      };
      img.addEventListener("error", fallo);
      if (img.complete && img.naturalWidth === 0 && img.getAttribute("src")) fallo();
    });
  }

  /* ---------- Bebidas ---------- */
  function renderBebidas() {
    $("#listaBebidas").innerHTML = BEBIDAS.map(g => {
      const items = g.items.map(it => {
        const nombre = typeof it === "string" ? it : it.nombre;
        const agotado = estaAgotado(it);
        const precio = typeof it === "object" && it.precio != null ? it.precio : g.precio;
        /* "prefijo" del grupo (ej. "Jugo de") para que el pedido diga "Jugo de mora" */
        const nombrePedido = g.prefijo && !/^limonada/i.test(nombre) ? `${g.prefijo} ${nombre.toLowerCase()}` : nombre;
        platos.push({ nombre, nombrePedido, descripcion: g.titulo, precio, foto: null, seccion: "bebidas", agotado });
        const propio = agotado ? ` <small>Agotado</small>` : precio !== g.precio ? ` <small>${pesos(precio)}</small>` : "";
        return `<li><button type="button" class="drink${agotado ? " is-soldout" : ""}" data-idx="${platos.length - 1}"><span>${esc(nombre)}${propio}</span><b aria-hidden="true">+</b></button></li>`;
      }).join("");
      return `
        <div class="drinks__group">
          <h3><span>${esc(g.titulo)}</span><strong>${pesos(g.precio)}</strong></h3>
          <ul class="drinks__list">${items}</ul>
        </div>`;
    }).join("");
  }

  /* ---------- Sedes, horario y domicilios ---------- */
  /* Puntico verde/rojo con "Abierto · cierra a las…" */
  const estadoHTML = (s, clase = "") => {
    const e = SS.estadoSede(s);
    return e ? `<span class="open-state ${e.abierta ? "is-open" : "is-closed"} ${clase}"><i aria-hidden="true"></i>${esc(e.texto)}</span>` : "";
  };
  function renderSedes() {
    const horas = s => SS.textoHorario(s);
    const sedes = NEGOCIO.sedes.map(s => `
      <article class="info-card">
        <h3>${esc(s.nombre)}</h3>
        ${estadoHTML(s)}
        <p><svg class="icon"><use href="#i-pin"/></svg>${esc(s.direccion)}</p>
        <p>${esc(s.telefono)}</p>
        ${horas(s).length ? `<ul class="hours">${horas(s).map(h => `<li><span>${esc(h.dias)}</span><strong>${esc(h.horas)}</strong></li>`).join("")}</ul>` : ""}
        <div class="info-card__actions">
          <a class="chip chip--solid" href="${waLink(s.whatsapp, NEGOCIO.mensajePedido)}" target="_blank" rel="noopener" ${dm("Escribió por WhatsApp", { a: s.nombre, desde: "Sedes" })}>WhatsApp</a>
          ${urlSegura(s.mapa) ? `<a class="chip" href="${esc(s.mapa)}" target="_blank" rel="noopener" ${dm("Sede: cómo llegar", { a: s.nombre })}>Cómo llegar</a>` : ""}
        </div>
      </article>`).join("");
    const redes = NEGOCIO.instagram ? `
      <article class="info-card info-card--slim">
        <h3>Síguenos</h3>
        <div class="info-card__actions">
          <a class="chip" href="https://instagram.com/${esc(NEGOCIO.instagram)}" target="_blank" rel="noopener" ${dm("Abrió Instagram")}><svg class="icon"><use href="#i-insta"/></svg>@${esc(NEGOCIO.instagram)}</a>
        </div>
      </article>` : "";
    $("#infoSedes").innerHTML = sedes + redes;

    $("#infoDomicilios").innerHTML = NEGOCIO.domicilios.map(d => `
      <article class="delivery-card">
        <h3>${esc(d.sede)}</h3>
        <dl>
          <dt>Cobertura</dt><dd>${esc(d.zonas)}</dd>
          <dt>Costo del domicilio</dt><dd>${esc(d.costo)}</dd>
        </dl>
      </article>`).join("");
    $("#mediosPago").textContent = NEGOCIO.mediosPago;
  }

  /* ---------- Eventos ---------- */
  function renderEventos() {
    const ev = NEGOCIO.eventos;
    $("#eventosTexto").textContent = ev.texto;
    $("#eventosDatos").innerHTML = ev.datos.map(d => `<li><strong>${esc(d.titulo)}</strong><span>${esc(d.texto)}</span></li>`).join("");
  }

  /* ---------- Hoteles aliados ---------- */
  function renderHoteles() {
    const lista = HOTELES || [];
    $("#hoteles").hidden = lista.length === 0;
    $("#listaHoteles").innerHTML = lista.map((h, i) => {
      const fotos = h.fotos || [];
      const n = fotos.length;
      /* Una sola foto (la primera); al tocarla se abre la galería con todas */
      const foto = n
        ? `<button type="button" class="stay__photo" data-hotel="${i}" data-foto="0" aria-label="Ver las ${n} fotos de ${esc(h.nombre)}" ${dm("Hotel: vio fotos", { hotel: h.nombre })}>
             <img src="${esc(rutaFoto(RUTA_HOTELES, fotos[0]))}" alt="${esc(h.nombre)}" loading="lazy" decoding="async">
             <span class="placeholder"><svg class="icon"><use href="#i-camara"/></svg>Fotos próximamente</span>
             ${n > 1 ? `<span class="stay__count"><svg class="icon" aria-hidden="true"><use href="#i-camara"/></svg>${n} fotos</span>` : ""}
           </button>`
        : `<div class="stay__photo is-empty"><span class="placeholder"><svg class="icon"><use href="#i-camara"/></svg>Fotos próximamente</span></div>`;
      return `
        <article class="stay">
          ${foto}
          <div class="stay__body">
            <p class="stay__kicker"><span class="stay__num">${String(i + 1).padStart(2, "0")}</span><svg class="icon" aria-hidden="true"><use href="#i-pin"/></svg>${esc(h.municipio || "")}</p>
            <h3 class="stay__name">${esc(h.nombre)}</h3>
            ${h.descripcion ? `<p class="stay__desc">${esc(h.descripcion)}</p>` : ""}
            ${h.servicios?.length ? `<ul class="stay__amenities">${h.servicios.map(s => `<li>${esc(s)}</li>`).join("")}</ul>` : ""}
            ${h.beneficio ? `<div class="stay__perk"><span>Beneficio Santa Sazón</span><strong>${esc(h.beneficio)}</strong></div>` : ""}
            <div class="stay__actions">
              ${n ? `<button type="button" class="btn btn--gold btn--sm" data-hotel="${i}" data-foto="0" ${dm("Hotel: vio fotos", { hotel: h.nombre })}><svg class="icon" aria-hidden="true"><use href="#i-camara"/></svg> Ver fotos (${n})</button>` : ""}
              ${h.whatsapp
                ? `<a class="chip chip--solid" href="${waLink(h.whatsapp, "Hola, vengo de parte de Santa Sazón y quiero información para hospedarme.")}" target="_blank" rel="noopener" ${dm("Hotel: escribió por WhatsApp", { hotel: h.nombre })}><svg class="icon" aria-hidden="true"><use href="#i-whatsapp"/></svg>WhatsApp</a>`
                : `<span class="chip chip--solid is-disabled" title="Número pendiente"><svg class="icon" aria-hidden="true"><use href="#i-whatsapp"/></svg>WhatsApp</span>`}
              <a class="chip" href="${esc(urlSegura(h.mapa) || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${h.nombre} ${h.municipio || ""} Antioquia`)}`)}" target="_blank" rel="noopener" ${dm("Hotel: cómo llegar", { hotel: h.nombre })}><svg class="icon" aria-hidden="true"><use href="#i-pin"/></svg>Cómo llegar</a>
              ${urlSegura(h.web) ? `<a class="chip" href="${esc(h.web)}" target="_blank" rel="noopener" ${dm("Hotel: abrió su página", { hotel: h.nombre })}>Ver hotel</a>` : ""}
            </div>
          </div>
        </article>`;
    }).join("");
    $$("#listaHoteles .stay__photo img").forEach(img => {
      const marcar = () => img.parentElement.classList.add("is-empty");
      if (img.complete && img.naturalWidth === 0) marcar();
      img.addEventListener("error", marcar, { once: true });
    });
  }

  /* ---------- Navegación por categorías ---------- */
  function renderNav() {
    const enlaces = [["promociones", "🔥 Promos"], ...MENU.map(s => [s.id, s.menu]), ["bebidas", "Bebidas"], ["domicilios", "Domicilios"], ["eventos", "Eventos"], ["hoteles", "Hoteles"], ["contacto", "Sedes"]]
      .filter(([id]) => id === "promociones" || !document.getElementById(id)?.hidden);
    const track = $("#catnav");
    track.innerHTML = enlaces.map(([id, t]) => `<a href="#${id}" data-id="${id}" ${id === "promociones" && !document.getElementById(id) ? "hidden" : ""}>${esc(t)}</a>`).join("");

    /* Marca la categoría visible. Solo desplaza la barra horizontalmente
       (nunca la página), para que el scroll no se trabe en el celular. */
    let actual = null;
    const marcar = id => {
      if (id === actual) return;
      actual = id;
      $$("a", track).forEach(a => a.classList.toggle("is-active", a.dataset.id === id));
      const a = $(`a[data-id="${id}"]`, track);
      if (a) {
        const destino = a.offsetLeft - (track.clientWidth - a.offsetWidth) / 2;
        track.scrollTo({ left: Math.max(0, destino), behavior: "smooth" });
      }
    };
    obsNav = new IntersectionObserver(entradas => {
      entradas.forEach(e => { if (e.isIntersecting) marcar(e.target.id); });
    }, { rootMargin: "-40% 0px -55% 0px" });
    idsNav = enlaces.map(([id]) => id);
    observarNav();
  }
  let obsNav = null, idsNav = [];
  /* Al volver a dibujar el menú (cambio de sede) hay que vigilar las secciones nuevas */
  function observarNav() {
    const ap = $('#catnav a[data-id="promociones"]'); if (ap) ap.hidden = !document.getElementById("promociones");
    if (!obsNav) return;
    obsNav.disconnect();
    idsNav.forEach(id => { const el = document.getElementById(id); if (el) obsNav.observe(el); });
  }

  /* ---------- Buscador ---------- */
  function initBuscador() {
    const input = $("#buscar");
    const vacio = $("#sinResultados");
    let t, tMedir, ultimaBusqueda = "";
    input.addEventListener("input", () => {
      clearTimeout(t);
      t = setTimeout(() => {
        const q = normalizar(input.value.trim());
        let visibles = 0;
        $$(".dish, .drink").forEach(el => {
          const p = platos[el.dataset.idx];
          const ok = !q || normalizar(p.nombre + " " + p.descripcion).includes(q);
          (el.classList.contains("drink") ? el.parentElement : el).hidden = !ok;
          if (ok) visibles++;
        });
        $$(".group").forEach(g => { g.hidden = !$$(".dish", g).some(c => !c.hidden); });
        $$(".menu-section").forEach(s => { s.hidden = !$$(".group", s).some(g => !g.hidden); });
        $$(".drinks__group").forEach(g => { g.hidden = !$$("li", g).some(li => !li.hidden); });
        $("#bebidas").hidden = !!q && !$$("#listaBebidas li").some(li => !li.hidden);
        vacio.hidden = visibles > 0;
        clearTimeout(tMedir);
        if (q.length >= 3) tMedir = setTimeout(() => { if (q !== ultimaBusqueda) { ultimaBusqueda = q; medir("Buscó", { texto: q, resultados: visibles }); } }, 1500);
      }, 120);
    });
  }

  /* ---------- WhatsApp ---------- */
  const waLink = (numero, texto) => `https://wa.me/${numero}?text=${encodeURIComponent(texto)}`;

  function abrirSede(texto = NEGOCIO.mensajePedido, titulo = "¿A qué sede quieres escribir?", evento = "Escribió por WhatsApp", desde = "Botón Pedir") {
    $("#sedeTitulo").textContent = titulo;
    $("#sedeOpciones").innerHTML = NEGOCIO.sedes.map(s =>
      `<a class="btn btn--gold btn--block sede-btn" href="${waLink(s.whatsapp, texto)}" target="_blank" rel="noopener" ${dm(evento, { a: s.nombre, desde })}><span>${esc(s.nombre)}</span>${estadoHTML(s, "open-state--btn")}</a>`).join("");
    abrir($("#sede"));
  }

  /* ---------- Ventanas (dialog) ---------- */
  function abrir(dlg) {
    $$("dialog[open]").forEach(d => d !== dlg && d.close());
    if (typeof dlg.showModal === "function") { if (!dlg.open) dlg.showModal(); } else dlg.setAttribute("open", "");
    document.body.classList.add("no-scroll");
  }
  function initDialogs() {
    $$("dialog").forEach(dlg => {
      dlg.addEventListener("close", () => { if (!$("dialog[open]")) document.body.classList.remove("no-scroll"); });
      dlg.addEventListener("click", e => { if (e.target === dlg || e.target.closest("[data-cerrar]")) dlg.close(); });
    });
  }

  /* ---------- Detalle del plato (con opciones y cantidad) ---------- */
  let detalle = null; // { idx, cant }

  /* Lo que el cliente marcó en el detalle: por cada opción, un índice (o una lista si es múltiple) */
  function leerSeleccion(p) {
    return (p.opciones || []).map((o, oi) => {
      const marcadas = $$(`input[name="op${oi}"]:checked`, $("#detalleOpciones")).map(i => Number(i.value));
      return o.multiple ? marcadas : (marcadas[0] ?? 0);
    });
  }

  /* Precio y texto de una selección, siempre con los datos ACTUALES del menú.
     Devuelve null si la selección ya no es válida (el menú cambió). */
  function calcular(p, sel = []) {
    if (!p || p.precio == null || p.agotado || p.fuera) return null;
    let precio = p.precio;
    let extra = 0;
    const elegidas = [];
    const ops = p.opciones || [];
    if (sel.length !== ops.length) return null;
    for (let oi = 0; oi < ops.length; oi++) {
      const o = ops[oi];
      if (o.multiple) {
        if (!Array.isArray(sel[oi])) return null;
        const marcadas = sel[oi].map(vi => o.valores[vi]);
        if (marcadas.some(v => v == null)) return null;
        marcadas.forEach(v => { extra += v.extra || 0; });
        if (marcadas.length) elegidas.push(`${o.nombre}: ${marcadas.map(valorNombre).join(", ")}`);
      } else {
        const v = o.valores[sel[oi]];
        if (v == null) return null;
        if (typeof v === "object" && v.ninguno) continue; // "Sin huevos": no se anota
        if (typeof v === "object" && v.precio != null) precio = v.precio;
        if (typeof v === "object" && v.extra) extra += v.extra;
        elegidas.push(`${o.nombre}: ${valorNombre(v)}${o.porConfirmar ? " (precio por confirmar)" : ""}`);
      }
    }
    const pr = p.promoActiva;
    return { unit: SS.precioPromo(precio, pr) + extra, antes: precio + extra, elegidas, dosx1: pr?.tipo === "2x1" || undefined };
  }

  const precioElegido = p => calcular(p, leerSeleccion(p));

  function actualizarBotonDetalle() {
    const p = platos[detalle.idx];
    const { unit, antes, dosx1 } = precioElegido(p);
    $("#detalleCant").textContent = detalle.cant;
    $("#detallePrecio").innerHTML = unit < antes ? `<s>${pesos(antes)}</s> ${pesos(unit)}` : pesos(unit);
    $("#detallePrecio").classList.toggle("price--promo", unit < antes);
    $("#detalleAgregar span").textContent = `Agregar · ${pesos(unit * SS.pagaPor(detalle.cant, dosx1))}`;
  }

  function abrirDetalle(idx) {
    const p = platos[idx]; if (!p) return;
    medir(p.seccion === "bebidas" ? "Vio una bebida" : "Vio un plato", {
      plato: p.nombrePedido || p.nombre,
      categoria: MENU.find(s => s.id === p.seccion)?.menu || (p.seccion === "bebidas" ? "Bebidas" : p.seccion),
      estado: p.agotado ? "Agotado" : p.fuera ? "Fuera de horario" : "Disponible"
    });
    detalle = { idx: Number(idx), cant: 1 };
    const dlg = $("#detalle");
    const media = $("#detalleMedia");
    const fotos = fotosDe(p);
    media.hidden = fotos.length === 0;
    media.innerHTML = fotos.length ? carrusel(fotos, p.nombre, RUTA_FOTOS) : "";
    $("#detalleTitulo").textContent = p.nombre;
    $("#detalleDesc").textContent = p.descripcion;
    const prd = !p.agotado && !p.fuera && p.promoActiva;
    $("#detalleIconos").innerHTML = iconos(p) + (prd ? `<span class="icono-plato icono-plato--promo">🔥 ${prd.tipo === "2x1" ? "2x1: pide 2 y paga 1" : "Promoción " + esc(SS.selloPromo(prd))}${SS.textoPromo(prd) ? " · " + esc(SS.textoPromo(prd)) : ""}</span>` : "");

    $("#detalleOpciones").innerHTML = (p.opciones || []).map((o, oi) => `
      <fieldset class="options">
        <legend>${esc(o.nombre)}${o.multiple ? " <small>(opcional)</small>" : ""}${o.porConfirmar ? " <small>(precio por confirmar)</small>" : ""}</legend>
        <div class="options__list">
          ${o.valores.map((v, vi) => {
            const extraTxt = typeof v === "object" ? (v.extra ? ` +${pesos(v.extra)}` : (v.precio != null ? ` · ${pesos(v.precio)}` : "")) : "";
            return `<label class="opt"><input type="${o.multiple ? "checkbox" : "radio"}" name="op${oi}" value="${vi}" ${!o.multiple && vi === 0 ? "checked" : ""}><span>${esc(valorNombre(v))}${extraTxt}</span></label>`;
          }).join("")}
        </div>
      </fieldset>`).join("");

    const disponible = p.precio != null && !p.agotado && !p.fuera;
    $("#detalleCompra").hidden = !disponible;
    if (disponible) actualizarBotonDetalle();
    else $("#detallePrecio").textContent = p.agotado ? "Agotado por hoy" : p.fuera ? p.fuera : (p.precioTexto || "Próximamente");
    abrir(dlg);
    dlg.scrollTop = 0;
    if (fotos.length) initCarrusel($(".carousel", media));
  }

  /* ---------- Galería a pantalla completa (hoteles) ---------- */
  let galeria = null;
  function abrirGaleria(titulo, fotos, ruta, inicio = 0) {
    if (!fotos.length) return;
    const dlg = $("#galeria");
    $("#galeriaTitulo").textContent = titulo;
    $("#galeriaCarrusel").innerHTML = carrusel(fotos, titulo, ruta);
    $("#galeriaMini").innerHTML = fotos.length > 1 ? fotos.map((f, i) =>
      `<button type="button" data-mini="${i}" aria-label="Ver foto ${i + 1}"><img src="${esc(rutaFoto(ruta, f))}" alt="" loading="lazy" decoding="async"></button>`).join("") : "";
    abrir(dlg);
    const minis = $$("#galeriaMini button");
    galeria = initCarrusel($("#galeriaCarrusel .carousel"), inicio, i => {
      $("#galeriaCuenta").textContent = `${i + 1} / ${fotos.length}`;
      minis.forEach((m, j) => m.classList.toggle("is-active", i === j));
      minis[i]?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
    });
  }
  function initGaleria() {
    const dlg = $("#galeria");
    $("#galeriaMini").addEventListener("click", e => {
      const b = e.target.closest("[data-mini]"); if (b && galeria) galeria.ir(Number(b.dataset.mini));
    });
    dlg.addEventListener("keydown", e => {
      if (!galeria) return;
      if (e.key === "ArrowRight") galeria.ir(Math.min(galeria.total - 1, galeria.actual() + 1));
      if (e.key === "ArrowLeft") galeria.ir(Math.max(0, galeria.actual() - 1));
    });
  }

  function initDetalle() {
    $("#detalleOpciones").addEventListener("change", actualizarBotonDetalle);
    $("#detalleMenos").addEventListener("click", () => { if (detalle.cant > 1) { detalle.cant--; actualizarBotonDetalle(); } });
    $("#detalleMas").addEventListener("click", () => { if (detalle.cant < 50) { detalle.cant++; actualizarBotonDetalle(); } });
    $("#detalleAgregar").addEventListener("click", () => {
      const p = platos[detalle.idx];
      const sel = leerSeleccion(p);
      const { unit, elegidas, dosx1 } = calcular(p, sel);
      agregarAlCarrito({ idx: detalle.idx, nombre: p.nombrePedido || p.nombre, sel, opciones: elegidas, unit, dosx1, cant: detalle.cant });
      medir("Agregó al pedido", { plato: p.nombrePedido || p.nombre, cantidad: detalle.cant, valor: unit * SS.pagaPor(detalle.cant, dosx1), promo: p.promoActiva ? SS.selloPromo(p.promoActiva) : "No" });
      $("#detalle").close();
      aviso(`${detalle.cant} × ${p.nombre} agregado al pedido`);
    });
  }

  /* ---------- Carrito ---------- */
  let carrito = [];

  function cargarCarrito() {
    try { localStorage.removeItem("santasazon-carrito-v1"); } catch { /* */ }
    try {
      const guardado = JSON.parse(localStorage.getItem(CLAVE_CARRITO) || "[]");
      /* Conserva solo lo que sigue existiendo con el mismo nombre, y recalcula
         precio y opciones con el menú actual (por si cambiaron los precios) */
      carrito = guardado.flatMap(it => {
        const p = platos[it.idx];
        if (!p || (p.nombrePedido || p.nombre) !== it.nombre || !(it.cant > 0)) return [];
        const r = calcular(p, it.sel);
        return r ? [{ ...it, unit: r.unit, dosx1: r.dosx1, opciones: r.elegidas, cant: Math.min(50, Math.floor(it.cant)) }] : [];
      });
    } catch { carrito = []; }
  }
  const guardarCarrito = () => { try { localStorage.setItem(CLAVE_CARRITO, JSON.stringify(carrito)); } catch { /* modo privado */ } };
  const totalLinea = it => it.unit * SS.pagaPor(it.cant, it.dosx1);
  const totalCarrito = () => carrito.reduce((s, it) => s + totalLinea(it), 0);
  const unidades = () => carrito.reduce((s, it) => s + it.cant, 0);

  function agregarAlCarrito(item) {
    const clave = it => it.idx + "|" + JSON.stringify(it.sel);
    const existente = carrito.find(it => clave(it) === clave(item));
    if (existente) existente.cant += item.cant; else carrito.push(item);
    guardarCarrito();
    pintarCarrito();
  }

  /* En el mensaje de WhatsApp se aclara la promoción, para que la sede la reconozca */
  const promoTexto = it => { const pr = platos[it.idx]?.promoActiva; return !pr ? "" : pr.tipo === "2x1" ? " [Promo 2x1]" : ` [Promo ${SS.selloPromo(pr)}]`; };

  function pintarCarrito() {
    const n = unidades();
    const barra = $("#carritoBarra");
    barra.hidden = n === 0;
    document.body.classList.toggle("has-cart", n > 0);
    $("#carritoCuenta").textContent = n;
    $("#carritoBarraTotal").textContent = pesos(totalCarrito());

    $("#carritoLista").innerHTML = carrito.length ? carrito.map((it, i) => `
      <li class="cart-item">
        <div class="cart-item__info">
          <strong>${esc(it.nombre)}</strong>
          ${it.opciones.length ? `<small>${esc(it.opciones.join(" · "))}</small>` : ""}
          <span class="cart-item__price">${pesos(totalLinea(it))}${it.dosx1 ? ` <em class="cart-item__promo">2x1${it.cant < 2 ? " · agrega otro gratis" : ""}</em>` : ""}</span>
        </div>
        <div class="qty qty--sm">
          <button type="button" data-menos="${i}" aria-label="Quitar uno">−</button>
          <span>${it.cant}</span>
          <button type="button" data-mas="${i}" aria-label="Agregar uno">+</button>
        </div>
      </li>`).join("") : `<li class="cart-empty">Tu pedido está vacío. Agrega platos desde el menú.</li>`;
    $("#carritoTotal").textContent = pesos(totalCarrito());
    $("#carritoForm").hidden = carrito.length === 0;
  }

  function initCarrito() {
    cargarCarrito();

    /* Sedes en el formulario */
    $("#carritoSedes").innerHTML = NEGOCIO.sedes.map((s, i) =>
      `<label class="opt"><input type="radio" name="sede" value="${i}" ${(SEDE ? s.id === SEDE : i === 0) ? "checked" : ""} required><span>${esc(s.nombre)}</span></label>`).join("");

    /* Recordar los datos del cliente para la próxima vez */
    const CLAVE_DATOS = "santasazon-cliente-v1";
    const form = $("#carritoForm");
    try {
      const d = JSON.parse(localStorage.getItem(CLAVE_DATOS) || "{}");
      ["nombre", "direccion"].forEach(k => { if (d[k]) form.elements[k].value = d[k]; });
      if (!SEDE && d.sede != null && form.elements.sede[d.sede]) form.elements.sede[d.sede].checked = true;
    } catch { /* sin datos */ }

    const actualizarEntrega = () => {
      const domicilio = form.elements.entrega.value === "domicilio";
      $("#campoDireccion").hidden = !domicilio;
      form.elements.direccion.required = domicilio;
      $("#notaDomicilio").hidden = !domicilio;
    };
    form.addEventListener("change", e => {
      if (e.target.name === "entrega") actualizarEntrega();
      if (e.target.name === "sede") { const s = NEGOCIO.sedes[Number(e.target.value)]; if (s?.id && s.id !== SEDE) escogerSede(s.id, false); avisoCerrado(); }
    });
    actualizarEntrega();

    $("#carritoBarra").addEventListener("click", () => { avisoCerrado(); abrir($("#carrito")); });

    $("#carritoLista").addEventListener("click", e => {
      const b = e.target.closest("button"); if (!b) return;
      const i = Number(b.dataset.mas ?? b.dataset.menos);
      if (b.dataset.mas != null) carrito[i].cant++;
      else if (--carrito[i].cant <= 0) carrito.splice(i, 1);
      guardarCarrito(); pintarCarrito();
    });

    $("#carritoVaciar").addEventListener("click", () => {
      if (!confirm("¿Vaciar todo el pedido?")) return;
      carrito = []; guardarCarrito(); pintarCarrito();
    });

    form.addEventListener("submit", e => {
      e.preventDefault();
      if (!carrito.length) return;
      const f = form.elements;
      const sede = NEGOCIO.sedes[Number(f.sede.value)];
      const domicilio = f.entrega.value === "domicilio";
      try { localStorage.setItem(CLAVE_DATOS, JSON.stringify({ nombre: f.nombre.value.trim(), direccion: f.direccion.value.trim(), sede: Number(f.sede.value) })); } catch { /* */ }

      const lineas = carrito.map(it =>
        `• ${it.cant} × ${it.nombre}${it.opciones.length ? ` (${it.opciones.join(", ")})` : ""}${promoTexto(it)} — ${pesos(totalLinea(it))}`);
      const texto = [
        `Hola Santa Sazón ${sede.nombre} 😋, quiero hacer este pedido:`,
        "",
        ...lineas,
        "",
        `*Total productos: ${pesos(totalCarrito())}*${domicilio ? " (+ domicilio)" : ""}`,
        "",
        `Entrega: ${domicilio ? "Domicilio" : "Recoger en el restaurante"}`,
        `Nombre: ${f.nombre.value.trim()}`,
        domicilio ? `Dirección: ${f.direccion.value.trim()}` : null,
        `Pago: ${f.pago.value}`,
        f.nota.value.trim() ? `Nota: ${f.nota.value.trim()}` : null
      ].filter(l => l != null).join("\n");

      medir("Envió un pedido", {
        a: sede.nombre, entrega: domicilio ? "Domicilio" : "Recoger", pago: f.pago.value,
        total: totalCarrito(), productos: unidades(),
        platos: carrito.map(it => `${it.cant} ${it.nombre}`).join(", ").slice(0, 400)
      });
      window.open(waLink(sede.whatsapp, texto), "_blank", "noopener");
    });

    pintarCarrito();
  }

  /* Si la sede del pedido está cerrada, avisarlo en el carrito */
  function avisoCerrado() {
    const f = $("#carritoForm"), el = $("#carritoCerrado");
    if (!f || !el) return;
    const s = NEGOCIO.sedes[Number(f.elements.sede.value)];
    const e = SS.estadoSede(s);
    el.hidden = !e || e.abierta;
    if (e && !e.abierta) el.textContent = `${s.nombre} está cerrada ahora (${e.texto.replace(/^Cerrado · /, "")}). Puedes enviar tu pedido y te responden cuando abran.`;
  }

  /* ---------- Sede escogida ---------- */
  function renderSedeBar() {
    const s = sedeActual();
    const bar = $("#sedeBar");
    if (!NEGOCIO.sedes?.length || NEGOCIO.sedes.length < 2 && !s) { bar.hidden = true; return; }
    bar.hidden = false;
    bar.innerHTML = `
      <p class="sedebar__label">${s ? "Estás viendo el menú de" : "¿Desde qué sede vas a pedir?"}</p>
      <div class="sedebar__opts" role="radiogroup" aria-label="Sede">
        ${NEGOCIO.sedes.map(x => `<button type="button" role="radio" aria-checked="${x.id === SEDE}" class="${x.id === SEDE ? "is-active" : ""}" data-sede="${esc(x.id)}">${esc(x.nombre)}</button>`).join("")}
      </div>
      ${s ? estadoHTML(s, "sedebar__state") : `<p class="sedebar__hint">Así ves lo que hay disponible hoy en tu sede.</p>`}`;
    const hecho = $("#heroHorario");
    if (hecho) {
      const e = s && SS.estadoSede(s);
      hecho.textContent = e ? `${s.nombre}: ${e.texto}` : "Abierto todos los días";
    }
  }
  function escogerSede(id, avisar = true) {
    if (!NEGOCIO.sedes.some(s => s.id === id)) return;
    SEDE = id;
    try { localStorage.setItem(CLAVE_SEDE, id); } catch { /* */ }
    const q = $("#buscar").value;
    platos.length = 0;
    renderMenu(); renderBebidas(); renderSedeBar(); renderAnuncios(); observarNav();
    if (q) $("#buscar").dispatchEvent(new Event("input"));
    const radio = $$('#carritoSedes input').find(r => NEGOCIO.sedes[Number(r.value)]?.id === id);
    if (radio) radio.checked = true;
    if (avisar) aviso(`Menú de ${sedeActual().nombre}`);
  }

  /* ---------- Avisos del restaurante (plato del día, promociones) ---------- */
  function renderAnuncios() {
    const hoy = SS.hoy();
    const lista = ANUNCIOS.filter(a => a.visible !== false && (a.titulo || a.texto)
      && (!a.desde || a.desde <= hoy) && (!a.hasta || a.hasta >= hoy)
      && (!a.sede || !SEDE || a.sede === SEDE));
    const caja = $("#anuncios");
    caja.hidden = !lista.length;
    caja.classList.toggle("promos--varios", lista.length > 1);
    caja.innerHTML = lista.map(a => {
      const idx = a.plato ? platos.findIndex(p => p.nombre === a.plato && p.seccion !== "bebidas") : -1;
      const p = idx >= 0 ? platos[idx] : null;
      const sede = a.sede && !SEDE ? NEGOCIO.sedes.find(s => s.id === a.sede) : null;
      const foto = a.foto ? fotoMini(a.foto) : p?.foto ? fotoMini(p.foto) : "";
      const disponible = p && !p.agotado && !p.fuera && p.precio != null;
      return SS.avisoHTML(a, {
        esc, pesos, foto,
        precio: a.precio ?? (disponible ? SS.precioPromo(p.precio, p.promoActiva) : null),
        sede: sede?.nombre,
        nota: p?.agotado ? "Agotado por hoy" : p?.fuera || "",
        accion: p ? `data-promo="${idx}" data-titulo="${esc(a.titulo || a.texto || "")}"` : ""
      });
    }).join("");
  }

  /* ---------- Aviso breve ---------- */
  let avisoT;
  function aviso(texto) {
    const el = $("#aviso");
    el.textContent = texto;
    el.classList.add("is-visible");
    clearTimeout(avisoT);
    avisoT = setTimeout(() => el.classList.remove("is-visible"), 2200);
  }

  /* ---------- Eventos de la página ---------- */
  function initEventos() {
    document.addEventListener("click", e => {
      const m = e.target.closest("[data-medir]");
      if (m) { let d = {}; try { d = JSON.parse(m.dataset.medirDatos || "{}"); } catch { /* */ } medir(m.dataset.medir, d); }
      if (e.target.closest("[data-pedir]")) { abrirSede(); return; }
      const bs = e.target.closest("[data-sede]"); if (bs) { escogerSede(bs.dataset.sede); medir("Escogió sede"); return; }
      const promo = e.target.closest("[data-promo]"); if (promo) { medir("Tocó un aviso", { aviso: promo.dataset.titulo || "" }); abrirDetalle(promo.dataset.promo); return; }
      const fotoHotel = e.target.closest("[data-hotel]");
      if (fotoHotel) {
        const h = HOTELES[fotoHotel.dataset.hotel];
        if (h) abrirGaleria(h.nombre, h.fotos || [], RUTA_HOTELES, Number(fotoHotel.dataset.foto) || 0);
        return;
      }
      if (e.target.closest("[data-cotizar]")) { abrirSede(NEGOCIO.eventos.mensaje, "¿Con qué sede quieres cotizar?", "Cotizó un evento", "Eventos"); return; }
      const card = e.target.closest(".dish, .drink");
      if (card) abrirDetalle(card.dataset.idx);
    });
    document.addEventListener("keydown", e => {
      const card = e.target.closest?.(".dish");
      if (card && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); abrirDetalle(card.dataset.idx); }
    });
    /* Sombra del encabezado al hacer scroll (un solo listener pasivo) */
    const top = $("#topbar");
    let ticking = false;
    window.addEventListener("scroll", () => {
      if (ticking) return; ticking = true;
      requestAnimationFrame(() => { top.classList.toggle("is-scrolled", window.scrollY > 10); ticking = false; });
    }, { passive: true });
  }

  /* ---------- Carga de datos ---------- */
  async function cargarDatos() {
    /* ?t= evita que el navegador o GitHub muestren una versión vieja tras editar en el panel */
    let d = null;
    if (BORRADOR) { try { d = JSON.parse(localStorage.getItem("santasazon-borrador") || "null"); } catch { /* */ } }
    if (!d) {
      const r = await fetch(`data/menu.json?t=${Date.now()}`, { cache: "no-store" });
      if (!r.ok) throw new Error("HTTP " + r.status);
      d = await r.json();
    }
    const comunes = d.opcionesComunes || {};
    /* Las opciones pueden ser un nombre de opción común ("papa") o una opción propia */
    const resolver = ops => (ops || []).map(o => typeof o === "string" ? comunes[o] : o).filter(o => o && o.valores?.length);
    MENU = (d.menu || []).filter(s => s.visible !== false).map(s => ({
      ...s,
      grupos: (s.grupos || []).map(g => ({
        ...g,
        platos: (g.platos || []).filter(p => p.visible !== false).map(p => ({ ...p, opciones: resolver(p.opciones) }))
      })).filter(g => g.platos.length)
    })).filter(s => s.grupos.length);
    BEBIDAS = (d.bebidas || []).map(g => ({ ...g, items: (g.items || []).filter(it => it.visible !== false) })).filter(g => g.items.length);
    NEGOCIO = d.negocio || {};
    NEGOCIO.sedes ||= [];
    NEGOCIO.sedes.forEach((s, i) => { s.id ||= "sede-" + i; });
    HOTELES = d.hoteles || [];
    ANUNCIOS = d.anuncios || [];
    ICONOS = new Map(SS.iconosDe(d).map(i => [i.id, i]));
    /* Sede: la del enlace (?sede=itagui, para los QR), si no la que escogió antes */
    const pedida = new URLSearchParams(location.search).get("sede");
    let guardada = null; try { guardada = localStorage.getItem(CLAVE_SEDE); } catch { /* */ }
    SEDE = [pedida, guardada].find(id => id && NEGOCIO.sedes.some(s => s.id === id)) || (NEGOCIO.sedes.length === 1 ? NEGOCIO.sedes[0].id : null);
    if (pedida && SEDE === pedida) try { localStorage.setItem(CLAVE_SEDE, SEDE); } catch { /* */ }
  }

  /* ---------- Inicio ---------- */
  try {
    await cargarDatos();
  } catch (err) {
    console.error(err);
    $("#secciones").innerHTML = `<div class="container"><p class="search__empty">No pudimos cargar el menú. Revisa tu conexión y recarga la página.</p></div>`;
    return;
  }
  if (BORRADOR) {
    document.body.classList.add("is-preview");
    document.body.insertAdjacentHTML("afterbegin", `<div class="preview-bar">Vista previa · así se verá cuando publiques. Los clientes todavía no lo ven.</div>`);
  }
  cargarEstadisticas();
  renderMenu();
  renderBebidas();
  renderSedeBar();
  renderAnuncios();
  renderSedes();
  renderEventos();
  renderHoteles();
  renderNav();
  initBuscador();
  initDialogs();
  initDetalle();
  initCarrito();
  initGaleria();
  initEventos();

  /* Cada minuto se actualiza "Abierto/Cerrado" (y si cambió el día o la hora de una categoría, el menú) */
  let firma = "";
  const firmaAhora = () => SS.hoy() + MENU.map(s => SS.categoriaDisponible(s).ok ? 1 : 0).join("");
  firma = firmaAhora();
  setInterval(() => {
    renderSedeBar(); renderSedes();
    if (firmaAhora() !== firma && !$("dialog[open]")) { firma = firmaAhora(); escogerSedeSilencio(); }
  }, 60000);
  function escogerSedeSilencio() { const q = $("#buscar").value; platos.length = 0; renderMenu(); renderBebidas(); renderAnuncios(); observarNav(); if (q) $("#buscar").dispatchEvent(new Event("input")); }

  /* El menú se dibuja después de cargar: si el enlace traía #seccion (ej. un QR a #carnes), ir ahí */
  const destino = location.hash.length > 1 && document.getElementById(decodeURIComponent(location.hash.slice(1)));
  if (destino) {
    const ir = () => {
      const margen = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
      window.scrollTo({ top: destino.getBoundingClientRect().top + window.scrollY - margen, behavior: "instant" });
    };
    requestAnimationFrame(ir);
    setTimeout(ir, 350); // por si algo cambió de tamaño al cargar
  }
})();
