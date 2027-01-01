/* © Geopadel · Todos los derechos reservados. Queda prohibida la reproducción total o parcial sin autorización. */
const SB_HEADERS = {
  apikey: SUPABASE_ANON_KEY,
  Authorization: "Bearer " + SUPABASE_ANON_KEY,
};
const MAPA_TARIFAS = {
  "Entre semana mañana": "semanaManana",
  "Entre semana tarde": "semanaTarde",
  "Fin de semana": "finde",
};

let _landingAntelacion = 30;
let _landingDuraciones = [60, 90, 120];
let _qb = { fecha: null, dur: 90 };
let _huecosCache = {};
let _huecos = { fecha: null, dia: null, data: null, error: false };
let _qbReq = 0;

function getTargetFecha() {
  const ahora = ahoraMadrid();
  if (ahora.h >= 21)
    return { dia: "manana", fecha: sumarDiasISO(ahora.fecha, 1) };
  return { dia: "hoy", fecha: ahora.fecha };
}

function etiquetaDiaCorta(iso, idx) {
  const hoyISO = ahoraMadrid().fecha;
  const mananaISO = sumarDiasISO(hoyISO, 1);
  if (iso === hoyISO) return t("qb.hoy");
  if (iso === mananaISO) return t("qb.manana");
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12));
  const loc = typeof _idioma !== "undefined" && _idioma === "en" ? "en-GB" : "es-ES";
  try {
    const raw = dt.toLocaleDateString(loc, {
      weekday: "short",
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    });
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  } catch (e) {
    return iso;
  }
}

function etiquetaDiaMenu(iso) {
  const hoyISO = ahoraMadrid().fecha;
  const mananaISO = sumarDiasISO(hoyISO, 1);
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12));
  const loc = typeof _idioma !== "undefined" && _idioma === "en" ? "en-GB" : "es-ES";
  const fechaCorta = (() => {
    try {
      return dt.toLocaleDateString(loc, {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
      });
    } catch (e) {
      return iso;
    }
  })();
  if (iso === hoyISO) return { main: t("qb.hoy"), sub: fechaCorta };
  if (iso === mananaISO) return { main: t("qb.manana"), sub: fechaCorta };
  try {
    const wd = dt.toLocaleDateString(loc, { weekday: "long", timeZone: "UTC" });
    return {
      main: wd.charAt(0).toUpperCase() + wd.slice(1),
      sub: fechaCorta,
    };
  } catch (e) {
    return { main: fechaCorta, sub: "" };
  }
}

function poblarSelectorDias() {
  const menu = document.getElementById("qbDiaMenu");
  const txt = document.getElementById("qbDiaTxt");
  if (!menu || !txt) return;
  const hoyISO = ahoraMadrid().fecha;
  const dias = [];
  for (let i = 0; i < 7; i++) {
    dias.push(sumarDiasISO(hoyISO, i));
  }
  const actual = _qb.fecha && dias.includes(_qb.fecha) ? _qb.fecha : dias[0];
  _qb.fecha = actual;
  txt.textContent = etiquetaDiaCorta(actual, dias.indexOf(actual));
  menu.innerHTML = dias
    .map((iso) => {
      const sel = iso === actual;
      const { main, sub } = etiquetaDiaMenu(iso);
      return `<li role="option" class="qb-select-opt${sel ? " selected" : ""}" data-value="${iso}" aria-selected="${sel}" tabindex="-1">
        <span class="qb-opt-copy"><strong>${esc(main)}</strong>${sub ? `<small>${esc(sub)}</small>` : ""}</span>
        <i class="bi bi-check-lg qb-opt-check" aria-hidden="true"></i>
      </li>`;
    })
    .join("");
}

function renderDuracionesQB() {
  const wrap = document.getElementById("qbDurs");
  if (!wrap) return;
  const durs = _landingDuraciones.length ? _landingDuraciones : [60, 90];
  if (!durs.includes(_qb.dur)) _qb.dur = durs.includes(90) ? 90 : durs[0];
  wrap.innerHTML = durs
    .map(
      (d) =>
        `<button type="button" class="qb-dur${d === _qb.dur ? " active" : ""}" data-dur="${d}" aria-pressed="${d === _qb.dur}">${d}'</button>`,
    )
    .join("");
  actualizarEnlaceQB();
}

