/* © Geopadel · Todos los derechos reservados. Queda prohibida la reproducción total o parcial sin autorización. */
const VERSION = 'geopadel-db65581055';
const BASE = [
  "./",
  "index.html",
  "styles.css",
  "config.js",
  "utils.js",
  "acciones.js",
  "i18n.js",
  "landing.js",
  "menu.js",
  "geopadel.webp",
  "geopadel-512.webp",
  "geopadel-128.webp",
  "geopadel-dark.webp",
  "geopadel-dark-128.webp",
  "geopadel-maskable-512.webp",
  "apple-touch-icon.png",
  "fondo.webp",
  "fondo-mobile.webp",
  "bar.webp",
  "entreno.webp",
  "pista1.webp",
  "index.css",
  "legal.css",
  "pista3.webp",
  "palastest.webp",
  "assets/bootstrap-icons/bootstrap-icons.min.css",
  "assets/bootstrap-icons/fonts/bootstrap-icons.woff2",
  "theme-init.js",
  "cookies.js",
];
const PANEL = [
  "panel.html",
  "guia.html",
  "core.js",
  "auth.js",
  "busqueda-global.js",
  "datos.js",
  "turnos.js",
  "turnos.css",
  "reservas.js",
  "bar.js",
  "caja.js",
  "tarifas.js",
  "gestion.js",
  "copia-zip.js",
  "copia-worker.js",
  "copia.js",
  "fichajes.js",
  "contrato.js",
  "tienda.js",
  "ajustes.js",
  "resumen.js",
  "acciones.js",
  "facturas.js",
  "modales.js",
  "styles.css",
  "panel.css",
  "print.css",
  "facturas.css",
  "manifest.webmanifest",
  "assets/supabase.min.js",
];
const PUBLICO = [
  "reservar.html",
  "reservar.css",
  "reservar.js",
  "tienda.html",
  "tienda.css",
  "tienda-publica.js",
  "privacidad.html",
  "aviso-legal.html",
  "politica-cookies.html",
  "404.html",
  "manifest-reservar.webmanifest",
  "acciones.js",
  "i18n.js",
  "menu.js",
  "whatsapp-banner.js",
];

async function detectarModo() {
  try {
    if (self.registration.scope.includes("/panel")) return "panel";
    const clientes = await self.clients.matchAll({
      type: "window",
      includeUncontrolled: true,
    });
    if (
      clientes.some((c) =>
        /\/panel(\/|$|\.html$)/.test(new URL(c.url).pathname),
      )
    )
      return "panel";
  } catch (e) {}
  return "public";
}

const HASH_CACHE = "geopadel-hashed-v1";
const HASH_CACHE_MAX = 120;

async function podarHashCache(cache) {
  try {
    const keys = await cache.keys();
    if (keys.length <= HASH_CACHE_MAX) return;
    const borrar = keys.slice(0, keys.length - HASH_CACHE_MAX);
    await Promise.all(borrar.map((k) => cache.delete(k)));
  } catch (e) {}
}

