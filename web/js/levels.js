// The ten levels of the presentation: title, problem, objective and hypothesis, method, results and
// conclusions. Numbers are read from the data, never typed here.
import * as THREE from 'three';
import { GALAXY } from './world.js';

const fmt = (x) => Math.round(x).toLocaleString('es-MX');
const f3 = (x) => x.toFixed(3);
const g = (x, y, z) => new THREE.Vector3(x, y, z).add(GALAXY);
const v = (x, y, z) => new THREE.Vector3(x, y, z);

/** Detection counts of one variant at one significance level, computed from the exported SPE. */
export function detection(data, variant, alphaIndex, k) {
  const { n, anomalous } = data.vectors;
  const vv = data.variants[variant];
  const kk = k ?? vv.k;
  const t = vv.by_k?.[kk] ?? vv;   // per-k tables when available (sliders), the variant's own k otherwise
  const q = t.q[alphaIndex];
  let tp = 0, fp = 0;
  t.spe.forEach((s, i) => { if (s > q) { tp += anomalous[i]; fp += n[i] - anomalous[i]; } });
  const totalAnom = data.totals.anomalous;
  const precision = tp + fp ? tp / (tp + fp) : 0;
  const recall = tp / totalAnom;
  const f = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
  return { tp, fp, fn: totalAnom - tp, precision, recall, f, k: kk, q };
}

export function metricsFromCounts(tp, fp, actual) {
  const precision = tp / (tp + fp), recall = tp / actual;
  return { precision, recall, f: (2 * precision * recall) / (precision + recall) };
}


// ---------------------------------------------------------------- annotation helpers (all numbers from the data)
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const argmax = (n, f) => { let best = -1, bv = -Infinity; for (let i = 0; i < n; i++) { const v = f(i); if (v > bv) { bv = v; best = i; } } return best; };
const isAnom = (d, i) => d.vectors.anomalous[i] / d.vectors.n[i] >= 0.5;
const shortLabel = (d, e) => (d.event_labels[e] ?? '').split(' ').slice(0, 4).join(' ');
const footprint = (d, i, max = 7) => d.vectors.counts[i].map((c, j) => [c, d.events[j]]).filter(([c]) => c > 0)
  .sort((a, b) => b[0] - a[0]).slice(0, max).map(([c, e]) => `${e}×${c}`).join(' · ');
/** The events where footprint i differs most from footprint ref, written as "E13 0→3 («Receiving empty packet…»)". */
function differs(d, i, ref, max = 2) {
  const out = [];
  d.vectors.counts[i].forEach((c, j) => { const r = d.vectors.counts[ref][j]; if (c !== r) out.push({ e: d.events[j], c, r }); });
  out.sort((a, b) => Math.abs(b.c - b.r) - Math.abs(a.c - a.r));
  return out.slice(0, max).map((o) => `${o.e} ${o.r}→${o.c}${shortLabel(d, o.e) ? ` («${shortLabel(d, o.e)}»)` : ''}`).join(' · ');
}
const top = (w, i) => w.positionOf(i).add(V(0, w.scale[i] + 0.2, 0));
const pct = (a, b) => (100 * a / b).toFixed(1);

