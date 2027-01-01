/* © Geopadel · Todos los derechos reservados. Queda prohibida la reproducción total o parcial sin autorización. */
let reqReservas = 0;
let _pendingPagoUnico = null;
let listaEsperaCache = [];
let _guardandoReserva = false;
let vistaReservasMovil =
  (typeof storage !== "undefined" && storage.getItem
    ? storage.getItem("gp-panel-vista-reservas")
    : null) || "agenda";
if (vistaReservasMovil !== "agenda" && vistaReservasMovil !== "cuadrante") {
  vistaReservasMovil = "agenda";
}
let filtroAgendaMovil = "todas";
let scrollAgendaAhoraPendiente = true;
let mostrarAnterioresAgenda = false;
const horasColapsadasAgenda = new Set();
let _reservaSheetActual = null;
let _cobroSheetEnCurso = false;
let _ultimaFechaCargada = null;
let _reservasCargandoSkeleton = false;

function htmlEsqueletoAgendaReservas() {
  const pill = '<span class="gp-skel agenda-skel-pill"></span>';
  const card = () => `<div class="agenda-skel-card">
    <div class="agenda-skel-row">
      <span class="gp-skel agenda-skel-badge"></span>
      <span class="gp-skel is-md"></span>
      <span class="gp-skel agenda-skel-price"></span>
    </div>
    <div class="agenda-skel-row">
      <span class="gp-skel is-sm"></span>
      <span class="gp-skel agenda-skel-pill-sm"></span>
    </div>
  </div>`;
  const grupo = (nCards) => `<div class="agenda-skel-group">
    <div class="agenda-skel-head">
      <span class="gp-skel agenda-skel-hora"></span>
      <span class="gp-skel is-sm"></span>
    </div>
    ${Array.from({ length: nCards }, card).join("")}
  </div>`;
  return `<div class="agenda-skel-wrap" aria-hidden="true">
    <div class="agenda-skel-jump">${pill}${pill}${pill}${pill}</div>
    ${grupo(2)}${grupo(2)}${grupo(1)}
  </div>`;
}

function htmlEsqueletoGridReservas() {
  const cols = listaPistas.length || 9;
  const heads = listaPistas.length
    ? listaPistas
        .map((p) => `<div class="grid-skel-th">${esc(p)}</div>`)
        .join("")
    : Array.from(
        { length: cols },
        () =>
          '<div class="grid-skel-th"><span class="gp-skel is-md"></span></div>',
      ).join("");
  const patron = [
    [0, 3, 6],
    [1, 2, 5, 8],
    [0, 4, 7],
    [2, 3, 6],
    [1, 5, 8],
    [0, 2, 4, 7],
  ];
  const filas = [];
  for (let h = 9; h <= 23; h++) {
    const hora = `${String(h).padStart(2, "0")}:00`;
    const activos = h === 14 || h === 15 || h === 16 ? [] : patron[h % patron.length];
    filas.push([hora, activos]);
  }
  const body = filas
    .map(
      ([hora, activos]) => `<div class="grid-skel-row">
        <div class="grid-skel-time">${hora}</div>
        ${Array.from({ length: cols }, (_, i) =>
          activos.includes(i)
            ? '<div class="grid-skel-cell"><span class="gp-skel grid-skel-card"></span></div>'
            : '<div class="grid-skel-cell"></div>',
        ).join("")}
      </div>`,
    )
    .join("");
  return `<div class="grid-skel-wrap" aria-hidden="true">
    <div class="grid-skel-head">
      <div class="grid-skel-th grid-skel-corner">Hora</div>${heads}
    </div>
    ${body}
  </div>`;
}

function mostrarEsqueletoReservas() {
  const grid = $("playtomicGrid");
  const agenda = $("agendaWrapper");
  const gridWrap = $("gridWrapper");
  const occ = $("statOcupacion");
  const num = $("statNumReservas");
  _reservasCargandoSkeleton = true;
  if (occ) occ.textContent = "—";
  if (num) num.textContent = "—";
  if (gridWrap) gridWrap.setAttribute("aria-busy", "true");
  if (agenda) {
    agenda.setAttribute("aria-busy", "true");
    if (esViewportMovilReservas() && vistaReservasMovil === "agenda") {
      agenda.innerHTML = htmlEsqueletoAgendaReservas();
    }
  }
  if (grid && (!esViewportMovilReservas() || vistaReservasMovil !== "agenda")) {
    grid.classList.remove("gp-reservas-reveal");
    grid.innerHTML = htmlEsqueletoGridReservas();
  }
  aplicarVistaReservas();
}

function limpiarEstadoCargaReservas() {
  const gridWrap = $("gridWrapper");
  const agenda = $("agendaWrapper");
  if (gridWrap) gridWrap.removeAttribute("aria-busy");
  if (agenda) agenda.removeAttribute("aria-busy");
  _reservasCargandoSkeleton = false;
}

function mostrarErrorReservas(mensaje) {
  limpiarEstadoCargaReservas();
  const txt = esc(mensaje || "No se pudieron cargar las reservas.");
  const htmlErr = `<div class="agenda-empty reservas-error-state" role="alert">
    <i class="bi bi-wifi-off" aria-hidden="true"></i>
    <p>${txt}</p>
    <button type="button" class="btn-add blue" data-reintentar-reservas="1"><i class="bi bi-arrow-clockwise" aria-hidden="true"></i>Reintentar</button>
  </div>`;
  const grid = $("playtomicGrid");
  const agenda = $("agendaWrapper");
  if (grid) grid.innerHTML = htmlErr;
  if (agenda) agenda.innerHTML = htmlErr;
}

function resetBtnGuardar() {
  const btn = $("btnGuardarReserva");
  if (!btn) return;
  btn.disabled = false;
  btn.innerHTML =
    '<i class="bi bi-save" aria-hidden="true"></i>Guardar reserva';
  delete btn.dataset.txt;
  _guardandoReserva = false;
}
function tieneDeudaPendiente(telefono) {
  if (!telefono || typeof deudas === "undefined" || !Array.isArray(deudas))
    return false;
  const telNorm = normalizarTelefono(telefono);
  return deudas.some(
    (d) =>
      d.estado === "Pendiente" && normalizarTelefono(d.telefono) === telNorm,
  );
}
async function cargarReservasHoy(opts = {}) {
  const iso = $("fechaCuadrante").value || fechaLocalISO();
  const mostrarSkel =
    opts.skeleton === true ||
    (opts.skeleton !== false &&
      (_ultimaFechaCargada !== iso || !datosLocales.reservas));
  if (mostrarSkel) mostrarEsqueletoReservas();
  const miReq = ++reqReservas;
  const [resR, resB] = await Promise.all([
    conReintento(() =>
      supabaseClient
        .from("reservas")
        .select(
          "id, cliente, nombre_entidad, telefono, fecha, hora_inicio, duracion_min, pista, estado, pago_estado, tipo_reserva, jugadores, pagos_jugadores, precio, empleado, serie, notas, origen, tipo_cobro, es_happy_hour",
        )
        .eq("fecha", iso)
        .or(FILTRO_NO_CANCELADA),
    ),
    conReintento(() =>
      supabaseClient
        .from("bloqueos_pistas")
        .select("id, pista, fecha, hora_inicio, hora_fin, motivo")
        .eq("fecha", iso)
        .order("hora_inicio"),
    ),
  ]);
  if (miReq !== reqReservas) return;
  if (resR.error) {
    console.error(resR.error);
    toast("No se pudieron cargar las reservas", "err");
    if (_reservasCargandoSkeleton) {
      mostrarErrorReservas("No se pudieron cargar las reservas de este día.");
    }
    return;
  }
  if (resB.error) console.error(resB.error);
  const veniaDeSkeleton = _reservasCargandoSkeleton;
  _ultimaFechaCargada = iso;
  datosLocales.bloqueos = resB.data || [];
  datosLocales.reservas = (resR.data || []).map(mapearReserva);
  limpiarEstadoCargaReservas();
  renderizarCuadrantePlaytomic(datosLocales.reservas);
  dibujarBloqueos();
  if (veniaDeSkeleton) {
    const target =
      esViewportMovilReservas() && vistaReservasMovil === "agenda"
        ? $("agendaWrapper")
        : $("playtomicGrid");
    if (target) {
      target.classList.remove("gp-reservas-reveal");
      void target.offsetWidth;
      target.classList.add("gp-reservas-reveal");
    }
  }
}

function actualizarLabelFecha() {
  const input = $("fechaCuadrante");
  const label = $("fechaCuadranteLabel");
  if (!input || !label) return;
  const iso = input.value;
  if (!iso) {
    label.textContent = "";
    return;
  }
  const [y, m, d] = iso.split("-").map(Number);
  const fecha = new Date(y, m - 1, d, 12);
  const dias = [
    "Domingo",
    "Lunes",
    "Martes",
    "Miércoles",
    "Jueves",
    "Viernes",
    "Sábado",
  ];
  const dd = String(d).padStart(2, "0");
  const mm = String(m).padStart(2, "0");
  const yy = String(y).slice(-2);
  label.textContent = `${dias[fecha.getDay()]}, ${dd}/${mm}/${yy}`;
}
function inicializarFechaHoy() {
  $("fechaCuadrante").value = fechaLocalISO();
  actualizarLabelFecha();
}
let _timeoutReservas = null;
function alCambiarFecha() {
  scrollAhoraPendiente = true;
  scrollAgendaAhoraPendiente = true;
  mostrarAnterioresAgenda = false;
  horasColapsadasAgenda.clear();
  actualizarLabelFecha();
  mostrarEsqueletoReservas();

  clearTimeout(_timeoutReservas);
  _timeoutReservas = setTimeout(() => {
    cargarReservasHoy({ skeleton: true });
  }, 120);
}
function irAFechaHoy() {
  inicializarFechaHoy();
  alCambiarFecha();
}
function cambiarFechaDias(offset) {
  const inputF = $("fechaCuadrante");
  inputF.value = sumarDiasISO(inputF.value || fechaLocalISO(), offset);
  alCambiarFecha();
}

function pobladorPistasModal(pistasSeleccionadas = []) {
  const container = $("modalPistasContainer");
  container.innerHTML = "";
  listaPistas.forEach((p) => {
    const label = document.createElement("label");
    label.className = "pistas-checkbox-item";
    const isChecked =
      pistasSeleccionadas.length === 0
        ? p === "1 PADEL MASTER"
        : pistasSeleccionadas.includes(p);
    label.innerHTML = `<input type="checkbox" name="chkPistasModal" value="${esc(p)}" ${isChecked ? "checked" : ""}><span>${esc(p)}</span>`;
    container.appendChild(label);
  });
}

function obtenerPistasSeleccionadasModal() {
  return Array.from(
    document.querySelectorAll('input[name="chkPistasModal"]:checked'),
  ).map((c) => c.value);
}

enlazarBuscadorCliente($("modalCliente"), $("modalTelefono"));

function puedeEditarReserva(r) {
  if (!esEntrenador()) return true;
  if (r.tipoReserva !== "Entrenamiento") return false;
  const empleadoReserva = String(r.empleado || "")
    .toLowerCase()
    .trim();
  const usuarioActual = String(usuarioSesion.user || "")
    .toLowerCase()
    .trim();
  if (empleadoReserva === usuarioActual) return true;
  const nombreEntrenador = normalizarNombre(usuarioSesion.nombre || "")
    .toLowerCase()
    .trim();
  const clienteReserva = normalizarNombre(r.cliente || "")
    .toLowerCase()
    .trim();
  return !!nombreEntrenador && clienteReserva === nombreEntrenador;
}

const DURACIONES_NORMAL = [30, 60, 90, 120, 150, 180, 210, 240, 270, 300];
const DURACIONES_ENTRENO = [60, 120, 180, 240, 300];
function labelDur(d) {
  const h = Math.floor(d / 60);
  const m = d % 60;
  return m === 0 ? `${d} minutos (${h}.0 h)` : `${d} minutos (${h}.5 h)`;
}
function actualizarDuracionesSelect(tipo) {
  const selDur = $("modalDuracion");
  const actual = parseInt(selDur.value, 10);
  const durs =
    tipo === "Entrenamiento" ? [...DURACIONES_ENTRENO] : [...DURACIONES_NORMAL];
  if (actual && !durs.includes(actual)) {
    durs.push(actual);
    durs.sort((a, b) => a - b);
  }

  selDur.innerHTML = durs
    .map((d) => `<option value="${d}">${labelDur(d)}</option>`)
    .join("");
  if (actual && durs.includes(actual)) {
    selDur.value = String(actual);
  } else {
    selDur.value = "90";
  }
}

function renderizarCuadrantePlaytomic(reservas) {
  const tabReservas = $("tab-reservas");
  if (!tabReservas || !tabReservas.classList.contains("active")) return;
  const grid = $("playtomicGrid");
  if (!grid) return;
  const wrapper = $("gridWrapper");
  const prevScrollTop = wrapper.scrollTop,
    prevScrollLeft = wrapper.scrollLeft;
  const ppm = pxPorMin();
  const isoGrid = $("fechaCuadrante").value || fechaLocalISO();
  reservas = reservas.filter((r) => r.fecha === isoGrid);

  let rIni = APERT_MIN,
    rFin = obtenerCierreMin(isoGrid);
  reservas.forEach((r) => {
    const a = timeToMin(r.horaInicio),
      b = a + (parseInt(r.duracionMin, 10) || 90);
    if (a < rIni) rIni = a;
    if (b > rFin) rFin = b;
  });
  (datosLocales.bloqueos || []).forEach((b) => {
    const a = timeToMin(b.hora_inicio);
    if (a < rIni) rIni = a;
    const f = timeToMin(b.hora_fin);
    if (f > rFin) rFin = f;
  });
  horaInicioGrid = Math.floor(rIni / 60);
  horaFinGrid = (Math.ceil(rFin / 30) * 30 - 30) / 60;
  const frag = document.createDocumentFragment();
  const corner = document.createElement("div");
  corner.className = "grid-header-corner";
  corner.textContent = "Hora";
  frag.appendChild(corner);
  listaPistas.forEach((pista) => {
    const hp = document.createElement("div");
    hp.className = "grid-header-pista";
    hp.textContent = pista;
    hp.title = pista;
    frag.appendChild(hp);
  });
  const colTime = document.createElement("div");
  colTime.className = "col-time-axis";
  for (let min = horaInicioGrid * 60; min <= horaFinGrid * 60; min += 30) {
    const el = document.createElement("div");
    const bloqueado = esCerrado(min, isoGrid);
    el.className =
      "time-slot-label" +
      (bloqueado ? " blocked" : min % 60 === 0 ? " hour" : "");
    el.textContent = minToTimeStr(min);
    colTime.appendChild(el);
  }
  const esHoy = isoGrid === fechaLocalISO();
  let topPxAhora = -1;
  if (esHoy) {
    const ah = new Date();
    const minAhora = ah.getHours() * 60 + ah.getMinutes();
    const minGridIni = horaInicioGrid * 60,
      minGridFin = horaFinGrid * 60 + 30;
    if (minAhora >= minGridIni && minAhora <= minGridFin)
      topPxAhora = (minAhora - minGridIni) * ppm;
  }

  if (topPxAhora >= 0) {
    grid.style.setProperty("--now-top", `${topPxAhora}px`);
  } else {
    grid.style.setProperty("--now-top", `-100px`);
  }

  frag.appendChild(colTime);
  let totalReservasPista = 0;
  listaPistas.forEach((pista) => {
    const colPista = document.createElement("div");
    colPista.className = "court-column";
    colPista.dataset.pista = pista;
    for (let min = horaInicioGrid * 60; min <= horaFinGrid * 60; min += 30) {
      const slot = document.createElement("div");
      const bloqueado = esCerrado(min, isoGrid);
      slot.className =
        "slot " + (bloqueado ? "blocked" : min % 60 === 0 ? "hour" : "half");
      slot.dataset.min = min;
      slot.dataset.pista = pista;
      colPista.appendChild(slot);
    }
    if (topPxAhora >= 0) {
      const line = document.createElement("div");
      line.className = "court-line-now";
      colPista.appendChild(line);
    }
    reservas
      .filter((r) => r.pista === pista)
      .forEach((r) => {
        totalReservasPista++;
        const card = document.createElement("div");
        const iniMin = timeToMin(r.horaInicio);
        const dur = parseInt(r.duracionMin, 10) || 90;
        const topPx = (iniMin - horaInicioGrid * 60) * ppm;
        const heightPx = dur * ppm - 2;
        const nJug = parseInt(r.numJugadores, 10) || 4;
        const arrPagos = String(r.pagosJugadores || "").split(",");
        while (arrPagos.length < nJug) arrPagos.push("0");
        const esPagadoIdx = (i) => {
          const p = arrPagos[i];
          return p === "Efectivo" || p === "Tarjeta";
        };
        let pagados = 0;
        for (let i = 0; i < nJug; i++) if (esPagadoIdx(i)) pagados++;
        const totalPagado = pagados >= nJug;

        let estiloTipo = "card-normal-striped";
        if (r.tipoReserva === "Pena") estiloTipo = "card-pena-striped";
        if (r.tipoReserva === "Torneo") estiloTipo = "card-torneo-striped";
        if (r.tipoReserva === "Entrenamiento") {
          estiloTipo =
            esEntrenador() &&
            String(r.empleado || "") === String(usuarioSesion.user || "")
              ? "card-entreno-propio"
              : "card-entreno-striped";
        }
        const clasePagada = totalPagado ? " pagada" : "";

        const tieneNota = !!String(r.notas || "").trim();
        card.className = `reserva-card ${estiloTipo}${heightPx < 100 ? " compact" : ""}${tieneNota ? " has-nota" : ""}${clasePagada}`;
        card.style.top = `${topPx}px`;
        card.style.height = `${heightPx}px`;
        card.draggable = r.tipoReserva !== "Torneo";
        card.dataset.id = r.id;
        card.dataset.tipo = r.tipoReserva || "Normal";
        card.dataset.estado = r.estado || "";
        card.tabIndex = 0;
        card.setAttribute("role", "button");
        card.setAttribute(
          "aria-label",
          `Reserva de ${r.cliente}, pista ${pista}, de ${r.horaInicio} a ${minToTimeStr(iniMin + dur)}. ${tieneNota ? "Tiene nota." : ""}`,
        );
        const badge = totalPagado
          ? `<div class="badge-pagado"><i class="bi bi-check-lg" aria-hidden="true"></i>Pagado</div>`
          : pagados > 0
            ? `<div class="badge-parcial">Parcial ${pagados}/${nJug}</div>`
            : `<div class="badge-sin-pagar">Sin pagar</div>`;
        let dots = '<div class="pagos-dots-container">';
        for (let i = 0; i < nJug; i++) {
          const ok = esPagadoIdx(i);
          dots += `<span class="pago-dot ${ok ? "pagado" : "pendiente"}">${ok ? '<i class="bi bi-check-lg" aria-hidden="true"></i>' : '<i class="bi bi-x-lg" aria-hidden="true"></i>'}</span>`;
        }
        dots += "</div>";

        const iconoOrigen = r.esHappyHour
          ? '<i class="bi bi-sun icono-hh" aria-hidden="true" title="Reserva con Happy Hour"></i>'
          : r.origen === "web"
            ? '<i class="bi bi-globe2" aria-hidden="true" title="Reserva hecha desde la web"></i>'
            : "";

        const tieneDeuda = tieneDeudaPendiente(r.telefono);
        const iconoDeuda = tieneDeuda
          ? '<span class="badge-deuda-reserva" title="Atención: cliente con deuda pendiente"><i class="bi bi-exclamation-circle" aria-hidden="true"></i> Deuda</span>'
          : "";

        card.innerHTML = `
<div class="resize-handle resize-top" data-resize="top"></div>
<div class="reserva-top">${badge}${iconoDeuda}${dots}</div>
<div class="reserva-title">${iconoOrigen}${r.serie ? '<i class="bi bi-repeat" aria-hidden="true"></i>' : ""}${esc(r.nombreEntidad ? r.nombreEntidad : r.cliente)}</div>
${tieneNota && heightPx >= 150 ? `<div class="reserva-nota-txt">${esc(r.notas)}</div>` : ""}
<div class="reserva-time"><span>${esc(r.horaInicio)} - ${minToTimeStr(iniMin + dur)}</span>${tieneNota ? '<span class="nota-flag"><i class="bi bi-sticky-fill" aria-hidden="true"></i>Nota</span>' : ""}</div>
<div class="resize-handle resize-bottom" data-resize="bottom"></div>`;
        card.title = `${r.cliente} · ${r.horaInicio}-${minToTimeStr(iniMin + dur)}${tieneNota ? "\nNota: " + r.notas : ""}`;
        colPista.appendChild(card);
      });
    (datosLocales.bloqueos || [])
      .filter((b) => b.pista === pista)
      .forEach((b) => {
        const iniMin = timeToMin(b.hora_inicio);
        const finMin = timeToMin(b.hora_fin);
        const dur = finMin - iniMin;
        const topPx = (iniMin - horaInicioGrid * 60) * ppm;
        const heightPx = dur * ppm - 2;
        const card = document.createElement("div");
        card.className =
          "reserva-card card-bloqueo" + (heightPx < 100 ? " compact" : "");
        card.style.top = `${topPx}px`;
        card.style.height = `${heightPx}px`;
        card.dataset.bloqueoId = b.id;
        card.setAttribute(
          "aria-label",
          `Pista ${pista} bloqueada de ${String(b.hora_inicio).slice(0, 5)} a ${String(b.hora_fin).slice(0, 5)}${b.motivo ? ": " + b.motivo : ""}`,
        );
        card.title = b.motivo || "Pista bloqueada";
        card.innerHTML = `
<div class="reserva-top"><div class="badge-bloqueo"><i class="bi bi-lock" aria-hidden="true"></i>Bloqueada</div></div>
<div class="reserva-title">${esc(b.motivo || "No disponible")}</div>
<div class="reserva-time"><span>${esc(String(b.hora_inicio).slice(0, 5))} - ${esc(String(b.hora_fin).slice(0, 5))}</span></div>`;
        colPista.appendChild(card);
      });
    frag.appendChild(colPista);
  });
  grid.innerHTML = "";
  grid.appendChild(frag);
  const cierreGrid = obtenerCierreMin(isoGrid);
  const ventanas = [
    [9 * 60, 14 * 60],
    [17 * 60, cierreGrid],
  ];
  const minDisp =
    listaPistas.length *
    ventanas.reduce((s, [a, b]) => s + Math.max(0, b - a), 0);
  let minOcup = 0;
  reservas.forEach((r) => {
    const a = timeToMin(r.horaInicio),
      b = a + (parseInt(r.duracionMin, 10) || 90);
    ventanas.forEach(([v1, v2]) => {
      minOcup += Math.max(0, Math.min(b, v2) - Math.max(a, v1));
    });
  });
  $("statOcupacion").innerText =
    `${Math.min(100, Math.round((minOcup / minDisp) * 100)) || 0}%`;
  $("statNumReservas").innerText = totalReservasPista;
  if (scrollAhoraPendiente && wrapper.clientHeight > 0) {
    scrollAhoraPendiente = false;
    if (topPxAhora >= 0) wrapper.scrollTop = Math.max(0, topPxAhora - 90);
    else wrapper.scrollTop = Math.max(0, (9 * 60 - horaInicioGrid * 60) * ppm);
    wrapper.scrollLeft = 0;
  } else {
    wrapper.scrollTop = prevScrollTop;
    wrapper.scrollLeft = prevScrollLeft;
  }
  aplicarVistaReservas();
  renderizarAgendaMovil(reservas, isoGrid);
}
setInterval(() => {
  if (document.hidden || !usuarioSesion) return;
  if ($("fechaCuadrante").value !== fechaLocalISO()) return;
  const ahora = new Date();
  const ahoraTxt = $("agendaAhoraText");
  if (ahoraTxt) {
    ahoraTxt.textContent = `AHORA · ${minToTimeStr(ahora.getHours() * 60 + ahora.getMinutes())}`;
  }
  const grid = $("playtomicGrid");
  if (!grid || !grid.querySelector(".court-line-now")) return;
  const ppm = pxPorMin();
  const minAhora = ahora.getHours() * 60 + ahora.getMinutes();
  const top = (minAhora - horaInicioGrid * 60) * ppm;
  grid.style.setProperty("--now-top", `${top}px`);
}, 60000);

