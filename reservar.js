/* © Geopadel · Todos los derechos reservados. Queda prohibida la reproducción total o parcial sin autorización. */
const SPIN = '<i class="bi bi-arrow-repeat bi-spin" aria-hidden="true"></i>';

let cfg = {
  dias_max: 30,
  cancelar_horas: 24,
  max_futuras: 9,
  duraciones: [60, 90],
  anticipacion_min: 30,
};
let sel = {
  fecha: null,
  dur: 90,
  hora: null,
  precio: 0,
  numPistas: 1,
  numPistasDisponibles: 1,
  pistasDisponibles: [],
  pistasSeleccionadas: [],
};
let flujo = { fase: "tel", tel: "", codigo: "", nombre: "", email: "" };
let mis = { tel: "", codigo: "", nombre: "" };
let cuenta = null;
const SESION_KEY = "gp_cliente_sesion";

function guardarSesionCliente(c) {
  try {
    if (c && c.ident && c.codigo && c.nombre) {
      localStorage.setItem(
        SESION_KEY,
        JSON.stringify({
          ident: String(c.ident),
          codigo: String(c.codigo),
          nombre: String(c.nombre),
        }),
      );
      document.documentElement.setAttribute("data-sesion", "1");
    } else {
      localStorage.removeItem(SESION_KEY);
      document.documentElement.removeAttribute("data-sesion");
    }
  } catch (e) {}
}

function cargarSesionCliente() {
  try {
    const raw = localStorage.getItem(SESION_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (
      data &&
      typeof data.ident === "string" &&
      data.ident &&
      typeof data.codigo === "string" &&
      data.codigo &&
      typeof data.nombre === "string" &&
      data.nombre
    ) {
      return {
        ident: data.ident,
        codigo: data.codigo,
        nombre: data.nombre,
      };
    }
  } catch (e) {}
  return null;
}

function sincronizarFlujoConCuenta() {
  if (!cuenta) return;
  flujo.tel = cuenta.ident;
  flujo.codigo = cuenta.codigo;
  flujo.nombre = cuenta.nombre;
  flujo.fase = "listo";
}

function establecerCuenta(ident, codigo, nombre) {
  cuenta = { ident, codigo, nombre };
  guardarSesionCliente(cuenta);
  sincronizarFlujoConCuenta();
}

function esErrorAuthSesion(res) {
  return Boolean(
    res &&
      (res.error === "codigo_incorrecto" ||
        res.error === "no_encontrado" ||
        res.error === "bloqueado"),
  );
}
let fidData = null;
let fidFiltro = "todos";
let fidLoginTel = "";
let fidAbriendo = false;
let slotsDia = [];
let diaBloqueado = false;
let reqHuecos = 0;
let reqWaitlist = 0;
let reqConfirmar = 0;
let cacheHuecos = { fecha: null, t: 0, data: null, bloqueado: false };
let waitlistHora = null;
let ultimaReserva = null;
let ts = {
  id: null,
  token: "",
  hostId: null,
  executing: false,
  interactive: false,
  onError: null,
  seq: 0,
  cancelWait: null,
};
const TTL_HUECOS = 3e4;
let modReserva = null;
let modSlotsCache = [];

function slotBloqueado(s) {
  if (!s) return false;
  return (
    s.bloqueado === true ||
    s.cerrado === true ||
    s.todas_bloqueadas === true ||
    s.estado === "bloqueado" ||
    (typeof s.pistas_operativas === "number" && s.pistas_operativas <= 0)
  );
}
function diaRespuestaBloqueado(data) {
  if (!data) return false;
  return (
    data.bloqueado === true ||
    data.cerrado === true ||
    data.todo_bloqueado === true ||
    data.todas_bloqueadas === true
  );
}
function obtenerPistasOpcion(op) {
  if (!op) return [];
  const raw = Array.isArray(op.pistas)
    ? op.pistas
    : Array.isArray(op.pistas_libres)
      ? op.pistas_libres
      : [];
  return raw
    .map((p) => (typeof p === "string" ? p : p && (p.pista || p.nombre || "")))
    .filter(Boolean);
}

function fechaDesdeISO(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d, 12);
}
const fechaWeb = (iso) => fechaBonita(iso, true);
const idioma = () =>
  typeof _idioma !== "undefined" && _idioma === "en" ? "en-GB" : "es-ES";
const antMin = () => {
  const raw = cfg.anticipacion_min;
  if (typeof raw !== "number" && typeof raw !== "string") return 30;
  if (typeof raw === "string" && raw.trim() === "") return 30;
  const n = Number(raw);
  return Number.isFinite(n) ? n : 30;
};
function antelacionParaHora(fecha, hora) {
  const base = antMin();
  const slotObj =
    (fecha === sel.fecha ? slotsDia || [] : []).find((s) => s.hora === hora) ||
    (modSlotsCache || []).find((s) => s.hora === hora);
  const raw = slotObj ? slotObj.antelacion_min : null;
  if (
    typeof raw === "number" ||
    (typeof raw === "string" && raw.trim() !== "")
  ) {
    const n = Number(raw);
    if (Number.isFinite(n)) return n;
  }
  return base;
}
function horaReservable(fecha, hora) {
  const [y, m, d] = fecha.split("-").map(Number);
  const min = timeToMin(hora);
  const objetivo = Date.UTC(y, m - 1, d, Math.floor(min / 60), min % 60);
  return (
    objetivo - ahoraMadrid().msUTC >= antelacionParaHora(fecha, hora) * 60000
  );
}
function textoAntelacion(fecha = sel.fecha, hora = sel.hora) {
  const mins = fecha && hora ? antelacionParaHora(fecha, hora) : antMin();
  return t("reservar.antelacion", { min: duracionTxt(mins) });
}
function setTurnstileHint(texto) {
  if (!ts.hostId) return;
  const host = document.getElementById(ts.hostId);
  if (host) host.classList.toggle("is-interactive", !!texto);
  const el = document.getElementById(ts.hostId + "Hint");
  if (!el) return;
  el.textContent = texto || "";
  el.hidden = !texto;
}

function cancelarEsperaTurnstile() {
  ts.seq += 1;
  ts.executing = false;
  ts.interactive = false;
  ts.onError = null;
  if (ts.cancelWait) {
    const cancelar = ts.cancelWait;
    ts.cancelWait = null;
    cancelar();
  }
  setTurnstileHint("");
}

function limpiarEstadoTurnstile() {
  cancelarEsperaTurnstile();
  ts.id = null;
  ts.token = "";
}

function iniciarTurnstile(hostId) {
  if (!TURNSTILE_SITEKEY) return;
  if (ts.id !== null && ts.hostId === hostId) return;
  if (ts.id !== null) {
    try {
      window.turnstile.remove(ts.id);
    } catch (e) {}
    limpiarEstadoTurnstile();
  } else if (ts.hostId && ts.hostId !== hostId) {
    limpiarEstadoTurnstile();
  }
  ts.hostId = hostId;
  const host = document.getElementById(hostId);
  if (!host) return;
  host.hidden = false;
  const render = () => {
    if (ts.id !== null || !window.turnstile || !ts.hostId) return;
    try {
      ts.id = window.turnstile.render("#" + ts.hostId, {
        sitekey: TURNSTILE_SITEKEY,
        execution: "execute",
        appearance: "interaction-only",
        callback: (token) => {
          ts.token = token;
          ts.executing = false;
          ts.interactive = false;
          setTurnstileHint("");
        },
        "before-interactive-callback": () => {
          ts.interactive = true;
          setTurnstileHint(t("reservar.captcha.pendiente"));
          const h = ts.hostId ? document.getElementById(ts.hostId) : null;
          if (h) h.scrollIntoView({ behavior: "smooth", block: "nearest" });
        },
        "after-interactive-callback": () => {
          ts.interactive = false;
          setTurnstileHint("");
        },
        "expired-callback": () => {
          ts.token = "";
          ts.executing = false;
          ts.interactive = false;
        },
        "error-callback": () => {
          ts.token = "";
          ts.executing = false;
          ts.interactive = false;
          setTurnstileHint("");
          if (ts.onError) ts.onError();
        },
      });
    } catch (e) {
      console.error(e);
    }
  };
  if (window.turnstile) render();
  else {
    const existente = document.querySelector(
      'script[src*="turnstile/v0/api.js"]',
    );
    if (existente) {
      existente.addEventListener("load", render, { once: true });
    } else {
      const s = document.createElement("script");
      s.src =
        "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      s.async = true;
      s.onload = render;
      document.head.appendChild(s);
    }
  }
}

function reiniciarTurnstile() {
  cancelarEsperaTurnstile();
  ts.token = "";
  if (window.turnstile && ts.id !== null) {
    try {
      window.turnstile.reset(ts.id);
    } catch (e) {}
  }
}

async function esperarTokenTurnstile(timeoutMs = 20000, seq = null) {
  if (ts.cancelWait) {
    const cancelar = ts.cancelWait;
    ts.cancelWait = null;
    cancelar();
  }
  const miSeq = seq !== null ? seq : ++ts.seq;
  if (ts.token) return ts.token;
  const lanzar = () => {
    if (ts.seq !== miSeq) return;
    if (window.turnstile && ts.id !== null && !ts.executing) {
      try {
        ts.executing = true;
        window.turnstile.execute(ts.id);
      } catch (e) {
        ts.executing = false;
      }
    }
  };
  lanzar();
  return new Promise((resolve) => {
    let elapsed = 0;
    const inicioTotal = Date.now();
    let errored = false;
    let terminado = false;
    let iv = null;
    const finalizar = (valor) => {
      if (terminado) return;
      terminado = true;
      if (iv !== null) {
        clearInterval(iv);
        iv = null;
      }
      if (ts.seq === miSeq) {
        ts.onError = null;
        ts.cancelWait = null;
      }
      resolve(valor);
    };
    ts.onError = () => {
      errored = true;
    };
    ts.cancelWait = () => finalizar("");
    iv = setInterval(() => {
      if (ts.seq !== miSeq) {
        finalizar("");
        return;
      }
      if (ts.token) {
        finalizar(ts.token);
        return;
      }
      if (errored) {
        finalizar("");
        return;
      }
      if (!ts.interactive) elapsed += 200;
      if (elapsed > timeoutMs || Date.now() - inicioTotal > 120000) {
        ts.executing = false;
        ts.interactive = false;
        setTurnstileHint("");
        finalizar("");
        return;
      }
      lanzar();
    }, 200);
  });
}
async function llamarEdge(accion, args, timeoutMs = 20000) {
  const ctrl = new AbortController();
  const tid = setTimeout(() => ctrl.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(SUPABASE_URL + "/functions/v1/reservar-web", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: SUPABASE_ANON_KEY,
        Authorization: "Bearer " + SUPABASE_ANON_KEY,
      },
      body: JSON.stringify({ accion, ...args }),
      signal: ctrl.signal,
    });
  } catch (err) {
    clearTimeout(tid);
    if (err && err.name === "AbortError") {
      const e = new Error("timeout");
      e.name = "TimeoutError";
      throw e;
    }
    throw err;
  }
  clearTimeout(tid);
  let data = null;
  try {
    data = await res.json();
  } catch (e) {}
  if (!data) throw new Error("Respuesta no válida (" + res.status + ")");
  if (data.error === "db") {
    const e = new Error(data.message || "Error de base de datos");
    e.code = data.code;
    throw e;
  }
  return data;
}
const RPC_LECTURA = ["web_config", "web_disponibilidad"];
async function rpcFetch(nombre, args) {
  const res = await fetch(SUPABASE_URL + "/rest/v1/rpc/" + nombre, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_ANON_KEY,
      Authorization: "Bearer " + SUPABASE_ANON_KEY,
    },
    body: JSON.stringify(args || {}),
  });
  if (!res.ok) {
    let msg = "";
    try {
      const j = await res.json();
      msg = j.message || j.error || "";
    } catch (e) {}
    const err = new Error(msg || "HTTP " + res.status);
    err.code = res.status;
    return { data: null, error: err };
  }
  return { data: await res.json(), error: null };
}
async function rpc(nombre, args) {
  const fn = () => rpcFetch(nombre, args || {});
  const { data, error } = RPC_LECTURA.includes(nombre)
    ? await conReintento(fn)
    : await fn();
  if (error) throw error;
  return data;
}
function errorRed(err) {
  console.error(err);
  toast(t("reservar.toast.connection"), "err");
}

