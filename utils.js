/* © Geopadel · Todos los derechos reservados. Queda prohibida la reproducción total o parcial sin autorización. */
const storage = {
  get(key) {
    try {
      return localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, value);
      return true;
    } catch (e) {
      return false;
    }
  },
  remove(key) {
    try {
      localStorage.removeItem(key);
      return true;
    } catch (e) {
      return false;
    }
  },
  getItem(key) {
    return this.get(key);
  },
  setItem(key, value) {
    this.set(key, value);
  },
  removeItem(key) {
    this.remove(key);
  },
};
window.storage = storage;
window.$ = (e) => document.getElementById(e);
const esc = (e) =>
    String(e ?? "").replace(
      /[&<>"']/g,
      (e) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[e],
    ),
  eur = (e, short = false) =>
    (Number(e) || 0).toLocaleString("es-ES", {
      style: "currency",
      currency: "EUR",
      ...(short ? { minimumFractionDigits: 0, maximumFractionDigits: 2 } : {}),
    }),
  redondear2 = (e) => Math.round((Number(e) || 0) * 100) / 100;
function toast(e, t = "ok", n = 3500) {
  const r = $("toasts");
  if (!r) return;
  const i = document.createElement("div");
  i.className = "toast " + (t === "ok" ? "" : t);
  i.textContent = e;
  i.setAttribute("role", t === "err" ? "alert" : "status");
  i.setAttribute("aria-live", t === "err" ? "assertive" : "polite");
  r.appendChild(i);
  if (r.showPopover) {
    try {
      if (r.matches(":popover-open")) r.hidePopover();
      r.showPopover();
    } catch (err) {}
  }
  const a = t === "err" ? Math.max(n, 6e3) : n;
  setTimeout(() => {
    i.classList.add("out");
    setTimeout(() => i.remove(), 260);
  }, a);
}
function setBusy(e, t, n) {
  if (!e) return;
  if (t) {
    e.dataset.txt = e.innerHTML;
    e.disabled = !0;
    if (n) e.innerHTML = n;
  } else {
    e.disabled = !1;
    if (e.dataset.txt) e.innerHTML = e.dataset.txt;
  }
}
function ahoraMadrid() {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Madrid",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(new Date());
  const get = (t) => partes.find((p) => p.type === t)?.value ?? "00";
  const y = +get("year");
  const m = +get("month");
  const d = +get("day");
  const h = +get("hour");
  const mi = +get("minute");
  const s = +get("second");
  return {
    y,
    m,
    d,
    h,
    mi,
    s,
    fecha: `${get("year")}-${get("month")}-${get("day")}`,
    minutos: h * 60 + mi,
    msUTC: Date.UTC(y, m - 1, d, h, mi, s),
  };
}
function fechaLocalISO(e) {
  if (!(e instanceof Date)) return ahoraMadrid().fecha;
  return `${e.getFullYear()}-${String(e.getMonth() + 1).padStart(2, "0")}-${String(e.getDate()).padStart(2, "0")}`;
}
function sumarDiasISO(e, t) {
  const [n, r, i] = e.split("-").map(Number);
  return new Date(Date.UTC(n, r - 1, i + t, 12, 0, 0))
    .toISOString()
    .split("T")[0];
}
function estadoRed() {
  const e = $("bannerOffline");
  if (e) e.classList.toggle("show", !navigator.onLine);
}
function descargarBlob(e, t) {
  const n = URL.createObjectURL(e),
    r = document.createElement("a");
  r.href = n;
  r.download = t;
  document.body.appendChild(r);
  r.click();
  r.remove();
  setTimeout(() => URL.revokeObjectURL(n), 1e4);
}
async function leerTodo(e, t = 1e3, n = 2e5) {
  const r = [];
  for (let i = 0; i < n; i += t) {
    const { data: a, error: o } = await e().range(i, i + t - 1);
    if (o) return { data: null, error: o };
    if (a && a.length) r.push(...a);
    if (!a || a.length < t) break;
  }
  return { data: r, error: null };
}
function fechaBonita(e, t) {
  const [n, r, i] = e.split("-").map(Number),
    a = typeof _idioma !== "undefined" && _idioma === "en" ? "en-GB" : "es-ES",
    o = new Date(n, r - 1, i, 12).toLocaleDateString(a, {
      weekday: "long",
      day: "numeric",
      month: "long",
    });
  return t ? o.charAt(0).toUpperCase() + o.slice(1) : o;
}
function aplicarTema(e, t = !0) {
  document.documentElement.setAttribute("data-theme", e);
  if (t)
    try {
      storage.setItem("gp-theme", e);
    } catch (e) {}
  const n = $("metaTheme");
  if (n) n.setAttribute("content", e === "dark" ? "#132334" : "#ffffff");
  document
    .querySelectorAll('[data-action="alternar-tema"], #btnTema')
    .forEach((t) => {
      t.innerHTML =
        e === "dark"
          ? '<i class="bi bi-sun" aria-hidden="true"></i>'
          : '<i class="bi bi-moon" aria-hidden="true"></i>';
      t.setAttribute(
        "aria-label",
        e === "dark" ? "Cambiar a modo claro" : "Cambiar a modo oscuro",
      );
      t.title = e === "dark" ? "Modo claro" : "Modo oscuro";
    });
}
function alternarTema() {
  aplicarTema(
    document.documentElement.getAttribute("data-theme") === "dark"
      ? "light"
      : "dark",
  );
}
function iniciarTema() {
  aplicarTema(
    document.documentElement.getAttribute("data-theme") || "light",
    !1,
  );
  try {
    const e = window.matchMedia("(prefers-color-scheme: dark)"),
      t = (e) => {
        let t = null;
        try {
          t = storage.getItem("gp-theme");
        } catch (e) {}
        if (!t) aplicarTema(e.matches ? "dark" : "light", !1);
      };
    if (e.addEventListener) e.addEventListener("change", t);
  } catch (e) {}
}
function normalizarTelefono(e) {
  let t = String(e || "").replace(/\D/g, "");
  if (t.startsWith("00")) t = t.slice(2);
  if (t.startsWith("34") && t.length === 11) t = t.slice(2);
  return t;
}
function telefonoValido(e) {
  const t = String(e || "").trim(),
    n = normalizarTelefono(t).length;
  return /^[+\d][\d\s().-]*$/.test(t) && n >= 9 && n <= 15;
}
function esErrorRed(e) {
  if (!e || e.code) return !1;
  return /failed to fetch|networkerror|network request failed|load failed|timeout|timed out/i.test(
    String(e.message || ""),
  );
}
async function conReintento(e, t = 2, n = 700) {
  let r = null;
  for (let i = 0; i <= t; i++) {
    let a = !1;
    try {
      const t = await e();
      if (t && t.error && esErrorRed(t.error)) {
        r = { r: t };
        a = !0;
      } else return t;
    } catch (e) {
      if (!esErrorRed(e)) throw e;
      r = { e };
      a = !0;
    }
    if (a && (i === t || !navigator.onLine)) break;
    await new Promise((e) => setTimeout(e, n * (i + 1)));
  }
  if (r.e) throw r.e;
  return r.r;
}
function enlazarBuscadorCliente(e, t, n) {
  if (!e || !t) return;
  const norm = (s) =>
    String(s || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  const soloDig = (s) => String(s || "").replace(/\D/g, "");
  let ignorarInput = false;

  async function buscar(q, qTel) {
    const { data, error } = await supabaseClient.rpc("gp_buscar_clientes", {
      p_q: q || "",
      p_tel: qTel || "",
    });
    if (error) {
      console.error("Error buscando clientes:", error);
      return [];
    }
    return data || [];
  }

  function s(i) {
    if (i.dataset.cliBound) return;
    i.dataset.cliBound = "1";
    if (!i.parentNode) return;
    const esTel = i === t;
    const wrap = document.createElement("div");
    wrap.className = "cli-wrap";
    i.parentNode.insertBefore(wrap, i);
    wrap.appendChild(i);
    const sug = document.createElement("div");
    sug.className = "cli-sug";
    sug.setAttribute("role", "listbox");
    sug.hidden = !0;
    wrap.appendChild(sug);
    i.setAttribute("role", "combobox");
    i.setAttribute("aria-autocomplete", "list");
    i.setAttribute("aria-expanded", "false");
    let lista = [],
      idx = -1,
      tmr = null;

    const cerrar = () => {
      sug.hidden = !0;
      idx = -1;
      i.setAttribute("aria-expanded", "false");
    };
    const pintar = () =>
      sug
        .querySelectorAll(".cli-op")
        .forEach((el, k) => el.classList.toggle("on", k === idx));

    function elegir(c) {
      ignorarInput = true;
      e.value = c.nombre_entidad ? c.nombre_entidad : c.nombre;
      t.value = c.telefono || "";
      e.dataset.tipo = c.tipo_cliente || "Particular";
      t.dispatchEvent(new Event("input", { bubbles: true }));
      ignorarInput = false;
      cerrar();
      if (n) n(c);
    }

    async function ejecutar() {
      const q = esTel ? "" : norm(e.value);
      const qTel = esTel ? soloDig(t.value) : "";
      if ((!esTel && q.length < 2) || (esTel && qTel.length < 3)) {
        cerrar();
        return;
      }
      lista = await buscar(q, qTel);
      if (!lista.length) {
        cerrar();
        return;
      }
      sug.innerHTML = lista
        .map((c, k) => {
          const esPena = c.tipo_cliente === "Peña" || c.nombre_entidad;
          const badge = esPena ? '<span class="badge-pena">PEÑA</span>' : "";
          const blq = c.bloqueado
            ? ' <span class="badge-pena badge-bloqueado">BLOQUEADO</span>'
            : "";
          return `<div class="cli-op" role="option" data-i="${k}"><b>${esc(c.nombre_entidad || c.nombre)} ${badge}${blq}</b><small>${c.telefono ? esc(c.telefono) : "Sin teléfono"}</small></div>`;
        })
        .join("");
      idx = -1;
      sug.hidden = !1;
      i.setAttribute("aria-expanded", "true");
    }

    i.addEventListener("input", () => {
      if (ignorarInput) return;
      clearTimeout(tmr);
      tmr = setTimeout(ejecutar, 300);
    });
    i.addEventListener("focus", () => {
      if (i.value.trim()) ejecutar();
    });
    i.addEventListener("blur", () => setTimeout(cerrar, 150));
    i.addEventListener("keydown", (ev) => {
      if (sug.hidden) return;
      if (ev.key === "ArrowDown") {
        ev.preventDefault();
        idx = (idx + 1) % lista.length;
        pintar();
      } else if (ev.key === "ArrowUp") {
        ev.preventDefault();
        idx = (idx - 1 + lista.length) % lista.length;
        pintar();
      } else if (ev.key === "Enter" && idx >= 0) {
        ev.preventDefault();
        elegir(lista[idx]);
      } else if (ev.key === "Escape") {
        ev.stopPropagation();
        cerrar();
      }
    });
    sug.addEventListener("mousedown", (ev) => ev.preventDefault());
    sug.addEventListener("click", (ev) => {
      const op = ev.target.closest(".cli-op");
      if (op && lista[+op.dataset.i]) elegir(lista[+op.dataset.i]);
    });
  }
  s(e);
  s(t);
}
function customConfirm(e, t = "Confirmación") {
  return new Promise((n) => {
    const r = $("modalConfirmDialog");
    r.returnValue = "";
    $("confirmDialogTitle").innerText = t;
    $("confirmDialogMessage").innerText = e;
    $("confirmDialogInputBox").style.display = "none";
    const i = $("confirmDialogOk"),
      a = $("confirmDialogCancel"),
      o = () => {
        a.removeEventListener("click", s);
        r.removeEventListener("close", l);
      },
      s = () => r.close("cancel"),
      l = () => {
        const e = r.returnValue === "ok";
        o();
        n(e);
      };
    a.addEventListener("click", s);
    r.addEventListener("close", l);
    i.onclick = (e) => {
      e.preventDefault();
      r.close("ok");
    };
    r.showModal();
  });
}
function customPrompt(e, t = "", n = "Entrada requerida") {
  return new Promise((r) => {
    const i = $("modalConfirmDialog");
    i.returnValue = "";
    $("confirmDialogTitle").innerText = n;
    $("confirmDialogMessage").innerText = e;
    $("confirmDialogInputBox").style.display = "block";
    const a = $("confirmDialogInput");
    a.value = t;
    const o = $("confirmDialogOk"),
      s = $("confirmDialogCancel"),
      l = () => {
        s.removeEventListener("click", c);
        i.removeEventListener("close", d);
        a.removeEventListener("keydown", u);
      },
      c = () => i.close("cancel"),
      u = (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          i.close("ok");
        }
      },
      d = () => {
        const e = i.returnValue === "ok" ? a.value : null;
        l();
        r(e);
      };
    s.addEventListener("click", c);
    a.addEventListener("keydown", u);
    i.addEventListener("close", d);
    o.onclick = (e) => {
      e.preventDefault();
      i.close("ok");
    };
    i.showModal();
    setTimeout(() => a.focus(), 50);
  });
}
const ACCIONES = {};
window.accion = (e, t) => {
  if (typeof t === "function") ACCIONES[e] = t;
};
function _delegar(e, t, n = !0) {
  document.addEventListener(
    e,
    (e) => {
      const r = e.target.closest(`[${t}]`);
      if (!r) return;
      const i = r.getAttribute(t),
        a = ACCIONES[i];
      if (!a) return;
      if (n) e.preventDefault();
      a(r, e);
    },
    !1,
  );
}
_delegar("click", "data-action");
_delegar("input", "data-oninput", !1);
_delegar("change", "data-onchange", !1);
_delegar("submit", "data-onsubmit");
window.addEventListener("unhandledrejection", (e) => {
  console.error("Unhandled promise rejection:", e.reason);
  if (document.getElementById("toasts")) {
    if (!navigator.onLine || esErrorRed(e.reason)) {
      toast("Sin conexión a internet. Revisa tu red.", "err");
    } else {
      toast("Ha ocurrido un error inesperado. Inténtalo de nuevo.", "err");
    }
  }
});
window.addEventListener("error", (e) => {
  if (
    e.target &&
    (e.target.tagName === "IMG" ||
      e.target.tagName === "SCRIPT" ||
      e.target.tagName === "LINK")
  )
    return;
  console.error("Uncaught error:", e.error || e.message);
  if (document.getElementById("toasts"))
    toast("Ha ocurrido un error inesperado. Inténtalo de nuevo.", "err");
});

function normalizarNombre(s) {
  if (s === null || s === undefined) return s;
  let t = String(s).trim().replace(/\s+/g, " ");
  if (!t) return t;
  t = t.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  t = t
    .toLowerCase()
    .replace(
      /(^|[\s\-'])(\p{L})/gu,
      (m, sep, letra) => sep + letra.toUpperCase(),
    );
  return t;
}

function timeToMin(tStr) {
  const parts = String(tStr || "0:0").split(":");
  return (parseInt(parts[0], 10) || 0) * 60 + (parseInt(parts[1], 10) || 0);
}

function minToTimeStr(min) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function fechaCorta(iso) {
  const [y, m, d] = String(iso || "")
    .slice(0, 10)
    .split("-");
  return d ? `${d}/${m}/${y}` : "";
}

function duracionTxt(min) {
  const n = Number(min) || 0;
  if (!n) return "";
  const h = Math.floor(n / 60);
  const m = n % 60;
  return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
}
async function copiarTexto(texto) {
  const t = String(texto || "").trim();
  if (!t) return false;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(t);
      return true;
    }
    return false;
  } catch (e) {
    return false;
  }
}

async function copiarTelefono(tel) {
  const t = String(tel || "").trim();
  if (!t) return;
  const ok = await copiarTexto(t);
  if (ok) toast("Teléfono copiado: " + t, "ok", 2000);
  else toast("No se pudo copiar", "err");
}

function botonCopiarTel(tel) {
  const t = String(tel || "").trim();
  if (!t) return "";
  return `<button type="button" class="btn-copiar-tel" data-copiar-tel="${esc(t)}" aria-label="Copiar teléfono" title="Copiar ${esc(t)}"><i class="bi bi-clipboard" aria-hidden="true"></i></button>`;
}

function aplicarEnterGuardar(dialogId, btnSelector) {
  const dlg = document.getElementById(dialogId);
  if (!dlg) return;
  dlg.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.shiftKey) return;
    const tag = (e.target.tagName || "").toUpperCase();
    if (tag !== "INPUT") return;
    const type = (e.target.type || "").toLowerCase();
    if (
      type === "checkbox" ||
      type === "radio" ||
      type === "submit" ||
      type === "date" ||
      type === "time" ||
      type === "color" ||
      type === "file"
    )
      return;
    const btn = document.querySelector(btnSelector);
    if (!btn || btn.disabled) return;
    e.preventDefault();
    btn.click();
  });
}

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-copiar-tel]");
  if (!b) return;
  e.preventDefault();
  e.stopPropagation();
  copiarTelefono(b.dataset.copiarTel);
});
(function initToastsPopover() {
  const t = document.getElementById("toasts");
  if (!t || !t.showPopover) return;
  if (!t.hasAttribute("popover")) t.setAttribute("popover", "manual");
  try {
    if (!t.matches(":popover-open")) t.showPopover();
  } catch (e) {}
})();
function _focusablesDe(dlg) {
  const sel =
    'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  const all = Array.from(dlg.querySelectorAll(sel)).filter(
    (el) => !el.hidden && el.offsetParent !== null,
  );
  const gruposRadio = new Map();
  all.forEach((el) => {
    if (el.type === "radio" && el.name) {
      if (!gruposRadio.has(el.name)) gruposRadio.set(el.name, []);
      gruposRadio.get(el.name).push(el);
    }
  });
  return all.filter((el) => {
    if (el.type !== "radio" || !el.name) return true;
    const grupo = gruposRadio.get(el.name) || [];
    const elegido = grupo.find((r) => r.checked) || grupo[0];
    return el === elegido;
  });
}

function initFocusTrap(dlg) {
  if (!dlg || dlg.tagName !== "DIALOG" || dlg.dataset.focusTrapBound) return;
  dlg.dataset.focusTrapBound = "1";
  dlg.addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;
    const f = _focusablesDe(dlg);
    if (!f.length) {
      e.preventDefault();
      return;
    }
    const primero = f[0];
    const ultimo = f[f.length - 1];
    const dentro = dlg.contains(document.activeElement);
    if (e.shiftKey) {
      if (!dentro || document.activeElement === primero) {
        e.preventDefault();
        ultimo.focus();
      }
    } else {
      if (!dentro || document.activeElement === ultimo) {
        e.preventDefault();
        primero.focus();
      }
    }
  });
}

function bindFocusTraps() {
  document.querySelectorAll("dialog").forEach(initFocusTrap);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bindFocusTraps);
} else {
  bindFocusTraps();
}
