/* =====================================================================
   SANTA SAZÓN · FUNCIONES COMPARTIDAS (menú y panel)
   Hora de Colombia, festivos, horarios de las sedes y agotados del día.
   ===================================================================== */
window.SS = (() => {
  "use strict";
  const ZONA = "America/Bogota";
  const DIAS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
  const DIAS_CORTOS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];

  /* Fecha y hora actuales en Colombia (sin importar la zona del celular) */
  function ahora(fecha = new Date()) {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
      timeZone: ZONA, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hour12: false, weekday: "short"
    }).formatToParts(fecha).map(x => [x.type, x.value]));
    const dia = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday);
    const hora = Number(p.hour) % 24;
    return { fecha: `${p.year}-${p.month}-${p.day}`, dia, minutos: hora * 60 + Number(p.minute) };
  }
  const hoy = () => ahora().fecha;

  /* ---------- Festivos de Colombia (incluye Ley Emiliani y Semana Santa) ---------- */
  const cacheFestivos = {};
  const iso = d => d.toISOString().slice(0, 10);
  const utc = (a, m, d) => new Date(Date.UTC(a, m - 1, d));
  const sumar = (d, n) => new Date(d.getTime() + n * 864e5);
  const alLunes = d => { const w = d.getUTCDay(); return w === 1 ? d : sumar(d, (8 - w) % 7); };
  function pascua(a) {
    const b = a % 19, c = Math.floor(a / 100), e = a % 100, f = Math.floor(c / 4), g = c % 4,
      h = Math.floor((c + 8) / 25), i = Math.floor((c - h + 1) / 3), j = (19 * b + c - f - i + 15) % 30,
      k = Math.floor(e / 4), l = e % 4, m = (32 + 2 * g + 2 * k - j - l) % 7, n = Math.floor((b + 11 * j + 22 * m) / 451),
      mes = Math.floor((j + m - 7 * n + 114) / 31), dia = ((j + m - 7 * n + 114) % 31) + 1;
    return utc(a, mes, dia);
  }
  function festivos(a) {
    if (cacheFestivos[a]) return cacheFestivos[a];
    const p = pascua(a);
    const lista = [
      utc(a, 1, 1), utc(a, 5, 1), utc(a, 7, 20), utc(a, 8, 7), utc(a, 12, 8), utc(a, 12, 25),
      ...[[1, 6], [3, 19], [6, 29], [8, 15], [10, 12], [11, 1], [11, 11]].map(([m, d]) => alLunes(utc(a, m, d))),
      sumar(p, -3), sumar(p, -2), sumar(p, 43), sumar(p, 64), sumar(p, 71)
    ];
    return (cacheFestivos[a] = new Set(lista.map(iso)));
  }
  const esFestivo = fecha => festivos(Number(fecha.slice(0, 4))).has(fecha);

  /* ---------- Horas ---------- */
  const aMin = h => { if (!h) return null; const [x, y] = String(h).split(":").map(Number); return Number.isFinite(x) ? x * 60 + (y || 0) : null; };
  function hora12(h) {
    const m = aMin(h); if (m == null) return "";
    const hh = Math.floor(m / 60) % 24, mm = m % 60;
    const h12 = hh % 12 || 12;
    return `${h12}${mm ? ":" + String(mm).padStart(2, "0") : ":00"} ${hh < 12 ? "a.m." : "p.m."}`;
  }
  /* Horario de un día concreto para una sede (festivo tiene prioridad) */
  function horarioDe(sede, fecha, dia) {
    const h = sede?.horas; if (!h) return undefined;
    if (esFestivo(fecha) && h.festivos !== undefined) return h.festivos;
    return (h.semana || [])[dia];
  }
  /* ¿Está abierta la sede ahora? Devuelve { abierta, texto } o null si no hay horario */
  function estadoSede(sede, cuando = ahora()) {
    if (!sede?.horas) return null;
    const hoyH = horarioDe(sede, cuando.fecha, cuando.dia);
    if (hoyH && aMin(hoyH.abre) != null && aMin(hoyH.cierra) != null) {
      const a = aMin(hoyH.abre), c = aMin(hoyH.cierra);
      if (cuando.minutos >= a && cuando.minutos < c) return { abierta: true, texto: `Abierto · cierra a las ${hora12(hoyH.cierra)}` };
      if (cuando.minutos < a) return { abierta: false, texto: `Cerrado · abre hoy a las ${hora12(hoyH.abre)}` };
    }
    /* Busca el próximo día abierto */
    for (let n = 1; n <= 7; n++) {
      const d = new Date(Date.UTC(...cuando.fecha.split("-").map((x, i) => i === 1 ? x - 1 : Number(x))) + n * 864e5);
      const f = d.toISOString().slice(0, 10), w = d.getUTCDay();
      const h = horarioDe(sede, f, w);
      if (h && aMin(h.abre) != null) return { abierta: false, texto: `Cerrado · abre ${n === 1 ? "mañana" : "el " + DIAS[w].toLowerCase()} a las ${hora12(h.abre)}` };
    }
    return { abierta: false, texto: "Cerrado" };
  }
  /* Texto del horario agrupando días iguales: "Lunes a jueves · 9:00 a.m. – 4:30 p.m." */
  function textoHorario(sede) {
    const h = sede?.horas; if (!h) return [];
    const txt = x => x && aMin(x.abre) != null ? `${hora12(x.abre)} – ${hora12(x.cierra)}` : "Cerrado";
    const orden = [1, 2, 3, 4, 5, 6, 0];
    const filas = [];
    orden.forEach(d => {
      const t = txt((h.semana || [])[d]);
      const ult = filas[filas.length - 1];
      if (ult && ult.t === t) ult.fin = d; else filas.push({ ini: d, fin: d, t });
    });
    const res = filas.map(f => ({
      dias: f.ini === f.fin ? DIAS[f.ini] : `${DIAS[f.ini]} ${orden.indexOf(f.fin) - orden.indexOf(f.ini) === 1 ? "y" : "a"} ${DIAS[f.fin].toLowerCase()}`,
      horas: f.t
    }));
    if (h.festivos !== undefined) res.push({ dias: "Festivos", horas: txt(h.festivos) });
    return res;
  }

  /* ---------- Horario de una categoría (ej. desayunos de 6 a 11) ---------- */
  /* "Sábado" → "sábados", "Viernes" → "viernes" */
  const plural = d => { d = d.toLowerCase(); return d.endsWith("s") ? d : d + "s"; };
  function categoriaDisponible(cat, cuando = ahora()) {
    const hz = cat?.horario; if (!hz) return { ok: true };
    const dias = hz.dias?.length ? hz.dias : null;
    const a = aMin(hz.desde), c = aMin(hz.hasta);
    const diaOk = !dias || dias.includes(cuando.dia);
    const horaOk = a == null || c == null || (cuando.minutos >= a && cuando.minutos < c);
    if (diaOk && horaOk) return { ok: true };
    const partes = [];
    if (dias) partes.push(dias.length === 2 && dias.includes(0) && dias.includes(6) ? "sábados y domingos" : dias.map(d => plural(DIAS[d])).join(", ").replace(/(.*), /, "$1 y "));
    if (a != null && c != null) partes.push(`de ${hora12(hz.desde)} a ${hora12(hz.hasta)}`);
    return { ok: false, texto: "Se pide " + partes.join(" ") };
  }

  /* ---------- Agotados del día ---------- */
  /* item.agotadoHoy = { "abejorral": "2026-12-11" } → agotado solo ese día en esa sede */
  const agotadoEn = (item, sedeId, fecha = hoy()) => !!item && (item.disponible === false || item.agotadoHoy?.[sedeId] === fecha);

  /* ---------- Promociones de un plato ----------
     promo = { tipo: "porcentaje" | "pesos" | "2x1", valor, desde, hasta,
               dias: [0..6], hDesde: "15:00", hHasta: "17:00", sede, visible } */
  const textoDias = dias => dias.length === 2 && dias.includes(0) && dias.includes(6) ? "Sábados y domingos"
    : dias.map(d => plural(DIAS[d])).join(", ").replace(/(.*), /, "$1 y ").replace(/^./, c => c.toUpperCase());
  function estadoPromo(pr, sedeId, c = ahora()) {
    if (!pr || !pr.tipo || pr.visible === false) return null;
    if (pr.tipo !== "2x1" && !(pr.valor > 0)) return null;
    const f = c.fecha;
    if (pr.hasta && pr.hasta < f) return { estado: "vencida", texto: "Terminó el " + fechaCorta(pr.hasta) };
    if (pr.desde && pr.desde > f) return { estado: "programada", texto: "Empieza el " + fechaCorta(pr.desde) };
    if (pr.sede && pr.sede !== sedeId) return { estado: "otra-sede" };
    if (pr.dias?.length && pr.dias.length < 7 && !pr.dias.includes(c.dia)) return { estado: "otro-dia", texto: textoDias(pr.dias) };
    const a = aMin(pr.hDesde), b = aMin(pr.hHasta);
    if (a != null && b != null) {
      if (c.minutos < a) return { estado: "mas-tarde", texto: `Hoy desde las ${hora12(pr.hDesde)}` };
      if (c.minutos >= b) return { estado: "termino-hoy", texto: "Ya terminó por hoy" };
    }
    return { estado: "activa" };
  }
  /* Precio con la rebaja (redondeado a $100). El 2x1 no cambia el precio de uno. */
  const precioPromo = (precio, pr) => !pr ? precio
    : pr.tipo === "porcentaje" ? Math.max(0, Math.round(precio * (1 - pr.valor / 100) / 100) * 100)
    : pr.tipo === "pesos" ? Math.max(0, precio - pr.valor) : precio;
  const selloPromo = pr => pr.tipo === "porcentaje" ? `-${pr.valor}%` : pr.tipo === "pesos" ? `-$${Number(pr.valor).toLocaleString("es-CO")}` : "2x1";
  /* "Martes y jueves · 3:00 p.m. a 5:00 p.m. · Hasta el 24 dic" */
  function textoPromo(pr) {
    const partes = [];
    if (pr.dias?.length && pr.dias.length < 7) partes.push(textoDias(pr.dias));
    if (aMin(pr.hDesde) != null && aMin(pr.hHasta) != null) partes.push(`${hora12(pr.hDesde)} a ${hora12(pr.hHasta)}`);
    const fin = textoFin(pr.hasta); if (fin) partes.push(fin);
    return partes.join(" · ");
  }
  /* Cuánto se paga por una cantidad (en 2x1, de cada 2 se paga 1) */
  const pagaPor = (cant, dosx1) => dosx1 ? cant - Math.floor(cant / 2) : cant;

  /* ---------- Catálogos (íconos, etiquetas y estilos de avisos) ---------- */
  /* Íconos que vienen de fábrica. El restaurante puede crear más desde el panel
     (se guardan en catalogos.iconos del menú). */
  const ICONOS = [
    { id: "vegetariano", emoji: "🌿", texto: "Vegetariano" },
    { id: "picante", emoji: "🌶️", texto: "Picante" },
    { id: "compartir", emoji: "👥", texto: "Para compartir" },
    { id: "nuevo", emoji: "✨", texto: "Nuevo" },
    { id: "recomendado", emoji: "⭐", texto: "Recomendado" },
    { id: "mas-pedido", emoji: "🔥", texto: "El más pedido" },
    { id: "de-la-casa", emoji: "👨‍🍳", texto: "Receta de la casa" },
    { id: "ninos", emoji: "🧒", texto: "Para niños" },
    { id: "saludable", emoji: "🥗", texto: "Saludable" },
    { id: "sin-gluten", emoji: "🌾", texto: "Sin gluten" },
    { id: "sin-lactosa", emoji: "🥛", texto: "Sin lactosa" },
    { id: "rapido", emoji: "⏱️", texto: "Sale rápido" },
    { id: "porcion-grande", emoji: "🍽️", texto: "Porción grande" },
    { id: "proteina", emoji: "💪", texto: "Alto en proteína" },
    { id: "del-mar", emoji: "🐟", texto: "Del mar" }
  ];
  const ETIQUETAS = ["Nuevo", "Especialidad", "Recomendado", "Plato estrella", "El más pedido", "Del chef",
    "Tradicional", "Para compartir", "Fin de semana", "Promoción", "Solo hoy", "De temporada", "Edición limitada"];
  const ESTILOS_AVISO = [
    { id: "vino", texto: "Vino" }, { id: "oro", texto: "Dorado" }, { id: "verde", texto: "Verde" },
    { id: "rojo", texto: "Rojo" }, { id: "crema", texto: "Claro" }
  ];
  const EMOJIS = ["🍲", "🍳", "🥩", "🍗", "🐷", "🐟", "🦐", "🥘", "🍝", "🥗", "🥑", "🧀", "🌽", "🍋", "🥤", "☕",
    "🍰", "🔥", "⭐", "✨", "🎉", "🆕", "💰", "⏰", "📣", "❤️", "🏆", "🌱", "👨‍🍳", "🧒", "👥", "🍽️"];
  /* Todos los íconos: los de fábrica + los propios del restaurante */
  const iconosDe = datos => {
    const propios = (datos?.catalogos?.iconos || []).filter(i => i && i.id && i.texto);
    const m = new Map(ICONOS.map(i => [i.id, i]));
    propios.forEach(i => m.set(i.id, i));
    return [...m.values()];
  };

  /* ---------- Avisos (plato del día, promociones) ---------- */
  const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  const fechaCorta = f => { const [, m, d] = String(f).split("-").map(Number); return `${d} ${MESES[m - 1]}`; };
  /* "Solo hoy", "Hasta mañana", "Hasta el domingo", "Hasta el 24 dic" */
  function textoFin(hasta) {
    if (!hasta) return "";
    const h = hoy();
    if (hasta < h) return "";
    if (hasta === h) return "Solo hoy";
    const dias = Math.round((Date.parse(hasta + "T12:00:00Z") - Date.parse(h + "T12:00:00Z")) / 864e5);
    if (dias === 1) return "Hasta mañana";
    if (dias < 7) return "Hasta el " + DIAS[new Date(hasta + "T12:00:00Z").getUTCDay()].toLowerCase();
    return "Hasta el " + fechaCorta(hasta);
  }
  /* Tarjeta de un aviso. o = { esc, pesos, foto, precio, sede, accion, nota } */
  function avisoHTML(a, o) {
    const e = o.esc;
    const estilo = ESTILOS_AVISO.some(x => x.id === a.estilo) ? a.estilo : "vino";
    const fin = o.nota || textoFin(a.hasta);
    const pie = o.precio != null || fin || o.accion;
    const inner = `
      ${o.foto ? `<span class="promo__foto"><img src="${e(o.foto)}" alt="" loading="lazy" decoding="async" onerror="this.parentNode.remove()"></span>`
        : a.emoji ? `<span class="promo__emoji" aria-hidden="true">${e(a.emoji)}</span>` : ""}
      <span class="promo__cuerpo">
        <span class="promo__kicker">${o.foto && a.emoji ? e(a.emoji) + " " : ""}${e(a.titulo || "Hoy")}${o.sede ? ` · solo ${e(o.sede)}` : ""}</span>
        ${a.texto ? `<span class="promo__text">${e(a.texto)}</span>` : ""}
        ${pie ? `<span class="promo__pie">
          ${o.precio != null ? `<b class="promo__precio">${o.pesos(o.precio)}</b>` : ""}
          ${fin ? `<span class="promo__fin">${e(fin)}</span>` : ""}
          ${o.accion && !o.nota ? `<span class="promo__cta">Pedir →</span>` : ""}
        </span>` : ""}
      </span>`;
    return o.accion
      ? `<button type="button" class="promo promo--${estilo}" ${o.accion}>${inner}</button>`
      : `<div class="promo promo--${estilo}">${inner}</div>`;
  }

  return { ahora, hoy, fechaCorta, textoFin, avisoHTML, estadoPromo, precioPromo, selloPromo, textoPromo, pagaPor, textoDias, esFestivo, festivos, hora12, aMin, estadoSede, textoHorario, categoriaDisponible, agotadoEn, DIAS, DIAS_CORTOS,
    ICONOS, ETIQUETAS, ESTILOS_AVISO, EMOJIS, iconosDe };
})();
