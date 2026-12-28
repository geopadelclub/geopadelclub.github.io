/* © Geopadel · Todos los derechos reservados. Queda prohibida la reproducción total o parcial sin autorización. */
const CLI_MAX_FILAS = 30;
const CLI_SPIN = '<i class="bi bi-arrow-repeat bi-spin" aria-hidden="true"></i>';
let cliFiltrados = [];
let cliBloqueados = new Set();
const cliNorm = (s) => String(s || "").trim();
const cliTel = (s) => String(s || "").replace(/[^\d+]/g, "");

async function cargarBloqueadosClientes() {
  try {
    const { data, error } = await supabaseClient
      .from("clientes")
      .select("telefono")
      .eq("bloqueado", true);
    if (error) throw error;
    cliBloqueados = new Set(
      (data || []).map((x) => String(x.telefono || "").replace(/\D/g, "")),
    );
  } catch (e) {
    console.warn("No se pudo cargar el estado de bloqueo:", e);
    cliBloqueados = new Set();
  }
}
async function cargarDeudasClientes(tels) {
  if (!tels || !tels.length) return new Map();
  try {
    const telsNorm = tels
      .map((t) => String(t || "").replace(/\D/g, ""))
      .filter((t) => t.length >= 9);
    if (!telsNorm.length) return new Map();

    const { data, error } = await supabaseClient
      .from("deudas")
      .select("telefono, importe, estado");
    if (error) throw error;

    const deudasPorTel = new Map();
    (data || []).forEach((d) => {
      if (d.estado && d.estado !== "Pendiente") return;
      const tel = String(d.telefono || "").replace(/\D/g, "");
      if (!tel || !telsNorm.includes(tel)) return;
      deudasPorTel.set(
        tel,
        (deudasPorTel.get(tel) || 0) + (Number(d.importe) || 0),
      );
    });
    return deudasPorTel;
  } catch (e) {
    console.warn("No se pudieron cargar las deudas:", e);
    return new Map();
  }
}
async function dibujarClientesAjustes() {
  const tb = $("cliBody");
  if (!tb) return;
  const raw = $("cliBuscar").value;
  const q = cliNorm(raw);
  const qt = cliTel(raw);
  const tieneLetras = /[a-z]/i.test(q);
  const tieneNumeros = qt.length >= 3;

  if (!tieneLetras && !tieneNumeros) {
    tb.innerHTML =
      '<tr><td colspan="4" class="tabla-empty">Escribe al menos 2 letras o 3 cifras para buscar.</td></tr>';
    $("cliContador").innerText = "";
    return;
  }

  await cargarBloqueadosClientes();

  const { data, error } = await supabaseClient.rpc("gp_buscar_clientes", {
    p_q: tieneLetras ? q : "",
    p_tel: tieneNumeros ? qt : "",
  });

  if (error) {
    tb.innerHTML = `<tr><td colspan="4" class="tabla-empty" style="color:var(--red)">Error al buscar: ${esc(error.message)}</td></tr>`;
    return;
  }

  cliFiltrados = data || [];
  const lista = cliFiltrados;
  $("cliContador").innerText =
    lista.length === 30
      ? "Mostrando los primeros 30. Escribe más letras para afinar."
      : `${lista.length} ${lista.length === 1 ? "cliente" : "clientes"}`;

  if (!lista.length) {
    const telDigits = qt.replace(/\D/g, "");
    const puedeCrear = telDigits.length >= 9 && /^[+\d\s().-]+$/.test(raw);
    tb.innerHTML = `<tr><td colspan="4" class="tabla-empty">
      No hay clientes con ese nombre o teléfono.
      ${
        puedeCrear
          ? `<br><button type="button" class="btn-add blue" id="btnCrearCliente" data-tel="${esc(telDigits)}" style="margin-top:12px"><i class="bi bi-person-plus" aria-hidden="true"></i>Crear cliente con teléfono ${esc(telDigits)}</button>`
          : ""
      }
    </td></tr>`;
    return;
  }

  const deudasPorTel = await cargarDeudasClientes(lista.map((c) => c.telefono));

  tb.innerHTML = lista
    .map((c, i) => {
      const telNorm = String(c.telefono || "").replace(/\D/g, "");
      const estaBloqueado = telNorm && cliBloqueados.has(telNorm);
      const deuda = deudasPorTel.get(telNorm) || 0;
      const deudaMax = 20;
      const debeDemasiado = deuda > deudaMax;
      const tel = c.telefono
        ? `<a href="tel:${esc(c.telefono)}" style="color:var(--blue);font-weight:700">${esc(c.telefono)}</a>${botonCopiarTel(c.telefono)}`
        : '<span style="color:var(--muted)">Sin teléfono</span>';
      const sinTel = c.telefono
        ? ""
        : ' disabled title="El cliente no tiene teléfono"';
      const soloJefa = esJefa();
      const puedeResetear = esPersonal();
      const estadoBloq = estaBloqueado
        ? '<br><span style="color:var(--red);font-weight:800;font-size:11px"><i class="bi bi-slash-circle" aria-hidden="true"></i> BLOQUEADO</span>'
        : "";
      const deudaHtml =
        deuda > 0
          ? `<b style="color:${debeDemasiado ? "var(--red)" : "var(--orange-text)"};font-weight:800">${eur(deuda)}</b>${debeDemasiado ? '<br><small style="color:var(--red);font-weight:700;font-size:10px">NO PUEDE RESERVAR</small>' : ""}`
          : '<span style="color:var(--muted)">—</span>';
      return `<tr><td><b>${esc(c.nombre)}</b>${estadoBloq}</td><td>${tel}</td><td>${deudaHtml}</td><td class="esc-acciones">
${puedeResetear ? `<button type="button" class="btn-add gray" data-cli="reset" data-i="${i}"${sinTel}><i class="bi bi-key" aria-hidden="true"></i>Restablecer código</button>` : ""}
<button type="button" class="btn-add blue" data-cli="habilitar" data-i="${i}"${sinTel}><i class="bi bi-globe2" aria-hidden="true"></i>Habilitar acceso web</button>
${
  estaBloqueado
    ? `<button type="button" class="btn-add gray" data-cli="desbloquear" data-i="${i}"${sinTel}><i class="bi bi-unlock" aria-hidden="true"></i>Desbloquear</button>`
    : `<button type="button" class="btn-add danger" data-cli="bloquear" data-i="${i}"${sinTel}><i class="bi bi-slash-circle" aria-hidden="true"></i>Bloquear</button>`
}
${soloJefa ? `<button type="button" class="btn-add danger" data-cli="borrar" data-i="${i}"><i class="bi bi-person-x" aria-hidden="true"></i>Borrar datos (RGPD)</button>` : ""}
</td></tr>`;
    })
    .join("");
}

