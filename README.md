# Presentación interactiva en 3D

Publicada en <https://amc42357.github.io/pca-log-anomaly-replication/>. Es una escena 3D en el navegador: una sala
de control de HDFS desde la que se cruza un portal hacia los datos vistos por el PCA. Son diez niveles: título,
planteamiento, objetivo e hipótesis, metodología, resultados y conclusiones.

- **Datos reales, no ilustrativos.** `src/export_web.py` lee `data/processed/distinct_vectors.csv`, repite el
  PCA con pesos de frecuencia (equivale exactamente al de los 575 061 bloques) y escribe
  `web/data/scene.json`. Antes de escribir comprueba que las cuentas a α = 0.001 son las del reporte
  (16 763/1 748 con TF-IDF + L2; 4 374/14 496, 10 173/1 793 y 10 360/1 796 con conteos crudos); si no
  coinciden, se detiene. El navegador sólo compara el SPE de cada vector con el umbral Q exportado.
- **Abrir en local:** `python -m http.server 8766 --directory web` y visitar <http://localhost:8766>. No
  necesita red: el código y sus bibliotecas van en un solo paquete minificado, `web/dist/app.js` (1.1 MB,
  400 KB comprimido), y las tipografías en `web/fonts/`.
- **Bibliotecas:** Three.js r187 (MIT) para la escena; pmndrs/postprocessing 6.39 (Zlib) para la cadena
  cinematográfica (*bloom* con mipmaps, profundidad de campo al enfocar una esfera, viñeta, grano, ACES, SMAA y
  aberración cromática al cruzar el portal); N8AO 2.1 (ISC) para la oclusión ambiental; troika-three-text 0.54
  (MIT) para el texto 3D nítido; Inter y JetBrains Mono (OFL 1.1). Materiales físicos (PBR) con iluminación
  de entorno, piso técnico con reflejos y texturas procedurales (gabinetes 42U con puertas perforadas,
  servidores con bahías y etiquetas, losetas perforadas): ninguna imagen que descargar.
- **Modificar el código:** las fuentes están en `web/js/`; tras editarlas, `cd web && npm install && npm run build`
  regenera `web/dist/app.js` (`npm run dev` lo recompila al guardar).
- **Exploración interactiva** (cada número se recalcula en el navegador a partir de `scene.json`):
  - Nivel 3: elegir un tipo de mensaje (E1–E29) resalta las huellas que lo contienen y cuenta huellas, bloques y
    % de anómalos; filtro de normales o anómalas.
  - Nivel 4: elegir qué componente (CP1–CP5) va en cada eje.
  - Nivel 5: deslizador de k (1–8): el SPE de cada huella y los conteos con α = 0.001 se recalculan.
  - Niveles 6 y 7: α y k a la vez; en el 7, por variante (29 columnas o sin E2), lo que deja ver la inestabilidad
    del detector de conteos respecto de k. `src/export_web.py` exporta el SPE y el umbral Q para cada k (1–8) y
    comprueba que las 16 combinaciones de la tabla de sensibilidad (`results/t7_k.csv`) salen idénticas.
  - Con un control enfocado, las flechas lo ajustan; el control remoto (PageDown/PageUp) siempre cambia de nivel y
    `Esc` suelta el control.
- **Anotaciones en 3D:** al llegar a cada nivel de datos, unas etiquetas cuelgan de esferas concretas con una línea
  guía y explican qué se ve (la huella más común, la anómala que más se repite y en qué evento difiere, la falsa
  alarma más grande, la anomalía no detectada, de dónde salen las falsas alarmas de los conteos crudos). Se
  calculan en el navegador a partir de `scene.json`; ningún número está escrito a mano en el código.
- **Momentos de la exposición:** la sala de datos con columnas de registros que fluyen al portal; la entrada a la
  galaxia con las 589 huellas brotando del centro y una onda expansiva; en el nivel 7 la columna E2 sale disparada
  de la tira de 29 columnas; en el nivel 8, un marcador en 3D (gris: artículo, oro: réplica que coincide,
  magenta: réplica que no coincide).
