# Replicabilidad del detector de anomalías por PCA de Xu et al. (2009) sobre los registros de HDFS

Réplica completa y automatizada del detector de problemas en sistemas a gran escala que Xu et al. (2009)
construyen con **análisis de componentes principales (PCA)** sobre los registros de consola de HDFS. Se
contrastan las cifras publicadas con las obtenidas y se explican las diferencias.

| | |
|---|---|
| **Autor** | Armando Morales Carmona (trabajo individual) |
| **Programa** | Doctorado en Investigación e Inteligencia Artificial, COCID |
| **Materias** | DI102 · Fundamentos matemáticos para la IA (reporte y difusión) · DI104 · Programación avanzada para ciencia de datos (repositorio reproducible) |
| **Proyecto** | Replicabilidad aplicada del análisis de componentes principales en la investigación científica |
| **Reporte** | [`reports/main.pdf`](reports/main.pdf) (14 páginas, en español) |
| **Academia.edu** | el enlace se añade al publicar el reporte; es la misma versión que `reports/main.pdf` |

## Objetivo

Comprobar si el resultado central de Xu et al. (2009) se puede reproducir con los datos públicos y con un
PCA programado paso a paso. Para eso se reconstruye la matriz de datos desde los registros originales, se
repiten el PCA y el detector, se comparan la varianza explicada, los valores propios, las cargas y las
métricas con las tablas del artículo, y se diagnostican las discrepancias.

## Artículos replicados