window.addEventListener(
  "resize",
  debounce(() => {
    if (usuarioSesion)
      renderizarCuadrantePlaytomic(datosLocales.reservas || []);
  }, 200),
);

(function iniciarInteraccionGrid() {
  const grid = $("playtomicGrid");
  grid.addEventListener("click", (e) => {
    if (suprimirClick) return;
    const card = e.target.closest(".reserva-card");
    if (card) {
      if (card.classList.contains("card-bloqueo")) return;
      const r = (datosLocales.reservas || []).find(
        (x) => String(x.id) === card.dataset.id,
      );
      if (r) {
        if (!puedeEditarReserva(r)) {
          toast("Solo puedes gestionar tus propios entrenamientos", "warn");
          return;
        }
        abrirModalEditarReserva(r);
      }
      return;
    }
    const slot = e.target.closest(".slot");
    if (slot) {
      const min = parseInt(slot.dataset.min, 10);
      abrirModalNuevaReserva(
        [slot.dataset.pista],
        minToTimeStr(min),
        esCerrado(min) ? "Torneo" : "Normal",
      );
    }
  });
  grid.addEventListener("keydown", (e) => {
    const card = e.target.closest(".reserva-card");
    if (!card || card.classList.contains("card-bloqueo")) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      const r = (datosLocales.reservas || []).find(
        (x) => String(x.id) === card.dataset.id,
      );
      if (r && puedeEditarReserva(r)) abrirModalEditarReserva(r);
    }
  });
  grid.addEventListener("contextmenu", (e) => {
    if (e.target.closest(".reserva-card")) e.preventDefault();
  });
  grid.addEventListener("dragstart", (e) => {
    const card = e.target.closest(".reserva-card");
    if (!card || card.classList.contains("card-bloqueo")) return;
    dragGrabOffsetY = e.clientY - card.getBoundingClientRect().top;
    e.dataTransfer.setData("text/plain", card.dataset.id);
    e.dataTransfer.effectAllowed = "move";
  });
  grid.addEventListener("dragover", (e) => {
    if (e.target.closest(".court-column")) e.preventDefault();
  });
  grid.addEventListener("drop", (e) => {
    const col = e.target.closest(".court-column");
    if (!col) return;
    e.preventDefault();
    const id = e.dataTransfer.getData("text/plain");
    const topEnCol =
      e.clientY - col.getBoundingClientRect().top - dragGrabOffsetY;
    moverReservaAccion(
      id,
      minToTimeStr(horaDesdeTop(topEnCol)),
      col.dataset.pista,
    );
  });
  let tdrag = null;
  grid.addEventListener(
    "touchstart",
    (e) => {
      const card = e.target.closest(".reserva-card");
      if (
        !card ||
        card.dataset.tipo === "Torneo" ||
        card.classList.contains("card-bloqueo") ||
        e.touches.length !== 1 ||
        e.target.closest(".resize-handle")
      )
        return;
      const t = e.touches[0];
      tdrag = {
        card,
        id: card.dataset.id,
        x0: t.clientX,
        y0: t.clientY,
        activo: false,
        rect: null,
      };
      tdrag.timer = setTimeout(() => {
        if (!tdrag) return;
        tdrag.activo = true;
        tdrag.rect = card.getBoundingClientRect();
        card.classList.add("dragging-touch");
        if (navigator.vibrate) navigator.vibrate(12);
      }, 1000);
    },
    { passive: true },
  );
  grid.addEventListener(
    "touchmove",
    (e) => {
      if (!tdrag) return;
      const t = e.touches[0];
      if (!tdrag.activo) {
        if (Math.hypot(t.clientX - tdrag.x0, t.clientY - tdrag.y0) > 8) {
          clearTimeout(tdrag.timer);
          tdrag = null;
        }
        return;
      }
      e.preventDefault();
      tdrag.card.style.transform = `translate(${t.clientX - tdrag.x0}px, ${t.clientY - tdrag.y0}px) scale(1.03)`;
    },
    { passive: false },
  );
  function finTouch(e) {
    if (!tdrag) return;
    clearTimeout(tdrag.timer);
    const d = tdrag;
    tdrag = null;
    if (!d.activo) return;
    d.card.classList.remove("dragging-touch");
    d.card.style.transform = "";
    suprimirClick = true;
    setTimeout(() => {
      suprimirClick = false;
    }, 400);
    if (e.type === "touchcancel") return;
    const t = e.changedTouches[0];
    const col = Array.from(grid.querySelectorAll(".court-column")).find((c) => {
      const r = c.getBoundingClientRect();
      return t.clientX >= r.left && t.clientX <= r.right;
    });
    if (!col) return;
    const nuevoTop =
      d.rect.top + (t.clientY - d.y0) - col.getBoundingClientRect().top;
    moverReservaAccion(
      d.id,
      minToTimeStr(horaDesdeTop(nuevoTop)),
      col.dataset.pista,
    );
  }
  grid.addEventListener("touchend", finTouch);
  grid.addEventListener("touchcancel", finTouch);
})();
(function iniciarResizeReservas() {
  const wrapper = $("gridWrapper");
  if (!wrapper) return;

  let resize = null;
  let longPressTimer = null;

  function iniciarResize(ev, handle, r) {
    ev.preventDefault();
    ev.stopPropagation();
    const col = handle.closest(".court-column");
    const iniOriginal = timeToMin(r.horaInicio);
    const durOriginal = parseInt(r.duracionMin, 10) || 90;
    const clientY = ev.touches ? ev.touches[0].clientY : ev.clientY;
    const wasDraggable = handle.closest(".reserva-card").draggable;

    const card = handle.closest(".reserva-card");
    card.draggable = false;

    resize = {
      card,
      tipo: handle.dataset.resize,
      id: r.id,
      fecha: r.fecha,
      pista: r.pista,
      iniOriginal,
      durOriginal,
      startY: clientY,
      wasDraggable,
      preview: { ini: iniOriginal, dur: durOriginal },
    };

    card.classList.add("resizing");
    document.body.style.cursor = "ns-resize";
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
    document.addEventListener("touchmove", onMove, { passive: false });
    document.addEventListener("touchend", onUp);
    document.addEventListener("touchcancel", onUp);
  }

  function onDown(ev) {
    if (suprimirClick) return;
    const handle = ev.target.closest(".resize-handle");
    if (!handle) return;
    const card = handle.closest(".reserva-card");
    if (!card || card.classList.contains("card-bloqueo")) return;

    const r = (datosLocales.reservas || []).find(
      (x) => String(x.id) === card.dataset.id,
    );
    if (!r) return;
    if (!puedeEditarReserva(r)) {
      toast("Solo puedes ajustar tus propios entrenamientos", "warn");
      return;
    }

    if (ev.type === "touchstart") {
      if (ev.touches.length !== 1) return;
      const startY = ev.touches[0].clientY;

      longPressTimer = setTimeout(() => {
        longPressTimer = null;
        if (navigator.vibrate) navigator.vibrate(30);
        iniciarResize(ev, handle, r);
      }, 500);

      const cancelarPorMovimiento = (e) => {
        if (!longPressTimer) return;
        const y = e.touches[0].clientY;
        if (Math.abs(y - startY) > 10) {
          clearTimeout(longPressTimer);
          longPressTimer = null;
          limpiarListenersTemporales();
        }
      };

      const cancelarPorSoltar = () => {
        if (!longPressTimer) return;
        clearTimeout(longPressTimer);
        longPressTimer = null;
        limpiarListenersTemporales();
      };

      const limpiarListenersTemporales = () => {
        document.removeEventListener("touchmove", cancelarPorMovimiento);
        document.removeEventListener("touchend", cancelarPorSoltar);
        document.removeEventListener("touchcancel", cancelarPorSoltar);
      };

      document.addEventListener("touchmove", cancelarPorMovimiento, {
        passive: true,
      });
      document.addEventListener("touchend", cancelarPorSoltar);
      document.addEventListener("touchcancel", cancelarPorSoltar);
    } else {
      iniciarResize(ev, handle, r);
    }
  }

  function onMove(ev) {
    if (!resize) return;
    ev.preventDefault();
    const y = ev.touches ? ev.touches[0].clientY : ev.clientY;
    const ppm = pxPorMin();
    const deltaMin = Math.round((y - resize.startY) / ppm / 30) * 30;
    const { iniOriginal, durOriginal, tipo } = resize;

    if (tipo === "top") {
      const ini = Math.max(
        horaInicioGrid * 60,
        Math.min(iniOriginal + deltaMin, iniOriginal + durOriginal - 60),
      );
      const dur = durOriginal + (iniOriginal - ini);
      resize.preview = { ini, dur };
    } else {
      const dur = Math.max(
        60,
        Math.min(durOriginal + deltaMin, horaFinGrid * 60 + 30 - iniOriginal),
      );
      resize.preview = { ini: iniOriginal, dur };
    }

    resize.card.style.top = `${(resize.preview.ini - horaInicioGrid * 60) * ppm}px`;
    resize.card.style.height = `${resize.preview.dur * ppm - 2}px`;
  }

  async function onUp() {
    if (!resize) return;
    const r = resize;
    resize = null;
    document.removeEventListener("mousemove", onMove);
    document.removeEventListener("mouseup", onUp);
    document.removeEventListener("touchmove", onMove);
    document.removeEventListener("touchend", onUp);
    document.removeEventListener("touchcancel", onUp);
    document.body.style.cursor = "";
    r.card.classList.remove("resizing");
    r.card.draggable = r.wasDraggable;

    if (r.preview.ini === r.iniOriginal && r.preview.dur === r.durOriginal) {
      renderizarCuadrantePlaytomic(datosLocales.reservas);
      return;
    }

    const nuevaHora = minToTimeStr(r.preview.ini);
    const nuevaDur = r.preview.dur;
    const cierre = obtenerCierreMin(r.fecha);

    if (r.preview.ini + nuevaDur > cierre) {
      toast("Excede el cierre del día", "err");
      renderizarCuadrantePlaytomic(datosLocales.reservas);
      return;
    }

    const solapa = (datosLocales.reservas || []).find((x) => {
      if (String(x.id) === String(r.id)) return false;
      if (x.pista !== r.pista || x.fecha !== r.fecha) return false;
      if (x.estado === "Cancelada") return false;
      const a = timeToMin(x.horaInicio);
      const b = a + (parseInt(x.duracionMin, 10) || 90);
      return r.preview.ini < b && r.preview.ini + nuevaDur > a;
    });

    if (solapa) {
      toast(`Solapa con ${solapa.cliente} (${solapa.horaInicio})`, "err");
      renderizarCuadrantePlaytomic(datosLocales.reservas);
      return;
    }

    const bloqueo = (datosLocales.bloqueos || []).find((b) => {
      if (b.pista !== r.pista || b.fecha !== r.fecha) return false;
      const a = timeToMin(b.hora_inicio);
      const bF = timeToMin(b.hora_fin);
      return r.preview.ini < bF && r.preview.ini + nuevaDur > a;
    });

    if (bloqueo) {
      toast("La pista está bloqueada en ese tramo", "err");
      renderizarCuadrantePlaytomic(datosLocales.reservas);
      return;
    }

    const res = (datosLocales.reservas || []).find(
      (x) => String(x.id) === String(r.id),
    );
    const pagos = String(res?.pagosJugadores || "").split(",");
    const hayCobros = pagos.some((p) => p === "Efectivo" || p === "Tarjeta");

    if (hayCobros) {
      toast("Quita los pagos antes de cambiar la duración", "warn");
      renderizarCuadrantePlaytomic(datosLocales.reservas);
      return;
    }

    const nuevoPrecio = precioParaFechaHora(
      r.fecha,
      nuevaHora,
      nuevaDur,
      res?.tipoReserva,
    );
    const upd = { hora_inicio: nuevaHora, duracion_min: nuevaDur };
    if (nuevoPrecio != null) upd.precio = nuevoPrecio;

    suprimirClick = true;
    setTimeout(() => {
      suprimirClick = false;
    }, 400);

    try {
      const { error } = await supabaseClient
        .from("reservas")
        .update(upd)
        .eq("id", r.id);
      if (error) throw error;
      if (res) {
        res.horaInicio = nuevaHora;
        res.duracionMin = nuevaDur;
        if (nuevoPrecio != null) res.precio = nuevoPrecio;
      }
      const extra = nuevoPrecio != null ? ` · ${eur(nuevoPrecio)}` : "";
      toast(`Ajustada: ${nuevaHora} · ${nuevaDur} min${extra}`);
    } catch (err) {
      console.error(err);
      toast("No se pudo ajustar: " + (err.message || err), "err");
    } finally {
      renderizarCuadrantePlaytomic(datosLocales.reservas);
    }
  }

  wrapper.addEventListener("mousedown", onDown);
  wrapper.addEventListener("touchstart", onDown, { passive: false });
})();
function horaDesdeTop(topPx) {
  const ppm = pxPorMin();
  let m = horaInicioGrid * 60 + Math.round(topPx / ppm / 30) * 30;
  return Math.max(horaInicioGrid * 60, Math.min(horaFinGrid * 60, m));
}

async function buscarConflicto({ pistas, fechas, iniMin, dur, excluirId }) {
  if (!fechas.length) return null;
  const fechasUnicas = [...new Set(fechas)].sort();
  const { data, error } = await leerTodo(() =>
    supabaseClient
      .from("reservas")
      .select("id, pista, fecha, hora_inicio, duracion_min, cliente")
      .in("pista", pistas)
      .in("fecha", fechasUnicas)
      .or(FILTRO_NO_CANCELADA)
      .order("id"),
  );
  if (error) throw error;
  const fin = iniMin + dur;
  return (
    (data || []).find((r) => {
      if (excluirId && String(r.id) === String(excluirId)) return false;
      const a = timeToMin(r.hora_inicio),
        b = a + (parseInt(r.duracion_min, 10) || 90);
      return iniMin < b && fin > a;
    }) || null
  );
}
function precioParaFechaHora(fecha, hora, dur, tipoReserva = "Normal") {
  const t = { ...TARIFAS_DEFECTO, ...(datosLocales.tarifas || {}) };
  if (tipoReserva === "Entrenamiento") {
    const horaRate = (t.entrenamiento && t.entrenamiento[60]) || 10;
    return redondear2((dur / 60) * horaRate);
  }
  const esFestivo = (datosLocales.festivos || []).includes(fecha);
  const franja =
    esFinde(fecha) || esFestivo
      ? t.finde
      : timeToMin(hora) < bloqueDescansoInicio
        ? t.semanaManana
        : t.semanaTarde;
  if (!franja) return null;
  const exacto = franja[dur];
  if (exacto !== null && exacto !== undefined) return exacto;
  if (franja[90] != null) return redondear2((dur / 90) * franja[90]);
  return null;
}

async function moverReservaAccion(idRes, nuevaHora, nuevaPista) {
  const t = (datosLocales.reservas || []).find(
    (r) => String(r.id) === String(idRes),
  );
  if (!t) return;
  if (!puedeEditarReserva(t)) {
    toast("Solo puedes mover tus propios entrenamientos", "warn");
    return;
  }
  if (nuevaHora === t.horaInicio && nuevaPista === t.pista) return;
  const dur = parseInt(t.duracionMin, 10) || 90;
  const ini = timeToMin(nuevaHora);
  if (esFranjaBloqueada(ini, ini + dur, t.tipoReserva, t.fecha))
    return toast("Horario no permitido para este tipo de reserva", "err");
  const iniMin = ini,
    finMin = ini + dur;
  const conflictoLocal = (datosLocales.reservas || []).find((r) => {
    if (String(r.id) === String(idRes)) return false;
    if (r.pista !== nuevaPista || r.fecha !== t.fecha) return false;
    if (r.estado === "Cancelada") return false;
    const a = timeToMin(r.horaInicio),
      b = a + (parseInt(r.duracionMin, 10) || 90);
    return iniMin < b && finMin > a;
  });
  if (conflictoLocal)
    return toast(
      `No se puede mover: ${nuevaPista} está ocupada a las ${conflictoLocal.horaInicio} (${conflictoLocal.cliente})`,
      "err",
    );
  const conflictoBloqueo = (datosLocales.bloqueos || []).find((b) => {
    if (b.pista !== nuevaPista || b.fecha !== t.fecha) return false;
    const a = timeToMin(b.hora_inicio),
      bF = timeToMin(b.hora_fin);
    return iniMin < bF && finMin > a;
  });
  if (conflictoBloqueo)
    return toast(
      `No se puede mover: ${nuevaPista} está bloqueada a las ${String(conflictoBloqueo.hora_inicio).slice(0, 5)} (${conflictoBloqueo.motivo || "sin motivo"})`,
      "err",
    );

  if (t.serie) {
    const ok = await customConfirm(
      "Esta reserva forma parte de una serie (peña). Si la mueves, solo cambias esta semana; las demás siguen como estaban. ¿Continuar?",
    );
    if (!ok) return;
  }

  const tieneCobros = String(t.pagosJugadores || "")
    .split(",")
    .some((p) => p === "Efectivo" || p === "Tarjeta");

  const precioBase = precioParaFechaHora(
    t.fecha,
    nuevaHora,
    dur,
    t.tipoReserva,
  );

  let nuevoPrecio = null;
  if (!tieneCobros) {
    if (t.esHappyHour) {
      const ok = await customConfirm(
        `Esta reserva tenía Happy Hour o Última Pista aplicada.\nSi la mueves a otra hora, el descuento dejará de aplicar y el precio volverá al base (${eur(precioBase)}).\n\n¿Mover igualmente?`,
        "Happy Hour aplicado",
      );
      if (!ok) return;
      nuevoPrecio = precioBase;
    } else {
      nuevoPrecio = precioBase;
    }
  }

  const upd = {
    hora_inicio: nuevaHora,
    pista: nuevaPista,
    es_happy_hour: false,
  };
  if (
    nuevoPrecio != null &&
    Math.abs(nuevoPrecio - (Number(t.precio) || 0)) > 0.004
  )
    upd.precio = nuevoPrecio;

  try {
    const { error } = await supabaseClient
      .from("reservas")
      .update(upd)
      .eq("id", t.id);
    if (error) throw error;
    t.horaInicio = nuevaHora;
    t.pista = nuevaPista;
    if (upd.precio != null) t.precio = upd.precio;
    const extra = upd.precio != null ? ` · ${eur(upd.precio)}` : "";
    toast(`Reserva movida a ${nuevaPista} · ${nuevaHora}${extra}`);
    renderizarCuadrantePlaytomic(datosLocales.reservas);
  } catch (err) {
    console.error(err);
    if (err && err.code === "23P01") {
      toast(
        `No se puede mover: ${nuevaPista} ya está ocupada en ese horario`,
        "err",
      );
      cargarReservasHoy();
      return;
    }
    if (err && err.code === "23P02") {
      toast("La pista está bloqueada en ese horario", "err");
      cargarReservasHoy();
      return;
    }
    toast("Error al mover la reserva: " + (err.message || err), "err");
  }
}