function motivoTexto(motivo) {
  if (_idioma === "en") {
    if (motivo === "plazo")
      return `Can only be cancelled ${cfg.cancelar_horas} h in advance. Call the club.`;
    if (motivo === "tipo")
      return "This booking can only be changed by calling the club.";
    if (motivo === "pagada")
      return "It has registered payments. Call the club to change it.";
    return "Call the club to change it.";
  }
  if (motivo === "plazo")
    return `Solo se puede cancelar con ${cfg.cancelar_horas} h de antelación. Llama al club.`;
  if (motivo === "tipo")
    return "Esta reserva solo se puede cambiar llamando al club.";
  if (motivo === "pagada")
    return "Tiene pagos registrados. Llama al club para cambiarla.";
  return "Llama al club para cambiarla.";
}
function motivoModificarTexto(motivo) {
  const en = _idioma === "en";
  if (motivo === "plazo")
    return en
      ? `Can only be modified ${cfg.cancelar_horas} h in advance. Call the club.`
      : `Solo se puede modificar con ${cfg.cancelar_horas} h de antelación. Llama al club.`;
  if (motivo === "tipo")
    return en
      ? "This booking can only be changed by calling the club."
      : "Esta reserva solo se puede cambiar llamando al club.";
  if (motivo === "pagada")
    return en
      ? "It has registered payments. Call the club to change it."
      : "Tiene pagos registrados. Llama al club para cambiarla.";
  return en ? "Call the club to change it." : "Llama al club para cambiarla.";
}
function textoError(e) {
  const err = e && e.error;
  const en = _idioma === "en";
  switch (err) {
    case "fecha_invalida":
      return en ? "That day is not available." : "Ese día no está disponible.";
    case "hora_invalida":
      return en
        ? "That time is not available."
        : "Esa hora no está disponible.";
    case "hora_pasada":
      return en
        ? "That time can no longer be booked."
        : "Esa hora ya no se puede reservar.";
    case "duracion_invalida":
      return en ? "Invalid duration." : "La duración no es válida.";
    case "num_pistas_invalido":
      return en
        ? "Invalid number of courts."
        : "El número de pistas no es válido.";
    case "telefono_invalido":
      return en ? "Check the phone number." : "Revisa el teléfono.";
    case "nombre_invalido":
      return en ? "Enter your full name." : "Escribe tu nombre y apellidos.";
    case "codigo_formato":
      return en
        ? "The code must be 6-30 characters."
        : "El código debe tener entre 6 y 30 caracteres.";
    case "codigo_incorrecto":
      if (en)
        return e.restantes === 1
          ? "Incorrect code. 1 attempt left."
          : `Incorrect code. ${e.restantes} attempts left.`;
      return e.restantes === 1
        ? "Código incorrecto. Te queda 1 intento."
        : `Código incorrecto. Te quedan ${e.restantes} intentos.`;
    case "bloqueado": {
      const min = Math.max(1, Math.ceil((e.segundos || 0) / 60));
      return en
        ? `Too many attempts. Try again in ${min} min.`
        : `Demasiados intentos. Inténtalo en ${min} min.`;
    }
    case "ya_existe":
      return en
        ? "An account already exists with this phone."
        : "Ya existe una cuenta con este teléfono. Llama al club si tienes problemas.";
    case "cliente_bloqueado":
      return en
        ? "You can't book. Call the club."
        : "No puedes reservar. Llama al club.";
    case "deuda_excesiva":
      return en
        ? `You have ${eur(e.deuda)} in pending debts (max ${eur(e.max)}). Call the club.`
        : `Tienes ${eur(e.deuda)} en deudas pendientes (máximo ${eur(e.max)}). Llama al club para resolverlas.`;
    case "sin_disponibilidad":
      return en ? "That slot was just taken." : "Ese hueco se acaba de ocupar.";
    case "limite_reservas":
      return en
        ? `You already have ${e.max} pending bookings.`
        : `Ya tienes ${e.max} reservas pendientes.`;
    case "no_encontrada":
      return en ? "Booking not found." : "No se ha encontrado la reserva.";
    case "ambiguo":
      return en
        ? "Several clients share that name."
        : "Hay varios clientes con ese nombre.";
    case "faltan_datos":
      return en ? "Fill in all fields." : "Rellena todos los campos.";
    case "captcha":
      return en ? "Verify you are human." : "Verifica que eres humano.";
    case "demasiadas_solicitudes":
      return en ? "Too many attempts." : "Demasiados intentos.";
    case "consentimiento":
      return en ? "Accept privacy policy." : "Acepta la privacidad.";
    case "cliente_existente":
      return en
        ? "Client already exists. Call club."
        : "Ya hay un cliente con esos datos. Llama al club.";
    case "deuda_pendiente":
      return en
        ? "Pending payment. Call club."
        : "Tienes un pago pendiente. Llama al club.";
    case "reservas_pagadas":
      return en
        ? "You have future paid bookings. Call the club."
        : "Tienes reservas futuras pagadas. Llama al club.";
    case "no_cancelable":
      return motivoTexto(e.motivo);
    case "no_modificable":
      return motivoModificarTexto(e.motivo);
    case "puntos_insuficientes":
      return t("fid.err.puntos");
    case "sin_premios_activos":
      return t("fid.err.sinPremios");
    case "error_servidor":
      return en
        ? "Server error. Please try again or call the club."
        : "Error interno del servidor. Inténtalo de nuevo o llámanos al 646 05 99 62.";
    case "method_not_allowed":
    case "accion_invalida":
    case "no_autorizado":
      return en
        ? "Unexpected error. Please call the club."
        : "Error inesperado. Llámanos al 646 05 99 62.";
    default:
      return en
        ? "Something went wrong."
        : "Algo ha fallado. Llámanos al 646 05 99 62.";
  }
}
function setStep(n) {
  document.querySelectorAll(".cl-step").forEach((el) => {
    const step = parseInt(el.dataset.step, 10);
    el.classList.toggle("cl-step-active", step === n);
    el.classList.toggle("cl-step-done", step < n);
    if (step === n) el.setAttribute("aria-current", "step");
    else el.removeAttribute("aria-current");
  });
}
function renderDiasScroll() {
  const cont = document.getElementById("clDias");
  if (!cont) return;
  const hoy = fechaLocalISO();
  const limite = sumarDiasISO(hoy, cfg.dias_max || 30);
  const fechas = [];
  let f = hoy;
  while (f <= limite) {
    fechas.push(f);
    f = sumarDiasISO(f, 1);
  }
  cont.innerHTML = fechas
    .map((iso) => {
      const d = fechaDesdeISO(iso);
      const ds = d
        .toLocaleDateString(idioma(), { weekday: "short" })
        .replace(".", "");
      const mes = d
        .toLocaleDateString(idioma(), { month: "short" })
        .replace(".", "");
      const esHoy = iso === hoy;
      const activo = iso === sel.fecha;
      const fechaLarga = d.toLocaleDateString(idioma(), {
        weekday: "long",
        day: "numeric",
        month: "long",
      });
      const aria = `${fechaLarga}${esHoy ? ", " + t("reservar.hoy") : ""}`;
      const badge = esHoy
        ? `<span class="cl-day-hoy-badge">${esc(t("reservar.hoy"))}</span>`
        : "";
      return `<button type="button" class="cl-day${activo ? " active" : ""}" data-fecha="${iso}" aria-pressed="${activo}" aria-label="${esc(aria)}">
        ${badge}
        <small>${esc(ds)}</small>
        <b>${d.getDate()}</b>
        <small>${esc(mes)}</small>
      </button>`;
    })
    .join("");
}
function marcarDiaActivo() {
  document.querySelectorAll(".cl-day").forEach((btn) => {
    const activo = btn.dataset.fecha === sel.fecha;
    btn.classList.toggle("active", activo);
    btn.setAttribute("aria-pressed", activo ? "true" : "false");
    if (activo)
      btn.scrollIntoView({
        inline: "center",
        block: "nearest",
        behavior: "smooth",
      });
  });
}

function renderDuraciones() {
  const durs = cfg.duraciones || [60, 90];
  if (!durs.includes(sel.dur)) {
    sel.dur = durs[0];
    sel.hora = null;
    document.getElementById("cardStep2").hidden = true;
    setStep(1);
  }
  document.getElementById("clDur").innerHTML = durs
    .map((d) => {
      const txt = duracionTxt(d);
      const aria =
        _idioma === "en" ? `Duration: ${txt}` : `Duración: ${txt}`;
      return `<button type="button" class="cl-dur${d === sel.dur ? " active" : ""}" data-dur="${d}" aria-pressed="${d === sel.dur}" aria-label="${esc(aria)}">${esc(txt)}</button>`;
    })
    .join("");
}

async function seleccionarDia(fecha, silent = false) {
  if (!silent) resetFlujo();
  document.getElementById("cardOk").hidden = true;
  if (sel.fecha !== fecha) {
    slotsDia = [];
    diaBloqueado = false;
  }
  sel.fecha = fecha;
  sel.hora = null;
  document.getElementById("cardDatos").hidden = false;
  document.getElementById("cardStep2").hidden = true;
  setStep(1);
  cerrarWaitlist();
  renderDuraciones();
  marcarDiaActivo();
  const dur = sel.dur;
  const slots = await cargarHuecos();
  if (sel.dur !== dur) renderHuecos();
  return slots;
}

async function cargarHuecos() {
  const cont = document.getElementById("clSlots");
  const fecha = sel.fecha;
  const req = ++reqHuecos;
  if (cacheHuecos.fecha === fecha && Date.now() - cacheHuecos.t < TTL_HUECOS) {
    cont.removeAttribute("aria-busy");
    slotsDia = cacheHuecos.data;
    diaBloqueado = Boolean(cacheHuecos.bloqueado);
    renderHuecos();
    return slotsDia;
  }
  cont.setAttribute("aria-busy", "true");
  cont.innerHTML = Array.from(
    { length: 8 },
    () => '<span class="gp-skel cl-slot-skel" aria-hidden="true"></span>',
  ).join("");
  try {
    const data = await rpc("web_disponibilidad", { p_fecha: fecha });
    if (req !== reqHuecos) return slotsDia;
    cont.removeAttribute("aria-busy");
    if (!data || !data.ok) {
      slotsDia = [];
      diaBloqueado = false;
      cont.innerHTML = `<p class="cl-empty">${t("reservar.error")} <button type="button" class="cl-link" data-reintentar>${t("reservar.reintentar")}</button></p>`;
      return slotsDia;
    }
    slotsDia = data.slots || [];
    diaBloqueado = diaRespuestaBloqueado(data);
    cacheHuecos = {
      fecha,
      t: Date.now(),
      data: slotsDia,
      bloqueado: diaBloqueado,
    };
    renderHuecos();
    return slotsDia;
  } catch (e) {
    if (req !== reqHuecos) return slotsDia;
    cont.removeAttribute("aria-busy");
    console.error(e);
    cont.innerHTML = `<p class="cl-empty">${t("reservar.error")} <button type="button" class="cl-link" data-reintentar>${t("reservar.reintentar")}</button></p>`;
    return slotsDia;
  }
}
function renderHuecos() {
  const cont = document.getElementById("clSlots");
  const candidatos = diaBloqueado
    ? []
    : slotsDia
        .filter((s) => !s.durs_validas || s.durs_validas.includes(sel.dur))
        .map((s) => ({
          hora: s.hora,
          op: (s.opciones || []).find((o) => o.dur === sel.dur),
          bloqueado: slotBloqueado(s),
        }))
        .filter((s) => (s.op && s.op.libres > 0) || !s.bloqueado);
  const todos = candidatos.filter((s) => horaReservable(sel.fecha, s.hora));

  if (sel.hora && !todos.some((s) => s.hora === sel.hora && s.op)) {
    sel.hora = null;
    sel.pistasDisponibles = [];
    sel.pistasSeleccionadas = [];
    document.getElementById("cardStep2").hidden = true;
    setStep(1);
  }

  if (!todos.length) {
    const porAntelacion =
      !diaBloqueado &&
      candidatos.length > 0 &&
      sel.fecha === fechaLocalISO();
    const sinParaDuracion =
      !diaBloqueado &&
      candidatos.length === 0 &&
      slotsDia.some((s) => !slotBloqueado(s));
    cont.innerHTML = porAntelacion
      ? `<p class="cl-empty">${t("reservar.antelacion", { min: duracionTxt(antMin()) })}${t("reservar.antelacion-llama")}</p>`
      : sinParaDuracion
        ? `<p class="cl-empty">${t("reservar.sin-disponibilidad-dur", { dur: duracionTxt(sel.dur) })}</p>`
        : `<p class="cl-empty">${t("reservar.sin-disponibilidad")}</p>`;
    return;
  }

  cont.innerHTML = todos
    .map((s) => {
      if (s.op) {
        const libres = s.op.libres || 1;
        const libresTxt = ` · ${libres} ${
          libres === 1
            ? t("reservar.numPistas.disponible")
            : t("reservar.numPistas.disponibles")
        }`;
        const urgencia =
          libres >= 3
            ? "libres-alto"
            : libres === 2
              ? "libres-medio"
              : "libres-bajo";

        const isHH = s.op.happy_hour;
        const hhClass = isHH ? " happy-hour" : "";
        const hhIcon = isHH
          ? `<span class="cl-slot-hh-tag">${s.op.happy_hour_tipo === "ultima" ? "ÚLTIMA PISTA" : "HAPPY HOUR"}</span>`
          : "";

        const hhLabel = isHH
          ? s.op.happy_hour_tipo === "ultima"
            ? _idioma === "en"
              ? ", last court"
              : ", última pista"
            : ", Happy Hour"
          : "";
        const ariaSlot = `${s.hora}, ${duracionTxt(sel.dur)}, ${eur(s.op.precio)}${libresTxt}${hhLabel}`;

        return `<button type="button" class="cl-slot ${urgencia}${hhClass}${s.hora === sel.hora ? " active" : ""}" data-hora="${esc(s.hora)}" data-precio="${esc(s.op.precio)}" data-libres="${libres}" aria-pressed="${s.hora === sel.hora}" aria-label="${esc(ariaSlot)}">${hhIcon}${esc(s.hora)}<span>${eur(s.op.precio)}${libresTxt}</span></button>`;
      }
      return `<button type="button" class="cl-slot cl-slot-ocupado" data-espera-hora="${esc(s.hora)}" aria-label="${esc(t("reservar.waitlist.cta"))} ${esc(s.hora)}">${esc(s.hora)}<span>${t("reservar.waitlist.cta")}</span></button>`;
    })
    .join("");
}
function abrirWaitlist(hora) {
  reqWaitlist += 1;
  waitlistHora = hora;
  if (ts.hostId === "cfTurnstileWaitlist") {
    if (ts.id !== null) {
      try {
        window.turnstile.remove(ts.id);
      } catch (e) {}
    }
    limpiarEstadoTurnstile();
    ts.hostId = null;
  }
  const form = document.getElementById("clWaitlistForm");
  form.innerHTML = `
    <p class="cl-waitlist-info">
      <i class="bi bi-info-circle" aria-hidden="true"></i>
      <span>${t("reservar.waitlist.promptShort", { hora, dur: duracionTxt(sel.dur), fecha: fechaWeb(sel.fecha) })}</span>
    </p>
    <div class="form-group">
      <label for="clWaitlistTel">${t("reservar.telefono")}</label>
      <input type="tel" id="clWaitlistTel" inputmode="tel" autocomplete="tel" maxlength="20" placeholder="600 123 456" />
    </div>
    <p id="cfTurnstileWaitlistHint" class="cl-hint-info" aria-live="polite" hidden></p>
    <div id="cfTurnstileWaitlist" class="cl-waitlist-turnstile" hidden></div>
    <div class="cl-waitlist-actions">
      <button type="button" class="btn-add blue" id="clWaitlistEnviar">${t("reservar.waitlist.enviar")}</button>
      <button type="button" class="btn-add gray" id="clWaitlistCancelar">${t("modal.cancel")}</button>
    </div>
    <p id="clWaitlistMsg" class="cl-hint" aria-live="polite"></p>
  `;
  form.hidden = false;
  document
    .getElementById("clWaitlistCancelar")
    .addEventListener("click", cerrarWaitlist);
  document
    .getElementById("clWaitlistEnviar")
    .addEventListener("click", enviarWaitlist);
  document.getElementById("clWaitlistTel").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      enviarWaitlist();
    }
  });
  form.scrollIntoView({ behavior: "smooth", block: "nearest" });
  iniciarTurnstile("cfTurnstileWaitlist");
  setTimeout(() => {
    const inp = document.getElementById("clWaitlistTel");
    if (inp) inp.focus();
  }, 100);
}
function cerrarWaitlist() {
  reqWaitlist += 1;
  waitlistHora = null;
  const btnEnviar = document.getElementById("clWaitlistEnviar");
  if (btnEnviar && btnEnviar.disabled) setBusy(btnEnviar, false);
  const btnCancel = document.getElementById("clWaitlistCancelar");
  if (btnCancel) btnCancel.disabled = false;
  if (
    ts.hostId === "cfTurnstileWaitlist" &&
    (ts.executing || ts.interactive || ts.token || ts.cancelWait)
  ) {
    reiniciarTurnstile();
  }
  const form = document.getElementById("clWaitlistForm");
  if (form) form.hidden = true;
}
async function enviarWaitlist() {
  const telInput = document.getElementById("clWaitlistTel");
  const msg = document.getElementById("clWaitlistMsg");
  const btn = document.getElementById("clWaitlistEnviar");
  const btnCancel = document.getElementById("clWaitlistCancelar");
  if (!telInput || !msg || !btn || btn.disabled) return;
  const raw = telInput.value.trim();
  if (!telefonoValido(raw)) {
    msg.style.color = "var(--red)";
    msg.textContent = t("reservar.waitlist.invalid");
    return;
  }
  if (!waitlistHora) return;
  const horaEnviar = waitlistHora;
  const fechaEnviar = sel.fecha;
  const durEnviar = sel.dur;
  const miReq = ++reqWaitlist;
  const miTsSeq = ++ts.seq;
  msg.textContent = "";
  setBusy(btn, true, SPIN + t("reservar.waitlist.enviando"));
  try {
    const token = await esperarTokenTurnstile(20000, miTsSeq);
    if (miReq !== reqWaitlist || ts.seq !== miTsSeq) return;
    if (!token) {
      msg.style.color = "var(--red)";
      msg.textContent = t("reservar.toast.captcha");
      return;
    }
    if (btnCancel) btnCancel.disabled = true;
    const res = await llamarEdge("lista_espera", {
      p_fecha: fechaEnviar,
      p_hora: horaEnviar,
      p_duracion: durEnviar,
      p_telefono: normalizarTelefono(raw),
      turnstile: token,
    });
    if (!res || !res.ok) {
      if (miReq === reqWaitlist && msg.isConnected) {
        msg.style.color = "var(--red)";
        msg.textContent = t("reservar.waitlist.error") + textoError(res);
      }
      return;
    }
    toast(t("reservar.waitlist.saved"));
    if (miReq === reqWaitlist) cerrarWaitlist();
  } catch (e) {
    if (miReq === reqWaitlist) errorRed(e);
  } finally {
    if (btn.isConnected && miReq === reqWaitlist && btn.disabled) {
      setBusy(btn, false);
    }
    if (btnCancel && btnCancel.isConnected && miReq === reqWaitlist) {
      btnCancel.disabled = false;
    }
    if (ts.seq === miTsSeq) {
      reiniciarTurnstile();
    }
  }
}
function renderSelectorPistasStep2() {
  const disponibles = sel.pistasDisponibles || [];
  if (!disponibles.length) return "";

  const multiples = disponibles.length > 1;
  const titulo = multiples
    ? t("reservar.pistas.label")
    : t("reservar.pistas.una");
  const hint = multiples ? `<small>${t("reservar.pistas.hint")}</small>` : "";

  const botones = disponibles
    .map((pista) => {
      const activa = sel.pistasSeleccionadas.includes(pista);
      const icono = activa ? "bi bi-check-square-fill" : "bi bi-square";
      const estadoTxt = activa
        ? _idioma === "en"
          ? "selected"
          : "seleccionada"
        : _idioma === "en"
          ? "available"
          : "disponible";
      return `<button type="button" class="cl-pista-btn${activa ? " active" : ""}" data-pista="${esc(pista)}" aria-pressed="${activa}" aria-label="${esc(`${pista}, ${estadoTxt}`)}">
        <span class="cl-pista-name">${esc(pista)}</span>
        <i class="${icono} cl-pista-check" aria-hidden="true"></i>
      </button>`;
    })
    .join("");

  return `<div class="cl-pistas-box">
    <div class="cl-pistas-header">
      <span>${titulo}</span>
      ${hint}
    </div>
    <div id="clPistasGrid" class="cl-pistas-grid" role="group" aria-label="${esc(titulo)}">
      ${botones}
    </div>
  </div>`;
}

