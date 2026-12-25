#!/usr/bin/env bash
set -euo pipefail

HEADER_CODE="© Geopadel · Todos los derechos reservados. Queda prohibida la reproducción total o parcial sin autorización."
HEADER_JS="/* $HEADER_CODE */"
HEADER_CSS="/* $HEADER_CODE */"
HEADER_HTML="<!-- $HEADER_CODE -->"

BIN="./node_modules/.bin"
for t in terser cleancss html-minifier-terser; do
  if [[ ! -x "$BIN/$t" ]]; then
    echo "❌ Error: No se encuentra $BIN/$t"
    echo "👉 Ejecuta 'npm install' para instalar las dependencias"
    exit 1
  fi
done

EXCLUDE_PATTERN='^(assets|node_modules|\.git|\.github|tests)/|^(sw|bump-sw|copia-worker|copia-zip)\.js$|\.min\.(js|css)$'

echo "→ Minificando JS..."
git ls-files -z '*.js' \
  | grep -zvE "$EXCLUDE_PATTERN" \
  | while IFS= read -r -d '' f; do
      "$BIN/terser" "$f" -o "$f" -c -m --comments false --preamble "$HEADER_JS"
      node -c "$f" || { echo "❌ Error de sintaxis en $f"; exit 1; }
      echo "  ✓ $f"
    done

echo "→ Minificando CSS..."
git ls-files -z '*.css' \
  | grep -zvE "$EXCLUDE_PATTERN" \
  | while IFS= read -r -d '' f; do
      "$BIN/cleancss" -o "$f" "$f"
      { printf '%s\n' "$HEADER_CSS"; cat "$f"; } > "$f.tmp" && mv "$f.tmp" "$f"
      echo "  ✓ $f"
    done

echo "→ Generando panel.bundle.js..."
PANEL_SCRIPTS=(
  notificaciones.js modales.js core.js auth.js busqueda-global.js
  datos.js reservas.js bar.js caja.js tarifas.js turnos.js
  gestion.js copia-zip.js copia.js fichajes.js contrato.js
  tienda.js facturas.js ajustes.js resumen.js
)
: > panel.bundle.js
for s in "${PANEL_SCRIPTS[@]}"; do
  if [[ ! -f "$s" ]]; then
    echo "❌ Error: Falta $s para panel.bundle.js"
    exit 1
  fi
  printf '\n;/*%s*/\n' "$s" >> panel.bundle.js
  cat "$s" >> panel.bundle.js
done
"$BIN/terser" panel.bundle.js -o panel.bundle.js -c -m --comments false --preamble "$HEADER_JS"
node -c panel.bundle.js || { echo "❌ Error de sintaxis en panel.bundle.js"; exit 1; }
echo "  ✓ panel.bundle.js"

echo "→ Reemplazando scripts del panel por panel.bundle.js y añadiendo hashes ?v= a CSS/JS..."
node -e '
const fs = require("fs");
const crypto = require("crypto");

const panelOnly = new Set([
  "notificaciones.js","modales.js","core.js","auth.js","busqueda-global.js",
  "datos.js","reservas.js","bar.js","caja.js","tarifas.js","turnos.js",
  "gestion.js","copia-zip.js","copia.js","fichajes.js","contrato.js",
  "tienda.js","facturas.js","ajustes.js","resumen.js"
]);

const hashCache = new Map();
function fileHash(p) {
  const clean = p.replace(/^\.\//, "");
  if (hashCache.has(clean)) return hashCache.get(clean);
  if (!fs.existsSync(clean) || !fs.statSync(clean).isFile()) return null;
  const h = crypto.createHash("sha256").update(fs.readFileSync(clean)).digest("hex").slice(0, 8);
  hashCache.set(clean, h);
  return h;
}

const htmlFiles = fs.readdirSync(".").filter(f => f.endsWith(".html"));
for (const f of htmlFiles) {
  let html = fs.readFileSync(f, "utf8");

  if (f === "panel.html") {
    let inserted = false;
    html = html.replace(/<script\s+defer\s+src="([^"]+)"><\/script>\s*/g, (full, src) => {
      const clean = src.split("?")[0].replace(/^\.\//, "");
      if (!panelOnly.has(clean)) return full;
      if (!inserted) {
        inserted = true;
        return `<script defer src="panel.bundle.js"></script>\n    `;
      }
      return "";
    });
  }

  // Append ?v=<hash> to local stylesheet href and script src (skip fonts/external/query already set)
  html = html.replace(/(<(?:link[^>]+rel="stylesheet"[^>]*href|script[^>]+src)=")([^"?:]+\.(?:css|js))(")/gi, (full, pre, url, post) => {
    if (/^(https?:|\/\/|data:)/i.test(url)) return full;
    if (url.endsWith("sw.js")) return full;
    const h = fileHash(url);
    if (!h) return full;
    return `${pre}${url}?v=${h}${post}`;
  });

  fs.writeFileSync(f, html, "utf8");
  console.log("  ✓ versionado:", f);
}
'

echo "→ Minificando HTML..."
git ls-files -z '*.html' \
  | grep -zvE "$EXCLUDE_PATTERN" \
  | while IFS= read -r -d '' f; do
      "$BIN/html-minifier-terser" "$f" -o "$f" \
        --collapse-whitespace \
        --remove-comments \
        --use-short-doctype \
        --minify-js false \
        --minify-css false

      if grep -qi '<!doctype html>' "$f"; then
        awk -v header="$HEADER_HTML" '
          BEGIN { inserted = 0 }
          !inserted && tolower($0) ~ /<!doctype html>/ {
            sub(/<!doctype html>/, "&" ORS header, $0)
            inserted = 1
          }
          { print }
        ' "$f" > "$f.tmp" && mv "$f.tmp" "$f"
      else
        { printf '%s\n' "$HEADER_HTML"; cat "$f"; } > "$f.tmp" && mv "$f.tmp" "$f"
      fi
      echo "  ✓ $f"
    done

echo "→ Regenerando versión del Service Worker..."
node bump-sw.js

echo "✅ Build completado con éxito."