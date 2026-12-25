/* © Geopadel · Todos los derechos reservados. Queda prohibida la reproducción total o parcial sin autorización. */
const TIENDA_CACHE_MS = 60000;
let tiendaCache = { t: 0, lista: null };
let tiendaReq = 0;
let visorEl = null,
  visorPrevFoco = null,
  visorIndice = -1;

function tiendaFoto(path) {
  return path
    ? `${SUPABASE_URL}/storage/v1/object/public/tienda/${encodeURI(path)}`
    : "";
}

function tiendaWaUrl(a) {
  const precioTxt = eur(a.precio);
  const waMsg =
    _idioma === "en"
      ? `Hi, I saw "${a.titulo}" for ${precioTxt} in your online shop and I'm interested. Could you give me more information?`
      : `Hola, he visto «${a.titulo}» por ${precioTxt} en vuestra tienda online y estoy interesado/a. ¿Me podéis dar más información?`;
  return `https://wa.me/34646059962?text=${encodeURIComponent(waMsg)}`;
}

function renderTiendaSkeleton() {
  const g = $("tiendaGrid");
  if (!g) return;
  g.innerHTML = Array.from({ length: 4 })
    .map(
      () => `<article class="tienda-card tienda-skel-card" aria-hidden="true">
        <div class="tienda-foto tienda-skel"></div>
        <div class="tienda-info">
          <div class="tienda-skel tienda-skel-line"></div>
          <div class="tienda-skel tienda-skel-line tienda-skel-short"></div>
          <div class="tienda-skel tienda-skel-price"></div>
          <div class="tienda-skel tienda-skel-btn"></div>
        </div>
      </article>`,
    )
    .join("");
}

function tiendaTarjeta(a, index) {
  const foto = tiendaFoto(a.foto_path);
  const imgAttrs =
    index < 2
      ? 'loading="eager" fetchpriority="high"'
      : index < 4
        ? 'loading="eager"'
        : 'loading="lazy"';

  const img = foto
    ? `<img src="${esc(foto)}" alt="${esc(a.titulo)}" ${imgAttrs} decoding="async" width="400" height="400">`
    : '<span class="tienda-sin-foto" aria-hidden="true"><i class="bi bi-bag"></i></span>';
  const fotoHtml = foto
    ? `<button type="button" class="tienda-foto-btn" data-foto-id="${esc(a.id)}" aria-label="${esc(t("tienda.foto.ver", { titulo: a.titulo }))}">${img}</button>`
    : img;

  const precioTxt = eur(a.precio);
  const waUrl = tiendaWaUrl(a);
  const tieneDetalle = Boolean(foto || a.descripcion);
  const descHtml = a.descripcion
    ? `<p class="tienda-desc"${tieneDetalle ? ` data-ver-id="${esc(a.id)}"` : ""}>${esc(a.descripcion)}</p>`
    : "";

  return `<article class="tienda-card${foto ? " con-foto" : ""}" data-art-id="${esc(a.id)}">
    <div class="tienda-foto">${fotoHtml}</div>
    <div class="tienda-info">
      <h2>${esc(a.titulo)}</h2>
      ${descHtml}
      <div class="tienda-precio">${precioTxt}</div>
      <a href="${waUrl}" target="_blank" rel="noopener noreferrer" class="tienda-wa-btn" aria-label="${esc(t("tienda.whatsapp.aria", { titulo: a.titulo }))}">
        <i class="bi bi-whatsapp" aria-hidden="true"></i>
        <span>${esc(t("tienda.whatsapp.cta"))}</span>
      </a>
    </div>
  </article>`;
}

function dibujarTienda(lista) {
  const g = $("tiendaGrid");
  if (!lista.length) {
    g.innerHTML = `<p class="cl-empty">${t("tienda.vacio")}</p>`;
    return;
  }
  g.innerHTML = lista.map((a, i) => tiendaTarjeta(a, i)).join("");
}

