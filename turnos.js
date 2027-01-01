/* © Geopadel · Turnos del equipo */
(() => {
  "use strict";

  const NOMBRES_DOW = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
  const ETIQ_TIPO = {
    manana: "Mañana",
    tarde: "Tarde",
    refuerzo: "Refuerzo",
    manana_extra: "Mañana extra",
    tarde_extra: "Tarde extra",
    viernes_tarde: "Tarde",
    finde: "Turno",
    festivo: "Festivo",
    extra: "Extra",
  };

  function esHoraManana(horaIni) {
    const h = parseInt(String(horaIni || "").slice(0, 2), 10);
    return Number.isFinite(h) && h < 15;
  }

  function tipoUITurno(t) {
    if (!t) return "manana";
    if (t.tipo === "manana" || t.tipo === "tarde" || t.tipo === "refuerzo") {
      return t.tipo;
    }
    if (t.tipo === "manana_extra" || t.tipo === "tarde_extra") {
      return t.tipo;
    }
    if (t.tipo === "extra") {
      return esHoraManana(t.hora_inicio) ? "manana_extra" : "tarde_extra";
    }
    if (t.tipo === "viernes_tarde") return "tarde";
    if (t.tipo === "finde" || t.tipo === "festivo") {
      return esHoraManana(t.hora_inicio) ? "manana" : "tarde";
    }
    return "manana";
  }

  function etiquetaTurno(t) {
    return ETIQ_TIPO[tipoUITurno(t)] || ETIQ_TIPO[t.tipo] || t.tipo;
  }

  function claseTipoChip(t) {
    return `tipo-${tipoUITurno(t)}`;
  }

  function tipoDBDesdeUI(tipoUI) {
    if (tipoUI === "manana_extra" || tipoUI === "tarde_extra") return "extra";
    return tipoUI;
  }

  const state = {
    iniciado: false,
    cargando: false,
    yo: null, // { usuario, nombre, rol, es_jefa }
    equipo: [], // [{ usuario, nombre, rol, estado }]
    anio: 0,
    mes: 0, // 1..12
    turnos: [],
    turnosDestino: [], // próximos 90 días de otros compañeros para intercambio
    festivos: new Map(), // fecha -> texto
    peticiones: [],
    filtro: "todos", // 'todos' | 'huecos' | 'mios' | usuario
    mostrarHistorial: false,
    editId: null,
    petOrigenId: null,
    _reloadPending: false,
  };

  function norm(v) {
    return String(v || "").trim().toLowerCase();
  }

  function mismoUsuario(a, b) {
    return Boolean(a && b && norm(a) === norm(b));
  }

  function nombreEquipo(usuario) {
    if (!usuario) return "";
    const u = state.equipo.find((x) => mismoUsuario(x.usuario, usuario));
    return (u && u.nombre) || usuario;
  }

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function rangoMes(anio, mes) {
    const ultimo = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
    return {
      inicio: `${anio}-${pad2(mes)}-01`,
      fin: `${anio}-${pad2(mes)}-${pad2(ultimo)}`,
      ultimo,
    };
  }

  function diaSemanaLun0(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return (new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay() + 6) % 7;
  }

  function tituloMes(anio, mes) {
    return new Date(Date.UTC(anio, mes - 1, 15, 12)).toLocaleDateString(
      "es-ES",
      { month: "long", year: "numeric", timeZone: "UTC" },
    );
  }

  function hhmm(t) {
    return String(t || "").slice(0, 5);
  }

  function minTurno(t) {
    return Math.max(0, timeToMin(t.hora_fin) - timeToMin(t.hora_inicio));
  }

  function fmtHoras(min) {
    const h = Math.floor(min / 60);
    const m = min % 60;
    if (!m) return `${h} h`;
    return `${h} h ${m} m`;
  }

  function textoFestivo(raw) {
    if (!raw) return "Festivo";
    if (typeof raw === "string") {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object" && parsed.es) return parsed.es;
      } catch (e) {}
      return raw;
    }
    if (typeof raw === "object" && raw.es) return String(raw.es);
    return "Festivo";
  }

  function mostrarMsg(id, txt, tipo = "err") {
    const el = $(id);
    if (!el) return;
    el.textContent = txt || "";
    el.className =
      "msg-inline" + (txt ? (tipo === "ok" ? " msg-success" : " msg-error") : "");
  }

  function puedeBorrarTurno(t) {
    if (!t || !state.yo) return false;
    if (state.yo.es_jefa) return true;
    return (
      mismoUsuario(t.usuario, state.yo.usuario) &&
      (mismoUsuario(t.creado_por, state.yo.usuario) || t.tipo === "refuerzo")
    );
  }

  async function asegurarPerfil() {
    if (typeof supabaseClient === "undefined" || !supabaseClient) return null;
    const { data, error } = await conReintento(() =>
      supabaseClient.rpc("gp_turnos_yo"),
    );
    if (error) throw error;
    const yo = Array.isArray(data) ? data[0] : data;
    state.yo = yo || null;
    return state.yo;
  }

  function actualizarVisibilidadAdmin() {
    const hayPerfil = Boolean(state.yo);
    const esJefa = Boolean(state.yo && state.yo.es_jefa);
    const btnGen = $("btnGenerarTurnosMes");
    const btnNuevo = $("btnNuevoTurno");
    if (btnGen) btnGen.hidden = !esJefa;
    if (btnNuevo) btnNuevo.hidden = !hayPerfil;
  }

  function limpiarEstadoSinPermiso() {
    state.turnos = [];
    state.turnosDestino = [];
    state.peticiones = [];
    state.equipo = [];
    state.festivos = new Map();
    const cardPet = $("cardTurnosPeticiones");
    if (cardPet) cardPet.hidden = true;
    actualizarVisibilidadAdmin();
  }

  async function cargarTurnos(silencioso = false) {
    if (!$("sub-turnos")) return;
    if (typeof supabaseClient === "undefined" || !supabaseClient) return;

    if (state.cargando) {
      state._reloadPending = true;
      return;
    }
    state.cargando = true;
    const cont = $("turnosCalendario");
    if (!silencioso && cont && !state.turnos.length) {
      cont.innerHTML =
        '<p class="limp-leyenda text-center">Cargando turnos...</p>';
    }

    try {
      const yo = await asegurarPerfil();
      if (!yo) {
        limpiarEstadoSinPermiso();
        if (cont) {
          cont.innerHTML =
            '<p class="limp-leyenda text-center">Esta sección es solo para dirección y trabajadores.</p>';
        }
        return;
      }

      if (!state.anio || !state.mes) {
        const hoy = ahoraMadrid();
        state.anio = hoy.y;
        state.mes = hoy.m;
      }

      actualizarVisibilidadAdmin();
      const { inicio, fin } = rangoMes(state.anio, state.mes);

      const [resEq, resFest, resTurnos, resPet] = await Promise.all([
        conReintento(() =>
          supabaseClient
            .from("usuarios")
            .select("usuario, nombre, rol, estado")
            .order("nombre"),
        ),
        conReintento(() =>
          supabaseClient
            .from("dias_festivos")
            .select("fecha, nombre")
            .gte("fecha", inicio)
            .lte("fecha", fin),
        ),
        leerTodo(() =>
          supabaseClient
            .from("turnos")
            .select(
              "id, fecha, hora_inicio, hora_fin, tipo, usuario, notas, creado_por, actualizado_por",
            )
            .gte("fecha", inicio)
            .lte("fecha", fin)
            .order("fecha", { ascending: true })
            .order("hora_inicio", { ascending: true })
            .order("id", { ascending: true }),
        ),
        leerTodo(() =>
          supabaseClient
            .from("turnos_peticiones")
            .select(
              "id, tipo, estado, solicitante, destinatario, turno_origen_id, turno_destino_id, fecha_origen, tramo_origen, fecha_destino, tramo_destino, motivo, motivo_cierre, respondido_por, created_at, respondido_at",
            )
            .order("created_at", { ascending: false }),
        ),
      ]);

      if (resEq.error) throw resEq.error;
      if (resFest.error) throw resFest.error;
      if (resTurnos.error) throw resTurnos.error;
      if (resPet.error) throw resPet.error;

      const rolesValidos =
        typeof ROLES_ADMIN !== "undefined" && Array.isArray(ROLES_ADMIN)
          ? ROLES_ADMIN
          : ["trabajador", "jefa"];

      state.equipo = (resEq.data || []).filter((u) => {
        if (!u || !u.usuario) return false;
        const est = norm(u.estado);
        return (!est || est === "activo") && rolesValidos.includes(norm(u.rol));
      });
      state.festivos = new Map(
        (resFest.data || []).map((f) => [f.fecha, textoFestivo(f.nombre)]),
      );
      state.turnos = resTurnos.data || [];
      state.peticiones = resPet.data || [];

      renderTodo();
    } catch (err) {
      console.error("Error cargando turnos:", err);
      toast(err.message || "Error al cargar los turnos", "err");
    } finally {
      state.cargando = false;
      if (state._reloadPending) {
        state._reloadPending = false;
        cargarTurnos(true);
      }
    }
  }

  function renderTodo() {
    const tit = $("turnosMesTitulo");
    if (tit) tit.textContent = tituloMes(state.anio, state.mes);

    renderBadgePeticiones();
    renderFiltros();
    renderResumen();
    renderPeticiones();
    renderCalendario();
  }

  function renderBadgePeticiones() {}

  function renderFiltros() {
    const wrap = $("turnosFiltros");
    if (!wrap) return;
    const botones = [
      { id: "todos", label: "Todos" },
      { id: "huecos", label: "Huecos libres" },
      { id: "mios", label: "Mis turnos" },
      ...state.equipo.map((u) => ({
        id: u.usuario,
        label: u.nombre || u.usuario,
      })),
    ];
    wrap.innerHTML = botones
      .map((b) => {
        const activo =
          b.id === state.filtro ||
          (b.id !== "todos" &&
            b.id !== "huecos" &&
            b.id !== "mios" &&
            mismoUsuario(b.id, state.filtro));
        return `<button type="button" class="btn-cat-filter ${activo ? "active" : ""}" data-turno-filtro="${esc(b.id)}">${esc(b.label)}</button>`;
      })
      .join("");
  }

  function renderResumen() {
    const wrap = $("turnosResumen");
    if (!wrap) return;
    const minutos = new Map(state.equipo.map((u) => [norm(u.usuario), 0]));
    let huecos = 0;

    for (const t of state.turnos) {
      if (!t.usuario) {
        huecos++;
      } else {
        const k = norm(t.usuario);
        minutos.set(k, (minutos.get(k) || 0) + minTurno(t));
      }
    }

    const cards = state.equipo.map((u) => {
      const m = minutos.get(norm(u.usuario)) || 0;
      return `<div class="turnos-stat"><span>${esc(u.nombre || u.usuario)}</span><b>${esc(fmtHoras(m))}</b></div>`;
    });
    cards.push(
      `<div class="turnos-stat huecos"><span>Huecos sin asignar</span><b>${huecos}</b></div>`,
    );
    wrap.innerHTML = cards.join("");
  }

  function renderPeticiones() {
    const card = $("cardTurnosPeticiones");
    const cont = $("turnosPeticionesLista");
    const btnHist = $("btnTurnosToggleHistorial");
    if (!card || !cont || !state.yo) return;

    const pendientes = state.peticiones.filter((p) => p.estado === "pendiente");
    const historial = state.peticiones
      .filter((p) => p.estado !== "pendiente")
      .slice(0, 20);
    const lista = state.mostrarHistorial
      ? [...pendientes, ...historial]
      : pendientes;

    if (btnHist) {
      btnHist.textContent = state.mostrarHistorial
        ? "Solo pendientes"
        : `Ver historial (${historial.length})`;
      btnHist.hidden = historial.length === 0;
    }

    card.hidden = pendientes.length === 0 && historial.length === 0;
    if (!lista.length) {
      cont.innerHTML =
        '<p class="limp-leyenda">No hay peticiones pendientes.</p>';
      return;
    }

    cont.innerHTML = lista
      .map((p) => {
        const esSol = mismoUsuario(p.solicitante, state.yo.usuario);
        const esDest = mismoUsuario(p.destinatario, state.yo.usuario);
        const esAbierta = p.destinatario === null;
        const esJefa = Boolean(state.yo.es_jefa);
        const solTxt = nombreEquipo(p.solicitante);
        const dstTxt = nombreEquipo(p.destinatario);

        const tagTipo =
          p.tipo === "cambio"
            ? '<span class="pet-tag">Cambio</span>'
            : '<span class="pet-tag cesion">Cesión</span>';
        const tagEst =
          p.estado !== "pendiente"
            ? `<span class="pet-tag ${esc(p.estado)}">${esc(p.estado)}</span>`
            : "";

        let desc = "";
        if (p.tipo === "cambio") {
          desc = `<b>${esc(solTxt)}</b> (${esc(fechaCorta(p.fecha_origen))} ${esc(p.tramo_origen)}) ↔ <b>${esc(dstTxt)}</b> (${esc(fechaCorta(p.fecha_destino))} ${esc(p.tramo_destino)})`;
        } else if (esAbierta) {
          desc = `<b>${esc(solTxt)}</b> ofrece su turno del ${esc(fechaCorta(p.fecha_origen))} (${esc(p.tramo_origen)}) a cualquiera`;
        } else {
          desc = `<b>${esc(solTxt)}</b> cede a <b>${esc(dstTxt)}</b> el ${esc(fechaCorta(p.fecha_origen))} (${esc(p.tramo_origen)})`;
        }

        if (p.estado === "pendiente" && esSol) {
          desc += `<div class="limp-leyenda" style="margin-top:2px">${esAbierta ? "Esperando a que alguien coja el turno" : `Esperando respuesta de ${esc(dstTxt)}`}</div>`;
        }
        if (p.motivo) {
          desc += `<div class="limp-leyenda" style="margin-top:4px">Nota: ${esc(p.motivo)}</div>`;
        }
        if (p.motivo_cierre) {
          desc += `<div class="limp-leyenda" style="margin-top:2px">${esc(p.motivo_cierre)}</div>`;
        }

        const btns = [];
        if (p.estado === "pendiente") {
          if (p.tipo === "cambio" && esDest) {
            btns.push(
              `<button type="button" class="btn-turno-mini tomar" data-pet-acc="aceptar" data-pet-id="${p.id}">Aceptar</button>`,
              `<button type="button" class="btn-turno-mini danger" data-pet-acc="rechazar" data-pet-id="${p.id}">Rechazar</button>`,
            );
          } else if (p.tipo === "cesion") {
            if (esDest || (esAbierta && !esSol)) {
              btns.push(
                `<button type="button" class="btn-turno-mini tomar" data-pet-acc="aceptar" data-pet-id="${p.id}">${esAbierta ? "Coger turno" : "Aceptar"}</button>`,
              );
            }
            if (esDest || (esJefa && !esSol)) {
              btns.push(
                `<button type="button" class="btn-turno-mini danger" data-pet-acc="rechazar" data-pet-id="${p.id}">Rechazar</button>`,
              );
            }
          }
          if (esSol || esJefa) {
            btns.push(
              `<button type="button" class="btn-turno-mini" data-pet-acc="cancelar" data-pet-id="${p.id}">Cancelar</button>`,
            );
          }
        }

        return `
          <div class="pet-item">
            <div class="pet-info">${tagTipo}${tagEst}${desc}</div>
            ${btns.length ? `<div class="pet-acciones">${btns.join("")}</div>` : ""}
          </div>
        `;
      })
      .join("");
  }

  function pasaFiltro(t) {
    if (state.filtro === "todos") return true;
    if (state.filtro === "huecos") return !t.usuario;
    if (state.filtro === "mios")
      return Boolean(state.yo && mismoUsuario(t.usuario, state.yo.usuario));
    return mismoUsuario(t.usuario, state.filtro);
  }

  function renderCalendario() {
    const cont = $("turnosCalendario");
    if (!cont || !state.yo) return;

    const hoyISO = ahoraMadrid().fecha;
    const esJefa = Boolean(state.yo.es_jefa);
    const { inicio, ultimo } = rangoMes(state.anio, state.mes);
    const offsetInicio = diaSemanaLun0(inicio);

    const porFecha = new Map();
    const todasPorFecha = new Map();
    for (const t of state.turnos) {
      if (!todasPorFecha.has(t.fecha)) todasPorFecha.set(t.fecha, []);
      todasPorFecha.get(t.fecha).push(t);
      if (!pasaFiltro(t)) continue;
      if (!porFecha.has(t.fecha)) porFecha.set(t.fecha, []);
      porFecha.get(t.fecha).push(t);
    }

    const header = `<div class="turnos-cal-head">${NOMBRES_DOW.map((d) => `<div>${d}</div>`).join("")}</div>`;
    const celdas = [];

    for (let i = 0; i < offsetInicio; i++) {
      celdas.push('<div class="turno-dia-pad" aria-hidden="true"></div>');
    }

    for (let dia = 1; dia <= ultimo; dia++) {
      const iso = `${state.anio}-${pad2(state.mes)}-${pad2(dia)}`;
      const dow = (offsetInicio + dia - 1) % 7;
      const festNombre = state.festivos.get(iso);
      const esPasado = iso < hoyISO;
      const todosDelDia = todasPorFecha.get(iso) || [];
      const tieneManana = todosDelDia.some((t) => {
        const ui = tipoUITurno(t);
        return ui === "manana" || ui === "manana_extra";
      });
      const tieneTarde = todosDelDia.some((t) => {
        const ui = tipoUITurno(t);
        return ui === "tarde" || ui === "tarde_extra";
      });
      const incompleto = !(tieneManana && tieneTarde);
      const tipoSugerido = !tieneManana
        ? "manana"
        : !tieneTarde
          ? "tarde"
          : "refuerzo";

      const clases = ["turno-dia"];
      if (dow >= 5) clases.push("finde");
      if (festNombre) clases.push("festivo");
      if (iso === hoyISO) clases.push("hoy");
      if (esPasado) clases.push("pasado");
      if (incompleto) clases.push("es-incompleto");

      const delDia = porFecha.get(iso) || [];
      const chips = delDia
        .map((t) => {
          const esHueco = !t.usuario;
          const esMio = mismoUsuario(t.usuario, state.yo.usuario);
          const puedeEditar = esJefa || esMio;
          const puedeBorrar = puedeBorrarTurno(t);
          const chipCls = ["turno-chip", claseTipoChip(t)];
          if (esHueco) chipCls.push("es-hueco");
          if (esMio) chipCls.push("es-mio");

          const btns = [];
          if (esHueco && !esPasado) {
            btns.push(
              `<button type="button" class="btn-turno-mini tomar" data-turno-tomar="${t.id}"><i class="bi bi-person-plus" aria-hidden="true"></i>Apuntarme</button>`,
            );
          }
          if (esMio && !esPasado) {
            btns.push(
              `<button type="button" class="btn-turno-mini" data-turno-pet="${t.id}"><i class="bi bi-arrow-left-right" aria-hidden="true"></i>Cambiar/Ceder</button>`,
            );
          }
          if (puedeEditar) {
            btns.push(
              `<button type="button" class="btn-turno-mini" data-turno-edit="${t.id}" title="Editar turno" aria-label="Editar turno"><i class="bi bi-pencil-square" aria-hidden="true"></i></button>`,
            );
          }
          if (puedeBorrar) {
            btns.push(
              `<button type="button" class="btn-turno-mini danger" data-turno-del="${t.id}" title="Borrar turno" aria-label="Borrar turno"><i class="bi bi-trash3" aria-hidden="true"></i></button>`,
            );
          }

          const metaTitle = [
            t.creado_por ? `Creado por ${nombreEquipo(t.creado_por)}` : "",
            t.actualizado_por
              ? `Editado por ${nombreEquipo(t.actualizado_por)}`
              : "",
          ]
            .filter(Boolean)
            .join(" · ");
          const avisoEditado =
            t.actualizado_por &&
            t.creado_por &&
            !mismoUsuario(t.actualizado_por, t.creado_por)
              ? `<div class="turno-chip-nota">Editado por ${esc(nombreEquipo(t.actualizado_por))}</div>`
              : "";

          return `
            <div class="${chipCls.join(" ")}"${metaTitle ? ` title="${esc(metaTitle)}"` : ""}>
              <div class="turno-chip-hora">
                <span>${esc(hhmm(t.hora_inicio))}–${esc(hhmm(t.hora_fin))}</span>
                <span class="turno-chip-tipo">${esc(etiquetaTurno(t))}</span>
              </div>
              <div class="turno-chip-user">${esHueco ? "Libre" : esc(nombreEquipo(t.usuario))}</div>
              ${t.notas ? `<div class="turno-chip-nota">${esc(t.notas)}</div>` : ""}
              ${avisoEditado}
              ${btns.length ? `<div class="turno-chip-btns">${btns.join("")}</div>` : ""}
            </div>
          `;
        })
        .join("");

      const txtAdd = esJefa ? "Añadir turno" : "Añadir mi turno";
      const btnAddDia = `<button type="button" class="turno-dia-add" data-turno-nuevo-fecha="${iso}" data-turno-sugerido="${tipoSugerido}" title="${txtAdd} el ${esc(fechaCorta(iso))}" aria-label="${txtAdd} el ${esc(fechaCorta(iso))}"><i class="bi bi-plus-lg" aria-hidden="true"></i></button>`;
      const attrsDia = incompleto
        ? ` data-turno-dia-add="${iso}" data-turno-sugerido="${tipoSugerido}" role="button" tabindex="0" aria-label="${esc(`${txtAdd} de ${ETIQ_TIPO[tipoSugerido]} el ${fechaCorta(iso)}`)}"`
        : "";

      celdas.push(`
        <div class="${clases.join(" ")}"${attrsDia}>
          <div class="turno-dia-top">
            <span class="turno-dia-num">${dia}<span class="turno-dia-dow">${NOMBRES_DOW[dow]}</span></span>
            ${btnAddDia}
          </div>
          ${festNombre ? `<div class="turno-festivo-tag">${esc(festNombre)}</div>` : ""}
          <div class="turno-lista">${chips || '<span class="limp-leyenda turno-vacio-guion">—</span>'}</div>
        </div>
      `);
    }

    cont.innerHTML = `${header}<div class="turnos-cal-grid">${celdas.join("")}</div>`;
  }

  function rellenarSelectEquipo(
    selId,
    incluirLibre = false,
    excluirUsuario = null,
  ) {
    const sel = $(selId);
    if (!sel) return;
    const ops = [];
    if (incluirLibre)
      ops.push('<option value="">— Sin asignar (hueco libre) —</option>');
    for (const u of state.equipo) {
      if (excluirUsuario && mismoUsuario(u.usuario, excluirUsuario)) continue;
      ops.push(
        `<option value="${esc(u.usuario)}">${esc(u.nombre || u.usuario)}</option>`,
      );
    }
    sel.innerHTML = ops.join("");
  }

  function horarioAutomaticoTurno(tipo, fechaISO) {
    const esExtra = tipo === "manana_extra" || tipo === "tarde_extra";
    const suf = esExtra ? " extra" : "";
    if (tipo === "manana" || tipo === "manana_extra") {
      return {
        ini: "09:00",
        fin: "14:00",
        motivo: `Mañana${suf} (L–D y festivos)`,
      };
    }
    if (tipo === "tarde" || tipo === "tarde_extra") {
      if (!fechaISO || !/^\d{4}-\d{2}-\d{2}$/.test(fechaISO)) {
        return {
          ini: "17:00",
          fin: "23:30",
          motivo: `Tarde${suf} (L–J)`,
        };
      }
      const [y, m, d] = fechaISO.split("-").map(Number);
      const dow = new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay();
      const festNombre = state.festivos.get(fechaISO);
      const esFestivo = state.festivos.has(fechaISO);
      const esCorto = esFestivo || dow === 0 || dow === 5 || dow === 6;
      const motivo = esFestivo
        ? `Tarde${suf} festivo${festNombre ? ` (${festNombre})` : ""}`
        : esCorto
          ? `Tarde${suf} (V–D)`
          : `Tarde${suf} (L–J)`;
      return {
        ini: "17:00",
        fin: esCorto ? "22:00" : "23:30",
        motivo,
      };
    }
    if (tipo === "refuerzo") {
      return {
        ini: "20:00",
        fin: "23:00",
        motivo: "Refuerzo",
      };
    }
    return null;
  }

  function actualizarHintHorarioTurno(auto, coincide) {
    const hint = $("turnoHorarioHint");
    if (!hint) return;
    if (!auto || !coincide) {
      hint.textContent = "";
      hint.hidden = true;
      return;
    }
    hint.textContent = `Horario automático: ${auto.motivo} · ${auto.ini}–${auto.fin} (editable si hay excepción).`;
    hint.hidden = false;
  }

  function aplicarHorarioAutomaticoTurno() {
    const tipo = $("turnoTipo")?.value;
    const fecha = $("turnoFecha")?.value;
    const auto = horarioAutomaticoTurno(tipo, fecha);
    if (!auto) {
      actualizarHintHorarioTurno(null, false);
      return;
    }
    $("turnoHoraIni").value = auto.ini;
    $("turnoHoraFin").value = auto.fin;
    actualizarHintHorarioTurno(auto, true);
  }

  let _reqFestivoFecha = 0;
  async function comprobarFestivoFechaYAutoRellenar() {
    const fecha = $("turnoFecha")?.value;
    const tipo = $("turnoTipo")?.value;
    aplicarHorarioAutomaticoTurno();
    const esTarde = tipo === "tarde" || tipo === "tarde_extra";
    if (
      !esTarde ||
      !fecha ||
      !/^\d{4}-\d{2}-\d{2}$/.test(fecha) ||
      typeof supabaseClient === "undefined" ||
      !supabaseClient
    ) {
      return;
    }
    const [y, m] = fecha.split("-").map(Number);
    if (y === state.anio && m === state.mes) return;
    const reqId = ++_reqFestivoFecha;
    try {
      const { data, error } = await supabaseClient
        .from("dias_festivos")
        .select("fecha, nombre")
        .eq("fecha", fecha)
        .maybeSingle();
      if (error || reqId !== _reqFestivoFecha) return;
      const tipoActual = $("turnoTipo")?.value;
      if (
        $("turnoFecha")?.value !== fecha ||
        (tipoActual !== "tarde" && tipoActual !== "tarde_extra")
      ) {
        return;
      }
      if (data && data.fecha) {
        state.festivos.set(data.fecha, textoFestivo(data.nombre));
        aplicarHorarioAutomaticoTurno();
      }
    } catch (e) {}
  }

  function abrirModalTurno(turno = null, fechaDef = null, tipoDef = null) {
    if (!state.yo) return;
    const esJefa = Boolean(state.yo.es_jefa);
    if (turno && !esJefa && !mismoUsuario(turno.usuario, state.yo.usuario))
      return;

    const dlg = $("modalTurno");
    if (!dlg) return;
    state.editId = turno ? turno.id : null;
    $("modalTurnoTitulo").textContent = turno
      ? esJefa
        ? "Editar turno"
        : "Editar mi turno"
      : esJefa
        ? "Nuevo turno"
        : "Añadir mi turno";

    const selUser = $("turnoUsuario");
    if (esJefa) {
      rellenarSelectEquipo("turnoUsuario", true);
      selUser.disabled = false;
      selUser.value = turno && turno.usuario ? turno.usuario : "";
    } else {
      selUser.innerHTML = `<option value="${esc(state.yo.usuario)}">${esc(state.yo.nombre || state.yo.usuario)}</option>`;
      selUser.value = state.yo.usuario;
      selUser.disabled = true;
    }

    const fechaIni = turno ? turno.fecha : fechaDef || ahoraMadrid().fecha;
    const tipoIni = turno ? tipoUITurno(turno) : tipoDef || "manana";
    $("turnoFecha").value = fechaIni;
    $("turnoTipo").value = tipoIni;
    if (turno) {
      const hi = hhmm(turno.hora_inicio);
      const hf = hhmm(turno.hora_fin);
      $("turnoHoraIni").value = hi;
      $("turnoHoraFin").value = hf;
      const auto = horarioAutomaticoTurno(tipoIni, fechaIni);
      actualizarHintHorarioTurno(auto, Boolean(auto && auto.ini === hi && auto.fin === hf));
    } else {
      const auto = horarioAutomaticoTurno(tipoIni, fechaIni);
      $("turnoHoraIni").value = auto ? auto.ini : "09:00";
      $("turnoHoraFin").value = auto ? auto.fin : "14:00";
      actualizarHintHorarioTurno(auto, Boolean(auto));
      if (tipoIni === "tarde" || tipoIni === "tarde_extra") {
        comprobarFestivoFechaYAutoRellenar();
      }
    }
    $("turnoNotas").value = turno && turno.notas ? turno.notas : "";
    $("btnBorrarTurnoModal").hidden = !puedeBorrarTurno(turno);
    mostrarMsg("msgModalTurno", "");
    dlg.showModal();
  }

  async function guardarTurnoModal() {
    if (!state.yo) return;
    const btn = $("btnGuardarTurno");
    const fecha = $("turnoFecha").value;
    const hi = $("turnoHoraIni").value;
    const hf = $("turnoHoraFin").value;
    const tipo = tipoDBDesdeUI($("turnoTipo").value);
    const usuario = state.yo.es_jefa
      ? $("turnoUsuario").value || null
      : state.yo.usuario;
    const notas = $("turnoNotas").value.trim() || null;

    if (!fecha || !hi || !hf) {
      mostrarMsg("msgModalTurno", "Indica fecha y horario.");
      return;
    }
    if (hf <= hi) {
      mostrarMsg(
        "msgModalTurno",
        "La hora de fin debe ser posterior a la de inicio.",
      );
      return;
    }

    setBusy(btn, true, "Guardando...");
    mostrarMsg("msgModalTurno", "");
    try {
      const { error } = await supabaseClient.rpc("gp_turno_guardar", {
        p_id: state.editId,
        p_fecha: fecha,
        p_hora_inicio: hi,
        p_hora_fin: hf,
        p_tipo: tipo,
        p_usuario: usuario,
        p_notas: notas,
      });
      if (error) throw error;
      $("modalTurno").close();
      toast(state.editId ? "Turno actualizado" : "Turno creado", "ok");
      await cargarTurnos(true);
    } catch (err) {
      mostrarMsg("msgModalTurno", err.message || "No se pudo guardar el turno.");
    } finally {
      setBusy(btn, false);
    }
  }

  async function borrarTurno(id) {
    const t = state.turnos.find((x) => x.id === id);
    const desc = t
      ? `${fechaCorta(t.fecha)} (${hhmm(t.hora_inicio)}–${hhmm(t.hora_fin)} · ${t.usuario ? nombreEquipo(t.usuario) : "Libre"})`
      : "este turno";
    const ok = await customConfirm(
      `¿Borrar ${desc}? Si tiene peticiones pendientes se cancelarán.`,
      "Borrar turno",
    );
    if (!ok) return;

    try {
      const { error } = await supabaseClient.rpc("gp_turno_borrar", {
        p_id: id,
      });
      if (error) throw error;
      if ($("modalTurno")?.open) $("modalTurno").close();
      toast("Turno borrado", "ok");
      await cargarTurnos(true);
    } catch (err) {
      toast(err.message || "No se pudo borrar el turno", "err");
    }
  }

  async function tomarHueco(id) {
    const t = state.turnos.find((x) => x.id === id);
    const desc = t
      ? `${fechaCorta(t.fecha)} de ${hhmm(t.hora_inicio)} a ${hhmm(t.hora_fin)}`
      : "este hueco";
    const ok = await customConfirm(
      `¿Apuntarte al turno del ${desc}?`,
      "Apuntarme a hueco",
    );
    if (!ok) return;

    try {
      const { error } = await supabaseClient.rpc("gp_turno_tomar", {
        p_id: id,
      });
      if (error) throw error;
      toast("Turno asignado a ti", "ok");
      await cargarTurnos(true);
    } catch (err) {
      toast(err.message || "No se pudo asignar el hueco", "err");
      await cargarTurnos(true);
    }
  }

  async function abrirModalGenerar() {
    if (!state.yo || !state.yo.es_jefa) return;
    const dlg = $("modalGenerarTurnos");
    if (!dlg) return;

    $("genMes").value = `${state.anio}-${pad2(state.mes)}`;
    $("genIncluirRefuerzos").checked = true;
    $("genSobrescribir").checked = false;
    $("genVieIni").value = "17:00";
    $("genVieFin").value = "23:30";
    $("genRefIni").value = "20:00";
    $("genRefFin").value = "23:00";
    mostrarMsg("msgGenerarTurnos", "");
    await actualizarSugerenciaJefa();
    dlg.showModal();
  }

  async function actualizarSugerenciaJefa() {
    const val = $("genMes").value;
    if (!val) return;
    const [anio, mes] = val.split("-").map(Number);
    const nota = $("genSugerenciaTxt");
    try {
      const { data, error } = await supabaseClient.rpc(
        "gp_turnos_sugerir_jefa_semana1",
        { p_anio: anio, p_mes: mes },
      );
      if (!error && (data === "Silvia" || data === "Patry")) {
        $("genJefaSemana1").value = data;
        if (nota) {
          nota.textContent = `Sugerido automáticamente según el mes anterior: ${data} empieza de mañanas.`;
        }
      }
    } catch (e) {
      if (nota) nota.textContent = "";
    }
  }

  async function ejecutarGenerarMes() {
    const val = $("genMes").value;
    if (!val) {
      mostrarMsg("msgGenerarTurnos", "Elige un mes.");
      return;
    }
    const [anio, mes] = val.split("-").map(Number);
    const jefa1 = $("genJefaSemana1").value;
    const sobrescribir = $("genSobrescribir").checked;
    const incluirRef = $("genIncluirRefuerzos").checked;
    const vieIni = $("genVieIni").value;
    const vieFin = $("genVieFin").value;
    const refIni = $("genRefIni").value;
    const refFin = $("genRefFin").value;

    if (sobrescribir) {
      const ok = await customConfirm(
        `Esto borrará TODOS los turnos existentes de ${tituloMes(anio, mes)} y cancelará sus peticiones pendientes antes de regenerar. ¿Continuar?`,
        "Sobrescribir mes",
      );
      if (!ok) return;
    }

    const btn = $("btnConfirmarGenerarTurnos");
    setBusy(btn, true, "Generando...");
    mostrarMsg("msgGenerarTurnos", "");
    try {
      const { data, error } = await supabaseClient.rpc(
        "gp_turnos_generar_mes",
        {
          p_anio: anio,
          p_mes: mes,
          p_jefa_semana1: jefa1,
          p_sobrescribir: sobrescribir,
          p_incluir_refuerzos: incluirRef,
          p_hora_viernes_tarde_i: vieIni,
          p_hora_viernes_tarde_f: vieFin,
          p_hora_refuerzo_i: refIni,
          p_hora_refuerzo_f: refFin,
        },
      );
      if (error) throw error;
      $("modalGenerarTurnos").close();
      state.anio = anio;
      state.mes = mes;
      const ins = data?.insertados ?? 0;
      const omi = data?.dias_omitidos ?? 0;
      toast(
        `Plantilla generada: ${ins} turnos${omi ? ` (${omi} días respetados)` : ""}`,
        "ok",
      );
      await cargarTurnos(true);
    } catch (err) {
      mostrarMsg(
        "msgGenerarTurnos",
        err.message || "Error al generar la plantilla.",
      );
    } finally {
      setBusy(btn, false);
    }
  }

  function actualizarModoPeticion() {
    const tipo = $("petTipo").value;
    $("petBoxCambio").hidden = tipo !== "cambio";
    $("petBoxCesion").hidden = tipo !== "cesion";
  }

  function pintarOpcionesTurnoDestino(lista, mensajeVacio) {
    const sel = $("petTurnoDestino");
    if (!sel) return;
    sel.innerHTML = lista.length
      ? lista
          .map(
            (x) =>
              `<option value="${x.id}">${esc(fechaCorta(x.fecha))} · ${esc(hhmm(x.hora_inicio))}–${esc(hhmm(x.hora_fin))} · ${esc(nombreEquipo(x.usuario))}</option>`,
          )
          .join("")
      : `<option value="">${esc(mensajeVacio)}</option>`;
  }

  async function abrirModalPeticion(turnoId) {
    const t = state.turnos.find((x) => x.id === turnoId);
    if (!t || !state.yo) return;
    const dlg = $("modalPeticionTurno");
    if (!dlg) return;

    state.petOrigenId = turnoId;
    $("petOrigenResumen").textContent =
      `${fechaCorta(t.fecha)} · ${hhmm(t.hora_inicio)}–${hhmm(t.hora_fin)} (${etiquetaTurno(t)})`;
    $("petTipo").value = "cambio";
    $("petMotivo").value = "";
    mostrarMsg("msgPeticionTurno", "");

    // Rellenar destinatarios de cesión excluyéndote a ti
    const companeros = state.equipo.filter(
      (u) => !mismoUsuario(u.usuario, state.yo.usuario),
    );
    const selDest = $("petCesionDestino");
    selDest.disabled = false;
    selDest.innerHTML =
      '<option value="">Abierta a cualquiera</option>' +
      companeros
        .map(
          (u) =>
            `<option value="${esc(u.usuario)}">${esc(u.nombre || u.usuario)}</option>`,
        )
        .join("");
    if (!companeros.length) {
      mostrarMsg(
        "msgPeticionTurno",
        "No se han encontrado otros compañeros activos en la tabla usuarios.",
      );
    }

    // Mostrar de inmediato los del mes abierto mientras carga los próximos 90 días
    const hoyISO = ahoraMadrid().fecha;
    const hastaISO = sumarDiasISO(hoyISO, 90);
    const locales = state.turnos.filter(
      (x) =>
        x.id !== t.id &&
        x.usuario &&
        !mismoUsuario(x.usuario, state.yo.usuario) &&
        x.fecha >= hoyISO,
    );
    state.turnosDestino = locales;
    pintarOpcionesTurnoDestino(
      locales,
      "Buscando turnos de compañeros...",
    );

    actualizarModoPeticion();
    dlg.showModal();

    try {
      const { data, error } = await leerTodo(() =>
        supabaseClient
          .from("turnos")
          .select("id, fecha, hora_inicio, hora_fin, tipo, usuario")
          .gte("fecha", hoyISO)
          .lte("fecha", hastaISO)
          .not("usuario", "is", null)
          .order("fecha", { ascending: true })
          .order("hora_inicio", { ascending: true })
          .order("id", { ascending: true }),
      );
      if (error) throw error;
      if (state.petOrigenId !== turnoId) return;

      const candidatos = (data || []).filter(
        (x) =>
          x.id !== t.id &&
          x.usuario &&
          !mismoUsuario(x.usuario, state.yo.usuario),
      );
      state.turnosDestino = candidatos;
      pintarOpcionesTurnoDestino(
        candidatos,
        "No hay turnos de compañeros en los próximos 90 días (usa Cesión)",
      );
    } catch (err) {
      console.error("Error cargando turnos de compañeros:", err);
      if (state.petOrigenId === turnoId && !locales.length) {
        pintarOpcionesTurnoDestino(
          [],
          "No se pudieron cargar los turnos del equipo",
        );
      }
    }
  }

  async function enviarPeticion() {
    const tipo = $("petTipo").value;
    const motivo = $("petMotivo").value.trim() || null;
    const btn = $("btnEnviarPeticionTurno");

    let params;
    if (tipo === "cambio") {
      const destId = Number($("petTurnoDestino").value);
      const destTurno = state.turnosDestino.find((x) => x.id === destId);
      if (!destId || !destTurno) {
        mostrarMsg("msgPeticionTurno", "Elige un turno de otro compañero.");
        return;
      }
      params = {
        p_tipo: "cambio",
        p_turno_origen_id: state.petOrigenId,
        p_destinatario: destTurno.usuario,
        p_turno_destino_id: destId,
        p_motivo: motivo,
      };
    } else {
      params = {
        p_tipo: "cesion",
        p_turno_origen_id: state.petOrigenId,
        p_destinatario: $("petCesionDestino").value || null,
        p_turno_destino_id: null,
        p_motivo: motivo,
      };
    }

    setBusy(btn, true, "Enviando...");
    mostrarMsg("msgPeticionTurno", "");
    try {
      const { error } = await supabaseClient.rpc(
        "gp_turno_solicitar_peticion",
        params,
      );
      if (error) throw error;
      $("modalPeticionTurno").close();
      toast("Petición enviada", "ok");
      await cargarTurnos(true);
    } catch (err) {
      mostrarMsg(
        "msgPeticionTurno",
        err.message || "No se pudo enviar la petición.",
      );
    } finally {
      setBusy(btn, false);
    }
  }

  async function responderPeticion(petId, accion) {
    const verbo =
      accion === "aceptar"
        ? "aceptar"
        : accion === "rechazar"
          ? "rechazar"
          : "cancelar";
    const ok = await customConfirm(
      `¿Seguro que quieres ${verbo} esta petición?`,
      "Petición de turno",
    );
    if (!ok) return;

    try {
      const { error } = await supabaseClient.rpc(
        "gp_turno_responder_peticion",
        {
          p_peticion_id: petId,
          p_accion: accion,
        },
      );
      if (error) throw error;
      toast(
        `Petición ${accion === "aceptar" ? "aceptada" : accion === "rechazar" ? "rechazada" : "cancelada"}`,
        "ok",
      );
      await cargarTurnos(true);
    } catch (err) {
      toast(err.message || "No se pudo procesar la petición", "err");
      await cargarTurnos(true);
    }
  }

  function cambiarMes(delta) {
    let m = state.mes + delta;
    let a = state.anio;
    if (m < 1) {
      m = 12;
      a--;
    } else if (m > 12) {
      m = 1;
      a++;
    }
    state.anio = a;
    state.mes = m;
    cargarTurnos();
  }

  function vincularEventos() {
    $("btnTurnosMesAnt")?.addEventListener("click", () => cambiarMes(-1));
    $("btnTurnosMesSig")?.addEventListener("click", () => cambiarMes(1));
    $("btnTurnosMesHoy")?.addEventListener("click", () => {
      const hoy = ahoraMadrid();
      state.anio = hoy.y;
      state.mes = hoy.m;
      cargarTurnos();
    });
    $("btnTurnosRefrescar")?.addEventListener("click", () => cargarTurnos());
    $("btnNuevoTurno")?.addEventListener("click", () => abrirModalTurno(null));
    $("btnGenerarTurnosMes")?.addEventListener("click", abrirModalGenerar);
    $("genMes")?.addEventListener("change", actualizarSugerenciaJefa);
    $("btnTurnosToggleHistorial")?.addEventListener("click", () => {
      state.mostrarHistorial = !state.mostrarHistorial;
      renderPeticiones();
    });

    $("turnoTipo")?.addEventListener("change", () => {
      comprobarFestivoFechaYAutoRellenar();
    });
    $("turnoFecha")?.addEventListener("change", () => {
      comprobarFestivoFechaYAutoRellenar();
    });
    $("turnoHoraIni")?.addEventListener("input", () => {
      actualizarHintHorarioTurno(null, false);
    });
    $("turnoHoraFin")?.addEventListener("input", () => {
      actualizarHintHorarioTurno(null, false);
    });

    $("btnGuardarTurno")?.addEventListener("click", guardarTurnoModal);
    $("btnBorrarTurnoModal")?.addEventListener("click", () => {
      if (state.editId) borrarTurno(state.editId);
    });
    $("btnConfirmarGenerarTurnos")?.addEventListener(
      "click",
      ejecutarGenerarMes,
    );
    $("petTipo")?.addEventListener("change", actualizarModoPeticion);
    $("btnEnviarPeticionTurno")?.addEventListener("click", enviarPeticion);

    document.querySelectorAll("[data-close-dialog]").forEach((btn) => {
      btn.addEventListener("click", () => $(btn.dataset.closeDialog)?.close());
    });

    $("turnosFiltros")?.addEventListener("click", (e) => {
      const b = e.target.closest("[data-turno-filtro]");
      if (!b) return;
      state.filtro = b.dataset.turnoFiltro;
      renderFiltros();
      renderCalendario();
    });

    $("turnosCalendario")?.addEventListener("click", (e) => {
      const bAdd = e.target.closest("[data-turno-nuevo-fecha]");
      if (bAdd) {
        abrirModalTurno(
          null,
          bAdd.dataset.turnoNuevoFecha,
          bAdd.dataset.turnoSugerido || null,
        );
        return;
      }
      const bEdit = e.target.closest("[data-turno-edit]");
      if (bEdit) {
        const t = state.turnos.find(
          (x) => x.id === Number(bEdit.dataset.turnoEdit),
        );
        if (t) abrirModalTurno(t);
        return;
      }
      const bDel = e.target.closest("[data-turno-del]");
      if (bDel) {
        borrarTurno(Number(bDel.dataset.turnoDel));
        return;
      }
      const bTomar = e.target.closest("[data-turno-tomar]");
      if (bTomar) {
        tomarHueco(Number(bTomar.dataset.turnoTomar));
        return;
      }
      const bPet = e.target.closest("[data-turno-pet]");
      if (bPet) {
        abrirModalPeticion(Number(bPet.dataset.turnoPet));
        return;
      }
      if (e.target.closest("button, a, .turno-chip")) return;
      const diaCard = e.target.closest(".turno-dia[data-turno-dia-add]");
      if (diaCard) {
        abrirModalTurno(
          null,
          diaCard.dataset.turnoDiaAdd,
          diaCard.dataset.turnoSugerido || null,
        );
      }
    });

    $("turnosCalendario")?.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const diaCard = e.target;
      if (
        !diaCard ||
        !diaCard.matches ||
        !diaCard.matches(".turno-dia[data-turno-dia-add]")
      ) {
        return;
      }
      e.preventDefault();
      abrirModalTurno(
        null,
        diaCard.dataset.turnoDiaAdd,
        diaCard.dataset.turnoSugerido || null,
      );
    });

    $("turnosPeticionesLista")?.addEventListener("click", (e) => {
      const b = e.target.closest("[data-pet-acc]");
      if (!b) return;
      responderPeticion(Number(b.dataset.petId), b.dataset.petAcc);
    });

    aplicarEnterGuardar("modalTurno", "#btnGuardarTurno");
    aplicarEnterGuardar("modalGenerarTurnos", "#btnConfirmarGenerarTurnos");
    aplicarEnterGuardar("modalPeticionTurno", "#btnEnviarPeticionTurno");
  }

  function initTurnos() {
    if (state.iniciado || !$("sub-turnos")) return;
    state.iniciado = true;
    vincularEventos();
  }

  window.cargarTurnos = cargarTurnos;

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initTurnos);
  } else {
    initTurnos();
  }
})();