async function aplicarCambiosSerie({
  cambios,
  offsetDias = 0,
  desdeFecha = null,
}) {
  if (!reservaEnEdicion || !reservaEnEdicion.serie) {
    return toast("Esta reserva no forma parte de una serie", "warn");
  }
  const serie = reservaEnEdicion.serie;

  const ok = await customConfirm(
    `Se aplicará el cambio a TODA la serie desde ${desdeFecha ? fechaBonita(desdeFecha) : "esta reserva"} en adelante.\n\nLas semanas donde haya conflicto (solape o bloqueo) se saltarán y te avisaremos.\n\n¿Continuar?`,
    "Aplicar a toda la serie",
  );
  if (!ok) return;

  const btn = $("btnAplicarSerie");
  setBusy(
    btn,
    true,
    '<i class="bi bi-arrow-repeat bi-spin" aria-hidden="true"></i>Aplicando...',
  );
  try {
    const { data, error } = await supabaseClient.rpc("aplicar_cambio_serie", {
      p_serie: serie,
      p_desde_fecha: desdeFecha,
      p_cambios: cambios,
      p_offset_dias: offsetDias,
      p_saltar_conflictos: true,
    });
    if (error) throw error;
    if (!data || data.ok === false)
      throw new Error((data && data.error) || "No se pudo aplicar");

    const aplicadas = data.aplicadas || 0;
    const saltadas = data.saltadas || [];
    if (saltadas.length === 0) {
      toast(`${aplicadas} reservas actualizadas en la serie`, "ok", 5000);
    } else {
      const lista = saltadas
        .map(
          (s) =>
            `${fechaCorta(s.fecha)}${s.pista ? " · " + s.pista : ""} (${s.motivo})`,
        )
        .join("\n");
      await customConfirm(
        `Se han actualizado ${aplicadas} reservas.\n\nNo se han podido cambiar ${saltadas.length} porque tienen conflicto:\n\n${lista}\n\nRevísalas y hazlo manualmente si quieres.`,
        "Aplicado con saltos",
      );
    }
    cerrarModal();
    cargarReservasHoy();
  } catch (err) {
    console.error(err);
    toast("No se pudo aplicar: " + (err.message || err), "err");
  } finally {
    setBusy(btn, false);
  }
}

async function aplicarSerieDesdeModal() {
  if (!reservaEnEdicion || !reservaEnEdicion.serie) return;
  const iso = $("modalFecha").value;
  const horaInicio = $("modalHora").value;
  const duracionMin = parseInt($("modalDuracion").value, 10) || 90;
  const importe = parseFloat($("modalPrecio").value);
  const pistasSel = obtenerPistasSeleccionadasModal();
  if (!iso || !horaInicio || !pistasSel.length)
    return toast("Revisa fecha, hora y pista", "warn");

  const cambios = {
    hora_inicio: horaInicio,
    duracion_min: duracionMin,
    pista: pistasSel[0],
  };
  if (!isNaN(importe)) cambios.precio = importe;

  const offsetDias = Math.round(
    (new Date(iso + "T12:00:00") -
      new Date(reservaEnEdicion.fecha + "T12:00:00")) /
      86400000,
  );
  const desdeFecha =
    iso < reservaEnEdicion.fecha ? iso : reservaEnEdicion.fecha;

  await aplicarCambiosSerie({
    cambios,
    offsetDias,
    desdeFecha,
  });
}

function precioSugerido() {
  const t = { ...TARIFAS_DEFECTO, ...(datosLocales.tarifas || {}) };
  const tipoReserva = $("modalTipoReserva").value;
  const iso =
    $("modalFecha").value || $("fechaCuadrante").value || fechaLocalISO();
  const hora = $("modalHora").value || "17:00";
  if (tipoReserva === "Entrenamiento") {
    const dur = parseInt($("modalDuracion").value, 10) || 60;
    const horaRate = (t.entrenamiento && t.entrenamiento[60]) || 10;
    return redondear2((dur / 60) * horaRate);
  }
  const esFestivo = (datosLocales.festivos || []).includes(iso);
  const franja =
    esFinde(iso) || esFestivo
      ? t.finde
      : timeToMin(hora) < bloqueDescansoInicio
        ? t.semanaManana
        : t.semanaTarde;
  const tor = tipoReserva === "Torneo";
  const dur = tor
    ? (parseFloat($("modalDuracionHoras").value) || 0) * 60
    : parseInt($("modalDuracion").value, 10) || 90;
  const exacto = franja[dur];
  return exacto !== null && exacto !== undefined
    ? exacto
    : (dur / 90) * franja[90];
}

function recalcularPrecioSugerido(forzar = true) {
  if (!forzar && $("modalReservaId").value) return;
  $("modalPrecio").value = precioSugerido().toFixed(2);
  actualizarVistasJugadoresSplit();
}
function actualizarRepetirPena() {
  const box = $("boxRepetir");
  if (!box || box.hidden) return;
  const info = $("modalRepetirInfo");
  if (!info) return;
  const fechaIni = $("modalFecha").value;
  const fechaFin = $("modalRepetirFin").value;
  if (!fechaIni || !fechaFin) {
    info.style.color = "var(--muted)";
    info.textContent = "Indica la fecha del último partido de la peña.";
    return;
  }
  const [yi, mi, di] = fechaIni.split("-").map(Number);
  const [yf, mf, df] = fechaFin.split("-").map(Number);
  const ini = new Date(yi, mi - 1, di, 12);
  const fin = new Date(yf, mf - 1, df, 12);
  const diff = Math.round((fin - ini) / 86400000);
  if (diff < 0) {
    info.style.color = "var(--red)";
    info.textContent = "La fecha fin no puede ser anterior a la de inicio.";
    return;
  }
  if (diff % 7 !== 0) {
    info.style.color = "var(--orange-text)";
    info.textContent =
      "La fecha fin debe caer en el mismo día de la semana que la de inicio. Si empieza en lunes, debe terminar en lunes.";
    return;
  }
  const semanas = diff / 7 + 1;
  if (semanas > 52) {
    info.style.color = "var(--red)";
    info.textContent = "Máximo 52 semanas.";
    return;
  }
  info.style.color = "var(--green-text)";
  info.textContent = `Se crearán ${semanas} ${semanas === 1 ? "reserva" : "reservas"}: cada semana desde el ${fechaBonita(fechaIni)} hasta el ${fechaBonita(fechaFin)}.`;
}
if ($("modalFecha")) {
  $("modalFecha").addEventListener("change", () => {
    if ($("modalTipoReserva").value !== "Pena") return;
    const fechaIni = $("modalFecha").value;
    if (fechaIni) {
      $("modalRepetirFin").value = sumarDiasISO(fechaIni, 11 * 7);
    }
    actualizarRepetirPena();
  });
}
if ($("modalRepetirFin")) {
  $("modalRepetirFin").addEventListener("change", actualizarRepetirPena);
}
function alCambiarTipo() {
  const selTipo = $("modalTipoReserva");
  if (esEntrenador()) {
    selTipo.value = "Entrenamiento";
    selTipo.disabled = true;
  }
  const t = $("modalTipoReserva").value,
    nueva = !$("modalReservaId").value,
    tor = t === "Torneo";
  $("boxTorneoDur").hidden = !tor;
  const dispDur = tor ? "none" : "block";
  $("lblDur").style.display = dispDur;
  $("modalDuracion").style.display = dispDur;
  actualizarDuracionesSelect(t);
  $("boxRepetir").hidden = !(t === "Pena" && nueva);
  if (t === "Pena" && nueva) {
    if (!$("modalRepetirFin").value) {
      const fechaIni = $("modalFecha").value || fechaLocalISO();
      $("modalRepetirFin").value = sumarDiasISO(fechaIni, 11 * 7);
    }
    actualizarRepetirPena();
  }
  recalcularPrecioSugerido(nueva);
}

(function () {
  const sel = $("modalNumJugadores");
  for (let i = 1; i <= 16; i++)
    sel.appendChild(new Option(i === 1 ? "1 jugador" : `${i} jugadores`, i));
  sel.value = "4";
})();

function alCambiarTipoPago() {
  const radioSel = document.querySelector(
    'input[name="modalTipoPago"]:checked',
  );
  const tipo = radioSel ? radioSel.value : "unico";
  if (tipo === "unico") {
    $("boxPagoUnico").hidden = false;
    $("boxCobroDividido").hidden = true;
  } else {
    $("boxPagoUnico").hidden = true;
    $("boxCobroDividido").hidden = false;
    actualizarVistasJugadoresSplit();
  }
}

async function procesarPagoUnico(metodo) {
  if (!reservaEnEdicion) return;
  if (!navigator.onLine) {
    return toast("Sin conexión. No se puede procesar el cobro.", "err");
  }
  const nJug = parseInt($("modalNumJugadores").value, 10) || 4;

  if (!reservaEnEdicion.id) {
    if (metodo === "0") {
      _pendingPagoUnico = null;
      $("msgPagoUnico").innerText = "";
      $("btnUnicoEfectivo").classList.remove("active");
      $("btnUnicoTarjeta").classList.remove("active");
      $("btnUnicoReset").hidden = true;
      return;
    }
    _pendingPagoUnico = metodo;
    $("msgPagoUnico").style.color = "var(--green)";
    $("msgPagoUnico").innerText = `Se cobrará en ${metodo} al guardar`;
    $("btnUnicoEfectivo").classList.toggle("active", metodo === "Efectivo");
    $("btnUnicoTarjeta").classList.toggle("active", metodo === "Tarjeta");
    $("btnUnicoReset").hidden = false;
    return;
  }

  const btnEf = $("btnUnicoEfectivo");
  const btnTa = $("btnUnicoTarjeta");
  const btnRe = $("btnUnicoReset");
  btnEf.disabled = true;
  btnTa.disabled = true;
  btnRe.disabled = true;
  $("msgPagoUnico").style.color = "var(--muted)";
  $("msgPagoUnico").innerText =
    metodo === "0" ? "Quitando pago..." : "Procesando pago...";

  try {
    const { data, error } = await supabaseClient.rpc(
      "cobrar_reserva_completa",
      {
        p_reserva_id: reservaEnEdicion.id,
        p_metodo: metodo,
        p_empleado: nombreUsuario(),
      },
    );
    if (error) throw error;
    if (data && data.success === false)
      throw new Error(data.message || "Error al procesar");

    if (data) {
      reservaEnEdicion.pagosJugadores = data.pagos;
      reservaEnEdicion.pagoEstado = data.pago_estado;
    }

    if (metodo === "0") {
      $("msgPagoUnico").style.color = "var(--muted)";
      $("msgPagoUnico").innerText =
        "Pago eliminado. Reserva pendiente de cobro.";
      btnEf.classList.remove("active");
      btnTa.classList.remove("active");
      btnRe.hidden = true;
      document
        .querySelectorAll('input[name="modalTipoPago"]')
        .forEach((r) => (r.disabled = false));
    } else {
      $("msgPagoUnico").style.color = "var(--green)";
      $("msgPagoUnico").innerText =
        `✔ Cobrado ${eur(reservaEnEdicion.precio)} (${metodo})`;
      btnEf.classList.toggle("active", metodo === "Efectivo");
      btnTa.classList.toggle("active", metodo === "Tarjeta");
      btnRe.hidden = false;
    }
    actualizarVistasJugadoresSplit();
  } catch (e) {
    console.error(e);
    $("msgPagoUnico").style.color = "var(--red)";
    $("msgPagoUnico").innerText = "Error: " + (e.message || e);
  } finally {
    btnEf.disabled = false;
    btnTa.disabled = false;
    btnRe.disabled = false;
  }
}

document.querySelectorAll('input[name="modalTipoPago"]').forEach((r) => {
  r.addEventListener("change", alCambiarTipoPago);
});
$("btnUnicoEfectivo").addEventListener("click", () =>
  procesarPagoUnico("Efectivo"),
);
$("btnUnicoTarjeta").addEventListener("click", () =>
  procesarPagoUnico("Tarjeta"),
);
$("btnUnicoReset").addEventListener("click", () => procesarPagoUnico("0"));
function actualizarAvisoTituloReserva() {
  if ($("modalReservaId").value) return;
  const fechaModal = $("modalFecha").value;
  if (fechaModal && fechaModal !== fechaLocalISO()) {
    $("modalTitulo").innerHTML =
      `Nueva reserva <span style="color:var(--orange-text); font-size:12px; font-weight:700; display:block; margin-top:2px;">(⚠️ Fecha seleccionada: ${fechaBonita(fechaModal)})</span>`;
  } else {
    $("modalTitulo").innerText = "Nueva reserva";
  }
}
function abrirModalNuevaReserva(
  pistas = ["1 PADEL MASTER"],
  hora = "17:00",
  tipo = "Normal",
) {
  cargarModalReserva();
  if (esEntrenador()) {
    tipo = "Entrenamiento";
    pistas = [pistas[0] || "1 PADEL MASTER"];
  }
  if (!Array.isArray(pistas)) pistas = ["1 PADEL MASTER"];
  if (typeof hora !== "string") hora = "17:00";
  if (typeof tipo !== "string") tipo = "Normal";
  reservaEnEdicion = {
    id: "",
    numJugadores: 4,
    pagosJugadores: "0,0,0,0",
    numJugadoresOrig: 4,
    notas: "",
  };
  _pendingPagoUnico = null;
  actualizarAvisoTituloReserva();
  $("modalReservaId").value = "";
  $("modalCliente").value = "";
  $("modalCliente").dataset.tipo = "Particular";
  $("modalTelefono").value = "";
  $("modalNotas").value = "";
  pobladorPistasModal(pistas);
  $("modalHora").value = hora;
  $("modalDuracion").value = "90";
  $("modalDuracionHoras").value = "8";
  $("modalTipoReserva").value = tipo;
  $("modalFecha").value = $("fechaCuadrante").value || fechaLocalISO();
  const fechaIniDefault = $("modalFecha").value || fechaLocalISO();
  $("modalRepetirFin").value = sumarDiasISO(fechaIniDefault, 11 * 7);
  $("btnEliminarSerie").hidden = true;
  $("btnEliminarReserva").hidden = true;
  $("btnHistorialReserva").hidden = true;
  const _btnDup = $("btnDuplicarReserva");
  if (_btnDup) _btnDup.hidden = true;
  const _btnAplicarSerie = $("btnAplicarSerie");
  if (_btnAplicarSerie) _btnAplicarSerie.hidden = true;
  $("modalNumJugadores").value = "4";

  document.querySelector('input[name="modalTipoPago"][value="unico"]').checked =
    true;
  $("msgPagoUnico").innerText = "";
  $("btnUnicoEfectivo").classList.remove("active");
  $("btnUnicoTarjeta").classList.remove("active");
  document
    .querySelectorAll('input[name="modalTipoPago"]')
    .forEach((r) => (r.disabled = false));
  alCambiarTipoPago();

  alCambiarTipo();
  $("modalPrecio").value = precioSugerido().toFixed(2);
  actualizarVistasJugadoresSplit();
  resetBtnGuardar();
  actualizarBotonWhatsAppModal();
  abrirOverlay("modalReserva");
  setTimeout(() => $("modalCliente").focus(), 60);
}

function abrirModalEditarReserva(res) {
  cargarModalReserva();
  if (!puedeEditarReserva(res)) {
    toast("No puedes editar esta reserva", "warn");
    return;
  }
  reservaEnEdicion = { ...res };
  const nJug = parseInt(res.numJugadores, 10) || 4;
  reservaEnEdicion.numJugadoresOrig = nJug;
  if (!reservaEnEdicion.pagosJugadores)
    reservaEnEdicion.pagosJugadores = Array(nJug).fill("0").join(",");
  $("modalTitulo").innerText = `${res.pista} · ${res.horaInicio}`;
  $("modalReservaId").value = res.id;
  $("modalCliente").value = res.cliente;
  $("modalCliente").dataset.tipo =
    res.tipoReserva === "Pena" ? "Peña" : "Particular";
  $("modalTelefono").value = res.telefono || "";
  $("modalNotas").value = res.notas || "";
  pobladorPistasModal([res.pista]);
  $("modalHora").value = res.horaInicio;
  const durStr = String(res.duracionMin);
  if (!Array.from($("modalDuracion").options).some((o) => o.value === durStr))
    $("modalDuracion").appendChild(new Option(`${durStr} minutos`, durStr));
  $("modalDuracion").value = durStr;
  $("modalDuracionHoras").value = res.duracionMin / 60;
  $("modalTipoReserva").value = res.tipoReserva || "Normal";
  $("modalFecha").value = res.fecha;
  $("btnEliminarSerie").hidden = !res.serie;
  $("btnEliminarReserva").hidden = false;
  $("btnHistorialReserva").hidden = false;
  const _btnDup2 = $("btnDuplicarReserva");
  if (_btnDup2) _btnDup2.hidden = false;
  alCambiarTipo();
  $("modalNumJugadores").value = String(nJug);
  $("modalPrecio").value = parseFloat(res.precio || 0).toFixed(2);

  const pagosArr = String(res.pagosJugadores || "").split(",");
  const pagados = pagosArr.slice(0, nJug);
  const totalPagados = pagados.filter(
    (p) => p === "Efectivo" || p === "Tarjeta",
  ).length;
  const todosMismo =
    totalPagados === nJug && pagados.every((p) => p === pagados[0]);
  const hayAlgunPago = totalPagados > 0;
  const radios = document.querySelectorAll('input[name="modalTipoPago"]');

  if (hayAlgunPago) {
    radios.forEach((r) => (r.disabled = true));
    if (todosMismo) {
      radios[0].checked = true;
      $("msgPagoUnico").innerText = `✔ Pagado en ${pagados[0]}`;
      $("msgPagoUnico").style.color = "var(--green)";
      $(
        pagados[0] === "Efectivo" ? "btnUnicoEfectivo" : "btnUnicoTarjeta",
      ).classList.add("active");
      $("btnUnicoReset").hidden = false;
    } else {
      radios[1].checked = true;
      $("msgPagoUnico").innerText = "";
      $("btnUnicoReset").hidden = true;
    }
  } else {
    radios.forEach((r) => (r.disabled = false));
    const tipoGuardado = res.tipoCobro || "unico";
    if (tipoGuardado === "dividido") {
      radios[1].checked = true;
    } else {
      radios[0].checked = true;
    }
    $("msgPagoUnico").innerText = "";
    $("btnUnicoEfectivo").classList.remove("active");
    $("btnUnicoTarjeta").classList.remove("active");
    $("btnUnicoReset").hidden = true;
  }
  alCambiarTipoPago();
  const ocultar = esEntrenador();
  $("btnEliminarSerie").hidden = ocultar || !res.serie;
  $("btnHistorialReserva").hidden = ocultar;
  const _btnAplicarSerie = $("btnAplicarSerie");
  if (_btnAplicarSerie) _btnAplicarSerie.hidden = ocultar || !res.serie;

  actualizarVistasJugadoresSplit();
  resetBtnGuardar();
  actualizarBotonWhatsAppModal();
  abrirOverlay("modalReserva");
}
function duplicarReservaActual() {
  const id = $("modalReservaId").value;
  if (!id) return;
  const r = (datosLocales.reservas || []).find(
    (x) => String(x.id) === String(id),
  );
  if (!r) return toast("No se encontró la reserva", "err");
  cerrarModal();
  setTimeout(() => {
    abrirModalNuevaReserva([r.pista], r.horaInicio, "Normal");
    $("modalCliente").value = r.cliente || "";
    $("modalCliente").dataset.tipo = "Particular";
    $("modalTelefono").value = r.telefono || "";
    $("modalFecha").value = sumarDiasISO(r.fecha, 7);
    actualizarAvisoTituloReserva();
    $("modalHora").value = r.horaInicio;
    const dur = String(r.duracionMin || 90);
    if (Array.from($("modalDuracion").options).some((o) => o.value === dur))
      $("modalDuracion").value = dur;
    $("modalNumJugadores").value = String(r.numJugadores || 4);
    $("modalPrecio").value = parseFloat(r.precio || 0).toFixed(2);
    $("modalNotas").value = r.notas || "";
    actualizarVistasJugadoresSplit();
    actualizarBotonWhatsAppModal();
    toast(
      "Reserva duplicada con fecha de la semana siguiente. Ajusta la fecha/hora y pulsa Guardar.",
      "ok",
      6000,
    );
  }, 250);
}
function actualizarVistasJugadoresSplit() {
  if (!reservaEnEdicion) return;
  const nJug = parseInt($("modalNumJugadores").value, 10) || 4;
  reservaEnEdicion.numJugadores = nJug;
  const precioTotal = parseFloat($("modalPrecio").value) || 0;
  const precioUnitario = nJug ? precioTotal / nJug : 0;
  $("badgePrecioUnitario").innerText = `${eur(precioUnitario)} / pers`;
  const arrPagos = String(reservaEnEdicion.pagosJugadores || "").split(",");
  while (arrPagos.length < nJug) arrPagos.push("0");
  reservaEnEdicion.pagosJugadores = arrPagos.slice(0, nJug).join(",");
  const container = $("splitJugadoresContainer");
  container.innerHTML = "";
  let pagados = 0;
  const sinId = !reservaEnEdicion.id;
  for (let j = 1; j <= nJug; j++) {
    const metodo = arrPagos[j - 1] || "0";
    const pagado = metodo === "Efectivo" || metodo === "Tarjeta";
    if (pagado) pagados++;
    const cardJ = document.createElement("div");
    cardJ.className = `card-jugador-item ${metodo === "Efectivo" ? "estado-efectivo" : metodo === "Tarjeta" ? "estado-tarjeta" : ""}`;
    const dis = sinId ? "disabled" : "";
    cardJ.innerHTML = `
<div>
<div class="jugador-info-title">Jugador ${j}</div>
<div class="jugador-info-sub">${pagado ? `<i class="bi bi-check-lg" aria-hidden="true"></i>Pagado (${metodo})` : '<i class="bi bi-clock" aria-hidden="true"></i>Pendiente'} · ${eur(precioUnitario)}</div>
</div>
<div class="jugador-actions">
<button type="button" ${dis} data-j="${j}" data-m="Efectivo" class="btn-pay-toggle btn-pay-efectivo" aria-label="Pagar en efectivo"><i class="bi bi-currency-euro" aria-hidden="true"></i></button>
<button type="button" ${dis} data-j="${j}" data-m="Tarjeta" class="btn-pay-toggle btn-pay-tarjeta" aria-label="Pagar con tarjeta"><i class="bi bi-credit-card" aria-hidden="true"></i></button>
${pagado ? `<button type="button" ${dis} data-j="${j}" data-m="0" class="btn-pay-toggle btn-pay-reset" aria-label="Quitar pago"><i class="bi bi-x-lg" aria-hidden="true"></i></button>` : ""}
</div>`;
    container.appendChild(cardJ);
  }
  if (sinId) {
    const nota = document.createElement("div");
    nota.className = "split-nota";
    nota.textContent = "Guarda la reserva para poder registrar los cobros.";
    container.appendChild(nota);
  }
  const badge = $("badgeEstadoPagoGlobal");
  if (pagados >= nJug) {
    badge.className = "badge-pagado";
    badge.innerHTML =
      '<i class="bi bi-check-circle" aria-hidden="true"></i>Totalmente pagado';
  } else if (pagados > 0) {
    badge.className = "badge-parcial";
    badge.innerText = `Pendiente (${pagados}/${nJug} pagados)`;
  } else {
    badge.className = "badge-sin-pagar";
    badge.innerHTML = `<i class="bi bi-exclamation-circle" aria-hidden="true"></i>Sin pagar (0/${nJug})`;
  }
}

