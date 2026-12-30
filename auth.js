/* © Geopadel · Todos los derechos reservados. Queda prohibida la reproducción total o parcial sin autorización. */
let supabaseClient = null,
  _sbLoadPromise = null,
  _authListenerRegistrado = !1;
function _cargarScriptSupabase() {
  if (_sbLoadPromise) return _sbLoadPromise;
  _sbLoadPromise = new Promise((e, t) => {
    if (window.supabase && window.supabase.createClient) return e();
    const n = document.createElement("script");
    n.src = "assets/supabase.min.js";
    n.async = !0;
    n.onload = e;
    n.onerror = () => t(new Error("No se pudo cargar la librería de Supabase"));
    document.head.appendChild(n);
  });
  return _sbLoadPromise;
}
function _registrarAuthListener() {
  if (_authListenerRegistrado || !supabaseClient) return;
  _authListenerRegistrado = !0;
  supabaseClient.auth.onAuthStateChange((e) => {
    e === "SIGNED_OUT" &&
      usuarioSesion &&
      ((usuarioSesion = null), mostrarLogin());
  });
}
async function inicializarSupabase() {
  if (supabaseClient) return supabaseClient;
  await _cargarScriptSupabase();
  supabaseClient = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_ANON_KEY,
    {
      auth: {
        storage: window.storage,
        persistSession: !0,
        autoRefreshToken: !0,
      },
    },
  );
  _registrarAuthListener();
  return supabaseClient;
}
const CLAVE_LOGIN_ATTEMPTS = "gp-login-attempts";
const LOGIN_FAILS_MAX = 5;
const LOGIN_BLOQUEO_MS = 30 * 1000;
const LOGIN_RESET_MS = 15 * 60 * 1000;
let intentosFallidos = 0,
  bloqueoHasta = 0,
  tsLoginId = null,
  tsLoginToken = "";
function cargarIntentosLogin() {
  try {
    const raw = storage.getItem(CLAVE_LOGIN_ATTEMPTS);
    if (!raw) return;
    const o = JSON.parse(raw);
    if (!o || typeof o !== "object") return;
    const ahora = Date.now();
    const ultimo = Number(o.last) || 0;
    if (ultimo && ahora - ultimo > LOGIN_RESET_MS) {
      storage.removeItem(CLAVE_LOGIN_ATTEMPTS);
      return;
    }
    intentosFallidos = Number(o.fails) || 0;
    bloqueoHasta = Number(o.until) || 0;
    if (bloqueoHasta && bloqueoHasta <= ahora) bloqueoHasta = 0;
  } catch (e) {}
}
function guardarIntentosLogin() {
  try {
    if (bloqueoHasta && Date.now() >= bloqueoHasta) bloqueoHasta = 0;
    if (intentosFallidos === 0 && bloqueoHasta === 0) {
      storage.removeItem(CLAVE_LOGIN_ATTEMPTS);
      return;
    }
    storage.setItem(
      CLAVE_LOGIN_ATTEMPTS,
      JSON.stringify({
        fails: intentosFallidos,
        until: bloqueoHasta,
        last: Date.now(),
      }),
    );
  } catch (e) {}
}
function _mostrarErrorTurnstile(texto) {
  const msgEl = $("msgLogin");
  if (msgEl) {
    msgEl.className = "msg-error";
    msgEl.innerText = texto;
  }
}

let tsLoginInteractive = false,
  tsLoginErrored = false;

function _setTurnstileLoginHint(texto) {
  const slot = $("cfLogin");
  if (slot) slot.classList.toggle("is-interactive", !!texto);
  const hint = $("cfLoginHint");
  if (!hint) return;
  hint.textContent = texto || "";
  hint.hidden = !texto;
}

