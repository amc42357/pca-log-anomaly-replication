// The ten levels of the talk. Each one answers a section the Jornadas ask for (title, objective,
// hypothesis, method, results, conclusions). Numbers are read from the data, never typed here.
import * as THREE from 'three';
import { GALAXY } from './world.js';

const fmt = (x) => Math.round(x).toLocaleString('es-MX');
const f3 = (x) => x.toFixed(3);
const g = (x, y, z) => new THREE.Vector3(x, y, z).add(GALAXY);
const v = (x, y, z) => new THREE.Vector3(x, y, z);

/** Detection counts of one variant at one significance level, computed from the exported SPE. */
export function detection(data, variant, alphaIndex) {
  const { n, anomalous } = data.vectors;
  const vv = data.variants[variant];
  const q = vv.q[alphaIndex];
  let tp = 0, fp = 0;
  vv.spe.forEach((s, i) => { if (s > q) { tp += anomalous[i]; fp += n[i] - anomalous[i]; } });
  const totalAnom = data.totals.anomalous;
  const precision = tp + fp ? tp / (tp + fp) : 0;
  const recall = tp / totalAnom;
  const f = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
  return { tp, fp, fn: totalAnom - tp, precision, recall, f, k: vv.k, q };
}

export function metricsFromCounts(tp, fp, actual) {
  const precision = tp / (tp + fp), recall = tp / actual;
  return { precision, recall, f: (2 * precision * recall) / (precision + recall) };
}