function renderResumenPaso2() {
  if (
    sel.pistasDisponibles.length &&
    (!sel.pistasSeleccionadas.length ||
      !sel.pistasSeleccionadas.every((p) => sel.pistasDisponibles.includes(p)))
  ) {
    sel.pistasSeleccionadas = [sel.pistasDisponibles[0]];
  }
  sel.numPistas = sel.pistasSeleccionadas.length || 1;

  const actualizarTotalHtml = () => {
    const n = sel.pistasSeleccionadas.length || 1;
    const total = sel.precio * n;
    const txt =
      n > 1
        ? `${eur(total)} <small>(${n} × ${eur(sel.precio)})</small>`
        : eur(total);
    const elTotal = document.getElementById("clPrecioTotal");
    if (elTotal) {
      elTotal.innerHTML = `<i class="bi bi-currency-euro" aria-hidden="true"></i>${txt}`;
    }
  };

  const totalInicial = sel.precio * sel.numPistas;
  const totalTxt =
    sel.numPistas > 1
      ? `${eur(totalInicial)} <small>(${sel.numPistas} × ${eur(sel.precio)})</small>`
      : eur(totalInicial);

  document.getElementById("clResumen").innerHTML = `
    <span><i class="bi bi-calendar-event" aria-hidden="true"></i>${esc(fechaWeb(sel.fecha))}</span>
    <span><i class="bi bi-clock" aria-hidden="true"></i>${esc(sel.hora)} – ${minToTimeStr(timeToMin(sel.hora) + sel.dur)}</span>
    <span id="clPrecioTotal"><i class="bi bi-currency-euro" aria-hidden="true"></i>${totalTxt}</span>
    ${renderSelectorPistasStep2()}
  `;

  const gridPistas = document.getElementById("clPistasGrid");
  if (gridPistas) {
    gridPistas.addEventListener("click", (e) => {
      const btn = e.target.closest(".cl-pista-btn[data-pista]");
      if (!btn) return;
      const pista = btn.dataset.pista;
      const idx = sel.pistasSeleccionadas.indexOf(pista);
      if (idx >= 0) {
        if (sel.pistasSeleccionadas.length === 1) {
          toast(t("reservar.toast.choose-court"), "warn");
          return;
        }
        sel.pistasSeleccionadas.splice(idx, 1);
      } else {
        sel.pistasSeleccionadas.push(pista);
      }
      sel.numPistas = sel.pistasSeleccionadas.length;

      gridPistas.querySelectorAll(".cl-pista-btn").forEach((b) => {
        const nombrePista = b.dataset.pista || "";
        const activa = sel.pistasSeleccionadas.includes(nombrePista);
        b.classList.toggle("active", activa);
        b.setAttribute("aria-pressed", activa ? "true" : "false");
        const estadoTxt = activa
          ? _idioma === "en"
            ? "selected"
            : "seleccionada"
          : _idioma === "en"
            ? "available"
            : "disponible";
        b.setAttribute("aria-label", `${nombrePista}, ${estadoTxt}`);
        const ic = b.querySelector(".cl-pista-check");
        if (ic) {
          ic.className = `${activa ? "bi bi-check-square-fill" : "bi bi-square"} cl-pista-check`;
        }
      });
      actualizarTotalHtml();
      actualizarResumenConfirmar();
    });
  }
}

function actualizarResumenConfirmar() {
  const el = document.getElementById("clConfirmSummary");
  if (!el) return;
  if (flujo.fase !== "listo" || !sel.fecha || !sel.hora) {
    el.hidden = true;
    return;
  }
  const n = sel.pistasSeleccionadas.length || sel.numPistas || 1;
  const total = eur(sel.precio * n);
  const pistaTxt = sel.pistasSeleccionadas.length
    ? sel.pistasSeleccionadas.join(", ")
    : `${n} ${n === 1 ? (_idioma === "en" ? "court" : "pista") : (_idioma === "en" ? "courts" : "pistas")}`;
  el.innerHTML =
    `<span>${esc(fechaWeb(sel.fecha))} · ${esc(sel.hora)} (${sel.dur} min) · ${esc(pistaTxt)}</span>` +
    `<strong>${esc(total)}</strong>`;
  el.hidden = false;
}

function mostrarPaso2() {
  document.getElementById("cardDatos").hidden = true;
  document.getElementById("cardStep2").hidden = false;
  document.getElementById("cardOk").hidden = true;
  setStep(2);

  renderResumenPaso2();
  renderBloques();
  document
    .getElementById("cardStep2")
    .scrollIntoView({ behavior: "smooth", block: "nearest" });
  setTimeout(() => {
    if (flujo.fase === "tel") document.getElementById("clTel").focus();
    else if (flujo.fase === "existente")
      document.getElementById("clCodigoEx").focus();
    else if (flujo.fase === "nuevo")
      document.getElementById("clNombre").focus();
  }, 100);
}
function renderBloques() {
  document.getElementById("bloqueTel").hidden = flujo.fase !== "tel";
  document.getElementById("bloqueExistente").hidden =
    flujo.fase !== "existente";
  document.getElementById("bloqueNuevo").hidden = flujo.fase !== "nuevo";
  document.getElementById("bloqueConfirmar").hidden = !(
    flujo.fase === "nuevo" || flujo.fase === "listo"
  );
  document.getElementById("clHola").hidden = flujo.fase !== "listo";
  if (!document.getElementById("bloqueConfirmar").hidden)
    iniciarTurnstile("cfTurnstile");
  if (flujo.fase === "listo") {
    const txtSalir = _idioma === "en" ? "Log out" : "Salir";
    const holaEl = document.getElementById("clHola");
    holaEl.innerHTML =
      `<span class="cl-hola-txt"><i class="bi bi-person" aria-hidden="true"></i>${t("mis-reservas.hola", { nombre: `<b>${esc(flujo.nombre)}</b>` })}</span>` +
      `<button type="button" id="btnSalirPaso2" class="cl-hola-salir"><i class="bi bi-box-arrow-right" aria-hidden="true"></i>${esc(txtSalir)}</button>`;
    const btnSalirPaso2 = document.getElementById("btnSalirPaso2");
    if (btnSalirPaso2) {
      btnSalirPaso2.addEventListener("click", () => {
        cerrarSesionCliente();
        const telEl = document.getElementById("clTel");
        if (telEl) telEl.focus();
      });
    }
  }
  actualizarResumenConfirmar();
}
function volverPaso1() {
  reqConfirmar += 1;
  const btnConfirmar = document.getElementById("btnConfirmar");
  if (btnConfirmar && btnConfirmar.disabled) setBusy(btnConfirmar, false);
  const btnVolver = document.getElementById("btnVolverPaso1");
  if (btnVolver) btnVolver.disabled = false;
  if (
    ts.hostId === "cfTurnstile" &&
    (ts.executing || ts.interactive || ts.token || ts.cancelWait)
  ) {
    reiniciarTurnstile();
  }
  document.getElementById("cardStep2").hidden = true;
  document.getElementById("cardDatos").hidden = false;
  setStep(1);
  document
    .getElementById("cardDatos")
    .scrollIntoView({ behavior: "smooth", block: "start" });
  setTimeout(() => {
    const a = document.querySelector(".cl-day.active");
    if (a) a.focus();
  }, 350);
}
function resetFlujo(forzar = false) {
  reqConfirmar += 1;
  const btnConfirmar = document.getElementById("btnConfirmar");
  if (btnConfirmar && btnConfirmar.disabled) setBusy(btnConfirmar, false);
  const btnVolver = document.getElementById("btnVolverPaso1");
  if (btnVolver) btnVolver.disabled = false;
  if (
    ts.hostId === "cfTurnstile" &&
    (ts.executing || ts.interactive || ts.token || ts.cancelWait)
  ) {
    reiniciarTurnstile();
  }
  if (!forzar && cuenta) {
    sincronizarFlujoConCuenta();
  } else {
    flujo.fase = "tel";
    flujo.codigo = "";
    flujo.nombre = "";
  }
  ["clCodigoEx", "clNombre", "clCodigoNew", "clCodigoNew2"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.value = "";
  });
  const chk = document.getElementById("clConsent");
  if (chk) chk.checked = false;
  renderBloques();
}

