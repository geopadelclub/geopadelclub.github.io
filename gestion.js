/* © Geopadel · Todos los derechos reservados. Queda prohibida la reproducción total o parcial sin autorización. */
const LIMP_TAREAS = ["Estructura", "Césped", "Cristales"];
const LIMP_DIAS_AVISO = 14;
const MSG_FALTA_TABLA = (t) =>
  `No se pudo acceder a «${t}». Avisa al administrador.`;
const esErrorTabla = (err) =>
  /relation|does not exist|schema cache|could not find/i.test(
    String((err && err.message) || ""),
  );
const fmtFechaHora = (v) => {
  const d = new Date(v);
  return isNaN(d.getTime())
    ? "-"
    : d.toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" });
};
function ahoraLocalInput() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}
let deudas = [];
let _formDeudaInit = false;
function iniciarFormDeuda() {
  $("deudaFecha").value = fechaLocalISO();
  $("deudaHora").value = "";
}
enlazarBuscadorCliente($("deudaNombre"), $("deudaTelefono"));
async function cargarDeudas() {
  const tb = $("deudasBody");
  if (!tb || !supabaseClient) return;
  if (typeof filasEsqueleto === "function") {
    tb.innerHTML = filasEsqueleto(6, 4);
  }
  const { data, error } = await conReintento(() =>
    leerTodo(() =>
      supabaseClient
        .from("deudas")
        .select(
          "id, nombre, telefono, fecha, hora, importe, estado, resuelta_por, resuelta_at, anulada_por, anulada_at, creado_por",
        )
        .order("fecha", { ascending: false })
        .order("hora", { ascending: false })
        .order("id", { ascending: false }),
    ),
  );
  if (error) {
    console.error(error);
    tb.innerHTML = `<tr><td colspan="6" class="tabla-empty tabla-err">${esc(esErrorTabla(error) ? MSG_FALTA_TABLA("deudas") : "Error al cargar deudas: " + error.message)}</td></tr>`;
    return;
  }
  deudas = data || [];
  const pendientes = deudas.filter((d) => d.estado === "Pendiente");
  const total = redondear2(
    pendientes.reduce((s, d) => s + (Number(d.importe) || 0), 0),
  );
  $("deudaTotal").innerText = eur(total);
  dibujarDeudas();
}
function dibujarDeudas() {
  const tb = $("deudasBody");
  if (!tb) return;
  const filtro = $("deudaFiltro")?.value || "Pendiente";
  const q = ($("deudaBuscar")?.value || "").toLowerCase().trim();
  const lista = deudas.filter((d) => {
    if (filtro === "Pendiente" && d.estado !== "Pendiente") return false;
    if (filtro === "Resuelta" && d.estado !== "Resuelta") return false;
    if (filtro === "Anulada" && d.estado !== "Anulada") return false;
    return (
      !q ||
      String(d.nombre).toLowerCase().includes(q) ||
      String(d.telefono || "")
        .toLowerCase()
        .includes(q)
    );
  });
  if (!lista.length) {
    tb.innerHTML =
      '<tr><td colspan="6" class="tabla-empty">No hay deudas en esta lista</td></tr>';
    return;
  }
  tb.innerHTML = lista
    .map((d) => {
      const res = d.estado === "Resuelta";
      const anu = d.estado === "Anulada";
      const tel = d.telefono
        ? `<a href="tel:${esc(d.telefono)}" style="color:var(--blue);font-weight:700">${esc(d.telefono)}</a>${botonCopiarTel(d.telefono)}`
        : "—";
      const hora = String(d.hora || "").slice(0, 5);
      let estado = "";
      if (res) {
        estado = `<span class="badge-deuda ok"><i class="bi bi-check-lg" aria-hidden="true"></i>Resuelta</span>${d.resuelta_por ? `<small style="display:block;color:var(--muted);font-weight:600;margin-top:3px">${esc(d.resuelta_por)} · ${esc(fmtFechaHora(d.resuelta_at))}</small>` : ""}`;
      } else if (anu) {
        estado = `<span class="badge-deuda anu"><i class="bi bi-x-lg" aria-hidden="true"></i>Anulada</span>${d.anulada_por ? `<small style="display:block;color:var(--muted);font-weight:600;margin-top:3px">${esc(d.anulada_por)} · ${esc(fmtFechaHora(d.anulada_at))}</small>` : ""}`;
      } else {
        estado =
          '<span class="badge-deuda pend"><i class="bi bi-clock" aria-hidden="true"></i>Pendiente</span>';
      }
      let acciones = "";
      if (res || anu) {
        acciones = `<button type="button" class="btn-add gray" data-act="reabrir" data-id="${esc(d.id)}"><i class="bi bi-arrow-counterclockwise" aria-hidden="true"></i>Reabrir</button>`;
      } else {
        acciones =
          `<button type="button" class="btn-add" data-act="resolver" data-id="${esc(d.id)}"><i class="bi bi-check2-all" aria-hidden="true"></i>Resolver</button>` +
          `<button type="button" class="btn-add danger" data-act="eliminar" data-id="${esc(d.id)}"><i class="bi bi-x-lg" aria-hidden="true"></i>Anular</button>`;
      }
      return `<tr class="${res ? "deuda-resuelta" : ""}${anu ? " deuda-anulada" : ""}">
<td data-label="Nombre"><b>${esc(d.nombre)}</b></td>
<td data-label="Teléfono">${tel}</td>
<td data-label="Día y hora">${esc(fechaCorta(d.fecha))}${hora ? " · " + esc(hora) : ""}</td>
<td data-label="Debe"><b>${eur(d.importe)}</b></td>
<td data-label="Estado">${estado}</td>
<td data-label="Acciones" class="esc-acciones">${acciones}</td>
</tr>`;
    })
    .join("");
}
async function anadirDeuda(e) {
  e.preventDefault();
  const msg = $("msgDeuda"),
    btn = $("btnAddDeuda");
  const err = (t) => {
    msg.style.color = "var(--red)";
    msg.innerText = t;
  };
  const nombre = $("deudaNombre").value.trim();
  const telefono = normalizarTelefono($("deudaTelefono").value);
  const fecha = $("deudaFecha").value;
  const hora = $("deudaHora").value;
  const importe = parseFloat($("deudaImporte").value);
  if (!nombre) return err("Escribe el nombre");
  if (
    $("deudaTelefono").value.trim() &&
    !telefonoValido($("deudaTelefono").value)
  )
    return err("El teléfono no parece válido (mínimo 9 cifras)");
  if (!fecha || !hora) return err("Indica el día y la hora");
  if (isNaN(importe) || importe <= 0)
    return err("Indica el dinero que debe (mayor que 0)");
  setBusy(
    btn,
    true,
    '<i class="bi bi-arrow-repeat bi-spin" aria-hidden="true"></i>Guardando...',
  );
  try {
    const { error } = await supabaseClient.from("deudas").insert({
      nombre,
      telefono: telefono || null,
      fecha,
      hora,
      importe: redondear2(importe),
      estado: "Pendiente",
      creado_por: nombreUsuario(),
    });
    if (error) throw error;
    $("formDeuda").reset();
    iniciarFormDeuda();
    msg.style.color = "var(--green)";
    msg.innerText = "Deuda añadida";
    setTimeout(() => {
      if (msg.innerText === "Deuda añadida") msg.innerText = "";
    }, 3000);
    cargarDeudas();
  } catch (ex) {
    console.error(ex);
    err(
      esErrorTabla(ex)
        ? MSG_FALTA_TABLA("deudas")
        : "No se pudo guardar: " + (ex.message || ex),
    );
  } finally {
    setBusy(btn, false);
  }
}
async function cambiarEstadoDeuda(id, resolver) {
  const d = deudas.find((x) => String(x.id) === String(id));
  if (!d) return;
  const msg = resolver
    ? `¿Marcar como resuelta la deuda de ${d.nombre} (${eur(d.importe)})?`
    : `¿Volver a poner como pendiente la deuda de ${d.nombre} (${eur(d.importe)})?`;
  if (!(await customConfirm(msg))) return;
  const upd = resolver
    ? {
        estado: "Resuelta",
        resuelta_por: nombreUsuario(),
        resuelta_at: new Date().toISOString(),
        anulada_por: null,
        anulada_at: null,
      }
    : {
        estado: "Pendiente",
        resuelta_por: null,
        resuelta_at: null,
        anulada_por: null,
        anulada_at: null,
      };
  const { error } = await supabaseClient
    .from("deudas")
    .update(upd)
    .eq("id", id);
  if (error)
    return toast("No se pudo actualizar la deuda: " + error.message, "err");
  toast(resolver ? "Deuda resuelta" : "Deuda reabierta");
  cargarDeudas();
}
async function eliminarDeuda(id) {
  const d = deudas.find((x) => String(x.id) === String(id));
  if (!d) return;
  if (
    !(await customConfirm(
      `¿Anular la deuda de ${d.nombre} (${eur(d.importe)})?\n\nSe conservará en el histórico como "Anulada" pero no contará en el total pendiente. Puedes reabrirla después con el botón "Reabrir".`,
    ))
  )
    return;
  const empleado = nombreUsuario();
  const { data, error } = await supabaseClient.rpc("anular_deuda", {
    p_deuda_id: id,
    p_empleado: empleado,
  });
  if (error || (data && !data.ok)) {
    const t = {
      sin_permiso: "No tienes permiso para anular deudas",
      no_encontrada_o_ya_resuelta: "La deuda ya está anulada o no existe",
    };
    return toast(
      (data && data.error && t[data.error]) ||
        "No se pudo anular la deuda: " +
          (error?.message || data?.error || "error desconocido"),
      "err",
    );
  }
  toast("Deuda anulada");
  cargarDeudas();
}
let limpiezas = [],
  limpUltimas = [];