async function entrarAjustes() {
  aplicarPermisosFidelizacion();
  await dibujarClientesAjustes();
  if (typeof cargarBloqueosPersistentes === "function")
    await cargarBloqueosPersistentes();
  if (typeof cargarPremiosFidAjustes === "function")
    await cargarPremiosFidAjustes();
}

$("cliBuscar").addEventListener("input", debounce(dibujarClientesAjustes, 300));

async function crearClienteDesdeAjustes(tel) {
  if (!tel || tel.length < 9) return;
  const nombreRaw = await customPrompt(
    `Vas a crear un nuevo cliente con el teléfono ${tel}.\n\nIntroduce el nombre y apellidos (por ejemplo: Juan Pérez García).`,
    "",
    "Nuevo cliente",
  );
  if (nombreRaw === null) return;
  const nombre = String(nombreRaw).trim().replace(/\s+/g, " ");
  if (nombre.split(" ").length < 2)
    return toast("Escribe nombre y apellidos (al menos 2 palabras)", "warn");
  try {
    const { data, error } = await supabaseClient.rpc(
      "gp_crear_cliente_manual",
      { p_nombre: nombre, p_telefono: tel },
    );
    if (error) throw error;
    if (!data || !data.ok) {
      const t = {
        sin_permiso: "No tienes permiso para crear clientes",
        telefono_invalido: "El teléfono no es válido",
        nombre_invalido: "El nombre no es válido",
        telefono_duplicado: "Ya existe un cliente con ese teléfono",
      };
      return toast(t[data && data.error] || "No se pudo crear", "err");
    }
    toast(`Cliente «${nombre}» creado`);
    await dibujarClientesAjustes();
  } catch (err) {
    toast("No se pudo crear: " + (err.message || err), "err");
  }
}

