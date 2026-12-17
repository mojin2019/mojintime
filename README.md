# Mojin Time · La Carpa

Web oficial de **Mojin Time**: DJ, streamer y archivo sonoro de *La Carpa*. Reúne un reproductor para las
231 sesiones alojadas en Internet Archive, los especiales, los directos resubidos en YouTube, el directo de
Twitch, la biografía y los enlaces a redes.

Sitio estático sin build ni backend, pensado para GitHub Pages en `https://mojin2019.github.io/mojintime/`.

## Estructura

```text
mojintime web/
├─ index.html                 Portada y vistas (SPA por hash: #inicio, #archivo, #especiales, #youtube, #directo, #sobre, #redes)
├─ site.webmanifest           Manifiesto PWA (iconos y color de marca)
├─ assets/
│  ├─ css/fonts.css           @font-face autoalojados (Clash Display y Satoshi, Fontshare)
│  ├─ css/main.css            Sistema de diseño completo: tokens, temas por vista, componentes y movimiento
│  ├─ js/data.js              Datos generados (sesiones, especiales, vídeos, estadísticas). No editar a mano
│  ├─ js/app.js               Reproductor, router por hash, muro del hero, lista, modales, menú, atajos
│  ├─ fonts/                  Clash Display (600, 700) y Satoshi (400, 500, 700) + fuentes anteriores
│  └─ img/                    Logo, retratos, banners, ondas del archivo, miniaturas de YouTube, favicon y og.jpg
├─ scripts/
│  ├─ serve.ps1 / serve.bat   Único punto de arranque local (Caddy)
│  └─ package.ps1 / .bat      ZIP de publicación (solo contenido público) en dist/mojintime-web.zip
├─ tests/smoke.ps1            Pruebas de humo
├─ AGENTS.md                  Reglas para agentes (hereda DEV-ROOT)
└─ README.md
```

## Publicación

- **Web pública (GitHub Pages)**: <https://mojin2019.github.io/mojintime/>
- **Repositorio**: <https://github.com/mojin2019/mojintime> (rama `main`, Pages sirve la raíz con `.nojekyll`)
- Se actualiza solo: cada `git push` a `main` redespliega Pages en un par de minutos.
  El repo solo contiene lo publicable (`index.html`, `site.webmanifest`, `.nojekyll`, `assets/` y este README);
  `scripts/`, `tests/`, `AGENTS.md`, `dist/` y `.gitignore` quedan fuera mediante `.git/info/exclude`.
- Para publicar cambios locales: `.\scripts\publish.ps1 -Message "descripcion"` (o `publish.bat`).
  Si tocas CSS o JS, sube antes el `?v=` de `index.html`.
- El repositorio es público porque GitHub Pages en el plan gratuito solo funciona en repos públicos
  (con GitHub Pro se podría tener el repo privado y la web pública). Solo contiene la web publicada.

## Uso

```powershell
.\scripts\serve.ps1                  # http://127.0.0.1:8090/ (Caddy desde DEV-ROOT)
.\scripts\serve.ps1 -Port 8100 -Open
.\tests\smoke.ps1
.\scripts\package.ps1                # genera dist\mojintime-web.zip
```

Para publicar, sube `index.html`, `site.webmanifest` y `assets/` (es lo único que empaqueta
`scripts\package.ps1`; `scripts/`, `tests/`, `README.md`, `AGENTS.md` y `dist/` no se publican).
Al tocar CSS o JS, sube el `?v=` de `index.html`.

## Rediseño 2026 · «Rave gazette»

Rediseño completo manteniendo contenido, rutas y cableado (reproductor, lista de 231 sesiones, favoritos,
búsqueda, filtros, modales, mini reproductor, atajos de teclado y easter egg).

- **Idea**: la web como un cartel de fiesta desplegado. Cuatro salas de color (noche, hueso, cobalto y ácido)
  y tipografía de gran formato; cada vista tiene una sola idea.
- **Firma**: el muro de las 231 noches en la portada. Un gráfico de barras dibujado en canvas con la duración
  real de cada sesión, agrupado por año y con la sesión en curso resaltada en ácido; vibra con el espectro
  cuando suena música.
- **Tipografía**: `Clash Display` (600/700) para titulares y `Satoshi` (400/500/700) para texto y controles.
  Sustituyen a Anton, Manrope y JetBrains Mono, que se conservan en `assets/fonts` sin cargarse.
- **Color (OKLCH)**: noche `oklch(13.5% 0.022 266)`, hueso `oklch(95.5% 0.012 95)`, cobalto
  `oklch(47% 0.235 262)` y señal ácido `oklch(93% 0.205 118)`. Cada vista declara sus tokens de superficie,
  tinta, foco y botones; la cabecera cambia de tema con `body[data-view]`.
- **Vistas**:
  - **Inicio**: titular gigante, muro del archivo, 4 cifras reales y marquesina ácida con pausa.
  - **Archivo**: página en hueso con reproductor nocturno (portada generada con el día, el año y la onda de la
    sesión) y lista tipo índice editorial; fila activa invertida.
  - **Especiales**: campo cobalto con carril horizontal de carteles tipográficos.
  - **YouTube**: rejilla bento con las miniaturas reales y reproductor en modal.
  - **Directo**: campo ácido con tarjeta nocturna del último directo y reproductor de Twitch en modal.
  - **Sobre mí**: revista en hueso con cita, cronología y banner.
  - **Redes**: filas gigantes que se rellenan de ácido al pasar el ratón y cierre «La carpa te espera».
- **Fuera por petición**: el badge «TWITCH DJ» de la cabecera y la columna «EL ARCHIVO» del pie.
- **Accesibilidad**: foco visible instantáneo con anillo por superficie, `prefers-reduced-motion` en todo el
  movimiento, contenido visible sin JavaScript (las vistas se apilan y el enlace a Archive/YouTube queda en
  `<noscript>`), botones con estado `:disabled`, contraste verificado en los pares de color.
- **Sin dependencias**: nada de fuentes o scripts de terceros en tiempo de carga; los únicos recursos externos
  son el audio de Archive.org y los iframes de YouTube/Twitch cuando el usuario abre un modal.

## Atajos de teclado

- `Espacio`: play/pausa · `←` / `→`: ±15 s · `M`: silenciar · `F`: favorito
- Escribe `carpa` en cualquier vista para el easter egg.

## Datos y privacidad

- `assets/js/data.js` se regenera fuera del proyecto; la web solo lo consume (`window.MOJIN_DATA`).
- El estado del reproductor (última sesión, minuto, volumen, velocidad, favoritas) se guarda en `localStorage`.
- El audio y las ondas se enlazan desde Internet Archive; la web no aloja los MP3.

## Pruebas

`tests\smoke.ps1` comprueba sintaxis de los scripts, archivos requeridos, ganchos del reproductor, ausencia
de los dos elementos retirados, recursos locales referenciados, reglas básicas de CSS y respuesta HTTP del
servidor local con Caddy.