function actualizarEnlaceQB() {
  const btn = document.getElementById("qbSubmit");
  if (!btn) return;
  const params = new URLSearchParams();
  if (_qb.fecha) params.set("fecha", _qb.fecha);
  if (_qb.dur) params.set("dur", String(_qb.dur));
  btn.href = `reservar?${params.toString()}`;
}

async function cargarConfigLanding() {
  try {
    const r = await fetch(SUPABASE_URL + "/rest/v1/rpc/web_config", {
      method: "POST",
      headers: { ...SB_HEADERS, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    if (!r.ok) return;
    const d = await r.json();
    if (d && Number.isFinite(Number(d.anticipacion_min)))
      _landingAntelacion = Number(d.anticipacion_min);
    if (d && Array.isArray(d.duraciones) && d.duraciones.length) {
      _landingDuraciones = d.duraciones
        .map((n) => Number(n))
        .filter((n) => Number.isFinite(n) && n > 0)
        .sort((a, b) => a - b);
      renderDuracionesQB();
    }
  } catch (e) {}
}

async function cargarTarifasLanding() {
  const cont = document.querySelector(".tarifas-container");
  try {
    const r = await fetch(
      SUPABASE_URL +
        "/rest/v1/tarifas?select=franja,precio_60min,precio_90min,precio_120min",
      { headers: SB_HEADERS },
    );
    if (!r.ok) throw new Error("HTTP " + r.status);
    const rows = await r.json();
    (rows || []).forEach((row) => {
      const k = MAPA_TARIFAS[row.franja];
      if (!k) return;
      [
        ["60", row.precio_60min],
        ["90", row.precio_90min],
        ["120", row.precio_120min],
      ].forEach(([dur, precio]) => {
        if (precio === null || precio === undefined || precio === "") return;
        const el = document.querySelector(`[data-tarifa="${k}-${dur}"]`);
        if (!el) return;
        el.textContent = eur(precio, true);
        el.classList.remove("skeleton");
      });
    });
  } catch (e) {
    document.querySelectorAll(".tarifa-value.skeleton").forEach((el) => {
      el.textContent = "—";
      el.classList.remove("skeleton");
    });
  } finally {
    if (cont) cont.classList.remove("loading");
  }
}

async function fetchHuecos(fecha) {
  const cached = _huecosCache[fecha];
  if (cached && Date.now() - cached.t < 45000) return cached.data;
  const r = await fetch(SUPABASE_URL + "/rest/v1/rpc/web_disponibilidad", {
    method: "POST",
    headers: { ...SB_HEADERS, "Content-Type": "application/json" },
    body: JSON.stringify({ p_fecha: fecha }),
  });
  if (!r.ok) throw new Error("HTTP " + r.status);
  const data = await r.json();
  if (!data || !data.ok || !Array.isArray(data.slots))
    throw new Error("Respuesta inválida");
  _huecosCache[fecha] = { t: Date.now(), data: data.slots };
  return data.slots;
}

function slotsVisibles(slots, fecha, durFiltro = null) {
  const ahora = ahoraMadrid();
  const esHoy = fecha === ahora.fecha;
  return (slots || [])
    .map((s) => {
      const [h, m] = String(s.hora).split(":").map(Number);
      const iniMin = (h || 0) * 60 + (m || 0);
      const opciones = (s.opciones || []).filter((o) => {
        if (durFiltro && Number(o.dur) !== Number(durFiltro)) return false;
        if (!esHoy) return true;
        return iniMin - ahora.minutos >= _landingAntelacion;
      });
      const bloqueado =
        s.bloqueado === true ||
        s.cerrado === true ||
        s.todas_bloqueadas === true ||
        s.estado === "bloqueado" ||
        (typeof s.pistas_operativas === "number" && s.pistas_operativas <= 0);
      if (bloqueado && opciones.length === 0) return null;
      return { hora: s.hora, iniMin, opciones };
    })
    .filter((s) => s && s.opciones.length > 0);
}

function opcionMasBarata(opciones) {
  return opciones.reduce(
    (min, o) => ((Number(o.precio) || 0) < (Number(min.precio) || 0) ? o : min),
    opciones[0],
  );
}

function renderSlotsRapidos(slots, error = false) {
  const wrap = document.getElementById("qbSlots");
  const row = document.getElementById("qbSlotsRow");
  if (!wrap || !row) return;
  if (error) {
    wrap.removeAttribute("aria-busy");
    wrap.innerHTML = `<span class="qb-slots-empty">${esc(t("huecos.error"))}</span>`;
    return;
  }
  if (!slots) {
    wrap.setAttribute("aria-busy", "true");
    wrap.innerHTML =
      '<span class="qb-slot-skel" aria-hidden="true"></span><span class="qb-slot-skel" aria-hidden="true"></span><span class="qb-slot-skel" aria-hidden="true"></span>';
    return;
  }
  wrap.removeAttribute("aria-busy");
  let vis = slotsVisibles(slots, _qb.fecha, _qb.dur);
  if (!vis.length) {
    wrap.innerHTML = `<span class="qb-slots-empty">${esc(t("qb.sinHuecos"))}</span>`;
    return;
  }
  wrap.innerHTML = vis
    .slice(0, 4)
    .map((s) => {
      const op = opcionMasBarata(s.opciones);
      const url = `reservar?fecha=${encodeURIComponent(_qb.fecha || "")}&hora=${encodeURIComponent(s.hora || "")}&dur=${encodeURIComponent(String(op.dur))}`;
      return `<a class="qb-slot" href="${esc(url)}"><b>${esc(s.hora)}</b><span>${esc(eur(op.precio, true))}</span></a>`;
    })
    .join("");
}

function renderHuecos() {
  const cont = document.getElementById("huecosHoy");
  const titulo = document.getElementById("huecosTitulo");
  if (titulo) {
    const hoyISO = ahoraMadrid().fecha;
    const mananaISO = sumarDiasISO(hoyISO, 1);
    if (_huecos.fecha === hoyISO) {
      titulo.textContent = t("landing.huecosHoy");
    } else if (_huecos.fecha === mananaISO) {
      titulo.textContent = t("landing.huecosManana");
    } else if (_huecos.fecha) {
      titulo.textContent =
        (typeof _idioma !== "undefined" && _idioma === "en"
          ? "Free slots · "
          : "Huecos libres · ") + etiquetaDiaCorta(_huecos.fecha);
    }
  }
  if (!cont) return;
  if (_huecos.error) {
    cont.removeAttribute("aria-busy");
    cont.innerHTML = `<p class="huecos-vacio">${t("huecos.error")} <a href="reservar">${t("huecos.ver")}</a></p>`;
    return;
  }
  if (!_huecos.data) {
    cont.setAttribute("aria-busy", "true");
    cont.innerHTML = Array.from(
      { length: 6 },
      () => '<span class="hueco-chip-skel" aria-hidden="true"></span>',
    ).join("");
    return;
  }
  cont.removeAttribute("aria-busy");
  const vis = slotsVisibles(_huecos.data, _huecos.fecha);
  if (!vis.length) {
    cont.innerHTML = `<p class="huecos-vacio">${
      _huecos.dia === "hoy"
        ? t("landing.sin-huecos")
        : t("landing.sin-huecos-manana")
    } <a href="reservar">${t("landing.otros-dias")}</a></p>`;
    return;
  }
  cont.innerHTML = vis
    .slice(0, 12)
    .map((s) => {
      const op = opcionMasBarata(s.opciones);
      const libres = Number(op.libres) || 1;
      const durTxt = duracionTxt(op.dur);
      const libresTxt = ` · ${libres} ${
        libres === 1
          ? t("reservar.numPistas.disponible")
          : t("reservar.numPistas.disponibles")
      }`;
      const url = `reservar?fecha=${encodeURIComponent(_huecos.fecha || "")}&hora=${encodeURIComponent(s.hora || "")}&dur=${encodeURIComponent(String(op.dur))}`;
      return `<a class="hueco-chip" href="${esc(url)}" aria-label="${esc(s.hora)} ${esc(durTxt)}">
        <b>${esc(s.hora)}</b>
        <span class="hueco-chip-precio">${esc(eur(op.precio, true))}</span>
        <small>${esc(durTxt)}${esc(libresTxt)}</small>
      </a>`;
    })
    .join("");
}

async function cargarFechaQB(fecha) {
  const reqId = ++_qbReq;
  _qb.fecha = fecha;
  const hoyISO = ahoraMadrid().fecha;
  const dia = fecha === hoyISO ? "hoy" : "manana";
  _huecos = { fecha, dia, data: null, error: false };
  actualizarEnlaceQB();
  renderSlotsRapidos(null);
  renderHuecos();
  try {
    const slots = await fetchHuecos(fecha);
    if (reqId !== _qbReq) return;
    _huecos.data = slots;
    renderSlotsRapidos(slots, false);
    renderHuecos();
  } catch (e) {
    if (reqId !== _qbReq) return;
    _huecos.error = true;
    renderSlotsRapidos(null, true);
    renderHuecos();
    console.warn("No se pudo cargar la disponibilidad:", e);
  }
}

async function initHuecos() {
  const { fecha } = getTargetFecha();
  _qb.fecha = fecha;
  poblarSelectorDias();
  renderDuracionesQB();
  await cargarFechaQB(fecha);
}

function enlazarQuickBook() {
  const wrap = document.getElementById("qbDiaWrap");
  const btn = document.getElementById("qbDiaBtn");
  const menu = document.getElementById("qbDiaMenu");
  if (wrap && btn && menu) {
    const cerrar = (focusBtn = false) => {
      if (menu.hidden) return;
      menu.hidden = true;
      wrap.classList.remove("open", "open-up");
      btn.setAttribute("aria-expanded", "false");
      if (focusBtn) btn.focus();
    };
    const abrir = () => {
      const rect = btn.getBoundingClientRect();
      const espacioAbajo = window.innerHeight - rect.bottom;
      const espacioArriba = rect.top;
      wrap.classList.toggle("open-up", espacioAbajo < 300 && espacioArriba > 240);
      menu.hidden = false;
      wrap.classList.add("open");
      btn.setAttribute("aria-expanded", "true");
      const active =
        menu.querySelector(".qb-select-opt.selected") ||
        menu.querySelector(".qb-select-opt");
      if (active) active.focus();
    };
    const elegir = (iso) => {
      if (!iso) return;
      cerrar(true);
      if (iso === _qb.fecha) return;
      _qb.fecha = iso;
      poblarSelectorDias();
      cargarFechaQB(iso);
    };

    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (menu.hidden) abrir();
      else cerrar(false);
    });
    btn.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        abrir();
      }
    });
    menu.addEventListener("click", (e) => {
      const opt = e.target.closest(".qb-select-opt");
      if (opt) elegir(opt.dataset.value);
    });
    menu.addEventListener("keydown", (e) => {
      const opts = Array.from(menu.querySelectorAll(".qb-select-opt"));
      const idx = opts.indexOf(document.activeElement);
      if (e.key === "ArrowDown") {
        e.preventDefault();
        opts[(idx + 1) % opts.length].focus();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        opts[(idx - 1 + opts.length) % opts.length].focus();
      } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        if (idx >= 0) elegir(opts[idx].dataset.value);
      } else if (e.key === "Escape") {
        e.preventDefault();
        cerrar(true);
      } else if (e.key === "Tab") {
        cerrar(false);
      }
    });
    document.addEventListener("click", (e) => {
      if (!wrap.contains(e.target)) cerrar(false);
    });
    window.addEventListener("resize", () => cerrar(false));
  }
  const wrapDur = document.getElementById("qbDurs");
  if (wrapDur) {
    wrapDur.addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-dur]");
      if (!btn) return;
      const d = Number(btn.dataset.dur);
      if (!Number.isFinite(d)) return;
      _qb.dur = d;
      wrapDur.querySelectorAll("button[data-dur]").forEach((b) => {
        const active = Number(b.dataset.dur) === d;
        b.classList.toggle("active", active);
        b.setAttribute("aria-pressed", active ? "true" : "false");
      });
      actualizarEnlaceQB();
      if (_huecos.data) renderSlotsRapidos(_huecos.data, false);
    });
  }
}