async function autoGuardarPrecio() {
  if (!reservaEnEdicion || !reservaEnEdicion.id) return;
  const inputPrecio = $("modalPrecio");
  const nuevoPrecio = parseFloat(inputPrecio.value);

  if (isNaN(nuevoPrecio) || nuevoPrecio < 0) return;
  if (nuevoPrecio === parseFloat(reservaEnEdicion.precio)) return;
  inputPrecio.style.borderColor = "var(--blue)";

  try {
    const { error } = await supabaseClient
      .from("reservas")
      .update({ precio: nuevoPrecio })
      .eq("id", reservaEnEdicion.id);

    if (error) throw error;

    reservaEnEdicion.precio = nuevoPrecio;
    actualizarVistasJugadoresSplit();
    inputPrecio.style.borderColor = "var(--green)";
    setTimeout(() => {
      inputPrecio.style.borderColor = "";
    }, 1500);
  } catch (err) {
    console.error(err);
    inputPrecio.style.borderColor = "var(--red)";
    if (
      err.code === "P0001" ||
      (err.message && err.message.includes("reserva_con_cobros"))
    ) {
      toast(
        "No puedes cambiar el precio porque hay pagos registrados. Quita los pagos primero.",
        "err",
      );
    } else {
      toast("Error al guardar el precio: " + (err.message || err), "err");
    }
    inputPrecio.value = parseFloat(reservaEnEdicion.precio).toFixed(2);
  }
}

$("splitJugadoresContainer").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-j]");
  if (b && !b.disabled)
    cambiarPagoJugador(parseInt(b.dataset.j, 10), b.dataset.m, b);
});

if ($("modalPrecio")) {
  $("modalPrecio").addEventListener(
    "input",
    debounce(() => autoGuardarPrecio(), 800),
  );
}

async function cambiarPagoJugador(numJugador, nuevoMetodo, btn) {
  if (!reservaEnEdicion || !reservaEnEdicion.id) return;
  if (!navigator.onLine) {
    return toast("Sin conexión. No se puede registrar el pago.", "err");
  }
  document
    .querySelectorAll("#splitJugadoresContainer button")
    .forEach((x) => (x.disabled = true));
  try {
    const { data, error } = await supabaseClient.rpc("cobrar_jugador_atomic", {
      p_reserva_id: reservaEnEdicion.id,
      p_num_jugador: numJugador,
      p_metodo_pago: nuevoMetodo,
      p_empleado: nombreUsuario(),
    });
    if (error) toast("Error al registrar el pago: " + error.message, "err");
    else if (data && data.success === false)
      toast(
        data.message === "sin_permiso"
          ? "No tienes permiso para registrar cobros"
          : data.message || "No se pudo registrar el pago",
        "err",
      );
    else if (data && data.pagos !== undefined) {
      reservaEnEdicion.pagosJugadores = data.pagos;
      reservaEnEdicion.pagoEstado = data.pago_estado;
    }
  } finally {
    actualizarVistasJugadoresSplit();
  }
}

function cerrarModal() {
  cerrarOverlay("modalReserva");
  _pendingPagoUnico = null;
  resetBtnGuardar();
  const _btnDup = $("btnDuplicarReserva");
  if (_btnDup) _btnDup.hidden = true;
  const _btnAplicarSerie = $("btnAplicarSerie");
  if (_btnAplicarSerie) _btnAplicarSerie.hidden = true;
}

async function guardarClienteSilencioso(
  nombre,
  telefono,
  tipoCliente = "Particular",
) {
  const row = { nombre, tipo_cliente: tipoCliente };
  if (telefono) row.telefono = telefono;
  if (tipoCliente === "Peña") row.nombre_entidad = nombre;

  const { data: ex, error: errEx } = await supabaseClient
    .from("clientes")
    .select("id, telefono")
    .eq("nombre", nombre)
    .eq("tipo_cliente", tipoCliente)
    .maybeSingle();

  if (errEx) {
    console.error("guardarClienteSilencioso (buscar nombre):", errEx);
    return;
  }

  if (ex) {
    if (
      telefono &&
      ex.telefono &&
      normalizarTelefono(ex.telefono) !== telefono &&
      !(await customConfirm(
        `Ya existe «${nombre}» con el teléfono ${ex.telefono}. ¿Cambiarlo por ${telefono}?\nSi cancelas, su ficha no se modifica.`,
      ))
    )
      return;
    if (telefono) {
      const { error: errUpd } = await supabaseClient
        .from("clientes")
        .update({ telefono })
        .eq("id", ex.id);
      if (errUpd) {
        console.error("guardarClienteSilencioso (update tel):", errUpd);
        toast("No se pudo actualizar el teléfono del cliente", "err");
      }
    }
    return;
  }

  if (telefono && tipoCliente === "Particular") {
    const { data: exPorTel } = await supabaseClient
      .from("clientes")
      .select("id, nombre")
      .eq("telefono", telefono)
      .eq("tipo_cliente", "Particular")
      .maybeSingle();

    if (exPorTel) {
      const ok = await customConfirm(
        `El teléfono ${telefono} ya pertenece al cliente «${exPorTel.nombre}».\n¿Renombrar su ficha a «${nombre}»?\nSi cancelas, se creará una ficha nueva duplicada.`,
        "Cliente con teléfono repetido",
      );
      if (ok) {
        const { error: errRen } = await supabaseClient
          .from("clientes")
          .update({ nombre })
          .eq("id", exPorTel.id);
        if (errRen) {
          console.error("guardarClienteSilencioso (renombrar):", errRen);
          toast("No se pudo renombrar: " + errRen.message, "err");
        }
        return;
      }
    }
  }

  const { error: errIns } = await supabaseClient.from("clientes").insert(row);

  if (errIns) {
    console.error("guardarClienteSilencioso (insert):", errIns);
    if (/duplicate|unique/i.test(errIns.message || "")) {
      toast(
        `No se pudo crear la ficha de «${nombre}»: ya existe otra con el teléfono ${telefono}.\nSi es una peña, revisa que el tipo sea "Peña".`,
        "err",
        8000,
      );
    } else {
      toast(
        `No se pudo crear la ficha de «${nombre}»: ${errIns.message}`,
        "err",
        8000,
      );
    }
  }
}

async function confirmarGuardarReserva() {
  if (_guardandoReserva) return;
  if (!navigator.onLine) {
    return toast(
      "Estás sin conexión. Conéctate a internet para guardar la reserva.",
      "err",
    );
  }
  const cliente = $("modalCliente").value.trim();
  if (!cliente) return toast("Introduce el nombre del cliente", "warn");
  const pistasSel = obtenerPistasSeleccionadasModal();
  if (pistasSel.length === 0)
    return toast("Selecciona al menos una pista", "warn");
  const tipo = $("modalTipoReserva").value;
  if (esEntrenador() && tipo !== "Entrenamiento")
    return toast("Los entrenadores solo pueden crear entrenamientos", "err");
  const esTorneo = tipo === "Torneo";
  const horaInicio = $("modalHora").value;
  const iso = $("modalFecha").value;
  if (!horaInicio || !iso)
    return toast("Indica fecha y hora de inicio", "warn");
  const telefono = normalizarTelefono($("modalTelefono").value);
  if (
    $("modalTelefono").value.trim() &&
    !telefonoValido($("modalTelefono").value)
  )
    return toast("El teléfono no parece válido (mínimo 9 cifras)", "warn");

  if (telefono) {
    const { data: blq } = await supabaseClient
      .from("clientes")
      .select("bloqueado_motivo")
      .eq("telefono", telefono)
      .eq("bloqueado", true)
      .limit(1);
    if (blq && blq.length) {
      const motivo = blq[0].bloqueado_motivo || "sin motivo especificado";
      return toast(
        `Este cliente está bloqueado y no puede reservar (${motivo}). Avisa a la jefa.`,
        "err",
      );
    }

    const hoyISO = fechaLocalISO();
    const { data: blqPersist } = await supabaseClient
      .from("clientes_bloqueados")
      .select("motivo, expira_at")
      .eq("telefono_norm", telefono)
      .or(`expira_at.is.null,expira_at.gt.${hoyISO}`)
      .limit(1);
    if (blqPersist && blqPersist.length) {
      const motivo = blqPersist[0].motivo || "sin motivo especificado";
      return toast(
        `Este teléfono está bloqueado y no puede reservar (${motivo}). Avisa a la jefa.`,
        "err",
      );
    }

    const { data: deuda, error: errDeuda } = await supabaseClient.rpc(
      "gp_deuda_total_cliente",
      { p_telefono: telefono },
    );
    if (errDeuda) console.warn("No se pudo comprobar la deuda:", errDeuda);
    const deudaNum = Number(deuda) || 0;
    if (deudaNum > 20) {
      const continuar = await customConfirm(
        `Este cliente debe ${eur(deudaNum)} (límite web: ${eur(20)}).\n\nNo podrá reservar por la web hasta que resuelva la deuda, pero desde el panel sí se puede reservar.\n\n¿Crear la reserva igualmente?`,
        "Cliente con deuda pendiente",
      );
      if (!continuar) return;
    }
  }

  const duracionMin = esTorneo
    ? Math.round((parseFloat($("modalDuracionHoras").value) || 0) * 2) * 30
    : parseInt($("modalDuracion").value, 10) || 90;
  if (duracionMin < 30)
    return toast("La duración mínima es de 30 minutos", "warn");
  if (tipo === "Entrenamiento" && duracionMin % 60 !== 0)
    return toast("Los entrenamientos deben ser múltiplos de 1 hora", "warn");
  const iniMin = timeToMin(horaInicio);
  if (esFranjaBloqueada(iniMin, iniMin + duracionMin, tipo, iso))
    return toast("Horario no permitido para este tipo de reserva", "err");
  const numJugadores = parseInt($("modalNumJugadores").value, 10) || 4;
  const importe = parseFloat($("modalPrecio").value);
  if (isNaN(importe) || importe < 0)
    return toast("El precio no es válido", "warn");

  const idExistente = $("modalReservaId").value;
  if (!idExistente) {
    const sugerido = precioParaFechaHora(iso, horaInicio, duracionMin, tipo);
    if (sugerido != null && importe < sugerido * 0.5) {
      const ok = await customConfirm(
        `El precio introducido (${eur(importe)}) es menos de la mitad del sugerido (${eur(sugerido)}).\n\n¿Guardar igualmente?`,
        "Precio muy bajo",
      );
      if (!ok) return;
    }
  }

  let repetirSemanas = 1;
  if (tipo === "Pena" && !idExistente) {
    const fechaFin = $("modalRepetirFin").value;
    if (!fechaFin)
      return toast("Indica la fecha del último partido de la peña", "warn");
    const [yi, mi, di] = iso.split("-").map(Number);
    const [yf, mf, df] = fechaFin.split("-").map(Number);
    const ini = new Date(yi, mi - 1, di, 12);
    const fin = new Date(yf, mf - 1, df, 12);
    const diff = Math.round((fin - ini) / 86400000);
    if (diff < 0)
      return toast(
        "La fecha fin no puede ser anterior a la fecha de inicio",
        "err",
      );
    if (diff % 7 !== 0)
      return toast(
        "La fecha fin debe caer en el mismo día de la semana que la de inicio",
        "err",
      );
    repetirSemanas = diff / 7 + 1;
    if (repetirSemanas > 52)
      return toast("La peña no puede repetirse más de 52 semanas", "warn");
  }

  const notas = $("modalNotas").value.trim();
  const btn = $("btnGuardarReserva");
  _guardandoReserva = true;
  setBusy(
    btn,
    true,
    '<i class="bi bi-arrow-repeat bi-spin" aria-hidden="true"></i>Guardando...',
  );
  try {
    const tipoPagoSeleccionado = document.querySelector(
      'input[name="modalTipoPago"]:checked',
    ).value;
    const tipoCli = $("modalCliente").dataset.tipo || "Particular";
    const esPena = tipoCli === "Peña";

    const payloadBase = {
      cliente,
      nombre_entidad: esPena ? cliente : null,
      telefono: telefono || null,
      hora_inicio: horaInicio,
      duracion_min: duracionMin,
      tipo_reserva: tipo,
      jugadores: numJugadores,
      precio: importe,
      empleado: nombreUsuario(),
      tipo_cobro: tipoPagoSeleccionado,
    };

    let serieAplicar = null;
    if (idExistente && reservaEnEdicion && reservaEnEdicion.serie) {
      const telNuevo = telefono || null;
      const telViejo =
        normalizarTelefono(reservaEnEdicion.telefono || "") || null;
      const entidadNueva = esPena ? cliente : null;
      const entidadVieja = reservaEnEdicion.nombreEntidad || null;
      const cambiaNombre = cliente !== reservaEnEdicion.cliente;
      const cambiaTel = telNuevo !== telViejo;
      const cambiaEntidad = entidadNueva !== entidadVieja;

      if (cambiaNombre || cambiaTel || cambiaEntidad) {
        const aplicar = await customConfirm(
          "Esta reserva forma parte de una serie (peña).\n¿Aplicar el cambio de cliente y teléfono a TODA la serie?\nSi cancelas, solo se cambia en esta reserva.",
          "Reserva recurrente",
        );
        if (aplicar) {
          serieAplicar = {
            serie: reservaEnEdicion.serie,
            cliente,
            telefono: telefono || null,
            nombre_entidad: entidadNueva,
          };
        }
      }
    }

    const filas = [];
    if (idExistente) {
      if (esEntrenador() && !puedeEditarReserva(reservaEnEdicion))
        return toast("No puedes editar esta reserva", "err");
      if (esEntrenador() && pistasSel.length !== 1)
        return toast(
          "Al editar un entrenamiento selecciona una única pista",
          "warn",
        );
      const hayPagos = String(reservaEnEdicion.pagosJugadores || "")
        .split(",")
        .some((p) => p === "Efectivo" || p === "Tarjeta");
      const duracionOriginal = parseInt(reservaEnEdicion.duracionMin, 10) || 90;
      const duracionCambia = duracionMin !== duracionOriginal;
      if (
        hayPagos &&
        (Math.abs(importe - (parseFloat(reservaEnEdicion.precio) || 0)) >
          0.004 ||
          numJugadores !== reservaEnEdicion.numJugadoresOrig ||
          duracionCambia)
      ) {
        return toast(
          "Esta reserva tiene cobros. Quita antes los pagos para cambiar el precio, la duración o los jugadores.",
          "err",
        );
      }
      const conf = await buscarConflicto({
        pistas: [pistasSel[0]],
        fechas: [iso],
        iniMin,
        dur: duracionMin,
        excluirId: idExistente,
      });
      if (conf)
        return toast(
          `La pista '${pistasSel[0]}' ya está ocupada a las ${String(conf.hora_inicio).slice(0, 5)} por ${conf.cliente}`,
          "err",
        );

      const upd = {
        id: idExistente,
        ...payloadBase,
        fecha: iso,
        pista: pistasSel[0],
        es_happy_hour: false,
      };
      if (notas !== String(reservaEnEdicion.notas || "").trim())
        upd.notas = notas;
      if (numJugadores !== reservaEnEdicion.numJugadoresOrig) {
        const pagosOrig = String(reservaEnEdicion.pagosJugadores || "").split(
          ",",
        );
        const eliminados = pagosOrig
          .slice(numJugadores)
          .filter((p) => p === "Efectivo" || p === "Tarjeta");
        if (eliminados.length)
          return toast(
            "No puedes reducir jugadores que ya han pagado. Quita antes su pago.",
            "err",
          );
        const nuevos = pagosOrig.slice(0, numJugadores);
        while (nuevos.length < numJugadores) nuevos.push("0");
        upd.pagos_jugadores = nuevos.join(",");
        upd.pago_estado = nuevos.every(
          (p) => p === "Efectivo" || p === "Tarjeta",
        )
          ? "Pagado"
          : "Sin pagar";
      }
      filas.push(upd);
      for (const p of pistasSel.slice(1)) {
        filas.push({
          ...payloadBase,
          pista: p,
          fecha: iso,
          serie: "",
          pago_estado: "Sin pagar",
          pagos_jugadores: Array(numJugadores).fill("0").join(","),
          notas: notas || null,
        });
      }
    } else {
      const fechas = [];
      for (let w = 0; w < repetirSemanas; w++)
        fechas.push(sumarDiasISO(iso, w * 7));
      const conf = await buscarConflicto({
        pistas: pistasSel,
        fechas,
        iniMin,
        dur: duracionMin,
      });
      if (conf) {
        return toast(
          `No se puede crear: '${conf.pista}' ya está ocupada el ${conf.fecha} (${String(conf.hora_inicio).slice(0, 5)}) por ${conf.cliente}`,
          "err",
        );
      }
      const serieId = repetirSemanas > 1 ? "S_" + Date.now().toString(36) : "";
      fechas.forEach((f) =>
        pistasSel.forEach((p) =>
          filas.push({
            ...payloadBase,
            pista: p,
            fecha: f,
            serie: serieId,
            pago_estado: "Sin pagar",
            pagos_jugadores: Array(numJugadores).fill("0").join(","),
            notas: f === fechas[0] ? notas || null : null,
          }),
        ),
      );
    }

    const { data: rpcData, error: rpcErr } = await supabaseClient.rpc(
      "guardar_reserva_panel",
      {
        p_id: idExistente ? Number(idExistente) : null,
        p_filas: filas,
        p_serie_aplicar: serieAplicar,
      },
    );
    if (rpcErr) throw rpcErr;
    if (!rpcData || rpcData.ok === false)
      throw new Error((rpcData && rpcData.error) || "No se pudo guardar");

    const nuevosIds = rpcData.ids || [];

    if (!idExistente && _pendingPagoUnico && nuevosIds.length === 1) {
      const { data: c, error: eC } = await supabaseClient.rpc(
        "cobrar_reserva_completa",
        {
          p_reserva_id: nuevosIds[0],
          p_metodo: _pendingPagoUnico,
          p_empleado: nombreUsuario(),
        },
      );
      if (eC) throw eC;
      if (c && c.success === false)
        throw new Error(c.message || "No se pudo cobrar la reserva");
    } else if (!idExistente && _pendingPagoUnico && nuevosIds.length > 1) {
      toast(
        "Reservas creadas sin cobrar. Cóbralas una a una para evitar errores en series largas.",
        "warn",
        6000,
      );
    }

    await guardarClienteSilencioso(cliente, telefono, tipoCli);
    const avisarPorWA =
      !idExistente && telefono && telefonoValido(telefono) && nuevosIds[0];
    const datosAviso = {
      cliente,
      telefono,
      fecha: iso,
      horaInicio,
      duracionMin,
      pista: pistasSel[0],
      precio: importe,
    };

    toast(
      idExistente
        ? "Reserva actualizada"
        : filas.length > 1
          ? `${filas.length} reservas creadas`
          : "Reserva creada",
    );
    cerrarModal();
    cargarReservasHoy();
    if (avisarPorWA) {
      setTimeout(async () => {
        try {
          const quiereAvisar = await customConfirm(
            `¿Quieres avisar a ${cliente.split(" ")[0]} por WhatsApp de que su reserva está confirmada?\n\nSe abrirá WhatsApp con un mensaje predefinido con los datos de la reserva.`,
            "Avisar al cliente",
          );
          if (quiereAvisar) abrirWhatsAppReserva(datosAviso);
        } catch (e) {
          console.error("Error al ofrecer aviso por WhatsApp:", e);
        }
      }, 250);
    }
  } catch (err) {
    console.error(err);
    if (err && err.code === "23P01") {
      toast(
        "Esa pista ya está ocupada en ese horario (alguien acaba de reservarla).",
        "err",
      );
      cargarReservasHoy();
      return;
    }
    if (err && err.code === "23P02") {
      toast("La pista está bloqueada en ese horario", "err");
      return;
    }
    if (err && err.code === "23P05") {
      toast("Horario no permitido para este tipo de reserva", "err");
      return;
    }
    toast("Error al guardar la reserva: " + (err.message || err), "err");
  } finally {
    _guardandoReserva = false;
    setBusy(btn, false);
  }
}