function iniciarTurnstileLogin() {
  if (!TURNSTILE_SITEKEY || tsLoginId !== null) return;
  const e = $("cfLogin");
  if (!e) return;
  const t = () => {
    if (tsLoginId !== null || !window.turnstile) return;
    try {
      tsLoginInteractive = false;
      tsLoginErrored = false;
      tsLoginId = window.turnstile.render("#cfLogin", {
        sitekey: TURNSTILE_SITEKEY,
        appearance: "interaction-only",
        callback: (token) => {
          tsLoginToken = token;
          tsLoginInteractive = false;
          tsLoginErrored = false;
          _setTurnstileLoginHint("");
        },
        "before-interactive-callback": () => {
          tsLoginInteractive = true;
          _setTurnstileLoginHint(
            "Completa la verificación rápida para continuar.",
          );
        },
        "after-interactive-callback": () => {
          tsLoginInteractive = false;
          _setTurnstileLoginHint("");
        },
        "expired-callback": () => {
          tsLoginToken = "";
          tsLoginInteractive = false;
          _setTurnstileLoginHint("");
        },
        "error-callback": () => {
          tsLoginToken = "";
          tsLoginInteractive = false;
          tsLoginErrored = true;
          _setTurnstileLoginHint("");
        },
      });
    } catch (err) {
      console.error("Error al renderizar Turnstile:", err);
      tsLoginErrored = true;
      _mostrarErrorTurnstile(
        "No se pudo cargar la verificación anti-spam. Recarga la página o usa otro navegador.",
      );
    }
  };
  if (window.turnstile) {
    t();
    return;
  }
  const n = document.createElement("script");
  n.src =
    "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
  n.async = true;
  n.onload = t;
  n.onerror = () => {
    tsLoginErrored = true;
    _mostrarErrorTurnstile(
      "No se pudo cargar la verificación anti-spam. Revisa tu conexión o prueba con otro navegador.",
    );
  };
  document.head.appendChild(n);
  setTimeout(() => {
    if (tsLoginId === null && !window.turnstile) {
      tsLoginErrored = true;
      _mostrarErrorTurnstile(
        "La verificación anti-spam está tardando demasiado. Recarga la página.",
      );
    }
  }, 15000);
}
function reiniciarTurnstileLogin() {
  tsLoginToken = "";
  tsLoginInteractive = false;
  tsLoginErrored = false;
  _setTurnstileLoginHint("");
  if (window.turnstile && tsLoginId !== null)
    try {
      window.turnstile.reset(tsLoginId);
    } catch (e) {}
}
function esperarTokenTurnstileLogin(timeoutMs = 15000) {
  if (tsLoginToken) return Promise.resolve(tsLoginToken);
  iniciarTurnstileLogin();
  return new Promise((resolve) => {
    let elapsed = 0;
    const inicio = Date.now();
    const iv = setInterval(() => {
      if (tsLoginToken) {
        clearInterval(iv);
        resolve(tsLoginToken);
        return;
      }
      if (tsLoginErrored) {
        clearInterval(iv);
        resolve("");
        return;
      }
      if (!tsLoginInteractive) elapsed += 150;
      if (elapsed > timeoutMs || Date.now() - inicio > 120000) {
        clearInterval(iv);
        resolve("");
      }
    }, 150);
  });
}
async function cargarPerfil(e) {
  if (!supabaseClient) return { perfil: null, error: new Error("Sin cliente") };
  const { data: t, error: n } = await supabaseClient
    .from("usuarios")
    .select("id,usuario,nombre,rol")
    .eq("auth_id", e.id)
    .eq("estado", "Activo")
    .maybeSingle();
  if (n) return { perfil: null, error: n };
  if (!t) return { perfil: null, error: null };
  return {
    perfil: { id: t.id, user: t.usuario, nombre: t.nombre, rol: t.rol },
    error: null,
  };
}
async function comprobarSesion() {
  const ov = document.getElementById("loadingOverlay");

  let e = false;
  try {
    e = !!localStorage.getItem(CLAVE_SESION_INI);
  } catch (err) {}

  if (!e) {
    mostrarLogin();
    if (ov) {
      ov.style.opacity = "0";
      setTimeout(() => ov.remove(), 200);
    }
    return;
  }

  try {
    await inicializarSupabase();
  } catch (err) {
    console.error(err);
    mostrarLogin();
    if (ov) {
      ov.style.opacity = "0";
      setTimeout(() => ov.remove(), 200);
    }
    return;
  }

  try {
    const { data: t } = await supabaseClient.auth.getSession();
    if (t && t.session) {
      if (sesionCaducada()) {
        await supabaseClient.auth.signOut();
        try {
          storage.removeItem(CLAVE_SESION_INI);
          storage.removeItem(CLAVE_ULT_ACT);
        } catch (err) {}
        mostrarLogin();
        if (ov) {
          ov.style.opacity = "0";
          setTimeout(() => ov.remove(), 200);
        }
        toast("La sesión ha caducado. Vuelve a entrar.", "warn");
        return;
      }

      const { perfil: n, error: errPerfil } = await cargarPerfil(t.session.user);
      if (n) {
        usuarioSesion = n;
        if (!storage.getItem(CLAVE_SESION_INI)) marcarInicioSesion();

        mostrarPanelAdmin()
          .catch((err) => {
            console.error(err);
            toast("Error al cargar el panel. Recarga la página.", "err");
          })
          .finally(() => {
            if (ov) {
              ov.style.opacity = "0";
              setTimeout(() => ov.remove(), 200);
            }
          });
        return;
      }
      if (errPerfil) {
        console.error("Error de red cargando perfil:", errPerfil);
        toast("Sin conexión al verificar la sesión. Recarga cuando vuelva internet.", "warn");
        mostrarLogin();
        if (ov) {
          ov.style.opacity = "0";
          setTimeout(() => ov.remove(), 200);
        }
        return;
      }
      await supabaseClient.auth.signOut();
      try {
        storage.removeItem(CLAVE_SESION_INI);
        storage.removeItem(CLAVE_ULT_ACT);
      } catch (err) {}
    } else {
      try {
        storage.removeItem(CLAVE_SESION_INI);
        storage.removeItem(CLAVE_ULT_ACT);
      } catch (err) {}
    }
  } catch (err) {
    console.error("Error al comprobar sesión:", err);
  }

  mostrarLogin();
  if (ov) {
    ov.style.opacity = "0";
    setTimeout(() => ov.remove(), 200);
  }
}
async function cerrarSesion() {
  detenerVigilanciaSesion();
  if (typeof detenerRecordatorioFichaje === "function")
    detenerRecordatorioFichaje();
  if (canalRealtime && supabaseClient) {
    supabaseClient.removeChannel(canalRealtime);
    canalRealtime = null;
  }
  if (supabaseClient) await supabaseClient.auth.signOut();
  try {
    storage.removeItem(CLAVE_SESION_INI);
    storage.removeItem(CLAVE_ULT_ACT);
  } catch (e) {}
  usuarioSesion = null;
  $("password").value = "";
  $("msgLogin").innerText = "";
  cambiarPestana("reservas");
  mostrarLogin();
}
function mostrarLogin() {
  $("loginView").style.display = "flex";
  $("adminView").hidden = true;
  iniciarTurnstileLogin();
  reiniciarTurnstileLogin();
}
async function mostrarPanelAdmin() {
  if (!supabaseClient) {
    mostrarLogin();
    $("msgLogin").className = "msg-error";
    $("msgLogin").innerText =
      "No se pudo cargar la librería de base de datos. Revisa tu conexión y recarga.";
    return;
  }
  $("loginView").style.display = "none";
  $("adminView").hidden = false;
  $("nombreEmpleado").innerText = usuarioSesion.nombre;
  $("rolEmpleado").innerText = usuarioSesion.rol || "Trabajador";
  inicializarFechaHoy();
  aplicarPermisosRol();
  if (typeof aplicarPermisosCopia === "function") aplicarPermisosCopia();
  if (typeof aplicarPermisosFichajes === "function") aplicarPermisosFichajes();
  if (typeof aplicarPermisosFacConfig === "function")
    aplicarPermisosFacConfig();
  renderSelectorMesas();
  iniciarSuscripcionRealtime();
  iniciarVigilanciaSesion();
  const bNotif = document.getElementById("btnNotif");
  if (
    bNotif &&
    "Notification" in window &&
    Notification.permission === "granted"
  )
    bNotif.style.display = "none";
  if (!esJefa()) cargarMisFichajes();
  if (typeof iniciarRecordatorioFichaje === "function")
    iniciarRecordatorioFichaje();
  await cargarDatosGlobales();
  if (typeof entrarResumen === "function") await entrarResumen();
  if (!esEntrenador() && typeof cargarTurnos === "function") cargarTurnos(!0);
}