- **Rendimiento (medido, no supuesto).** Con `?profile` aparece un perfilador: CPU por sección, GPU del cuadro
  (`EXT_disjoint_timer_query_webgl2`, si el navegador la ofrece) y *draw calls*. Lo que se hizo y lo que midió:
  - *Draw calls* de la sala: 262 → 131. Lo estático va instanciado (luminarias, haces, tiras, placas) y los
    letreros son un solo `BatchedText`; partículas, haces y textos quedan fuera del reflejo con una capa propia.
  - Primer cuadro de la galaxia: 158.7 → 23.6 ms. Todos los programas y texturas se compilan y suben durante la
    pantalla de inicio (`compileAsync`), así que el cruce del portal ya no da tirón.
  - Sin parpadeo: plano cercano de la cámara a 0.5 (cinco veces más precisión de profundidad), capas del piso
    separadas y con orden de dibujo fijo, LED que se atenúan con la distancia, umbral del *bloom* por encima del
    brillo de los textos, y cambios de resolución con histéresis (cada cambio reconstruye los búferes y se ve como un
    destello). El reflejo se actualiza en cada cuadro: refrescarlo a 30 Hz ahorraba ≈ 0.7 ms pero titilaba.
  - Parpadeo oscuro al centro: los anillos del vórtice del portal barrían bandas oscuras (variación de brillo medida
    del 241 %); ahora tiene un brillo base con modulación suave (6 % en el centro). Los LED pulsan en vez de
    encenderse y apagarse de golpe. Se midió cuadro a cuadro con `__presentation.tick(dt)`.
  - Parpadeo en la portada: sin grano de película (cambiaba cada píxel en cada cuadro: variación por píxel 4.5 frente
    a 1.9 de 255 sin él), sin indicadores que parpadeen en la interfaz, sin líneas de barrido mezcladas sobre el
    lienzo, sin lluvia en la portada y con el fondo de la pantalla de inicio desenfocado. En la portada la variación
    por píxel queda en 0–0.05, y en 1.8 sólo donde hay movimiento real (paquetes y pulsos del pasillo).
  - Destello negro periódico (cada 5–15 s): el vórtice calculaba `atan(0, 0)` en su centro exacto; cuando la deriva
    de la cámara alineaba un píxel ahí, salía un NaN y el *bloom* lo extendía a todo el cuadro. Corregido en el
    origen (también `fwidth` y `pow` protegidos) y, como defensa, un pase que anula NaN e infinitos antes del
    *bloom*. Medido dentro del bucle de render: 0 cuadros negros en 68 s (antes, uno cada 7–10 s).
  - Oclusión ambiental sólo en la sala (en la galaxia aportaba poco y costaba ≈ 1 ms); *bloom* con 6 niveles en vez
    de 8 (≈ 0.8 ms menos).
  - Lógica por cuadro sin crear objetos (cámara, anotaciones, selección, transiciones y colores escriben en
    buffers y vectores reutilizados); la selección sólo se recalcula si se mueve el puntero; el deslizador agrupa sus
    eventos en uno por cuadro; la proyección sólo se recalcula si cambia el campo de visión; la sala y la galaxia sólo
    se animan cuando están en pantalla. La lógica cuesta 0.1–0.3 ms por cuadro; el resto es GPU.
  - Si el equipo no sostiene 45 fps, baja la resolución y, como último recurso, se apaga la oclusión.
  - Advertencia de medición: los tiempos de GPU varían ±15 % entre corridas idénticas en este equipo, así que las
    comparaciones de tiempo se hicieron intercaladas en la misma sesión y con medianas.
- **Regenerar los datos:** `python src/export_web.py` (o el paso `web` de `main.py`). Si existen los datos
  crudos, añade el texto de cada tipo de evento.
- **Controles:** <kbd>Enter</kbd> inicia (pantalla completa), <kbd>→</kbd>/<kbd>espacio</kbd> avanza, <kbd>←</kbd> retrocede, <kbd>0</kbd>–<kbd>9</kbd> salta
  a un nivel, <kbd>F</kbd> exploración libre (ratón), <kbd>H</kbd> oculta el texto. En el nivel 7,
  <kbd>1</kbd>–<kbd>3</kbd> eligen la variante de conteos crudos, <kbd>T</kbd> reinicia el reloj de la exposición.
  Al pasar el ratón por una esfera se ven sus bloques; con clic, la cámara se acerca y muestra su huella de 29
  eventos y su SPE frente a Q (<kbd>Esc</kbd> vuelve).
  `?n=6` abre directamente en un nivel.
- **Publicar:** la página se sirve desde la rama `gh-pages`, que es sólo el contenido de esta carpeta:
  `git push origin "$(git subtree split --prefix web main):refs/heads/gh-pages"`.