async function eliminarReservaRPC(alcance, explicitId = null) {
  const id = explicitId || $("modalReservaId").value;
  if (!id) return false;
  const msg =
    alcance === "serie"
      ? "¿Eliminar esta reserva y todas las siguientes de la serie?"
      : "¿Eliminar esta reserva? Se devolverán los pagos registrados.";
  if (!(await customConfirm(msg))) return false;

  const reserva = (datosLocales.reservas || []).find(
    (x) => String(x.id) === String(id),
  );

  let reservasAfectadas = [];
  if (alcance === "serie" && reserva && reserva.serie) {
    const { data: serieData, error: errSerie } = await supabaseClient
      .from("reservas")
      .select("id, pista, fecha, hora_inicio, duracion_min, cliente")
      .eq("serie", reserva.serie)
      .or(FILTRO_NO_CANCELADA);
    if (errSerie) {
      console.error("No se pudieron leer las reservas de la serie:", errSerie);
    }
    reservasAfectadas = (serieData || [])
      .filter(
        (x) =>
          `${x.fecha}T${String(x.hora_inicio).slice(0, 5)}` >=
          `${reserva.fecha}T${reserva.horaInicio}`,
      )
      .map((x) => ({
        fecha: x.fecha,
        horaInicio: String(x.hora_inicio).slice(0, 5),
        duracionMin: x.duracion_min,
        cliente: x.cliente,
        pista: x.pista,
      }));
  } else if (reserva) {
    reservasAfectadas = [reserva];
  }

  const { data, error } = await supabaseClient.rpc(
    "eliminar_reserva_con_devolucion",
    { p_reserva_id: id, p_alcance: alcance, p_empleado: nombreUsuario() },
  );
  if (error) return toast("No se pudo eliminar: " + error.message, "err");
  if (!data || data.success === false)
    return toast(
      data && data.message === "sin_permiso"
        ? "No tienes permiso para eliminar reservas"
        : (data && data.message) || "No se pudo eliminar la reserva",
      "err",
    );
  if (!explicitId) cerrarModal();
  toast(alcance === "serie" ? "Serie eliminada" : "Reserva eliminada");
  cargarReservasHoy();
  cargarCajaHoy();

  for (const r of reservasAfectadas) {
    await avisarListaEsperaSiCoincide({
      fecha: r.fecha,
      horaInicio: r.horaInicio,
      duracionMin: r.duracionMin,
      cliente: r.cliente,
      pista: r.pista,
    });
  }
  return true;
}

async function buscarEnListaEsperaCoincidencias(fecha, hora, duracion) {
  if (!fecha || !hora) return [];
  const horaCorta = String(hora).slice(0, 5);
  try {
    await supabaseClient.rpc("gp_lista_espera_caducar");
  } catch (e) {
    console.warn("No se pudo caducar la lista de espera:", e);
  }
  const { data, error } = await supabaseClient
    .from("lista_espera")
    .select("id, telefono, fecha, hora, duracion")
    .eq("estado", "pendiente")
    .eq("fecha", fecha)
    .eq("duracion", Number(duracion) || 90);
  if (error) {
    console.warn("No se pudo consultar la lista de espera:", error);
    return [];
  }
  return (data || []).filter(
    (x) => String(x.hora || "").slice(0, 5) === horaCorta,
  );
}

async function avisarListaEsperaSiCoincide(reserva) {
  if (!reserva || !reserva.fecha || !reserva.horaInicio) return;
  const coincidencias = await buscarEnListaEsperaCoincidencias(
    reserva.fecha,
    reserva.horaInicio,
    parseInt(reserva.duracionMin, 10) || 90,
  );
  if (!coincidencias.length) return;

  const fechaTxt = fechaBonita(reserva.fecha);
  const horaTxt = String(reserva.horaInicio).slice(0, 5);
  const durTxt = (parseInt(reserva.duracionMin, 10) || 90) + " min";
  const pistaTxt = reserva.pista ? ` · ${reserva.pista}` : "";

  const abrirWhatsApp = (tel) => {
    const t = telWhatsApp(tel);
    const texto = `Hola, te escribimos de Geopadel. Se ha liberado un hueco que solicitaste: ${fechaTxt} a las ${horaTxt} para ${durTxt}. Si te interesa, puedes reservar en https://geopadelclub.com/reservar o respondiendo a este mensaje. ¡Un saludo!`;
    window.open(
      `https://wa.me/${t}?text=${encodeURIComponent(texto)}`,
      "_blank",
      "noopener,noreferrer",
    );
  };

  if (coincidencias.length === 1) {
    const c = coincidencias[0];
    const ok = await customConfirm(
      `Se ha liberado este hueco:\n${fechaTxt} · ${horaTxt}${pistaTxt} · ${durTxt}\n\nEn lista de espera:\n${c.telefono}\n\n¿Quieres avisarle por WhatsApp?`,
      "Cliente en lista de espera",
    );
    if (ok) abrirWhatsApp(c.telefono);
    cargarListaEspera();
    return;
  }

  const lista = coincidencias
    .map((c, i) => `${i + 1}. ${c.telefono}`)
    .join("\n");
  const ok = await customConfirm(
    `Se ha liberado este hueco:\n${fechaTxt} · ${horaTxt}${pistaTxt} · ${durTxt}\n\nHay ${coincidencias.length} clientes en lista de espera:\n${lista}\n\n¿Avisar al primero por WhatsApp?`,
    "Clientes en lista de espera",
  );
  if (ok) abrirWhatsApp(coincidencias[0].telefono);
  cargarListaEspera();
}

const confirmarEliminarSerie = () => eliminarReservaRPC("serie");
const confirmarEliminarReserva = () => eliminarReservaRPC("unica");

const PP_TIPO_CLASE = {
  Pena: "t-pena",
  Torneo: "t-torneo",
  Entrenamiento: "t-entreno",
};

function estadoPagoReserva(r) {
  const n = parseInt(r.numJugadores, 10) || 4;
  const arr = String(r.pagosJugadores || "").split(",");
  let pagados = 0;
  for (let i = 0; i < n; i++) {
    const p = arr[i];
    if (p === "Efectivo" || p === "Tarjeta") pagados++;
  }
  return { n, pagados, total: pagados >= n };
}

const PP_PESO_CERRADO = 0.45;
const PP_ALTO_CUERPO_MM = 158;

function htmlPaginaImpresion(iso, reservas, meta) {
  let mIni = RESERVA_INI_MIN;
  let mFin = obtenerCierreMin(iso);
  reservas.forEach((r) => {
    const a = timeToMin(r.horaInicio),
      b = a + (parseInt(r.duracionMin, 10) || 90);
    if (a < mIni) mIni = Math.floor(a / 30) * 30;
    if (b > mFin) mFin = Math.ceil(b / 30) * 30;
  });
  const slots = [];
  for (let m = mIni; m < mFin; m += 30) {
    const c = esCerrado(m, iso);
    slots.push({ m, cerrado: c, w: c ? PP_PESO_CERRADO : 1 });
  }
  const total = slots.reduce((t, s) => t + s.w, 0);
  const pos = (min) => {
    let p = 0;
    slots.forEach((s) => {
      p += s.w * Math.min(1, Math.max(0, (min - s.m) / 30));
    });
    return (p / total) * 100;
  };
  const bandas = [];
  slots.forEach((s) => {
    const u = bandas[bandas.length - 1];
    if (s.cerrado && u && u.cerrado) {
      u.w += s.w;
      u.fin = s.m + 30;
    } else bandas.push({ ini: s.m, fin: s.m + 30, w: s.w, cerrado: s.cerrado });
  });
  const claseBanda = (x) => (x.cerrado ? "c" : x.ini % 60 === 0 ? "h" : "m");
  const eje = bandas
    .map(
      (x) =>
        `<div class="pp-b ${claseBanda(x)}" style="flex:${x.w} 1 0">${x.cerrado ? minToTimeStr(x.ini) + "-" + minToTimeStr(x.fin) : minToTimeStr(x.ini)}</div>`,
    )
    .join("");
  const rejilla = bandas
    .map(
      (x) =>
        `<div class="pp-b ${claseBanda(x)}" style="flex:${x.w} 1 0"></div>`,
    )
    .join("");
  const cabeceras = listaPistas
    .map((p) => `<div class="pp-th">${esc(p)}</div>`)
    .join("");
  const columnas = listaPistas
    .map((pista) => {
      const bloques = reservas
        .filter((r) => r.pista === pista)
        .map((r) => {
          const a = timeToMin(r.horaInicio),
            dur = parseInt(r.duracionMin, 10) || 90,
            b = a + dur;
          const top = pos(a),
            alto = pos(b) - top;
          const mm = (alto / 100) * PP_ALTO_CUERPO_MM;
          const pg = estadoPagoReserva(r);
          const pagoTxt = pg.total
            ? "✔ Pagado"
            : pg.pagados > 0
              ? `Pagan ${pg.pagados}/${pg.n}`
              : "Sin pagar";
          const claseTipo = PP_TIPO_CLASE[r.tipoReserva] || "";
          let cls = "pp-res " + claseTipo;
          if (pg.total && !claseTipo) cls += " pagado";
          const nota = String(r.notas || "")
            .replace(/\s+/g, " ")
            .trim();
          if (nota) cls += " nota";
          cls += mm < 8 ? " pp-xs" : mm < 14 ? " pp-s" : "";
          const tipo =
            r.tipoReserva && r.tipoReserva !== "Normal"
              ? ` · ${r.tipoReserva === "Pena" ? "Peña" : esc(r.tipoReserva)}`
              : "";
          const rango = `${minToTimeStr(a)}–${minToTimeStr(b)}`;
          const detalle =
            mm >= 14 ? `<div class="pp-sub">${pagoTxt}${tipo}</div>` : "";
          const notaHtml =
            nota && mm >= 20 ? `<div class="pp-note">✎ ${esc(nota)}</div>` : "";
          const iconoOrigen = r.esHappyHour
            ? "🌞 "
            : r.origen === "web"
              ? "🌐 "
              : "";

          return `<div class="${cls}" style="top:${top.toFixed(3)}%;height:${alto.toFixed(3)}%">
<div class="pp-name">${iconoOrigen}${r.serie ? "↻ " : ""}${esc(r.cliente)}</div>
<div class="pp-time">${rango}</div>${detalle}${notaHtml}</div>`;
        })
        .join("");
      return `<div class="pp-col">${rejilla}${bloques}</div>`;
    })
    .join("");
  const fecha = fechaBonita(iso);
  return `<section class="pp-page">
<div class="pp-head">
<img src="./geopadel.webp" alt="Geopadel" width="256" height="256">
<div class="pp-title"><h1>${esc(fecha.charAt(0).toUpperCase() + fecha.slice(1))}</h1><p>Cuadrante de reservas · ${minToTimeStr(mIni)} – ${minToTimeStr(mFin)}</p></div>
<div class="pp-meta">${meta}</div>
</div>
<div class="pp-grid" style="--pp-n:${listaPistas.length}">
<div class="pp-cols"><div class="pp-th">Hora</div>${cabeceras}</div>
<div class="pp-body"><div class="pp-axis">${eje}</div>${columnas}</div>
</div>
</section>`;
}

async function imprimirDia() {
  const btn = $("btnImprimir");
  setBusy(btn, true);
  try {
    await cargarReservasHoy();
    const iso = $("fechaCuadrante").value || fechaLocalISO();
    const reservas = (datosLocales.reservas || []).filter(
      (r) => r.fecha === iso,
    );
    if (!reservas.length) {
      toast("No hay reservas este día para imprimir", "warn");
      return;
    }
    const impreso = new Date().toLocaleString("es-ES", {
      dateStyle: "short",
      timeStyle: "short",
    });
    const meta = `Reservas del día: ${reservas.length} · Ocupación ${$("statOcupacion").innerText}<br>Impreso: ${esc(impreso)}`;
    const area = $("printArea");
    area.innerHTML = htmlPaginaImpresion(iso, reservas, meta);
    await Promise.all(
      Array.from(area.querySelectorAll("img")).map((im) =>
        im.complete
          ? null
          : new Promise((res) => {
              im.onload = im.onerror = res;
            }),
      ),
    );
    window.print();
  } catch (err) {
    console.error(err);
    toast("No se pudo preparar la impresión: " + (err.message || err), "err");
  } finally {
    setBusy(btn, false);
  }
}

window.addEventListener("afterprint", () => {
  setTimeout(() => {
    const a = $("printArea");
    if (a) a.innerHTML = "";
  }, 1000);
});

const CAMPOS_BONITOS = {
  fecha: "Fecha",
  hora_inicio: "Hora inicio",
  hora: "Hora",
  duracion_min: "Duración (min)",
  tipo_reserva: "Tipo",
  jugadores: "Jugadores",
  precio: "Precio",
  pago_estado: "Estado de pago",
  pagos_jugadores: "Pagos por jugador",
  estado: "Estado",
  pista: "Pista",
  cliente: "Cliente",
  telefono: "Teléfono",
  notas: "Notas",
  serie: "Serie",
  origen: "Origen",
  empleado: "Empleado",
  nombre: "Nombre",
  importe: "Importe",
  rol: "Rol",
  web_habilitado: "Acceso web",
  resuelta_por: "Resuelta por",
  resuelta_at: "Resuelta el",
  creado_por: "Creada por",
  efectivo_sistema: "Efectivo sistema",
  tarjeta: "Tarjeta",
  total: "Total",
  dif_efectivo: "Dif. efectivo",
  dif_datafono: "Dif. datáfono",
  cerrado_por: "Cerrado por",
  franja: "Franja",
  precio_60min: "Precio 60 min",
  precio_90min: "Precio 90 min",
  precio_120min: "Precio 120 min",
  horas_semanales: "Horas semanales",
  horario: "Horario",
  vigente_desde: "Vigente desde",
  declarado_por: "Declarado por",
  categoria: "Categoría",
  visible: "Visible",
};

const campoBonito = (c) => CAMPOS_BONITOS[c] || c;

function valorBonito(v) {
  if (v === null || v === undefined)
    return '<span style="color:var(--muted)">—</span>';
  if (typeof v === "boolean") return v ? "Sí" : "No";
  if (typeof v === "number") return String(v);
  if (typeof v === "object") {
    const s = JSON.stringify(v);
    return esc(s.length > 60 ? s.slice(0, 57) + "…" : s);
  }
  const s = String(v);
  if (!s) return '<span style="color:var(--muted)">—</span>';
  return esc(s.length > 60 ? s.slice(0, 57) + "…" : s);
}

function iconoAccion(a) {
  if (a === "INSERT")
    return '<i class="bi bi-plus-circle" aria-hidden="true"></i>';
  if (a === "DELETE")
    return '<i class="bi bi-trash3" aria-hidden="true"></i>';
  return '<i class="bi bi-pencil-square" aria-hidden="true"></i>';
}

function textoAccion(a) {
  return a === "INSERT"
    ? "Creada"
    : a === "DELETE"
      ? "Eliminada"
      : "Modificada";
}

function agruparCambios(cambios) {
  const grupos = [];
  const mapa = {};
  for (const c of cambios) {
    const k = `${c.ts}|${c.empleado || ""}|${c.accion}`;
    if (!mapa[k]) {
      mapa[k] = { ...c, campos: [] };
      grupos.push(mapa[k]);
    }
    if (c.campo)
      mapa[k].campos.push({
        campo: c.campo,
        antes: c.valor_antiguo,
        despues: c.valor_nuevo,
      });
  }
  return grupos;
}

function dibujarHistorial(cambios) {
  if (!cambios || !cambios.length) {
    return '<p style="color:var(--muted);text-align:center;padding:16px">Sin cambios registrados todavía.</p>';
  }
  const grupos = agruparCambios(cambios);
  return `<ol style="list-style:none;padding:0;margin:0">${grupos
    .map((g) => {
      const ts = new Date(g.ts);
      const fecha = isNaN(ts.getTime())
        ? "—"
        : ts.toLocaleString("es-ES", {
            dateStyle: "short",
            timeStyle: "short",
          });
      const cls = `hist-item accion-${g.accion}`;
      const camposHtml = g.campos.length
        ? `<ul class="hist-cambios">${g.campos
            .map(
              (c) =>
                `<li><b>${esc(campoBonito(c.campo))}:</b> ${valorBonito(c.antes)} → ${valorBonito(c.despues)}</li>`,
            )
            .join("")}</ul>`
        : "";
      return `<li class="${cls}">
<div class="hist-meta">
${iconoAccion(g.accion)}
<b>${textoAccion(g.accion)}</b>
<span style="color:var(--muted)">${esc(fecha)} · ${esc(g.empleado || "sistema")}</span>
</div>
${camposHtml}
</li>`;
    })
    .join("")}</ol>`;
}

async function verHistorialReserva() {
  cargarModalHistorial();
  const id = $("modalReservaId").value;
  if (!id) return;
  $("histTitulo").innerText = "Historial de la reserva";
  $("histCuerpo").innerHTML = '<p style="color:var(--muted)">Cargando...</p>';
  abrirOverlay("modalHistorial");
  try {
    const { data, error } = await supabaseClient.rpc("gp_historial_reserva", {
      p_reserva_id: Number(id),
    });
    if (error) throw error;
    if (!data || !data.ok) {
      $("histCuerpo").innerHTML =
        `<p style="color:var(--red);text-align:center;padding:16px">No tienes permiso para ver el historial.</p>`;
      return;
    }
    $("histCuerpo").innerHTML = dibujarHistorial(data.cambios);
  } catch (e) {
    console.error(e);
    $("histCuerpo").innerHTML =
      `<p style="color:var(--red);text-align:center;padding:16px">No se pudo cargar el historial: ${esc(e.message || e)}</p>`;
  }
}

function cerrarHistorial() {
  cerrarOverlay("modalHistorial");
}

async function comprobarDisponibilidadListaEspera(lista) {
  if (!lista || !lista.length) return {};
  const fechas = [...new Set(lista.map((x) => x.fecha))];
  const resultados = {};
  await Promise.all(
    fechas.map(async (fecha) => {
      try {
        const { data, error } = await supabaseClient.rpc("web_disponibilidad", {
          p_fecha: fecha,
        });
        if (!error && data && data.ok) {
          resultados[fecha] = data.slots || [];
        } else {
          resultados[fecha] = null;
        }
      } catch (e) {
        resultados[fecha] = null;
      }
    }),
  );
  return resultados;
}

function hayPistaLibre(disponibilidad, fecha, hora, duracion) {
  const slots = disponibilidad[fecha];
  if (!slots) return true;
  const horaCorta = String(hora || "").slice(0, 5);
  const slot = slots.find((s) => s.hora === horaCorta);
  if (!slot) return false;
  const op = (slot.opciones || []).find((o) => o.dur === Number(duracion));
  if (!op) return false;
  return Number(op.libres) > 0;
}