function aplicarPermisosRol() {
  const todosNavTabs = document.querySelectorAll(".nav-tab");
  const cardEspera = $("cardListaEspera");
  const cardBloqueos = $("cardBloqueos");
  const btnImprimir = $("btnImprimir");
  const subnavCaja = $("subnav-caja");
  const subnavFiscal = $("subnav-ajustes-fiscal");
  const cardCatalogo = $("cardCatalogo");
  const btnTar = $("btnGuardarTarifas");
  const tarifaIds = [
    "tarSemMan60",
    "tarSemMan",
    "tarSemMan120",
    "tarSemTar60",
    "tarSemTar",
    "tarSemTar120",
    "tarFinde60",
    "tarFinde",
    "tarFinde120",
    "tarEntreno60",
  ];

  if (esEntrenador()) {
    todosNavTabs.forEach((btn) => {
      btn.style.display = btn.dataset.tab !== "reservas" ? "none" : "";
    });
    if (cardEspera) cardEspera.style.display = "none";
    if (cardBloqueos) cardBloqueos.style.display = "none";
    if (btnImprimir) btnImprimir.style.display = "none";
    if (subnavCaja) subnavCaja.style.display = "";
    if (subnavFiscal) subnavFiscal.hidden = true;
    if (cardCatalogo) cardCatalogo.style.display = "";
    if (btnTar) btnTar.style.display = "";
    tarifaIds.forEach((id) => {
      const el = $(id);
      if (el) el.disabled = false;
    });
    cambiarPestana("reservas");
    return;
  }

  if (esTrabajador()) {
    todosNavTabs.forEach((btn) => (btn.style.display = ""));
    if (cardEspera) cardEspera.style.display = "";
    if (cardBloqueos) cardBloqueos.style.display = "";
    if (btnImprimir) btnImprimir.style.display = "";
    if (subnavCaja) subnavCaja.style.display = "none";
    if (subnavFiscal) subnavFiscal.hidden = true;
    if (cardCatalogo) cardCatalogo.style.display = "none";
    if (btnTar) btnTar.style.display = "none";
    tarifaIds.forEach((id) => {
      const el = $(id);
      if (el) el.disabled = true;
    });
    if (typeof aplicarPermisosFidelizacion === "function")
      aplicarPermisosFidelizacion();
    return;
  }

  todosNavTabs.forEach((btn) => (btn.style.display = ""));
  if (cardEspera) cardEspera.style.display = "";
  if (cardBloqueos) cardBloqueos.style.display = "";
  if (btnImprimir) btnImprimir.style.display = "";
  if (subnavCaja) subnavCaja.style.display = "";
  if (subnavFiscal) subnavFiscal.hidden = false;
  if (cardCatalogo) cardCatalogo.style.display = "";
  if (btnTar) btnTar.style.display = "";
  tarifaIds.forEach((id) => {
    const el = $(id);
    if (el) el.disabled = false;
  });
  if (typeof aplicarPermisosFidelizacion === "function")
    aplicarPermisosFidelizacion();
}
let loginEnCurso = !1;
$("loginForm").addEventListener("submit", async function (e) {
  e.preventDefault();
  if (loginEnCurso) return;
  const t = $("msgLogin"),
    n = $("btnEntrar");
  if (Date.now() < bloqueoHasta) {
    t.className = "msg-error";
    t.innerText = `Demasiados intentos. Espera ${Math.ceil((bloqueoHasta - Date.now()) / 1e3)} s.`;
    return;
  }
  const r = $("usuario").value.trim().toLowerCase().replace(/\s+/g, ""),
    i = $("password").value;
  if (!r || !i) {
    t.className = "msg-error";
    t.innerText = "Introduce usuario y contraseña";
    return;
  }
  loginEnCurso = !0;
  n.disabled = !0;
  n.innerText = "Verificando...";
  t.className = "";
  t.innerText = "Conectando...";
  if (TURNSTILE_SITEKEY && !tsLoginToken) {
    await esperarTokenTurnstileLogin();
    if (!tsLoginToken) {
      t.className = "msg-error";
      t.innerText = "No se pudo verificar el anti-spam. Inténtalo de nuevo.";
      reiniciarTurnstileLogin();
      loginEnCurso = !1;
      n.disabled = !1;
      n.innerText = "Entrar al Panel";
      return;
    }
  }
  try {
    await inicializarSupabase();
  } catch (e) {
    console.error(e);
    t.className = "msg-error";
    t.innerText =
      "No se pudo cargar la librería de base de datos. Revisa tu conexión y recarga.";
    loginEnCurso = !1;
    n.disabled = !1;
    n.innerText = "Entrar al Panel";
    return;
  }
  try {
    const { data: e, error: a } = await supabaseClient.auth.signInWithPassword({
      email: r + DOMINIO_LOGIN,
      password: i,
      options: { captchaToken: tsLoginToken },
    });
    if (a) {
      if (a.code === "captcha_failed" || /captcha/i.test(a.message || "")) {
        t.className = "msg-error";
        t.innerText = "No se pudo verificar el anti-spam. Inténtalo de nuevo.";
      } else if (a.status === 400 || /invalid login/i.test(a.message || "")) {
        intentosFallidos++;
        if (intentosFallidos >= LOGIN_FAILS_MAX) {
          bloqueoHasta = Date.now() + LOGIN_BLOQUEO_MS;
          intentosFallidos = 0;
        }
        guardarIntentosLogin();
        t.className = "msg-error";
        t.innerText = /not confirmed/i.test(a.message || "")
          ? "Este usuario no está confirmado. Contacta con el administrador."
          : "Credenciales incorrectas";
      } else throw a;
    } else {
      const { perfil: a, error: errPerfil } = await cargarPerfil(e.user);
      if (errPerfil) {
        t.className = "msg-error";
        t.innerText = "Error de conexión. Inténtalo de nuevo.";
      } else if (!a) {
        await supabaseClient.auth.signOut();
        t.className = "msg-error";
        t.innerText =
          "Usuario inactivo o sin perfil. Contacta con el administrador.";
      } else {
        intentosFallidos = 0;
        bloqueoHasta = 0;
        guardarIntentosLogin();
        usuarioSesion = a;
        marcarInicioSesion();
        reiniciarTurnstileLogin();
        t.className = "msg-success";
        t.innerText = "¡Bienvenido!";
        setTimeout(() => {
          n.disabled = !1;
          n.innerText = "Entrar al Panel";
          Promise.resolve()
            .then(() => mostrarPanelAdmin())
            .catch((err) => {
              console.error(err);
              t.className = "msg-error";
              t.innerText = "Error al cargar el panel. Recarga la página.";
            })
            .finally(() => {
              loginEnCurso = !1;
            });
        }, 250);
        return;
      }
    }
  } catch (e) {
    console.error(e);
    t.className = "msg-error";
    t.innerText = "Error de conexión. Inténtalo de nuevo.";
  }
  reiniciarTurnstileLogin();
  n.disabled = !1;
  n.innerText = "Entrar al Panel";
  loginEnCurso = !1;
});
const refrescar = {
  reservas: debounce(() => cargarReservasHoy(), 500),
  mesas: debounce(() => cargarMesasBar(), 400),
  ventas: debounce(() => cargarCajaHoy(), 600),
  productos: debounce(() => cargarProductos(), 500),
  tarifas: debounce(() => cargarTarifas(), 500),
  deudas: debounce(() => cargarDeudas(), 500),
  limpiezas: debounce(() => cargarLimpiezas(!1), 500),
  clientes: debounce(() => cargarClientes(), 800),
  turnos: debounce(() => {
    if (
      usuarioSesion &&
      !esEntrenador() &&
      typeof cargarTurnos === "function"
    )
      cargarTurnos(!0);
  }, 500),
};
const _cancelacionesAvisadas = new Set();
function avisarCancelacionWeb(e) {
  const nuevo = e && e.new;
  if (!nuevo || nuevo.estado !== "Cancelada" || nuevo.origen !== "web") return;
  if (!nuevo.fecha || nuevo.fecha < fechaLocalISO()) return;
  if (_cancelacionesAvisadas.has(nuevo.id)) return;
  _cancelacionesAvisadas.add(nuevo.id);
  if (_cancelacionesAvisadas.size > 500) {
    const arr = Array.from(_cancelacionesAvisadas).slice(-100);
    _cancelacionesAvisadas.clear();
    arr.forEach((x) => _cancelacionesAvisadas.add(x));
  }
  const msg = `Reserva web CANCELADA: ${nuevo.cliente || ""} · ${fechaBonita(nuevo.fecha)} ${String(nuevo.hora_inicio || "").slice(0, 5)}`;
  const detalle = `${nuevo.pista || ""}${nuevo.precio ? " · " + eur(nuevo.precio) : ""}`;
  let mostrada = false;
  if (document.hidden && typeof mostrarNotificacion === "function")
    mostrada = mostrarNotificacion(msg, { body: detalle });
  if (!mostrada) toast(msg, "warn", 9e3);
  pitar();
  try {
    if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
  } catch (err) {}
}
function iniciarSuscripcionRealtime() {
  if (!supabaseClient) return;
  if (canalRealtime) {
    supabaseClient.removeChannel(canalRealtime);
    canalRealtime = null;
  }
  canalRealtime = supabaseClient
    .channel("geopadel-realtime")
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "reservas" },
      refrescar.reservas,
    )
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "reservas" },
      avisarNuevaReservaWeb,
    )
    .on(
      "postgres_changes",
      { event: "UPDATE", schema: "public", table: "reservas" },
      avisarCancelacionWeb,
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "mesas_bar" },
      refrescar.mesas,
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "ventas" },
      refrescar.ventas,
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "productos" },
      refrescar.productos,
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "tarifas" },
      refrescar.tarifas,
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "deudas" },
      refrescar.deudas,
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "limpiezas" },
      refrescar.limpiezas,
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "bloqueos_pistas" },
      refrescar.reservas,
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "turnos" },
      refrescar.turnos,
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "turnos_peticiones" },
      refrescar.turnos,
    )
    .subscribe((e) => {
      if (e === "SUBSCRIBED") {
        mostrarFlashSync();
        if (canalConError) {
          canalConError = !1;
          cargarDatosGlobales();
          refrescar.turnos();
        }
      } else if (e === "CHANNEL_ERROR" || e === "TIMED_OUT") canalConError = !0;
    });
}
let audioCtx = null;
function pitar() {
  try {
    const e = window.AudioContext || window.webkitAudioContext;
    if (!e) return;
    audioCtx = audioCtx || new e();
    if (audioCtx.state === "suspended") audioCtx.resume();
    const t = audioCtx.createOscillator(),
      n = audioCtx.createGain();
    t.connect(n);
    n.connect(audioCtx.destination);
    t.frequency.value = 880;
    n.gain.setValueAtTime(0.15, audioCtx.currentTime);
    n.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.6);
    t.start();
    t.stop(audioCtx.currentTime + 0.6);
  } catch (e) {}
}
function avisarNuevaReservaWeb(e) {
  const t = e && e.new;
  if (!t || t.origen !== "web") return;

  let n = `Nueva reserva web: ${t.cliente || ""} · ${fechaBonita(t.fecha)} ${String(t.hora_inicio || "").slice(0, 5)}`;
  const r = `${t.pista || ""}${t.precio ? " · " + eur(t.precio) : ""}`;

  if (
    typeof tieneDeudaPendiente === "function" &&
    tieneDeudaPendiente(t.telefono)
  ) {
    n += " · ⚠️ TIENE DEUDA";
  }

  let i = !1;
  if (document.hidden && typeof mostrarNotificacion === "function")
    i = mostrarNotificacion(n, { body: r });
  if (!i) toast(n, "warn", 9e3);
  pitar();
  try {
    if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
  } catch (e) {}
}
function mostrarFlashSync() {
  const e = $("gpSync");
  if (!e) return;
  e.style.opacity = 1;
  setTimeout(() => {
    e.style.opacity = 0;
  }, 1500);
}
window.addEventListener("online", () => {
  estadoRed();
  if (usuarioSesion) cargarDatosGlobales();
});
window.addEventListener("offline", estadoRed);
document.addEventListener("visibilitychange", () => {
  if (document.hidden || !usuarioSesion) return;
  if (sesionCaducada()) {
    cerrarSesion();
    toast("La sesión ha caducado. Vuelve a entrar.", "warn");
    return;
  }
  if (navigator.onLine && Date.now() - _ultimaCargaDatos > RECARGA_DATOS_MIN_MS) {
    cargarDatosGlobales();
    refrescar.turnos();
  }
});
const SUB_DEFAULT = {
    ventas: "tienda",
    equipo: "fichajes",
    ajustes: "ajustes-clientes",
  },
  SUB_TABS = {
    tienda: "ventas",
    caja: "ventas",
    deudas: "ventas",
    facturas: "ventas",
    fichajes: "equipo",
    limpieza: "equipo",
    turnos: "equipo",
    "ajustes-clientes": "ajustes",
    "ajustes-tarifas": "ajustes",
    "ajustes-fidelizacion": "ajustes",
    "ajustes-fiscal": "ajustes",
  };