- **Xu, W., Huang, L., Fox, A., Patterson, D. y Jordan, M. I. (2009).** *Detecting large-scale system
  problems by mining console logs.* SOSP '09, ACM, pp. 117–132.
  DOI [10.1145/1629575.1629587](https://doi.org/10.1145/1629575.1629587). Artículo principal: Tablas 5 y 7.
- **He, S., Zhu, J., He, P. y Lyu, M. R. (2016).** *Experience Report: System Log Analysis for Anomaly
  Detection.* ISSRE 2016, IEEE, pp. 207–218. DOI [10.1109/ISSRE.2016.21](https://doi.org/10.1109/ISSRE.2016.21).
  Réplica independiente previa: Fig. 9(a).

## Datos

- **Fuente:** Loghub, conjunto **HDFS_v1** (11.2 millones de líneas de registro; 575 061 bloques, 16 838
  anómalos), Zenodo DOI [10.5281/zenodo.8196385](https://doi.org/10.5281/zenodo.8196385).
- **Obtención:** `main.py` descarga `HDFS_v1.zip` (178 MiB) en `data/raw/` y verifica su MD5
  (`76a24b4d9a6164d543fb275f89773260`). No hace falta registrarse.
- **En el repositorio:** solo `data/processed/distinct_vectors.csv`, una tabla agregada con los 589 vectores
  de conteo distintos y su multiplicidad. Basta para rehacer el PCA sin descargar nada (ver el cuaderno).
- Procedencia, licencia, tamaños y auditoría: [`docs/datos.md`](docs/datos.md).

## Requisitos

- **Python 3.12** (fijado en `.python-version`) con las versiones exactas de `requirements.txt`.
- Unos 2 GB libres en disco para los datos crudos descomprimidos.
- Para abrir el cuaderno: JupyterLab (`pip install jupyterlab`).

## Instalación

```bash
git clone https://github.com/amc42357/pca-log-anomaly-replication.git
cd pca-log-anomaly-replication
python3.12 -m venv .venv
source .venv/bin/activate          # en Windows: .venv\Scripts\activate
pip install -r requirements.txt
```

## Ejecución

Orden recomendado. Todas las rutas son relativas a la raíz del repositorio.

| paso | comando | qué produce | tiempo aprox. |
|---|---|---|---|
| 1. Recorrido guiado (sin descargar datos) | `jupyter lab notebooks/01_pca_paso_a_paso.ipynb` | PCA a mano, contraste con `results/t2_varianza.csv`, $k$ = 4 | 10 s |
| 2. Análisis completo | `python main.py` | descarga y verifica los datos y escribe `results/` y `figures/` | 2–3 min |

`python main.py --list` muestra los pasos del análisis y qué escribe cada uno; `python main.py --from
replicate` empieza en un paso posterior si los datos ya se procesaron. Los pasos aleatorios (*bootstrap*,
particiones) usan la semilla fija 20091011: dos ejecuciones dan las mismas tablas y figuras. El reporte
(`reports/main.tex`) toma sus tablas y figuras directamente de `results/` y `figures/`; se compila con
LuaLaTeX y biber (`cd reports && latexmk -lualatex main.tex`).

## Presentación interactiva en 3D (`web/`)

La exposición del 6 de febrero se hace con una escena 3D en el navegador: una sala de control de HDFS
desde la que se cruza un portal hacia los datos vistos por el PCA. Son diez niveles, uno por apartado que
piden las II Jornadas (título, planteamiento, objetivo e hipótesis, metodología, resultados y conclusiones).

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

## Estructura del repositorio

```text
.
├── README.md                 este documento
├── LICENSE                   licencia MIT del código
├── LICENSE-CONTENIDO.md      licencia CC BY 4.0 del texto y las figuras; datos de terceros
├── main.py                   punto de entrada del análisis (datos → réplica → sensibilidad → diagnóstico)
├── requirements.txt          dependencias con versiones exactas
├── data/
│   ├── raw/                  HDFS_v1.zip y su contenido (se descargan; fuera de git)
│   └── processed/            matriz bloque × evento (se regenera) y distinct_vectors.csv (versionado)
├── notebooks/
│   └── 01_pca_paso_a_paso.ipynb   recorrido del PCA desde un kernel limpio
├── src/                      módulos del análisis (código en inglés)
│   ├── log_parsing.py        plantillas de mensaje → matriz bloque × evento
│   ├── data.py               verificación del zip, parser y auditoría frente a Loghub (t1)
│   ├── pca_manual.py         PCA paso a paso, TF-IDF, umbral Q y error de predicción (SPE)
│   ├── common.py             variantes de variables; filas de la Tabla 7 ↔ códigos de Loghub
│   ├── paper_reference.py    cifras de los artículos, con página y tabla
│   ├── replicate.py          Tablas 5 y 7, métricas, cargas; figuras f1–f4
│   ├── sensitivity.py        rejilla de diseño, k, columnas, α, cortes, bootstrap; f5–f6
│   ├── raw_diagnosis.py      por qué diverge la variante de conteos crudos (t12–t14)
│   ├── export_web.py         datos de la presentación 3D, contrastados con el reporte
│   └── utils.py              rutas, tablas LaTeX y estilo de figuras
├── results/                  tablas t1–t14 (.csv y .tex) y JSON de auditoría y réplica (generados)
├── figures/                  figuras f1–f6 (PDF y PNG, generadas)
├── web/                      presentación 3D (index.html, js/ fuentes, dist/app.js paquete, css/, data/scene.json)
├── reports/
│   ├── main.tex              fuente del reporte (toma tablas y figuras de results/ y figures/)
│   └── main.pdf              reporte final
└── docs/
    ├── bitacora.md           bitácora de experimentos (ID, fecha, variante, métrica, semilla, estado)
    ├── datos.md              procedencia, licencia, sumas de verificación y auditoría de los datos
    ├── metodos.md            PCA paso a paso, detector SPE/Q y decisiones de diseño
    ├── referencias.bib       bibliografía del reporte
    ├── articulos/README.md   dónde obtener los PDF de los artículos (no se incluyen)
    └── presentacion/         diapositivas de la exposición (.pptx y .pdf)
```

Los datos originales (`data/raw/`) y los derivados (`data/processed/`, `results/`, `figures/`) están
separados. Todo lo derivado se regenera con código; las tablas y figuras del reporte se leen directamente de
`results/` y `figures/`, y las cifras citadas en el texto salen de esos mismos ficheros.

## Resultados principales

| | artículo | réplica |
|---|---|---|
| Componentes para el 95 % de la varianza (conteos) | 4 (Tabla 5) | 4 |
| TF-IDF + L2: anomalías detectadas / falsos positivos | 16 808 / 1 746 | 16 763 / 1 748 |
| TF-IDF + L2: medida F | 0.948 | 0.948 |
| Conteos crudos: detectadas / falsos positivos (29 columnas) | 10 217 / 1 797 | 4 374 / 14 496 |
| Conteos crudos sin la columna E2 (28 columnas; la regla del 95 % da k = 3) | 10 217 / 1 797 | 10 173 / 1 793 |
| Conteos crudos, 29 columnas y k = 5 | 10 217 / 1 797 | 10 360 / 1 796 |
| He et al. (2016): precisión / exhaustividad / F | 0.98 / 0.67 / 0.79 | 0.977 / 0.666 / 0.792 |

- El *parser* reconstruye la matriz de Loghub sin una sola fila distinta.
- El PCA programado a mano coincide con scikit-learn (diferencia máxima de 3 × 10⁻¹¹ en valores propios).
- El resultado principal (TF-IDF + L2) se replica. La variante de conteos crudos depende de decisiones que el
  artículo no documenta: lo que más se acerca es quitar la columna E2 (el artículo dice usar 28 tipos de mensaje
  y describe 29), aunque así k baja a 3; con las 29 columnas y k = 5 también se acerca. Con los datos públicos
  no se puede saber cuál usó. Detalle en la §4.5 del reporte y en `results/t8`, `t12`–`t14`.

## Cómo citar

Morales Carmona, A. (2026). *Replicabilidad del detector de anomalías por PCA de Xu et al. (2009) sobre
los registros de HDFS* [repositorio de código]. https://github.com/amc42357/pca-log-anomaly-replication

Si usa los datos, cite también a Xu et al. (2009) y a Zhu et al. (2023,
Loghub), como pide la licencia del conjunto.

## Licencia

Código bajo MIT ([`LICENSE`](LICENSE)); texto, reporte, figuras y tablas bajo CC BY 4.0. Los datos de
Loghub y los PDF de los artículos no se redistribuyen. Detalle en
[`LICENSE-CONTENIDO.md`](LICENSE-CONTENIDO.md).