async function cargarTienda(forzar) {
  const g = $("tiendaGrid");
  if (
    !forzar &&
    tiendaCache.lista &&
    Date.now() - tiendaCache.t < TIENDA_CACHE_MS
  ) {
    dibujarTienda(tiendaCache.lista);
    return;
  }
  if (!tiendaCache.lista) renderTiendaSkeleton();
  const mi = ++tiendaReq;
  try {
    const qs = new URLSearchParams();
    qs.set("select", "id,titulo,descripcion,precio,foto_path");
    qs.set("visible", "eq.true");
    qs.append("order", "orden.asc");
    qs.append("order", "created_at.asc");
    const res = await fetch(
      SUPABASE_URL + "/rest/v1/tienda_articulos?" + qs.toString(),
      {
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: "Bearer " + SUPABASE_ANON_KEY,
        },
      },
    );
    if (mi !== tiendaReq) return;
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    tiendaCache = { t: Date.now(), lista: data || [] };
    dibujarTienda(tiendaCache.lista);
  } catch (err) {
    if (mi !== tiendaReq) return;
    console.error(err);
    if (tiendaCache.lista) {
      dibujarTienda(tiendaCache.lista);
      return;
    }
    g.innerHTML = `<p class="cl-empty">${t("tienda.error")} <button type="button" class="cl-link" id="btnTiendaReintentar">${t("tienda.retry")}</button></p>`;
  }
}

function listaVisor() {
  return tiendaCache.lista || [];
}

function crearVisor() {
  if (visorEl) return visorEl;
  visorEl = document.createElement("div");
  visorEl.className = "tienda-visor";
  visorEl.hidden = true;
  visorEl.setAttribute("role", "dialog");
  visorEl.setAttribute("aria-modal", "true");
  visorEl.innerHTML = `
    <button type="button" class="tienda-visor-cerrar" aria-label="${esc(t("tienda.cerrar"))}">
      <i class="bi bi-x-lg" aria-hidden="true"></i>
    </button>
    <button type="button" class="tienda-visor-nav tienda-visor-prev" aria-label="${esc(_idioma === "en" ? "Previous product" : "Producto anterior")}">
      <i class="bi bi-chevron-left" aria-hidden="true"></i>
    </button>
    <div class="tienda-visor-card">
      <div class="tienda-visor-media">
        <img alt="" />
        <span class="tienda-sin-foto tienda-visor-sin-foto" hidden aria-hidden="true"><i class="bi bi-bag"></i></span>
      </div>
      <div class="tienda-visor-body">
        <div class="tienda-visor-head">
          <h2 class="tienda-visor-titulo"></h2>
          <div class="tienda-visor-precio"></div>
        </div>
        <p class="tienda-visor-desc" hidden></p>
        <a href="#" target="_blank" rel="noopener noreferrer" class="tienda-wa-btn tienda-visor-wa">
          <i class="bi bi-whatsapp" aria-hidden="true"></i>
          <span>${esc(t("tienda.whatsapp.cta"))}</span>
        </a>
      </div>
    </div>
    <button type="button" class="tienda-visor-nav tienda-visor-next" aria-label="${esc(_idioma === "en" ? "Next product" : "Siguiente producto")}">
      <i class="bi bi-chevron-right" aria-hidden="true"></i>
    </button>
  `;
  visorEl.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      cerrarVisor();
      return;
    }
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      moverVisor(-1);
      return;
    }
    if (e.key === "ArrowRight") {
      e.preventDefault();
      moverVisor(1);
      return;
    }
    if (e.key !== "Tab") return;
    const focusables = Array.from(
      visorEl.querySelectorAll(
        'button:not([hidden]), [href]:not([hidden]), [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((el) => el.offsetParent !== null);
    if (!focusables.length) return;
    const primero = focusables[0];
    const ultimo = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === primero) {
      e.preventDefault();
      ultimo.focus();
    } else if (!e.shiftKey && document.activeElement === ultimo) {
      e.preventDefault();
      primero.focus();
    }
  });
  visorEl.addEventListener("click", (e) => {
    if (e.target.closest(".tienda-visor-cerrar")) {
      cerrarVisor();
      return;
    }
    if (e.target.closest(".tienda-visor-prev")) {
      moverVisor(-1);
      return;
    }
    if (e.target.closest(".tienda-visor-next")) {
      moverVisor(1);
      return;
    }
    if (!e.target.closest(".tienda-visor-card")) {
      cerrarVisor();
    }
  });
  const visorImg = visorEl.querySelector("img");
  visorImg.addEventListener("error", () => {
    visorImg.hidden = true;
    const fallback = visorEl.querySelector(".tienda-visor-sin-foto");
    if (fallback) fallback.hidden = false;
  });
  document.body.appendChild(visorEl);
  return visorEl;
}