function cambiarPestana(tabName) {
  if (SUB_DEFAULT[tabName]) tabName = SUB_DEFAULT[tabName];
  const padre = SUB_TABS[tabName] || tabName;
  document
    .querySelectorAll(".tab-content")
    .forEach((e) => e.classList.remove("active"));
  document.querySelectorAll(".subtab-content").forEach((e) => {
    e.classList.remove("active");
    e.hidden = true;
  });
  const tabPadre = $(`tab-${padre}`);
  if (tabPadre) tabPadre.classList.add("active");
  if (SUB_TABS[tabName]) {
    const sub = $(`sub-${tabName}`);
    if (sub) {
      sub.classList.add("active");
      sub.hidden = false;
    }
  }
  document.querySelectorAll(".nav-tab").forEach((e) => {
    e.classList.remove("active");
    e.removeAttribute("aria-current");
  });
  const nav = $(`nav-${padre}`);
  if (nav) {
    nav.classList.add("active");
    nav.setAttribute("aria-current", "page");
  }
  document.querySelectorAll(".subnav-btn").forEach((b) => {
    const isActive = b.dataset.tab === tabName;
    b.classList.toggle("active", isActive);
    b.setAttribute("aria-selected", isActive ? "true" : "false");
    b.setAttribute("tabindex", isActive ? "0" : "-1");
  });
  const titulos = {
    resumen: "Resumen",
    reservas: "Reservas",
    tienda: "Tienda",
    caja: "Caja",
    deudas: "Deudas",
    facturas: "Facturas",
    fichajes: "Fichaje",
    limpieza: "Limpieza",
    turnos: "Turnos",
    ajustes: "Ajustes",
    "ajustes-clientes": "Clientes",
    "ajustes-tarifas": "Tarifas y catálogo",
    "ajustes-fidelizacion": "Fidelización",
    "ajustes-fiscal": "Datos fiscales",
  };
  document.title = "Geopadel · " + (titulos[tabName] || "Panel");
  if (usuarioSesion) {
    if (tabName === "resumen" && typeof entrarResumen === "function")
      entrarResumen();
    if (tabName === "deudas") {
      if (!_formDeudaInit) {
        iniciarFormDeuda();
        _formDeudaInit = !0;
      }
      cargarDeudas();
    }
    if (tabName === "facturas" && typeof entrarFacturas === "function")
      entrarFacturas();
    if (tabName === "tienda") {
      cargarMesasBar();
      if (typeof entrarEscaparate === "function") entrarEscaparate();
    }
    if (tabName === "ajustes-clientes") {
      if (typeof entrarAjustesClientes === "function") entrarAjustesClientes();
      else if (typeof entrarAjustes === "function") entrarAjustes();
    }
    if (tabName === "ajustes-tarifas") {
      if (typeof filtrarGestionCatalogo === "function")
        filtrarGestionCatalogo();
    }
    if (tabName === "ajustes-fidelizacion") {
      if (typeof aplicarPermisosFidelizacion === "function")
        aplicarPermisosFidelizacion();
      if (typeof cargarPremiosFidAjustes === "function")
        cargarPremiosFidAjustes();
    }
    if (tabName === "ajustes-fiscal") {
      if (!esJefa()) {
        cambiarPestana("ajustes-clientes");
        return;
      }
      if (typeof entrarFacturasConfig === "function") entrarFacturasConfig();
    }
    if (tabName === "limpieza") entrarPestanaLimpieza();
    if (tabName === "caja") {
      if (typeof entrarCaja === "function") entrarCaja();
    }
    if (tabName === "fichajes") {
      if (!esJefa()) {
        cargarMisFichajes();
        if (typeof entrarContrato === "function") entrarContrato();
      }
      if (typeof entrarFichajes === "function") entrarFichajes();
    }
    if (tabName === "turnos" && typeof cargarTurnos === "function")
      cargarTurnos(!0);
    if (tabName === "reservas") {
      scrollAhoraPendiente = !0;
      renderizarCuadrantePlaytomic(datosLocales.reservas || []);
    }
  }
}
document
  .querySelectorAll(".nav-tab")
  .forEach((e) =>
    e.addEventListener("click", () => cambiarPestana(e.dataset.tab)),
  );