export const LEVELS = [
  {
    short: 'Título',
    section: 'Título',
    titleCard: true,
    camera: { pos: v(0, 24, 78), target: v(0, 4, -12) },
    room: { rain: 0.3 },
  },
  {
    short: 'Problema',
    section: 'Planteamiento',
    title: 'Millones de líneas, un fallo escondido',
    camera: { pos: v(1.2, 3.3, 15.2), target: v(9.2, 2.8, 13.2) },
    room: { rain: 1, alarm: true },
    body: (d) => `
      <p>Un sistema distribuido escribe millones de líneas de registro. Cuando algo falla, la evidencia está ahí,
      pero <b>nadie puede leerla a mano</b>.</p>
      <div class="stats">
        <div class="stat cyan"><span class="v" data-count="${d.totals.log_lines}">0</span><span class="l">líneas de HDFS</span></div>
        <div class="stat"><span class="v">${fmt(d.totals.blocks)}</span><span class="l">bloques</span></div>
        <div class="stat bad"><span class="v">${fmt(d.totals.anomalous)}</span><span class="l">bloques anómalos (${(100 * d.totals.anomalous / d.totals.blocks).toFixed(1)} %)</span></div>
      </div>
      <p>Xu et al. (2009) proponen detectarlo <b>sin etiquetas</b>: convertir los registros en vectores y señalar los que
      se apartan del comportamiento habitual, con análisis de componentes principales (PCA).</p>`,
  },
  {
    short: 'Objetivo',
    section: 'Objetivo e hipótesis',
    title: '¿Se puede reproducir?',
    camera: { pos: v(0, 6.5, 14), target: v(0, 7, -42) },
    room: { rain: 0.35 },
    body: (d) => `
      <p><b>Objetivo.</b> Reproducir el detector con los datos públicos y un PCA programado paso a paso, y
      explicar cada diferencia. No se busca mejorarlo.</p>
      <p><b>Hipótesis.</b> Con los datos públicos de Loghub y el método que describe el artículo se obtienen sus
      cifras: ${d.paper.k_counts} componentes para el 95 % de la varianza (Tabla 5) y las anomalías detectadas de la Tabla 7.</p>
      <div class="boards">
        <div class="board"><h3>Artículo · Tabla 7</h3>
          <div class="row"><span>TF-IDF detectadas</span><span>${fmt(d.paper.tfidf[0])}</span></div>
          <div class="row"><span>Conteos detectadas</span><span>${fmt(d.paper.raw[0])}</span></div>
          <div class="row"><span>Componentes k</span><span>${d.paper.k_counts}</span></div></div>
        <div class="board"><h3>Réplica</h3>
          <div class="row"><span>TF-IDF detectadas</span><span class="unknown">?</span></div>
          <div class="row"><span>Conteos detectadas</span><span class="unknown">?</span></div>
          <div class="row"><span>Componentes k</span><span class="unknown">?</span></div></div>
      </div>
      <p class="note">Al cruzar el portal entramos a los datos vistos por el PCA.</p>`,
  },
  {
    short: 'Datos',
    section: 'Metodología · 1/4 datos',
    title: 'De texto a números',
    camera: { pos: g(-24, 24, 34), target: g(0, 1, 2) },
    galaxy: { layout: 'city', towers: true, coloring: 'anomaly' },
    body: (d) => `
      <p>Cada bloque de HDFS deja una huella: <b>cuántas veces aparece cada uno de ${d.totals.event_types} tipos de mensaje</b>.</p>
      <p>Los ${fmt(d.totals.blocks)} bloques se reducen a <b>${fmt(d.totals.distinct_vectors)} vectores distintos</b>. Cada torre es uno:
      su altura crece con los bloques que lo comparten (escala logarítmica) y cada piso es un tipo de mensaje.</p>
      <p><b>${d.vectors.n.filter((n, i) => d.vectors.anomalous[i] / n >= 0.5).length} de las ${d.totals.distinct_vectors} huellas son anómalas</b>,
      aunque sólo el ${(100 * d.totals.anomalous / d.totals.blocks).toFixed(1)} % de los bloques lo es: lo normal se repite, lo anómalo es variado.</p>
      <div class="legend"><span style="--c:#38e1ff">normal</span><span style="--c:#ff8a3d">anómalo</span></div>
      <p class="note">El <i>parser</i> reconstruye la matriz de Loghub sin una sola fila distinta. Haz clic en una esfera para ver su huella.</p>`,
  },
  {
    short: 'PCA',
    section: 'Metodología · 2/4 PCA',
    title: 'Pocas direcciones explican casi todo',
    camera: { pos: g(38, 22, 42), target: g(0, 2, 0) },
    galaxy: { layout: 'pca', towersFade: true, axes: true, coloring: 'anomaly' },
    extra: 'variance',
    body: () => `
      <p>Los conteos de un bloque normal están muy correlacionados: una escritura correcta deja tres «Received block»,
      tres «PacketResponder terminating» y tres «addStoredBlock». Por eso los vectores normales <b>viven cerca de un
      subespacio de pocas dimensiones</b>, y el PCA lo encuentra sin etiquetas.</p>
      <p class="note">Ejes: CP1 borrado frente a lectura · CP2 lectura frente a escritura · CP3 verificación periódica
      (cargas TF-IDF + L2, sección 4.2 del reporte).</p>`,
  },
  {
    short: 'Detector',
    section: 'Metodología · 3/4 detector',
    title: 'Lo normal y lo que sobra',
    camera: { pos: g(46, 16, 46), target: g(0, 10, 0) },
    galaxy: { layout: 'residual', towersFade: true, floor: true, threads: true, coloring: 'anomaly', variant: 'tfidf_l2' },
    body: (d) => `
      <p>El piso es el <b>subespacio normal</b>: los primeros k = ${d.variants.tfidf_l2.k} componentes.</p>
      <p>La altura de cada esfera es su <b>error de predicción al cuadrado (SPE)</b>: lo que el patrón normal no explica,
      medido en las ${d.totals.event_types - d.variants.tfidf_l2.k} dimensiones restantes (escala logarítmica).</p>
      <p>Las esferas naranjas, las anómalas, cuelgan de hilos largos: <b>no se parecen a ninguna combinación habitual</b>.</p>`,
  },
  {
    short: 'Umbral Q',
    section: 'Metodología · 4/4 umbral',
    title: 'El techo láser: el umbral Q',
    camera: { pos: g(44, 42, 50), target: g(-2, 9, 0) },
    galaxy: { layout: 'residual', towersFade: true, floor: true, threads: true, ceiling: true, coloring: 'detection', variant: 'tfidf_l2' },
    extra: 'alpha',
    body: () => `
      <p>Lo que cruza el techo se marca como anomalía. El techo es el estadístico <b>Q de Jackson y Mudholkar</b> al nivel
      de significancia α; el artículo usa α = 0.001.</p>`,
  },
  {
    short: 'Misterio',
    section: 'Resultados · el misterio',
    title: 'El misterio de la columna que sobra',
    camera: { pos: g(44, 44, 50), target: g(-2, 9, 0) },
    galaxy: { layout: 'residual', towersFade: true, floor: true, threads: true, ceiling: true, coloring: 'detection', variant: 'raw29' },
    extra: 'mystery',
    body: (d) => `
      <p>Con <b>conteos crudos</b> el detector falla. El artículo dice usar <b>${d.paper.message_types_text} tipos de mensaje</b> y describe
      <b>${d.totals.event_types}</b>. ¿Cuál sobra?</p>
      <p class="note">Posiciones: el mismo mapa. Alturas y techo: los de cada variante, a α = 0.001.</p>`,
  },
  {
    short: 'Resultados',
    section: 'Resultados',
    title: 'Marcador final',
    camera: { pos: g(0, 40, 60), target: g(0, 8, 0) },
    galaxy: { layout: 'residual', towersFade: true, floor: true, threads: true, ceiling: true, coloring: 'detection', variant: 'tfidf_l2' },
    extra: 'results',
    body: (d) => `
      <p>${d.table7_exact[0]} de ${d.table7_exact[1]} filas de la Tabla 7 coinciden exactas con TF-IDF + L2.</p>`,
  },
  {
    short: 'Conclusiones',
    section: 'Conclusiones',
    title: 'Qué se aprendió',
    camera: { pos: v(0, 30, 84), target: v(0, 3, -12) },
    room: { rain: 0.15, calm: true },
    body: (d) => `
      <p><b>1. Resultado principal: replicable y robusto.</b> TF-IDF + L2 da F = ${f3(d._tfidf.f)} frente a
      ${d.paper.f_tfidf.toFixed(3)}.</p>
      <p><b>2. Conteos crudos: sólo con decisiones no documentadas.</b> Quitar E2 o usar k = 5 acerca el resultado; con los
      datos públicos no se puede saber cuál tomó el artículo.</p>
      <p><b>3. He et al. (2016) también se reproduce</b> (${d.he2016.replication.join(' / ')} frente a ${d.he2016.paper.join(' / ')}).</p>
      <p><b>4. Supuestos.</b> El umbral Q no controla la tasa de falsas alarmas en datos de conteo y la evaluación del artículo
      es dentro de muestra.</p>
      <p class="note">Código, datos y reporte: github.com/amc42357/pca-log-anomaly-replication</p>`,
  },
];