async function cliResetearCodigo(c, btn) {
  if (!esPersonal())
    return toast("No tienes permiso para restablecer códigos", "err");
  if (
    !(await customConfirm(
      `¿Restablecer el código web de «${c.nombre}» y habilitarle el acceso web?\n\nTendrá que crear uno nuevo en su próxima reserva. Hazlo solo si has comprobado que es él.`,
    ))
  )
    return;
  setBusy(btn, true, CLI_SPIN + "Restableciendo...");
  try {
    const { data, error } = await supabaseClient.rpc(
      "gp_resetear_codigo_cliente",
      { p_telefono: c.telefono },
    );
    if (error) throw error;
    if (!data || !data.ok)
      return toast("No tienes permiso para hacerlo", "err");
    const h = await supabaseClient.rpc("gp_habilitar_acceso_web", {
      p_telefono: c.telefono,
    });
    if (h.error || !h.data || !h.data.ok) {
      console.warn("No se pudo habilitar el acceso web", h.error);
      return toast(
        "Código restablecido, pero no se pudo habilitar el acceso web",
        "warn",
      );
    }
    toast("Código web restablecido y acceso web habilitado");
  } catch (err) {
    toast("No se pudo restablecer: " + (err.message || err), "err");
  } finally {
    setBusy(btn, false);
  }
}

async function cliHabilitarAcceso(c, btn) {
  if (
    !(await customConfirm(
      `¿Habilitar el acceso web de «${c.nombre}»?\n\nPodrá crear su código en su próxima reserva online. Hazlo solo si has comprobado que es él.`,
    ))
  )
    return;
  setBusy(btn, true, CLI_SPIN + "Habilitando...");
  try {
    const { data, error } = await supabaseClient.rpc(
      "gp_habilitar_acceso_web",
      { p_telefono: c.telefono },
    );
    if (error) throw error;
    if (!data || !data.ok)
      return toast("No tienes permiso para hacerlo", "err");
    toast("Acceso web habilitado");
  } catch (err) {
    toast("No se pudo habilitar: " + (err.message || err), "err");
  } finally {
    setBusy(btn, false);
  }
}

async function cliBloquearCliente(c, btn) {
  if (!c.telefono) return toast("El cliente no tiene teléfono", "warn");
  const motivo = await customPrompt(
    `Motivo para bloquear a «${c.nombre}» (mínimo 5 caracteres). El cliente no podrá hacer reservas ni por la web ni en el panel hasta que se le desbloquee.`,
    "",
    "Bloquear cliente",
  );
  if (motivo === null) return;
  const m = (motivo || "").trim();
  if (m.length < 5)
    return toast("Escribe un motivo de al menos 5 caracteres", "warn");
  setBusy(btn, true, CLI_SPIN + "Bloqueando...");
  try {
    const { data, error } = await supabaseClient.rpc("gp_bloquear_cliente", {
      p_telefono: c.telefono,
      p_motivo: m,
    });
    if (error) throw error;
    if (!data || !data.ok) {
      const t = {
        sin_permiso: "No tienes permiso para bloquear clientes",
        telefono_invalido: "El teléfono no es válido",
        motivo_corto: "El motivo es demasiado corto",
      };
      return toast(t[data && data.error] || "No se pudo bloquear", "err");
    }
    toast("Cliente bloqueado");
    await dibujarClientesAjustes();
  } catch (err) {
    toast("No se pudo bloquear: " + (err.message || err), "err");
  } finally {
    setBusy(btn, false);
  }
}

async function cliDesbloquearCliente(c, btn) {
  if (!c.telefono) return toast("El cliente no tiene teléfono", "warn");
  if (
    !(await customConfirm(
      `¿Desbloquear a «${c.nombre}»? Volverá a poder hacer reservas con normalidad.`,
    ))
  )
    return;
  setBusy(btn, true, CLI_SPIN + "Desbloqueando...");
  try {
    const { data, error } = await supabaseClient.rpc("gp_desbloquear_cliente", {
      p_telefono: c.telefono,
    });
    if (error) throw error;
    if (!data || !data.ok) {
      const t = {
        sin_permiso: "No tienes permiso para desbloquear clientes",
        telefono_invalido: "El teléfono no es válido",
      };
      return toast(t[data && data.error] || "No se pudo desbloquear", "err");
    }
    toast("Cliente desbloqueado");
    await dibujarClientesAjustes();
  } catch (err) {
    toast("No se pudo desbloquear: " + (err.message || err), "err");
  } finally {
    setBusy(btn, false);
  }
}