async function iniciarFormLimpieza() {
  const cont = $("limpPistas"),
    tar = $("limpTareas");
  cont.innerHTML = listaPistas
    .map(
      (p) =>
        `<label class="pistas-checkbox-item"><input type="checkbox" name="chkLimpPista" value="${esc(p)}"><span>${esc(p)}</span></label>`,
    )
    .join("");
  tar.innerHTML = LIMP_TAREAS.map(
    (t) =>
      `<label class="pistas-checkbox-item"><input type="checkbox" name="chkLimpTarea" value="${esc(t)}"><span>${esc(t)}</span></label>`,
  ).join("");
  $("limpEmpleado").value = usuarioSesion ? usuarioSesion.nombre : "";
  $("limpFecha").value = ahoraLocalInput();
  try {
    const { data } = await supabaseClient
      .from("usuarios")
      .select("nombre")
      .eq("estado", "Activo")
      .order("nombre");
    const dl = $("dlTrabajadores");
    dl.innerHTML = "";
    (data || []).forEach((u) => {
      if (u.nombre) dl.appendChild(new Option("", u.nombre));
    });
  } catch (e) {}
}
function limpiezaSeleccionarPistas(on) {
  document.querySelectorAll('input[name="chkLimpPista"]').forEach((c) => {
    c.checked = on;
  });
}
function ultimasLimpiezas() {
  const mapa = {};
  limpUltimas.forEach((l) => {
    const k = l.pista + "|" + l.tarea;
    if (!mapa[k] || new Date(l.fecha_hora) > new Date(mapa[k].fecha_hora))
      mapa[k] = l;
  });
  return mapa;
}
function diasDesde(v) {
  return Math.floor((Date.now() - new Date(v).getTime()) / 86400000);
}
function limpiezasVencidas() {
  const ult = ultimasLimpiezas(),
    lim = LIMP_DIAS_AVISO * 86400000,
    venc = [];
  listaPistas.forEach((p) => {
    const items = [];
    LIMP_TAREAS.forEach((t) => {
      const l = ult[p + "|" + t];
      if (!l) items.push({ tarea: t, sin: true });
      else if (Date.now() - new Date(l.fecha_hora).getTime() > lim)
        items.push({ tarea: t, dias: diasDesde(l.fecha_hora) });
    });
    if (items.length) venc.push({ pista: p, items });
  });
  return venc;
}
const textoVencido = (it) =>
  it.sin ? `${it.tarea}: sin registro` : `${it.tarea}: hace ${it.dias} días`;
