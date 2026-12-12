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
  const TITULOS_AVISO = ["Plato del día", "Promoción", "Nuevo en el menú", "Aviso importante", "Solo por hoy", "Fin de semana",
    "Combo especial", "Happy hour", "Temporada", "Evento especial", "Horario especial", "Domicilio gratis"];
  const ORDEN_DIAS = [1, 2, 3, 4, 5, 6, 0];
  const CLAVE_BORRADOR = "santasazon-borrador";
  const SS = window.SS;

  let sesion = null;      // { usuario, nombre, token, master }
  let local = false;      // modo de prueba (no se conecta a GitHub)
  let accesosLocal = null;
  let data = null, sha = null, sucio = false;
  let vista = "platos";
  let hoja = null;        // { tipo, path }
  let busqueda = "";
  let original = null;    // lo que está publicado (para saber qué cambió)
  let sedePanel = (() => { try { return localStorage.getItem("santasazon-panel-sede"); } catch { return null; } })();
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

  /* ---------- Etiquetas e íconos (de fábrica + los del restaurante) ---------- */
  const catalogo = () => (data.catalogos ||= {});
  const ETIQ_FABRICA = new Set(SS.ETIQUETAS);
  function todasEtiquetas() {
    const set = new Set([...SS.ETIQUETAS, ...(data.catalogos?.etiquetas || [])]);
    data.menu.forEach(s => s.grupos.forEach(g => g.platos.forEach(p => { if (p.etiqueta) set.add(p.etiqueta); })));
    return [...set];
  }
  const ICON_FABRICA = new Set(SS.ICONOS.map(i => i.id));
  const todosIconos = () => SS.iconosDe(data);
  const usosIcono = id => { let n = 0; data.menu.forEach(s => s.grupos.forEach(g => g.platos.forEach(p => { if ((p.iconos || []).includes(id)) n++; }))); return n; };

  function elegirEtiqueta(path) {
    const actual = obtener(path) || "";
    const propias = new Set(data.catalogos?.etiquetas || []);
    return `<div class="campo"><span class="campo__label">Etiqueta sobre la foto <small>Opcional · toca una</small></span>
      <div class="etiq">
        <button type="button" class="chip ${actual ? "" : "chip--on"}" data-act="ponerEtiqueta" data-path="${esc(path)}" data-valor="">Ninguna</button>
        ${todasEtiquetas().map(t => `<span class="chip-caja"><button type="button" class="chip ${t === actual ? "chip--on" : ""}" data-act="ponerEtiqueta" data-path="${esc(path)}" data-valor="${esc(t)}">${esc(t)}</button>${propias.has(t) && !ETIQ_FABRICA.has(t) ? `<button type="button" class="chip__x" data-act="quitarEtiqueta" data-valor="${esc(t)}" aria-label="Quitar ${esc(t)} de la lista">×</button>` : ""}</span>`).join("")}
        <button type="button" class="chip chip--nueva" data-act="nuevaEtiqueta" data-path="${esc(path)}">+ Otra</button>
      </div>
      <span class="ayuda">Sale encima de la foto, ej. “Nuevo”. Con “+ Otra” creas una y queda en la lista para los demás platos.</span></div>`;
  }

  function elegirIconos(path) {
    const sel = obtener(path + ".iconos") || [];
    return `<div class="marcas">${todosIconos().map(i => `<span class="chip-caja"><label class="marca"><input type="checkbox" data-icono="${esc(path)}" value="${esc(i.id)}" ${sel.includes(i.id) ? "checked" : ""}><span>${esc(i.emoji || "•")} ${esc(i.texto)}</span></label>${ICON_FABRICA.has(i.id) ? "" : `<button type="button" class="chip__x" data-act="quitarIcono" data-valor="${esc(i.id)}" aria-label="Borrar el ícono ${esc(i.texto)}">×</button>`}</span>`).join("")}</div>
      <details class="crear-icono">
        <summary>+ Crear un ícono nuevo</summary>
        <p class="ayuda">Escoge un dibujo y escribe qué significa. Queda disponible para todos los platos.</p>
        <div class="emojis" role="radiogroup" aria-label="Dibujo del ícono">${SS.EMOJIS.map((e, k) => `<label class="emoji"><input type="radio" name="emojiIcono" value="${e}" ${k === 0 ? "checked" : ""}><span>${e}</span></label>`).join("")}</div>
        <div class="crear-icono__fila">
          <input id="iconoTexto" maxlength="24" placeholder="Ej. Con aguacate" autocomplete="off">
          <button type="button" class="boton boton--primario boton--chico" data-act="crearIcono" data-path="${esc(path)}">Crear</button>
        </div>
      </details>`;
  }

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

  /* Guarda la foto en WebP (más liviana) y una copia pequeña para las tarjetas.
     Si el navegador no sabe hacer WebP (iPhone viejo), se usa JPG sin copia pequeña. */
  function exportar(c) {
    let url = c.toDataURL("image/webp", 0.8);
    const webp = url.startsWith("data:image/webp");
    if (!webp) url = c.toDataURL("image/jpeg", 0.82);
    let mini = null;
    if (webp) {
      const k = Math.min(1, 640 / c.width);
      const m = document.createElement("canvas"); m.width = Math.round(c.width * k); m.height = Math.round(c.height * k);
      const mx = m.getContext("2d"); mx.imageSmoothingQuality = "high"; mx.drawImage(c, 0, 0, m.width, m.height);
      mini = m.toDataURL("image/webp", 0.74).split(",")[1];
    }
    return { url, b64: url.split(",")[1], ext: webp ? "webp" : "jpg", mini };
  }

  /* Ventana para encuadrar la foto (4:3, como se ve en la página). Devuelve null si cancela */
  async function recortar(file) {
    let img;
    try { img = await createImageBitmap(file); }
    catch { throw new Error("No se pudo abrir esa imagen. Usa una foto JPG o PNG."); }
    let dlg = $("#recorte");
    if (!dlg) {
      document.body.insertAdjacentHTML("beforeend", `<dialog class="recorte" id="recorte" aria-label="Encuadrar la foto">
        <div class="recorte__cabeza"><b>Encuadra la foto</b><small>Arrastra la foto para moverla y usa la barra para acercarla. Así se verá en la página.</small></div>
        <div class="recorte__marco"><canvas></canvas></div>
        <label class="recorte__zoom"><span aria-hidden="true">−</span><input type="range" min="1" max="3" step="0.01" value="1" aria-label="Acercar"><span aria-hidden="true">+</span></label>
        <div class="recorte__botones"><button type="button" class="boton boton--suave" data-r="cancelar">Cancelar</button><button type="button" class="boton boton--primario" data-r="usar">Usar foto</button></div>
      </dialog>`);
      dlg = $("#recorte");
    }
    const cv = $("canvas", dlg), zoomEl = $("input", dlg), ctx = cv.getContext("2d");
    dlg.showModal();
    const W = cv.clientWidth, H = cv.clientHeight, dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    const base = Math.max(W / img.width, H / img.height);
    let zoom = 1, cx = img.width / 2, cy = img.height / 2, arr = null;
    zoomEl.value = 1;
    const k = () => base * zoom;
    const dibujar = () => {
      const e = k(), hw = W / 2 / e, hh = H / 2 / e;
      cx = Math.min(Math.max(cx, hw), img.width - hw); cy = Math.min(Math.max(cy, hh), img.height - hh);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, H);
      ctx.drawImage(img, W / 2 - cx * e, H / 2 - cy * e, img.width * e, img.height * e);
    };
    dibujar();
    return new Promise(resolve => {
      const ev = [
        [cv, "pointerdown", e => { arr = { x: e.clientX, y: e.clientY }; cv.setPointerCapture(e.pointerId); }],
        [cv, "pointermove", e => { if (!arr) return; const f = k(); cx -= (e.clientX - arr.x) / f; cy -= (e.clientY - arr.y) / f; arr = { x: e.clientX, y: e.clientY }; dibujar(); }],
        [cv, "pointerup", () => { arr = null; }], [cv, "pointercancel", () => { arr = null; }],
        [cv, "wheel", e => { e.preventDefault(); zoom = Math.min(3, Math.max(1, zoom - e.deltaY * 0.002)); zoomEl.value = zoom; dibujar(); }],
        [zoomEl, "input", () => { zoom = Number(zoomEl.value); dibujar(); }],
        [dlg, "cancel", e => { e.preventDefault(); fin(null); }],
        [dlg, "click", e => {
          const b = e.target.closest("[data-r]"); if (!b) return;
          if (b.dataset.r === "cancelar") { fin(null); return; }
          const f = k(), sw = W / f, sh = H / f;
          const outW = Math.round(Math.min(1400, sw)), outH = Math.round(outW * H / W);
          const c = document.createElement("canvas"); c.width = outW; c.height = outH;
          const x = c.getContext("2d");
          x.fillStyle = "#fff"; x.fillRect(0, 0, outW, outH); x.imageSmoothingQuality = "high";
          x.drawImage(img, cx - sw / 2, cy - sh / 2, sw, sh, 0, 0, outW, outH);
          if (outW < 800 && !confirm(`Esta foto es pequeña (${outW} × ${outH} px) y se verá borrosa en pantallas grandes.\n\n`
            + "Lo ideal es una de al menos 1000 px de ancho: pídela al hotel o al fotógrafo, o descárgala en tamaño original (no una captura de pantalla).\n"
            + (zoom > 1 ? "Tip: la acercaste; aléjala un poco para que quede más grande.\n" : "")
            + "\n¿Usarla de todas formas?")) return;
          fin(exportar(c));
        }]
      ];
      ev.forEach(([el, t, f]) => el.addEventListener(t, f, t === "wheel" ? { passive: false } : undefined));
      function fin(r) { ev.forEach(([el, t, f]) => el.removeEventListener(t, f)); dlg.close(); resolve(r); }
    });
  }

  async function subirFotos(input) {
    const files = [...input.files]; if (!files.length) return;
    input.value = "";
    const { subir: path, modo, carpeta, base } = input.dataset;
    let listas = 0;
    try {
      for (const [n, file] of files.entries()) {
        const r = await recortar(file);
        if (!r) continue;
        const { url, b64, ext, mini } = r;
        aviso(files.length > 1 ? `Subiendo foto ${n + 1} de ${files.length}…` : "Subiendo foto…", "", 120000);
        const nombre = `${slug(base) || "foto"}-${Date.now().toString(36)}.${ext}`;
        if (!local) {
          await escribirArchivo(`img/${carpeta}/${nombre}`, b64, `Foto nueva: ${nombre}`);
          if (mini && carpeta === "platos") await escribirArchivo(`img/${carpeta}/mini/${nombre}`, mini, `Foto nueva (pequeña): ${nombre}`);
        }
        previas[nombre] = url;
        if (modo === "poner") poner(path, nombre);
        else poner(path, [...(obtener(path) || []), nombre]);
        listas++;
      }
      if (!listas) { aviso("No se subió ninguna foto."); return; }
      marcarCambio(); refrescar();
      aviso("Foto lista. Toca “Publicar” para que salga en la página.", "ok");
    } catch (e) { aviso(e.message, "error", 6000); }
  }

  /* ---------------- Fechas ---------------- */
  const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  const fechaCorta = f => { const [, m, d] = String(f).split("-").map(Number); return `${d} ${MESES[m - 1]}`; };
  function fechaHora(iso) {
    const d = new Date(iso);
    const dia = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(d);
    const hora = new Intl.DateTimeFormat("es-CO", { timeZone: "America/Bogota", hour: "numeric", minute: "2-digit" }).format(d);
    const hoy = SS.hoy(), ayer = new Date(Date.parse(hoy + "T12:00:00Z") - 864e5).toISOString().slice(0, 10);
    return `${dia === hoy ? "Hoy" : dia === ayer ? "Ayer" : fechaCorta(dia) + (dia.slice(0, 4) !== hoy.slice(0, 4) ? " " + dia.slice(0, 4) : "")}, ${hora}`;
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
  /* ---------- Sedes y agotados del día ---------- */
  const sedes = () => data.negocio.sedes || [];
  const sedeSel = () => sedes().find(x => x.id === sedePanel) || sedes()[0];
  const corto = n => String(n || "").split(/\s*[·,-]\s*/)[0];
  function agotadoTexto(it) {
    const ss = sedes().filter(x => SS.agotadoEn(it, x.id));
    if (!ss.length) return "";
    return ss.length === sedes().length ? "Agotado hoy" : "Agotado en " + ss.map(x => corto(x.nombre)).join(", ");
  }
  function cambiarAgotado(it, sid, agotar) {
    if (agotar) { (it.agotadoHoy ||= {})[sid] = SS.hoy(); return; }
    if (it.disponible === false) delete it.disponible;
    if (it.agotadoHoy) { delete it.agotadoHoy[sid]; if (!Object.keys(it.agotadoHoy).length) delete it.agotadoHoy; }
  }
  const estadoPlato = p => p.visible === false ? '<span class="estado estado--oculto">Oculto</span>'
    : agotadoTexto(p) ? `<span class="estado estado--agotado">${esc(agotadoTexto(p))}</span>` : "";
  const fotoFila = (carpeta, f, icono = "i-plato") => {
    const mini = f && carpeta === "platos" && !previas[f] && /\.webp$/i.test(f) && !/^https?:/i.test(f);
    return `<span class="fila__foto"><svg class="i"><use href="#${icono}"/></svg>${!f ? "" : mini
      ? `<img src="../img/platos/mini/${esc(f)}" data-full="${esc(srcFoto(carpeta, f))}" alt="" loading="lazy">` : imgFoto(carpeta, f)}</span>`;
  };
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
            <li><button type="button" class="fila ${p.visible === false || agotadoTexto(p) ? "apagada" : ""}" data-abrir="plato" data-path="${path}">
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
    const hoy = SS.hoy();
    const estadoAviso = a => a.visible === false ? ["Oculto", "oculto"] : a.hasta && a.hasta < hoy ? ["Ya pasó", "oculto"]
      : a.desde && a.desde > hoy ? ["Desde el " + fechaCorta(a.desde), "oculto"] : ["Se ve ahora", "activo"];
    const avisos = busqueda ? "" : `
      <section class="tarjeta">
        <div class="tarjeta__cabeza"><h2>Avisos en la página<small>Plato del día, promociones… Salen arriba del menú.</small></h2></div>
        ${(data.anuncios || []).length ? `<ul class="lista">${data.anuncios.map((a, i) => {
          const [t, c] = estadoAviso(a);
          return `<li><button type="button" class="fila ${c === "oculto" ? "apagada" : ""}" data-abrir="anuncio" data-path="anuncios.${i}">
            <span class="fila__foto fila__foto--aviso aviso-${esc(a.estilo || "vino")}" aria-hidden="true">${esc(a.emoji || "📣")}</span>
            <span class="fila__texto"><b>${esc(a.titulo || "Aviso")}</b><small>${esc(a.texto || "")}</small></span>
            <span class="estado estado--${c}">${esc(t)}</span><svg class="i"><use href="#i-flecha"/></svg></button></li>`;
        }).join("")}</ul>` : ""}
        <div class="pie"><button type="button" class="boton boton--agregar" data-act="nuevoAnuncio">+ Nuevo aviso</button></div>
      </section>`;
    const enPromo = [];
    data.menu.forEach((s, si) => s.grupos.forEach((g, gi) => g.platos.forEach((p, pi) => { if (p.promo) enPromo.push([p, `menu.${si}.grupos.${gi}.platos.${pi}`]); })));
    const promos = busqueda ? "" : `
      <section class="tarjeta">
        <div class="tarjeta__cabeza"><h2>Promociones<small>Descuentos y 2x1 por días y horas. Salen en “Promociones de hoy”.</small></h2></div>
        ${enPromo.length ? `<ul class="lista">${enPromo.map(([p, path]) => {
          const [t, c] = estadoPromoPanel(p.promo);
          return `<li><button type="button" class="fila ${c === "oculto" ? "apagada" : ""}" data-abrir="plato" data-path="${path}" data-ir-promo>
            <span class="fila__foto fila__foto--aviso aviso-rojo" aria-hidden="true">${esc(SS.selloPromo(p.promo))}</span>
            <span class="fila__texto"><b>${esc(p.nombre)}</b><small>${esc(resumenPromo(p))}</small></span>
            <span class="estado estado--${c}">${esc(t)}</span><svg class="i"><use href="#i-flecha"/></svg></button></li>`;
        }).join("")}</ul>` : `<p class="ayuda" style="padding:0 16px">Ningún plato está en promoción. Abre un plato y toca “Poner en promoción”.</p>`}
      </section>`;
    return `
      <div class="titulo"><h1>Platos</h1><p>Toca un plato para cambiar su precio, foto o descripción. ${total} platos en el menú.</p></div>
      ${avisos}
      ${promos}
      <div class="acciones-top"><button type="button" class="boton boton--suave" data-abrir="precios">Cambiar precios de varios platos</button></div>
      <label class="buscar"><svg class="i"><use href="#i-buscar"/></svg><input type="search" data-buscar placeholder="Buscar un plato…" value="${esc(busqueda)}"></label>
      ${busqueda ? "" : `<div class="chips">${data.menu.map((s, si) => `<button type="button" data-ir-cat="${si}">${esc(s.menu || s.titulo)}</button>`).join("")}</div>`}
      ${cats || `<p class="vacio">No hay platos con “${esc(busqueda)}”.</p>`}
      ${busqueda ? "" : `<button type="button" class="boton boton--agregar" data-act="nuevaCategoria">+ Nueva categoría</button>`}`;
  }

  /* ---------- Agotados ---------- */
  function pantallaAgotados() {
    const sede = sedeSel(), sid = sede?.id;
    const ag = it => SS.agotadoEn(it, sid);
    const agotados = [];
    data.menu.forEach(s => s.grupos.forEach(g => g.platos.forEach(p => { if (ag(p)) agotados.push(p); })));
    data.bebidas.forEach(g => g.items.forEach(b => { if (ag(b)) agotados.push(b); }));
    const boton = path => {
      const no = ag(obtener(path));
      return `<button type="button" class="hay ${no ? "hay--no" : "hay--si"}" data-act="hay" data-path="${path}" data-sede="${esc(sid)}">${no ? "Agotado" : "Hay"}</button>`;
    };
    const platos = data.menu.map((s, si) => {
      const filas = [];
      s.grupos.forEach((g, gi) => g.platos.forEach((p, pi) => {
        if (p.visible === false || !coincide(p.nombre, s.titulo)) return;
        const path = `menu.${si}.grupos.${gi}.platos.${pi}`;
        filas.push(`<li><div class="fila ${ag(p) ? "apagada" : ""}">${fotoFila("platos", p.foto)}<span class="fila__texto"><b>${esc(p.nombre)}</b><small>${esc(precioTexto(p))}</small></span>${boton(path)}</div></li>`);
      }));
      return filas.length ? `<section class="tarjeta"><div class="tarjeta__cabeza"><h2>${esc(s.titulo)}</h2></div><ul class="lista">${filas.join("")}</ul></section>` : "";
    }).join("");
    const bebidas = data.bebidas.map((g, gi) => {
      const filas = g.items.map((b, bi) => (b.visible === false || !coincide(b.nombre, g.titulo)) ? "" :
        `<li><div class="fila ${ag(b) ? "apagada" : ""}">${fotoFila("", null, "i-vaso")}<span class="fila__texto"><b>${esc(b.nombre)}</b><small>${esc(g.titulo)}</small></span>${boton(`bebidas.${gi}.items.${bi}`)}</div></li>`).join("");
      return filas ? `<section class="tarjeta"><div class="tarjeta__cabeza"><h2>${esc(g.titulo)}</h2></div><ul class="lista">${filas}</ul></section>` : "";
    }).join("");
    return `
      <div class="titulo"><h1>Agotados hoy</h1><p>Toca <b>Hay</b> para marcar lo que se acabó. En la página sale como “Agotado” y no se puede pedir. <b>Mañana vuelve a estar disponible solo.</b></p></div>
      ${sedes().length > 1 ? `<div class="segmento" role="radiogroup" aria-label="Sede">${sedes().map(x => `<button type="button" role="radio" aria-checked="${x.id === sid}" class="${x.id === sid ? "activo" : ""}" data-sede-panel="${esc(x.id)}">${esc(x.nombre)}</button>`).join("")}</div>` : ""}
      <div class="resumen"><span>${agotados.length ? `<b>${agotados.length}</b> ${agotados.length === 1 ? "cosa agotada" : "cosas agotadas"} en ${esc(corto(sede?.nombre))}` : `Todo está disponible en ${esc(corto(sede?.nombre))}`}</span>
        ${agotados.length ? `<button type="button" class="boton boton--suave boton--chico" data-act="todoHay" data-sede="${esc(sid)}">Poner todo disponible</button>` : ""}</div>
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
            <li><button type="button" class="fila ${b.visible === false || agotadoTexto(b) ? "apagada" : ""}" data-abrir="bebida" data-path="bebidas.${gi}.items.${bi}">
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

      <section class="tarjeta"><div class="tarjeta__cabeza"><h2>Horarios<small>Con esto la página dice si cada sede está abierta o cerrada</small></h2></div><div class="tarjeta__cuerpo">
        ${sedes().map((x, si) => horarioSede(si)).join("")}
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

  /* Fila de un día: ☑ Lunes  [09:00] a [16:30] */
  function filaHora(path, etiqueta) {
    const v = obtener(path);
    return `<div class="hora">
      <label class="hora__dia"><input type="checkbox" data-abre="${esc(path)}" ${v ? "checked" : ""}><span>${esc(etiqueta)}</span></label>
      ${v ? `<span class="hora__horas"><input type="time" data-hora="${esc(path)}.abre" value="${esc(v.abre || "")}" aria-label="Abre a las"><span>a</span><input type="time" data-hora="${esc(path)}.cierra" value="${esc(v.cierra || "")}" aria-label="Cierra a las"></span>`
        : `<span class="hora__cerrado">Cerrado</span>`}
    </div>`;
  }
  function horarioSede(si) {
    const x = sedes()[si];
    x.horas ||= { semana: [null, null, null, null, null, null, null], festivos: null };
    x.horas.semana ||= [null, null, null, null, null, null, null];
    if (!("festivos" in x.horas)) x.horas.festivos = null;
    const base = `negocio.sedes.${si}.horas`;
    return `<div class="opcion horario">
      <p class="horario__sede"><b>${esc(x.nombre || "Sede nueva")}</b></p>
      ${ORDEN_DIAS.map(d => filaHora(`${base}.semana.${d}`, SS.DIAS[d])).join("")}
      ${filaHora(`${base}.festivos`, "Festivos")}
      ${sedes().length > 1 ? `<button type="button" class="boton boton--suave boton--chico" data-act="copiarHorario" data-i="${si}">Usar este mismo horario en las otras sedes</button>` : ""}
    </div>`;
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
      <section class="tarjeta"><div class="tarjeta__cabeza"><h2>Historial de cambios<small>Quién publicó qué y cuándo. Puedes volver a una versión anterior.</small></h2></div><div class="tarjeta__cuerpo">
        <button type="button" class="boton boton--suave" data-abrir="historial">Ver historial</button>
      </div></section>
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

  /* "Hay hoy en Abejorral" / "Hay hoy en Itagüí" */
  const interruptoresHay = path => sedes().map(x => `
    <label class="interruptor"><span class="interruptor__texto"><b>Hay hoy${sedes().length > 1 ? " en " + esc(corto(x.nombre)) : ""}</b><small>Apágalo si se acabó. Mañana vuelve a estar disponible solo.</small></span>
      <input type="checkbox" data-hay="${esc(path)}" data-sede="${esc(x.id)}" ${SS.agotadoEn(obtener(path), x.id) ? "" : "checked"}></label>`).join("");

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
        ${elegirEtiqueta(path + ".etiqueta")}
      </div>
      ${bloquePromo(path)}
      <div class="bloque">
        ${interruptoresHay(path)}
        ${interruptor("Mostrar en la página", "Apágalo para esconderlo sin borrarlo.", path + ".visible", true)}
        ${interruptor("Plato destacado", "Se ve con un borde dorado para que resalte.", path + ".destacado")}
      </div>
      <div class="bloque">
        <h3>Íconos <small>Opcional. Salen debajo del nombre.</small></h3>
        ${elegirIconos(path)}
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
`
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
        <label class="interruptor"><span class="interruptor__texto"><b>Solo se pide en ciertas horas</b><small>Ej. desayunos de 6:00 a 11:00 a.m. Fuera de esa hora se ven en la página pero no se pueden pedir.</small></span>
          <input type="checkbox" data-cat-horario="${esc(path)}" ${s.horario ? "checked" : ""}></label>
        ${s.horario ? `
          <div class="fila2">
            <label class="campo"><span class="campo__label">Desde</span><input type="time" data-hora="${esc(path)}.horario.desde" value="${esc(s.horario.desde || "")}"></label>
            <label class="campo"><span class="campo__label">Hasta</span><input type="time" data-hora="${esc(path)}.horario.hasta" value="${esc(s.horario.hasta || "")}"></label>
          </div>
          <div class="campo"><span class="campo__label">Qué días</span>
            <div class="marcas">${ORDEN_DIAS.map(d => `<label class="marca marca--dia"><input type="checkbox" data-cat-dia="${esc(path)}" value="${d}" ${!s.horario.dias?.length || s.horario.dias.includes(d) ? "checked" : ""}><span>${SS.DIAS_CORTOS[d]}</span></label>`).join("")}</div>
            <span class="ayuda">Para que solo se pida el fin de semana, deja marcados Sáb y Dom.</span>
          </div>` : ""}
      </div>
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
        ${interruptoresHay(path)}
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

  /* ---------- Aviso (plato del día, promoción) ---------- */
  function hojaAnuncio(path) {
    const a = obtener(path);
    const nombres = [];
    data.menu.forEach(s => s.grupos.forEach(g => g.platos.forEach(p => { if (p.nombre) nombres.push(p.nombre); })));
    const hoy = SS.hoy();
    return {
      titulo: a.titulo || "Nuevo aviso",
      html: `
      <div class="bloque aviso-previa">
        <span class="campo__label">Así se ve en la página</span>
        <div id="avisoPrevia">${previaAviso(a)}</div>
      </div>
      <div class="bloque">
        ${campo("Título", path + ".titulo", "texto", { ph: "Ej. Plato del día", lista: "titulosAviso", max: 40 })}
        <div class="etiq etiq--chicas">${TITULOS_AVISO.map(t => `<button type="button" class="chip ${a.titulo === t ? "chip--on" : ""}" data-act="avisoTitulo" data-valor="${esc(t)}">${esc(t)}</button>`).join("")}</div>
        ${campo("Texto", path + ".texto", "area", { filas: 2, ph: "Ej. Sancocho de gallina con arroz y aguacate" })}
        <label class="campo"><span class="campo__label">Al tocarlo, abrir este plato (opcional)</span>
          <select data-bind="${esc(path)}.plato" data-tipo="texto"><option value="">— Ninguno —</option>${nombres.map(n => `<option ${a.plato === n ? "selected" : ""}>${esc(n)}</option>`).join("")}</select>
          <span class="ayuda">Así el cliente lo puede pedir de una vez. Si el plato tiene foto y precio, salen solos.</span></label>
        ${sedes().length > 1 ? `<label class="campo"><span class="campo__label">¿En qué sede?</span>
          <select data-bind="${esc(path)}.sede" data-tipo="texto"><option value="">Todas las sedes</option>${sedes().map(x => `<option value="${esc(x.id)}" ${a.sede === x.id ? "selected" : ""}>Solo ${esc(x.nombre)}</option>`).join("")}</select></label>` : ""}
        ${campo("Precio especial (opcional)", path + ".precio", "dinero", { ph: "Ej. 18.000", ayuda: "Si lo dejas vacío y escogiste un plato, se muestra el precio del plato." })}
      </div>
      <div class="bloque">
        <h3>Diseño</h3>
        <span class="campo__label">Color</span>
        <div class="estilos">${SS.ESTILOS_AVISO.map(x => `<button type="button" class="estilo estilo--${x.id} ${(a.estilo || "vino") === x.id ? "estilo--on" : ""}" data-act="avisoEstilo" data-valor="${x.id}"><span class="promo promo--${x.id}" aria-hidden="true"></span>${esc(x.texto)}</button>`).join("")}</div>
        <span class="campo__label" style="margin-top:14px">Dibujo</span>
        <div class="emojis">
          <button type="button" class="emoji ${a.emoji ? "" : "emoji--on"}" data-act="avisoEmoji" data-valor=""><span style="font-size:.75rem;font-weight:700">Sin</span></button>
          ${SS.EMOJIS.map(e => `<button type="button" class="emoji ${a.emoji === e ? "emoji--on" : ""}" data-act="avisoEmoji" data-valor="${e}"><span>${e}</span></button>`).join("")}</div>
        <span class="campo__label" style="margin-top:14px">Foto propia (opcional)</span>
        <div class="portada--chica">${portada(path + ".foto", "platos", a.titulo || "aviso")}</div>
        ${a.foto ? `<button type="button" class="boton boton--suave boton--chico" data-act="avisoSinFoto">Quitar foto propia</button>` : `<span class="ayuda">Si no subes una, se usa la del plato escogido.</span>`}
      </div>
      <div class="bloque">
        <h3>¿Cuándo se ve? <small>Déjalo vacío para que se vea siempre</small></h3>
        <div class="fila2">
          <label class="campo"><span class="campo__label">Desde</span><input type="date" data-bind="${esc(path)}.desde" data-tipo="texto" value="${esc(a.desde || "")}"></label>
          <label class="campo"><span class="campo__label">Hasta</span><input type="date" data-bind="${esc(path)}.hasta" data-tipo="texto" value="${esc(a.hasta || "")}"></label>
        </div>
        <div class="acciones-fila">
          <button type="button" class="boton boton--suave boton--chico" data-act="avisoFechas" data-rango="hoy">Solo hoy</button>
          <button type="button" class="boton boton--suave boton--chico" data-act="avisoFechas" data-rango="semana">Esta semana</button>
          <button type="button" class="boton boton--suave boton--chico" data-act="avisoFechas" data-rango="siempre">Siempre</button>
        </div>
        ${a.hasta && a.hasta < hoy ? `<p class="ayuda ayuda--alerta">Este aviso ya pasó (terminó el ${fechaCorta(a.hasta)}): no se ve en la página.</p>` : ""}
      </div>
      <div class="bloque">${interruptor("Mostrar en la página", "Apágalo para esconderlo sin borrarlo.", path + ".visible", true)}</div>
      <div class="bloque bloque--peligro"><button type="button" class="boton boton--peligro boton--grande" data-act="borrarActual" data-que="este aviso">Eliminar aviso</button></div>
      <datalist id="titulosAviso">${TITULOS_AVISO.map(e => `<option value="${esc(e)}">`).join("")}</datalist>`
    };
  }

  /* ---------- Promociones ---------- */
  function estadoPromoPanel(pr) {
    const e = SS.estadoPromo(pr, pr?.sede || null);
    if (!e) return pr?.visible === false ? ["Pausada", "oculto"] : ["Falta el valor", "oculto"];
    return { activa: ["Activa ahora", "activo"], "mas-tarde": [e.texto, "activo"], "termino-hoy": ["Terminó por hoy", "activo"],
      "otro-dia": [e.texto, "activo"], programada: [e.texto, "oculto"], vencida: [e.texto, "oculto"] }[e.estado] || ["", "oculto"];
  }
  function resumenPromo(p) {
    const pr = p.promo;
    const precio = pr.tipo === "2x1" ? "Pide 2 y paga 1" : p.precio != null ? `${pesos(p.precio)} → ${pesos(SS.precioPromo(p.precio, pr))}` : SS.selloPromo(pr);
    const cuando = SS.textoPromo(pr);
    const sede = pr.sede ? sedes().find(x => x.id === pr.sede)?.nombre : "";
    return [precio, cuando || "Todos los días", sede && "Solo " + sede].filter(Boolean).join(" · ");
  }
  function bloquePromo(path) {
    const p = obtener(path), pr = p.promo;
    if (!pr) return `<div class="bloque" id="bloquePromo">
        <h3>Promoción <small>Descuento o 2x1, por días y horas</small></h3>
        <button type="button" class="boton boton--agregar" data-act="promoNueva" data-path="${esc(path)}">🔥 Poner en promoción</button></div>`;
    const pp = path + ".promo";
    const tipos = [["porcentaje", "% menos"], ["pesos", "$ menos"], ["2x1", "2x1"]];
    return `<div class="bloque bloque--promo" id="bloquePromo">
      <h3>🔥 Promoción</h3>
      <div class="segmento">${tipos.map(([k, t]) => `<button type="button" class="${pr.tipo === k ? "activo" : ""}" data-act="promoTipo" data-path="${esc(pp)}" data-valor="${k}">${t}</button>`).join("")}</div>
      ${pr.tipo === "porcentaje" ? `<label class="campo"><span class="campo__label">¿Cuánto descuento?</span><span class="porcentaje"><input data-bind="${esc(pp)}.valor" data-tipo="dinero" inputmode="numeric" maxlength="2" value="${esc(pr.valor ?? "")}" placeholder="20"><b>%</b></span></label>
        <div class="etiq etiq--chicas">${[10, 15, 20, 25, 30, 50].map(n => `<button type="button" class="chip ${pr.valor === n ? "chip--on" : ""}" data-act="promoValor" data-path="${esc(pp)}" data-valor="${n}">${n}%</button>`).join("")}</div>`
      : pr.tipo === "pesos" ? campo("¿Cuántos pesos menos?", pp + ".valor", "dinero", { ph: "Ej. 3.000" })
      : `<p class="ayuda">El cliente pide 2 y paga 1. En el pedido se cobra solo: 2 → paga 1, 3 → paga 2, 4 → paga 2.</p>`}
      <p class="promo-resultado" id="promoResultado">${resultadoPromo(p)}</p>
      <h3 style="margin-top:18px">¿Cuándo aplica?</h3>
      <div class="opciones-promo">${[["siempre", "Siempre"], ["hoy", "Solo hoy"], ["hasta", "Hasta una fecha"], ["dias", "Ciertos días de la semana"]].map(([k, t]) =>
        `<button type="button" class="chip ${modoCuando(pr) === k ? "chip--on" : ""}" data-act="promoCuando" data-path="${esc(pp)}" data-valor="${k}" aria-pressed="${modoCuando(pr) === k}">${t}</button>`).join("")}</div>
      ${subCuando(pp, pr)}
      <h3 style="margin-top:18px">¿A qué hora?</h3>
      <div class="opciones-promo">
        <button type="button" class="chip ${pr.hDesde ? "" : "chip--on"}" data-act="promoHoras" data-path="${esc(pp)}" data-valor="todo" aria-pressed="${!pr.hDesde}">Todo el día</button>
        <button type="button" class="chip ${pr.hDesde ? "chip--on" : ""}" data-act="promoHoras" data-path="${esc(pp)}" data-valor="horas" aria-pressed="${!!pr.hDesde}">Solo unas horas</button>
      </div>
      ${pr.hDesde ? `<div class="fila2 promo-sub">
        <label class="campo"><span class="campo__label">Desde las</span><input type="time" data-bind="${esc(pp)}.hDesde" data-tipo="texto" value="${esc(pr.hDesde || "")}"></label>
        <label class="campo"><span class="campo__label">Hasta las</span><input type="time" data-bind="${esc(pp)}.hHasta" data-tipo="texto" value="${esc(pr.hHasta || "")}"></label>
      </div>` : ""}
      ${sedes().length > 1 ? `<label class="campo" style="margin-top:12px"><span class="campo__label">¿En qué sede?</span>
        <select data-bind="${esc(pp)}.sede" data-tipo="texto"><option value="">Todas las sedes</option>${sedes().map(x => `<option value="${esc(x.id)}" ${pr.sede === x.id ? "selected" : ""}>Solo ${esc(x.nombre)}</option>`).join("")}</select></label>` : ""}
      <p class="promo-estado" id="promoEstado">${esc(estadoPromoPanel(pr)[0])}</p>
      ${interruptor("Promoción encendida", "Apágala para pausarla sin borrarla.", pp + ".visible", true)}
      <div class="acciones-fila">
        <button type="button" class="boton boton--suave boton--chico" data-act="promoAviso" data-path="${esc(path)}">📣 Anunciarla arriba del menú</button>
        <button type="button" class="boton boton--peligro boton--chico" data-act="promoQuitar" data-path="${esc(path)}">Quitar promoción</button>
      </div>
    </div>`;
  }
  /* Qué opción de fechas está escogida ("Escoger fechas" se recuerda aunque coincida con otra) */
  const fechasPropias = new Set();
  function rangoPromo(k) {
    const hoy = SS.hoy(), dia = SS.ahora().dia;
    const mas = n => new Date(Date.parse(hoy + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
    if (k === "hoy") return [hoy, hoy];
    if (k === "semana") return [hoy, mas(dia === 0 ? 0 : 7 - dia)];
    if (k === "mes") { const [y, m] = hoy.split("-").map(Number); return [hoy, new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)]; }
    return [undefined, undefined];
  }
  function modoCuando(pr) {
    if (pr.dias) return "dias";
    if (!pr.hasta) return "siempre";
    if (pr.desde === pr.hasta && pr.hasta === SS.hoy()) return "hoy";
    return "hasta";
  }
  /* Esta semana / Este mes / Escoger ("Escoger" se recuerda aunque coincida) */
  function modoHasta(pp, pr) {
    if (fechasPropias.has(pp)) return "fechas";
    for (const k of ["semana", "mes"]) if (pr.hasta === rangoPromo(k)[1]) return k;
    return "fechas";
  }
  const inputsFechas = (pp, pr, conDesde) => `<div class="fila2">
      ${conDesde ? `<label class="campo"><span class="campo__label">Desde</span><input type="date" data-bind="${esc(pp)}.desde" data-tipo="texto" value="${esc(pr.desde || "")}"></label>` : ""}
      <label class="campo"><span class="campo__label">Hasta</span><input type="date" data-bind="${esc(pp)}.hasta" data-tipo="texto" value="${esc(pr.hasta || "")}"></label></div>`;
  function subCuando(pp, pr) {
    const m = modoCuando(pr);
    const boton = (act, k, t, on) => `<button type="button" class="chip chip--chica ${on ? "chip--on" : ""}" data-act="${act}" data-path="${esc(pp)}" data-valor="${k}" aria-pressed="${on}">${t}</button>`;
    if (m === "siempre") return `<p class="ayuda promo-sub">Todos los días, sin fecha de fin.</p>`;
    if (m === "hoy") return `<p class="ayuda promo-sub">Solo el ${fechaCorta(SS.hoy())}. Mañana se apaga sola.</p>`;
    if (m === "hasta") {
      const h = modoHasta(pp, pr);
      return `<div class="promo-sub"><div class="opciones-promo">${boton("promoHasta", "semana", "Esta semana", h === "semana")}${boton("promoHasta", "mes", "Este mes", h === "mes")}${boton("promoHasta", "fechas", "Escoger fechas", h === "fechas")}</div>
        ${h === "fechas" ? inputsFechas(pp, pr, true) : ""}
        <p class="ayuda">${pr.desde && pr.desde > SS.hoy() ? `Del ${fechaCorta(pr.desde)} al ${fechaCorta(pr.hasta)}.` : `Todos los días hasta el ${fechaCorta(pr.hasta)}.`}</p></div>`;
    }
    return `<div class="promo-sub"><span class="ayuda">Toca los días en que aplica (ej. todos los martes):</span>
      <div class="marcas">${ORDEN_DIAS.map(d => `<label class="marca marca--dia"><input type="checkbox" data-promo-dia="${esc(pp)}" value="${d}" ${pr.dias.includes(d) ? "checked" : ""}><span>${SS.DIAS_CORTOS[d]}</span></label>`).join("")}</div>
      <span class="campo__label" style="display:block;margin-top:14px">¿Hasta cuándo?</span>
      <div class="opciones-promo">${boton("promoDiasFin", "siempre", "Siempre", !pr.hasta)}${boton("promoDiasFin", "fecha", "Hasta una fecha", !!pr.hasta)}</div>
      ${pr.hasta ? inputsFechas(pp, pr, false) : ""}</div>`;
  }

  function resultadoPromo(p) {
    const pr = p.promo; if (!pr) return "";
    if (pr.tipo === "2x1") return p.precio != null ? `2 platos por <b>${pesos(p.precio)}</b> (antes ${pesos(p.precio * 2)})` : "";
    if (!(pr.valor > 0)) return "Escribe el descuento.";
    if (p.precio == null) return `Descuento de ${esc(SS.selloPromo(pr))} sobre el precio que escoja el cliente.`;
    return `Antes <s>${pesos(p.precio)}</s> → ahora <b>${pesos(SS.precioPromo(p.precio, pr))}</b>${(p.opciones || []).length ? " (también según lo que escoja)" : ""}`;
  }

  function previaAviso(a) {
    let p = null;
    if (a.plato) data.menu.forEach(s => s.grupos.forEach(g => g.platos.forEach(x => { if (!p && x.nombre === a.plato) p = x; })));
    const f = a.foto || p?.foto;
    const sede = a.sede ? sedes().find(x => x.id === a.sede)?.nombre : "";
    return SS.avisoHTML({ ...a, titulo: a.titulo || "Título", texto: a.texto || "Escribe el texto del aviso" }, {
      esc, pesos: n => "$" + Number(n).toLocaleString("es-CO"),
      foto: f ? srcFoto("platos", f) : "", precio: a.precio ?? p?.precio ?? null, sede, accion: p ? 'tabindex="-1"' : ""
    });
  }

  /* ---------- Cambiar precios de varios platos ---------- */
  let bloque = { cat: "todas", dir: "subir", tipo: "pesos", valor: 0, redondeo: 500 };
  function preciosAfectados() {
    const r = [];
    const nuevo = antes => {
      const v = Number(bloque.valor) || 0, signo = bloque.dir === "subir" ? 1 : -1;
      let n = bloque.tipo === "pesos" ? antes + signo * v : antes * (1 + signo * v / 100);
      if (bloque.tipo !== "pesos") n = Math.round(n / bloque.redondeo) * bloque.redondeo;
      return Math.max(0, Math.round(n));
    };
    const listas = new Set();
    if (bloque.cat !== "bebidas") {
      data.menu.forEach((s, si) => {
        if (bloque.cat !== "todas" && Number(bloque.cat) !== si) return;
        s.grupos.forEach(g => g.platos.forEach(p => {
          if (p.precio != null) r.push({ texto: p.nombre, antes: p.precio, despues: nuevo(p.precio), poner: n => { p.precio = n; } });
          (p.opciones || []).forEach(id => {
            const o = opcionReal(id);
            if (!o || listas.has(id)) return;
            listas.add(id);
            (o.valores || []).forEach(v => { if (v.precio != null) r.push({ texto: `${o.nombre}: ${v.nombre}`, antes: v.precio, despues: nuevo(v.precio), poner: n => { v.precio = n; } }); });
          });
        }));
      });
    }
    if (bloque.cat === "todas" || bloque.cat === "bebidas") {
      data.bebidas.forEach(g => {
        if (g.precio != null) r.push({ texto: `${g.titulo} (cada una)`, antes: g.precio, despues: nuevo(g.precio), poner: n => { g.precio = n; } });
        g.items.forEach(b => { if (b.precio != null) r.push({ texto: b.nombre, antes: b.precio, despues: nuevo(b.precio), poner: n => { b.precio = n; } }); });
      });
    }
    return r;
  }
  function previaPrecios() {
    const r = preciosAfectados();
    if (!(Number(bloque.valor) > 0)) return `<p class="ayuda">Escribe cuánto quieres ${bloque.dir} para ver cómo quedan los precios.</p>`;
    const malos = r.filter(x => !(x.despues > 0));
    return `<p class="campo__label">Así quedan (${r.length} precios)</p>
      <ul class="cambios">${r.map(x => `<li><span>${esc(x.texto)}</span><s>${pesos(x.antes)}</s><b>${pesos(x.despues)}</b></li>`).join("")}</ul>
      ${malos.length ? `<p class="ayuda ayuda--alerta">${malos.length} precio(s) quedarían en cero. Baja menos.</p>` : ""}`;
  }
  function hojaPrecios() {
    return {
      titulo: "Cambiar precios",
      html: `
      <div class="bloque">
        <p class="ayuda">Sube o baja varios precios a la vez. Antes de aplicar ves cómo queda cada uno, y después igual tienes que tocar “Publicar”.</p>
        <label class="campo"><span class="campo__label">¿Qué precios?</span>
          <select data-bloque="cat">
            <option value="todas" ${bloque.cat === "todas" ? "selected" : ""}>Todo el menú (platos y bebidas)</option>
            ${data.menu.map((s, si) => `<option value="${si}" ${bloque.cat === String(si) ? "selected" : ""}>${esc(s.titulo)}</option>`).join("")}
            <option value="bebidas" ${bloque.cat === "bebidas" ? "selected" : ""}>Bebidas</option>
          </select></label>
        <div class="escoge">
          <label class="escoge__op"><input type="radio" name="dir" data-bloque="dir" value="subir" ${bloque.dir === "subir" ? "checked" : ""}><span><b>Subir</b></span></label>
          <label class="escoge__op"><input type="radio" name="dir" data-bloque="dir" value="bajar" ${bloque.dir === "bajar" ? "checked" : ""}><span><b>Bajar</b></span></label>
        </div>
        <div class="fila2">
          <label class="campo"><span class="campo__label">¿Cuánto?</span><input data-bloque="valor" inputmode="numeric" value="${bloque.valor ? esc(Number(bloque.valor).toLocaleString("es-CO")) : ""}" placeholder="Ej. 2.000"></label>
          <label class="campo"><span class="campo__label">En</span>
            <select data-bloque="tipo"><option value="pesos" ${bloque.tipo === "pesos" ? "selected" : ""}>Pesos ($)</option><option value="porc" ${bloque.tipo === "porc" ? "selected" : ""}>Porcentaje (%)</option></select></label>
        </div>
        ${bloque.tipo === "porc" ? `<label class="campo"><span class="campo__label">Redondear a</span>
          <select data-bloque="redondeo">${[100, 500, 1000].map(n => `<option value="${n}" ${bloque.redondeo === n ? "selected" : ""}>${pesos(n)}</option>`).join("")}</select></label>` : ""}
      </div>
      <div class="bloque" id="previaPrecios">${previaPrecios()}</div>
      <div class="bloque"><button type="button" class="boton boton--primario boton--grande" data-act="aplicarPrecios">Aplicar estos precios</button></div>`
    };
  }

  /* ---------- Historial de cambios ---------- */
  let historial = null;
  async function cargarHistorial() {
    historial = { cargando: true };
    if (local) { historial = { error: "En el modo de prueba no hay historial." }; }
    else {
      try {
        const l = await gh(`/commits?path=${encodeURIComponent(RUTA_JSON)}&sha=${REPO.branch}&per_page=40`);
        historial = { lista: l.map(c => ({ sha: c.sha, msg: c.commit.message.split("\n")[0], fecha: c.commit.author?.date || c.commit.committer?.date })) };
      } catch (e) { historial = { error: e.message }; }
    }
    if (hoja?.tipo === "historial") renderHoja();
  }
  function hojaHistorial() {
    if (!historial) cargarHistorial();
    const h = historial || { cargando: true };
    return {
      titulo: "Historial de cambios",
      html: `
      <div class="bloque">
        <p class="ayuda">Cada vez que alguien publica queda guardado aquí. Si algo salió mal, toca <b>Volver a esta</b> en una versión anterior: se carga como borrador, la revisas y la publicas.</p>
      </div>
      ${h.cargando ? `<p class="vacio">Cargando…</p>` : h.error ? `<p class="vacio">${esc(h.error)}</p>` : `
      <div class="bloque versiones">${h.lista.map((v, i) => `
        <div class="version ${i === 0 ? "version--actual" : ""}">
          <div class="version__texto"><b>${esc(v.msg)}</b><small>${esc(fechaHora(v.fecha))}${i === 0 ? " · <em>Es la que se ve ahora</em>" : ""}</small></div>
          <div class="version__acciones">
            <button type="button" class="boton boton--suave boton--chico" data-act="verVersion" data-sha="${esc(v.sha)}">Ver</button>
            ${i ? `<button type="button" class="boton boton--suave boton--chico" data-act="volverVersion" data-sha="${esc(v.sha)}" data-fecha="${esc(fechaHora(v.fecha))}">Volver a esta</button>` : ""}
          </div>
        </div>`).join("")}</div>`}`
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

  const HOJAS = { anuncio: hojaAnuncio, precios: hojaPrecios, historial: hojaHistorial, plato: hojaPlato, lista: hojaLista, elegirLista: hojaElegirLista, categoria: hojaCategoria, grupoBebida: hojaGrupoBebida, bebida: hojaBebida, hotel: hojaHotel, personaNueva: hojaPersonaNueva, miClave: hojaMiClave, claveGithub: hojaClaveGithub };

  function abrirHoja(tipo, path, sub = false) {
    hoja = { tipo, path, atras: sub ? hoja : null };
    renderHoja();
    const dlg = $("#hoja");
    if (!dlg.open) dlg.showModal();
    document.body.classList.add("con-hoja");
    $("#hojaCuerpo").scrollTop = 0;
    $("#hojaListo").textContent = ["personaNueva", "miClave", "claveGithub", "historial", "precios"].includes(tipo) ? "Cerrar" : "Listo";
    if (tipo === "historial") { historial = null; renderHoja(); }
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
    if (hoja && ["plato", "bebida", "hotel", "anuncio"].includes(hoja.tipo)) {
      const it = obtener(hoja.path);
      const vacio = hoja.tipo === "anuncio" ? !String(it?.titulo || "").trim() && !String(it?.texto || "").trim() : !String(it?.nombre || "").trim();
      if (it && vacio) { const { arr, i } = padre(hoja.path); obtener(arr).splice(i, 1); }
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
    sede: () => ({ id: "sede-" + Date.now().toString(36), nombre: "", direccion: "", telefono: "", whatsapp: "", mapa: "", horas: structuredClone(sedes()[0]?.horas || { semana: [null, null, null, null, null, null, null], festivos: null }) }),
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
        const it = obtener(path), sid = b.dataset.sede;
        cambiarAgotado(it, sid, !SS.agotadoEn(it, sid));
        break;
      }
      case "todoHay": {
        const sid = b.dataset.sede;
        if (!confirm(`¿Poner todo como disponible otra vez en ${corto(sedes().find(x => x.id === sid)?.nombre)}?`)) return;
        data.menu.forEach(s => s.grupos.forEach(g => g.platos.forEach(p => cambiarAgotado(p, sid, false))));
        data.bebidas.forEach(g => g.items.forEach(x => cambiarAgotado(x, sid, false)));
        break;
      }
      case "copiarHorario": {
        const desde = sedes()[i];
        if (!confirm(`¿Poner el horario de ${desde.nombre} en las demás sedes?`)) return;
        sedes().forEach((x, k) => { if (k !== i) x.horas = structuredClone(desde.horas); });
        aviso("Horario copiado.", "ok");
        break;
      }
      case "nuevoAnuncio": {
        (data.anuncios ||= []).push({ titulo: "Plato del día", texto: "", desde: SS.hoy(), hasta: SS.hoy() });
        marcarCambio(); abrirHoja("anuncio", `anuncios.${data.anuncios.length - 1}`);
        setTimeout(() => $('#hojaCuerpo textarea')?.focus(), 50);
        return;
      }
      case "ponerEtiqueta": poner(path, b.dataset.valor || undefined); break;
      case "nuevaEtiqueta": {
        const t = (prompt("Escribe la etiqueta nueva (máximo 22 letras). Ej. Receta de la abuela") || "").trim().slice(0, 22);
        if (!t) return;
        const c = catalogo();
        if (!todasEtiquetas().some(x => x.toLowerCase() === t.toLowerCase())) (c.etiquetas ||= []).push(t);
        poner(path, todasEtiquetas().find(x => x.toLowerCase() === t.toLowerCase()) || t);
        break;
      }
      case "quitarEtiqueta": {
        const c = catalogo();
        c.etiquetas = (c.etiquetas || []).filter(x => x !== b.dataset.valor);
        if (!c.etiquetas.length) delete c.etiquetas;
        if (!Object.keys(c).length) delete data.catalogos;
        break;
      }
      case "crearIcono": {
        const caja = b.closest(".crear-icono");
        const texto = $("#iconoTexto", caja).value.trim().slice(0, 24);
        const emoji = $("input[name=emojiIcono]:checked", caja)?.value || "•";
        if (!texto) { $("#iconoTexto", caja).focus(); return; }
        const ya = todosIconos().find(x => x.texto.toLowerCase() === texto.toLowerCase());
        let id = ya?.id;
        if (!ya) {
          id = slug(texto) || "icono"; let k = 2; while (todosIconos().some(x => x.id === id)) id = slug(texto) + "-" + k++;
          (catalogo().iconos ||= []).push({ id, emoji, texto });
        }
        const p = obtener(path); p.iconos = [...new Set([...(p.iconos || []), id])];
        break;
      }
      case "quitarIcono": {
        const id = b.dataset.valor, n = usosIcono(id);
        const ic = todosIconos().find(x => x.id === id);
        if (!confirm(`¿Borrar el ícono “${ic?.texto || id}”?${n ? `\nSe quita de ${n} plato${n === 1 ? "" : "s"}.` : ""}`)) return;
        const c = catalogo();
        c.iconos = (c.iconos || []).filter(x => x.id !== id); if (!c.iconos.length) delete c.iconos;
        if (!Object.keys(c).length) delete data.catalogos;
        data.menu.forEach(s => s.grupos.forEach(g => g.platos.forEach(p => {
          if (p.iconos?.includes(id)) { p.iconos = p.iconos.filter(x => x !== id); if (!p.iconos.length) delete p.iconos; }
        })));
        break;
      }
      case "avisoTitulo": poner(hoja.path + ".titulo", b.dataset.valor); break;
      case "avisoSinFoto": poner(hoja.path + ".foto", undefined); break;
      case "promoNueva": obtener(path).promo = { tipo: "porcentaje", valor: 20, desde: SS.hoy() }; break;
      case "promoTipo": {
        const pr = obtener(path);
        if (pr.tipo !== b.dataset.valor) { pr.tipo = b.dataset.valor; if (pr.tipo === "2x1") delete pr.valor; else pr.valor = pr.tipo === "porcentaje" ? 20 : 2000; }
        break;
      }
      case "promoValor": obtener(path).valor = Number(b.dataset.valor); break;
      case "promoCuando": {
        const pr = obtener(path), hoy = SS.hoy();
        fechasPropias.delete(path);
        delete pr.dias;
        if (b.dataset.valor === "siempre") { delete pr.desde; delete pr.hasta; }
        else if (b.dataset.valor === "hoy") { pr.desde = hoy; pr.hasta = hoy; }
        else if (b.dataset.valor === "hasta") { [pr.desde, pr.hasta] = rangoPromo("semana"); if (pr.hasta === hoy) [pr.desde, pr.hasta] = rangoPromo("mes"); }
        else { pr.dias = [SS.ahora().dia]; delete pr.hasta; pr.desde = hoy; }
        break;
      }
      case "promoHasta": {
        const pr = obtener(path);
        if (b.dataset.valor === "fechas") fechasPropias.add(path);
        else { fechasPropias.delete(path); [pr.desde, pr.hasta] = rangoPromo(b.dataset.valor); }
        break;
      }
      case "promoDiasFin": {
        const pr = obtener(path);
        if (b.dataset.valor === "siempre") delete pr.hasta; else pr.hasta ||= rangoPromo("mes")[1];
        break;
      }
      case "promoHoras": {
        const pr = obtener(path);
        if (b.dataset.valor === "todo") { delete pr.hDesde; delete pr.hHasta; } else { pr.hDesde ||= "15:00"; pr.hHasta ||= "17:00"; }
        break;
      }
      case "promoQuitar": {
        if (!confirm("¿Quitar la promoción de este plato?")) return;
        delete obtener(path).promo; break;
      }
      case "promoAviso": {
        const p = obtener(path), pr = p.promo;
        const texto = pr.tipo === "2x1" ? `2x1 en ${p.nombre}` : `${p.nombre} con ${SS.selloPromo(pr)}`;
        const quien = SS.textoPromo({ ...pr, hasta: undefined });
        (data.anuncios ||= []).push({ titulo: "Promoción", texto: quien ? `${texto} · ${quien}` : texto, plato: p.nombre, estilo: "rojo", emoji: "🔥",
          desde: pr.desde || SS.hoy(), hasta: pr.hasta, sede: pr.sede });
        marcarCambio(); abrirHoja("anuncio", `anuncios.${data.anuncios.length - 1}`, true);
        return;
      }
      case "avisoEstilo": poner(hoja.path + ".estilo", b.dataset.valor === "vino" ? undefined : b.dataset.valor); break;
      case "avisoEmoji": poner(hoja.path + ".emoji", b.dataset.valor || undefined); break;
      case "avisoFechas": {
        const a = obtener(hoja.path), hoy = SS.hoy();
        if (b.dataset.rango === "hoy") { a.desde = hoy; a.hasta = hoy; }
        else if (b.dataset.rango === "semana") {
          const dia = SS.ahora().dia, faltan = dia === 0 ? 0 : 7 - dia;
          a.desde = hoy; a.hasta = new Date(Date.parse(hoy + "T12:00:00Z") + faltan * 864e5).toISOString().slice(0, 10);
        } else { delete a.desde; delete a.hasta; }
        break;
      }
      case "aplicarPrecios": {
        const r = preciosAfectados();
        if (!(Number(bloque.valor) > 0) || !r.length) { aviso("Escribe cuánto quieres cambiar.", "error"); return; }
        if (r.some(x => !(x.despues > 0))) { aviso("Algunos precios quedarían en cero. Baja menos.", "error"); return; }
        if (!confirm(`¿Cambiar ${r.length} precios?`)) return;
        r.forEach(x => x.poner(x.despues));
        bloque.valor = 0;
        marcarCambio(); cerrarHoja();
        aviso(`${r.length} precios cambiados. Revisa y toca “Publicar”.`, "ok", 5000);
        return;
      }
      case "verVersion": {
        const w = window.open("about:blank", "_blank");
        try {
          const f = await gh(`${rutaApi(RUTA_JSON)}?ref=${b.dataset.sha}`);
          localStorage.setItem(CLAVE_BORRADOR, dec.decode(deB64(f.content)));
          if (w) w.location.href = "../?vista=borrador"; else location.href = "../?vista=borrador";
        } catch (e) { w?.close(); aviso(e.message, "error"); }
        return;
      }
      case "volverVersion": {
        if (!confirm(`¿Volver a la versión de ${b.dataset.fecha}?\n\nSe carga como borrador: la revisas y tocas “Publicar” para que quede en la página.${sucio ? "\n\nOjo: se pierden los cambios que no has publicado." : ""}`)) return;
        try {
          const f = await gh(`${rutaApi(RUTA_JSON)}?ref=${b.dataset.sha}`);
          data = JSON.parse(dec.decode(deB64(f.content)));
          prepararDatos();
          hoja = null; cerrarHoja();
          marcarCambio(true); irA("platos");
          aviso("Versión cargada. Revísala y toca “Publicar”.", "ok", 6000);
        } catch (e) { aviso(e.message, "error"); }
        return;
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
        if (el.matches('[data-bloque="valor"]')) {
          bloque.valor = Number(el.value.replace(/\D/g, "")) || 0;
          $("#previaPrecios").innerHTML = previaPrecios(); return;
        }
        if (el.matches("[data-monto]")) {
          const vp = el.dataset.monto; const v = obtener(vp);
          const n = Number(el.value.replace(/\D/g, "")) || 0;
          if (v.precio != null) v.precio = n; else v.extra = n;
          marcarCambio();
          if (hoja?.tipo === "lista") { const vp = $("#vistaPrevia"); if (vp) vp.innerHTML = vistaPrevia(obtener(`opcionesComunes.${hoja.path}`)); }
          return;
        }
        if (!el.matches("[data-bind]")) return;
        const nombreAntes = /^menu\.\d+\.grupos\.\d+\.platos\.\d+\.nombre$/.test(el.dataset.bind) ? obtener(el.dataset.bind) : null;
        poner(el.dataset.bind, leerControl(el));
        if (nombreAntes) (data.anuncios || []).forEach(a => { if (a.plato === nombreAntes) a.plato = obtener(el.dataset.bind) || ""; });
        marcarCambio();
        if (hoja?.tipo === "lista") { const vp = $("#vistaPrevia"); if (vp) vp.innerHTML = vistaPrevia(obtener(`opcionesComunes.${hoja.path}`)); }
        if (hoja?.tipo === "anuncio") { const vp = $("#avisoPrevia"); if (vp) vp.innerHTML = previaAviso(obtener(hoja.path)); }
        if (hoja?.tipo === "plato" && $("#promoResultado")) {
          const p = obtener(hoja.path);
          $("#promoResultado").innerHTML = resultadoPromo(p);
          if (p.promo) $("#promoEstado").textContent = estadoPromoPanel(p.promo)[0];
        }
        if (el.dataset.bind.endsWith(".nombre") && hoja && hoja.tipo !== "lista" && el.closest("#hojaCuerpo")) {
          const n = el.value.trim(); if (n && !el.closest(".opcion")) $("#hojaTitulo").textContent = n;
        }
      });
      z.addEventListener("change", e => {
        const el = e.target;
        if (el.matches("[data-subir]")) { subirFotos(el); return; }
        if (el.matches("[data-hay]")) {
          cambiarAgotado(obtener(el.dataset.hay), el.dataset.sede, !el.checked);
          marcarCambio(); return;
        }
        if (el.matches("[data-icono]")) {
          const sel = $$(`[data-icono]`, el.closest(".marcas")).filter(x => x.checked).map(x => x.value);
          poner(el.dataset.icono + ".iconos", sel.length ? sel : undefined);
          marcarCambio(); return;
        }
        if (el.matches("[data-abre]")) {
          const pth = el.dataset.abre;
          if (el.checked) {
            const sem = obtener(pth.replace(/\.(semana\.\d|festivos)$/, ".semana")) || [];
            const ref = sem.find(Boolean) || { abre: "08:00", cierra: "17:00" };
            poner(pth, { abre: ref.abre, cierra: ref.cierra });
          } else poner(pth, null);
          marcarCambio(); refrescar(); return;
        }
        if (el.matches("[data-cat-horario]")) {
          poner(el.dataset.catHorario + ".horario", el.checked ? { desde: "06:00", hasta: "11:00" } : undefined);
          marcarCambio(); renderHoja(); return;
        }
        if (el.matches("[data-promo-dia]")) {
          const sel = $$(`[data-promo-dia]`, el.closest(".marcas")).filter(x => x.checked).map(x => Number(x.value));
          const pr = obtener(el.dataset.promoDia);
          if (!sel.length) { aviso("Deja al menos un día marcado, o escoge “Siempre”.", "error"); renderHoja(); return; }
          pr.dias = sel.sort((a, b2) => ORDEN_DIAS.indexOf(a) - ORDEN_DIAS.indexOf(b2));
          const e = $("#promoEstado"); if (e) e.textContent = estadoPromoPanel(pr)[0];
          marcarCambio(); return;
        }
        if (el.matches("[data-cat-dia]")) {
          const sel = $$(`[data-cat-dia]`, el.closest(".marcas")).filter(x => x.checked).map(x => Number(x.value));
          const hz = obtener(el.dataset.catDia + ".horario");
          if (sel.length === 7 || !sel.length) delete hz.dias; else hz.dias = sel.sort((a, b2) => ORDEN_DIAS.indexOf(a) - ORDEN_DIAS.indexOf(b2));
          if (!sel.length) { aviso("Deja al menos un día marcado.", "error"); renderHoja(); }
          marcarCambio(); return;
        }
        if (el.matches("[data-hora]")) { poner(el.dataset.hora, el.value || undefined); marcarCambio(); return; }
        if (el.matches("[data-bloque]")) {
          const k = el.dataset.bloque;
          if (k === "valor") return;
          bloque[k] = k === "redondeo" ? Number(el.value) : el.value;
          renderHoja(); return;
        }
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
        if (el.matches?.('[data-monto], [data-tipo=dinero], [data-tipo=precio], [data-bloque="valor"]')) {
          const d = el.value.replace(/\D/g, ""); el.value = d ? Number(d).toLocaleString("es-CO") : "";
        }
      });
      z.addEventListener("error", e => {
        const im = e.target; if (im.tagName !== "IMG") return;
        if (im.dataset.full && !im.src.endsWith(im.dataset.full.replace(/^\.\.\//, ""))) { im.src = im.dataset.full; return; }
        im.classList.add("rota");
      }, true);
      z.addEventListener("submit", e => { if (e.target.dataset.form) { e.preventDefault(); enviarFormulario(e.target); } });
    });

    document.addEventListener("click", e => {
      const t = e.target;
      const v = t.closest("[data-vista]"); if (v) { irA(v.dataset.vista); return; }
      const ab = t.closest("[data-abrir]"); if (ab) { if (hoja && ab.dataset.sub != null) hoja.y = $("#hojaCuerpo").scrollTop; abrirHoja(ab.dataset.abrir, ab.dataset.path, ab.dataset.sub != null);
        if (ab.dataset.irPromo != null) { const bp = $("#bloquePromo"), c = $("#hojaCuerpo"); if (bp) c.scrollTop = bp.offsetTop - 12; }
        return; }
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
      const sp = t.closest("[data-sede-panel]"); if (sp) {
        sedePanel = sp.dataset.sedePanel;
        try { localStorage.setItem("santasazon-panel-sede", sedePanel); } catch { /* */ }
        renderVista(); return;
      }
      const ir = t.closest("[data-ir]"); if (ir) mostrar(ir.dataset.ir);
    });
    $("#hoja").addEventListener("close", alCerrarHoja);
    $("#btnPublicar").addEventListener("click", publicar);
    $("#btnVista").addEventListener("click", () => {
      const limpio = limpiar(structuredClone(data)); podarComunes(limpio);
      try { localStorage.setItem(CLAVE_BORRADOR, JSON.stringify(limpio)); }
      catch { aviso("No se pudo preparar la vista previa.", "error"); return; }
      window.open("../?vista=borrador", "_blank");
    });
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
    d.menu.forEach(sec => sec.grupos.forEach(g => g.platos.forEach(p => {
      const pr = p.promo; if (!pr) return;
      const n = `Promoción de ${p.nombre || "un plato"}`;
      if (pr.tipo === "porcentaje" && !(pr.valor > 0 && pr.valor < 100)) err.push(`${n}: el descuento debe ser entre 1% y 99%.`);
      if (pr.tipo === "pesos" && !(pr.valor > 0)) err.push(`${n}: falta cuántos pesos de descuento.`);
      if (pr.tipo === "pesos" && p.precio != null && pr.valor >= p.precio) err.push(`${n}: el descuento es mayor que el precio.`);
      if (!!pr.hDesde !== !!pr.hHasta) err.push(`${n}: pon las dos horas (de y a) o ninguna.`);
      else if (pr.hDesde && pr.hDesde >= pr.hHasta) err.push(`${n}: la hora de inicio debe ser antes de la hora final.`);
      if (pr.desde && pr.hasta && pr.desde > pr.hasta) err.push(`${n}: la fecha “Hasta” es antes de “Desde”.`);
    })));
    const est = d.negocio.estadisticas || {};
    if (est.umami && !/^[0-9a-f-]{36}$/i.test(est.umami)) err.push("Estadísticas: el código de Umami no está bien copiado (son 36 letras y números con guiones).");
    if (est.enlace && !/^https:\/\//i.test(est.enlace)) err.push("Estadísticas: el enlace debe empezar por https://");
    const ids = new Set();
    (d.negocio.sedes || []).forEach(x => {
      if (ids.has(x.id)) err.push(`Hay dos sedes con el mismo código (${x.id}).`); ids.add(x.id);
      const dias = [...(x.horas?.semana || []).map((v, k) => [SS.DIAS[k], v]), ["Festivos", x.horas?.festivos]];
      dias.forEach(([n, v]) => {
        if (!v) return;
        if (!v.abre || !v.cierra) err.push(`Horario de ${x.nombre}: falta la hora del ${n.toLowerCase()}.`);
        else if (SS.aMin(v.abre) >= SS.aMin(v.cierra)) err.push(`Horario de ${x.nombre}: el ${n.toLowerCase()} cierra antes de abrir.`);
      });
    });
    d.menu.forEach(s => {
      const h = s.horario; if (!h) return;
      if (!h.desde || !h.hasta) err.push(`${s.titulo}: falta la hora de “Solo se pide en ciertas horas”.`);
      else if (SS.aMin(h.desde) >= SS.aMin(h.hasta)) err.push(`${s.titulo}: la hora “Hasta” debe ser después de “Desde”.`);
    });
    const nombres = new Set(); d.menu.forEach(s => s.grupos.forEach(g => g.platos.forEach(p => nombres.add(p.nombre))));
    (d.anuncios || []).forEach(a => {
      if (a.sede && !ids.has(a.sede)) err.push(`Aviso “${a.titulo || a.texto}”: es para una sede que ya no existe. Escoge otra.`);
      if (a.plato && !nombres.has(a.plato)) err.push(`Aviso “${a.titulo || a.texto}”: el plato “${a.plato}” ya no existe. Escoge otro.`);
      if (a.desde && a.hasta && a.desde > a.hasta) err.push(`Aviso “${a.titulo || a.texto}”: la fecha “Hasta” es antes de “Desde”.`);
    });
    (d.hoteles || []).forEach(h => {
      if (h.whatsapp && !wa.test(h.whatsapp)) err.push(`${h.nombre}: el WhatsApp debe ser 57 seguido del número, sin espacios.`);
      if (!url(h.mapa) || !url(h.web)) err.push(`${h.nombre}: los enlaces deben empezar por https://`);
    });
    return err;
  }
  /* Los agotados de días anteriores ya no sirven: se borran al publicar */
  function podarAgotados(d) {
    const hoy = SS.hoy();
    const podar = it => {
      if (!it?.agotadoHoy) return;
      Object.keys(it.agotadoHoy).forEach(k => { if (it.agotadoHoy[k] < hoy) delete it.agotadoHoy[k]; });
      if (!Object.keys(it.agotadoHoy).length) delete it.agotadoHoy;
    };
    d.menu.forEach(s => s.grupos.forEach(g => g.platos.forEach(podar)));
    d.bebidas.forEach(g => g.items.forEach(podar));
  }
  /* Resumen corto de lo que cambió, para el historial (ej. "Precio de Festín Paisa, agotados") */
  function resumenCambios(a, d) {
    if (!a) return "";
    const J = x => JSON.stringify(x ?? null);
    const sinAg = ({ agotadoHoy, disponible, ...r }) => r;
    const sinOp = ({ opciones, ...r }) => r;
    /* Las opciones se comparan ya resueltas (así no cuenta pasar de opción propia a lista) */
    const ops = (x, p) => (p.opciones || []).map(o => typeof o === "string" ? x.opcionesComunes?.[o] : o);
    const platosDe = x => { const m = new Map(); (x.menu || []).forEach(s => (s.grupos || []).forEach(g => (g.platos || []).forEach(p => m.set(p.nombre, p)))); return m; };
    const pa = platosDe(a), pd = platosDe(d);
    const cosas = [], precios = []; let agot = false, opc = false;
    pd.forEach((p, n) => {
      const v = pa.get(n);
      if (!v) { cosas.push(`nuevo plato ${n}`); return; }
      if (J(v.agotadoHoy) !== J(p.agotadoHoy) || v.disponible !== p.disponible) agot = true;
      if (J(ops(a, v)) !== J(ops(d, p))) opc = true;
      if (v.precio !== p.precio) precios.push(n);
      if (J(sinOp(sinAg({ ...v, precio: 0 }))) !== J(sinOp(sinAg({ ...p, precio: 0 })))) cosas.push(n);
    });
    if (precios.length > 2) cosas.unshift(`precios de ${precios.length} platos`);
    else precios.reverse().forEach(n => cosas.unshift(`precio de ${n}`));
    if (opc) cosas.push("opciones para escoger");
    pa.forEach((_, n) => { if (!pd.has(n)) cosas.push(`quitó ${n}`); });
    const bebidas = x => J((x.bebidas || []).map(g => ({ ...g, items: (g.items || []).map(sinAg) })));
    const agBeb = x => J((x.bebidas || []).map(g => (g.items || []).map(b => [b.agotadoHoy, b.disponible])));
    if (agBeb(a) !== agBeb(d)) agot = true;
    if (bebidas(a) !== bebidas(d)) cosas.push("bebidas");
    const cats = x => J((x.menu || []).map(s => ({ ...s, grupos: (s.grupos || []).map(g => ({ ...g, platos: (g.platos || []).map(p => p.nombre) })) })));
    if (cats(a) !== cats(d)) cosas.push("categorías y orden");
    if (J(a.negocio) !== J(d.negocio)) cosas.push("datos del restaurante");
    if (J(a.hoteles) !== J(d.hoteles)) cosas.push("hoteles");
    if (J(a.catalogos || {}) !== J(d.catalogos || {})) cosas.push("etiquetas e íconos");
    const promos = x => J((x.menu || []).flatMap(s => (s.grupos || []).flatMap(g => (g.platos || []).map(p => p.promo || null))));
    if (promos(a) !== promos(d)) cosas.unshift("promociones");
    if (agot) cosas.unshift("agotados");
    if (J(a.anuncios || []) !== J(d.anuncios || [])) cosas.unshift("avisos");
    const u = [...new Set(cosas)];
    if (!u.length) return "";
    const t = u.length > 3 ? `${u.slice(0, 3).join(", ")} y ${u.length - 3} más` : u.join(", ");
    return t[0].toUpperCase() + t.slice(1);
  }

  /* Quita opciones compartidas que ya ningún plato usa */
  function podarComunes(d) {
    const usadas = new Set();
    d.menu.forEach(s => s.grupos.forEach(g => g.platos.forEach(p => (p.opciones || []).forEach(o => typeof o === "string" && usadas.add(o)))));
    Object.keys(d.opcionesComunes || {}).forEach(id => { if (!usadas.has(id)) delete d.opcionesComunes[id]; });
  }

  /* ---------- Juntar cambios cuando otra persona publicó mientras editabas ----------
     Se buscan las cosas que TÚ cambiaste (comparando con lo que había al empezar) y se
     ponen sobre la versión nueva, solo si la otra persona no tocó esas mismas cosas. */
  const esObj = v => v && typeof v === "object" && !Array.isArray(v);
  const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  function cambiosEntre(a, b, ruta = [], out = []) {
    if (igual(a, b)) return out;
    if (esObj(a) && esObj(b)) {
      new Set([...Object.keys(a), ...Object.keys(b)]).forEach(k => cambiosEntre(a[k], b[k], [...ruta, k], out));
    } else if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
      a.forEach((x, i) => cambiosEntre(x, b[i], [...ruta, i], out));
    } else out.push({ ruta, valor: b });
    return out;
  }
  const leer = (o, ruta) => ruta.reduce((x, k) => x?.[k], o);
  function fusionar(base, mio, remoto) {
    const res = structuredClone(remoto);
    for (const { ruta, valor } of cambiosEntre(base, mio)) {
      /* Si cambió el tamaño de una lista en el camino, las posiciones ya no coinciden */
      for (let i = 0; i < ruta.length; i++) {
        const b = leer(base, ruta.slice(0, i)), r = leer(res, ruta.slice(0, i));
        if (Array.isArray(b) !== Array.isArray(r) || (Array.isArray(b) && b.length !== r.length)) return null;
      }
      const antes = leer(base, ruta), ahora = leer(remoto, ruta);
      if (!igual(antes, ahora) && !igual(ahora, valor)) return null; // los dos cambiaron lo mismo
      const padreR = leer(res, ruta.slice(0, -1));
      if (padreR == null || typeof padreR !== "object") return null;
      const k = ruta[ruta.length - 1];
      if (valor === undefined) delete padreR[k]; else padreR[k] = structuredClone(valor);
    }
    return res;
  }

  async function publicar() {
    if ($("#hoja").open) cerrarHoja();
    const limpio = limpiar(structuredClone(data));
    podarComunes(limpio);
    podarAgotados(limpio);
    const errores = revisar(limpio);
    if (errores.length) { alert("Antes de publicar, revisa esto:\n\n• " + [...new Set(errores)].slice(0, 10).join("\n• ")); return; }
    const btn = $("#btnPublicar");
    btn.disabled = true; btn.textContent = "Publicando…";
    try {
      const texto = JSON.stringify(limpio, null, 2) + "\n";
      let antes = null; try { antes = JSON.parse(original); } catch { /* */ }
      const quien = sesion.nombre || sesion.usuario;
      const resumen = resumenCambios(antes, limpio);
      const mensaje = (resumen ? `${resumen} (por ${quien})` : `Menú actualizado por ${quien}`).slice(0, 150);
      if (local) {
        window.__ultimoMensaje = mensaje;
        console.info("[modo de prueba] menu.json que se publicaría:", limpio);
        window.__ultimoPublicado = texto;
        aviso("Modo de prueba: no se publicó nada de verdad.", "ok", 5000);
      } else {
        const r = await escribirArchivo(RUTA_JSON, aB64(enc.encode(texto)), mensaje, sha);
        sha = r.content.sha;
        aviso("¡Publicado! En 1 o 2 minutos se ve en la página.", "ok", 6000);
      }
      data = limpio; original = texto;
      marcarCambio(false); renderVista();
    } catch (e) {
      if (e.status === 409 || e.status === 422) await publicarJuntando(limpio);
      else aviso(e.message, "error", 7000);
    } finally { btn.disabled = false; btn.textContent = "Publicar"; }
  }
  async function publicarJuntando(limpio) {
    try {
      const f = await leerArchivo(RUTA_JSON);
      const textoRemoto = dec.decode(deB64(f.content));
      const junto = fusionar(JSON.parse(original), limpio, JSON.parse(textoRemoto));
      if (!junto) {
        alert("Otra persona cambió lo mismo que tú mientras editabas.\n\nToca “Deshacer” para traer la versión más nueva y vuelve a hacer tus cambios.");
        return;
      }
      const errores = revisar(junto);
      if (errores.length) { alert("Antes de publicar, revisa esto:\n\n• " + [...new Set(errores)].slice(0, 10).join("\n• ")); return; }
      const texto = JSON.stringify(junto, null, 2) + "\n";
      const quien = sesion.nombre || sesion.usuario;
      const resumen = resumenCambios(JSON.parse(textoRemoto), junto);
      const r = await escribirArchivo(RUTA_JSON, aB64(enc.encode(texto)), (resumen ? `${resumen} (por ${quien})` : `Menú actualizado por ${quien}`).slice(0, 150), f.sha);
      sha = r.content.sha; data = junto; original = texto;
      prepararDatos(); marcarCambio(false); refrescar();
      aviso("¡Publicado! Otra persona también había publicado: se juntaron los dos cambios.", "ok", 7000);
    } catch (e) {
      if (e.status === 409 || e.status === 422) alert("Otra persona sigue publicando cambios. Espera un momento y vuelve a tocar “Publicar”.");
      else aviso(e.message, "error", 7000);
    }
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

  /* Completa lo que falte (datos viejos o versiones anteriores del historial) */
  function prepararDatos() {
    data.menu ||= []; data.bebidas ||= []; data.negocio ||= {}; data.hoteles ||= []; data.opcionesComunes ||= {}; data.anuncios ||= [];
    let ref = []; try { ref = JSON.parse(original).negocio?.sedes || []; } catch { /* */ }
    const vacio = () => ({ semana: [null, null, null, null, null, null, null], festivos: null });
    (data.negocio.sedes ||= []).forEach((x, i) => {
      const igual = ref.find(r => r.nombre === x.nombre) || ref[i];
      x.id ||= igual?.id || slug(x.nombre) || "sede-" + i;
      x.horas ||= structuredClone(igual?.horas || vacio());
    });
    delete data.negocio.horario;
    if (data.catalogos && !Object.keys(data.catalogos).length) delete data.catalogos;
    unificarListas();
  }

  async function cargarDatos() {
    if (local) {
      const r = await fetch(`../${RUTA_JSON}?t=${Date.now()}`, { cache: "no-store" });
      original = await r.text(); sha = null;
    } else {
      const f = await leerArchivo(RUTA_JSON);
      original = dec.decode(deB64(f.content)); sha = f.sha;
    }
    data = JSON.parse(original);
    prepararDatos();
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
      /* Si a esta persona le quitaron el acceso, su sesión guardada deja de servir */
      leerAccesosPublico().then(acc => {
        if (acc?.usuarios && !acc.usuarios.some(u => u.usuario === s.usuario)) {
          borrarSesion(); sesion = null; data = null; marcarCambio(false); mostrar("entrar");
          $("#errorEntrar").textContent = "Ya no tienes acceso a este panel."; $("#errorEntrar").hidden = false;
        }
      }).catch(() => { /* sin internet: se revisa la próxima vez */ });
      cargarDatos().catch(e => {
        borrarSesion(); sesion = null; mostrar("entrar");
        $("#errorEntrar").textContent = e.status === 401 ? "La sesión venció. Entra de nuevo." : e.message;
        $("#errorEntrar").hidden = false;
      });
    } else mostrar("entrar");
  }
})();