async function cliBorrarDatos(c, btn) {
  if (!esJefa())
    return toast("Solo la jefa puede borrar datos de clientes", "err");
  if (!c.id)
    return toast(
      "Falta el identificador del cliente. Recarga la lista e inténtalo de nuevo.",
      "err",
    );
  if (
    !(await customConfirm(
      `¿Borrar los datos personales de «${c.nombre}»?\n\nSe elimina su ficha y se quita su nombre y teléfono de reservas y de deudas (los importes se conservan sin datos personales). Se cancelan sus reservas futuras sin cobros. No se puede deshacer.`,
    ))
  )
    return;
  setBusy(btn, true, CLI_SPIN + "Borrando...");
  try {
    const { data, error } = await supabaseClient.rpc("gp_borrar_cliente", {
      p_id: c.id,
    });
    if (error) throw error;
    if (!data || !data.ok) {
      const t = {
        deuda_pendiente:
          "Tiene deudas pendientes. Resuélvelas antes de borrar sus datos.",
        reservas_pagadas:
          "Tiene reservas futuras con cobros. Devuelve o elimina esas reservas antes.",
        no_encontrado: "No hay ninguna ficha de cliente con ese nombre.",
        sin_permiso: "No tienes permiso para hacerlo.",
      };
      return toast(t[data && data.error] || "No se pudo borrar", "err");
    }
    toast("Datos del cliente borrados");
    await cargarClientes();
    dibujarClientesAjustes();
    cargarReservasHoy();
    cargarDeudas();
  } catch (err) {
    toast("No se pudo borrar: " + (err.message || err), "err");
  } finally {
    setBusy(btn, false);
  }
}

$("cliBody").addEventListener("click", async (e) => {
  const btnCrear = e.target.closest("#btnCrearCliente");
  if (btnCrear) {
    await crearClienteDesdeAjustes(btnCrear.dataset.tel);
    return;
  }
  const b = e.target.closest("button[data-cli]");
  if (!b || b.disabled) return;
  const c = cliFiltrados[parseInt(b.dataset.i, 10)];
  if (!c) return;
  if (b.dataset.cli === "reset") cliResetearCodigo(c, b);
  else if (b.dataset.cli === "habilitar") cliHabilitarAcceso(c, b);
  else if (b.dataset.cli === "bloquear") cliBloquearCliente(c, b);
  else if (b.dataset.cli === "desbloquear") cliDesbloquearCliente(c, b);
  else if (b.dataset.cli === "borrar") cliBorrarDatos(c, b);
});
async function cargarBloqueosPersistentes() {
  const tb = $("bloqueosPersistBody");
  if (!tb) return;
  tb.innerHTML =
    '<tr><td colspan="6" class="tabla-empty">Cargando bloqueos…</td></tr>';
  try {
    const { data, error } = await supabaseClient.rpc("gp_listar_bloqueos");
    if (error) throw error;
    if (!data || !data.ok) {
      tb.innerHTML =
        '<tr><td colspan="6" class="tabla-empty" style="color:var(--red)">No tienes permiso para ver los bloqueos</td></tr>';
      return;
    }
    dibujarBloqueosPersistentes(data.bloqueos || []);
  } catch (err) {
    console.error(err);
    tb.innerHTML = `<tr><td colspan="6" class="tabla-empty" style="color:var(--red)">Error al cargar: ${esc(err.message || err)}</td></tr>`;
  }
}

function dibujarBloqueosPersistentes(lista) {
  const tb = $("bloqueosPersistBody");
  if (!tb) return;

  if (!lista.length) {
    tb.innerHTML =
      '<tr><td colspan="6" class="tabla-empty">No hay teléfonos bloqueados</td></tr>';
    return;
  }

  const fmtFecha = (v) => {
    if (!v) return "—";
    const d = new Date(v);
    return isNaN(d.getTime())
      ? "—"
      : d.toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" });
  };

  tb.innerHTML = lista
    .map((b) => {
      const sinFicha = !b.tiene_ficha;
      const fichaTxt = sinFicha
        ? '<br><span style="color:var(--orange-text);font-weight:800;font-size:10px"><i class="bi bi-person-x" aria-hidden="true"></i> SIN FICHA (RGPD)</span>'
        : b.cliente_nombre
          ? `<br><small style="color:var(--muted);font-weight:600">${esc(b.cliente_nombre)}</small>`
          : "";
      return `<tr>
<td><b>${esc(b.telefono_norm)}</b>${botonCopiarTel(b.telefono_norm)}${fichaTxt}</td>
<td>${esc(b.motivo || "—")}</td>
<td>${esc(b.bloqueado_por || "—")}</td>
<td>${esc(fechaCorta(b.bloqueado_at))}</td>
<td>${esc(fechaCorta(b.expira_at))}</td>
<td><button type="button" class="btn-add gray" data-bloqueo-tel="${esc(b.telefono_norm)}"><i class="bi bi-unlock" aria-hidden="true"></i>Desbloquear</button></td>
</tr>`;
    })
    .join("");
}