async function cargarListaEspera() {
  const tb = $("listaEsperaBody");
  if (!tb) return;
  if (typeof filasEsqueleto === "function") {
    tb.innerHTML = filasEsqueleto(5, 3);
  }

  try {
    await supabaseClient.rpc("gp_lista_espera_caducar");
  } catch (e) {
    console.warn("No se pudo caducar la lista de espera:", e);
  }

  const hoy = fechaLocalISO();
  const ahoraMad = ahoraMadrid();
  const minAhora = ahoraMad.minutos;
  const MARGEN_CADUCADA = 15;

  const { data, error } = await supabaseClient
    .from("lista_espera")
    .select("*")
    .eq("estado", "pendiente")
    .gte("fecha", hoy)
    .order("fecha", { ascending: true })
    .order("hora", { ascending: true, nullsFirst: true });

  if (error) {
    tb.innerHTML =
      '<tr><td colspan="5" class="tabla-empty" style="color:var(--red)">Error al cargar</td></tr>';
    return;
  }

  listaEsperaCache = (data || []).filter((x) => {
    if (x.fecha !== hoy) return true;
    if (!x.hora) return true;
    const [h, m] = String(x.hora).split(":").map(Number);
    const minSol = (h || 0) * 60 + (m || 0);
    return minSol + MARGEN_CADUCADA >= minAhora;
  });

  if (!listaEsperaCache.length) {
    tb.innerHTML =
      '<tr><td colspan="5" class="tabla-empty">Nadie en lista de espera</td></tr>';
    return;
  }

  const disponibilidad =
    await comprobarDisponibilidadListaEspera(listaEsperaCache);

  const fmtF = (iso) => {
    const [y, m, d] = String(iso).split("-");
    return `${d}/${m}/${y}`;
  };

  tb.innerHTML = listaEsperaCache
    .map((x) => {
      const hayHueco = hayPistaLibre(
        disponibilidad,
        x.fecha,
        x.hora,
        x.duracion,
      );
      const botonAvisar = hayHueco
        ? `<button type="button" class="btn-add gray" data-espera-avisar="${esc(x.id)}"><i class="bi bi-whatsapp" aria-hidden="true"></i>Avisar (WhatsApp)</button>`
        : `<button type="button" class="btn-add gray btn-sin-hueco" aria-disabled="true" title="No hay pista libre en ese día, hora y duración"><i class="bi bi-whatsapp" aria-hidden="true"></i>Sin hueco</button>`;
      return `
        <tr>
            <td data-label="Fecha"><b>${esc(fmtF(x.fecha))}</b></td>
            <td data-label="Hora">${x.hora ? esc(String(x.hora).slice(0, 5)) : '<span class="cli-muted">—</span>'}</td>
            <td data-label="Duración">${x.duracion} min</td>
            <td data-label="Teléfono"><a href="tel:${esc(x.telefono)}" class="cli-tel-link">${esc(x.telefono)}</a>${botonCopiarTel(x.telefono)}</td>
            <td data-label="Acciones" class="esc-acciones">
                ${botonAvisar}
                <button type="button" class="btn-add danger" data-espera-borrar="${esc(x.id)}"><i class="bi bi-trash3" aria-hidden="true"></i>Quitar</button>
            </td>
        </tr>
    `;
    })
    .join("");
}

function telWhatsApp(tel) {
  const t = String(tel || "").replace(/\D/g, "");
  if (t.startsWith("34") && t.length === 11) return t;
  if (t.length === 9) return "34" + t;
  return t;
}
function construirMensajeWhatsAppReserva(r) {
  const dur = parseInt(r.duracionMin, 10) || 90;
  const [h, m] = String(r.horaInicio || "0:0")
    .split(":")
    .map(Number);
  const fin = minToTimeStr((h || 0) * 60 + (m || 0) + dur);
  const nombrePila =
    String(r.cliente || "")
      .trim()
      .split(" ")[0] || "cliente";
  const fecha = fechaBonita(r.fecha, true);
  const precio = eur(r.precio);
  return (
    "Hola " +
    nombrePila +
    ", tu reserva en Geopadel esta confirmada:\n\n" +
    "Fecha: " +
    fecha +
    "\n" +
    "Hora: " +
    r.horaInicio +
    " - " +
    fin +
    "\n" +
    "Pista: " +
    r.pista +
    "\n" +
    "Precio: " +
    precio +
    " (se paga en el club)\n\n" +
    "¡Nos vemos en la pista!"
  );
}
function abrirWhatsAppReserva(r) {
  if (!r || !r.telefono) {
    toast("El cliente no tiene teléfono", "warn");
    return;
  }
  const tel = telWhatsApp(r.telefono);
  if (!tel || tel.length < 9) {
    toast("El teléfono no es válido", "warn");
    return;
  }
  const msg = construirMensajeWhatsAppReserva(r);
  const url = `https://wa.me/${tel}?text=${encodeURIComponent(msg)}`;

  window.open(url, "_blank");
}
function actualizarBotonWhatsAppModal() {
  const btn = $("btnWhatsAppReserva");
  if (!btn) return;
  const id = $("modalReservaId").value;
  const tel = ($("modalTelefono").value || "").trim();
  btn.hidden = !(id && telefonoValido(tel));
}
async function anadirEsperaManual(e) {
  e.preventDefault();
  const msg = $("msgEsp");
  const btn = $("btnEspAdd");
  if (!msg || !btn) return;
  msg.innerText = "";
  const fecha = $("espFecha").value;
  const hora = $("espHora").value;
  const dur = parseInt($("espDuracion").value, 10) || 90;
  const rawTel = $("espTelefono").value.trim();
  if (!fecha || !hora) {
    msg.style.color = "var(--red)";
    msg.innerText = "Indica fecha y hora";
    return;
  }
  if (!telefonoValido(rawTel)) {
    msg.style.color = "var(--red)";
    msg.innerText = "El teléfono no parece válido (mínimo 9 cifras)";
    return;
  }
  const tel = normalizarTelefono(rawTel);
  setBusy(
    btn,
    true,
    '<i class="bi bi-arrow-repeat bi-spin" aria-hidden="true"></i>Añadiendo...',
  );
  try {
    const horaNorm = hora.length === 5 ? hora + ":00" : hora;
    const { data, error } = await supabaseClient.rpc(
      "gp_lista_espera_insertar",
      {
        p_fecha: fecha,
        p_hora: horaNorm,
        p_duracion: dur,
        p_telefono: tel,
      },
    );
    if (error) throw error;
    if (!data || !data.ok) {
      const t = {
        sin_permiso: "No tienes permiso para añadir a la lista",
        fecha_invalida: "La fecha no es válida",
        hora_invalida: "La hora no es válida",
        duracion_invalida: "La duración no es válida",
        telefono_invalido: "El teléfono no es válido",
      };
      msg.style.color = "var(--red)";
      msg.innerText = t[data && data.error] || "No se pudo añadir";
      return;
    }
    msg.style.color = "var(--green)";
    msg.innerText = "Añadido a la lista";
    $("espTelefono").value = "";
    cargarListaEspera();
  } catch (err) {
    console.error(err);
    msg.style.color = "var(--red)";
    msg.innerText = "No se pudo añadir: " + (err.message || err);
  } finally {
    setBusy(btn, false);
  }
}

document.addEventListener("click", async (e) => {
  const btnAvisar = e.target.closest("[data-espera-avisar]");
  if (btnAvisar) {
    const id = btnAvisar.dataset.esperaAvisar;
    const fila = listaEsperaCache.find((x) => String(x.id) === String(id));
    if (!fila) return toast("No se encontró la solicitud", "err");

    const tel = telWhatsApp(fila.telefono);
    if (!tel) return toast("El cliente no tiene teléfono", "err");

    const ok = await customConfirm(
      "¿Enviar aviso por WhatsApp a este cliente?\n\nSe abrirá WhatsApp con un mensaje predefinido indicándole que hay un hueco disponible.",
      "Avisar por WhatsApp",
    );
    if (!ok) return;

    const fechaTxt = fechaBonita(fila.fecha);
    const horaTxt = fila.hora ? String(fila.hora).slice(0, 5) : "";
    const durTxt = fila.duracion + " minutos";
    const mensaje =
      `Hola, te escribimos de Geopadel. Se ha liberado un hueco que solicitaste: ` +
      `${fechaTxt}` +
      (horaTxt ? ` a las ${horaTxt}` : "") +
      ` para ${durTxt}. ` +
      `Si te interesa, puedes reservar en https://geopadelclub.com/reservar o respondiendo a este mensaje. ¡Un saludo!`;

    const url = `https://wa.me/${tel}?text=${encodeURIComponent(mensaje)}`;
    window.open(url, "_blank", "noopener,noreferrer");

    const { data, error } = await supabaseClient
      .from("lista_espera")
      .update({ estado: "avisado" })
      .eq("id", id)
      .select("id");
    if (error) return toast("No se pudo marcar: " + error.message, "err");
    if (!data || !data.length)
      return toast("No se pudo marcar: sin permiso o fila inexistente", "err");
    toast("Aviso enviado por WhatsApp");
    cargarListaEspera();
  }

  const btnBorrar = e.target.closest("[data-espera-borrar]");
  if (btnBorrar) {
    if (!(await customConfirm("¿Eliminar de la lista de espera?"))) return;
    const { data, error } = await supabaseClient
      .from("lista_espera")
      .delete()
      .eq("id", btnBorrar.dataset.esperaBorrar)
      .select("id");
    if (error) return toast("No se pudo eliminar: " + error.message, "err");
    if (!data || !data.length)
      return toast(
        "No se pudo eliminar: sin permiso o fila inexistente",
        "err",
      );
    toast("Eliminado de la lista");
    cargarListaEspera();
  }
});

if ($("btnRefrescarEspera")) {
  $("btnRefrescarEspera").addEventListener("click", cargarListaEspera);
}

(function initListaEsperaManual() {
  const form = $("formListaEspera");
  if (!form) return;
  const f = $("espFecha");
  if (f && !f.value) f.value = fechaLocalISO();
  form.addEventListener("submit", anadirEsperaManual);
})();

const navReservasBtn = $("nav-reservas");
if (navReservasBtn) {
  navReservasBtn.addEventListener("click", () => {
    setTimeout(() => {
      if ($("tab-reservas").classList.contains("active")) cargarListaEspera();
    }, 50);
  });
}

function dibujarBloqueos() {
  const tb = $("bloqueosBody");
  const ftxt = $("bloqueosFechaTxt");
  const iso = $("fechaCuadrante").value || fechaLocalISO();
  if (ftxt) ftxt.innerText = fechaBonita(iso);
  if (!tb) return;
  const lista = (datosLocales.bloqueos || [])
    .slice()
    .sort((a, b) => String(a.hora_inicio).localeCompare(String(b.hora_inicio)));
  if (!lista.length) {
    tb.innerHTML =
      '<tr><td colspan="4" class="tabla-empty">Sin bloqueos para este día</td></tr>';
    return;
  }
  tb.innerHTML = lista
    .map(
      (b) => `<tr>
<td data-label="Pista"><b>${esc(b.pista)}</b></td>
<td data-label="Horario">${esc(String(b.hora_inicio).slice(0, 5))} – ${esc(String(b.hora_fin).slice(0, 5))}</td>
<td data-label="Motivo">${esc(b.motivo || "—")}</td>
<td data-label="Acciones"><button type="button" class="btn-del-prod" data-bloqueo-del="${esc(b.id)}" aria-label="Desbloquear"><i class="bi bi-unlock" aria-hidden="true"></i></button></td>
</tr>`,
    )
    .join("");
}

async function crearBloqueo() {
  const pista = $("bloqueoPista").value;
  const fecha = $("fechaCuadrante").value || fechaLocalISO();
  const ini = $("bloqueoIni").value;
  const fin = $("bloqueoFin").value;
  const motivo = $("bloqueoMotivo").value.trim();
  if (!ini || !fin) return toast("Indica el horario del bloqueo", "warn");
  const iniMin = timeToMin(ini);
  const finMin = timeToMin(fin);
  if (finMin <= iniMin)
    return toast("La hora fin debe ser mayor que la de inicio", "warn");
  const pistas = pista ? [pista] : listaPistas;
  const btn = $("btnBloquear");
  setBusy(
    btn,
    true,
    '<i class="bi bi-arrow-repeat bi-spin" aria-hidden="true"></i>Comprobando...',
  );

  try {
    // Excluir pistas que ya tienen un bloqueo solapado en ese tramo
    const pistasSinBloqueo = pistas.filter(
      (p) =>
        !(datosLocales.bloqueos || []).some(
          (b) =>
            b.pista === p &&
            iniMin < timeToMin(String(b.hora_fin).slice(0, 5)) &&
            finMin > timeToMin(String(b.hora_inicio).slice(0, 5)),
        ),
    );

    let eliminarReservas = false;
    if (pistasSinBloqueo.length > 0) {
      let q = supabaseClient
        .from("reservas")
        .select(
          "id, pista, hora_inicio, duracion_min, cliente, tipo_reserva, serie",
        )
        .eq("fecha", fecha)
        .or(FILTRO_NO_CANCELADA);
      if (pista) q = q.eq("pista", pista);

      const { data: resDia, error: errQ } = await q;
      if (errQ) {
        toast("Error al comprobar reservas: " + errQ.message, "err");
        return;
      }

      const conflictos = (resDia || []).filter((r) => {
        if (!pistasSinBloqueo.includes(r.pista)) return false;
        const rIni = timeToMin(String(r.hora_inicio).slice(0, 5));
        const rFin = rIni + (parseInt(r.duracion_min, 10) || 90);
        return iniMin < rFin && finMin > rIni;
      });

      if (conflictos.length > 0) {
        conflictos.sort(
          (a, b) =>
            String(a.pista).localeCompare(String(b.pista)) ||
            String(a.hora_inicio).localeCompare(String(b.hora_inicio)),
        );
        const detalle = conflictos
          .map((r) => {
            const esSerieOPena =
              r.tipo_reserva === "Pena" || Boolean(String(r.serie || "").trim());
            const accion = esSerieOPena
              ? "se cancelará solo esta sesión (peña/serie)"
              : "se eliminará";
            return `• ${r.pista} · ${String(r.hora_inicio).slice(0, 5)} – ${r.cliente} → ${accion}`;
          })
          .join("\n");

        setBusy(btn, false);
        const confirmar = await customConfirm(
          `Hay ${conflictos.length} ${conflictos.length === 1 ? "reserva" : "reservas"} en ese horario:\n\n${detalle}\n\nSi continúas, se devolverán los pagos registrados (si los hubiera) y se bloquearán las pistas.\n\n¿Bloquear de todas formas?`,
          "Reservas solapadas",
        );
        if (!confirmar) return;

        eliminarReservas = true;
        setBusy(
          btn,
          true,
          '<i class="bi bi-arrow-repeat bi-spin" aria-hidden="true"></i>Guardando...',
        );
      }
    }

    const { data, error } = await supabaseClient.rpc("bloquear_pistas_panel", {
      p_pistas: pistas,
      p_fecha: fecha,
      p_hora_inicio: ini,
      p_hora_fin: fin,
      p_motivo: motivo || null,
      p_eliminar_reservas: eliminarReservas,
    });

    if (error) {
      toast("No se pudo bloquear: " + error.message, "err");
      return;
    }
    if (!data || data.ok === false) {
      toast(
        data && data.error === "sin_permiso"
          ? "No tienes permiso para bloquear pistas"
          : "No se pudo realizar el bloqueo",
        "err",
      );
      return;
    }

    const ok = Number(data.bloqueadas) || 0;
    const solape = Number(data.solape) || 0;
    const eliminadas = Number(data.eliminadas) || 0;
    const canceladas = Number(data.canceladas) || 0;

    const partes = [];
    if (ok)
      partes.push(
        `${ok} ${ok === 1 ? "pista bloqueada" : "pistas bloqueadas"}`,
      );
    if (eliminadas)
      partes.push(
        `${eliminadas} ${eliminadas === 1 ? "reserva eliminada" : "reservas eliminadas"}`,
      );
    if (canceladas)
      partes.push(
        `${canceladas} de peña/serie ${canceladas === 1 ? "cancelada" : "canceladas"}`,
      );
    if (solape) partes.push(`${solape} ya tenían bloqueo`);

    if (partes.length) {
      toast(partes.join(" · "), solape ? "warn" : "ok", 6000);
    }

    if (ok) {
      $("bloqueoIni").value = "";
      $("bloqueoFin").value = "";
      $("bloqueoMotivo").value = "";
      cargarReservasHoy();
      if (eliminadas || canceladas) cargarCajaHoy();
    }
  } finally {
    setBusy(btn, false);
  }
}

async function eliminarBloqueo(id) {
  if (!(await customConfirm("¿Desbloquear esta pista en ese tramo?"))) return;
  const { error } = await supabaseClient
    .from("bloqueos_pistas")
    .delete()
    .eq("id", id);
  if (error) return toast("No se pudo eliminar: " + error.message, "err");
  toast("Bloqueo eliminado");
  cargarReservasHoy();
}

(function initBloqueos() {
  const sel = $("bloqueoPista");
  if (!sel) return;
  listaPistas.forEach((p) => {
    const o = document.createElement("option");
    o.value = p;
    o.textContent = p;
    sel.appendChild(o);
  });
  $("btnBloquear").addEventListener("click", crearBloqueo);
  $("bloqueosBody").addEventListener("click", (e) => {
    const b = e.target.closest("[data-bloqueo-del]");
    if (b) eliminarBloqueo(b.dataset.bloqueoDel);
  });
})();

if ($("modalCliente")) {
  $("modalCliente").addEventListener("blur", () => {
    const v = $("modalCliente").value;
    if (v.trim()) $("modalCliente").value = normalizarNombre(v);
  });
}

const PLANTILLAS_EMOJIS = [
  "💯",
  "🎾",
  "🏆",
  "🔥",
  "⚡",
  "💪",
  "🎯",
  "🚀",
  "🌟",
  "✨",
  "💥",
  "🎉",
  "👍",
  "⭐",
  "🏓",
  "🥇",
  "🎪",
  "🏅",
  "😎",
  "🤙",
];

function getDiaSemanaLargoPlantillas(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  const dias = [
    "Domingo",
    "Lunes",
    "Martes",
    "Miércoles",
    "Jueves",
    "Viernes",
    "Sábado",
  ];
  return dias[new Date(y, m - 1, d, 12).getDay()];
}

function copiarTextoPlantilla(texto, msgExito) {
  copiarTexto(texto).then((ok) => {
    if (ok) {
      toast(msgExito || "Copiado", "ok");
    } else {
      toast("No se pudo copiar", "err");
    }
  });
}