export const LEVELS = [
  {
    short: 'Título',
    section: 'Título',
    titleCard: true,
    camera: { pos: v(0, 24, 78), target: v(0, 4, -12) },
    room: { rain: 0 },   // the cover stays calm: no falling streaks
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
    extra: 'explore',
    callouts: (d, w) => {
      const n = d.vectors.n.length, common = argmax(n, (i) => d.vectors.n[i]);
      const bad = argmax(n, (i) => (isAnom(d, i) ? d.vectors.n[i] : -1));
      return [
        { anchor: top(w, common), color: '#38e1ff', offset: V(4, 9, 4), title: `${fmt(d.vectors.n[common])} bloques comparten esta huella`,
          body: `${pct(d.vectors.n[common], d.totals.blocks)} % de todos los bloques: asignar, escribir 3 réplicas y borrar.\n${footprint(d, common)}` },
        { anchor: top(w, bad), color: '#ff8a3d', offset: V(-14, 10, 6), title: `${fmt(d.vectors.anomalous[bad])} bloques anómalos con esta otra`,
          body: `difiere de la huella normal en ${differs(d, bad, common)}` },
      ];
    },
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
    callouts: (d, w) => {
      const n = d.vectors.n.length, pc = d.vectors.pc;
      const common = argmax(n, (i) => d.vectors.n[i]);
      const far = argmax(n, (i) => (isAnom(d, i) ? Math.hypot(...pc[i]) : -1));
      return [
        { anchor: top(w, common), color: '#38e1ff', offset: V(6, 10, 6), title: 'Lo normal se repite',
          body: `esta esfera sola reúne el ${pct(d.vectors.n[common], d.totals.blocks)} % de los bloques; las normales quedan juntas.` },
        { anchor: top(w, far), color: '#ff8a3d', offset: V(-16, 8, 4), title: 'Lo anómalo se dispersa',
          body: 'huellas raras, lejos del grupo: el PCA las aparta sin conocer las etiquetas.' },
      ];
    },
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
    extra: 'kExplore',
    callouts: (d, w) => {
      const n = d.vectors.n.length, spe = w.currentSpe();
      const common = argmax(n, (i) => d.vectors.n[i]);
      const hi = argmax(n, (i) => spe[i]);
      return [
        { anchor: top(w, common), color: '#38e1ff', offset: V(8, 6, 8), title: `SPE = ${spe[common].toExponential(1)}`,
          body: 'el patrón normal la explica casi por completo: se queda pegada al piso.' },
        { anchor: top(w, hi), color: '#ff8a3d', offset: V(-15, 4, 6), title: `SPE = ${spe[hi].toPrecision(2)}`,
          body: `${fmt(d.vectors.n[hi])} bloque${d.vectors.n[hi] === 1 ? '' : 's'}, ${fmt(d.vectors.anomalous[hi])} anómalo${d.vectors.anomalous[hi] === 1 ? '' : 's'}: ninguna combinación normal se le parece.` },
      ];
    },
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
    callouts: (d, w) => {
      const n = d.vectors.n.length, spe = w.currentSpe(), q = w.threshold();
      const fa = argmax(n, (i) => (spe[i] > q ? d.vectors.n[i] - d.vectors.anomalous[i] : -1));
      const miss = argmax(n, (i) => (spe[i] <= q ? d.vectors.anomalous[i] : -1));
      const common = argmax(n, (i) => d.vectors.n[i]);
      const out = [{ anchor: w.ceilingPoint(), color: '#ff6b78', offset: V(2, 7, 2), title: `Umbral Q = ${q.toPrecision(3)}`,
        body: 'cada esfera por encima del techo dispara una alarma.' }];
      if (fa >= 0 && d.vectors.n[fa] - d.vectors.anomalous[fa] > 0) out.push({ anchor: top(w, fa), color: '#ff5cf0', offset: V(-16, 6, 4),
        title: `Falsa alarma: ${fmt(d.vectors.n[fa] - d.vectors.anomalous[fa])} bloques normales`, body: `cruzan el techo; difieren de lo habitual en ${differs(d, fa, common, 1)}` });
      if (miss >= 0 && d.vectors.anomalous[miss] > 0) out.push({ anchor: top(w, miss), color: '#ff8a3d', offset: V(10, -4, 10),
        title: `No detectada: ${fmt(d.vectors.anomalous[miss])} bloques anómalos`, body: 'su SPE queda bajo el techo.' });
      return out;
    },
    body: () => `
      <p>Lo que cruza el techo se marca como anomalía. El techo es el estadístico <b>Q de Jackson y Mudholkar</b> al nivel
      de significancia α; el artículo usa α = 0.001.</p>`,
  },
  {
    short: 'Misterio',
    section: 'Resultados · el misterio',
    title: 'El misterio de la columna que sobra',
    camera: { pos: g(44, 44, 50), target: g(-2, 9, 0) },
    galaxy: { layout: 'residual', towersFade: true, floor: true, threads: true, ceiling: true, coloring: 'detection', variant: 'raw29', strip: true },
    extra: 'mystery',
    callouts: (d, w) => {
      const n = d.vectors.n.length, q = w.threshold(), e2 = d.events.indexOf('E2');
      const v = { spe: w.currentSpe(), k: w.currentK() };
      const s = detection(d, w.variant, w.alphaIndex, w.currentK());
      if (w.variant === 'raw29' && w.currentK() === d.variants.raw29.k) {
        const byE2 = {};
        for (let i = 0; i < n; i++) if (v.spe[i] > q) { const k = d.vectors.counts[i][e2]; byE2[k] = (byE2[k] ?? 0) + d.vectors.n[i] - d.vectors.anomalous[i]; }
        const [val, fp] = Object.entries(byE2).sort((a, b) => b[1] - a[1])[0];
        const anchorI = argmax(n, (i) => (v.spe[i] > q && d.vectors.counts[i][e2] === +val ? d.vectors.n[i] - d.vectors.anomalous[i] : -1));
        return [{ anchor: top(w, anchorI), color: '#ff5cf0', offset: V(-17, 8, 6), title: `${fmt(fp)} de ${fmt(s.fp)} falsas alarmas`,
          body: `son bloques normales con E2 = ${val} («${shortLabel(d, 'E2')}»): el escáner periódico, no la escritura.` }];
      }
      const best = argmax(n, (i) => (v.spe[i] > q ? d.vectors.anomalous[i] : -1));
      return [{ anchor: top(w, best), color: '#ffc247', offset: V(-17, 8, 6),
        title: `${w.variant === 'raw28' ? 'Sin E2' : '29 columnas'}, k = ${v.k}: ${fmt(s.tp)} / ${fmt(s.fp)}`,
        body: `detectadas / falsas alarmas; el artículo: ${fmt(d.paper.raw[0])} / ${fmt(d.paper.raw[1])}. ${w.variant === 'raw28' && v.k === d.variants.raw28.k ? `La regla del 95 % da entonces k = ${v.k}.` : 'El detector de conteos es inestable respecto de k.'}` }];
    },
    body: (d) => `
      <p>Con <b>conteos crudos</b> el detector falla. El artículo dice usar <b>${d.paper.message_types_text} tipos de mensaje</b> y describe
      <b>${d.totals.event_types}</b>. ¿Cuál sobra?</p>
      <p class="note">Posiciones: el mismo mapa. Alturas y techo: los de cada variante, a α = 0.001.</p>`,
  },
  {
    short: 'Resultados',
    section: 'Resultados',
    title: 'Marcador final',
    camera: { pos: g(7, 11, 64), target: g(7, 8.5, 16) },
    galaxy: { layout: 'pca', towersFade: true, coloring: 'detection', variant: 'tfidf_l2', scoreboard: true, points: false },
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
      <p class="note">Código, datos y artículo: <a href="https://github.com/amc42357/pca-log-anomaly-replication">github.com/amc42357/pca-log-anomaly-replication</a></p>`,
  },
];