async function continuarTelefono() {
  if (!telefonoValido(document.getElementById("clTel").value))
    return toast(t("reservar.toast.phone-invalid"), "warn");
  const tel = normalizarTelefono(document.getElementById("clTel").value);
  const btn = document.getElementById("btnTel");
  setBusy(btn, true, SPIN + t("reservar.checking"));
  try {
    const res = await conReintento(() =>
      llamarEdge("estado", { p_telefono: tel }),
    );
    if (!res || !res.ok) return toast(textoError(res), "warn");
    flujo.tel = tel;
    let emailLocal = "";
    try {
      emailLocal = localStorage.getItem("gp-email-" + tel) || "";
    } catch (e) {}
    flujo.email = emailLocal || "";
    flujo.fase = res.con_codigo ? "existente" : "nuevo";
    renderBloques();
    setTimeout(
      () =>
        document
          .getElementById(res.con_codigo ? "clCodigoEx" : "clNombre")
          .focus(),
      60,
    );
  } catch (e) {
    errorRed(e);
  } finally {
    setBusy(btn, false);
  }
}
async function entrarExistente() {
  const cod = document.getElementById("clCodigoEx").value.trim();
  if (!cod) return toast(t("reservar.toast.code-empty"), "warn");
  const btn = document.getElementById("btnEntrar");
  setBusy(btn, true, SPIN + t("reservar.entering"));
  try {
    const res = await conReintento(() =>
      llamarEdge("identificar", { p_ident: flujo.tel, p_codigo: cod }),
    );
    if (!res || !res.ok) {
      toast(textoError(res), res && res.error === "bloqueado" ? "err" : "warn");
      return;
    }
    establecerCuenta(flujo.tel, cod, res.nombre);
    document.getElementById("clCodigoEx").value = "";
    renderBloques();
  } catch (e) {
    errorRed(e);
  } finally {
    setBusy(btn, false);
  }
}
async function confirmarReserva() {
  if (!sel.hora) return toast(t("reservar.toast.choose-hour"), "warn");
  if (sel.pistasDisponibles.length > 0 && !sel.pistasSeleccionadas.length) {
    return toast(t("reservar.toast.choose-court"), "warn");
  }
  if (!horaReservable(sel.fecha, sel.hora)) {
    toast(
      textoAntelacion(sel.fecha, sel.hora) + t("reservar.antelacion-llama"),
      "err",
    );
    sel.hora = null;
    sel.pistasDisponibles = [];
    sel.pistasSeleccionadas = [];
    document.getElementById("cardStep2").hidden = true;
    setStep(1);
    renderHuecos();
    return;
  }
  let nombre = flujo.nombre;
  let codigo = flujo.codigo;
  if (flujo.fase === "nuevo") {
    nombre = document
      .getElementById("clNombre")
      .value.trim()
      .replace(/\s+/g, " ");
    const c1 = document.getElementById("clCodigoNew").value.trim();
    const c2 = document.getElementById("clCodigoNew2").value.trim();
    if (nombre.split(" ").length < 2)
      return toast(t("reservar.toast.name-required"), "warn");
    if (c1.length < 6) return toast(t("reservar.toast.code-short"), "warn");
    if (c1 !== c2) return toast(t("reservar.toast.code-mismatch"), "warn");
    if (!document.getElementById("clConsent").checked)
      return toast(t("reservar.toast.privacy-required"), "warn");
    codigo = c1;
  }
  const btn = document.getElementById("btnConfirmar");
  const btnVolver = document.getElementById("btnVolverPaso1");
  if (!btn || btn.disabled) return;
  const fechaEnviar = sel.fecha;
  const horaEnviar = sel.hora;
  const durEnviar = sel.dur;
  const pistasEnviar = sel.pistasSeleccionadas.length
    ? [...sel.pistasSeleccionadas]
    : undefined;
  const numPistasEnviar = pistasEnviar
    ? pistasEnviar.length
    : sel.numPistas || 1;
  const telEnviar = flujo.tel;
  const consentimiento =
    flujo.fase === "nuevo" && document.getElementById("clConsent").checked;
  const miReq = ++reqConfirmar;
  const miTsSeq = TURNSTILE_SITEKEY ? ++ts.seq : null;
  setBusy(btn, true, SPIN + t("reservar.booking"));
  try {
    const token = TURNSTILE_SITEKEY
      ? await esperarTokenTurnstile(20000, miTsSeq)
      : "";
    if (
      miReq !== reqConfirmar ||
      (miTsSeq !== null && ts.seq !== miTsSeq)
    ) {
      return;
    }
    if (TURNSTILE_SITEKEY && !token) {
      toast(t("reservar.toast.captcha"), "warn");
      return;
    }
    if (btnVolver) btnVolver.disabled = true;
    const res = await llamarEdge("reservar", {
      p_telefono: telEnviar,
      p_nombre: nombre,
      p_codigo: codigo,
      p_fecha: fechaEnviar,
      p_hora: horaEnviar,
      p_duracion: durEnviar,
      p_num_pistas: numPistasEnviar,
      p_pistas: pistasEnviar,
      turnstile: token,
      consentimiento,
    });
    if (!res || !res.ok) {
      if (miReq !== reqConfirmar) return;
      console.error("[reservar] respuesta fallida:", res);
      toast(textoError(res), "err");
      if (
        res &&
        (res.error === "sin_disponibilidad" || res.error === "hora_pasada")
      ) {
        sel.hora = null;
        sel.pistasDisponibles = [];
        sel.pistasSeleccionadas = [];
        document.getElementById("cardStep2").hidden = true;
        setStep(1);
        cargarHuecos();
      }
      if (
        res &&
        (res.error === "codigo_incorrecto" || res.error === "bloqueado")
      ) {
        if (cuenta && cuenta.ident === telEnviar) {
          cerrarSesionCliente();
        } else {
          resetFlujo(true);
        }
      } else if (res && res.error === "cliente_existente") {
        resetFlujo(true);
      }
      return;
    }
    const arr =
      res.reservas && res.reservas.length ? res.reservas : [res.reserva];
    establecerCuenta(telEnviar, codigo, arr[0].nombre);
    if (res.email) flujo.email = res.email;
    mostrarExito(arr);
  } catch (err) {
    if (miReq !== reqConfirmar) return;
    const msg = String((err && err.message) || "");
    if (/antelacion_insuficiente/i.test(msg)) {
      toast(
        textoAntelacion(fechaEnviar, horaEnviar) + t("reservar.antelacion-llama"),
        "err",
      );
      sel.hora = null;
      sel.pistasDisponibles = [];
      sel.pistasSeleccionadas = [];
      document.getElementById("cardStep2").hidden = true;
      setStep(1);
      cargarHuecos();
    } else if (err && err.code === "23P01") {
      toast(textoError({ error: "sin_disponibilidad" }), "err");
      sel.hora = null;
      sel.pistasDisponibles = [];
      sel.pistasSeleccionadas = [];
      document.getElementById("cardStep2").hidden = true;
      setStep(1);
      cargarHuecos();
    } else {
      errorRed(err);
    }
  } finally {
    if (miReq === reqConfirmar && btn.disabled) {
      setBusy(btn, false);
    }
    if (miReq === reqConfirmar && btnVolver) {
      btnVolver.disabled = false;
    }
    if (miTsSeq !== null && ts.seq === miTsSeq) {
      reiniciarTurnstile();
    }
  }
}
function mostrarExito(reservas) {
  const lista = Array.isArray(reservas) ? reservas : [reservas];
  const pistasUnicas = [...new Set(lista.map((r) => r.pista).filter(Boolean))];
  ultimaReserva = {
    ...lista[0],
    pista: pistasUnicas.join(", "),
  };
  document.getElementById("cardDatos").hidden = true;
  document.getElementById("cardStep2").hidden = true;
  const total = lista.reduce((s, r) => s + (Number(r.precio) || 0), 0);
  const pistasHtml = lista
    .map(
      (r) =>
        `<div><i class="bi bi-geo-alt" aria-hidden="true"></i>${esc(r.pista)}</div>`,
    )
    .join("");
  const precioHtml =
    lista.length > 1
      ? `${eur(total)} · ${t("reservar.pago")} <small>(${lista.length} × ${eur(lista[0].precio)})</small>`
      : `${eur(total)} · ${t("reservar.pago")}`;
  document.getElementById("okDetalle").innerHTML = `
    <div><i class="bi bi-calendar-event" aria-hidden="true"></i>${esc(fechaWeb(lista[0].fecha))}</div>
    <div><i class="bi bi-clock" aria-hidden="true"></i>${esc(lista[0].hora)} – ${minToTimeStr(timeToMin(lista[0].hora) + lista[0].duracion)} (${esc(duracionTxt(lista[0].duracion))})</div>
    ${pistasHtml}
    <div><i class="bi bi-currency-euro" aria-hidden="true"></i>${precioHtml}</div>
    <div><i class="bi bi-check-circle" aria-hidden="true"></i>${t("mis-reservas.confirmada")}</div>
  `;
  const msgEmail = document.getElementById("msgEmail");
  const btnMail = document.getElementById("btnEnviarEmail");
  if (msgEmail) {
    msgEmail.innerText = "";
    msgEmail.style.color = "";
  }
  if (btnMail) {
    btnMail.disabled = false;
    btnMail.innerHTML = `<i class="bi bi-envelope-check" aria-hidden="true"></i><span>${t("reservar.enviarEmail")}</span>`;
    btnMail.dataset.enviado = "";
  }
  let emailLocal = "";
  try {
    emailLocal = flujo.tel
      ? localStorage.getItem("gp-email-" + flujo.tel) || ""
      : "";
  } catch (e) {}
  const emailGuardado = (flujo && flujo.email) || emailLocal || "";
  const inputEmail = document.getElementById("clEmail");
  if (inputEmail) {
    inputEmail.value = emailGuardado;
    inputEmail.disabled = false;
  }
  const n = document.getElementById("cardOk");
  n.hidden = false;
  setStep(3);
  n.scrollIntoView({ behavior: "smooth", block: "nearest" });
  sel.hora = null;
  cacheHuecos.t = 0;
  cargarHuecos();
  mostrarResena();
}
let resenaValidadaServidor = false;

function _obtenerUrlResena() {
  const url =
    typeof GOOGLE_REVIEW_URL !== "undefined" ? String(GOOGLE_REVIEW_URL) : "";
  if (!url || url.includes("REEMPLAZA")) return "";
  return url;
}

function _resenaOcultaGlobal() {
  if (resenaValidadaServidor) return true;
  if (typeof fidData !== "undefined" && fidData && fidData.resena_validada) {
    resenaValidadaServidor = true;
    return true;
  }
  try {
    if (localStorage.getItem("gp-review-dismissed")) return true;
  } catch (e) {}
  return false;
}

function _sincronizarEstadoResenaServidor(data) {
  if (data && data.resena_validada) {
    resenaValidadaServidor = true;
    document.querySelectorAll(".cl-review-card").forEach((c) => {
      c.hidden = true;
    });
  }
}

function _configurarTarjetaResena(id) {
  const card = document.getElementById(id);
  if (!card) return;
  const url = _obtenerUrlResena();
  if (!url || _resenaOcultaGlobal()) {
    card.hidden = true;
    return;
  }
  card.querySelectorAll("[data-review-cta], [data-review-star]").forEach((a) => {
    a.href = url;
  });
  card.querySelectorAll("[data-review-star]").forEach((a) => {
    const n = a.getAttribute("data-review-star") || "5";
    a.setAttribute("aria-label", t("resena.starsAria", { n }));
  });
  const body = card.querySelector("[data-review-body]");
  const thanks = card.querySelector("[data-review-thanks]");
  if (body) body.hidden = false;
  if (thanks) thanks.hidden = true;
  card.hidden = false;
}

function mostrarResena() {
  _configurarTarjetaResena("bloqueResena");
}

function actualizarResenaMis(data) {
  _sincronizarEstadoResenaServidor(data);
  _configurarTarjetaResena("misResenaCard");
}

function actualizarResenaFid(data) {
  _sincronizarEstadoResenaServidor(data);
  _configurarTarjetaResena("fidResenaCard");
}

async function compartir() {
  if (!ultimaReserva) return;
  const r = ultimaReserva;
  const texto = t("reservar.shareTexto", {
    fecha: fechaWeb(r.fecha),
    hora: r.hora,
    pista: r.pista,
  });
  if (navigator.share) {
    try {
      await navigator.share({
        title: "Geopadel",
        text: texto,
        url: location.origin,
      });
    } catch (e) {}
  } else {
    try {
      await navigator.clipboard.writeText(texto);
      toast(t("reservar.toast.copied"));
    } catch (e) {
      toast(t("reservar.toast.copy-error"), "err");
    }
  }
}
async function guardarEmail() {
  const input = document.getElementById("clEmail");
  const msg = document.getElementById("msgEmail");
  const btn = document.getElementById("btnEnviarEmail");
  const email = input.value.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    msg.style.color = "var(--red)";
    msg.innerText = t("reservar.emailInvalido");
    return;
  }
  if (!flujo.tel || !flujo.codigo) return;
  setBusy(btn, true, SPIN + t("reservar.guardando"));
  try {
    const r = await llamarEdge("guardar_email", {
      p_ident: flujo.tel,
      p_codigo: flujo.codigo,
      p_email: email,
    });
    if (!r || !r.ok) {
      msg.style.color = "var(--red)";
      msg.innerText = r && r.error ? textoError(r) : t("reservar.emailError");
      return;
    }
    flujo.email = email;
    try {
      localStorage.setItem("gp-email-" + flujo.tel, email);
    } catch (e) {}
    msg.style.color = "var(--green)";
    msg.innerText = t("reservar.emailGuardado");
    btn.dataset.enviado = "1";
    btn.disabled = true;
    btn.innerHTML = `<i class="bi bi-check-lg" aria-hidden="true"></i><span>${t("reservar.emailGuardadoBtn")}</span>`;
    input.disabled = true;
  } catch (err) {
    console.error(err);
    msg.style.color = "var(--red)";
    msg.innerText = t("reservar.emailError");
  } finally {
    if (btn.dataset.enviado !== "1") setBusy(btn, false);
  }
}

async function suscribirPush() {
  if (!ultimaReserva) return;
  if (!VAPID_PUBLIC_KEY) return;
  const [a, m, d] = ultimaReserva.fecha.split("-").map(Number);
  const [hh, mm] = ultimaReserva.hora.split(":").map(Number);
  const inicioUTC = Date.UTC(a, m - 1, d, hh, mm);
  if (inicioUTC - ahoraMadrid().msUTC < 2 * 60 * 60 * 1000)
    return toast(t("reservar.toast.push-soon"), "warn");
  if (!("serviceWorker" in navigator) || !("PushManager" in window))
    return toast(t("reservar.toast.push-unsupported"), "warn");
  try {
    const permiso = await Notification.requestPermission();
    if (permiso !== "granted")
      return toast(t("reservar.toast.push-denied"), "warn");
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: VAPID_PUBLIC_KEY,
    });
    const res = await llamarEdge("push_suscribir", {
      p_telefono: flujo.tel,
      p_codigo: flujo.codigo,
      endpoint: sub.endpoint,
      auth: btoa(String.fromCharCode(...new Uint8Array(sub.getKey("auth")))),
      p256dh: btoa(
        String.fromCharCode(...new Uint8Array(sub.getKey("p256dh"))),
      ),
    });
    if (!res || !res.ok) throw new Error((res && res.error) || "no_autorizado");
    toast(t("reservar.toast.push-ok"));
  } catch (err) {
    console.error(err);
    toast(t("reservar.toast.push-error") + (err.message || err), "err");
  }
}
function cambiarPestana(tab) {
  document
    .querySelectorAll(".tab-content")
    .forEach((el) => el.classList.remove("active"));
  document.querySelectorAll(".app-nav .nav-tab").forEach((el) => {
    el.classList.remove("active");
    el.removeAttribute("aria-current");
  });
  document.getElementById("tab-" + tab).classList.add("active");
  const nav = document.getElementById("nav-" + tab);
  if (nav) {
    nav.classList.add("active");
    nav.setAttribute("aria-current", "page");
  }
  document.title =
    "Geopadel · " +
    (tab === "mis"
      ? t("mis-reservas.titulo")
      : tab === "puntos"
        ? t("fid.titulo")
        : t("reservar.titulo"));
  window.scrollTo({ top: 0 });
  if (tab === "reservar" && sel.fecha) cargarHuecos();
  if (tab === "mis" && cuenta) cargarMisReservas(cuenta.ident, cuenta.codigo);
  if (tab === "puntos") actualizarVistaPuntos();
}