function initHeaderYBarraMovil() {
  const header = document.getElementById("landingHeader");
  const hero = document.getElementById("heroSection");
  const bar = document.getElementById("mobileBookBar");

  const actualizarScrollHeader = () => {
    if (!header) return;
    header.classList.toggle("scrolled", window.scrollY > 24);
  };
  actualizarScrollHeader();
  window.addEventListener("scroll", actualizarScrollHeader, { passive: true });

  if (hero && bar && "IntersectionObserver" in window) {
    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries.some((en) => en.isIntersecting);
        bar.classList.toggle("visible", !visible);
      },
      { threshold: 0.12 },
    );
    io.observe(hero);
  } else if (bar) {
    bar.classList.add("visible");
  }
}

let _estadoClubRemoto = null;
let _estadoClubFallback = false;

async function actualizarEstadoClubRemoto() {
  try {
    const r = await fetch(SUPABASE_URL + "/rest/v1/rpc/web_estado_club", {
      method: "POST",
      headers: { ...SB_HEADERS, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const d = await r.json();
    if (d && d.ok && typeof d.abierto === "boolean") {
      _estadoClubRemoto = {
        abierto: d.abierto,
        tipo: d.tipo,
        hora: Number(d.hora),
      };
      _estadoClubFallback = false;
      pintarEstadoApertura();
    }
  } catch (e) {
    console.warn("No se pudo consultar el estado del club:", e);
    if (!_estadoClubRemoto) {
      _estadoClubFallback = true;
      pintarEstadoApertura();
    }
  }
}

function calcularEstadoAperturaFallback() {
  const ahora = ahoraMadrid();
  const min = ahora.minutos;
  const dow = new Date(Date.UTC(ahora.y, ahora.m - 1, ahora.d, 12)).getUTCDay();
  const cierre = dow === 0 || dow === 5 || dow === 6 ? 22 * 60 : 23 * 60 + 30;
  if (min >= 540 && min < 840)
    return { abierto: true, tipo: "cierra", hora: 840 };
  if (min >= 1020 && min < cierre)
    return { abierto: true, tipo: "cierra", hora: cierre };
  if (min < 540) return { abierto: false, tipo: "abre", hora: 540 };
  if (min >= 840 && min < 1020)
    return { abierto: false, tipo: "abre", hora: 1020 };
  return { abierto: false, tipo: "abre_manana", hora: 540 };
}

function pintarEstadoApertura() {
  const el = document.getElementById("estadoApertura");
  if (!el) return;
  if (!_estadoClubRemoto && !_estadoClubFallback) {
    el.hidden = true;
    return;
  }
  const st = _estadoClubRemoto || calcularEstadoAperturaFallback();
  const hora = minToTimeStr(st.hora);
  const titulo = st.abierto ? t("apertura.abierto") : t("apertura.cerrado");
  const detalle = t("apertura." + st.tipo, { hora });
  el.hidden = false;
  el.className = "estado-apertura " + (st.abierto ? "abierto" : "cerrado");
  el.innerHTML = `<span class="dot" aria-hidden="true"></span><b>${esc(titulo)}</b> · ${esc(detalle)}`;
}

function iniciarEstadoApertura() {
  pintarEstadoApertura();
  actualizarEstadoClubRemoto();
  setInterval(() => {
    if (!document.hidden) actualizarEstadoClubRemoto();
  }, 60000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) actualizarEstadoClubRemoto();
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", iniciarEstadoApertura);
} else {
  iniciarEstadoApertura();
}
document.addEventListener("idioma-cambiado", pintarEstadoApertura);

function initLanding() {
  enlazarQuickBook();
  initHeaderYBarraMovil();
  Promise.all([
    cargarConfigLanding(),
    cargarTarifasLanding(),
    initHuecos(),
    cargarResenasLanding(),
  ]);
  document.addEventListener("idioma-cambiado", () => {
    poblarSelectorDias();
    renderHuecos();
    if (_huecos.data) renderSlotsRapidos(_huecos.data, false);
    else if (_huecos.error) renderSlotsRapidos(null, true);
  });
}

if (document.readyState === "loading")
  document.addEventListener("DOMContentLoaded", initLanding);
else initLanding();

async function cargarResenasLanding() {
  const grid = document.getElementById("resenasGrid");
  if (!grid) return;
  try {
    const r = await fetch(SUPABASE_URL + "/rest/v1/rpc/get_resenas_index", {
      method: "POST",
      headers: { ...SB_HEADERS, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const resenas = await r.json();
    if (!resenas || !resenas.length) {
      const sec = document.getElementById("resenas");
      if (sec) sec.hidden = true;
      return;
    }
    grid.innerHTML = resenas
      .map((r) => {
        const estrellas =
          "★".repeat(r.puntuacion) + "☆".repeat(5 - r.puntuacion);
        return `
        <div class="resena-card">
          <div class="resena-estrellas" aria-label="${r.puntuacion} de 5 estrellas">${estrellas}</div>
          <p class="resena-texto">"${esc(r.texto)}"</p>
          <div class="resena-autor">
            <div class="resena-avatar">${esc(r.nombre.charAt(0).toUpperCase())}</div>
            <b>${esc(r.nombre)}</b>
          </div>
        </div>
      `;
      })
      .join("");
  } catch (e) {
    console.error("Error cargando reseñas:", e);
    const sec = document.getElementById("resenas");
    if (sec) sec.hidden = true;
  }
}