self.addEventListener("install", (e) => {
  e.waitUntil(
    (async () => {
      const cache = await caches.open(VERSION);
      const lista = [...BASE, ...PUBLICO];
      const modo = await detectarModo();
      if (modo === "panel") lista.push(...PANEL);
      await Promise.allSettled(
        lista.map((u) => cache.add(new Request(u, { cache: "reload" }))),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    (async () => {
      const claves = await caches.keys();
      await Promise.all(
        claves
          .filter((k) => k !== VERSION && k !== HASH_CACHE)
          .map((k) => caches.delete(k)),
      );
      const hashCache = await caches.open(HASH_CACHE);
      await podarHashCache(hashCache);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (e) => {
  if (e.data === "SKIP_WAITING") self.skipWaiting();
});

function conTiempo(promesa, ms) {
  return Promise.race([
    promesa,
    new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms)),
  ]);
}

const ES_HTML = (req) =>
  req.mode === "navigate" || req.destination === "document";
const ES_ESTATICO = (req) =>
  ["style", "script", "font", "image", "manifest"].includes(req.destination);
const ES_CODIGO = (req) => ["style", "script"].includes(req.destination);

const NO_CACHEAR = (url) =>
  url.hostname.endsWith(".supabase.co") ||
  url.hostname.endsWith(".challenges.cloudflare.com") ||
  url.hostname === "challenges.cloudflare.com" ||
  url.hostname === "www.google.com" ||
  url.hostname === "maps.google.com" ||
  url.hostname === "calendar.google.com";

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (NO_CACHEAR(url)) return;

  const mismoOrigen = url.origin === self.location.origin;
  if (!mismoOrigen) return;

  if (ES_HTML(req)) {
    e.respondWith(
      (async () => {
        const cache = await caches.open(VERSION);
        try {
          const resp = await conTiempo(fetch(req), 5000);
          if (resp && resp.ok) cache.put(req, resp.clone());
          return resp;
        } catch (err) {
          const enCache = await cache.match(req, { ignoreSearch: true });
          if (enCache) return enCache;
          const ruta = url.pathname.replace(/\/+$/, "").replace(/\.html$/, "");
          const candidatos = [
            ruta.endsWith("/reservar") ? "reservar.html" : null,
            ruta.endsWith("/panel") ? "panel.html" : null,
            ruta.endsWith("/tienda") ? "tienda.html" : null,
            ruta.endsWith("/privacidad") ? "privacidad.html" : null,
            "index.html",
          ].filter(Boolean);
          for (const c of candidatos) {
            const m = await cache.match(c);
            if (m) return m;
          }
          return Response.error();
        }
      })(),
    );
    return;
  }

  if (ES_ESTATICO(req)) {
    // 1) Recursos versionados con ?v=<hash>: caché exacta (solo se descargan si cambia el hash)
    if (url.searchParams.has("v")) {
      e.respondWith(
        (async () => {
          const hashCache = await caches.open(HASH_CACHE);
          const enCache = await hashCache.match(req);
          if (enCache) return enCache;
          try {
            const resp = await fetch(req);
            if (resp && (resp.ok || resp.type === "opaque")) {
              hashCache.put(req, resp.clone());
              e.waitUntil(podarHashCache(hashCache));
            }
            return resp;
          } catch (err) {
            const versionCache = await caches.open(VERSION);
            const fallback = await versionCache.match(req, {
              ignoreSearch: true,
            });
            return fallback || Response.error();
          }
        })(),
      );
      return;
    }

    // 2) CSS/JS sin ?v=: network-first para no servir nunca código antiguo si hay red
    if (ES_CODIGO(req)) {
      e.respondWith(
        (async () => {
          const cache = await caches.open(VERSION);
          try {
            const resp = await conTiempo(fetch(req, { cache: "no-cache" }), 3000);
            if (resp && (resp.ok || resp.type === "opaque")) {
              cache.put(req, resp.clone());
            }
            return resp;
          } catch (err) {
            const enCache = await cache.match(req, { ignoreSearch: true });
            return enCache || Response.error();
          }
        })(),
      );
      return;
    }

    // 3) Imágenes, fuentes y manifest sin ?v=: stale-while-revalidate
    e.respondWith(
      (async () => {
        const cache = await caches.open(VERSION);
        const enCache = await cache.match(req, { ignoreSearch: true });
        const red = fetch(req)
          .then((resp) => {
            if (resp && (resp.ok || resp.type === "opaque"))
              cache.put(req, resp.clone());
            return resp;
          })
          .catch(() => null);
        if (enCache) {
          e.waitUntil(red);
          return enCache;
        }
        const r = await red;
        return r || Response.error();
      })(),
    );
    return;
  }
});

self.addEventListener("push", (e) => {
  let data = { title: "Geopadel", body: "Nueva notificación" };
  try {
    if (e.data) data = e.data.json();
  } catch (err) {
    if (e.data) data.body = e.data.text();
  }
  e.waitUntil(
    self.registration.showNotification(data.title || "Geopadel", {
      body: data.body || "",
      icon: "geopadel.webp",
      badge: "geopadel.webp",
      tag: "geopadel-reserva",
      data: { url: data.url || "/reservar" },
    }),
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "/";
  e.waitUntil(
    (async () => {
      const clientes = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      for (const c of clientes) {
        if (c.url.includes(url) && "focus" in c) return c.focus();
      }
      return self.clients.openWindow(url);
    })(),
  );
});