function mostrarMisEstado(estado) {
  const login = document.getElementById("cardMisLogin");
  const skel = document.getElementById("cardMisSkeleton");
  const lista = document.getElementById("cardMisLista");
  if (skel) {
    skel.hidden = estado !== "loading";
    skel.dataset.ready = estado === "loading" ? "0" : "1";
  }
  if (login) login.hidden = estado !== "login";
  if (lista) lista.hidden = estado !== "logged";
}
function mostrarMis(logged) {
  mostrarMisEstado(logged ? "logged" : "login");
}
function resetMisLogin() {
  mis.tel = "";
  mis.codigo = "";
  mis.nombre = "";
  ["misTel", "misCodigo", "misNombre", "misCodigoNew", "misCodigoNew2"].forEach(
    (id) => {
      const e = document.getElementById(id);
      if (e) e.value = "";
    },
  );
  if (document.getElementById("misConsent"))
    document.getElementById("misConsent").checked = false;
  document.getElementById("misBloqueTel").hidden = false;
  document.getElementById("misBloqueExistente").hidden = true;
  document.getElementById("misBloqueNuevo").hidden = true;
  const msg = document.getElementById("msgMis");
  msg.innerText = "";
  msg.className = "msg-inline";
  setTimeout(() => {
    const telInput = document.getElementById("misTel");
    if (telInput && telInput.offsetParent !== null) telInput.focus();
  }, 100);
}
function mostrarBloqueMis(bloque) {
  document.getElementById("misBloqueTel").hidden = bloque !== "tel";
  document.getElementById("misBloqueExistente").hidden = bloque !== "existente";
  document.getElementById("misBloqueNuevo").hidden = bloque !== "nuevo";
  setTimeout(() => {
    if (bloque === "tel") document.getElementById("misTel").focus();
    else if (bloque === "existente")
      document.getElementById("misCodigo").focus();
    else if (bloque === "nuevo") document.getElementById("misNombre").focus();
  }, 80);
}
async function misContinuarTelefono() {
  if (!telefonoValido(document.getElementById("misTel").value))
    return toast(t("reservar.toast.phone-invalid"), "warn");
  const tel = normalizarTelefono(document.getElementById("misTel").value);
  const btn = document.getElementById("misBtnTel");
  setBusy(btn, true, SPIN + t("reservar.checking"));
  try {
    const r = await conReintento(() =>
      llamarEdge("estado", { p_telefono: tel }),
    );
    if (!r || !r.ok) return toast(textoError(r), "warn");
    mis.tel = tel;
    mostrarBloqueMis(r.con_codigo ? "existente" : "nuevo");
  } catch (e) {
    errorRed(e);
  } finally {
    setBusy(btn, false);
  }
}
async function misEntrarExistente() {
  const cod = document.getElementById("misCodigo").value.trim();
  if (!cod) return toast(t("reservar.toast.code-empty"), "warn");
  await cargarMisReservas(mis.tel, cod);
}
async function cargarMisReservas(ident, codigo) {
  const btn = document.getElementById("misBtnEntrar");
  const msg = document.getElementById("msgMis");
  const tieneCache =
    Array.isArray(window.__misReservasCache) &&
    window.__misReservasCache.length > 0;
  const esSesionActiva = Boolean(
    cuenta && cuenta.ident === ident && cuenta.codigo === codigo,
  );
  if (esSesionActiva && !tieneCache) {
    mostrarMisEstado("loading");
  }
  setBusy(btn, true, SPIN + t("mis-reservas.cargando"));
  msg.innerText = "";
  msg.className = "msg-inline";
  try {
    const res = await conReintento(() =>
      llamarEdge("mis_reservas", { p_ident: ident, p_codigo: codigo }),
    );
    if (!res || !res.ok) {
      if (esErrorAuthSesion(res) && cuenta && cuenta.ident === ident) {
        cerrarSesionCliente();
      } else if (esSesionActiva && !tieneCache) {
        mostrarMisEstado("login");
      }
      msg.className = "msg-inline msg-error";
      msg.innerText = textoError(res);
      return;
    }
    establecerCuenta(ident, codigo, res.nombre);
    window.__misReservasCache = res.reservas || [];
    document.getElementById("misCodigo").value = "";
    dibujarMisReservas(res);
    mostrarMisEstado("logged");
    if (fidData) mostrarFidEstado("logged");
  } catch (e) {
    if (esSesionActiva && !tieneCache) mostrarMisEstado("login");
    errorRed(e);
  } finally {
    setBusy(btn, false);
  }
}
async function misCrearCuenta() {
  const nombre = document
    .getElementById("misNombre")
    .value.trim()
    .replace(/\s+/g, " ");
  const c1 = document.getElementById("misCodigoNew").value.trim();
  const c2 = document.getElementById("misCodigoNew2").value.trim();
  if (nombre.split(" ").length < 2)
    return toast(t("reservar.toast.name-required"), "warn");
  if (c1.length < 6) return toast(t("reservar.toast.code-short"), "warn");
  if (c1 !== c2) return toast(t("reservar.toast.code-mismatch"), "warn");
  if (!document.getElementById("misConsent").checked)
    return toast(t("reservar.toast.privacy-required"), "warn");
  const btn = document.getElementById("misBtnCrear");
  setBusy(btn, true, SPIN + t("reservar.creandoCuenta"));
  try {
    const r = await llamarEdge("crear_cuenta", {
      p_telefono: mis.tel,
      p_nombre: nombre,
      p_codigo: c1,
      consentimiento: true,
    });
    if (!r || !r.ok) {
      toast(textoError(r), "err");
      return;
    }
    toast(t("reservar.cuentaCreada"));
    await cargarMisReservas(mis.tel, c1);
  } catch (e) {
    errorRed(e);
  } finally {
    setBusy(btn, false);
  }
}

function agruparReservas(lista) {
  const out = [];
  const seen = {};
  lista.forEach((r) => {
    if (r.serie) {
      const clave = `${r.serie}|${r.pista}|${r.hora}`;
      if (!seen[clave]) {
        seen[clave] = {
          ...r,
          ids: [r.id],
          fechas: [r.fecha],
          repeticion: true,
        };
        out.push(seen[clave]);
      } else {
        seen[clave].ids.push(r.id);
        seen[clave].fechas.push(r.fecha);
      }
    } else {
      out.push({ ...r, ids: [r.id], fechas: [r.fecha], repeticion: false });
    }
  });
  return out;
}

function dibujarMisReservas(data) {
  document.getElementById("misHola").innerHTML = t("mis-reservas.hola", {
    nombre: `<b>${esc(data.nombre)}</b>`,
  });
  const lista = data.reservas || [];
  const grupos = agruparReservas(lista);
  document.getElementById("misLista").innerHTML = grupos.length
    ? grupos
        .map((g) => {
          const fin = minToTimeStr(timeToMin(g.hora) + g.duracion);
          const tipoChip =
            g.tipo && g.tipo !== "Normal"
              ? `<span class="chip">${esc(g.tipo === "Pena" ? "Peña" : g.tipo)}</span>`
              : "";
          const entidad =
            g.nombre_entidad || (g.cliente && g.cliente !== data.nombre);
          const entidadChip = entidad
            ? `<span class="chip chip-entidad"><i class="bi bi-people" aria-hidden="true"></i>${esc(g.nombre_entidad || g.cliente)}</span>`
            : "";
          const confirmada = `<span class="badge-confirmada"><i class="bi bi-check-lg" aria-hidden="true"></i>${t("mis-reservas.confirmada")}</span>`;
          let fechaTxt = esc(fechaWeb(g.fecha));
          let acciones = "";
          if (g.repeticion) {
            const fechas = g.fechas || [];
            const ids = g.ids || [];
            const hoy = fechaLocalISO();
            let idx = -1;
            for (let i = 0; i < fechas.length; i++) {
              if (fechas[i] >= hoy && (idx < 0 || fechas[i] < fechas[idx]))
                idx = i;
            }
            const repetir = `<button type="button" class="btn-add gray" data-repetir="${esc(g.id)}" data-fecha="${esc(g.fecha)}" data-hora="${esc(g.hora)}" data-dur="${esc(g.duracion)}" data-pista="${esc(g.pista)}"><i class="bi bi-repeat" aria-hidden="true"></i>${t("mis-reservas.repetir")}</button>`;
            fechaTxt = `<span class="repetir-fechas-txt"><i class="bi bi-repeat repetir-icon"></i> ${t("mis-reservas.todos")} ${fechas.length} semanas</span>`;
            acciones =
              idx >= 0
                ? `<div class="cl-res-acciones"><button type="button" class="btn-add danger" data-cancelar="${esc(ids[idx])}"><i class="bi bi-trash3" aria-hidden="true"></i>${t("mis-reservas.cancelar")} (${esc(fechaWeb(fechas[idx]))})</button>${repetir}</div><p class="cl-hint">${t("mis-reservas.recurrente", { n: fechas.length })}</p>`
                : `<div class="cl-res-acciones">${repetir}</div><p class="cl-hint">${t("mis-reservas.recurrente", { n: fechas.length })}</p>`;
          } else {
            const repetir = `<button type="button" class="btn-add gray" data-repetir="${esc(g.id)}" data-fecha="${esc(g.fecha)}" data-hora="${esc(g.hora)}" data-dur="${esc(g.duracion)}" data-pista="${esc(g.pista)}"><i class="bi bi-repeat" aria-hidden="true"></i>${t("mis-reservas.repetir")}</button>`;
            const modificar = g.motivo
              ? ""
              : `<button type="button" class="btn-add gray" data-modificar="${esc(g.id)}"><i class="bi bi-pencil-square" aria-hidden="true"></i>${t("mis-reservas.modificar")}</button>`;
            acciones = g.motivo
              ? `<p class="cl-hint cl-hint-mb">${esc(motivoTexto(g.motivo))}</p><div class="cl-res-acciones">${repetir}</div>`
              : `<div class="cl-res-acciones"><button type="button" class="btn-add danger" data-cancelar="${esc(g.id)}"><i class="bi bi-trash3" aria-hidden="true"></i>${t("mis-reservas.cancelar")}</button>${modificar}${repetir}</div>`;
          }
          return `<article class="cl-res"><div class="cl-res-top"><b>${fechaTxt}</b><div class="cl-res-badges">${entidadChip} ${tipoChip} ${confirmada}</div></div><div class="cl-res-info"><span><i class="bi bi-clock" aria-hidden="true"></i>${esc(g.hora)} – ${fin}</span><span><i class="bi bi-geo-alt" aria-hidden="true"></i>${esc(g.pista)}</span><span><i class="bi bi-currency-euro" aria-hidden="true"></i>${eur(g.precio)}</span></div>${acciones}</article>`;
        })
        .join("")
    : `<p class="cl-empty">${t("mis-reservas.vacio")}</p>`;
  actualizarResenaMis(data);
}

async function repetirReserva(btn) {
  if (!cuenta) return;
  flujo.tel = cuenta.ident;
  flujo.codigo = cuenta.codigo;
  flujo.nombre = cuenta.nombre;
  flujo.fase = "listo";
  sel.dur = parseInt(btn.dataset.dur, 10) || 90;
  if (!cfg.duraciones.includes(sel.dur)) sel.dur = cfg.duraciones[0];
  renderDuraciones();
  cambiarPestana("reservar");
  const hoy = fechaLocalISO();
  let f = sumarDiasISO(btn.dataset.fecha, 7);
  while (f < hoy) f = sumarDiasISO(f, 7);
  const r = await seleccionarDia(f, true);
  const hora = btn.dataset.hora;
  const pistaPreferida = btn.dataset.pista || "";
  const existe = (r || []).some(
    (s) => s.hora === hora && (s.opciones || []).some((o) => o.dur === sel.dur),
  );
  if (existe) {
    sel.hora = hora;
    const op = (r.find((s) => s.hora === hora).opciones || []).find(
      (o) => o.dur === sel.dur,
    );
    const pistas = obtenerPistasOpcion(op);
    sel.precio = Number((op && op.precio) || 0);
    sel.pistasDisponibles = pistas;
    sel.pistasSeleccionadas =
      pistaPreferida && pistas.includes(pistaPreferida)
        ? [pistaPreferida]
        : pistas.length
          ? [pistas[0]]
          : [];
    sel.numPistasDisponibles = pistas.length || Number((op && op.libres) || 1);
    sel.numPistas = sel.pistasSeleccionadas.length || 1;
    renderHuecos();
    mostrarPaso2();
  } else {
    toast(t("reservar.toast.noSlotNextWeek"), "warn");
    renderHuecos();
  }
}
function abrirModalModificar(r) {
  const dlg = document.getElementById("modalModificarReserva");
  if (!dlg || !r) return;
  modReserva = r;
  modSlotsCache = [];

  const fin = minToTimeStr(timeToMin(r.hora) + r.duracion);
  document.getElementById("modActual").innerHTML =
    `${esc(fechaWeb(r.fecha))} · ${esc(r.hora)} – ${fin} · ${esc(r.pista)} (${eur(r.precio)})` +
    `<small>${esc(duracionTxt(r.duracion))}</small>`;

  const inpFecha = document.getElementById("modFecha");
  const hoy = fechaLocalISO();
  inpFecha.min = hoy;
  inpFecha.max = sumarDiasISO(hoy, cfg.dias_max || 30);
  inpFecha.value = r.fecha;

  rellenarDuracionesModificar();
  const selDur = document.getElementById("modDuracion");
  if (selDur && !cfg.duraciones.includes(r.duracion)) {
    selDur.insertAdjacentHTML(
      "afterbegin",
      `<option value="${r.duracion}" selected>${esc(duracionTxt(r.duracion))}</option>`,
    );
  }

  const msg = document.getElementById("modMsg");
  if (msg) msg.innerText = "";

  const wrapPistas = document.getElementById("modPistaWrap");
  const contPistas = document.getElementById("modPistas");
  if (wrapPistas) wrapPistas.hidden = true;
  if (contPistas) contPistas.innerHTML = "";

  dlg.showModal();
  cargarHorasModificar();
}
function rellenarDuracionesModificar() {
  const el = document.getElementById("modDuracion");
  if (!el) return;
  const durs = cfg.duraciones || [60, 90];
  el.innerHTML = durs
    .map((d) => `<option value="${d}">${esc(duracionTxt(d))}</option>`)
    .join("");
  if (modReserva && durs.includes(modReserva.duracion))
    el.value = String(modReserva.duracion);
}

function renderPistasModificar(hora) {
  const wrap = document.getElementById("modPistaWrap");
  const cont = document.getElementById("modPistas");
  if (!wrap || !cont || !modReserva || !hora) {
    if (wrap) wrap.hidden = true;
    return;
  }

  const fecha = document.getElementById("modFecha").value;
  const dur =
    parseInt(document.getElementById("modDuracion").value, 10) ||
    modReserva.duracion;
  const slot = modSlotsCache.find((s) => s.hora === hora);
  const op = slot ? (slot.opciones || []).find((o) => o.dur === dur) : null;
  const pistas = [...obtenerPistasOpcion(op)];

  const esMismaFechaYHora =
    fecha === modReserva.fecha && hora === modReserva.hora;
  if (
    esMismaFechaYHora &&
    modReserva.pista &&
    !pistas.includes(modReserva.pista)
  ) {
    pistas.unshift(modReserva.pista);
  }

  if (!pistas.length) {
    wrap.hidden = true;
    cont.innerHTML = "";
    return;
  }

  const previa = cont.querySelector(".cl-pista-btn.active");
  const pistaPrevia = previa ? previa.dataset.pista : null;
  const seleccionada =
    pistaPrevia && pistas.includes(pistaPrevia)
      ? pistaPrevia
      : pistas.includes(modReserva.pista)
        ? modReserva.pista
        : pistas[0];

  cont.innerHTML = pistas
    .map((pista) => {
      const activa = pista === seleccionada;
      const esActual = esMismaFechaYHora && pista === modReserva.pista;
      const tag = esActual
        ? `<span class="cl-pista-tag">${esc(t("reservar.pistaActual"))}</span>`
        : "";
      const icono = activa ? "bi bi-check-square-fill" : "bi bi-square";
      return `<button type="button" class="cl-pista-btn${activa ? " active" : ""}" data-pista="${esc(pista)}" aria-pressed="${activa}">
        <span class="cl-pista-name">${esc(pista)}</span>
        ${tag}
        <i class="${icono} cl-pista-check" aria-hidden="true"></i>
      </button>`;
    })
    .join("");

  wrap.hidden = false;
}

