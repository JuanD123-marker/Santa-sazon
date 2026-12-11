/* =====================================================================
   SANTA SAZÓN · PANEL DE ADMINISTRACIÓN
   Lee y guarda data/menu.json (y sube fotos) en el repositorio de GitHub
   usando una clave (token) que el dueño pega en su propio navegador.
   La clave NUNCA se guarda en el repositorio.
   ===================================================================== */
(() => {
  "use strict";

  const $ = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => [...c.querySelectorAll(s)];
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const pesos = n => "$" + Number(n).toLocaleString("es-CO");
  const slug = s => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);

  const RUTA_JSON = "data/menu.json";
  const PREDETERMINADO = { owner: "JuanD123-marker", repo: "Santa-sazon", branch: "main" };
  const CLAVE = "santasazon-admin-v1";
  const ES_LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);

  let cfg = null;        // { owner, repo, branch, token }
  let data = null;       // contenido de menu.json
  let sha = null;        // versión del archivo en GitHub (para no pisar cambios ajenos)
  let sucio = false;     // hay cambios sin guardar
  let local = false;     // modo de prueba sin GitHub
  let tab = "menu";
  const previas = {};    // fotos recién subidas: nombre → dataURL (aún no publicadas)
  const abiertos = new Set();

  /* ---------------- Clave guardada ---------------- */
  const leerCfg = () => { try { return JSON.parse(localStorage.getItem(CLAVE) || sessionStorage.getItem(CLAVE) || "null"); } catch { return null; } };
  const guardarCfg = (c, recordar) => { borrarCfg(); (recordar ? localStorage : sessionStorage).setItem(CLAVE, JSON.stringify(c)); };
  const borrarCfg = () => { localStorage.removeItem(CLAVE); sessionStorage.removeItem(CLAVE); };

  /* ---------------- GitHub ---------------- */
  const aB64 = bytes => { let b = ""; for (let i = 0; i < bytes.length; i += 0x8000) b += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(b); };
  const deB64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, "")), c => c.charCodeAt(0)));

  async function gh(ruta, opts = {}) {
    let r;
    try {
      r = await fetch(`https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}${ruta}`, {
        ...opts,
        cache: "no-store",
        headers: {
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          Authorization: `Bearer ${cfg.token}`,
          ...(opts.body ? { "Content-Type": "application/json" } : {})
        }
      });
    } catch { throw new Error("Sin conexión con GitHub. Revisa el internet."); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = {
        401: "La clave no es válida o ya venció. Crea una nueva.",
        403: "La clave no tiene permiso para guardar (necesita Contents: Read and write).",
        404: "No se encontró el repositorio, o la clave no tiene acceso a él.",
        409: "El menú cambió desde otro lugar mientras editabas.",
        422: "El menú cambió desde otro lugar mientras editabas."
      }[r.status] || j.message || `Error ${r.status}`;
      const e = new Error(msg); e.status = r.status; throw e;
    }
    return j;
  }
  const rutaApi = p => "/contents/" + p.split("/").map(encodeURIComponent).join("/");
  const leerArchivo = p => gh(`${rutaApi(p)}?ref=${encodeURIComponent(cfg.branch)}`);
  const escribirArchivo = (p, b64, mensaje, shaAnterior) => gh(rutaApi(p), {
    method: "PUT",
    body: JSON.stringify({ message: mensaje, content: b64, branch: cfg.branch, ...(shaAnterior ? { sha: shaAnterior } : {}) })
  });

  /* ---------------- Rutas dentro de los datos ("menu.0.grupos.1.platos.2.precio") ---------------- */
  const partes = p => p.split(".").filter(Boolean).map(k => /^\d+$/.test(k) ? Number(k) : k);
  const obtener = p => partes(p).reduce((o, k) => o?.[k], data);
  function poner(p, v) {
    const ks = partes(p); const ult = ks.pop();
    const o = ks.reduce((o, k) => o[k], data);
    if (v === undefined) delete o[ult]; else o[ult] = v;
  }

  /* ---------------- Avisos y estado ---------------- */
  let avisoT;
  function aviso(t, error = false, ms = 3200) {
    const el = $("#aviso");
    el.textContent = t; el.classList.toggle("is-error", error); el.classList.add("is-visible");
    clearTimeout(avisoT); avisoT = setTimeout(() => el.classList.remove("is-visible"), ms);
  }
  function marcarCambio(v = true) {
    sucio = v;
    const e = $("#estado");
    e.textContent = sucio ? "Cambios sin guardar" : (local ? "Modo de prueba" : "Todo guardado");
    e.classList.toggle("is-dirty", sucio);
  }
  window.addEventListener("beforeunload", e => { if (sucio) { e.preventDefault(); e.returnValue = ""; } });

  /* ---------------- Campos ---------------- */
  function campo(label, path, tipo = "text", extra = {}) {
    const v = obtener(path);
    const attrs = `data-bind="${esc(path)}" data-tipo="${tipo}"`;
    if (tipo === "check" || tipo === "dispo") {
      const on = tipo === "check" ? !!v : v !== false;
      return `<label class="sw ${extra.clase || ""}"><input type="checkbox" ${attrs} ${on ? "checked" : ""}><span>${esc(label)}</span></label>`;
    }
    let control;
    if (tipo === "area") control = `<textarea ${attrs} rows="${extra.filas || 3}" placeholder="${esc(extra.ph || "")}">${esc(v ?? "")}</textarea>`;
    else if (tipo === "lines") control = `<textarea ${attrs} rows="${extra.filas || 4}" placeholder="${esc(extra.ph || "Uno por renglón")}">${esc((v || []).join("\n"))}</textarea>`;
    else if (tipo === "num" || tipo === "precio") control = `<input ${attrs} inputmode="numeric" value="${v != null ? esc(Number(v).toLocaleString("es-CO")) : ""}" placeholder="${esc(extra.ph || "")}">`;
    else control = `<input ${attrs} value="${esc(v ?? "")}" placeholder="${esc(extra.ph || "")}" ${extra.max ? `maxlength="${extra.max}"` : ""}>`;
    return `<label class="f f--${tipo} ${extra.clase || ""}"><span>${esc(label)}</span>${control}</label>`;
  }

  function leerControl(el) {
    const t = el.dataset.tipo;
    if (t === "check") return el.checked ? true : undefined;
    if (t === "dispo") return el.checked ? undefined : false;
    if (t === "num" || t === "precio") {
      const d = el.value.replace(/\D/g, "");
      return d ? Number(d) : (t === "precio" ? null : undefined);
    }
    if (t === "lines") { const a = el.value.split("\n").map(s => s.trim()).filter(Boolean); return a.length ? a : undefined; }
    return el.value.trim() === "" ? undefined : el.value;
  }

  const mover = (arr, i, { borrar = true, nombre = "" } = {}) => `
    <span class="mover">
      <button type="button" class="ico" data-act="up" data-path="${esc(arr)}" data-i="${i}" title="Subir" aria-label="Subir">↑</button>
      <button type="button" class="ico" data-act="down" data-path="${esc(arr)}" data-i="${i}" title="Bajar" aria-label="Bajar">↓</button>
      ${borrar ? `<button type="button" class="ico ico--del" data-act="del" data-path="${esc(arr)}" data-i="${i}" data-nombre="${esc(nombre)}" title="Eliminar" aria-label="Eliminar">✕</button>` : ""}
    </span>`;

  /* ---------------- Fotos ---------------- */
  const srcFoto = (carpeta, f) => previas[f] || (/^https?:\/\//i.test(f) ? f : `../img/${carpeta}/${f}`);
  const miniatura = (carpeta, f) => `<span class="thumbwrap">${f ? `<img class="thumb" src="${esc(srcFoto(carpeta, f))}" alt="" loading="lazy">` : ""}</span>`;
  const botonSubir = (path, modo, carpeta, base, texto) =>
    `<label class="subir">${texto}<input type="file" accept="image/*" ${modo === "add" ? "multiple" : ""} data-subir="${esc(path)}" data-modo="${modo}" data-carpeta="${carpeta}" data-base="${esc(base)}"></label>`;

  function listaFotos(path, carpeta, base) {
    const fotos = obtener(path) || [];
    return `<div class="fotos">
      ${fotos.map((f, i) => `<div class="foto">${miniatura(carpeta, f)}${mover(path, i, { nombre: "esta foto" })}</div>`).join("")}
      ${botonSubir(path, "add", carpeta, base, "+ Agregar fotos")}
    </div>`;
  }

  async function reducir(file) {
    let img;
    try { img = await createImageBitmap(file); }
    catch { throw new Error("No se pudo leer esa imagen. Usa una foto JPG o PNG."); }
    const k = Math.min(1, 1200 / img.width, 1600 / img.height);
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
    input.disabled = true;
    try {
      for (const [n, file] of files.entries()) {
        aviso(`Subiendo foto ${n + 1} de ${files.length}…`, false, 60000);
        const { url, b64 } = await reducir(file);
        const nombre = `${slug(base) || "foto"}-${Date.now().toString(36)}.jpg`;
        if (!local) await escribirArchivo(`img/${carpeta}/${nombre}`, b64, `Foto nueva: ${nombre}`);
        previas[nombre] = url;
        if (modo === "set") poner(path, nombre);
        else poner(path, [...(obtener(path) || []), nombre]);
      }
      marcarCambio(); render();
      aviso("Foto lista. Toca “Guardar cambios” para que salga en la página.");
    } catch (e) {
      aviso(e.message, true, 6000);
      input.disabled = false;
    }
  }

  /* ---------------- Opciones de un plato ---------------- */
  function editorOpcion(op) {
    const o = obtener(op);
    return `
      <div class="opc__head">
        ${campo("Nombre de la opción", op + ".nombre", "text", { ph: "Ej. Papa, Proteína, Adiciones" })}
        ${campo("Puede marcar varias", op + ".multiple", "check")}
      </div>
      <p class="ayudita"><b>Precio</b>: reemplaza el precio del plato · <b>Suma</b>: se le agrega al precio · <b>No anotar</b>: no sale en el pedido (ej. “Sin huevos”).</p>
      <div class="valores">
        ${(o.valores || []).map((v, vi) => { const vp = `${op}.valores.${vi}`; return `
          <div class="valor">
            ${campo("Valor", vp + ".nombre")}
            ${campo("Precio", vp + ".precio", "num", { ph: "—" })}
            ${campo("Suma", vp + ".extra", "num", { ph: "—" })}
            ${campo("No anotar", vp + ".ninguno", "check")}
            ${mover(op + ".valores", vi, { nombre: v.nombre })}
          </div>`; }).join("")}
      </div>
      <div><button type="button" class="add" data-act="add" data-path="${esc(op)}.valores" data-tpl="valor">+ Valor</button></div>`;
  }

  function editorOpciones(path) {
    const ops = obtener(path) || [];
    const comunes = data.opcionesComunes || {};
    return `<div class="opcs">
      ${ops.map((o, oi) => typeof o === "string"
        ? `<div class="ref"><span>Opción común: <b>${esc(comunes[o]?.nombre || o)}</b> <small class="ayudita">(se edita en la pestaña Opciones)</small></span>${mover(path, oi, { nombre: comunes[o]?.nombre || o })}</div>`
        : `<div class="opc">${editorOpcion(`${path}.${oi}`)}<div class="row">${mover(path, oi, { nombre: o.nombre })}</div></div>`).join("")}
      <div class="row">
        ${Object.keys(comunes).length ? `<select data-ref-de="${esc(path)}" aria-label="Opción común">${Object.entries(comunes).map(([id, o]) => `<option value="${esc(id)}">${esc(o.nombre)} (${esc(o.valores.map(v => v.nombre).join(", ")).slice(0, 50)}…)</option>`).join("")}</select>
        <button type="button" class="add" data-act="addRef" data-path="${esc(path)}">+ Opción común</button>` : ""}
        <button type="button" class="add" data-act="add" data-path="${esc(path)}" data-tpl="opcion">+ Opción propia</button>
      </div>
    </div>`;
  }

  /* ---------------- Pestaña: Platos ---------------- */
  function precioResumen(d) {
    const comunes = data.opcionesComunes || {};
    const ops = (d.opciones || []).map(o => typeof o === "string" ? comunes[o] : o).filter(Boolean);
    const conPrecio = ops.find(o => !o.multiple && o.valores.some(v => v.precio != null));
    if (conPrecio) return "desde " + pesos(Math.min(...conPrecio.valores.map(v => v.precio).filter(n => n != null)));
    return d.precio != null ? pesos(d.precio) : (d.precioTexto || "Sin precio");
  }
  const resumenPlato = d => `
    ${miniatura("platos", d.foto)}
    <span class="res"><b>${esc(d.nombre || "(sin nombre)")}${d.disponible === false ? '<span class="badge">Agotado</span>' : ""}${d.visible === false ? '<span class="badge badge--gris">Oculto</span>' : ""}</b>
    <small>${esc(precioResumen(d))}</small></span>`;

  function platoHTML(path, arr, i) {
    const d = obtener(path);
    return `
      <li class="item ${d.disponible === false ? "is-off" : ""} ${d.visible === false ? "is-hidden" : ""}" data-item="${esc(path)}">
        <details data-key="${esc(path)}" ${abiertos.has(path) ? "open" : ""}>
          <summary>${resumenPlato(d)}</summary>
          <div class="item__edit">
            <div class="fotoppal">
              ${miniatura("platos", d.foto).replace("thumbwrap", "thumbwrap thumbwrap--big")}
              ${botonSubir(path + ".foto", "set", "platos", d.nombre, d.foto ? "Cambiar foto" : "+ Subir foto")}
              ${campo("Archivo de la foto", path + ".foto", "text", { ph: "ej. churrasco.jpg" })}
            </div>
            <div class="grid2">
              ${campo("Nombre", path + ".nombre")}
              ${campo("Precio", path + ".precio", "precio", { ph: "Vacío = sin precio" })}
              ${campo("Texto si no tiene precio", path + ".precioTexto", "text", { ph: "Ej. Consulta en la sede" })}
              ${campo("Etiqueta en la foto", path + ".etiqueta", "text", { ph: "Ej. Nuevo, Especialidad", max: 20 })}
              ${campo("Descripción", path + ".descripcion", "area", { clase: "full" })}
              ${campo("Destacado (tarjeta grande)", path + ".destacado", "check")}
            </div>
            <div><p class="sub">Más fotos (se ven al abrir el plato)</p>${listaFotos(path + ".fotos", "platos", d.nombre)}</div>
            <div><p class="sub">Opciones que elige el cliente</p>${editorOpciones(path + ".opciones")}</div>
            <div class="row">Mover o eliminar este plato: ${mover(arr, i, { nombre: d.nombre })}</div>
          </div>
        </details>
        <div class="item__quick">
          ${campo("Disponible hoy", path + ".disponible", "dispo")}
          ${campo("Mostrar en la página", path + ".visible", "dispo")}
        </div>
      </li>`;
  }

  function vistaMenu() {
    return `<p class="intro">Toca un plato para editarlo. Desmarca <b>Disponible hoy</b> si se acabó (sale como “Agotado”), o <b>Mostrar</b> para esconderlo sin borrarlo.</p>` +
      data.menu.map((s, si) => {
        const p = `menu.${si}`;
        return `
        <section class="card ${s.visible === false ? "is-hidden" : ""}">
          <div class="card__head"><h2>${esc(s.titulo || "Sección")}${s.visible === false ? ' <span class="badge badge--gris">Oculta</span>' : ""}</h2>${mover("menu", si, { nombre: "la sección " + (s.titulo || "") })}</div>
          <details class="mini" data-key="${p}" ${abiertos.has(p) ? "open" : ""}>
            <summary>Datos de la sección</summary>
            <div class="grid2" style="margin-top:10px">
              ${campo("Nombre en la barra de arriba", p + ".menu")}
              ${campo("Título", p + ".titulo")}
              ${campo("Texto pequeño sobre el título", p + ".antetitulo")}
              ${campo("Nota", p + ".nota")}
              ${campo("Mostrar sección", p + ".visible", "dispo")}
            </div>
          </details>
          ${s.grupos.map((g, gi) => {
            const gp = `${p}.grupos.${gi}`;
            return `
            <div class="group">
              <div class="group__head">
                ${campo("Subgrupo (opcional)", gp + ".subtitulo", "text", { ph: "Ej. Desayunos paisas" })}
                ${campo("Nota del subgrupo", gp + ".nota")}
                ${s.grupos.length > 1 || !g.platos.length ? mover(p + ".grupos", gi, { nombre: "el subgrupo " + (g.subtitulo || "") }) : ""}
              </div>
              <ul class="items">${g.platos.map((d, di) => platoHTML(`${gp}.platos.${di}`, `${gp}.platos`, di)).join("")}</ul>
              <div><button type="button" class="add" data-act="add" data-path="${gp}.platos" data-tpl="plato">+ Agregar plato</button></div>
            </div>`;
          }).join("")}
          <div><button type="button" class="add" data-act="add" data-path="${p}.grupos" data-tpl="grupo">+ Subgrupo</button></div>
        </section>`;
      }).join("") +
      `<div><button type="button" class="add" data-act="add" data-path="menu" data-tpl="seccion">+ Nueva sección</button></div>`;
  }

  /* ---------------- Pestaña: Bebidas ---------------- */
  function vistaBebidas() {
    return `<p class="intro">El precio del grupo aplica a todas sus bebidas, salvo que una tenga precio propio. El <b>prefijo</b> se usa en el pedido (ej. “Jugo de” → “Jugo de mora”).</p>` +
      data.bebidas.map((g, gi) => {
        const p = `bebidas.${gi}`;
        return `
        <section class="card">
          <div class="card__head"><h2>${esc(g.titulo || "Grupo")}</h2>${mover("bebidas", gi, { nombre: "el grupo " + (g.titulo || "") })}</div>
          <div class="grid3">
            ${campo("Nombre del grupo", p + ".titulo")}
            ${campo("Precio", p + ".precio", "num")}
            ${campo("Prefijo en el pedido", p + ".prefijo", "text", { ph: "Ej. Jugo de" })}
          </div>
          <div class="valores">
            ${g.items.map((it, ii) => { const ip = `${p}.items.${ii}`; return `
              <div class="valor">
                ${campo("Bebida", ip + ".nombre")}
                ${campo("Precio propio", ip + ".precio", "num", { ph: "—" })}
                ${campo("Disponible", ip + ".disponible", "dispo")}
                ${campo("Mostrar", ip + ".visible", "dispo")}
                ${mover(p + ".items", ii, { nombre: it.nombre })}
              </div>`; }).join("")}
          </div>
          <div><button type="button" class="add" data-act="add" data-path="${p}.items" data-tpl="bebida">+ Bebida</button></div>
        </section>`;
      }).join("") +
      `<div><button type="button" class="add" data-act="add" data-path="bebidas" data-tpl="grupoBebida">+ Nuevo grupo de bebidas</button></div>`;
  }

  /* ---------------- Pestaña: Opciones comunes ---------------- */
  function usos(id) {
    let n = 0;
    data.menu.forEach(s => s.grupos.forEach(g => g.platos.forEach(p => { if ((p.opciones || []).includes(id)) n++; })));
    return n;
  }
  function vistaOpciones() {
    const comunes = data.opcionesComunes || {};
    return `<p class="intro">Opciones que se repiten en varios platos (ej. la papa de las carnes). Si cambias un precio aquí, cambia en todos los platos que la usan.</p>` +
      Object.keys(comunes).map(id => {
        const n = usos(id);
        return `
        <section class="card">
          <div class="card__head"><h2>${esc(comunes[id].nombre || id)}</h2>
            <small class="ayudita">La usan ${n} plato${n === 1 ? "" : "s"}</small>
            ${n ? "" : `<button type="button" class="ico ico--del" data-act="delComun" data-id="${esc(id)}" title="Eliminar" aria-label="Eliminar">✕</button>`}
          </div>
          <div class="opc">${editorOpcion(`opcionesComunes.${id}`)}</div>
        </section>`;
      }).join("") +
      `<div><button type="button" class="add" data-act="addComun">+ Nueva opción común</button></div>`;
  }

  /* ---------------- Pestaña: Restaurante ---------------- */
  function lista(titulo, path, filas, tpl, txtAgregar) {
    const arr = obtener(path) || [];
    return `
      <section class="card">
        <div class="card__head"><h2>${titulo}</h2></div>
        ${arr.map((_, i) => `<div class="opc"><div class="grid2">${filas(`${path}.${i}`)}</div><div class="row">${mover(path, i)}</div></div>`).join("")}
        <div><button type="button" class="add" data-act="add" data-path="${path}" data-tpl="${tpl}">${txtAgregar}</button></div>
      </section>`;
  }
  function vistaNegocio() {
    return `
      ${lista("Sedes", "negocio.sedes", p => `
        ${campo("Nombre", p + ".nombre")}
        ${campo("Dirección", p + ".direccion")}
        ${campo("Teléfono (como se muestra)", p + ".telefono")}
        ${campo("WhatsApp (57 + número, sin espacios)", p + ".whatsapp", "text", { ph: "573001234567" })}
        ${campo("Enlace de Google Maps", p + ".mapa", "text", { ph: "https://maps.app.goo.gl/…", clase: "full" })}`, "sede", "+ Sede")}
      ${lista("Horario", "negocio.horario", p => `${campo("Días", p + ".dias")}${campo("Horas", p + ".horas")}`, "horario", "+ Renglón de horario")}
      ${lista("Domicilios", "negocio.domicilios", p => `
        ${campo("Sede", p + ".sede")}
        ${campo("Costo", p + ".costo")}
        ${campo("Zonas que cubre", p + ".zonas", "area", { clase: "full", filas: 2 })}`, "domicilio", "+ Domicilio")}
      <section class="card">
        <div class="card__head"><h2>Otros datos</h2></div>
        <div class="grid2">
          ${campo("Instagram (sin @)", "negocio.instagram")}
          ${campo("Medios de pago", "negocio.mediosPago")}
          ${campo("Mensaje al tocar “Pedir por WhatsApp”", "negocio.mensajePedido", "area", { clase: "full", filas: 2 })}
        </div>
      </section>
      <section class="card">
        <div class="card__head"><h2>Eventos</h2></div>
        <div class="grid2">
          ${campo("Texto de la sección", "negocio.eventos.texto", "area", { clase: "full" })}
          ${campo("Mensaje al tocar “Cotizar mi evento”", "negocio.eventos.mensaje", "area", { clase: "full", filas: 2 })}
        </div>
      </section>
      ${lista("Datos destacados de eventos", "negocio.eventos.datos", p => `${campo("Título", p + ".titulo")}${campo("Texto", p + ".texto")}`, "dato", "+ Dato")}`;
  }

  /* ---------------- Pestaña: Hoteles ---------------- */
  function vistaHoteles() {
    return `<p class="intro">La primera foto es la que se ve en la página; las demás salen al tocarla. Si no hay hoteles, la sección no aparece.</p>` +
      (data.hoteles || []).map((h, i) => {
        const p = `hoteles.${i}`;
        return `
        <section class="card">
          <div class="card__head"><h2>${esc(h.nombre || "Hotel")}</h2>${mover("hoteles", i, { nombre: h.nombre })}</div>
          ${listaFotos(p + ".fotos", "hoteles", h.nombre)}
          <div class="grid2">
            ${campo("Nombre", p + ".nombre")}
            ${campo("Municipio", p + ".municipio")}
            ${campo("Descripción", p + ".descripcion", "area", { clase: "full" })}
            ${campo("Servicios (uno por renglón)", p + ".servicios", "lines")}
            ${campo("Beneficio para clientes de Santa Sazón", p + ".beneficio", "area")}
            ${campo("WhatsApp (57 + número)", p + ".whatsapp", "text", { ph: "573001234567" })}
            ${campo("Enlace de Google Maps", p + ".mapa", "text", { ph: "https://maps.app.goo.gl/…" })}
            ${campo("Página web o Instagram", p + ".web", "text", { ph: "https://…" })}
          </div>
        </section>`;
      }).join("") +
      `<div><button type="button" class="add" data-act="add" data-path="hoteles" data-tpl="hotel">+ Agregar hotel</button></div>`;
  }

  /* ---------------- Dibujar ---------------- */
  const VISTAS = { menu: vistaMenu, bebidas: vistaBebidas, opciones: vistaOpciones, negocio: vistaNegocio, hoteles: vistaHoteles };
  function render() {
    $$("#tabs button").forEach(b => b.classList.toggle("is-active", b.dataset.tab === tab));
    $("#panel").innerHTML = VISTAS[tab]();
  }

  /* ---------------- Plantillas para "agregar" ---------------- */
  const PLANTILLAS = {
    seccion: () => ({ id: "seccion-" + Date.now().toString(36), menu: "Nueva", antetitulo: "", titulo: "Nueva sección", grupos: [{ platos: [] }] }),
    grupo: () => ({ subtitulo: "Nuevo subgrupo", platos: [] }),
    plato: () => ({ nombre: "Nuevo plato", descripcion: "", precio: null }),
    opcion: () => ({ nombre: "Nueva opción", valores: [{ nombre: "Opción 1" }, { nombre: "Opción 2" }] }),
    valor: () => ({ nombre: "" }),
    grupoBebida: () => ({ titulo: "Nuevo grupo", precio: 0, items: [] }),
    bebida: () => ({ nombre: "" }),
    sede: () => ({ nombre: "Nueva sede", direccion: "", telefono: "", whatsapp: "", mapa: "" }),
    horario: () => ({ dias: "", horas: "" }),
    domicilio: () => ({ sede: "", zonas: "", costo: "" }),
    dato: () => ({ titulo: "", texto: "" }),
    hotel: () => ({ nombre: "Nuevo hotel", municipio: "Abejorral", fotos: [] })
  };

  /* ---------------- Interacción ---------------- */
  function initPanel() {
    const panel = $("#panel");

    panel.addEventListener("input", e => {
      const el = e.target.closest("[data-bind]"); if (!el) return;
      poner(el.dataset.bind, leerControl(el));
      marcarCambio();
      /* Refresca el resumen del plato (nombre, precio, insignias) sin redibujar todo */
      const item = el.closest("[data-item]");
      if (item) {
        const d = obtener(item.dataset.item);
        $("summary", item).innerHTML = resumenPlato(d);
        item.classList.toggle("is-off", d.disponible === false);
        item.classList.toggle("is-hidden", d.visible === false);
      }
    });
    /* Al salir de un campo de precio, lo muestra con puntos de miles */
    panel.addEventListener("focusout", e => {
      const el = e.target;
      if (el.dataset?.tipo === "num" || el.dataset?.tipo === "precio") {
        const v = obtener(el.dataset.bind);
        el.value = v != null ? Number(v).toLocaleString("es-CO") : "";
      }
    });
    panel.addEventListener("change", e => {
      if (e.target.matches("[data-subir]")) subirFotos(e.target);
    });
    panel.addEventListener("toggle", e => {
      const k = e.target.dataset?.key; if (!k) return;
      if (e.target.open) abiertos.add(k); else abiertos.delete(k);
    }, true);
    panel.addEventListener("error", e => { if (e.target.tagName === "IMG") e.target.classList.add("roto"); }, true);

    panel.addEventListener("click", e => {
      const b = e.target.closest("[data-act]"); if (!b) return;
      e.preventDefault();
      const { act, path } = b.dataset;
      const i = Number(b.dataset.i);
      if (act === "add") {
        if (!Array.isArray(obtener(path))) poner(path, []);
        obtener(path).push(PLANTILLAS[b.dataset.tpl]());
        if (b.dataset.tpl === "plato") abiertos.add(`${path}.${obtener(path).length - 1}`);
      } else if (act === "addRef") {
        const sel = $(`select[data-ref-de="${CSS.escape(path)}"]`, panel);
        if (!Array.isArray(obtener(path))) poner(path, []);
        if (obtener(path).includes(sel.value)) { aviso("Ese plato ya tiene esa opción."); return; }
        obtener(path).push(sel.value);
      } else if (act === "del") {
        const nombre = b.dataset.nombre ? `“${b.dataset.nombre}”` : "este elemento";
        if (!confirm(`¿Eliminar ${nombre}?`)) return;
        const arr = obtener(path); arr.splice(i, 1);
        if (!arr.length && /\.(opciones|fotos)$/.test(path)) poner(path, undefined);
        abiertos.clear();
      } else if (act === "up" || act === "down") {
        const arr = obtener(path); const j = act === "up" ? i - 1 : i + 1;
        if (j < 0 || j >= arr.length) return;
        [arr[i], arr[j]] = [arr[j], arr[i]];
        abiertos.clear();
      } else if (act === "addComun") {
        const nombre = prompt("Nombre de la nueva opción común (ej. Acompañante):"); if (!nombre?.trim()) return;
        let id = slug(nombre) || "opcion"; while (data.opcionesComunes?.[id]) id += "-2";
        data.opcionesComunes = { ...(data.opcionesComunes || {}), [id]: { nombre: nombre.trim(), valores: [{ nombre: "Opción 1" }, { nombre: "Opción 2" }] } };
      } else if (act === "delComun") {
        if (!confirm("¿Eliminar esta opción común?")) return;
        delete data.opcionesComunes[b.dataset.id];
      }
      marcarCambio(); render();
    });

    $("#tabs").addEventListener("click", e => {
      const b = e.target.closest("[data-tab]"); if (!b) return;
      tab = b.dataset.tab; abiertos.clear(); render(); window.scrollTo(0, 0);
    });
    $("#guardar").addEventListener("click", guardar);
    $("#descartar").addEventListener("click", async () => {
      if (sucio && !confirm("¿Descartar todo lo que no has guardado?")) return;
      await cargar();
    });
    $("#copia").addEventListener("click", () => descargar(JSON.stringify(data, null, 2), `menu-copia-${new Date().toISOString().slice(0, 10)}.json`));
  }

  function descargar(texto, nombre) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([texto], { type: "application/json" }));
    a.download = nombre; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /* ---------------- Revisar antes de guardar ---------------- */
  function limpiar(v) {
    if (Array.isArray(v)) return v.map(limpiar);
    if (v && typeof v === "object") {
      const o = {};
      for (const [k, x] of Object.entries(v)) {
        const y = limpiar(x);
        if (y === undefined || y === "") continue;
        o[k] = y;
      }
      return o;
    }
    return typeof v === "string" ? v.trim() : v;
  }

  function validar(d) {
    const err = [];
    const wa = /^57\d{10}$/;
    const url = u => !u || /^https:\/\//i.test(u);
    const comunes = d.opcionesComunes || {};
    const revisarOpcion = (o, donde) => {
      if (!o.nombre) err.push(`${donde}: una opción no tiene nombre.`);
      if (!o.valores?.length) err.push(`${donde}: la opción “${o.nombre || ""}” no tiene valores.`);
      (o.valores || []).forEach(v => { if (!v.nombre) err.push(`${donde}: hay un valor sin nombre en “${o.nombre || ""}”.`); });
    };
    d.menu.forEach(s => {
      if (!s.titulo || !s.menu) err.push(`Una sección no tiene título o nombre en la barra.`);
      s.grupos.forEach(g => g.platos.forEach(p => {
        const n = p.nombre || "(plato sin nombre)";
        if (!p.nombre) err.push(`En “${s.titulo}” hay un plato sin nombre.`);
        if (p.precio != null && !(p.precio > 0)) err.push(`${n}: el precio debe ser mayor que cero.`);
        (p.opciones || []).forEach(o => {
          if (typeof o === "string") { if (!comunes[o]) err.push(`${n}: usa una opción común que ya no existe.`); }
          else revisarOpcion(o, n);
        });
      }));
    });
    Object.values(comunes).forEach(o => revisarOpcion(o, "Opciones comunes"));
    d.bebidas.forEach(g => {
      if (!g.titulo) err.push("Un grupo de bebidas no tiene nombre.");
      if (!(g.precio > 0)) err.push(`Bebidas “${g.titulo || ""}”: falta el precio del grupo.`);
      g.items.forEach(it => { if (!it.nombre) err.push(`Bebidas “${g.titulo || ""}”: hay una bebida sin nombre.`); });
    });
    (d.negocio.sedes || []).forEach(s => {
      if (!wa.test(s.whatsapp || "")) err.push(`Sede ${s.nombre || ""}: el WhatsApp debe ser 57 + 10 números (ej. 573001234567).`);
      if (!url(s.mapa)) err.push(`Sede ${s.nombre || ""}: el enlace del mapa debe empezar por https://`);
    });
    (d.hoteles || []).forEach(h => {
      if (!h.nombre) err.push("Hay un hotel sin nombre.");
      if (h.whatsapp && !wa.test(h.whatsapp)) err.push(`${h.nombre || "Hotel"}: el WhatsApp debe ser 57 + 10 números.`);
      if (!url(h.mapa) || !url(h.web)) err.push(`${h.nombre || "Hotel"}: los enlaces deben empezar por https://`);
    });
    return err;
  }

  async function guardar() {
    if (!sucio) { aviso("No hay cambios para guardar."); return; }
    const limpio = limpiar(structuredClone(data));
    const errores = validar(limpio);
    if (errores.length) { alert("Antes de guardar, corrige esto:\n\n• " + errores.slice(0, 12).join("\n• ")); return; }
    const texto = JSON.stringify(limpio, null, 2) + "\n";
    const btn = $("#guardar");
    btn.disabled = true; btn.textContent = "Guardando…";
    try {
      if (local) {
        descargar(texto, "menu.json");
        aviso("Modo de prueba: se descargó menu.json (no se publicó nada).", false, 5000);
      } else {
        const r = await escribirArchivo(RUTA_JSON, aB64(new TextEncoder().encode(texto)), "Menú actualizado desde el panel", sha);
        sha = r.content.sha;
        aviso("¡Guardado! Los cambios salen en la página en 1 o 2 minutos.", false, 6000);
      }
      data = limpio;
      marcarCambio(false); render();
    } catch (e) {
      if (e.status === 409 || e.status === 422) {
        alert("El menú se cambió desde otro lugar (otro celular o computador) mientras editabas.\n\nToca “Descargar copia” si quieres guardar lo tuyo, y luego “Descartar cambios” para traer la versión más nueva.");
      } else aviso(e.message, true, 7000);
    } finally {
      btn.disabled = false; btn.textContent = "Guardar cambios";
    }
  }

  /* ---------------- Cargar y entrar ---------------- */
  async function cargar() {
    if (local) {
      const r = await fetch(`../${RUTA_JSON}?t=${Date.now()}`, { cache: "no-store" });
      data = await r.json(); sha = null;
    } else {
      const f = await leerArchivo(RUTA_JSON);
      data = JSON.parse(deB64(f.content)); sha = f.sha;
    }
    data.menu ||= []; data.bebidas ||= []; data.negocio ||= {}; data.hoteles ||= []; data.opcionesComunes ||= {};
    data.negocio.eventos ||= {};
    abiertos.clear();
    $("#login").hidden = true; $("#app").hidden = false; $("#salir").hidden = false;
    marcarCambio(false); render();
  }

  async function entrar(c, recordar) {
    cfg = c;
    const repo = await gh("");
    if (!repo.permissions?.push) throw new Error("La clave puede ver la página pero no guardar. Dale permiso “Contents: Read and write”.");
    guardarCfg(c, recordar);
    await cargar();
  }

  function mostrarLogin(error) {
    $("#app").hidden = true; $("#salir").hidden = true; $("#login").hidden = false;
    $("#estado").textContent = "";
    const f = $("#loginForm");
    const c = leerCfg() || PREDETERMINADO;
    ["owner", "repo", "branch"].forEach(k => { f.elements[k].value = c[k] || PREDETERMINADO[k]; });
    f.elements.token.value = "";
    $("#loginError").hidden = !error; $("#loginError").textContent = error || "";
    $("#probarLocal").hidden = !ES_LOCAL;
  }

  function initLogin() {
    const f = $("#loginForm");
    f.addEventListener("submit", async e => {
      e.preventDefault();
      const c = { owner: f.elements.owner.value.trim(), repo: f.elements.repo.value.trim(), branch: f.elements.branch.value.trim(), token: f.elements.token.value.trim() };
      const btn = $("button[type=submit]", f); btn.disabled = true; btn.textContent = "Entrando…";
      try { local = false; await entrar(c, f.elements.recordar.checked); }
      catch (err) { $("#loginError").hidden = false; $("#loginError").textContent = err.message; }
      finally { btn.disabled = false; btn.textContent = "Entrar"; }
    });
    $("#probarLocal").addEventListener("click", async () => { local = true; await cargar(); });
    $("#salir").addEventListener("click", () => {
      if (sucio && !confirm("Tienes cambios sin guardar. ¿Salir de todas formas?")) return;
      borrarCfg(); cfg = null; data = null; local = false; sucio = false;
      mostrarLogin();
    });
  }

  /* ---------------- Inicio ---------------- */
  initLogin();
  initPanel();
  const guardada = leerCfg();
  if (guardada?.token) {
    cfg = guardada;
    cargar().catch(e => { borrarCfg(); mostrarLogin(e.message); });
  } else mostrarLogin();
})();