async function generarPlantillasManana() {
  const cont = $("plantillasContenido");
  if (!cont) return;
  const btn = $("btnGenerarPlantillas");
  setBusy(
    btn,
    true,
    '<i class="bi bi-arrow-repeat bi-spin" aria-hidden="true"></i>Generando...',
  );
  cont.innerHTML =
    '<p class="limp-leyenda">Cargando disponibilidad de mañana...</p>';

  try {
    const manana = sumarDiasISO(fechaLocalISO(), 1);
    const { data, error } = await supabaseClient.rpc("web_disponibilidad", {
      p_fecha: manana,
    });
    if (error) throw error;

    if (!data || !data.ok) {
      cont.innerHTML =
        '<p class="limp-leyenda" style="color:var(--red);text-align:center">No se pudo cargar la disponibilidad</p>';
      return;
    }

    const slotsValidos = (data.slots || [])
      .map((s) => {
        const op90 = (s.opciones || []).find((o) => o.dur === 90);
        return op90 && op90.libres > 0
          ? { hora: s.hora, libres: op90.libres }
          : null;
      })
      .filter(Boolean);

    if (!slotsValidos.length) {
      cont.innerHTML =
        '<p class="limp-leyenda" style="text-align:center">No hay huecos libres de 90 minutos para mañana.</p>';
      return;
    }

    const diaSemana = getDiaSemanaLargoPlantillas(manana);
    const usados = [];
    const plantillas = [];

    slotsValidos.forEach((slot) => {
      const disponibles = PLANTILLAS_EMOJIS.filter((e) => !usados.includes(e));
      const emoji = disponibles.length
        ? disponibles[Math.floor(Math.random() * disponibles.length)]
        : PLANTILLAS_EMOJIS[
            Math.floor(Math.random() * PLANTILLAS_EMOJIS.length)
          ];
      usados.push(emoji);

      const finMin = timeToMin(slot.hora) + 90;
      const finStr = minToTimeStr(finMin);
      const texto = `${diaSemana} ${slot.hora} - ${finStr}\n${emoji}\n${emoji}\n${emoji}\n${emoji}`;

      plantillas.push({
        hora: slot.hora,
        fin: finStr,
        emoji,
        texto,
        pistasLibres: slot.libres,
      });
    });

    cont.innerHTML = `
      <div style="margin-bottom:16px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <button type="button" class="btn-add blue" id="btnCopiarTodasPlantillas">
          <i class="bi bi-clipboard" aria-hidden="true"></i>Copiar todas (${plantillas.length})
        </button>
        <button type="button" class="btn-add" id="btnModoEnvio" style="background:var(--ok-btn)">
          <i class="bi bi-send" aria-hidden="true"></i>Modo envío paso a paso
        </button>
        <span style="font-size:12px;color:var(--muted);font-weight:700">
          ${plantillas.length} ${plantillas.length === 1 ? "plantilla generada" : "plantillas generadas"}
        </span>
      </div>
      <div style="display:flex;flex-direction:column;gap:12px">
        ${plantillas
          .map(
            (p, idx) => `
          <div style="background:var(--surface-2);border:1px solid var(--border);border-radius:var(--radius-md);padding:12px">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:8px;flex-wrap:wrap">
              <span style="font-size:13px;color:var(--heading);font-weight:800">
                ${esc(p.hora)} - ${esc(p.fin)}
              </span>
              <span style="font-size:11px;color:var(--muted);font-weight:700">
                ${p.pistasLibres} ${p.pistasLibres === 1 ? "pista libre" : "pistas libres"}
              </span>
            </div>
            <pre style="margin:0;font-family:'Courier New',monospace;font-size:14px;white-space:pre-wrap;line-height:1.6;color:var(--text)">${esc(p.texto)}</pre>
            <button type="button" class="btn-add blue" style="margin-top:10px;font-size:12px;padding:6px 12px" data-copiar-plantilla="${idx}">
              <i class="bi bi-clipboard" aria-hidden="true"></i>Copiar
            </button>
          </div>
        `,
          )
          .join("")}
      </div>
    `;

    $("btnCopiarTodasPlantillas").addEventListener("click", () => {
      const todas = plantillas.map((p) => p.texto).join("\n\n---\n\n");
      copiarTextoPlantilla(todas, `${plantillas.length} plantillas copiadas`);
    });

    $("btnModoEnvio").addEventListener("click", () => {
      abrirModoEnvioPlantillas(plantillas);
    });

    cont.querySelectorAll("[data-copiar-plantilla]").forEach((b) => {
      b.addEventListener("click", () => {
        const idx = parseInt(b.dataset.copiarPlantilla, 10);
        const p = plantillas[idx];
        if (p) copiarTextoPlantilla(p.texto, "Plantilla copiada");
      });
    });
  } catch (err) {
    console.error(err);
    cont.innerHTML = `<p class="limp-leyenda" style="color:var(--red);text-align:center">Error: ${esc(err.message || err)}</p>`;
  } finally {
    setBusy(btn, false);
  }
}
if ($("btnDuplicarReserva")) {
  $("btnDuplicarReserva").addEventListener("click", duplicarReservaActual);
}
if ($("btnCopiarTelReserva")) {
  $("btnCopiarTelReserva").addEventListener("click", () => {
    copiarTelefono($("modalTelefono").value);
  });
}
function abrirModoEnvioPlantillas(plantillas) {
  if (!plantillas || !plantillas.length) return;

  let idx = 0;

  const overlay = document.createElement("div");
  overlay.style.cssText = `
    position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.72);
    display:flex;align-items:center;justify-content:center;padding:16px;
  `;

  const card = document.createElement("div");
  card.style.cssText = `
    background:var(--surface);border-radius:16px;max-width:520px;width:100%;
    box-shadow:0 20px 60px rgba(0,0,0,.4);display:flex;flex-direction:column;
    max-height:90vh;overflow:hidden;
  `;

  function render() {
    const p = plantillas[idx];
    const esUltima = idx === plantillas.length - 1;
    card.innerHTML = `
      <div style="background:var(--header-bg);padding:16px 20px;display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border)">
        <div style="display:flex;align-items:center;gap:8px;color:var(--on-header);font-weight:800">
          <i class="bi bi-whatsapp" style="font-size:22px;color:#25d366"></i>
          <span>Envío paso a paso</span>
        </div>
        <button type="button" id="envioCerrar" style="background:var(--surface-3);border:none;width:34px;height:34px;border-radius:50%;cursor:pointer;font-size:16px;color:var(--heading)">
          <i class="bi bi-x-lg"></i>
        </button>
      </div>

      <div style="padding:16px 20px 8px">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
          <span style="font-size:13px;font-weight:700;color:var(--muted)">
            Plantilla ${idx + 1} de ${plantillas.length}
          </span>
          <span style="font-size:12px;font-weight:700;color:var(--heading)">
            ${esc(p.hora)} - ${esc(p.fin)}
          </span>
        </div>
        <div style="height:6px;background:var(--surface-3);border-radius:999px;overflow:hidden">
          <div style="height:100%;width:${((idx + 1) / plantillas.length) * 100}%;background:var(--ok-btn);transition:width .2s"></div>
        </div>
      </div>

      <div style="padding:12px 20px;overflow-y:auto;flex:1">
        <pre style="margin:0;background:var(--surface-2);border:1px solid var(--border);border-radius:12px;padding:16px;font-family:'Courier New',monospace;font-size:15px;white-space:pre-wrap;line-height:1.6;color:var(--text)">${esc(p.texto)}</pre>
        <p style="font-size:12px;color:var(--muted);font-weight:600;margin:12px 0 0;line-height:1.5">
          <i class="bi bi-info-circle"></i>
          1. Pulsa "Copiar".<br>
          2. Abre WhatsApp en tu grupo y pega el mensaje (Ctrl+V).<br>
          3. Envía. Vuelve aquí y pulsa "Siguiente".
        </p>
      </div>

      <div style="padding:14px 20px;border-top:1px solid var(--border);background:var(--surface-3);display:flex;gap:8px;flex-wrap:wrap">
        <button type="button" id="envioCopiar" style="flex:1;min-width:130px;padding:12px;border:none;border-radius:10px;background:var(--blue-btn);color:#fff;font-weight:800;font-size:14px;cursor:pointer">
          <i class="bi bi-clipboard"></i> Copiar${esUltima ? " y terminar" : " y siguiente"}
        </button>
        <button type="button" id="envioSaltar" style="flex:0 0 auto;padding:12px 14px;border:none;border-radius:10px;background:var(--surface);border:1px solid var(--border);color:var(--text);font-weight:700;font-size:13px;cursor:pointer">
          ${esUltima ? "Cerrar" : "Saltar"}
        </button>
      </div>
    `;

    card.querySelector("#envioCerrar").addEventListener("click", cerrar);
    card.querySelector("#envioCopiar").addEventListener("click", () => {
      copiarTextoPlantilla(
        p.texto,
        `Copiada plantilla ${idx + 1} de ${plantillas.length}`,
      );
      if (esUltima) {
        setTimeout(cerrar, 400);
      } else {
        idx++;
        setTimeout(render, 200);
      }
    });
    card.querySelector("#envioSaltar").addEventListener("click", () => {
      if (esUltima) {
        cerrar();
      } else {
        idx++;
        render();
      }
    });
  }

  function cerrar() {
    overlay.remove();
    document.body.style.overflow = "";
  }

  render();
  overlay.appendChild(card);
  document.body.appendChild(overlay);
  document.body.style.overflow = "hidden";

  const onKey = (e) => {
    if (e.key === "Escape") {
      document.removeEventListener("keydown", onKey);
      cerrar();
    }
  };
  document.addEventListener("keydown", onKey);
}

if ($("btnGenerarPlantillas")) {
  $("btnGenerarPlantillas").addEventListener("click", generarPlantillasManana);
}
if ($("btnWhatsAppReserva")) {
  $("btnWhatsAppReserva").addEventListener("click", () => {
    const tel = $("modalTelefono").value.trim();
    if (!tel) {
      toast("Por favor, escribe un teléfono antes de avisar.", "warn");
      return;
    }

    const pistaSeleccionada = document.querySelector(
      'input[name="chkPistasModal"]:checked',
    );

    abrirWhatsAppReserva({
      cliente: $("modalCliente").value.trim(),
      telefono: tel,
      pista: pistaSeleccionada ? pistaSeleccionada.value : "Pista",
      fecha: $("modalFecha").value,
      horaInicio: $("modalHora").value,
      duracionMin: parseInt($("modalDuracion").value, 10) || 90,
      precio: parseFloat($("modalPrecio").value) || 0,
    });
  });
}

if ($("modalTelefono")) {
  $("modalTelefono").addEventListener("input", actualizarBotonWhatsAppModal);
}
if ($("modalFecha")) {
  $("modalFecha").addEventListener("change", actualizarAvisoTituloReserva);
}
if ($("btnRefrescarReservas")) {
  $("btnRefrescarReservas").addEventListener("click", async () => {
    const btn = $("btnRefrescarReservas");
    const icon = btn.querySelector("i");

    if (icon) icon.classList.add("bi-spin");
    btn.disabled = true;

    try {
      await cargarReservasHoy();
      if (typeof cargarListaEspera === "function") {
        await cargarListaEspera();
      }

      toast("Reservas actualizadas", "ok", 2000);
    } catch (e) {
      console.error(e);
      toast("Error al recargar", "err");
    } finally {
      if (icon) icon.classList.remove("bi-spin");
      btn.disabled = false;
    }
  });
}
aplicarEnterGuardar("modalReserva", "#btnGuardarReserva");

function esViewportMovilReservas() {
  return window.matchMedia("(max-width: 900px)").matches;
}

function infoPagoReserva(r) {
  const nJug = parseInt(r.numJugadores, 10) || 4;
  const arrPagos = String(r.pagosJugadores || "").split(",");
  while (arrPagos.length < nJug) arrPagos.push("0");
  let pagados = 0;
  for (let i = 0; i < nJug; i++) {
    if (arrPagos[i] === "Efectivo" || arrPagos[i] === "Tarjeta") pagados++;
  }
  const totalPagado = pagados >= nJug;
  const clase = totalPagado
    ? "is-pagado"
    : pagados > 0
      ? "is-parcial"
      : "is-pendiente";
  const texto = totalPagado
    ? "Pagado"
    : pagados > 0
      ? `Parcial ${pagados}/${nJug}`
      : "Sin pagar";
  const icono = totalPagado
    ? '<i class="bi bi-check-lg" aria-hidden="true"></i>'
    : pagados > 0
      ? '<i class="bi bi-pie-chart" aria-hidden="true"></i>'
      : '<i class="bi bi-clock" aria-hidden="true"></i>';
  const badgeHtml = `<span class="agenda-badge ${clase}">${icono}${texto}</span>`;
  return { nJug, pagados, totalPagado, clase, texto, badgeHtml };
}

function claseTipoAgenda(r, totalPagado) {
  let tipoCls = "agenda-tipo-normal";
  if (r.tipoReserva === "Pena") tipoCls = "agenda-tipo-pena";
  if (r.tipoReserva === "Torneo") tipoCls = "agenda-tipo-torneo";
  if (r.tipoReserva === "Entrenamiento") {
    tipoCls =
      esEntrenador() &&
      String(r.empleado || "") === String(usuarioSesion.user || "")
        ? "agenda-tipo-entreno-propio"
        : "agenda-tipo-entreno";
  }
  return `${tipoCls}${totalPagado ? " is-pagada" : ""}`;
}

function etiquetaTipoReserva(r) {
  if (r.tipoReserva === "Pena") return "Peña";
  if (r.tipoReserva === "Torneo") return "Torneo";
  if (r.tipoReserva === "Entrenamiento") return "Entreno";
  return "Normal";
}

function pistasLibresEnFranja(min, reservas, bloqueos) {
  const fin = min + 30;
  return listaPistas.filter((pista) => {
    const ocupadaReserva = reservas.some((r) => {
      if (r.pista !== pista) return false;
      const a = timeToMin(r.horaInicio);
      const b = a + (parseInt(r.duracionMin, 10) || 90);
      return a < fin && b > min;
    });
    if (ocupadaReserva) return false;
    const ocupadaBloqueo = bloqueos.some((b) => {
      if (b.pista !== pista) return false;
      const a = timeToMin(b.hora_inicio);
      const f = timeToMin(b.hora_fin);
      return a < fin && f > min;
    });
    return !ocupadaBloqueo;
  });
}

function aplicarVistaReservas() {
  const tab = $("tab-reservas");
  const gridWrap = $("gridWrapper");
  const agendaWrap = $("agendaWrapper");
  const filtros = $("agendaFiltros");
  if (!tab || !gridWrap || !agendaWrap) return;

  const esMovil = esViewportMovilReservas();
  const mostrarAgenda = esMovil && vistaReservasMovil === "agenda";

  tab.dataset.vista = mostrarAgenda ? "agenda" : "cuadrante";
  gridWrap.hidden = mostrarAgenda;
  agendaWrap.hidden = !mostrarAgenda;
  if (filtros) filtros.hidden = !mostrarAgenda;

  document.querySelectorAll("#vistaReservasToggle [data-vista]").forEach((btn) => {
    const activo = btn.dataset.vista === vistaReservasMovil;
    btn.classList.toggle("active", activo);
    btn.setAttribute("aria-pressed", activo ? "true" : "false");
  });
  document.querySelectorAll("#agendaFiltros [data-filtro]").forEach((btn) => {
    const activo = btn.dataset.filtro === filtroAgendaMovil;
    btn.classList.toggle("active", activo);
    btn.setAttribute("aria-pressed", activo ? "true" : "false");
  });
}