async function cargarHorasModificar() {
  const cont = document.getElementById("modHoras");
  const wrapPistas = document.getElementById("modPistaWrap");
  if (!cont || !modReserva) return;
  const fecha = document.getElementById("modFecha").value;
  const dur =
    parseInt(document.getElementById("modDuracion").value, 10) ||
    modReserva.duracion;
  if (!fecha) {
    cont.innerHTML = `<p class="cl-empty">Elige una fecha</p>`;
    if (wrapPistas) wrapPistas.hidden = true;
    return;
  }

  cont.innerHTML = `<p class="cl-empty">${t("reservar.searching")}</p>`;
  if (wrapPistas) wrapPistas.hidden = true;
  let modDiaBloqueado = false;
  try {
    const data = await rpc("web_disponibilidad", { p_fecha: fecha });
    if (!data || !data.ok) {
      cont.innerHTML = `<p class="cl-empty">${t("reservar.error")}</p>`;
      return;
    }
    modSlotsCache = data.slots || [];
    modDiaBloqueado = diaRespuestaBloqueado(data);
  } catch (e) {
    console.error(e);
    cont.innerHTML = `<p class="cl-empty">${t("reservar.error")}</p>`;
    return;
  }

  const hoy = fechaLocalISO();
  const esMismoDiaOriginal = fecha === modReserva.fecha;
  const candidatos = modSlotsCache
    .filter((s) => !s.durs_validas || s.durs_validas.includes(dur))
    .map((s) => {
      const op = (s.opciones || []).find((o) => o.dur === dur);
      const esActual =
        esMismoDiaOriginal &&
        s.hora === modReserva.hora &&
        dur === modReserva.duracion;
      return { hora: s.hora, op, esActual, bloqueado: slotBloqueado(s) };
    })
    .filter(
      (s) =>
        s.esActual ||
        (!modDiaBloqueado && ((s.op && s.op.libres > 0) || !s.bloqueado)),
    );
  const slots = candidatos.filter((s) => {
    if (fecha === hoy) return horaReservable(fecha, s.hora);
    return true;
  });

  if (!slots.length) {
    const porAntelacion =
      !modDiaBloqueado && candidatos.length > 0 && fecha === hoy;
    cont.innerHTML = porAntelacion
      ? `<p class="cl-empty">${t("reservar.antelacion", { min: duracionTxt(antMin()) })}${t("reservar.antelacion-llama")}</p>`
      : `<p class="cl-empty">${t("reservar.sin-disponibilidad")}</p>`;
    return;
  }

  cont.innerHTML = slots
    .map((s) => {
      if (s.esActual) {
        const precio = s.op ? s.op.precio : modReserva.precio;
        return `<button type="button" class="cl-slot active" data-mod-hora="${esc(s.hora)}">${esc(s.hora)}<span>${eur(precio)} · ${esc(t("reservar.pistaActual"))}</span></button>`;
      }
      if (s.op && s.op.libres > 0) {
        const libres = s.op.libres || 1;
        const libresTxt = ` · ${libres} ${
          libres === 1
            ? t("reservar.numPistas.disponible")
            : t("reservar.numPistas.disponibles")
        }`;
        return `<button type="button" class="cl-slot" data-mod-hora="${esc(s.hora)}">${esc(s.hora)}<span>${eur(s.op.precio)}${libresTxt}</span></button>`;
      }
      return `<button type="button" class="cl-slot cl-slot-ocupado" disabled>${esc(s.hora)}<span>${t("reservar.waitlist.cta")}</span></button>`;
    })
    .join("");

  if (!cont.querySelector(".cl-slot.active")) {
    const s = cont.querySelector(`[data-mod-hora="${modReserva.hora}"]`);
    if (s && !s.disabled) s.classList.add("active");
  }

  const activa = cont.querySelector(".cl-slot.active");
  if (activa) renderPistasModificar(activa.dataset.modHora);
}

function cerrarModalModificar() {
  const dlg = document.getElementById("modalModificarReserva");
  if (dlg && dlg.open) dlg.close();
  const wrap = document.getElementById("modPistaWrap");
  const cont = document.getElementById("modPistas");
  if (wrap) wrap.hidden = true;
  if (cont) cont.innerHTML = "";
  modReserva = null;
  modSlotsCache = [];
}

function refrescarHuecosSiToca() {
  if (document.hidden) return;
  if (!sel.fecha) return;
  if (!document.getElementById("tab-reservar").classList.contains("active"))
    return;
  const caducada =
    cacheHuecos.fecha !== sel.fecha || Date.now() - cacheHuecos.t >= TTL_HUECOS;
  if (caducada) cargarHuecos();
  else renderHuecos();
}

document.querySelectorAll(".app-nav .nav-tab").forEach((el) =>
  el.addEventListener("click", () => {
    if (el.dataset.tab) cambiarPestana(el.dataset.tab);
  }),
);

document.getElementById("clDias").addEventListener("click", (e) => {
  const btn = e.target.closest(".cl-day");
  if (btn) seleccionarDia(btn.dataset.fecha);
});
document.getElementById("clDur").addEventListener("click", (e) => {
  const btn = e.target.closest(".cl-dur");
  if (!btn) return;
  const dur = parseInt(btn.dataset.dur, 10);
  if (sel.hora && sel.dur !== dur)
    toast(t("reservar.toast.dur-updated"), "warn");
  sel.dur = dur;
  sel.hora = null;
  document.getElementById("cardStep2").hidden = true;
  setStep(1);
  renderDuraciones();
  renderHuecos();
});
document.getElementById("btnRefrescarHuecos").addEventListener("click", () => {
  cacheHuecos.t = 0;
  cargarHuecos();
});
document.getElementById("clSlots").addEventListener("click", (e) => {
  if (e.target.closest("[data-reintentar]")) {
    cacheHuecos.t = 0;
    cargarHuecos();
    return;
  }
  const espera = e.target.closest("[data-espera-hora]");
  if (espera) {
    abrirWaitlist(espera.dataset.esperaHora);
    return;
  }
  const slot = e.target.closest(".cl-slot[data-hora]");
  if (!slot) return;
  const hora = slot.dataset.hora;
  const slotObj = slotsDia.find((s) => s.hora === hora);
  const op = slotObj
    ? (slotObj.opciones || []).find((o) => o.dur === sel.dur)
    : null;
  const pistas = obtenerPistasOpcion(op);

  sel.hora = hora;
  sel.precio = Number((op && op.precio) || slot.dataset.precio) || 0;
  sel.pistasDisponibles = pistas;
  sel.pistasSeleccionadas = pistas.length ? [pistas[0]] : [];
  sel.numPistasDisponibles = pistas.length || Number(slot.dataset.libres) || 1;
  sel.numPistas = sel.pistasSeleccionadas.length || 1;

  renderHuecos();
  mostrarPaso2();
});

document
  .getElementById("btnVolverPaso1")
  .addEventListener("click", volverPaso1);
document.getElementById("btnTel").addEventListener("click", continuarTelefono);
document.getElementById("btnEntrar").addEventListener("click", entrarExistente);
document
  .getElementById("btnConfirmar")
  .addEventListener("click", confirmarReserva);
document.getElementById("cardStep2").addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || e.target.tagName !== "INPUT") return;
  e.preventDefault();
  const btn = ["btnTel", "btnEntrar", "btnConfirmar"]
    .map((id) => document.getElementById(id))
    .find((el) => el && el.offsetParent !== null);
  if (btn) btn.click();
});

document.getElementById("clTel").addEventListener("input", () => {
  if (flujo.fase !== "tel") resetFlujo(true);
  const raw = document.getElementById("clTel").value.trim();
  const btn = document.getElementById("btnTel");
  const hint = document.getElementById("telHint");
  if (!raw) {
    btn.disabled = false;
    document.getElementById("clTel").removeAttribute("aria-invalid");
    if (hint) hint.textContent = "";
    return;
  }
  const ok = telefonoValido(raw);
  btn.disabled = !ok;
  document
    .getElementById("clTel")
    .setAttribute("aria-invalid", ok ? "false" : "true");
  if (hint) {
    hint.textContent = ok
      ? t("reservar.valid-phone")
      : t("reservar.invalid-phone");
    hint.style.color = ok ? "var(--green)" : "var(--red)";
  }
});
document.getElementById("clNombre").addEventListener("blur", () => {
  const v = document.getElementById("clNombre").value;
  if (v.trim()) document.getElementById("clNombre").value = normalizarNombre(v);
});

document.getElementById("btnShare").addEventListener("click", compartir);
document.getElementById("btnOtra").addEventListener("click", () => {
  document.getElementById("cardOk").hidden = true;
  resetFlujo();
  seleccionarDia(sel.fecha || fechaLocalISO());
  window.scrollTo({ top: 0, behavior: "smooth" });
});
document.getElementById("btnVerMis").addEventListener("click", () => {
  resetFlujo();
  cambiarPestana("mis");
});
document
  .getElementById("btnEnviarEmail")
  .addEventListener("click", guardarEmail);
document.getElementById("btnPush").addEventListener("click", suscribirPush);
document.querySelectorAll(".cl-review-card").forEach((card) => {
  card.addEventListener("click", (e) => {
    const dismiss = e.target.closest("[data-review-dismiss]");
    if (dismiss) {
      try {
        localStorage.setItem("gp-review-dismissed", "1");
      } catch (err) {}
      document.querySelectorAll(".cl-review-card").forEach((c) => {
        c.hidden = true;
      });
      return;
    }
    const cta = e.target.closest("[data-review-cta], [data-review-star]");
    if (cta) {
      try {
        localStorage.setItem("gp-review-dismissed", "1");
      } catch (err) {}
      const body = card.querySelector("[data-review-body]");
      const thanks = card.querySelector("[data-review-thanks]");
      if (body) body.hidden = true;
      if (thanks) thanks.hidden = false;
      document.querySelectorAll(".cl-review-card").forEach((c) => {
        if (c !== card) c.hidden = true;
      });
    }
  });
});

document
  .getElementById("misBtnTel")
  .addEventListener("click", misContinuarTelefono);
document.getElementById("misTel").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    misContinuarTelefono();
  }
});
document
  .getElementById("misBtnEntrar")
  .addEventListener("click", misEntrarExistente);
document.getElementById("misCodigo").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    misEntrarExistente();
  }
});
document
  .getElementById("misBtnCrear")
  .addEventListener("click", misCrearCuenta);
document
  .getElementById("misBtnCambiarTel")
  .addEventListener("click", resetMisLogin);
document
  .getElementById("misBtnCambiarTel2")
  .addEventListener("click", resetMisLogin);
document.getElementById("btnSalirMis").addEventListener("click", () => {
  cerrarSesionCliente();
});
document
  .getElementById("btnBorrarDatos")
  .addEventListener("click", async () => {
    if (!cuenta) return;
    if (!(await customConfirm(t("mis-reservas.borrar-confirm")))) return;
    const btn = document.getElementById("btnBorrarDatos");
    setBusy(btn, true, SPIN + t("mis-reservas.borrando"));
    try {
      const res = await llamarEdge("borrar", {
        p_ident: cuenta.ident,
        p_codigo: cuenta.codigo,
      });
      if (!res || !res.ok) {
        toast(textoError(res), "err");
        return;
      }
      cerrarSesionCliente();
      toast(t("mis-reservas.toast.deleted"));
    } catch (e) {
      errorRed(e);
    } finally {
      setBusy(btn, false);
    }
  });
document.getElementById("misLista").addEventListener("click", async (e) => {
  const rep = e.target.closest("button[data-repetir]");
  if (rep && cuenta) {
    repetirReserva(rep);
    return;
  }
  const mod = e.target.closest("button[data-modificar]");
  if (mod && cuenta) {
    const id = mod.dataset.modificar;
    const grupo = agruparReservas(window.__misReservasCache || []).find(
      (g) => String(g.id) === String(id),
    );
    if (grupo) abrirModalModificar(grupo);
    return;
  }
  const canc = e.target.closest("button[data-cancelar]");
  if (!canc || !cuenta) return;
  if (!(await customConfirm(t("mis-reservas.cancel-confirm")))) return;
  setBusy(canc, true, SPIN + t("mis-reservas.cancelando"));
  try {
    const res = await llamarEdge("cancelar", {
      p_ident: cuenta.ident,
      p_codigo: cuenta.codigo,
      p_reserva_id: canc.dataset.cancelar,
    });
    if (!res || !res.ok) {
      toast(textoError(res), "err");
      setBusy(canc, false);
      return;
    }
    toast(t("mis-reservas.toast.cancelled"));
    await cargarMisReservas(cuenta.ident, cuenta.codigo);
  } catch (err) {
    errorRed(err);
    setBusy(canc, false);
  }
});
(function initModalModificar() {
  const dlg = document.getElementById("modalModificarReserva");
  if (!dlg) return;
  document.getElementById("modCerrar").addEventListener("click", () => {
    cerrarModalModificar();
  });
  document.getElementById("modCancelar").addEventListener("click", () => {
    cerrarModalModificar();
  });
  dlg.addEventListener("cancel", () => {
    modReserva = null;
    modSlotsCache = [];
  });
  document.getElementById("modFecha").addEventListener("change", () => {
    document.getElementById("modMsg").innerText = "";
    cargarHorasModificar();
  });
  document.getElementById("modDuracion").addEventListener("change", () => {
    document.getElementById("modMsg").innerText = "";
    cargarHorasModificar();
  });
  document.getElementById("modHoras").addEventListener("click", (e) => {
    const b = e.target.closest("[data-mod-hora]");
    if (!b || b.disabled) return;
    document.getElementById("modMsg").innerText = "";
    document
      .querySelectorAll("#modHoras .cl-slot")
      .forEach((x) => x.classList.remove("active"));
    b.classList.add("active");
    renderPistasModificar(b.dataset.modHora);
  });
  const modPistasEl = document.getElementById("modPistas");
  if (modPistasEl) {
    modPistasEl.addEventListener("click", (e) => {
      const b = e.target.closest(".cl-pista-btn[data-pista]");
      if (!b) return;
      document.getElementById("modMsg").innerText = "";
      modPistasEl.querySelectorAll(".cl-pista-btn").forEach((x) => {
        const activa = x === b;
        x.classList.toggle("active", activa);
        x.setAttribute("aria-pressed", activa ? "true" : "false");
        const ic = x.querySelector(".cl-pista-check");
        if (ic) {
          ic.className = `${activa ? "bi bi-check-square-fill" : "bi bi-square"} cl-pista-check`;
        }
      });
    });
  }
  document.getElementById("modGuardar").addEventListener("click", async () => {
    if (!modReserva || !cuenta) return;
    const msg = document.getElementById("modMsg");
    const fecha = document.getElementById("modFecha").value;
    const dur = parseInt(document.getElementById("modDuracion").value, 10);
    const selEl = document.querySelector("#modHoras .cl-slot.active");
    const hora = selEl ? selEl.dataset.modHora : null;
    const pistaEl = document.querySelector("#modPistas .cl-pista-btn.active");
    const nuevaPista = pistaEl ? pistaEl.dataset.pista : null;

    if (!fecha || !hora) {
      msg.style.color = "var(--red)";
      msg.innerText = t("reservar.toast.choose-hour");
      return;
    }
    if (!horaReservable(fecha, hora)) {
      msg.style.color = "var(--red)";
      msg.innerText =
        textoAntelacion(fecha, hora) + t("reservar.antelacion-llama");
      return;
    }
    const esMismoSlot =
      fecha === modReserva.fecha &&
      hora === modReserva.hora &&
      dur === modReserva.duracion &&
      (!nuevaPista || nuevaPista === modReserva.pista);
    if (esMismoSlot) {
      msg.style.color = "var(--muted)";
      msg.innerText = "No has cambiado nada.";
      return;
    }
    const [y, m, d] = fecha.split("-").map(Number);
    const min = timeToMin(hora);
    const objetivo = Date.UTC(y, m - 1, d, Math.floor(min / 60), min % 60);
    const horas = (objetivo - ahoraMadrid().msUTC) / 3600000;
    const limiteHoras = Number(cfg.cancelar_horas) || 24;
    if (horas < limiteHoras) {
      const ok = await customConfirm(
        `Esta reserva quedará a menos de ${limiteHoras} h del partido.\n\nDespués de guardar NO podrás modificar ni cancelar online (solo llamando al club).\n\n¿Continuar?`,
        `Cambio a menos de ${limiteHoras} h`,
      );
      if (!ok) return;
    }
    const btn = document.getElementById("modGuardar");
    setBusy(btn, true, SPIN + "Guardando...");
    try {
      const payload = {
        p_ident: cuenta.ident,
        p_codigo: cuenta.codigo,
        p_reserva_id: modReserva.id,
        p_nueva_fecha: fecha,
        p_nueva_hora: hora,
        p_nueva_duracion: dur,
      };
      if (nuevaPista) payload.p_nueva_pista = nuevaPista;

      const res = await llamarEdge("modificar", payload);
      if (!res || !res.ok) {
        msg.style.color = "var(--red)";
        msg.innerText = textoError(res);
        if (
          res &&
          (res.error === "sin_disponibilidad" || res.error === "hora_pasada")
        ) {
          cargarHorasModificar();
        }
        return;
      }
      cerrarModalModificar();
      toast("Reserva modificada");
      await cargarMisReservas(cuenta.ident, cuenta.codigo);
    } catch (e) {
      console.error(e);
      msg.style.color = "var(--red)";
      msg.innerText = t("reservar.toast.connection");
    } finally {
      setBusy(btn, false);
    }
  });
})();
setInterval(refrescarHuecosSiToca, 6e4);
window.addEventListener("online", () => {
  estadoRed();
  refrescarHuecosSiToca();
});
window.addEventListener("offline", estadoRed);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && navigator.onLine) refrescarHuecosSiToca();
});