async function desbloquearDesdeLista(tel, btn) {
  if (
    !(await customConfirm(
      `¿Desbloquear el teléfono ${tel}?\n\nPodrá volver a hacer reservas con normalidad (si tiene ficha o si vuelve a crear una).`,
    ))
  )
    return;
  setBusy(btn, true, CLI_SPIN + "Desbloqueando...");
  try {
    const { data, error } = await supabaseClient.rpc("gp_desbloquear_cliente", {
      p_telefono: tel,
    });
    if (error) throw error;
    if (!data || !data.ok) {
      const t = {
        sin_permiso: "No tienes permiso para desbloquear clientes",
        telefono_invalido: "El teléfono no es válido",
      };
      return toast(t[data && data.error] || "No se pudo desbloquear", "err");
    }
    toast("Teléfono desbloqueado");
    await cargarBloqueosPersistentes();
    if (typeof dibujarClientesAjustes === "function") {
      await dibujarClientesAjustes();
    }
  } catch (err) {
    toast("No se pudo desbloquear: " + (err.message || err), "err");
  } finally {
    setBusy(btn, false);
  }
}

if ($("btnRefrescarBloqueos")) {
  $("btnRefrescarBloqueos").addEventListener(
    "click",
    cargarBloqueosPersistentes,
  );
}

if ($("bloqueosBody")) {
  $("bloqueosBody").addEventListener("click", async (e) => {
    const b = e.target.closest("button[data-bloqueo-tel]");
    if (!b || b.disabled) return;
    await desbloquearDesdeLista(b.dataset.bloqueoTel, b);
  });
}

// ==================== FIDELIZACIÓN: CANJE Y PREMIOS ====================
let fidPremiosCache = [];
let fidCuponActual = null;

const FID_TIPO_LABEL = {
  fisico: "Físico",
  descuento: "Descuento pista",
  descuento_pista: "Descuento pista",
  promo_3x2: "Promoción 3x2",
  rebote: "El rebote",
};

const FID_ESTADO_LABEL = {
  activo: "Activo",
  canjeado: "Canjeado",
  caducado: "Caducado",
};

function aplicarPermisosFidelizacion() {
  const soloJefa = typeof esJefa === "function" && esJefa();
  const btnGuardar = $("btnFidGuardarPremios");
  if (btnGuardar) btnGuardar.style.display = soloJefa ? "" : "none";
  const tbody = $("fidPremiosBody");
  if (tbody) {
    tbody.querySelectorAll("input").forEach((inp) => {
      inp.disabled = !soloJefa;
    });
  }
  const leyenda = $("fidPremiosLeyenda");
  if (leyenda) {
    leyenda.textContent = soloJefa
      ? "Las probabilidades de los premios activos deben sumar exactamente 100%. Puedes activar o desactivar premios y ajustar fechas (por ejemplo, la promo 3x2)."
      : "Vista de solo lectura. Solo la jefa puede modificar premios, probabilidades y fechas activas.";
  }
}

function fidTextoErrorPanel(err) {
  const mapa = {
    sin_permiso: "No tienes permiso para realizar esta acción.",
    codigo_vacio: "Introduce un código de cupón.",
    no_encontrado: "No existe ningún cupón con ese código.",
    ya_canjeado: "Este cupón ya fue canjeado.",
    caducado: "Este cupón está caducado y no se puede canjear.",
    no_canjeable: "Este cupón no se puede canjear.",
    datos_invalidos: "Datos de premios no válidos.",
    nombre_vacio: "Todos los premios deben tener un nombre.",
    probabilidad_invalida: "Cada probabilidad debe estar entre 0 y 100.",
    fechas_invalidas: "La fecha de fin no puede ser anterior a la de inicio.",
    suma_probabilidades:
      "La suma de probabilidades de los premios activos debe ser exactamente 100%.",
  };
  return (err && mapa[err.error]) || "Ha ocurrido un error.";
}