document
  .querySelectorAll(".subnav-btn")
  .forEach((e) =>
    e.addEventListener("click", () => cambiarPestana(e.dataset.tab)),
  );
document.querySelectorAll(".subnav").forEach((nav) => {
  nav.addEventListener("keydown", (ev) => {
    if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(ev.key)) return;
    const tabs = Array.from(nav.querySelectorAll(".subnav-btn"));
    const idx = tabs.indexOf(document.activeElement);
    if (idx < 0) return;
    let nuevo = null;
    if (ev.key === "ArrowRight") nuevo = tabs[(idx + 1) % tabs.length];
    else if (ev.key === "ArrowLeft")
      nuevo = tabs[(idx - 1 + tabs.length) % tabs.length];
    else if (ev.key === "Home") nuevo = tabs[0];
    else if (ev.key === "End") nuevo = tabs[tabs.length - 1];
    if (!nuevo) return;
    ev.preventDefault();
    nuevo.focus();
    nuevo.click();
  });
});
async function fichar(e, t) {
  const msg = $("msgFichaje");
  if (esJefa()) return;
  if (typeof asegurarContrato === "function" && !(await asegurarContrato())) {
    msg.style.color = "var(--orange-text)";
    msg.innerText = "Para fichar necesitas indicar tu contrato.";
    return;
  }
  if (ultimoFichaje && ultimoFichaje.tipo === e) {
    if (
      !(await customConfirm(
        `Tu último fichaje ya fue de ${e}. ¿Registrar otra ${e} igualmente?`,
      ))
    )
      return;
  }
  setBusy(t, !0);
  try {
    const { error: errInsert } = await supabaseClient
      .from("fichajes")
      .insert({ empleado: usuarioSesion.user, tipo: e });
    if (errInsert) throw errInsert;
    msg.style.color = "var(--green)";
    msg.innerText = `Fichaje de ${e} registrado correctamente`;
    await cargarMisFichajes();
  } catch (err) {
    msg.style.color = "var(--red)";
    msg.innerText = "Error: " + (err.message || err);
  } finally {
    setBusy(t, !1);
  }
}
async function cargarMisFichajes() {
  const tb = $("tablaFichajesBody");
  if (!tb || !usuarioSesion || !supabaseClient) return;
  if (typeof filasEsqueleto === "function") {
    tb.innerHTML = filasEsqueleto(3, 4);
  }
  const { data: filas, error: errLeer } = await supabaseClient
    .from("fichajes")
    .select("*")
    .eq("empleado", usuarioSesion.user)
    .order("created_at", { ascending: !1 })
    .limit(10);
  if (errLeer) {
    tb.innerHTML = `<tr><td colspan="3" class="tabla-empty tabla-err">Error al cargar fichajes: ${esc(errLeer.message)}</td></tr>`;
    return;
  }
  if (!filas || !filas.length) {
    ultimoFichaje = null;
    $("estadoFichaje").innerText = "";
    tb.innerHTML = `<tr><td colspan="3" class="tabla-empty">No hay registros de fichajes aún</td></tr>`;
    return;
  }
  const fmt = (iso) => {
    const d = new Date(iso);
    return isNaN(d.getTime())
      ? iso || "-"
      : d.toLocaleString("es-ES", { dateStyle: "short", timeStyle: "medium" });
  };
  ultimoFichaje = { tipo: filas[0].tipo, created_at: filas[0].created_at };
  $("estadoFichaje").innerText =
    `Último fichaje: ${filas[0].tipo} · ${fmt(filas[0].created_at)}`;
  tb.innerHTML = filas
    .map((f) => {
      const esEntrada = f.tipo === "Entrada";
      return `<tr>
<td data-label="Fecha y hora"><b>${esc(fmt(f.created_at))}</b></td>
<td data-label="Tipo"><span class="badge-fichaje ${esEntrada ? "in" : "out"}">${esEntrada ? '<i class="bi bi-box-arrow-in-right" aria-hidden="true"></i>Entrada' : '<i class="bi bi-box-arrow-right" aria-hidden="true"></i>Salida'}</span></td>
<td data-label="Empleado"><b>${esc(f.empleado)}</b></td>
</tr>`;
    })
    .join("");
}
window.addEventListener("DOMContentLoaded", () => {
  cargarIntentosLogin();
  iniciarTema();
  estadoRed();
  comprobarSesion();
});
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
    if (typeof toast === "function") {
      toast(
        "Nueva versión del panel disponible. Recarga cuando termines.",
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