function actualizarIntroReserva() {
  const el = document.getElementById("txtIntroReserva");
  if (el)
    el.textContent = t("reservar.subtitulo-completo", {
      min: duracionTxt(antMin()),
    });
}
document.addEventListener("idioma-cambiado", () => {
  actualizarIntroReserva();
  renderDiasScroll();
  marcarDiaActivo();
  renderDuraciones();
  renderHuecos();
  if (!document.getElementById("cardStep2").hidden && sel.hora) {
    renderResumenPaso2();
    renderBloques();
    const rawTel = document.getElementById("clTel").value.trim();
    const hint = document.getElementById("telHint");
    if (rawTel && hint) {
      hint.textContent = telefonoValido(rawTel)
        ? t("reservar.valid-phone")
        : t("reservar.invalid-phone");
    }
  }
  if (waitlistHora) {
    const telPrev = document.getElementById("clWaitlistTel");
    const valorTel = telPrev ? telPrev.value : "";
    abrirWaitlist(waitlistHora);
    const telNuevo = document.getElementById("clWaitlistTel");
    if (telNuevo && valorTel) telNuevo.value = valorTel;
  }
  if (cuenta) cargarMisReservas(cuenta.ident, cuenta.codigo);
  if (fidData) renderFidelizacion(fidData);
  const tabPuntos = document.getElementById("tab-puntos");
  if (tabPuntos && tabPuntos.classList.contains("active")) {
    document.title = "Geopadel · " + t("fid.titulo");
  }
});

// ==================== FIDELIZACIÓN (PUNTOS, SOBRES Y CUPONES) ====================
function mostrarFidEstado(estado) {
  const loginCard = document.getElementById("cardPuntosLogin");
  const skelCard = document.getElementById("cardPuntosSkeleton");
  const panelCard = document.getElementById("cardPuntosPanel");
  if (skelCard) {
    skelCard.hidden = estado !== "loading";
    skelCard.dataset.ready = estado === "loading" ? "0" : "1";
  }
  if (loginCard) loginCard.hidden = estado !== "login";
  if (panelCard) panelCard.hidden = estado !== "logged";
}
function mostrarFid(logged) {
  mostrarFidEstado(logged ? "logged" : "login");
}

function cerrarSesionCliente() {
  cuenta = null;
  guardarSesionCliente(null);
  fidData = null;
  resenaValidadaServidor = false;
  fidLoginTel = "";
  window.__misReservasCache = [];
  flujo.tel = "";
  flujo.email = "";
  const clTel = document.getElementById("clTel");
  if (clTel) {
    clTel.value = "";
    clTel.removeAttribute("aria-invalid");
  }
  const telHint = document.getElementById("telHint");
  if (telHint) telHint.textContent = "";
  const btnTel = document.getElementById("btnTel");
  if (btnTel) btnTel.disabled = false;
  resetFlujo(true);
  const resBox = document.getElementById("fidResultado");
  if (resBox) {
    resBox.hidden = true;
    resBox.innerHTML = "";
    resBox.className = "fid-resultado";
  }
  resetMisLogin();
  resetFidLogin();
  mostrarMis(false);
  mostrarFid(false);
}

function resetFidLogin() {
  fidLoginTel = "";
  ["fidTel", "fidCodigo"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.value = "";
  });
  const bTel = document.getElementById("fidBloqueTel");
  const bCod = document.getElementById("fidBloqueCodigo");
  if (bTel) bTel.hidden = false;
  if (bCod) bCod.hidden = true;
  const msg = document.getElementById("msgFidLogin");
  if (msg) {
    msg.innerText = "";
    msg.className = "msg-inline";
  }
}

function actualizarVistaPuntos() {
  if (!cuenta) {
    mostrarFidEstado("login");
    return;
  }
  mostrarFidEstado(fidData ? "logged" : "loading");
  cargarFidelizacion();
}

async function fidContinuarTelefono() {
  const input = document.getElementById("fidTel");
  if (!input || !telefonoValido(input.value)) {
    return toast(t("reservar.toast.phone-invalid"), "warn");
  }
  const tel = normalizarTelefono(input.value);
  const btn = document.getElementById("fidBtnTel");
  const msg = document.getElementById("msgFidLogin");
  if (msg) {
    msg.innerText = "";
    msg.className = "msg-inline";
  }
  setBusy(btn, true, SPIN + t("reservar.checking"));
  try {
    const r = await conReintento(() =>
      llamarEdge("estado", { p_telefono: tel }),
    );
    if (!r || !r.ok) return toast(textoError(r), "warn");
    if (!r.con_codigo) {
      mis.tel = tel;
      const misTelInput = document.getElementById("misTel");
      if (misTelInput) misTelInput.value = tel;
      cambiarPestana("mis");
      mostrarBloqueMis("nuevo");
      toast(
        _idioma === "en"
          ? "Create your access code first to see your points."
          : "Crea primero tu código de acceso para ver tus puntos.",
        "ok",
        5000,
      );
      return;
    }
    fidLoginTel = tel;
    document.getElementById("fidBloqueTel").hidden = true;
    document.getElementById("fidBloqueCodigo").hidden = false;
    setTimeout(() => {
      const c = document.getElementById("fidCodigo");
      if (c) c.focus();
    }, 80);
  } catch (e) {
    errorRed(e);
  } finally {
    setBusy(btn, false);
  }
}

async function fidEntrarExistente() {
  const codInput = document.getElementById("fidCodigo");
  const cod = codInput ? codInput.value.trim() : "";
  if (!cod) return toast(t("reservar.toast.code-empty"), "warn");
  const btn = document.getElementById("fidBtnEntrar");
  const msg = document.getElementById("msgFidLogin");
  if (msg) {
    msg.innerText = "";
    msg.className = "msg-inline";
  }
  setBusy(btn, true, SPIN + t("mis-reservas.cargando"));
  try {
    const res = await conReintento(() =>
      llamarEdge("fidelizacion_resumen", {
        p_ident: fidLoginTel,
        p_codigo: cod,
      }),
    );
    if (!res || !res.ok) {
      if (msg) {
        msg.className = "msg-inline msg-error";
        msg.innerText = textoError(res);
      }
      return;
    }
    establecerCuenta(fidLoginTel, cod, res.nombre);
    if (codInput) codInput.value = "";
    fidData = res;
    renderFidelizacion(res);
    mostrarFid(true);
    if (res.puntos_caducados_ahora > 0) {
      toast(
        t("fid.caducados.aviso", { n: res.puntos_caducados_ahora }),
        "warn",
        6000,
      );
    }
  } catch (e) {
    errorRed(e);
  } finally {
    setBusy(btn, false);
  }
}

async function cargarFidelizacion() {
  if (!cuenta) {
    mostrarFidEstado("login");
    return;
  }
  const refBtn = document.getElementById("btnRefrescarFid");
  if (refBtn) refBtn.disabled = true;
  if (!fidData) mostrarFidEstado("loading");
  try {
    const res = await conReintento(() =>
      llamarEdge("fidelizacion_resumen", {
        p_ident: cuenta.ident,
        p_codigo: cuenta.codigo,
      }),
    );
    if (!res || !res.ok) {
      if (esErrorAuthSesion(res)) {
        cerrarSesionCliente();
      } else if (!fidData) {
        mostrarFidEstado("login");
      }
      toast(textoError(res), "err");
      return;
    }
    fidData = res;
    renderFidelizacion(res);
    mostrarFidEstado("logged");
    if (res.puntos_caducados_ahora > 0) {
      toast(
        t("fid.caducados.aviso", { n: res.puntos_caducados_ahora }),
        "warn",
        6000,
      );
    }
  } catch (e) {
    if (!fidData) mostrarFidEstado("login");
    errorRed(e);
  } finally {
    if (refBtn) refBtn.disabled = false;
  }
}

function renderFidelizacion(data) {
  if (!data) return;
  const en = _idioma === "en";
  const hola = document.getElementById("fidHola");
  if (hola) {
    const nombre = data.nombre || (cuenta && cuenta.nombre) || "";
    hola.innerHTML = `<i class="bi bi-person" aria-hidden="true"></i>${t("mis-reservas.hola", { nombre: `<b>${esc(nombre)}</b>` })}`;
  }

  const pts = Number(data.puntos) || 0;
  const obj = Number(data.objetivo) || 100;
  const pct = Math.max(0, Math.min(100, Math.round((pts / obj) * 100)));
  const numEl = document.getElementById("fidPuntosNum");
  if (numEl) numEl.textContent = String(pts);

  const progWrap = document.getElementById("fidProgressWrap");
  const progBar = document.getElementById("fidProgressBar");
  if (progWrap) progWrap.setAttribute("aria-valuenow", String(Math.min(pts, obj)));
  if (progBar) progBar.style.width = `${pct}%`;

  const packIcon = document.querySelector(".fid-pack-icon");
  const puedeAbrir = pts >= obj;
  if (packIcon) packIcon.classList.toggle("ready", puedeAbrir);

  const metaEstado = document.getElementById("fidMetaEstado");
  if (metaEstado) {
    metaEstado.textContent = puedeAbrir
      ? t("fid.listo")
      : t("fid.faltan", { n: Math.max(0, obj - pts) });
  }
  const metaSobres = document.getElementById("fidMetaSobres");
  if (metaSobres) {
    metaSobres.textContent = t("fid.sobres", {
      n: Number(data.sobres_abiertos) || 0,
    });
  }

  const aviso = document.getElementById("fidCaducidadAviso");
  if (aviso) {
    aviso.hidden = false;
    aviso.className = "fid-expiry";
    if (pts > 0 && data.fecha_caducidad_puntos) {
      const f = fechaCorta(data.fecha_caducidad_puntos);
      const dias = Number(data.dias_restantes);
      if (dias <= 0) {
        aviso.classList.add("danger");
        aviso.innerHTML = `<i class="bi bi-exclamation-triangle" aria-hidden="true"></i><span>${t("fid.caduca.hoy", { fecha: esc(f) })}</span>`;
      } else if (dias <= 4) {
        aviso.classList.add("warn");
        aviso.innerHTML = `<i class="bi bi-clock" aria-hidden="true"></i><span>${t("fid.caduca.urgente", { fecha: esc(f), dias: esc(dias) })}</span>`;
      } else {
        aviso.innerHTML = `<i class="bi bi-calendar-check" aria-hidden="true"></i><span>${t("fid.caduca.ok", { fecha: esc(f), dias: esc(dias) })}</span>`;
      }
    } else {
      aviso.innerHTML = `<i class="bi bi-info-circle" aria-hidden="true"></i><span>${esc(t("fid.caduca.sinSaldo"))}</span>`;
    }
  }

  const btnAbrir = document.getElementById("btnAbrirSobre");
  if (btnAbrir && !fidAbriendo) {
    btnAbrir.disabled = !puedeAbrir;
  }

  renderCuponesFid();
  actualizarResenaFid(data);

  const movsEl = document.getElementById("fidMovsLista");
  if (movsEl) {
    const movs = Array.isArray(data.movimientos) ? data.movimientos : [];
    if (!movs.length) {
      movsEl.innerHTML = `<p class="cl-hint">${esc(t("fid.movs.vacio"))}</p>`;
    } else {
      movsEl.innerHTML = movs
        .map((m) => {
          const desc = en && m.descripcion_en ? m.descripcion_en : m.descripcion;
          const p = Number(m.puntos) || 0;
          const sign = p > 0 ? `+${p}` : String(p);
          const cls = p >= 0 ? "pos" : "neg";
          const fecha = fechaCorta(m.fecha_referencia || m.created_at);
          return `<div class="fid-mov">
            <div>
              <div class="fid-mov-desc">${esc(desc || "")}</div>
              <div class="fid-mov-date">${esc(fecha)}</div>
            </div>
            <div class="fid-mov-pts ${cls}">${esc(sign)} pts</div>
          </div>`;
        })
        .join("");
    }
  }

  const catEl = document.getElementById("fidCatalogoLista");
  if (catEl) {
    const cat = (Array.isArray(data.catalogo) ? data.catalogo : []).filter(
      (p) => p && p.tipo !== "rebote" && p.slug !== "rebote",
    );
    catEl.innerHTML = cat
      .map((p) => {
        let nom = en && p.nombre_en ? p.nombre_en : p.nombre || "";
        if (p.tipo === "promo_3x2" || p.slug === "promo_3x2") {
          nom = "3x2";
        } else if (
          p.tipo === "descuento" ||
          p.tipo === "descuento_pista" ||
          /^desc_/i.test(p.slug || "")
        ) {
          nom = nom
            .replace(/\s*(→|->|−|-)\s*\d+.*$/i, "")
            .replace(/\s*\(.*?\)\s*$/, "")
            .trim();
        }
        return `<div class="fid-cat-item">
          <span>${esc(nom)}</span>
        </div>`;
      })
      .join("");
  }
}