async function cargarLimpiezas(mostrarAviso) {
  const tbE = $("limpEstadoBody"),
    tbH = $("limpHistBody");
  if (!tbE || !supabaseClient) return false;
  if (typeof filasEsqueleto === "function") {
    tbE.innerHTML = filasEsqueleto(4, 3);
    if (tbH) tbH.innerHTML = filasEsqueleto(5, 3);
  }
  const { data, error } = await supabaseClient
    .from("limpiezas")
    .select("id, pista, tarea, empleado, fecha_hora")
    .order("fecha_hora", { ascending: false })
    .limit(40);
  if (error) {
    console.error(error);
    const m = esErrorTabla(error)
      ? MSG_FALTA_TABLA("limpiezas")
      : "Error al cargar limpiezas: " + error.message;
    tbE.innerHTML = `<tr><td colspan="4" class="tabla-empty tabla-err">${esc(m)}</td></tr>`;
    tbH.innerHTML = '<tr><td colspan="5" class="tabla-empty">—</td></tr>';
    return false;
  }
  limpiezas = data || [];
  const u = await supabaseClient.from("limpiezas_ultimas").select("*");
  if (!u.error) limpUltimas = u.data || [];
  else {
    const t = await leerTodo(() =>
      supabaseClient
        .from("limpiezas")
        .select("*")
        .order("fecha_hora", { ascending: false })
        .order("id", { ascending: false }),
    );
    limpUltimas = t.data || limpiezas;
  }
  dibujarLimpieza();
  if (mostrarAviso) mostrarAvisoLimpieza();
  return true;
}
function dibujarLimpieza() {
  const ult = ultimasLimpiezas(),
    lim = LIMP_DIAS_AVISO * 86400000;
  $("limpEstadoBody").innerHTML = listaPistas
    .map((p) => {
      const celdas = LIMP_TAREAS.map((t) => {
        const l = ult[p + "|" + t];
        if (!l)
          return '<td class="limp-cell"><span class="limp-ko">Sin registro</span></td>';
        const venc = Date.now() - new Date(l.fecha_hora).getTime() > lim;
        return `<td class="limp-cell"><span class="${venc ? "limp-ko" : "limp-ok"}">${esc(fechaCorta(fechaLocalISO(new Date(l.fecha_hora))))}</span><small>hace ${diasDesde(l.fecha_hora)} d · ${esc(l.empleado)}</small></td>`;
      }).join("");
      return `<tr><td><b>${esc(p)}</b></td>${celdas}</tr>`;
    })
    .join("");
  const hist = limpiezas.slice(0, 40);
  $("limpHistBody").innerHTML = hist.length
    ? hist
        .map(
          (l) => `<tr>
<td data-label="Cuándo">${esc(fmtFechaHora(l.fecha_hora))}</td><td data-label="Pista"><b>${esc(l.pista)}</b></td><td data-label="Qué">${esc(l.tarea)}</td><td data-label="Trabajador">${esc(l.empleado)}</td>
<td data-label="Acciones"><button type="button" class="btn-del-prod" data-id="${esc(l.id)}" aria-label="Eliminar registro"><i class="bi bi-trash3" aria-hidden="true"></i></button></td></tr>`,
        )
        .join("")
    : '<tr><td colspan="5" class="tabla-empty">Aún no hay limpiezas registradas</td></tr>';
  const venc = limpiezasVencidas(),
    banner = $("avisoLimpiezaBanner");
  const nVenc = venc.reduce((s, v) => s + v.items.length, 0);
  if (venc.length) {
    banner.innerHTML = `<i class="bi bi-exclamation-circle" aria-hidden="true"></i>${nVenc} ${nVenc === 1 ? "limpieza pendiente" : "limpiezas pendientes"} en ${venc.length} ${venc.length === 1 ? "pista" : "pistas"} (más de 2 semanas o sin registro). Revisa la tabla en rojo.`;
    banner.hidden = false;
  } else banner.hidden = true;
}
function mostrarAvisoLimpieza() {
  cargarModalAvisoLimpieza();
  const venc = limpiezasVencidas();
  if (!venc.length) return;
  $("avisoLimpCuerpo").innerHTML =
    `<p style="font-weight:700;color:var(--text)">Estas pistas llevan más de 2 semanas sin limpiarse (o no tienen registro):</p><ul class="aviso-lista">${venc.map((v) => `<li>${esc(v.pista)}<small>${esc(v.items.map(textoVencido).join(" · "))}</small></li>`).join("")}</ul>`;
  abrirOverlay("modalAvisoLimpieza");
}
function cerrarAvisoLimpieza() {
  cerrarOverlay("modalAvisoLimpieza");
}
async function entrarPestanaLimpieza() {
  if (!$("limpPistas").children.length) await iniciarFormLimpieza();
  $("limpFecha").value = ahoraLocalInput();
  if (!$("limpEmpleado").value && usuarioSesion)
    $("limpEmpleado").value = usuarioSesion.nombre;
  await cargarLimpiezas(true);
}
async function registrarLimpieza(e) {
  e.preventDefault();
  const msg = $("msgLimpieza"),
    btn = $("btnLimpieza");
  const err = (t) => {
    msg.style.color = "var(--red)";
    msg.innerText = t;
  };
  const pistas = Array.from(
    document.querySelectorAll('input[name="chkLimpPista"]:checked'),
  ).map((c) => c.value);
  const tareas = Array.from(
    document.querySelectorAll('input[name="chkLimpTarea"]:checked'),
  ).map((c) => c.value);
  const empleado = $("limpEmpleado").value.trim();
  const cuando = new Date($("limpFecha").value);
  if (!pistas.length) return err("Selecciona al menos una pista");
  if (!tareas.length) return err("Selecciona qué se ha limpiado");
  if (!empleado) return err("Indica quién lo ha limpiado");
  if (isNaN(cuando.getTime())) return err("Indica cuándo se ha limpiado");
  if (cuando.getTime() > Date.now() + 5 * 60000)
    return err("La fecha no puede estar en el futuro");
  const iso = cuando.toISOString();
  const filas = [];
  pistas.forEach((p) =>
    tareas.forEach((t) =>
      filas.push({ pista: p, tarea: t, empleado, fecha_hora: iso }),
    ),
  );
  setBusy(
    btn,
    true,
    '<i class="bi bi-arrow-repeat bi-spin" aria-hidden="true"></i>Guardando...',
  );
  try {
    const { error } = await supabaseClient.from("limpiezas").insert(filas);
    if (error) throw error;
    document
      .querySelectorAll(
        'input[name="chkLimpPista"], input[name="chkLimpTarea"]',
      )
      .forEach((c) => {
        c.checked = false;
      });
    msg.style.color = "var(--green)";
    msg.innerText = `Limpieza registrada (${pistas.length} ${pistas.length === 1 ? "pista" : "pistas"})`;
    setTimeout(() => {
      if (msg.innerText.startsWith("Limpieza registrada")) msg.innerText = "";
    }, 4000);
    await cargarLimpiezas(false);
  } catch (ex) {
    console.error(ex);
    err(
      esErrorTabla(ex)
        ? MSG_FALTA_TABLA("limpiezas")
        : "No se pudo guardar: " + (ex.message || ex),
    );
  } finally {
    setBusy(btn, false);
  }
}
async function eliminarLimpieza(id) {
  if (!(await customConfirm("¿Eliminar este registro de limpieza?"))) return;
  const { error } = await supabaseClient
    .from("limpiezas")
    .delete()
    .eq("id", id);
  if (error) return toast("No se pudo eliminar: " + error.message, "err");
  toast("Registro eliminado");
  cargarLimpiezas(false);
}
$("deudaFiltro")?.addEventListener("change", dibujarDeudas);
$("deudaBuscar")?.addEventListener("input", debounce(dibujarDeudas, 300));
$("formDeuda").addEventListener("submit", anadirDeuda);
$("deudasBody").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-act]");
  if (!b) return;
  if (b.dataset.act === "eliminar") eliminarDeuda(b.dataset.id);
  else cambiarEstadoDeuda(b.dataset.id, b.dataset.act === "resolver");
});
$("formLimpieza").addEventListener("submit", registrarLimpieza);
$("limpHistBody").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-id]");
  if (b) eliminarLimpieza(b.dataset.id);
});
