/* =====================================================================
   SANTA SAZÓN · LÓGICA DE LA PÁGINA
   No necesitas editar este archivo para cambiar platos o precios:
   eso se hace en js/menu.js
   ===================================================================== */
(() => {
  "use strict";

  const $ = (sel, ctx = document) => ctx.querySelector(sel);
  const $$ = (sel, ctx = document) => [...ctx.querySelectorAll(sel)];
  const pesos = n => "$" + Number(n).toLocaleString("es-CO");
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const normalizar = s => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const RUTA_FOTOS = "img/platos/";

  /* Índice plano de platos para el buscador y el detalle */
  const platos = [];

  /* ---------- Tarjeta de plato ---------- */
  function tarjeta(p, idx) {
    const clases = ["dish"];
    if (p.destacado) clases.push("dish--featured");
    const precio = p.precio != null ? `<span class="price">${pesos(p.precio)}</span>` : `<span class="price price--soon">Próximamente</span>`;
    return `
      <article class="${clases.join(" ")}" data-idx="${idx}" tabindex="0" role="button" aria-label="Ver ${esc(p.nombre)}">
        <div class="dish__media">
          <img src="${RUTA_FOTOS}${esc(p.foto)}" alt="${esc(p.nombre)}" loading="lazy" decoding="async" width="800" height="600">
          <div class="placeholder"><svg class="icon"><use href="#i-plato"/></svg>Foto próximamente</div>
          ${p.etiqueta ? `<span class="tag">${esc(p.etiqueta)}</span>` : ""}
        </div>
        <div class="dish__body">
          <h3 class="dish__name">${esc(p.nombre)}</h3>
          <p class="dish__desc">${esc(p.descripcion)}</p>
          <div class="dish__footer">${precio}<span class="dish__more">Ver más →</span></div>
        </div>
      </article>`;
  }

  /* ---------- Secciones del menú ---------- */
  function renderMenu() {
    const html = MENU.map(sec => {
      const grupos = sec.grupos.map(g => {
        const items = g.platos.map(p => { platos.push({ ...p, seccion: sec.id }); return tarjeta(p, platos.length - 1); }).join("");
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
              <div class="divider" aria-hidden="true"><span>✦</span></div>
            </header>
            ${grupos}
          </div>
        </section>`;
    }).join("");
    $("#secciones").innerHTML = html;

    /* Foto que no existe → muestra el marcador "Foto próximamente" */
    $$("#secciones .dish__media img").forEach(img => {
      const marcar = () => img.parentElement.classList.add("is-empty");
      if (img.complete && img.naturalWidth === 0) marcar();
      img.addEventListener("error", marcar, { once: true });
    });
  }

  /* ---------- Bebidas ---------- */
  function renderJugos() {
    $("[data-precio-agua]").textContent = pesos(JUGOS.precioAgua);
    $("[data-precio-leche]").textContent = pesos(JUGOS.precioLeche);
    $("#listaJugos").innerHTML = JUGOS.sabores.map(s => `<li>${esc(s)}</li>`).join("");
  }

  /* ---------- Sedes y horario ---------- */
  function renderSedes() {
    const sedes = NEGOCIO.sedes.map(s => `
      <article class="info-card">
        <h3>${esc(s.nombre)}</h3>
        <p><svg class="icon"><use href="#i-pin"/></svg>${esc(s.direccion)}</p>
        <p>${esc(s.telefono)}</p>
        <div class="info-card__actions">
          <a class="chip chip--solid" href="${waLink(s.whatsapp, NEGOCIO.mensajePedido)}" target="_blank" rel="noopener">WhatsApp</a>
          <a class="chip" href="${esc(s.mapa)}" target="_blank" rel="noopener">Cómo llegar</a>
        </div>
      </article>`).join("");
    const horario = `
      <article class="info-card">
        <h3>Horario</h3>
        <ul class="hours">${NEGOCIO.horario.map(([d, h]) => `<li><span>${esc(d)}</span><strong>${esc(h)}</strong></li>`).join("")}</ul>
        <div class="info-card__actions">
          <a class="chip" href="https://instagram.com/${esc(NEGOCIO.instagram)}" target="_blank" rel="noopener"><svg class="icon"><use href="#i-insta"/></svg>@${esc(NEGOCIO.instagram)}</a>
        </div>
      </article>`;
    $("#infoSedes").innerHTML = sedes + horario;
  }

  /* ---------- Navegación por categorías ---------- */
  function renderNav() {
    const enlaces = [...MENU.map(s => [s.id, s.menu]), ["bebidas", "Bebidas"], ["contacto", "Sedes"]];
    const track = $("#catnav");
    track.innerHTML = enlaces.map(([id, t]) => `<a href="#${id}" data-id="${id}">${esc(t)}</a>`).join("");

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
    const obs = new IntersectionObserver(entradas => {
      entradas.forEach(e => { if (e.isIntersecting) marcar(e.target.id); });
    }, { rootMargin: "-40% 0px -55% 0px" });
    enlaces.forEach(([id]) => { const el = document.getElementById(id); if (el) obs.observe(el); });
  }

  /* ---------- Buscador ---------- */
  function initBuscador() {
    const input = $("#buscar");
    const vacio = $("#sinResultados");
    let t;
    input.addEventListener("input", () => {
      clearTimeout(t);
      t = setTimeout(() => {
        const q = normalizar(input.value.trim());
        let visibles = 0;
        $$(".dish").forEach(card => {
          const p = platos[card.dataset.idx];
          const ok = !q || normalizar(p.nombre + " " + p.descripcion).includes(q);
          card.hidden = !ok; if (ok) visibles++;
        });
        $$(".group").forEach(g => { g.hidden = !$$(".dish", g).some(c => !c.hidden); });
        $$(".menu-section").forEach(s => { s.hidden = !$$(".group", s).some(g => !g.hidden); });
        vacio.hidden = visibles > 0;
      }, 120);
    });
  }

  /* ---------- WhatsApp ---------- */
  const waLink = (numero, texto) => `https://wa.me/${numero}?text=${encodeURIComponent(texto)}`;

  function abrirSede(texto = NEGOCIO.mensajePedido, plato = null) {
    const dlg = $("#sede");
    $("#sedeTexto").textContent = plato ? `Vas a pedir: ${plato}. Elige la sede y te abrimos WhatsApp.` : "Te abrimos WhatsApp con la sede que elijas.";
    $("#sedeOpciones").innerHTML = NEGOCIO.sedes.map(s =>
      `<a class="btn btn--gold btn--block" href="${waLink(s.whatsapp, texto)}" target="_blank" rel="noopener">${esc(s.nombre)}</a>`).join("");
    abrir(dlg);
  }

  /* ---------- Ventanas (dialog) ---------- */
  function abrir(dlg) {
    $$("dialog[open]").forEach(d => d !== dlg && d.close());
    if (typeof dlg.showModal === "function") dlg.showModal(); else dlg.setAttribute("open", "");
    document.body.classList.add("no-scroll");
  }
  function initDialogs() {
    $$("dialog").forEach(dlg => {
      dlg.addEventListener("close", () => { if (!$("dialog[open]")) document.body.classList.remove("no-scroll"); });
      dlg.addEventListener("click", e => { if (e.target === dlg || e.target.closest("[data-cerrar]")) dlg.close(); });
    });
  }

  function abrirDetalle(idx) {
    const p = platos[idx]; if (!p) return;
    const dlg = $("#detalle");
    const media = $(".sheet__media", dlg);
    const img = $("#detalleFoto");
    media.classList.remove("is-empty");
    img.onerror = () => media.classList.add("is-empty");
    img.src = RUTA_FOTOS + p.foto; img.alt = p.nombre;
    $("#detalleTitulo").textContent = p.nombre;
    $("#detalleDesc").textContent = p.descripcion;
    $("#detallePrecio").textContent = p.precio != null ? pesos(p.precio) : "Próximamente";
    const btn = $("#detallePedir");
    btn.hidden = p.precio == null;
    btn.onclick = () => abrirSede(`Hola Santa Sazón, quiero pedir: ${p.nombre} 😋`, p.nombre);
    abrir(dlg);
  }

  /* ---------- Eventos ---------- */
  function initEventos() {
    document.addEventListener("click", e => {
      if (e.target.closest("[data-pedir]")) { abrirSede(); return; }
      const card = e.target.closest(".dish");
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

  /* ---------- Inicio ---------- */
  renderMenu();
  renderJugos();
  renderSedes();
  renderNav();
  initBuscador();
  initDialogs();
  initEventos();
})();