function fmtFechaHoraFid(iso) {
  if (!iso) return "—";
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return fechaCorta(iso) || "—";
    return d.toLocaleString("es-ES", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch (e) {
    return fechaCorta(iso) || "—";
  }
}

async function buscarCuponFid() {
  const input = $("fidCodigoBuscar");
  const cont = $("fidCupResult");
  const btn = $("btnFidBuscar");
  if (!input || !cont) return;
  const codigo = input.value.trim().toUpperCase();
  if (!codigo) {
    cont.innerHTML =
      '<div class="fid-cup-box err">Escribe un código de cupón para buscar.</div>';
    return;
  }
  setBusy(btn, true, CLI_SPIN + "Buscando...");
  cont.innerHTML = "";
  fidCuponActual = null;
  try {
    const { data, error } = await supabaseClient.rpc("gp_fid_buscar_cupon", {
      p_codigo: codigo,
    });
    if (error) throw error;
    if (!data || !data.ok || !data.cupon) {
      cont.innerHTML = `<div class="fid-cup-box err"><i class="bi bi-exclamation-circle" aria-hidden="true"></i> ${esc(fidTextoErrorPanel(data))}</div>`;
      return;
    }
    fidCuponActual = data.cupon;
    renderCuponFidPanel(data.cupon);
  } catch (e) {
    cont.innerHTML = `<div class="fid-cup-box err">Error al buscar el cupón: ${esc(e.message || e)}</div>`;
  } finally {
    setBusy(btn, false);
  }
}

function renderCuponFidPanel(c) {
  const cont = $("fidCupResult");
  if (!cont || !c) return;
  const estado = ["activo", "canjeado", "caducado"].includes(c.estado)
    ? c.estado
    : "caducado";
  const tipoTxt = FID_TIPO_LABEL[c.premio_tipo] || c.premio_tipo || "—";
  const estadoTxt = FID_ESTADO_LABEL[estado] || estado;
  const es3x2 = c.premio_tipo === "promo_3x2";

  cont.innerHTML = `<div class="fid-cup-box estado-${estado}">
    <div class="fid-cup-head">
      <div>
        <div class="fid-cup-code">${esc(c.codigo)}</div>
        <div class="fid-cup-premio">${esc(c.premio_nombre || "")}</div>
      </div>
      <span class="fid-panel-badge ${estado}">${esc(estadoTxt)}</span>
    </div>
    ${c.premio_descripcion ? `<p class="fid-cup-desc">${esc(c.premio_descripcion)}</p>` : ""}
    <div class="fid-cup-grid">
      <div><span>Cliente:</span> <b>${esc(c.cliente_nombre || "—")}</b></div>
      <div><span>Teléfono:</span> <b>${esc(c.telefono || "—")}</b></div>
      <div><span>Tipo:</span> <b>${esc(tipoTxt)}</b></div>
      <div><span>Emitido:</span> <b>${esc(fmtFechaHoraFid(c.emitido_at))}</b></div>
      <div><span>Caduca:</span> <b>${esc(fmtFechaHoraFid(c.caduca_at))}</b></div>
      ${
        c.canjeado_at
          ? `<div><span>Canjeado por:</span> <b>${esc(c.canjeado_por || "—")} (${esc(fmtFechaHoraFid(c.canjeado_at))})</b></div>`
          : ""
      }
      ${
        c.notas_canje
          ? `<div><span>Notas:</span> <b>${esc(c.notas_canje)}</b></div>`
          : ""
      }
    </div>
    ${
      es3x2 && estado === "activo"
        ? '<p class="fid-cup-warn"><i class="bi bi-exclamation-triangle" aria-hidden="true"></i> Promoción 3x2: verifica manualmente las 3 reservas en menos de 3 semanas (mín. 1/semana) y misma franja antes de marcarlo como canjeado.</p>'
        : ""
    }
    ${
      estado === "activo"
        ? `<div class="fid-canje-form">
             <input type="text" id="fidCanjeNotas" class="toolbar-input" maxlength="200" placeholder="Notas opcionales (ej. pista / turno / comprobación 3x2)" />
             <button type="button" class="btn-add" id="btnFidCanjear">
               <i class="bi bi-check2-all" aria-hidden="true"></i>Marcar como canjeado
             </button>
           </div>`
        : ""
    }
  </div>`;

  const btnCanjear = $("btnFidCanjear");
  if (btnCanjear) {
    btnCanjear.addEventListener("click", canjearCuponFid);
  }
}

async function canjearCuponFid() {
  if (!fidCuponActual || fidCuponActual.estado !== "activo") return;
  const notasEl = $("fidCanjeNotas");
  const notas = notasEl ? notasEl.value.trim() : "";
  const ok = await customConfirm(
    `¿Marcar el cupón ${fidCuponActual.codigo} (${fidCuponActual.premio_nombre}) de ${fidCuponActual.cliente_nombre} como CANJEADO?\n\nEsta acción no se puede deshacer.`,
    "Confirmar canje de cupón",
  );
  if (!ok) return;
  const btn = $("btnFidCanjear");
  setBusy(btn, true, CLI_SPIN + "Canjeando...");
  try {
    const { data, error } = await supabaseClient.rpc("gp_fid_canjear_cupon", {
      p_codigo: fidCuponActual.codigo,
      p_notas: notas || null,
    });
    if (error) throw error;
    if (!data || !data.ok) {
      let msg = fidTextoErrorPanel(data);
      if (data && data.error === "ya_canjeado" && data.canjeado_por) {
        msg += ` (${data.canjeado_por} · ${fmtFechaHoraFid(data.canjeado_at)})`;
      }
      toast(msg, "err", 6000);
      await buscarCuponFid();
      return;
    }
    toast("Cupón marcado como canjeado correctamente");
    await buscarCuponFid();
  } catch (e) {
    toast("Error al canjear: " + (e.message || e), "err");
  } finally {
    setBusy(btn, false);
  }
}

async function cargarPremiosFidAjustes() {
  const tbody = $("fidPremiosBody");
  if (!tbody) return;
  const msg = $("msgFidPremios");
  if (msg) {
    msg.innerText = "";
    msg.className = "msg-inline";
  }
  try {
    const { data, error } = await supabaseClient.rpc("gp_fid_listar_premios");
    if (error) throw error;
    if (!data || !data.ok) {
      tbody.innerHTML = `<tr><td colspan="7" class="tabla-empty" style="color:var(--red)">${esc(fidTextoErrorPanel(data))}</td></tr>`;
      return;
    }
    fidPremiosCache = Array.isArray(data.premios) ? data.premios : [];
    renderPremiosFidAjustes();
  } catch (e) {
    tbody.innerHTML = `<tr><td colspan="7" class="tabla-empty" style="color:var(--red)">Error al cargar premios: ${esc(e.message || e)}</td></tr>`;
  }
}

function renderPremiosFidAjustes() {
  const tbody = $("fidPremiosBody");
  if (!tbody) return;
  const soloJefa = typeof esJefa === "function" && esJefa();
  const dis = soloJefa ? "" : " disabled";

  if (!fidPremiosCache.length) {
    tbody.innerHTML =
      '<tr><td colspan="7" class="tabla-empty">No hay premios configurados en la base de datos.</td></tr>';
    actualizarSumaProbFid();
    return;
  }

  tbody.innerHTML = fidPremiosCache
    .map((p, i) => {
      const tipoTxt = FID_TIPO_LABEL[p.tipo] || p.tipo || "";
      const esRebote = p.tipo === "rebote";
      return `<tr data-premio-idx="${i}">
        <td class="fid-td-center">
          <input type="checkbox" class="fid-p-activo"${p.activo ? " checked" : ""}${dis} aria-label="Activar ${esc(p.nombre)}" />
        </td>
        <td>
          <input type="text" class="fid-p-nombre" value="${esc(p.nombre || "")}" maxlength="120" placeholder="Nombre ES"${dis} />
          <input type="text" class="fid-p-nombre-en" value="${esc(p.nombre_en || "")}" maxlength="120" placeholder="Name EN"${dis} />
        </td>
        <td><span class="fid-tipo-chip">${esc(tipoTxt)}</span></td>
        <td>
          <input type="number" class="fid-p-prob" value="${esc(p.probabilidad)}" min="0" max="100" step="0.01" inputmode="decimal"${dis} aria-label="Probabilidad de ${esc(p.nombre)}" />
        </td>
        <td>
          ${
            esRebote
              ? `<input type="number" class="fid-p-rebote" value="${esc(p.valor_rebote || 30)}" min="0" max="100" step="1" inputmode="numeric"${dis} aria-label="Puntos de rebote" />`
              : '<span style="color:var(--muted)">—</span>'
          }
        </td>
        <td><input type="date" class="fid-p-fini" value="${esc(p.fecha_inicio || "")}"${dis} aria-label="Fecha inicio de ${esc(p.nombre)}" /></td>
        <td><input type="date" class="fid-p-ffin" value="${esc(p.fecha_fin || "")}"${dis} aria-label="Fecha fin de ${esc(p.nombre)}" /></td>
      </tr>`;
    })
    .join("");

  aplicarPermisosFidelizacion();
  actualizarSumaProbFid();
}

function leerPremiosDesdeTablaFid() {
  const tbody = $("fidPremiosBody");
  if (!tbody) return [];
  return Array.from(tbody.querySelectorAll("tr[data-premio-idx]")).map((tr) => {
    const idx = Number(tr.dataset.premioIdx);
    const orig = fidPremiosCache[idx] || {};
    const reboteEl = tr.querySelector(".fid-p-rebote");
    return {
      id: orig.id,
      nombre: (tr.querySelector(".fid-p-nombre")?.value || "").trim(),
      nombre_en: (tr.querySelector(".fid-p-nombre-en")?.value || "").trim(),
      descripcion: orig.descripcion || "",
      descripcion_en: orig.descripcion_en || "",
      probabilidad: Number(tr.querySelector(".fid-p-prob")?.value),
      valor_rebote: reboteEl ? parseInt(reboteEl.value, 10) || 0 : orig.valor_rebote || 0,
      activo: !!tr.querySelector(".fid-p-activo")?.checked,
      fecha_inicio: tr.querySelector(".fid-p-fini")?.value || "",
      fecha_fin: tr.querySelector(".fid-p-ffin")?.value || "",
    };
  });
}

function actualizarSumaProbFid() {
  const badge = $("fidProbSuma");
  if (!badge) return 0;
  const rows = leerPremiosDesdeTablaFid();
  const suma = rows.reduce(
    (acc, r) =>
      r.activo && Number.isFinite(r.probabilidad) ? acc + r.probabilidad : acc,
    0,
  );
  const red = Math.round(suma * 100) / 100;
  const ok = Math.abs(red - 100) <= 0.01;
  badge.textContent = `Suma activos: ${red}%`;
  badge.className = "fid-sum-badge " + (ok ? "fid-sum-ok" : "fid-sum-err");
  return red;
}

async function guardarPremiosFidAjustes() {
  if (typeof esJefa !== "function" || !esJefa()) {
    return toast("Solo la jefa puede editar los premios.", "err");
  }
  const msg = $("msgFidPremios");
  const btn = $("btnFidGuardarPremios");
  const payload = leerPremiosDesdeTablaFid();
  const suma = actualizarSumaProbFid();

  if (Math.abs(suma - 100) > 0.01) {
    if (msg) {
      msg.className = "msg-inline msg-error";
      msg.innerText = `La suma de premios activos es ${suma}%. Debe sumar exactamente 100%.`;
    }
    return toast("Las probabilidades activas deben sumar 100%.", "warn");
  }

  for (const r of payload) {
    if (!r.nombre) {
      return toast("Todos los premios deben tener un nombre.", "warn");
    }
    if (!Number.isFinite(r.probabilidad) || r.probabilidad < 0 || r.probabilidad > 100) {
      return toast(`Probabilidad no válida en "${r.nombre}".`, "warn");
    }
    if (r.fecha_inicio && r.fecha_fin && r.fecha_fin < r.fecha_inicio) {
      return toast(`Fechas no válidas en "${r.nombre}".`, "warn");
    }
  }

  setBusy(btn, true, CLI_SPIN + "Guardando...");
  if (msg) {
    msg.innerText = "";
    msg.className = "msg-inline";
  }
  try {
    const { data, error } = await supabaseClient.rpc("gp_fid_guardar_premios", {
      p_premios: payload,
    });
    if (error) throw error;
    if (!data || !data.ok) {
      const txt = fidTextoErrorPanel(data);
      if (msg) {
        msg.className = "msg-inline msg-error";
        msg.innerText = txt;
      }
      toast(txt, "err");
      return;
    }
    toast("Configuración de premios guardada");
    if (msg) {
      msg.className = "msg-inline msg-ok";
      msg.innerText = "Guardado correctamente (suma: 100%).";
    }
    await cargarPremiosFidAjustes();
  } catch (e) {
    toast("No se pudieron guardar los premios: " + (e.message || e), "err");
  } finally {
    setBusy(btn, false);
  }
}

(function initFidPanel() {
  const btnBuscar = $("btnFidBuscar");
  if (btnBuscar) btnBuscar.addEventListener("click", buscarCuponFid);
  const inpBuscar = $("fidCodigoBuscar");
  if (inpBuscar) {
    inpBuscar.addEventListener("keydown", (e) => {
      if (e.key === "Enter") buscarCuponFid();
    });
  }
  const btnGuardar = $("btnFidGuardarPremios");
  if (btnGuardar) btnGuardar.addEventListener("click", guardarPremiosFidAjustes);
  const btnRec = $("btnFidRecargarPremios");
  if (btnRec) btnRec.addEventListener("click", cargarPremiosFidAjustes);
  const tbody = $("fidPremiosBody");
  if (tbody) {
    tbody.addEventListener("input", actualizarSumaProbFid);
    tbody.addEventListener("change", actualizarSumaProbFid);
  }
})();