function nombrePistaCorto(pista) {
  const s = String(pista || "").trim();
  const mMaster = s.match(/^(\d+)\s+PADEL\s+MASTER/i);
  if (mMaster) return `P${mMaster[1]}·M`;
  const mPista = s.match(/^Pista\s+(\d+)/i);
  if (mPista) return `P${mPista[1]}`;
  return s;
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function htmlCardAgendaReserva(r) {
  const iniMin = timeToMin(r.horaInicio);
  const dur = parseInt(r.duracionMin, 10) || 90;
  const finTxt = minToTimeStr(iniMin + dur);
  const pago = infoPagoReserva(r);
  const titulo = r.nombreEntidad ? r.nombreEntidad : r.cliente;
  const tieneNota = !!String(r.notas || "").trim();
  const deuda = tieneDeudaPendiente(r.telefono);
  const iconoOrigen = r.esHappyHour
    ? '<i class="bi bi-sun agenda-ico-hh" aria-hidden="true" title="Happy Hour"></i>'
    : r.origen === "web"
      ? '<i class="bi bi-globe2" aria-hidden="true" title="Reserva web"></i>'
      : "";
  const iconoSerie = r.serie
    ? '<i class="bi bi-repeat" aria-hidden="true" title="Reserva repetida"></i>'
    : "";
  const deudaHtml = deuda
    ? '<span class="agenda-badge is-deuda"><i class="bi bi-exclamation-circle" aria-hidden="true"></i>Deuda</span>'
    : "";
  const notaHtml = tieneNota
    ? `<span class="agenda-nota-dot" title="${esc(r.notas)}"><i class="bi bi-sticky-fill" aria-hidden="true"></i></span>`
    : "";
  const tipoChip =
    r.tipoReserva && r.tipoReserva !== "Normal"
      ? `<span class="agenda-tipo-chip">${esc(etiquetaTipoReserva(r))}</span>`
      : "";

  return `<button type="button" class="agenda-card ${claseTipoAgenda(r, pago.totalPagado)}" data-id="${esc(r.id)}" aria-label="${esc(titulo)}, ${esc(r.pista)}, de ${esc(r.horaInicio)} a ${esc(finTxt)}, ${esc(pago.texto)}">
    <div class="agenda-row-main">
      <span class="agenda-card-pista" title="${esc(r.pista)}">${esc(nombrePistaCorto(r.pista))}</span>
      <span class="agenda-card-title">${iconoOrigen}${iconoSerie}<span class="agenda-card-name">${esc(titulo || "Sin nombre")}</span></span>
      <span class="agenda-card-precio">${esc(eur(r.precio))}</span>
    </div>
    <div class="agenda-row-sub">
      <span class="agenda-card-time">${esc(r.horaInicio)}–${esc(finTxt)}</span>
      <span class="agenda-sub-badges">${pago.badgeHtml}${tipoChip}${deudaHtml}${notaHtml}</span>
    </div>
  </button>`;
}

function htmlCardAgendaBloqueo(b) {
  const ini = String(b.hora_inicio || "").slice(0, 5);
  const fin = String(b.hora_fin || "").slice(0, 5);
  return `<div class="agenda-card agenda-card-bloqueo" aria-label="Pista ${esc(b.pista)} bloqueada de ${esc(ini)} a ${esc(fin)}">
    <div class="agenda-row-main">
      <span class="agenda-card-pista" title="${esc(b.pista)}">${esc(nombrePistaCorto(b.pista))}</span>
      <span class="agenda-card-title"><span class="agenda-card-name">${esc(b.motivo || "No disponible")}</span></span>
      <span class="agenda-badge is-bloqueo"><i class="bi bi-lock" aria-hidden="true"></i>Bloq.</span>
    </div>
    <div class="agenda-row-sub">
      <span class="agenda-card-time">${esc(ini)}–${esc(fin)}</span>
    </div>
  </div>`;
}

function renderizarBarraSaltoHoras(franjas, minAhora, esHoy) {
  if (!franjas.length) return "";
  const chips = franjas
    .map((g) => {
      const esAhora = esHoy && g.min <= minAhora && minAhora < g.minFin;
      const cls = [
        "agenda-jump-chip",
        esAhora ? "is-now" : "",
        g.pasada ? "is-past" : "",
        g.pendientes > 0 ? "has-pendiente" : "",
      ]
        .filter(Boolean)
        .join(" ");
      const txt = minToTimeStr(g.min);
      return `<button type="button" class="${cls}" data-jump-min="${g.min}" aria-label="Ir a las ${txt}${g.pendientes > 0 ? `, ${g.pendientes} sin pagar` : ""}">${txt}</button>`;
    })
    .join("");
  return `<nav class="agenda-hour-jump" aria-label="Saltar a un tramo horario">${chips}</nav>`;
}

function construirGruposFranja(reservas, bloqueos, isoGrid, minAhora, esHoy) {
  const iniMin = horaInicioGrid * 60;
  const finMin = horaFinGrid * 60;
  const grupos = [];

  for (let min = iniMin; min <= finMin; min += 30) {
    const minFin = min + 30;
    const resSlot = reservas
      .filter((r) => {
        const rm = timeToMin(r.horaInicio);
        return rm >= min && rm < minFin;
      })
      .sort(
        (a, b) =>
          timeToMin(a.horaInicio) - timeToMin(b.horaInicio) ||
          String(a.pista).localeCompare(String(b.pista)),
      );
    const bloqSlot = bloqueos
      .filter((b) => {
        const bm = timeToMin(b.hora_inicio);
        return bm >= min && bm < minFin;
      })
      .sort(
        (a, b) =>
          timeToMin(a.hora_inicio) - timeToMin(b.hora_inicio) ||
          String(a.pista).localeCompare(String(b.pista)),
      );

    const cerrado = esCerrado(min, isoGrid);
    const libres = cerrado ? [] : pistasLibresEnFranja(min, reservas, bloqueos);
    const tieneContenido = resSlot.length > 0 || bloqSlot.length > 0;
    if (cerrado && !tieneContenido) continue;

    const pendientes = resSlot.filter((r) => !infoPagoReserva(r).totalPagado).length;

    grupos.push({
      min,
      minFin,
      resSlot,
      bloqSlot,
      libres,
      pendientes,
      tieneContenido,
      cerrado,
      pasada: esHoy && minFin <= minAhora,
    });
  }
  return grupos;
}

function renderizarBloqueAgendaFranja(g, esHoy, minAhora) {
  const esActual = esHoy && g.min <= minAhora && minAhora < g.minFin;
  const plegada = horasColapsadasAgenda.has(g.min);
  const totalOcup = g.resSlot.length + g.bloqSlot.length;
  const metaParts = [];
  if (g.resSlot.length > 0) {
    metaParts.push(`${g.resSlot.length} res.`);
  }
  if (g.pendientes > 0) {
    metaParts.push(`<b class="agenda-meta-pend">${g.pendientes} pend.</b>`);
  }
  if (g.bloqSlot.length > 0) {
    metaParts.push(`${g.bloqSlot.length} bloq.`);
  }
  const btnAdd =
    !g.cerrado && g.libres.length > 0
      ? `<button type="button" class="agenda-free-btn is-pill" data-min="${g.min}" data-pista="${esc(g.libres[0])}" aria-label="Añadir reserva a las ${minToTimeStr(g.min)} (${g.libres.length} libres)">+${g.libres.length}</button>`
      : "";

  return `<section class="agenda-hour-group${esActual ? " is-now" : ""}${plegada ? " is-collapsed" : ""}" id="agenda-m-${g.min}">
    <div class="agenda-hour-head">
      <button type="button" class="agenda-hour-toggle" data-toggle-min="${g.min}" aria-expanded="${plegada ? "false" : "true"}">
        <span class="agenda-slot-hora">${minToTimeStr(g.min)}</span>
        ${esActual ? '<span class="agenda-now-pill">AHORA</span>' : ""}
        <span class="agenda-hour-meta">${metaParts.join(" · ") || `${totalOcup}`}</span>
        <i class="bi bi-chevron-${plegada ? "down" : "up"} agenda-hour-caret" aria-hidden="true"></i>
      </button>
      ${btnAdd}
    </div>
    <div class="agenda-slot-cards"${plegada ? " hidden" : ""}>
      ${g.resSlot.map(htmlCardAgendaReserva).join("")}
      ${g.bloqSlot.map(htmlCardAgendaBloqueo).join("")}
    </div>
  </section>`;
}

function renderizarAgendaMovil(reservas, isoGrid) {
  const agenda = $("agendaWrapper");
  if (!agenda) return;
  if (!esViewportMovilReservas() || vistaReservasMovil !== "agenda") return;

  const bloqueos = datosLocales.bloqueos || [];
  const esHoy = isoGrid === fechaLocalISO();
  const ahora = new Date();
  const minAhora = ahora.getHours() * 60 + ahora.getMinutes();
  const horaActual = ahora.getHours();
  const ahoraLabel = `AHORA · ${minToTimeStr(minAhora)}`;
  const marcadorAhoraHtml = `<div class="agenda-now" id="agendaNowMarker"><span class="agenda-now-dot" aria-hidden="true"></span><span id="agendaAhoraText">${esc(ahoraLabel)}</span><span class="agenda-now-line" aria-hidden="true"></span></div>`;

  if (filtroAgendaMovil === "sin-pagar") {
    const pendientes = reservas
      .filter((r) => !infoPagoReserva(r).totalPagado)
      .sort(
        (a, b) =>
          timeToMin(a.horaInicio) - timeToMin(b.horaInicio) ||
          String(a.pista).localeCompare(String(b.pista)),
      );
    if (!pendientes.length) {
      agenda.innerHTML = `<div class="agenda-empty"><i class="bi bi-check-circle" aria-hidden="true"></i><p>No hay reservas sin pagar en este día.</p></div>`;
      scrollAgendaAhoraPendiente = false;
      return;
    }
    const grupos = new Map();
    pendientes.forEach((r) => {
      const m = Math.floor(timeToMin(r.horaInicio) / 30) * 30;
      if (!grupos.has(m)) grupos.set(m, []);
      grupos.get(m).push(r);
    });
    let html = "";
    grupos.forEach((items, m) => {
      html += `<section class="agenda-hour-group${esHoy && m <= minAhora && minAhora < m + 30 ? " is-now" : ""}" id="agenda-m-${m}">
        <div class="agenda-hour-head">
          <div class="agenda-hour-toggle is-static">
            <span class="agenda-slot-hora">${minToTimeStr(m)}</span>
            <span class="agenda-hour-meta"><b class="agenda-meta-pend">${items.length} ${items.length === 1 ? "pendiente" : "pendientes"}</b></span>
          </div>
        </div>
        <div class="agenda-slot-cards">${items.map(htmlCardAgendaReserva).join("")}</div>
      </section>`;
    });
    agenda.innerHTML = html;
    scrollAgendaAhoraPendiente = false;
    return;
  }

  if (filtroAgendaMovil === "libres") {
    const iniGrid = horaInicioGrid * 60;
    const finGrid = horaFinGrid * 60;
    const slotsLibres = [];
    for (let min = iniGrid; min <= finGrid; min += 30) {
      if (esCerrado(min, isoGrid)) continue;
      if (esHoy && !mostrarAnterioresAgenda && min + 30 <= minAhora) continue;
      const libres = pistasLibresEnFranja(min, reservas, bloqueos);
      if (libres.length > 0) {
        slotsLibres.push({ min, libres });
      }
    }
    let pastBtn = "";
    if (esHoy) {
      let ocultos = 0;
      for (let min = iniGrid; min <= finGrid; min += 30) {
        if (!esCerrado(min, isoGrid) && min + 30 <= minAhora) {
          if (pistasLibresEnFranja(min, reservas, bloqueos).length > 0) ocultos++;
        }
      }
      if (ocultos > 0) {
        pastBtn = `<button type="button" class="agenda-past-toggle" data-toggle-anteriores="1">
          <i class="bi bi-clock-history" aria-hidden="true"></i>
          <span>${mostrarAnterioresAgenda ? "Ocultar horas pasadas" : `Ver horas pasadas (${ocultos} franjas)`}</span>
          <i class="bi bi-chevron-${mostrarAnterioresAgenda ? "up" : "down"}" aria-hidden="true"></i>
        </button>`;
      }
    }
    if (!slotsLibres.length) {
      agenda.innerHTML =
        pastBtn +
        `<div class="agenda-empty"><i class="bi bi-calendar3" aria-hidden="true"></i><p>No quedan huecos libres por delante hoy.</p></div>`;
      scrollAgendaAhoraPendiente = false;
      return;
    }
    const gridHtml = slotsLibres
      .map(
        (s) =>
          `<button type="button" class="agenda-free-chip agenda-free-btn" data-min="${s.min}" data-pista="${esc(s.libres[0])}" aria-label="Reservar a las ${minToTimeStr(s.min)}, ${s.libres.length} libres">
            <span class="agenda-free-chip-time">${minToTimeStr(s.min)}</span>
            <span class="agenda-free-chip-n">${s.libres.length} ${s.libres.length === 1 ? "libre" : "libres"}</span>
          </button>`,
      )
      .join("");
    agenda.innerHTML = `${pastBtn}<div class="agenda-free-grid">${gridHtml}</div>`;
    scrollAgendaAhoraPendiente = false;
    return;
  }

  // Vista "todas" compacta por tramos de 30 min
  const gruposFranja = construirGruposFranja(reservas, bloqueos, isoGrid, minAhora, esHoy);
  if (!gruposFranja.length) {
    agenda.innerHTML = `<div class="agenda-empty"><i class="bi bi-calendar3" aria-hidden="true"></i><p>Sin reservas ni pistas disponibles este día.</p></div>`;
    scrollAgendaAhoraPendiente = false;
    return;
  }

  const pastGrupos = esHoy ? gruposFranja.filter((g) => g.pasada) : [];
  const nextGrupos = esHoy ? gruposFranja.filter((g) => !g.pasada) : gruposFranja;
  const pastResCount = pastGrupos.reduce((s, g) => s + g.resSlot.length, 0);
  const pastPendCount = pastGrupos.reduce((s, g) => s + g.pendientes, 0);

  let html = renderizarBarraSaltoHoras(gruposFranja, minAhora, esHoy);

  if (pastGrupos.length > 0) {
    const rango = `${minToTimeStr(pastGrupos[0].min)}–${minToTimeStr(pastGrupos[pastGrupos.length - 1].minFin)}`;
    const pendTxt = pastPendCount > 0 ? ` · <b class="agenda-meta-pend">${pastPendCount} sin pagar</b>` : "";
    html += `<button type="button" class="agenda-past-toggle" data-toggle-anteriores="1" aria-expanded="${mostrarAnterioresAgenda ? "true" : "false"}">
      <i class="bi bi-clock-history" aria-hidden="true"></i>
      <span>${mostrarAnterioresAgenda ? "Ocultar anteriores" : `Anteriores (${rango} · ${pastResCount} res.`}${mostrarAnterioresAgenda ? "" : `${pendTxt})` }</span>
      <i class="bi bi-chevron-${mostrarAnterioresAgenda ? "up" : "down"}" aria-hidden="true"></i>
    </button>`;
  }

  const listaVisible =
    esHoy && !mostrarAnterioresAgenda ? nextGrupos : gruposFranja;

  let nowInsertado = false;
  let rangoVacio = null;
  let prevMin = null;

  const flushRangoVacio = () => {
    if (!rangoVacio) return;
    const iniTxt = minToTimeStr(rangoVacio.minIni);
    const finTxt = minToTimeStr(rangoVacio.minFin + 30);
    const labelRango =
      rangoVacio.minIni === rangoVacio.minFin ? iniTxt : `${iniTxt}–${finTxt}`;
    html += `<div class="agenda-free-range" id="agenda-m-${rangoVacio.minIni}" data-range-ini="${rangoVacio.minIni}" data-range-fin="${rangoVacio.minFin}">
      <span class="agenda-slot-hora">${labelRango}</span>
      <span class="agenda-free-inline">${rangoVacio.libres} libres</span>
      <button type="button" class="agenda-free-btn is-compact" data-min="${rangoVacio.minIni}" data-pista="${esc(rangoVacio.pista)}" aria-label="Añadir reserva a las ${iniTxt}">
        <i class="bi bi-plus-lg" aria-hidden="true"></i>Añadir
      </button>
    </div>`;
    rangoVacio = null;
  };

  listaVisible.forEach((g) => {
    if (prevMin !== null && g.min - prevMin > 30) {
      flushRangoVacio();
      html += `<div class="agenda-break"><span>Turno de tarde</span></div>`;
    }
    if (esHoy && !nowInsertado && g.minFin > minAhora) {
      flushRangoVacio();
      html += marcadorAhoraHtml;
      nowInsertado = true;
    }

    if (!g.tieneContenido) {
      if (!g.libres.length) {
        prevMin = g.min;
        return;
      }
      if (rangoVacio && g.min === rangoVacio.minFin + 30) {
        rangoVacio.minFin = g.min;
        rangoVacio.libres = Math.min(rangoVacio.libres, g.libres.length);
      } else {
        flushRangoVacio();
        rangoVacio = {
          minIni: g.min,
          minFin: g.min,
          pista: g.libres[0],
          libres: g.libres.length,
        };
      }
    } else {
      flushRangoVacio();
      html += renderizarBloqueAgendaFranja(g, esHoy, minAhora);
    }
    prevMin = g.min;
  });
  flushRangoVacio();

  if (esHoy && !nowInsertado && pastGrupos.length > 0 && nextGrupos.length === 0) {
    html += marcadorAhoraHtml;
    html += `<div class="agenda-empty is-slim"><i class="bi bi-moon" aria-hidden="true"></i><p>No quedan más reservas hoy.</p></div>`;
  }

  agenda.innerHTML = html;

  if (scrollAgendaAhoraPendiente) {
    scrollAgendaAhoraPendiente = false;
    if (esHoy) {
      requestAnimationFrame(() => {
        const chipNow = agenda.querySelector(".agenda-jump-chip.is-now");
        if (chipNow && chipNow.scrollIntoView) {
          chipNow.scrollIntoView({ inline: "center", block: "nearest", behavior: "auto" });
        }
      });
    }
  }
}

function cerrarReservaSheet() {
  const sheet = $("reservaSheet");
  if (sheet && sheet.open) sheet.close();
  _reservaSheetActual = null;
}

function abrirReservaSheet(r) {
  const sheet = $("reservaSheet");
  if (!sheet || !r) return;
  _reservaSheetActual = r;

  const iniMin = timeToMin(r.horaInicio);
  const dur = parseInt(r.duracionMin, 10) || 90;
  const finTxt = minToTimeStr(iniMin + dur);
  const pago = infoPagoReserva(r);
  const titulo = r.nombreEntidad ? r.nombreEntidad : r.cliente || "Sin nombre";
  const subCliente =
    r.nombreEntidad && r.cliente ? ` · ${r.cliente}` : "";

  $("sheetTitulo").textContent = titulo;
  $("sheetMeta").textContent = `${r.pista} · ${fechaBonita(r.fecha)} · ${r.horaInicio}–${finTxt} (${dur} min) · ${eur(r.precio)}${subCliente}`;

  const badges = [];
  badges.push(pago.badgeHtml);
  badges.push(`<span class="agenda-tipo-chip">${esc(etiquetaTipoReserva(r))}</span>`);
  if (r.esHappyHour) {
    badges.push('<span class="agenda-tipo-chip"><i class="bi bi-sun" aria-hidden="true"></i> Happy Hour</span>');
  } else if (r.origen === "web") {
    badges.push('<span class="agenda-tipo-chip"><i class="bi bi-globe2" aria-hidden="true"></i> Web</span>');
  }
  if (r.serie) {
    badges.push('<span class="agenda-tipo-chip"><i class="bi bi-repeat" aria-hidden="true"></i> Serie</span>');
  }
  $("sheetBadges").innerHTML = badges.join("");

  const deudaEl = $("sheetDeuda");
  if (tieneDeudaPendiente(r.telefono)) {
    deudaEl.hidden = false;
    deudaEl.innerHTML =
      '<i class="bi bi-exclamation-triangle" aria-hidden="true"></i> Atención: este cliente tiene deuda pendiente.';
  } else {
    deudaEl.hidden = true;
    deudaEl.textContent = "";
  }

  const notaEl = $("sheetNota");
  const notaTxt = String(r.notas || "").trim();
  if (notaTxt) {
    notaEl.hidden = false;
    notaEl.innerHTML = `<i class="bi bi-sticky" aria-hidden="true"></i><span>${esc(notaTxt)}</span>`;
  } else {
    notaEl.hidden = true;
    notaEl.textContent = "";
  }

  const acciones = [];
  const puedeEditar = puedeEditarReserva(r);
  if (puedeEditar && !pago.totalPagado) {
    acciones.push(`<div class="sheet-cobro-row">
      <button type="button" class="sheet-btn is-cobrar" data-sheet-action="cobrar-efectivo"><i class="bi bi-currency-euro" aria-hidden="true"></i>Cobrar efectivo</button>
      <button type="button" class="sheet-btn is-cobrar-card" data-sheet-action="cobrar-tarjeta"><i class="bi bi-credit-card" aria-hidden="true"></i>Cobrar tarjeta</button>
    </div>`);
  }
  if (puedeEditar) {
    acciones.push(
      `<button type="button" class="sheet-btn is-primary" data-sheet-action="editar"><i class="bi bi-pencil-square" aria-hidden="true"></i>Editar reserva</button>`,
    );
  }
  if (r.telefono) {
    const telRaw = String(r.telefono).replace(/[^\d+]/g, "");
    const waNum = telWhatsApp(r.telefono);
    const waHref = `https://wa.me/${waNum}?text=${encodeURIComponent(construirMensajeWhatsAppReserva(r))}`;
    acciones.push(`<div class="sheet-contact-row">
      <a class="sheet-btn is-neutral" href="tel:${esc(telRaw)}"><i class="bi bi-telephone" aria-hidden="true"></i>Llamar</a>
      <a class="sheet-btn is-wa" href="${esc(waHref)}" target="_blank" rel="noopener noreferrer"><i class="bi bi-whatsapp" aria-hidden="true"></i>WhatsApp</a>
    </div>`);
  }
  if (puedeEditar) {
    acciones.push(
      `<button type="button" class="sheet-btn is-danger" data-sheet-action="eliminar"><i class="bi bi-trash3" aria-hidden="true"></i>Eliminar reserva</button>`,
    );
  }
  $("sheetAcciones").innerHTML = acciones.join("");

  if (!sheet.open) sheet.showModal();
}

async function cobrarDesdeSheet(metodo) {
  const r = _reservaSheetActual;
  if (!r || _cobroSheetEnCurso) return;
  if (!navigator.onLine) {
    toast("Sin conexión a internet. No se puede cobrar ahora.", "warn");
    return;
  }
  _cobroSheetEnCurso = true;
  const btns = document.querySelectorAll("#sheetAcciones button");
  btns.forEach((b) => (b.disabled = true));
  try {
    const { data, error } = await supabaseClient.rpc(
      "cobrar_reserva_completa",
      {
        p_reserva_id: r.id,
        p_metodo: metodo,
        p_empleado: nombreUsuario(),
      },
    );
    if (error) throw error;
    if (data && data.success === false) {
      throw new Error(data.message || "Error al cobrar");
    }
    toast(`Cobrado ${eur(r.precio)} (${metodo})`, "ok");
    cerrarReservaSheet();
    await cargarReservasHoy();
    if (typeof cargarCajaHoy === "function") cargarCajaHoy();
  } catch (err) {
    toast("No se pudo cobrar: " + (err.message || err), "err");
  } finally {
    _cobroSheetEnCurso = false;
    btns.forEach((b) => (b.disabled = false));
  }
}

(function iniciarAgendaMovil() {
  const headerBar = $("reservasHeaderBar");
  const btnMas = $("btnMasReservas");
  if (btnMas && headerBar) {
    btnMas.addEventListener("click", () => {
      const abierto = headerBar.classList.toggle("is-expanded");
      btnMas.setAttribute("aria-expanded", abierto ? "true" : "false");
    });
  }

  const toggle = $("vistaReservasToggle");
  if (toggle) {
    toggle.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-vista]");
      if (!btn) return;
      const nueva = btn.dataset.vista;
      if (nueva !== "agenda" && nueva !== "cuadrante") return;
      vistaReservasMovil = nueva;
      if (typeof storage !== "undefined" && storage.setItem) {
        storage.setItem("gp-panel-vista-reservas", nueva);
      }
      if (nueva === "agenda") scrollAgendaAhoraPendiente = true;
      aplicarVistaReservas();
      const iso = $("fechaCuadrante").value || fechaLocalISO();
      const delDia = (datosLocales.reservas || []).filter((r) => r.fecha === iso);
      if (nueva === "agenda") renderizarAgendaMovil(delDia, iso);
    });
  }

  const filtros = $("agendaFiltros");
  if (filtros) {
    filtros.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-filtro]");
      if (!btn) return;
      filtroAgendaMovil = btn.dataset.filtro || "todas";
      aplicarVistaReservas();
      const iso = $("fechaCuadrante").value || fechaLocalISO();
      const delDia = (datosLocales.reservas || []).filter((r) => r.fecha === iso);
      renderizarAgendaMovil(delDia, iso);
    });
  }

  const gridWrapEl = $("gridWrapper");
  if (gridWrapEl) {
    gridWrapEl.addEventListener("click", (e) => {
      if (e.target.closest("[data-reintentar-reservas]")) {
        cargarReservasHoy({ skeleton: true });
      }
    });
  }

  const agenda = $("agendaWrapper");
  if (agenda) {
    agenda.addEventListener("click", (e) => {
      if (e.target.closest("[data-reintentar-reservas]")) {
        cargarReservasHoy({ skeleton: true });
        return;
      }
      if (agenda.getAttribute("aria-busy") === "true") return;
      const pastBtn = e.target.closest("[data-toggle-anteriores]");
      if (pastBtn) {
        mostrarAnterioresAgenda = !mostrarAnterioresAgenda;
        const iso = $("fechaCuadrante").value || fechaLocalISO();
        const delDia = (datosLocales.reservas || []).filter((r) => r.fecha === iso);
        renderizarAgendaMovil(delDia, iso);
        return;
      }
      const toggleMinBtn = e.target.closest("[data-toggle-min]");
      if (toggleMinBtn) {
        const m = parseInt(toggleMinBtn.dataset.toggleMin, 10);
        if (!isNaN(m)) {
          if (horasColapsadasAgenda.has(m)) horasColapsadasAgenda.delete(m);
          else horasColapsadasAgenda.add(m);
          const iso = $("fechaCuadrante").value || fechaLocalISO();
          const delDia = (datosLocales.reservas || []).filter((r) => r.fecha === iso);
          renderizarAgendaMovil(delDia, iso);
        }
        return;
      }
      const jumpBtn = e.target.closest("[data-jump-min]");
      if (jumpBtn) {
        const m = parseInt(jumpBtn.dataset.jumpMin, 10);
        if (!isNaN(m)) {
          const iso = $("fechaCuadrante").value || fechaLocalISO();
          const esHoy = iso === fechaLocalISO();
          const ahoraNow = new Date();
          const minNow = ahoraNow.getHours() * 60 + ahoraNow.getMinutes();
          let rerender = false;
          if (esHoy && m + 30 <= minNow && !mostrarAnterioresAgenda) {
            mostrarAnterioresAgenda = true;
            rerender = true;
          }
          if (horasColapsadasAgenda.has(m)) {
            horasColapsadasAgenda.delete(m);
            rerender = true;
          }
          if (rerender) {
            const delDia = (datosLocales.reservas || []).filter((r) => r.fecha === iso);
            renderizarAgendaMovil(delDia, iso);
          }
          requestAnimationFrame(() => {
            let target = $(`agenda-m-${m}`);
            if (!target) {
              target = Array.from(
                agenda.querySelectorAll(".agenda-free-range[data-range-ini]"),
              ).find((el) => {
                const a = parseInt(el.dataset.rangeIni, 10);
                const b = parseInt(el.dataset.rangeFin, 10);
                return m >= a && m <= b;
              });
            }
            if (target) {
              target.scrollIntoView({ behavior: "smooth", block: "start" });
            }
          });
        }
        return;
      }
      const freeBtn = e.target.closest(".agenda-free-btn");
      if (freeBtn) {
        const min = parseInt(freeBtn.dataset.min, 10);
        const pista = freeBtn.dataset.pista;
        const iso = $("fechaCuadrante").value || fechaLocalISO();
        if (!isNaN(min) && pista) {
          abrirModalNuevaReserva(
            [pista],
            minToTimeStr(min),
            esCerrado(min, iso) ? "Torneo" : "Normal",
          );
        }
        return;
      }
      const card = e.target.closest(".agenda-card[data-id]");
      if (!card) return;
      const r = (datosLocales.reservas || []).find(
        (x) => String(x.id) === String(card.dataset.id),
      );
      if (!r) return;
      if (!puedeEditarReserva(r)) {
        toast("Solo puedes gestionar tus propios entrenamientos", "warn");
        return;
      }
      abrirReservaSheet(r);
    });
  }

  const sheet = $("reservaSheet");
  const btnCerrar = $("btnCerrarReservaSheet");
  if (btnCerrar) btnCerrar.addEventListener("click", cerrarReservaSheet);
  if (sheet) {
    sheet.addEventListener("click", (e) => {
      if (e.target === sheet) cerrarReservaSheet();
    });
    sheet.addEventListener("close", () => {
      _reservaSheetActual = null;
    });
  }
  const acciones = $("sheetAcciones");
  if (acciones) {
    acciones.addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-sheet-action]");
      if (!btn || !_reservaSheetActual) return;
      const act = btn.dataset.sheetAction;
      const r = _reservaSheetActual;
      if (act === "cobrar-efectivo") {
        await cobrarDesdeSheet("Efectivo");
      } else if (act === "cobrar-tarjeta") {
        await cobrarDesdeSheet("Tarjeta");
      } else if (act === "editar") {
        cerrarReservaSheet();
        abrirModalEditarReserva(r);
      } else if (act === "eliminar") {
        cerrarReservaSheet();
        await eliminarReservaRPC("una", r.id);
      }
    });
  }

  aplicarVistaReservas();
})();
