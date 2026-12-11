/* =====================================================================
   SANTA SAZÓN · PANEL DE ADMINISTRACIÓN
   - Se entra con usuario y contraseña.
   - La clave de GitHub (que permite guardar) se guarda CIFRADA en
     admin/accesos.json: sin una contraseña correcta no sirve para nada.
   - Los cambios se hacen en un borrador y se publican con "Publicar".
   ===================================================================== */
(() => {
  "use strict";

  /* ---------------- Utilidades ---------------- */
  const $ = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => [...c.querySelectorAll(s)];
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const pesos = n => "$" + Number(n || 0).toLocaleString("es-CO");
  const normal = s => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const slug = s => normal(s).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  const enc = new TextEncoder(), dec = new TextDecoder();
  const aB64 = u8 => { let b = ""; for (let i = 0; i < u8.length; i += 0x8000) b += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(b); };
  const deB64 = s => Uint8Array.from(atob(String(s).replace(/\s/g, "")), c => c.charCodeAt(0));

  const REPO = { owner: "JuanD123-marker", repo: "Santa-sazon", branch: "main" };
  const RUTA_JSON = "data/menu.json";
  const RUTA_ACCESOS = "admin/accesos.json";
  const CLAVE_SESION = "santasazon-panel-v2";
  const ES_LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  const ITERACIONES = 600000;
  const ETIQUETAS = ["Nuevo", "Especialidad", "Recomendado", "Plato estrella", "Fin de semana", "Para compartir"];

  let sesion = null;      // { usuario, nombre, token, master }
  let local = false;      // modo de prueba (no se conecta a GitHub)
  let accesosLocal = null;
  let data = null, sha = null, sucio = false;
  let vista = "platos";
  let hoja = null;        // { tipo, path }
  let busqueda = "";
  const previas = {};     // fotos recién subidas, para verlas antes de que GitHub las publique

  /* ---------------- Avisos ---------------- */
  let avisoT;
  function aviso(texto, tipo = "", ms = 3500) {
    const el = $("#aviso");
    el.textContent = texto;
    el.className = "aviso visible" + (tipo ? " aviso--" + tipo : "");
    clearTimeout(avisoT);
    avisoT = setTimeout(() => el.classList.remove("visible"), ms);
  }

  /* ---------------- Cifrado (para guardar la clave de GitHub) ---------------- */
  async function derivar(clave, sal, iter) {
    const base = await crypto.subtle.importKey("raw", enc.encode(clave), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "PBKDF2", salt: sal, iterations: iter, hash: "SHA-256" }, base,
      { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }
  async function cifrar(llave, bytes) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const c = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, llave, bytes));
    return { iv: aB64(iv), datos: aB64(c) };
  }
  async function descifrar(llave, { iv, datos }) {
    return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: deB64(iv) }, llave, deB64(datos)));
  }
  const llaveMaestra = raw => crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
  async function entradaUsuario(usuario, nombre, clave, masterRaw) {
    const sal = crypto.getRandomValues(new Uint8Array(16));
    return { usuario, nombre, sal: aB64(sal), iter: ITERACIONES, llave: await cifrar(await derivar(clave, sal, ITERACIONES), masterRaw) };
  }
  const usuarioValido = u => /^[a-z0-9._-]{3,20}$/.test(u);

  /* ---------------- GitHub ---------------- */
  async function gh(ruta, opts = {}, token = sesion?.token) {
    let r;
    try {
      r = await fetch(`https://api.github.com/repos/${REPO.owner}/${REPO.repo}${ruta}`, {
        ...opts, cache: "no-store",
        headers: {
          Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28",
          Authorization: `Bearer ${token}`, ...(opts.body ? { "Content-Type": "application/json" } : {})
        }
      });
    } catch { const e = new Error("No hay conexión a internet. Intenta de nuevo."); e.status = 0; throw e; }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = {
        401: "La clave de GitHub venció o no es válida.",
        403: "La clave de GitHub no tiene permiso para guardar.",
        404: "No se encontró la página en GitHub (o la clave no tiene acceso).",
        409: "Otra persona publicó cambios mientras editabas.",
        422: "Otra persona publicó cambios mientras editabas."
      }[r.status] || j.message || `Error ${r.status}`;
      const e = new Error(msg); e.status = r.status; throw e;
    }
    return j;
  }
  const rutaApi = p => "/contents/" + p.split("/").map(encodeURIComponent).join("/");
  const leerArchivo = (p, token) => gh(`${rutaApi(p)}?ref=${REPO.branch}`, {}, token);
  const escribirArchivo = (p, b64, mensaje, shaAnt, token) => gh(rutaApi(p), {
    method: "PUT", body: JSON.stringify({ message: mensaje, content: b64, branch: REPO.branch, ...(shaAnt ? { sha: shaAnt } : {}) })
  }, token);
  async function puedeGuardar(token) {
    const repo = await gh("", {}, token);
    if (!repo.permissions?.push) { const e = new Error("Esa clave puede ver la página pero no guardar. Necesita “Contents: Read and write”."); e.status = 403; throw e; }
  }

  /* ---------------- Accesos (usuarios) ---------------- */
  async function leerAccesosPublico() {
    /* Sin clave: primero GitHub (lo más nuevo), si falla, la copia publicada en la página */
    try {
      const r = await fetch(`https://api.github.com/repos/${REPO.owner}/${REPO.repo}/contents/${RUTA_ACCESOS}?ref=${REPO.branch}`, { cache: "no-store", headers: { Accept: "application/vnd.github+json" } });
      if (r.status === 404) return null;
      if (r.ok) { const j = await r.json(); return JSON.parse(dec.decode(deB64(j.content))); }
    } catch { /* sigue */ }
    const r = await fetch(`accesos.json?t=${Date.now()}`, { cache: "no-store" });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error("No se pudo revisar el usuario. Revisa el internet.");
    return r.json();
  }
  async function leerAccesos(token = sesion?.token) {
    if (local) return { acc: structuredClone(accesosLocal), sha: null };
    try { const f = await leerArchivo(RUTA_ACCESOS, token); return { acc: JSON.parse(dec.decode(deB64(f.content))), sha: f.sha }; }
    catch (e) { if (e.status === 404) return { acc: null, sha: null }; throw e; }
  }
  async function guardarAccesos(acc, shaAnt, mensaje, token = sesion?.token) {
    if (local) { accesosLocal = acc; return; }
    await escribirArchivo(RUTA_ACCESOS, aB64(enc.encode(JSON.stringify(acc, null, 2) + "\n")), mensaje, shaAnt, token);
  }

  /* ---------------- Sesión ---------------- */
  const leerSesion = () => { try { return JSON.parse(localStorage.getItem(CLAVE_SESION) || sessionStorage.getItem(CLAVE_SESION) || "null"); } catch { return null; } };
  function guardarSesion(s, recordar) {
    borrarSesion();
    (recordar ? localStorage : sessionStorage).setItem(CLAVE_SESION, JSON.stringify(s));
  }
  function borrarSesion() {
    [localStorage, sessionStorage].forEach(st => { st.removeItem(CLAVE_SESION); st.removeItem("santasazon-admin-v1"); });
  }

  /* ---------------- Rutas dentro de los datos ---------------- */
  const partes = p => String(p).split(".").filter(Boolean).map(k => /^\d+$/.test(k) ? Number(k) : k);
  const obtener = p => partes(p).reduce((o, k) => o?.[k], data);
  function poner(p, v) {
    const ks = partes(p); const ult = ks.pop();
    const o = ks.reduce((o, k) => o[k], data);
    if (v === undefined) delete o[ult]; else o[ult] = v;
  }
  const padre = p => { const k = partes(p); const i = k.pop(); return { arr: k.join("."), i }; };

  function marcarCambio(v = true) {
    sucio = v;
    $("#barraPublicar").hidden = !sucio;
  }
  window.addEventListener("beforeunload", e => { if (sucio) { e.preventDefault(); e.returnValue = ""; } });

  /* ---------------- Campos ---------------- */
  function campo(label, path, tipo = "texto", o = {}) {
    const v = obtener(path);
    const a = `data-bind="${esc(path)}" data-tipo="${tipo}"`;
    const ayuda = o.ayuda ? `<span class="ayuda">${o.ayuda}</span>` : "";
    let control;
    if (tipo === "area") control = `<textarea ${a} rows="${o.filas || 3}" placeholder="${esc(o.ph || "")}">${esc(v ?? "")}</textarea>`;
    else if (tipo === "lineas") control = `<textarea ${a} rows="${o.filas || 4}" placeholder="${esc(o.ph || "")}">${esc((v || []).join("\n"))}</textarea>`;
    else if (tipo === "dinero" || tipo === "precio") control = `<span class="dinero"><input ${a} inputmode="numeric" autocomplete="off" value="${v != null ? esc(Number(v).toLocaleString("es-CO")) : ""}" placeholder="${esc(o.ph || "0")}"></span>`;
    else control = `<input ${a} value="${esc(v ?? "")}" placeholder="${esc(o.ph || "")}" ${o.lista ? `list="${o.lista}"` : ""} ${o.max ? `maxlength="${o.max}"` : ""} ${o.tel ? 'inputmode="numeric"' : ""}>`;
    return `<label class="campo ${o.clase || ""}"><span class="campo__label">${esc(label)}</span>${control}${ayuda}</label>`;
  }
  /* Interruptor sí/no. "invertido": guarda false al apagarlo (disponible, visible) */
  function interruptor(titulo, detalle, path, invertido = false) {
    const v = obtener(path);
    const on = invertido ? v !== false : !!v;
    return `<label class="interruptor"><span class="interruptor__texto"><b>${esc(titulo)}</b>${detalle ? `<small>${esc(detalle)}</small>` : ""}</span>
      <input type="checkbox" data-bind="${esc(path)}" data-tipo="${invertido ? "mostrar" : "si"}" ${on ? "checked" : ""}></label>`;
  }
  function leerControl(el) {
    const t = el.dataset.tipo;
    if (t === "si") return el.checked ? true : undefined;
    if (t === "mostrar") return el.checked ? undefined : false;
    if (t === "dinero" || t === "precio") { const d = el.value.replace(/\D/g, ""); return d ? Number(d) : (t === "precio" ? null : undefined); }
    if (t === "lineas") { const a = el.value.split("\n").map(s => s.trim()).filter(Boolean); return a.length ? a : undefined; }
    return el.value.trim() === "" ? undefined : el.value;
  }
  const orden = (arr, i, total, texto = "Orden") => `
    <div class="orden"><span>${texto}</span>
      <button type="button" class="icono" data-act="subir" data-path="${esc(arr)}" data-i="${i}" ${i === 0 ? "disabled" : ""} aria-label="Subir">↑</button>
      <button type="button" class="icono" data-act="bajar" data-path="${esc(arr)}" data-i="${i}" ${i >= total - 1 ? "disabled" : ""} aria-label="Bajar">↓</button>
    </div>`;

  /* ---------------- Fotos ---------------- */
  const srcFoto = (carpeta, f) => previas[f] || (/^https?:\/\//i.test(f) ? f : `../img/${carpeta}/${f}`);
  const imgFoto = (carpeta, f) => f ? `<img src="${esc(srcFoto(carpeta, f))}" alt="" loading="lazy">` : "";
  const inputFoto = (path, modo, carpeta, base) =>
    `<input type="file" accept="image/*" ${modo === "agregar" ? "multiple" : ""} data-subir="${esc(path)}" data-modo="${modo}" data-carpeta="${carpeta}" data-base="${esc(base || "")}">`;

  function portada(path, carpeta, base) {
    const f = obtener(path);
    return `<div class="portada">
      ${f ? imgFoto(carpeta, f) : ""}
      <span class="portada__vacia"><svg class="i"><use href="#i-camara"/></svg>${f ? "La foto aún no está en la página" : "Sin foto"}</span>
      <label class="subir"><svg class="i"><use href="#i-camara"/></svg>${f ? "Cambiar foto" : "Subir foto"}${inputFoto(path, "poner", carpeta, base)}</label>
    </div>`;
  }
  function galeria(path, carpeta, base, primeraEsPortada = false) {
    const fotos = obtener(path) || [];
    return `<div class="galeria">
      ${fotos.map((f, i) => `
        <div class="mini">
          <div class="mini__foto">${imgFoto(carpeta, f)}</div>
          ${primeraEsPortada && i === 0 ? '<span class="mini__tag">Principal</span>' : ""}
          <div class="mini__acciones">
            <button type="button" class="icono" data-act="subir" data-path="${esc(path)}" data-i="${i}" ${i === 0 ? "disabled" : ""} aria-label="Mover a la izquierda">←</button>
            <button type="button" class="icono" data-act="bajar" data-path="${esc(path)}" data-i="${i}" ${i === fotos.length - 1 ? "disabled" : ""} aria-label="Mover a la derecha">→</button>
            <button type="button" class="icono icono--rojo" data-act="borrar" data-path="${esc(path)}" data-i="${i}" data-que="esta foto" aria-label="Quitar foto">✕</button>
          </div>
        </div>`).join("")}
      <label class="mini--subir"><svg class="i"><use href="#i-camara"/></svg>Agregar fotos${inputFoto(path, "agregar", carpeta, base)}</label>
    </div>`;
  }

  async function reducir(file) {
    let img;
    try { img = await createImageBitmap(file); }
    catch { throw new Error("No se pudo abrir esa imagen. Usa una foto JPG o PNG."); }
    const k = Math.min(1, 1400 / img.width, 1400 / img.height);
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const url = c.toDataURL("image/jpeg", 0.8);
    return { url, b64: url.split(",")[1] };
  }
  async function subirFotos(input) {
    const files = [...input.files]; if (!files.length) return;
    const { subir: path, modo, carpeta, base } = input.dataset;
    try {
      for (const [n, file] of files.entries()) {
        aviso(files.length > 1 ? `Subiendo foto ${n + 1} de ${files.length}…` : "Subiendo foto…", "", 120000);
        const { url, b64 } = await reducir(file);
        const nombre = `${slug(base) || "foto"}-${Date.now().toString(36)}.jpg`;
        if (!local) await escribirArchivo(`img/${carpeta}/${nombre}`, b64, `Foto nueva: ${nombre}`);
        previas[nombre] = url;
        if (modo === "poner") poner(path, nombre);
        else poner(path, [...(obtener(path) || []), nombre]);
      }
      marcarCambio(); refrescar();
      aviso("Foto lista. Toca “Publicar” para que salga en la página.", "ok");
    } catch (e) { aviso(e.message, "error", 6000); }
  }

  /* ---------------- Ayudas del menú ---------------- */
  const comunes = () => data.opcionesComunes || (data.opcionesComunes = {});
  const opcionReal = o => typeof o === "string" ? comunes()[o] : o;
  function usosComun(id) {
    let n = 0;
    data.menu.forEach(s => s.grupos.forEach(g => g.platos.forEach(p => { if ((p.opciones || []).includes(id)) n++; })));
    return n;
  }
  function precioTexto(p) {
    const ops = (p.opciones || []).map(opcionReal).filter(Boolean);
    const conPrecio = ops.find(o => !o.multiple && (o.valores || []).some(v => v.precio != null));
    if (conPrecio) {
      const ps = conPrecio.valores.map(v => v.precio).filter(n => n != null);
      return (new Set(ps).size > 1 ? "Desde " : "") + pesos(Math.min(...ps));
    }
    return p.precio != null ? pesos(p.precio) : (p.precioTexto || "Sin precio");
  }
  const estadoPlato = p => p.visible === false ? '<span class="estado estado--oculto">Oculto</span>'
    : p.disponible === false ? '<span class="estado estado--agotado">Agotado</span>' : "";
  const fotoFila = (carpeta, f, icono = "i-plato") =>
    `<span class="fila__foto"><svg class="i"><use href="#${icono}"/></svg>${f ? imgFoto(carpeta, f) : ""}</span>`;
  const coincide = (...textos) => !busqueda || normal(textos.join(" ")).includes(normal(busqueda));

  /* =====================================================================
     PANTALLAS
     ===================================================================== */

  /* ---------- Platos ---------- */
  function pantallaPlatos() {
    const total = data.menu.reduce((n, s) => n + s.grupos.reduce((m, g) => m + g.platos.length, 0), 0);
    const cats = data.menu.map((s, si) => {
      const grupos = s.grupos.map((g, gi) => {
        const filas = g.platos.map((p, pi) => ({ p, path: `menu.${si}.grupos.${gi}.platos.${pi}` }))
          .filter(({ p }) => coincide(p.nombre, p.descripcion, s.titulo, g.subtitulo));
        if (busqueda && !filas.length) return "";
        return `
          ${g.subtitulo ? `<p class="apartado">${esc(g.subtitulo)}</p>` : ""}
          <ul class="lista">${filas.map(({ p, path }) => `
            <li><button type="button" class="fila ${p.visible === false || p.disponible === false ? "apagada" : ""}" data-abrir="plato" data-path="${path}">
              ${fotoFila("platos", p.foto)}
              <span class="fila__texto"><b>${esc(p.nombre || "(sin nombre)")}</b><small>${esc(precioTexto(p))}</small></span>
              ${estadoPlato(p)}<svg class="i"><use href="#i-flecha"/></svg>
            </button></li>`).join("")}</ul>
          ${busqueda ? "" : `<div class="pie"><button type="button" class="boton boton--agregar" data-act="nuevoPlato" data-path="menu.${si}.grupos.${gi}.platos">+ Agregar plato${g.subtitulo ? ` en ${esc(g.subtitulo)}` : ""}</button></div>`}`;
      }).join("");
      if (busqueda && !grupos.trim()) return "";
      return `
        <section class="tarjeta ${s.visible === false ? "oculta" : ""}" id="cat-${si}">
          <div class="tarjeta__cabeza">
            <h2>${esc(s.titulo)}${s.visible === false ? "<small>Oculta en la página</small>" : ""}</h2>
            <button type="button" class="boton boton--suave boton--chico" data-abrir="categoria" data-path="menu.${si}"><svg class="i" style="width:16px;height:16px"><use href="#i-lapiz"/></svg>Editar</button>
          </div>
          ${grupos}
        </section>`;
    }).join("");
    return `
      <div class="titulo"><h1>Platos</h1><p>Toca un plato para cambiar su precio, foto o descripción. ${total} platos en el menú.</p></div>
      <label class="buscar"><svg class="i"><use href="#i-buscar"/></svg><input type="search" data-buscar placeholder="Buscar un plato…" value="${esc(busqueda)}"></label>
      ${busqueda ? "" : `<div class="chips">${data.menu.map((s, si) => `<button type="button" data-ir-cat="${si}">${esc(s.menu || s.titulo)}</button>`).join("")}</div>`}
      ${cats || `<p class="vacio">No hay platos con “${esc(busqueda)}”.</p>`}
      ${busqueda ? "" : `<button type="button" class="boton boton--agregar" data-act="nuevaCategoria">+ Nueva categoría</button>`}`;
  }

  /* ---------- Agotados ---------- */
  function pantallaAgotados() {
    const agotados = [];
    data.menu.forEach(s => s.grupos.forEach(g => g.platos.forEach(p => { if (p.disponible === false) agotados.push(p); })));
    data.bebidas.forEach(g => g.items.forEach(b => { if (b.disponible === false) agotados.push(b); }));
    const boton = path => {
      const no = obtener(path)?.disponible === false;
      return `<button type="button" class="hay ${no ? "hay--no" : "hay--si"}" data-act="hay" data-path="${path}">${no ? "Agotado" : "Hay"}</button>`;
    };
    const platos = data.menu.map((s, si) => {
      const filas = [];
      s.grupos.forEach((g, gi) => g.platos.forEach((p, pi) => {
        if (p.visible === false || !coincide(p.nombre, s.titulo)) return;
        const path = `menu.${si}.grupos.${gi}.platos.${pi}`;
        filas.push(`<li><div class="fila ${p.disponible === false ? "apagada" : ""}">${fotoFila("platos", p.foto)}<span class="fila__texto"><b>${esc(p.nombre)}</b><small>${esc(precioTexto(p))}</small></span>${boton(path)}</div></li>`);
      }));
      return filas.length ? `<section class="tarjeta"><div class="tarjeta__cabeza"><h2>${esc(s.titulo)}</h2></div><ul class="lista">${filas.join("")}</ul></section>` : "";
    }).join("");
    const bebidas = data.bebidas.map((g, gi) => {
      const filas = g.items.map((b, bi) => (b.visible === false || !coincide(b.nombre, g.titulo)) ? "" :
        `<li><div class="fila ${b.disponible === false ? "apagada" : ""}">${fotoFila("", null, "i-vaso")}<span class="fila__texto"><b>${esc(b.nombre)}</b><small>${esc(g.titulo)}</small></span>${boton(`bebidas.${gi}.items.${bi}`)}</div></li>`).join("");
      return filas ? `<section class="tarjeta"><div class="tarjeta__cabeza"><h2>${esc(g.titulo)}</h2></div><ul class="lista">${filas}</ul></section>` : "";
    }).join("");
    return `
      <div class="titulo"><h1>Agotados hoy</h1><p>Toca <b>Hay</b> para marcar lo que se acabó. En la página sale como “Agotado” y no se puede pedir.</p></div>
      <div class="resumen"><span>${agotados.length ? `<b>${agotados.length}</b> ${agotados.length === 1 ? "cosa agotada" : "cosas agotadas"}` : "Todo está disponible"}</span>
        ${agotados.length ? `<button type="button" class="boton boton--suave boton--chico" data-act="todoHay">Volver a poner todo disponible</button>` : ""}</div>
      <label class="buscar"><svg class="i"><use href="#i-buscar"/></svg><input type="search" data-buscar placeholder="Buscar…" value="${esc(busqueda)}"></label>
      ${platos}${bebidas}`;
  }

  /* ---------- Bebidas ---------- */
  function pantallaBebidas() {
    return `
      <div class="titulo"><h1>Bebidas</h1><p>Cada grupo tiene un precio para todas sus bebidas. Toca una bebida para cambiarla.</p></div>
      ${data.bebidas.map((g, gi) => `
        <section class="tarjeta">
          <div class="tarjeta__cabeza">
            <h2>${esc(g.titulo)}<small>${pesos(g.precio)} cada una</small></h2>
            <button type="button" class="boton boton--suave boton--chico" data-abrir="grupoBebida" data-path="bebidas.${gi}"><svg class="i" style="width:16px;height:16px"><use href="#i-lapiz"/></svg>Editar</button>
          </div>
          <ul class="lista">${g.items.map((b, bi) => `
            <li><button type="button" class="fila ${b.visible === false || b.disponible === false ? "apagada" : ""}" data-abrir="bebida" data-path="bebidas.${gi}.items.${bi}">
              <span class="fila__texto"><b>${esc(b.nombre || "(sin nombre)")}</b><small>${b.precio != null ? pesos(b.precio) : pesos(g.precio)}</small></span>
              ${estadoPlato(b)}<svg class="i"><use href="#i-flecha"/></svg>
            </button></li>`).join("")}</ul>
          <div class="pie"><button type="button" class="boton boton--agregar" data-act="nuevaBebida" data-path="bebidas.${gi}.items">+ Agregar bebida</button></div>
        </section>`).join("")}
      <button type="button" class="boton boton--agregar" data-act="nuevoGrupoBebida">+ Nuevo grupo de bebidas</button>`;
  }

  /* ---------- Restaurante ---------- */
  function lista(path, tpl, txtAgregar, contenido, quitar = "este") {
    const arr = obtener(path) || [];
    return `${arr.map((_, i) => `
      <div class="opcion">${contenido(`${path}.${i}`, i)}
        <div class="orden"><span></span>
          <button type="button" class="icono" data-act="subir" data-path="${path}" data-i="${i}" ${i === 0 ? "disabled" : ""} aria-label="Subir">↑</button>
          <button type="button" class="icono" data-act="bajar" data-path="${path}" data-i="${i}" ${i === arr.length - 1 ? "disabled" : ""} aria-label="Bajar">↓</button>
          <button type="button" class="icono icono--rojo" data-act="borrar" data-path="${path}" data-i="${i}" data-que="${esc(quitar)}" aria-label="Quitar">✕</button>
        </div>
      </div>`).join("")}
      <button type="button" class="boton boton--agregar" data-act="agregar" data-path="${path}" data-tpl="${tpl}">${txtAgregar}</button>`;
  }
  function pantallaRestaurante() {
    const n = data.negocio;
    n.eventos ||= {};
    return `
      <div class="titulo"><h1>Restaurante</h1><p>Direcciones, horarios, domicilios y eventos. Estos datos salen en la parte de abajo de la página.</p></div>
      <section class="tarjeta"><div class="tarjeta__cabeza"><h2>Sedes</h2></div><div class="tarjeta__cuerpo">
        ${lista("negocio.sedes", "sede", "+ Agregar sede", p => `
          <div class="fila2">
            ${campo("Nombre de la sede", p + ".nombre", "texto", { ph: "Ej. Abejorral" })}
            ${campo("Teléfono (como se verá)", p + ".telefono", "texto", { ph: "321 751 1221" })}
          </div>
          ${campo("Dirección", p + ".direccion")}
          ${campo("Número de WhatsApp", p + ".whatsapp", "texto", { tel: true, ph: "573001234567", ayuda: "Con 57 adelante y sin espacios. Aquí llegan los pedidos de esta sede." })}
          ${campo("Enlace de Google Maps", p + ".mapa", "texto", { ph: "https://maps.app.goo.gl/…", ayuda: "En Google Maps busca la sede, toca “Compartir” y copia el enlace." })}`, "esta sede")}
      </div></section>

      <section class="tarjeta"><div class="tarjeta__cabeza"><h2>Horario</h2></div><div class="tarjeta__cuerpo">
        ${lista("negocio.horario", "horario", "+ Agregar horario", p => `<div class="fila2">${campo("Días", p + ".dias", "texto", { ph: "Lunes a viernes" })}${campo("Horas", p + ".horas", "texto", { ph: "8:00 a.m. – 5:00 p.m." })}</div>`, "este horario")}
      </div></section>

      <section class="tarjeta"><div class="tarjeta__cabeza"><h2>Domicilios</h2></div><div class="tarjeta__cuerpo">
        ${lista("negocio.domicilios", "domicilio", "+ Agregar zona de domicilios", p => `
          <div class="fila2">${campo("Sede", p + ".sede")}${campo("Cuánto cuesta", p + ".costo", "texto", { ph: "Ej. Desde $5.000" })}</div>
          ${campo("A dónde llevan", p + ".zonas", "area", { filas: 2 })}`, "esta zona")}
        ${campo("Formas de pago", "negocio.mediosPago", "texto", { ph: "Ej. Efectivo, transferencia y tarjeta" })}
      </div></section>

      <section class="tarjeta"><div class="tarjeta__cabeza"><h2>Eventos</h2></div><div class="tarjeta__cuerpo">
        ${campo("Texto de la sección de eventos", "negocio.eventos.texto", "area", { filas: 4 })}
        <p class="campo__label">Datos destacados (los 3 cuadritos)</p>
        ${lista("negocio.eventos.datos", "dato", "+ Agregar dato", p => `<div class="fila2">${campo("Título", p + ".titulo", "texto", { ph: "Hasta 150" })}${campo("Texto", p + ".texto", "texto", { ph: "personas en el restaurante" })}</div>`, "este dato")}
        ${campo("Mensaje que se envía al cotizar", "negocio.eventos.mensaje", "area", { filas: 3, ayuda: "Es el texto que le aparece escrito al cliente en WhatsApp al tocar “Cotizar mi evento”." })}
      </div></section>

      <section class="tarjeta"><div class="tarjeta__cabeza"><h2>Redes y mensajes</h2></div><div class="tarjeta__cuerpo">
        ${campo("Instagram", "negocio.instagram", "texto", { ph: "restaurantesantasazon", ayuda: "Solo el nombre, sin @." })}
        ${campo("Mensaje al tocar “Pide por WhatsApp”", "negocio.mensajePedido", "area", { filas: 2 })}
      </div></section>`;
  }

  /* ---------- Hoteles ---------- */
  function pantallaHoteles() {
    const hs = data.hoteles || [];
    return `
      <div class="titulo"><h1>Hoteles aliados</h1><p>Hoteles con convenio que se recomiendan en la página. Si no hay ninguno, la sección no aparece.</p></div>
      <section class="tarjeta"><ul class="lista">
        ${hs.map((h, i) => `<li><button type="button" class="fila" data-abrir="hotel" data-path="hoteles.${i}">
          ${fotoFila("hoteles", (h.fotos || [])[0], "i-cama")}
          <span class="fila__texto"><b>${esc(h.nombre || "(sin nombre)")}</b><small>${esc(h.municipio || "")} · ${(h.fotos || []).length} fotos</small></span>
          <svg class="i"><use href="#i-flecha"/></svg></button></li>`).join("") || `<li class="vacio">Todavía no hay hoteles.</li>`}
      </ul></section>
      <button type="button" class="boton boton--agregar" data-act="nuevoHotel">+ Agregar hotel</button>`;
  }

  /* ---------- Cuenta ---------- */
  let cacheAccesos = null;
  function pantallaCuenta() {
    const personas = cacheAccesos?.usuarios;
    return `
      <div class="titulo"><h1>Hola, ${esc(sesion.nombre || sesion.usuario)}</h1><p>Usuario: <b>${esc(sesion.usuario)}</b>${local ? " · modo de prueba" : ""}</p></div>
      <section class="tarjeta"><div class="tarjeta__cabeza"><h2>Personas con acceso<small>Pueden entrar a este panel y cambiar la página</small></h2></div>
        <div>${personas ? personas.map(u => `
          <div class="persona"><span class="persona__avatar">${esc((u.nombre || u.usuario)[0].toUpperCase())}</span>
            <div><b>${esc(u.nombre || u.usuario)}${u.usuario === sesion.usuario ? " (tú)" : ""}</b><small>Usuario: ${esc(u.usuario)}</small></div>
            ${u.usuario !== sesion.usuario ? `<button type="button" class="boton boton--peligro boton--chico" data-act="quitarPersona" data-usuario="${esc(u.usuario)}">Quitar</button>` : ""}
          </div>`).join("") : `<p class="vacio">Cargando…</p>`}</div>
        <div class="pie"><button type="button" class="boton boton--agregar" data-abrir="personaNueva">+ Dar acceso a otra persona</button></div>
      </section>
      <section class="tarjeta"><div class="tarjeta__cabeza"><h2>Seguridad</h2></div><div class="tarjeta__cuerpo">
        <button type="button" class="boton boton--suave" data-abrir="miClave">Cambiar mi contraseña</button>
        <button type="button" class="boton boton--suave" data-abrir="claveGithub">Cambiar la clave de GitHub</button>
        <p class="ayuda">La clave de GitHub es la que permite guardar. Si vence (normalmente cada año), crea una nueva y pégala aquí. Nadie tendrá que cambiar su contraseña.</p>
      </div></section>
      <button type="button" class="boton boton--peligro boton--grande" data-act="salir">Cerrar sesión</button>`;
  }
  async function cargarPersonas() {
    try { cacheAccesos = (await leerAccesos()).acc || { usuarios: [] }; }
    catch (e) { aviso(e.message, "error"); cacheAccesos = { usuarios: [] }; }
    if (vista === "cuenta") renderVista();
  }

  const PANTALLAS = { platos: pantallaPlatos, agotados: pantallaAgotados, bebidas: pantallaBebidas, restaurante: pantallaRestaurante, hoteles: pantallaHoteles, cuenta: pantallaCuenta };

  function renderVista() {
    $$("[data-vista]").forEach(b => b.classList.toggle("activo", b.dataset.vista === vista));
    const foco = document.activeElement?.matches?.("[data-buscar]");
    $("#vista").innerHTML = PANTALLAS[vista]();
    if (foco) { const i = $("[data-buscar]"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  }
  function irA(v) {
    vista = v; busqueda = "";
    renderVista(); window.scrollTo(0, 0);
    if (v === "cuenta") cargarPersonas();
  }

  /* =====================================================================
     HOJAS DE EDICIÓN
     ===================================================================== */
  /* ---------- Listas de lo que escoge el cliente (Carne, Papa, Adiciones…) ---------- */
  const textoValor = v => v.extra != null ? `${v.nombre || "…"} +${pesos(v.extra)}` : v.precio != null ? `${v.nombre || "…"} ${pesos(v.precio)}` : (v.nombre || "…");
  const resumenLista = o => (o.valores || []).map(textoValor).join(" · ") || "Sin opciones todavía";
  function platosQueUsan(id) {
    const r = [];
    data.menu.forEach(s => s.grupos.forEach(g => g.platos.forEach(p => { if ((p.opciones || []).includes(id)) r.push(p.nombre || "(sin nombre)"); })));
    return r;
  }
  function idUnico(nombre) {
    let base = slug(nombre) || "lista", id = base, n = 2;
    while (comunes()[id]) id = `${base}-${n++}`;
    return id;
  }
  /* Todas las opciones de los platos pasan a ser listas con nombre, reutilizables */
  function unificarListas() {
    const com = comunes();
    const firmas = new Map(Object.entries(com).map(([id, o]) => [JSON.stringify(o), id]));
    data.menu.forEach(s => s.grupos.forEach(g => g.platos.forEach(p => {
      if (!p.opciones) return;
      p.opciones = p.opciones.map(o => {
        if (typeof o === "string") return o;
        const f = JSON.stringify(o);
        let id = firmas.get(f);
        if (!id) { id = idUnico(o.nombre); com[id] = o; firmas.set(f, id); }
        return id;
      });
    })));
  }
  function vistaPrevia(o) {
    const tipo = o.multiple ? "checkbox" : "radio";
    return `<p class="previa__titulo">${esc(o.nombre || "(sin nombre)")}${o.multiple ? " <small>(opcional)</small>" : ""}</p>
      <div class="previa__chips">${(o.valores || []).map((v, i) => `<span class="previa__chip"><input type="${tipo}" tabindex="-1" ${!o.multiple && i === 0 ? "checked" : ""} disabled>${esc(v.nombre || "…")}${v.extra ? ` +${pesos(v.extra)}` : v.precio != null ? ` · ${pesos(v.precio)}` : ""}</span>`).join("")}</div>`;
  }

  function hojaPlato(path) {
    const p = obtener(path);
    const { arr, i } = padre(path);
    const [, si, , gi] = partes(path);
    const total = obtener(arr).length;
    const ops = p.opciones || [];
    return {
      titulo: p.nombre || "Nuevo plato",
      html: `
      <div class="bloque">
        ${portada(path + ".foto", "platos", p.nombre)}
        ${campo("Nombre del plato", path + ".nombre", "texto", { ph: "Ej. Bandeja paisa" })}
        ${campo("Precio", path + ".precio", "precio", { ph: "0", ayuda: "Si el precio cambia según lo que escoja el cliente, ponlo abajo en “Lo que escoge el cliente”." })}
        ${campo("¿Qué trae el plato?", path + ".descripcion", "area", { filas: 4, ph: "Ej. Arroz, fríjoles, chicharrón, huevo…" })}
        ${campo("Etiqueta sobre la foto (opcional)", path + ".etiqueta", "texto", { ph: "Ej. Nuevo", lista: "etiquetas", max: 22 })}
      </div>
      <div class="bloque">
        ${interruptor("Hay hoy", "Apágalo si se acabó: sale como “Agotado”.", path + ".disponible", true)}
        ${interruptor("Mostrar en la página", "Apágalo para esconderlo sin borrarlo.", path + ".visible", true)}
        ${interruptor("Plato destacado", "Se ve en una tarjeta más grande.", path + ".destacado")}
      </div>
      <div class="bloque">
        <h3>Más fotos <small>Se ven al abrir el plato</small></h3>
        ${galeria(path + ".fotos", "platos", p.nombre)}
      </div>
      <div class="bloque">
        <h3>Lo que escoge el cliente <small>Ej. la carne, la preparación, adiciones</small></h3>
        ${ops.length ? "" : `<p class="ayuda">Este plato no tiene nada para escoger: el cliente lo pide tal cual.</p>`}
        ${ops.map((id, oi) => {
          const o = opcionReal(id); if (!o) return "";
          const otros = platosQueUsan(id).length - 1;
          return `<div class="lista-op">
            <div class="lista-op__cabeza"><b>${esc(o.nombre || "(sin nombre)")}</b><span class="pill">${o.multiple ? "Puede escoger varias" : "Escoge una"}</span></div>
            <p class="lista-op__resumen">${esc(resumenLista(o))}</p>
            ${otros > 0 ? `<p class="ayuda">También está en ${otros} plato${otros === 1 ? "" : "s"} más.</p>` : ""}
            <div class="lista-op__acciones">
              <button type="button" class="boton boton--suave boton--chico" data-abrir="lista" data-path="${esc(id)}" data-sub><svg class="i" style="width:16px;height:16px"><use href="#i-lapiz"/></svg>Editar</button>
              <button type="button" class="boton boton--peligro boton--chico" data-act="borrar" data-path="${path}.opciones" data-i="${oi}" data-que="“${esc(o.nombre || "esta lista")}” de este plato">Quitar</button>
              ${ops.length > 1 ? `<span class="lista-op__orden">
                <button type="button" class="icono" data-act="subir" data-path="${path}.opciones" data-i="${oi}" ${oi === 0 ? "disabled" : ""} aria-label="Subir">↑</button>
                <button type="button" class="icono" data-act="bajar" data-path="${path}.opciones" data-i="${oi}" ${oi === ops.length - 1 ? "disabled" : ""} aria-label="Bajar">↓</button></span>` : ""}
            </div>
          </div>`;
        }).join("")}
        <button type="button" class="boton boton--agregar" data-abrir="elegirLista" data-path="${path}" data-sub>+ Agregar algo para escoger</button>
      </div>
      <div class="bloque">
        <h3>Ubicación en el menú</h3>
        <label class="campo"><span class="campo__label">Categoría</span>
          <select data-mover-plato>${data.menu.map((s, sj) => s.grupos.map((g, gj) =>
            `<option value="${sj}.${gj}" ${sj === si && gj === gi ? "selected" : ""}>${esc(s.titulo)}${g.subtitulo ? " › " + esc(g.subtitulo) : ""}</option>`).join("")).join("")}</select>
        </label>
        ${orden(arr, i, total, "Posición en la lista")}
      </div>
      <details class="bloque">
        <summary class="campo__label" style="cursor:pointer">Más ajustes</summary>
        ${campo("Texto en lugar del precio", path + ".precioTexto", "texto", { ph: "Ej. Consulta en la sede", ayuda: "Solo se usa si el plato no tiene precio." })}
      </details>
      <div class="bloque bloque--peligro"><button type="button" class="boton boton--peligro boton--grande" data-act="borrarActual" data-que="este plato">Eliminar este plato</button></div>
      <datalist id="etiquetas">${ETIQUETAS.map(e => `<option value="${esc(e)}">`).join("")}</datalist>`
    };
  }

  function hojaCategoria(path) {
    const s = obtener(path);
    const { i } = padre(path);
    const nPlatos = s.grupos.reduce((n, g) => n + g.platos.length, 0);
    return {
      titulo: s.titulo || "Categoría",
      html: `
      <div class="bloque">
        ${campo("Nombre de la categoría", path + ".titulo", "texto", { ph: "Ej. Carnes a la plancha" })}
        ${campo("Nombre corto (barra de arriba de la página)", path + ".menu", "texto", { ph: "Ej. Carnes", max: 18 })}
        ${campo("Frase pequeña sobre el nombre", path + ".antetitulo", "texto", { ph: "Ej. Lo mejor de la casa" })}
        ${campo("Nota debajo del nombre (opcional)", path + ".nota", "area", { filas: 2, ph: "Ej. Todas vienen con ensalada y arepa." })}
      </div>
      <div class="bloque">${interruptor("Mostrar en la página", "Apágala para esconder toda la categoría.", path + ".visible", true)}</div>
      <div class="bloque">
        <h3>Divisiones dentro de la categoría</h3>
        <p class="ayuda">Sirven para separar los platos con un título. Ejemplo: en Desayunos están “Desayunos paisas”, “Huevos al gusto” y “Omelette”. Si no las necesitas, deja una sola sin título.</p>
        ${s.grupos.map((g, gj) => `
          <div class="opcion">
            ${campo("Título de la división", `${path}.grupos.${gj}.subtitulo`, "texto", { ph: s.grupos.length === 1 ? "Sin título" : "Ej. Huevos al gusto" })}
            ${campo("Nota (opcional)", `${path}.grupos.${gj}.nota`, "texto", { ph: "Ej. Todos acompañados de arepa" })}
            <div class="orden"><span class="ayuda">${g.platos.length} plato${g.platos.length === 1 ? "" : "s"}</span>
              <button type="button" class="icono" data-act="subir" data-path="${path}.grupos" data-i="${gj}" ${gj === 0 ? "disabled" : ""} aria-label="Subir">↑</button>
              <button type="button" class="icono" data-act="bajar" data-path="${path}.grupos" data-i="${gj}" ${gj === s.grupos.length - 1 ? "disabled" : ""} aria-label="Bajar">↓</button>
              ${!g.platos.length && s.grupos.length > 1 ? `<button type="button" class="icono icono--rojo" data-act="borrar" data-path="${path}.grupos" data-i="${gj}" data-que="esta división" aria-label="Quitar">✕</button>` : ""}
            </div>
          </div>`).join("")}
        <button type="button" class="boton boton--agregar" data-act="agregar" data-path="${path}.grupos" data-tpl="grupo">+ Agregar división</button>
      </div>
      <div class="bloque">${orden("menu", i, data.menu.length, "Posición en el menú")}</div>
      <div class="bloque bloque--peligro">
        ${nPlatos ? `<p class="ayuda">Para eliminar la categoría primero pasa o elimina sus ${nPlatos} platos. Si solo quieres esconderla, apaga “Mostrar en la página”.</p>`
          : `<button type="button" class="boton boton--peligro boton--grande" data-act="borrarActual" data-que="esta categoría">Eliminar categoría</button>`}
      </div>`
    };
  }

  function hojaGrupoBebida(path) {
    const g = obtener(path);
    const { i } = padre(path);
    return {
      titulo: g.titulo || "Grupo de bebidas",
      html: `
      <div class="bloque">
        ${campo("Nombre del grupo", path + ".titulo", "texto", { ph: "Ej. Jugos naturales" })}
        ${campo("Precio de cada bebida", path + ".precio", "dinero")}
        ${campo("Palabra antes del nombre en el pedido (opcional)", path + ".prefijo", "texto", { ph: "Ej. Jugo de", ayuda: "Si pones “Jugo de”, al pedir “Mora” el mensaje dirá “Jugo de mora”." })}
      </div>
      <div class="bloque">${orden("bebidas", i, data.bebidas.length, "Posición")}</div>
      <div class="bloque bloque--peligro">
        ${g.items.length ? `<p class="ayuda">Para eliminar el grupo primero elimina sus ${g.items.length} bebidas.</p>`
          : `<button type="button" class="boton boton--peligro boton--grande" data-act="borrarActual" data-que="este grupo">Eliminar grupo</button>`}
      </div>`
    };
  }

  function hojaBebida(path) {
    const b = obtener(path);
    const { arr, i } = padre(path);
    const g = obtener(arr.replace(/\.items$/, ""));
    return {
      titulo: b.nombre || "Nueva bebida",
      html: `
      <div class="bloque">
        ${campo("Nombre", path + ".nombre", "texto", { ph: "Ej. Mora" })}
        ${campo("Precio diferente (opcional)", path + ".precio", "dinero", { ph: "", ayuda: `Déjalo vacío para usar el precio del grupo (${pesos(g.precio)}).` })}
      </div>
      <div class="bloque">
        ${interruptor("Hay hoy", "Apágalo si se acabó.", path + ".disponible", true)}
        ${interruptor("Mostrar en la página", "Apágalo para esconderla sin borrarla.", path + ".visible", true)}
      </div>
      <div class="bloque">${orden(arr, i, obtener(arr).length, "Posición en la lista")}</div>
      <div class="bloque bloque--peligro"><button type="button" class="boton boton--peligro boton--grande" data-act="borrarActual" data-que="esta bebida">Eliminar bebida</button></div>`
    };
  }

  function hojaHotel(path) {
    const h = obtener(path);
    const { i } = padre(path);
    return {
      titulo: h.nombre || "Nuevo hotel",
      html: `
      <div class="bloque">
        <h3>Fotos <small>La primera es la que se ve en la página</small></h3>
        ${galeria(path + ".fotos", "hoteles", h.nombre, true)}
      </div>
      <div class="bloque">
        ${campo("Nombre del hotel", path + ".nombre")}
        ${campo("Municipio", path + ".municipio", "texto", { ph: "Ej. Abejorral" })}
        ${campo("Descripción", path + ".descripcion", "area", { filas: 3 })}
        ${campo("Servicios", path + ".servicios", "lineas", { ph: "Wifi\nParqueadero\nDesayuno incluido", ayuda: "Uno por renglón." })}
        ${campo("Beneficio para clientes de Santa Sazón", path + ".beneficio", "area", { filas: 2, ph: "Ej. 10% de descuento mostrando tu factura" })}
      </div>
      <div class="bloque">
        ${campo("WhatsApp del hotel", path + ".whatsapp", "texto", { tel: true, ph: "573001234567", ayuda: "Con 57 adelante y sin espacios." })}
        ${campo("Enlace de Google Maps", path + ".mapa", "texto", { ph: "https://maps.app.goo.gl/…" })}
        ${campo("Página web o Instagram (opcional)", path + ".web", "texto", { ph: "https://…" })}
      </div>
      <div class="bloque">${orden("hoteles", i, data.hoteles.length, "Posición")}</div>
      <div class="bloque bloque--peligro"><button type="button" class="boton boton--peligro boton--grande" data-act="borrarActual" data-que="este hotel">Eliminar hotel</button></div>`
    };
  }

  function hojaElegirLista(platoPath) {
    const p = obtener(platoPath);
    const ya = p.opciones || [];
    const libres = Object.entries(comunes()).filter(([id]) => !ya.includes(id))
      .sort(([, a], [, b]) => normal(a.nombre).localeCompare(normal(b.nombre)));
    return {
      titulo: "Agregar algo para escoger",
      html: `
      <div class="bloque">
        <h3>Crear una lista nueva</h3>
        <p class="ayuda">Escribe qué va a escoger el cliente. Ej. “Salsa”, “Término de la carne”, “Bebida”.</p>
        <div class="agregar-opcion">
          <input class="select" data-nombre-lista placeholder="Nombre de la lista" aria-label="Nombre de la lista">
          <button type="button" class="boton boton--primario" data-act="crearLista">Crear</button>
        </div>
      </div>
      <div class="bloque">
        <h3>O usa una que ya existe <small>Toca para agregarla a ${esc(p.nombre || "este plato")}</small></h3>
        ${libres.length ? libres.map(([id, o]) => {
          const usan = platosQueUsan(id), n = usan.length;
          return `<button type="button" class="elegir" data-act="usarLista" data-id="${esc(id)}">
            <span class="elegir__texto"><b>${esc(o.nombre || "(sin nombre)")}</b><small>${esc(resumenLista(o))}</small>
            <small class="elegir__usos">${o.multiple ? "Puede escoger varias" : "Escoge una"} · ${n === 1 ? "en " + esc(usan[0]) : n === 2 ? "en " + esc(usan.join(" y ")) : `en ${n} platos`}</small></span>
            <span class="elegir__mas">+</span></button>`;
        }).join("") : `<p class="ayuda">No hay más listas. Crea una nueva arriba.</p>`}
      </div>`
    };
  }

  function hojaLista(id) {
    const op = `opcionesComunes.${id}`;
    const o = obtener(op);
    const usan = platosQueUsan(id);
    const desdePlato = hoja?.atras?.tipo === "plato";
    return {
      titulo: `Lista: ${o.nombre || "nueva"}`,
      html: `
      ${usan.length > 1 ? `<div class="opcion__aviso">
        <b>Esta lista está en ${usan.length} platos:</b> ${esc(usan.join(", "))}.<br>Lo que cambies aquí cambia en todos ellos.
        ${desdePlato ? `<button type="button" class="boton boton--suave boton--chico" data-act="copiarLista" style="margin-top:8px">Cambiarla solo en ${esc(obtener(hoja.atras.path).nombre || "este plato")}</button>` : ""}
      </div>` : ""}
      <div class="bloque">
        ${campo("Nombre de la lista", op + ".nombre", "texto", { ph: "Ej. Carne, Preparación, Adiciones", ayuda: "Es el título que ve el cliente encima de las opciones." })}
        <div class="campo"><span class="campo__label">¿Cuántas puede escoger el cliente?</span>
          <div class="escoge">
            <label class="escoge__op"><input type="radio" name="varias" data-varias="${esc(op)}" value="no" ${!o.multiple ? "checked" : ""}><span><b>Solo una</b><small>Ej. la carne o el tipo de papa</small></span></label>
            <label class="escoge__op"><input type="radio" name="varias" data-varias="${esc(op)}" value="si" ${o.multiple ? "checked" : ""}><span><b>Varias</b><small>Ej. adiciones como calentado y maicitos</small></span></label>
          </div>
        </div>
      </div>
      <div class="bloque">
        <h3>Opciones</h3>
        ${(o.valores || []).map((v, vi) => {
          const vp = `${op}.valores.${vi}`;
          const modo = v.precio != null ? "total" : v.extra != null ? "suma" : "nada";
          const monto = modo === "total" ? v.precio : modo === "suma" ? v.extra : null;
          return `
          <div class="respuesta">
            <input data-bind="${vp}.nombre" data-tipo="texto" value="${esc(v.nombre || "")}" placeholder="Ej. Pechuga" aria-label="Opción">
            <button type="button" class="icono icono--rojo" data-act="borrar" data-path="${op}.valores" data-i="${vi}" data-que="“${esc(v.nombre || "esta opción")}”" aria-label="Quitar">✕</button>
            <div class="respuesta__precio">
              <select data-modo="${vp}" aria-label="Precio de esta opción">
                <option value="nada" ${modo === "nada" ? "selected" : ""}>No cambia el precio</option>
                <option value="suma" ${modo === "suma" ? "selected" : ""}>Cuesta adicional</option>
                <option value="total" ${modo === "total" ? "selected" : ""}>El plato vale</option>
              </select>
              ${modo !== "nada" ? `<span class="dinero"><input data-monto="${vp}" inputmode="numeric" value="${monto ? esc(Number(monto).toLocaleString("es-CO")) : ""}" placeholder="0" aria-label="Valor"></span>` : "<span></span>"}
            </div>
          </div>`;
        }).join("")}
        <button type="button" class="boton boton--agregar" data-act="agregar" data-path="${op}.valores" data-tpl="valor">+ Agregar opción</button>
      </div>
      <div class="bloque previa">
        <h3>Así lo ve el cliente</h3>
        <div id="vistaPrevia">${vistaPrevia(o)}</div>
      </div>`
    };
  }

  const formClave = (extra = "") => `
    <label class="campo"><span class="campo__label">Contraseña</span><input name="clave" type="password" required minlength="10" autocomplete="new-password"></label>
    <label class="campo"><span class="campo__label">Repite la contraseña</span><input name="clave2" type="password" required minlength="10" autocomplete="new-password"></label>
    <p class="ayuda">Mínimo 10 caracteres. ${extra}</p>`;
  const hojaPersonaNueva = () => ({
    titulo: "Dar acceso a otra persona",
    html: `<form class="bloque" data-form="personaNueva">
      <p class="ayuda">La persona podrá entrar a este panel con este usuario y contraseña. Entrégaselos en persona o por un mensaje privado.</p>
      ${`<label class="campo"><span class="campo__label">Nombre</span><input name="nombre" required placeholder="Ej. María"></label>
      <label class="campo"><span class="campo__label">Usuario</span><input name="usuario" required autocapitalize="none" spellcheck="false" placeholder="Ej. maria"></label>`}
      ${formClave()}
      <button class="boton boton--primario boton--grande" type="submit">Dar acceso</button>
    </form>`
  });
  const hojaMiClave = () => ({
    titulo: "Cambiar mi contraseña",
    html: `<form class="bloque" data-form="miClave">${formClave("La anterior deja de funcionar.")}<button class="boton boton--primario boton--grande" type="submit">Cambiar contraseña</button></form>`
  });
  const hojaClaveGithub = () => ({
    titulo: "Cambiar la clave de GitHub",
    html: `<form class="bloque" data-form="claveGithub">
      <label class="campo"><span class="campo__label">Nueva clave de GitHub</span><input name="token" type="password" required autocomplete="off" placeholder="github_pat_…"></label>
      <details class="instrucciones"><summary>¿Cómo consigo la clave?</summary><ol>
        <li>Abre <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">este enlace</a> con la cuenta dueña de la página.</li>
        <li>Nombre: Panel Santa Sazón · Vence en: 1 año.</li>
        <li>Repository access: “Only select repositories” → Santa-sazon.</li>
        <li>Permissions → Contents: “Read and write”.</li>
        <li>Generate token, cópiala y pégala aquí.</li></ol></details>
      <button class="boton boton--primario boton--grande" type="submit">Guardar clave</button>
    </form>`
  });

  const HOJAS = { plato: hojaPlato, lista: hojaLista, elegirLista: hojaElegirLista, categoria: hojaCategoria, grupoBebida: hojaGrupoBebida, bebida: hojaBebida, hotel: hojaHotel, personaNueva: hojaPersonaNueva, miClave: hojaMiClave, claveGithub: hojaClaveGithub };

  function abrirHoja(tipo, path, sub = false) {
    hoja = { tipo, path, atras: sub ? hoja : null };
    renderHoja();
    const dlg = $("#hoja");
    if (!dlg.open) dlg.showModal();
    document.body.classList.add("con-hoja");
    $("#hojaCuerpo").scrollTop = 0;
    $("#hojaListo").textContent = ["personaNueva", "miClave", "claveGithub"].includes(tipo) ? "Cerrar" : "Listo";
  }
  function renderHoja() {
    if (!hoja) return;
    const cuerpo = $("#hojaCuerpo");
    const y = cuerpo.scrollTop;
    const { titulo, html } = HOJAS[hoja.tipo](hoja.path);
    $("#hojaTitulo").textContent = titulo;
    cuerpo.innerHTML = html;
    cuerpo.scrollTop = y;
  }
  function cerrarHoja() { const d = $("#hoja"); if (d.open) d.close(); }
  /* Al cerrar: si quedó algo nuevo sin nombre, se quita */
  /* Botón ← / Listo: si es una sub-pantalla (ej. editar una lista), vuelve al plato */
  function atrasHoja() {
    if (hoja?.atras) { const y = hoja.atras.y || 0; hoja = hoja.atras; renderHoja(); $("#hojaCuerpo").scrollTop = y; $("#hojaListo").textContent = "Listo"; }
    else cerrarHoja();
  }
  function alCerrarHoja() {
    document.body.classList.remove("con-hoja");
    while (hoja?.atras) hoja = hoja.atras;
    if (hoja && ["plato", "bebida", "hotel"].includes(hoja.tipo)) {
      const it = obtener(hoja.path);
      if (it && !String(it.nombre || "").trim()) { const { arr, i } = padre(hoja.path); obtener(arr).splice(i, 1); }
    }
    hoja = null;
    renderVista();
  }
  const refrescar = () => { if (hoja) renderHoja(); else renderVista(); };

  /* =====================================================================
     ACCIONES
     ===================================================================== */
  const PLANTILLAS = {
    grupo: () => ({ subtitulo: "", platos: [] }),
    valor: () => ({ nombre: "" }),
    sede: () => ({ nombre: "", direccion: "", telefono: "", whatsapp: "", mapa: "" }),
    horario: () => ({ dias: "", horas: "" }),
    domicilio: () => ({ sede: "", zonas: "", costo: "" }),
    dato: () => ({ titulo: "", texto: "" })
  };

  async function accion(b) {
    const { act, path } = b.dataset;
    const i = Number(b.dataset.i);
    switch (act) {
      case "agregar": {
        if (!Array.isArray(obtener(path))) poner(path, []);
        obtener(path).push(PLANTILLAS[b.dataset.tpl]());
        break;
      }
      case "borrar": {
        if (!confirm(`¿Quitar ${b.dataset.que || "esto"}?`)) return;
        const arr = obtener(path); arr.splice(i, 1);
        if (!arr.length && /\.(opciones|fotos)$/.test(path)) poner(path, undefined);
        break;
      }
      case "borrarActual": {
        if (!confirm(`¿Eliminar ${b.dataset.que}? Esto no se puede deshacer después de publicar.`)) return;
        const { arr, i: k } = padre(hoja.path);
        obtener(arr).splice(k, 1);
        hoja = null; cerrarHoja();
        marcarCambio(); aviso("Eliminado. Recuerda publicar.");
        return;
      }
      case "subir": case "bajar": {
        const arr = obtener(path); const j = act === "subir" ? i - 1 : i + 1;
        if (j < 0 || j >= arr.length) return;
        [arr[i], arr[j]] = [arr[j], arr[i]];
        if (hoja && hoja.path === `${path}.${i}`) hoja.path = `${path}.${j}`;
        break;
      }
      case "hay": {
        const it = obtener(path);
        poner(`${path}.disponible`, it.disponible === false ? undefined : false);
        break;
      }
      case "todoHay": {
        if (!confirm("¿Poner todo como disponible otra vez?")) return;
        data.menu.forEach(s => s.grupos.forEach(g => g.platos.forEach(p => delete p.disponible)));
        data.bebidas.forEach(g => g.items.forEach(x => delete x.disponible));
        break;
      }
      case "nuevoPlato": {
        obtener(path).push({ nombre: "", descripcion: "", precio: null });
        marcarCambio(); abrirHoja("plato", `${path}.${obtener(path).length - 1}`);
        return;
      }
      case "nuevaCategoria": {
        const nombre = prompt("Nombre de la nueva categoría (ej. Sopas):");
        if (!nombre?.trim()) return;
        let id = slug(nombre) || "categoria";
        while (data.menu.some(s => s.id === id) || document.getElementById(id)) id += "-2";
        data.menu.push({ id, menu: nombre.trim(), antetitulo: "", titulo: nombre.trim(), grupos: [{ platos: [] }] });
        marcarCambio(); renderVista();
        document.getElementById(`cat-${data.menu.length - 1}`)?.scrollIntoView({ behavior: "smooth" });
        aviso("Categoría creada. Ahora agrégale platos.");
        return;
      }
      case "nuevaBebida": {
        obtener(path).push({ nombre: "" });
        marcarCambio(); abrirHoja("bebida", `${path}.${obtener(path).length - 1}`);
        return;
      }
      case "nuevoGrupoBebida": {
        const nombre = prompt("Nombre del nuevo grupo de bebidas (ej. Gaseosas):");
        if (!nombre?.trim()) return;
        data.bebidas.push({ titulo: nombre.trim(), precio: 0, items: [] });
        marcarCambio(); abrirHoja("grupoBebida", `bebidas.${data.bebidas.length - 1}`);
        return;
      }
      case "nuevoHotel": {
        (data.hoteles ||= []).push({ nombre: "", municipio: "Abejorral", fotos: [] });
        marcarCambio(); abrirHoja("hotel", `hoteles.${data.hoteles.length - 1}`);
        return;
      }
      case "usarLista": {
        const plato = obtener(hoja.path);
        (plato.opciones ||= []).push(b.dataset.id);
        marcarCambio(); atrasHoja();
        aviso(`“${comunes()[b.dataset.id].nombre}” agregada a ${plato.nombre || "este plato"}.`, "ok");
        return;
      }
      case "crearLista": {
        const nombre = $("[data-nombre-lista]", $("#hojaCuerpo")).value.trim();
        if (!nombre) { aviso("Escribe el nombre de la lista. Ej. “Salsa”.", "error"); return; }
        const id = idUnico(nombre);
        comunes()[id] = { nombre, valores: [{ nombre: "" }, { nombre: "" }] };
        const platoPath = hoja.path;
        (obtener(platoPath).opciones ||= []).push(id);
        hoja = { tipo: "lista", path: id, atras: hoja.atras };
        marcarCambio(); renderHoja();
        $("#hojaCuerpo").querySelector('[data-bind$=".valores.0.nombre"]')?.focus();
        return;
      }
      case "copiarLista": {
        const viejo = hoja.path;
        const plato = obtener(hoja.atras.path);
        const nuevo = idUnico(comunes()[viejo].nombre);
        comunes()[nuevo] = structuredClone(comunes()[viejo]);
        plato.opciones = plato.opciones.map(x => x === viejo ? nuevo : x);
        hoja.path = nuevo;
        marcarCambio(); renderHoja();
        aviso(`Listo: ahora ${plato.nombre} tiene su propia lista. Los demás platos no cambian.`, "ok", 5000);
        return;
      }
      case "quitarPersona": {
        const u = b.dataset.usuario;
        if (!confirm(`¿Quitarle el acceso a “${u}”? Ya no podrá entrar al panel.`)) return;
        try {
          const { acc, sha: s } = await leerAccesos();
          acc.usuarios = acc.usuarios.filter(x => x.usuario !== u);
          await guardarAccesos(acc, s, `Panel: quitar acceso a ${u}`);
          cacheAccesos = acc; renderVista(); aviso("Acceso quitado.", "ok");
        } catch (e) { aviso(e.message, "error", 6000); }
        return;
      }
      case "salir": {
        if (sucio && !confirm("Tienes cambios sin publicar y se perderán. ¿Cerrar sesión?")) return;
        borrarSesion(); sesion = null; data = null; local = false; marcarCambio(false);
        mostrar("entrar");
        return;
      }
      default: return;
    }
    marcarCambio(); refrescar();
  }

  /* ---------- Formularios de la cuenta ---------- */
  function leerClaves(f) {
    const c = f.elements.clave.value, c2 = f.elements.clave2.value;
    if (c.length < 10) throw new Error("La contraseña debe tener mínimo 10 caracteres.");
    if (c !== c2) throw new Error("Las dos contraseñas no coinciden.");
    return c;
  }
  async function enviarFormulario(f) {
    const btn = $("button[type=submit]", f);
    const texto = btn.textContent;
    btn.disabled = true; btn.textContent = "Guardando…";
    try {
      const master = deB64(sesion.master);
      if (f.dataset.form === "personaNueva") {
        const usuario = f.elements.usuario.value.trim().toLowerCase();
        const nombre = f.elements.nombre.value.trim();
        if (!usuarioValido(usuario)) throw new Error("El usuario debe tener de 3 a 20 letras o números, sin espacios ni tildes.");
        const clave = leerClaves(f);
        const { acc, sha: s } = await leerAccesos();
        if (acc.usuarios.some(x => x.usuario === usuario)) throw new Error("Ya existe una persona con ese usuario.");
        acc.usuarios.push(await entradaUsuario(usuario, nombre, clave, master));
        await guardarAccesos(acc, s, `Panel: dar acceso a ${usuario}`);
        cacheAccesos = acc; aviso(`Listo. ${nombre} ya puede entrar con el usuario “${usuario}”.`, "ok", 6000);
      } else if (f.dataset.form === "miClave") {
        const clave = leerClaves(f);
        const { acc, sha: s } = await leerAccesos();
        const k = acc.usuarios.findIndex(x => x.usuario === sesion.usuario);
        if (k < 0) throw new Error("Tu usuario ya no existe.");
        acc.usuarios[k] = await entradaUsuario(sesion.usuario, acc.usuarios[k].nombre, clave, master);
        await guardarAccesos(acc, s, `Panel: cambio de contraseña de ${sesion.usuario}`);
        cacheAccesos = acc; aviso("Contraseña cambiada.", "ok");
      } else if (f.dataset.form === "claveGithub") {
        const token = f.elements.token.value.trim();
        if (!local) await puedeGuardar(token);
        const { acc, sha: s } = await leerAccesos(token);
        acc.token = await cifrar(await llaveMaestra(master), enc.encode(token));
        await guardarAccesos(acc, s, "Panel: nueva clave de GitHub", token);
        sesion.token = token; actualizarSesionGuardada();
        cacheAccesos = acc; aviso("Clave de GitHub actualizada.", "ok");
      }
      cerrarHoja();
    } catch (e) {
      aviso(e.message, "error", 6000);
    } finally { btn.disabled = false; btn.textContent = texto; }
  }
  function actualizarSesionGuardada() {
    if (local) return;
    const enLocal = !!localStorage.getItem(CLAVE_SESION);
    guardarSesion(sesion, enLocal);
  }

  /* ---------- Eventos de la interfaz ---------- */
  function initInterfaz() {
    const zonas = [$("#vista"), $("#hojaCuerpo")];
    zonas.forEach(z => {
      z.addEventListener("input", e => {
        const el = e.target;
        if (el.matches("[data-buscar]")) { busqueda = el.value; renderVista(); return; }
        if (el.matches("[data-monto]")) {
          const vp = el.dataset.monto; const v = obtener(vp);
          const n = Number(el.value.replace(/\D/g, "")) || 0;
          if (v.precio != null) v.precio = n; else v.extra = n;
          marcarCambio();
          if (hoja?.tipo === "lista") { const vp = $("#vistaPrevia"); if (vp) vp.innerHTML = vistaPrevia(obtener(`opcionesComunes.${hoja.path}`)); }
          return;
        }
        if (!el.matches("[data-bind]")) return;
        poner(el.dataset.bind, leerControl(el));
        marcarCambio();
        if (hoja?.tipo === "lista") { const vp = $("#vistaPrevia"); if (vp) vp.innerHTML = vistaPrevia(obtener(`opcionesComunes.${hoja.path}`)); }
        if (el.dataset.bind.endsWith(".nombre") && hoja && hoja.tipo !== "lista" && el.closest("#hojaCuerpo")) {
          const n = el.value.trim(); if (n && !el.closest(".opcion")) $("#hojaTitulo").textContent = n;
        }
      });
      z.addEventListener("change", e => {
        const el = e.target;
        if (el.matches("[data-subir]")) { subirFotos(el); return; }
        if (el.matches("[data-varias]")) {
          poner(el.dataset.varias + ".multiple", el.value === "si" ? true : undefined);
          marcarCambio(); renderHoja(); return;
        }
        if (el.matches("[data-modo]")) {
          const v = obtener(el.dataset.modo);
          const actual = v.precio ?? v.extra ?? 0;
          delete v.precio; delete v.extra;
          if (el.value === "total") v.precio = actual; else if (el.value === "suma") v.extra = actual;
          marcarCambio(); renderHoja(); return;
        }
        if (el.matches("[data-mover-plato]")) {
          const [sj, gj] = el.value.split(".").map(Number);
          const { arr, i } = padre(hoja.path);
          const [plato] = obtener(arr).splice(i, 1);
          const destino = data.menu[sj].grupos[gj].platos;
          destino.push(plato);
          hoja.path = `menu.${sj}.grupos.${gj}.platos.${destino.length - 1}`;
          marcarCambio(); renderHoja(); aviso("Plato movido (quedó de último en esa categoría).");
          return;
        }
        if (el.matches('[data-tipo="si"], [data-tipo="mostrar"]') && !hoja) renderVista();
      });
      /* Precios con puntos de miles al salir del campo */
      z.addEventListener("focusout", e => {
        const el = e.target;
        if (el.matches?.("[data-monto], [data-tipo=dinero], [data-tipo=precio]")) {
          const d = el.value.replace(/\D/g, ""); el.value = d ? Number(d).toLocaleString("es-CO") : "";
        }
      });
      z.addEventListener("error", e => { if (e.target.tagName === "IMG") e.target.classList.add("rota"); }, true);
      z.addEventListener("submit", e => { if (e.target.dataset.form) { e.preventDefault(); enviarFormulario(e.target); } });
    });

    document.addEventListener("click", e => {
      const t = e.target;
      const v = t.closest("[data-vista]"); if (v) { irA(v.dataset.vista); return; }
      const ab = t.closest("[data-abrir]"); if (ab) { if (hoja && ab.dataset.sub != null) hoja.y = $("#hojaCuerpo").scrollTop; abrirHoja(ab.dataset.abrir, ab.dataset.path, ab.dataset.sub != null); return; }
      const cat = t.closest("[data-ir-cat]"); if (cat) {
        const el = document.getElementById("cat-" + cat.dataset.irCat);
        if (el) window.scrollTo({ top: el.getBoundingClientRect().top + scrollY - (innerWidth >= 900 ? 120 : 70), behavior: "smooth" });
        return;
      }
      const act = t.closest("[data-act]"); if (act) { e.preventDefault(); accion(act); return; }
      if (t.closest("[data-cerrar-hoja]")) { atrasHoja(); return; }
      const ver = t.closest("[data-ver-clave]"); if (ver) {
        const i = ver.previousElementSibling; i.type = i.type === "password" ? "text" : "password";
        ver.textContent = i.type === "password" ? "Ver" : "Ocultar"; return;
      }
      const ir = t.closest("[data-ir]"); if (ir) mostrar(ir.dataset.ir);
    });
    $("#hoja").addEventListener("close", alCerrarHoja);
    $("#btnPublicar").addEventListener("click", publicar);
    $("#btnDescartar").addEventListener("click", async () => {
      if (!confirm("¿Deshacer todos los cambios que no has publicado?")) return;
      try { await cargarDatos(); aviso("Cambios deshechos."); } catch (e) { aviso(e.message, "error"); }
    });
  }

  /* =====================================================================
     PUBLICAR
     ===================================================================== */
  function limpiar(v) {
    if (Array.isArray(v)) return v.map(limpiar);
    if (v && typeof v === "object") {
      const o = {};
      for (const [k, x] of Object.entries(v)) { const y = limpiar(x); if (y === undefined || y === "") continue; o[k] = y; }
      return o;
    }
    return typeof v === "string" ? v.trim() : v;
  }
  function revisar(d) {
    const err = [];
    const wa = /^57\d{10}$/;
    const url = u => !u || /^https:\/\//i.test(u);
    const opc = (o, donde) => {
      if (!o.nombre) err.push(`${donde}: una lista de “Lo que escoge el cliente” no tiene nombre (ej. “Carne”).`);
      if (!o.valores?.length) err.push(`${donde}: “${o.nombre || "una opción"}” no tiene opciones para escoger.`);
      (o.valores || []).forEach(v => {
        if (!v.nombre) err.push(`${donde}: hay una opción para escoger sin nombre en “${o.nombre || ""}”.`);
        if ((v.precio != null && !(v.precio > 0)) || (v.extra != null && !(v.extra > 0))) err.push(`${donde}: falta el valor de “${v.nombre || "una opción"}”.`);
      });
    };
    d.menu.forEach(s => {
      if (!s.titulo) err.push("Hay una categoría sin nombre.");
      s.grupos.forEach(g => g.platos.forEach(p => {
        const n = p.nombre || "Un plato";
        if (!p.nombre) err.push(`En “${s.titulo}” hay un plato sin nombre.`);
        if (p.precio != null && !(p.precio > 0)) err.push(`${n}: el precio debe ser mayor que cero.`);
        (p.opciones || []).forEach(o => typeof o === "string" ? (!d.opcionesComunes?.[o] && err.push(`${n}: tiene una opción que ya no existe.`)) : opc(o, n));
      }));
    });
    Object.values(d.opcionesComunes || {}).forEach(o => opc(o, `Lista “${o.nombre || "sin nombre"}”`));
    d.bebidas.forEach(g => {
      if (!g.titulo) err.push("Hay un grupo de bebidas sin nombre.");
      if (!(g.precio > 0)) err.push(`Bebidas “${g.titulo || ""}”: falta el precio.`);
      g.items.forEach(b => { if (!b.nombre) err.push(`Bebidas “${g.titulo}”: hay una bebida sin nombre.`); });
    });
    (d.negocio.sedes || []).forEach(s => {
      if (!wa.test(s.whatsapp || "")) err.push(`Sede ${s.nombre || ""}: el WhatsApp debe ser 57 seguido del número, sin espacios (ej. 573001234567).`);
      if (!url(s.mapa)) err.push(`Sede ${s.nombre || ""}: el enlace de Google Maps debe empezar por https://`);
    });
    (d.hoteles || []).forEach(h => {
      if (h.whatsapp && !wa.test(h.whatsapp)) err.push(`${h.nombre}: el WhatsApp debe ser 57 seguido del número, sin espacios.`);
      if (!url(h.mapa) || !url(h.web)) err.push(`${h.nombre}: los enlaces deben empezar por https://`);
    });
    return err;
  }
  /* Quita opciones compartidas que ya ningún plato usa */
  function podarComunes(d) {
    const usadas = new Set();
    d.menu.forEach(s => s.grupos.forEach(g => g.platos.forEach(p => (p.opciones || []).forEach(o => typeof o === "string" && usadas.add(o)))));
    Object.keys(d.opcionesComunes || {}).forEach(id => { if (!usadas.has(id)) delete d.opcionesComunes[id]; });
  }

  async function publicar() {
    if ($("#hoja").open) cerrarHoja();
    const limpio = limpiar(structuredClone(data));
    podarComunes(limpio);
    const errores = revisar(limpio);
    if (errores.length) { alert("Antes de publicar, revisa esto:\n\n• " + [...new Set(errores)].slice(0, 10).join("\n• ")); return; }
    const btn = $("#btnPublicar");
    btn.disabled = true; btn.textContent = "Publicando…";
    try {
      const texto = JSON.stringify(limpio, null, 2) + "\n";
      if (local) {
        console.info("[modo de prueba] menu.json que se publicaría:", limpio);
        window.__ultimoPublicado = texto;
        aviso("Modo de prueba: no se publicó nada de verdad.", "ok", 5000);
      } else {
        const r = await escribirArchivo(RUTA_JSON, aB64(enc.encode(texto)), `Menú actualizado por ${sesion.nombre || sesion.usuario}`, sha);
        sha = r.content.sha;
        aviso("¡Publicado! En 1 o 2 minutos se ve en la página.", "ok", 6000);
      }
      data = limpio;
      marcarCambio(false); renderVista();
    } catch (e) {
      if (e.status === 409 || e.status === 422) alert("Otra persona publicó cambios mientras tú editabas.\n\nToca “Deshacer” para traer la versión más nueva y vuelve a hacer tus cambios.");
      else aviso(e.message, "error", 7000);
    } finally { btn.disabled = false; btn.textContent = "Publicar"; }
  }

  /* =====================================================================
     ENTRAR, CONFIGURAR Y CARGAR
     ===================================================================== */
  function mostrar(cual) {
    $("#vistaEntrar").hidden = cual !== "entrar";
    $("#vistaConfig").hidden = cual !== "config";
    $("#app").hidden = cual !== "app";
    if (cual === "entrar") { $("#probarLocal").hidden = !ES_LOCAL; setTimeout(() => $("#formEntrar").elements.usuario.focus(), 50); }
    window.scrollTo(0, 0);
  }

  async function cargarDatos() {
    if (local) {
      const r = await fetch(`../${RUTA_JSON}?t=${Date.now()}`, { cache: "no-store" });
      data = await r.json(); sha = null;
    } else {
      const f = await leerArchivo(RUTA_JSON);
      data = JSON.parse(dec.decode(deB64(f.content))); sha = f.sha;
    }
    data.menu ||= []; data.bebidas ||= []; data.negocio ||= {}; data.hoteles ||= []; data.opcionesComunes ||= {};
    unificarListas();
    $("#nombreUsuario").textContent = sesion.nombre || sesion.usuario;
    marcarCambio(false);
    mostrar("app");
    renderVista();
  }

  function initEntrar() {
    const f = $("#formEntrar");
    f.addEventListener("submit", async e => {
      e.preventDefault();
      const err = $("#errorEntrar"); err.hidden = true;
      const btn = $("button[type=submit]", f); btn.disabled = true; btn.textContent = "Entrando…";
      try {
        const usuario = f.elements.usuario.value.trim().toLowerCase();
        const acc = await leerAccesosPublico();
        if (!acc?.usuarios?.length) throw new Error("El panel todavía no está configurado. Toca “¿Es la primera vez?”.");
        const u = acc.usuarios.find(x => x.usuario === usuario);
        let master;
        try {
          if (!u) throw 0;
          master = await descifrar(await derivar(f.elements.clave.value, deB64(u.sal), u.iter || ITERACIONES), u.llave);
        } catch { throw new Error("Usuario o contraseña incorrectos."); }
        const token = dec.decode(await descifrar(await llaveMaestra(master), acc.token));
        local = false;
        sesion = { usuario, nombre: u.nombre, token, master: aB64(master) };
        guardarSesion(sesion, f.elements.recordar.checked);
        f.reset();
        try { await cargarDatos(); }
        catch (e2) {
          if (e2.status === 401 || e2.status === 403) {
            mostrar("app"); vista = "cuenta"; data ||= { menu: [], bebidas: [], negocio: {}, hoteles: [] };
            renderVista(); abrirHoja("claveGithub");
            aviso("La clave de GitHub venció. Pega una nueva para seguir.", "error", 8000);
          } else throw e2;
        }
      } catch (e2) { err.textContent = e2.message; err.hidden = false; }
      finally { btn.disabled = false; btn.textContent = "Entrar"; }
    });

    $("#probarLocal").addEventListener("click", async () => {
      local = true;
      const master = crypto.getRandomValues(new Uint8Array(32));
      sesion = { usuario: "prueba", nombre: "Prueba", token: "", master: aB64(master) };
      accesosLocal = { version: 1, token: await cifrar(await llaveMaestra(master), enc.encode("x")), usuarios: [await entradaUsuario("prueba", "Prueba", "prueba-local-123", master)] };
      await cargarDatos();
    });

    const c = $("#formConfig");
    c.addEventListener("submit", async e => {
      e.preventDefault();
      const err = $("#errorConfig"); err.hidden = true;
      const btn = $("button[type=submit]", c); btn.disabled = true; btn.textContent = "Guardando…";
      try {
        const token = c.elements.token.value.trim();
        const nombre = c.elements.nombre.value.trim();
        const usuario = c.elements.usuario.value.trim().toLowerCase();
        if (!usuarioValido(usuario)) throw new Error("El usuario debe tener de 3 a 20 letras o números, sin espacios ni tildes.");
        const clave = leerClaves(c);
        await puedeGuardar(token);
        local = false;
        const { acc: viejo, sha: s } = await leerAccesos(token);
        if (viejo?.usuarios?.length && !confirm(`El panel ya estaba configurado con ${viejo.usuarios.length} persona(s). Si sigues, esos accesos se borran y quedas solo tú (después puedes volver a darles acceso). ¿Seguir?`)) return;
        const master = crypto.getRandomValues(new Uint8Array(32));
        const acc = { version: 1, token: await cifrar(await llaveMaestra(master), enc.encode(token)), usuarios: [await entradaUsuario(usuario, nombre, clave, master)] };
        await guardarAccesos(acc, s, "Panel: configuración de accesos", token);
        sesion = { usuario, nombre, token, master: aB64(master) };
        guardarSesion(sesion, true);
        c.reset();
        await cargarDatos();
        aviso(`¡Listo, ${nombre}! Desde ahora entras con el usuario “${usuario}”.`, "ok", 7000);
      } catch (e2) { err.textContent = e2.message; err.hidden = false; }
      finally { btn.disabled = false; btn.textContent = "Guardar y entrar"; }
    });
  }

  /* ---------------- Inicio ---------------- */
  initEntrar();
  initInterfaz();
  if (!window.crypto?.subtle) {
    mostrar("entrar");
    $("#errorEntrar").textContent = "Este navegador es muy antiguo para el panel. Actualízalo o usa Chrome.";
    $("#errorEntrar").hidden = false;
  } else {
    const s = leerSesion();
    if (s?.token && s.master) {
      sesion = s;
      cargarDatos().catch(e => {
        borrarSesion(); sesion = null; mostrar("entrar");
        $("#errorEntrar").textContent = e.status === 401 ? "La sesión venció. Entra de nuevo." : e.message;
        $("#errorEntrar").hidden = false;
      });
    } else mostrar("entrar");
  }
})();