function pintarVisor(a) {
  const v = crearVisor();
  const img = v.querySelector("img");
  const sinFoto = v.querySelector(".tienda-visor-sin-foto");
  const url = tiendaFoto(a.foto_path);
  if (url) {
    img.hidden = false;
    sinFoto.hidden = true;
    img.src = url;
    img.alt = a.titulo;
  } else {
    img.removeAttribute("src");
    img.hidden = true;
    sinFoto.hidden = false;
  }
  v.querySelector(".tienda-visor-titulo").textContent = a.titulo;
  v.querySelector(".tienda-visor-precio").textContent = eur(a.precio);
  const desc = v.querySelector(".tienda-visor-desc");
  if (a.descripcion) {
    desc.textContent = a.descripcion;
    desc.hidden = false;
  } else {
    desc.textContent = "";
    desc.hidden = true;
  }
  const wa = v.querySelector(".tienda-visor-wa");
  wa.href = tiendaWaUrl(a);
  wa.setAttribute("aria-label", t("tienda.whatsapp.aria", { titulo: a.titulo }));
  const waSpan = wa.querySelector("span");
  if (waSpan) waSpan.textContent = t("tienda.whatsapp.cta");
  const total = listaVisor().length;
  v.querySelector(".tienda-visor-prev").hidden = total <= 1;
  v.querySelector(".tienda-visor-next").hidden = total <= 1;
  v.querySelector(".tienda-visor-prev").setAttribute(
    "aria-label",
    _idioma === "en" ? "Previous product" : "Producto anterior",
  );
  v.querySelector(".tienda-visor-next").setAttribute(
    "aria-label",
    _idioma === "en" ? "Next product" : "Siguiente producto",
  );
  v.setAttribute("aria-label", a.titulo);
}

function moverVisor(delta) {
  const lista = listaVisor();
  if (lista.length <= 1) return;
  visorIndice = (visorIndice + delta + lista.length) % lista.length;
  pintarVisor(lista[visorIndice]);
}

function abrirVisor(a) {
  const lista = listaVisor();
  visorIndice = lista.findIndex((x) => String(x.id) === String(a.id));
  const v = crearVisor();
  pintarVisor(a);
  visorPrevFoco = document.activeElement;
  v.hidden = false;
  document.body.style.overflow = "hidden";
  v.querySelector(".tienda-visor-cerrar").focus();
}

function cerrarVisor() {
  if (!visorEl || visorEl.hidden) return;
  visorEl.hidden = true;
  visorEl.querySelector("img").removeAttribute("src");
  document.body.style.overflow = "";
  if (visorPrevFoco && visorPrevFoco.focus) visorPrevFoco.focus();
}

function abrirDesdeId(id) {
  const a = listaVisor().find((x) => String(x.id) === String(id));
  if (a) abrirVisor(a);
}

document.addEventListener("DOMContentLoaded", () => {
  iniciarTema();
  $("btnTema").addEventListener("click", alternarTema);
  cargarTienda(false);
});

document.addEventListener("keydown", (e) => {
  if (!visorEl || visorEl.hidden) return;
  if (e.key === "Escape") {
    e.preventDefault();
    cerrarVisor();
  } else if (e.key === "ArrowLeft") {
    e.preventDefault();
    moverVisor(-1);
  } else if (e.key === "ArrowRight") {
    e.preventDefault();
    moverVisor(1);
  }
});

document.addEventListener("idioma-cambiado", () => {
  if (tiendaCache.lista) dibujarTienda(tiendaCache.lista);
  if (visorEl && !visorEl.hidden && visorIndice >= 0) {
    const a = listaVisor()[visorIndice];
    if (a) pintarVisor(a);
  }
});

const gridEl = $("tiendaGrid");
if (gridEl) {
  gridEl.addEventListener("click", (e) => {
    if (e.target.closest("#btnTiendaReintentar")) {
      cargarTienda(true);
      return;
    }
    const btn = e.target.closest(".tienda-foto-btn");
    if (btn) {
      abrirDesdeId(btn.dataset.fotoId);
      return;
    }
    const desc = e.target.closest("[data-ver-id]");
    if (desc) abrirDesdeId(desc.dataset.verId);
  });

  // Fallback limpio si falla la carga de una imagen de producto
  gridEl.addEventListener(
    "error",
    (e) => {
      const img = e.target;
      if (!img || img.tagName !== "IMG") return;
      const box = img.closest(".tienda-foto");
      if (!box) return;
      const card = box.closest(".tienda-card");
      if (card) card.classList.remove("con-foto");
      box.innerHTML =
        '<span class="tienda-sin-foto" aria-hidden="true"><i class="bi bi-bag"></i></span>';
    },
    true,
  );
}