function renderCuponesFid() {
  const cont = document.getElementById("fidCuponesLista");
  if (!cont || !fidData) return;
  const en = _idioma === "en";
  const todos = Array.isArray(fidData.cupones) ? fidData.cupones : [];
  const lista =
    fidFiltro === "todos"
      ? todos
      : todos.filter((c) => c.estado === fidFiltro);

  if (!lista.length) {
    cont.innerHTML = `<p class="cl-hint">${esc(t("fid.cupones.vacio"))}</p>`;
    return;
  }

  cont.innerHTML = lista
    .map((c) => {
      const estado = ["activo", "canjeado", "caducado"].includes(c.estado)
        ? c.estado
        : "caducado";
      const nombre =
        en && c.premio_nombre_en ? c.premio_nombre_en : c.premio_nombre;
      const desc =
        en && c.premio_descripcion_en
          ? c.premio_descripcion_en
          : c.premio_descripcion;
      const badgeTxt = t("fid.cupones.estado." + estado);
      const emitTxt = t("fid.cupones.emitido", {
        fecha: fechaCorta(c.emitido_at),
      });
      const cadTxt = t("fid.cupones.caduca", {
        fecha: fechaCorta(c.caduca_at),
      });
      const canjTxt = c.canjeado_at
        ? `<span>${esc(t("fid.cupones.canjeadoEl", { fecha: fechaCorta(c.canjeado_at) }))}</span>`
        : "";
      const copiarBtn =
        estado === "activo"
          ? `<button type="button" class="btn-add gray" data-fid-copiar="${esc(c.codigo)}">
               <i class="bi bi-clipboard" aria-hidden="true"></i>
               <span>${esc(t("fid.cupones.copiar"))}</span>
             </button>`
          : "";
      return `<div class="fid-cupon estado-${estado}">
        <div class="fid-cupon-top">
          <div class="fid-cupon-title">${esc(nombre || "")}</div>
          <span class="fid-badge ${estado}">${esc(badgeTxt)}</span>
        </div>
        ${desc ? `<div class="fid-cupon-desc">${esc(desc)}</div>` : ""}
        <div class="fid-cupon-code-row">
          <code class="fid-cupon-code">${esc(c.codigo || "")}</code>
          ${copiarBtn}
        </div>
        <div class="fid-cupon-dates">
          <span>${esc(emitTxt)}</span>
          <span>${esc(cadTxt)}</span>
          ${canjTxt}
        </div>
      </div>`;
    })
    .join("");
}

async function abrirSobreFid() {
  if (!cuenta || fidAbriendo) return;
  if (!fidData || Number(fidData.puntos) < (Number(fidData.objetivo) || 100)) {
    return toast(t("fid.err.puntos"), "warn");
  }
  const btn = document.getElementById("btnAbrirSobre");
  const resBox = document.getElementById("fidResultado");
  const en = _idioma === "en";
  fidAbriendo = true;
  setBusy(btn, true, SPIN + t("fid.abriendo"));
  try {
    const res = await llamarEdge("fidelizacion_abrir_sobre", {
      p_ident: cuenta.ident,
      p_codigo: cuenta.codigo,
    });
    if (!res || !res.ok) {
      toast(textoError(res), "err");
      return;
    }
    if (resBox) {
      resBox.hidden = false;
      if (res.resultado === "rebote") {
        const ptsG = Number(res.puntos_ganados) || 30;
        resBox.className = "fid-resultado rebote";
        resBox.innerHTML = `
          <h4><i class="bi bi-arrow-clockwise" aria-hidden="true"></i> ${esc(t("fid.res.rebote", { n: ptsG }))}</h4>
          <p class="fid-res-premio">+${esc(ptsG)} pts</p>
          <p>${esc(t("fid.res.rebote.desc", { n: ptsG }))}</p>`;
      } else {
        const pr = res.premio || {};
        const cup = res.cupon || {};
        const nom = en && pr.nombre_en ? pr.nombre_en : pr.nombre || cup.premio_nombre;
        const desc = en && pr.descripcion_en ? pr.descripcion_en : pr.descripcion || cup.premio_descripcion;
        resBox.className = "fid-resultado";
        resBox.innerHTML = `
          <h4><i class="bi bi-gift" aria-hidden="true"></i> ${esc(t("fid.res.cupon"))}</h4>
          <div class="fid-res-premio">${esc(nom || "")}</div>
          ${desc ? `<p class="cl-hint">${esc(desc)}</p>` : ""}
          <div class="fid-code-pill">
            <span>${esc(cup.codigo || "")}</span>
            <button type="button" class="btn-add gray" data-fid-copiar="${esc(cup.codigo || "")}" aria-label="${esc(t("fid.cupones.copiar"))}">
              <i class="bi bi-clipboard" aria-hidden="true"></i>
            </button>
          </div>
          <p class="cl-hint">${esc(t("fid.res.validoHasta", { fecha: fechaCorta(cup.caduca_at) }))}</p>`;
      }
    }
    await cargarFidelizacion();
  } catch (e) {
    errorRed(e);
  } finally {
    fidAbriendo = false;
    setBusy(btn, false);
    if (btn) {
      const ptsActual = fidData ? Number(fidData.puntos) || 0 : 0;
      const obj = fidData ? Number(fidData.objetivo) || 100 : 100;
      btn.disabled = ptsActual < obj;
    }
  }
}

(function initFidelizacion() {
  const bTel = document.getElementById("fidBtnTel");
  if (bTel) bTel.addEventListener("click", fidContinuarTelefono);
  const bEnt = document.getElementById("fidBtnEntrar");
  if (bEnt) bEnt.addEventListener("click", fidEntrarExistente);
  const bCamb = document.getElementById("fidBtnCambiarTel");
  if (bCamb) bCamb.addEventListener("click", resetFidLogin);
  const bSalir = document.getElementById("btnSalirFid");
  if (bSalir) bSalir.addEventListener("click", cerrarSesionCliente);
  const bAbrir = document.getElementById("btnAbrirSobre");
  if (bAbrir) bAbrir.addEventListener("click", abrirSobreFid);
  const bRef = document.getElementById("btnRefrescarFid");
  if (bRef) bRef.addEventListener("click", cargarFidelizacion);

  const fidTel = document.getElementById("fidTel");
  if (fidTel) {
    fidTel.addEventListener("keydown", (e) => {
      if (e.key === "Enter") fidContinuarTelefono();
    });
  }
  const fidCod = document.getElementById("fidCodigo");
  if (fidCod) {
    fidCod.addEventListener("keydown", (e) => {
      if (e.key === "Enter") fidEntrarExistente();
    });
  }

  document.querySelectorAll(".fid-filtro[data-fid-filtro]").forEach((btn) => {
    btn.addEventListener("click", () => {
      fidFiltro = btn.dataset.fidFiltro || "todos";
      document
        .querySelectorAll(".fid-filtro[data-fid-filtro]")
        .forEach((b) => b.classList.toggle("active", b === btn));
      renderCuponesFid();
    });
  });

  const tabPuntos = document.getElementById("tab-puntos");
  if (tabPuntos) {
    tabPuntos.addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-fid-copiar]");
      if (!btn) return;
      const ok = await copiarTexto(btn.dataset.fidCopiar || "");
      if (ok) {
        toast(_idioma === "en" ? "Code copied" : "Código copiado");
      } else {
        toast(
          _idioma === "en" ? "Could not copy code" : "No se pudo copiar el código",
          "warn",
        );
      }
    });
  }
})();
let promptInstalacion = null;
const esIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
const yaInstalada = () =>
  window.matchMedia("(display-mode: standalone)").matches ||
  navigator.standalone === true;
const mostrarInstalar = (v) =>
  document.getElementById("btnInstalar").classList.toggle("visible", v);
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  promptInstalacion = e;
  mostrarInstalar(true);
});
window.addEventListener("appinstalled", () => {
  promptInstalacion = null;
  mostrarInstalar(false);
});
document.getElementById("btnInstalar").addEventListener("click", async () => {
  if (!promptInstalacion) {
    toast(t("app.install-ios"), "ok", 7000);
    return;
  }
  promptInstalacion.prompt();
  await promptInstalacion.userChoice;
  promptInstalacion = null;
  mostrarInstalar(false);
});
if (esIOS && !yaInstalada()) mostrarInstalar(true);
if ("serviceWorker" in navigator) {
  const teniaSwPrevio = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!teniaSwPrevio) return;
    try {
      if (sessionStorage.getItem("gp_sw_reloaded") === "1") return;
      sessionStorage.setItem("gp_sw_reloaded", "1");
    } catch (e) {
      return;
    }
    const step2 = document.getElementById("cardStep2");
    const enPaso2 = step2 && !step2.hidden;
    const modalAbierto = Boolean(document.querySelector("dialog[open]"));
    if (!enPaso2 && !modalAbierto) {
      window.location.reload();
    } else if (typeof toast === "function") {
      toast(
        _idioma === "en"
          ? "New version available. Reload when you finish."
          : "Nueva versión disponible. Recarga al terminar.",
        "ok",
        7000,
      );
    }
  });
  window.addEventListener("load", () =>
    navigator.serviceWorker
      .register("sw.js", { updateViaCache: "none" })
      .catch(() => {}),
  );
}

window.addEventListener("DOMContentLoaded", async () => {
  iniciarTema();
  document.getElementById("btnTema").addEventListener("click", alternarTema);
  estadoRed();
  if (!VAPID_PUBLIC_KEY) {
    const b = document.getElementById("btnPush");
    if (b) b.hidden = true;
  }
  let cache = null;
  try {
    cache = JSON.parse(localStorage.getItem("gp_web_config"));
  } catch (e) {}
  if (cache && cache.v === 2 && Date.now() - cache.t < 3e5) {
    cfg = { ...cfg, ...cache.data };
  } else {
    try {
      const data = await rpc("web_config");
      if (data && Array.isArray(data.duraciones)) {
        cfg = { ...cfg, ...data };
        localStorage.setItem(
          "gp_web_config",
          JSON.stringify({ v: 2, t: Date.now(), data }),
        );
      }
    } catch (e) {
      console.error(e);
    }
  }
  if (!cfg.duraciones.includes(sel.dur)) sel.dur = cfg.duraciones[0];
  actualizarIntroReserva();
  const params = new URLSearchParams(window.location.search);
  const paramFecha = params.get("fecha");
  const paramHora = params.get("hora");
  const paramDur = parseInt(params.get("dur"), 10);
  if (Number.isFinite(paramDur) && cfg.duraciones.includes(paramDur))
    sel.dur = paramDur;
  let fechaIni = fechaLocalISO();
  if (
    paramFecha &&
    paramFecha >= fechaLocalISO() &&
    paramFecha <= sumarDiasISO(fechaLocalISO(), cfg.dias_max)
  ) {
    fechaIni = paramFecha;
  }
  sel.fecha = fechaIni;
  renderDiasScroll();
  marcarDiaActivo();
  renderDuraciones();
  cuenta = cargarSesionCliente();
  if (cuenta) {
    sincronizarFlujoConCuenta();
  }
  await seleccionarDia(fechaIni, true);
  const paramPistaRaw = params.get("pista");
  if (paramHora) {
    const slot = Array.from(document.querySelectorAll(".cl-slot")).find(
      (b) => b.dataset.hora === paramHora,
    );
    if (slot) {
      slot.click();
      if (paramPistaRaw && sel.pistasDisponibles.length) {
        const norm = (s) =>
          String(s || "")
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .trim()
            .toLowerCase();
        const pedidas = paramPistaRaw
          .split(",")
          .map((x) => norm(x))
          .filter(Boolean);
        const coincidentes = sel.pistasDisponibles.filter((p) =>
          pedidas.includes(norm(p)),
        );
        if (coincidentes.length) {
          sel.pistasSeleccionadas = coincidentes;
          sel.numPistas = coincidentes.length;
          renderResumenPaso2();
        } else {
          toast(
            _idioma === "en"
              ? "The requested court is not available at that time. Another court was preselected."
              : "La pista indicada no está libre a esa hora. Hemos preseleccionado otra disponible.",
            "warn",
          );
        }
      }
      const step2 = document.getElementById("cardStep2");
      if (step2 && !step2.hidden) {
        step2.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }
  }
  const paramTab = params.get("tab") || window.location.hash.replace("#", "");
  if (paramTab === "puntos" || paramTab === "mis") {
    cambiarPestana(paramTab);
  } else if (cuenta) {
    const sesionRef = { ident: cuenta.ident, codigo: cuenta.codigo };
    llamarEdge("identificar", {
      p_ident: sesionRef.ident,
      p_codigo: sesionRef.codigo,
    })
      .then((res) => {
        if (
          !cuenta ||
          cuenta.ident !== sesionRef.ident ||
          cuenta.codigo !== sesionRef.codigo
        ) {
          return;
        }
        if (res && res.ok) {
          if (res.nombre && res.nombre !== cuenta.nombre) {
            establecerCuenta(cuenta.ident, cuenta.codigo, res.nombre);
            if (!document.getElementById("cardStep2").hidden) renderBloques();
          }
        } else if (esErrorAuthSesion(res)) {
          cerrarSesionCliente();
        }
      })
      .catch(() => {});
  }
  const btnCambiarEx = document.getElementById("btnCambiarTelEx");
  if (btnCambiarEx) {
    btnCambiarEx.addEventListener("click", () => {
      resetFlujo(true);
      const telEl = document.getElementById("clTel");
      if (telEl) telEl.focus();
    });
  }
  const btnCambiarNew = document.getElementById("btnCambiarTelNew");
  if (btnCambiarNew) {
    btnCambiarNew.addEventListener("click", () => {
      resetFlujo(true);
      const telEl = document.getElementById("clTel");
      if (telEl) telEl.focus();
    });
  }
  document.addEventListener("click", (e) => {
    const toggle = e.target.closest(".cl-pass-toggle[data-toggle-pass]");
    if (!toggle) return;
    const inp = document.getElementById(toggle.dataset.togglePass);
    if (!inp) return;
    const mostrar = inp.type === "password";
    inp.type = mostrar ? "text" : "password";
    toggle.setAttribute("aria-pressed", mostrar ? "true" : "false");
    toggle.setAttribute(
      "aria-label",
      t(mostrar ? "reservar.codigo.ocultar" : "reservar.codigo.ver"),
    );
    const ic = toggle.querySelector("i");
    if (ic) ic.className = mostrar ? "bi bi-eye-slash" : "bi bi-eye";
  });
  if (!cuenta) resetMisLogin();
});
