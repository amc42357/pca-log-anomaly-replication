# Licencias del repositorio

Copyright © 2026 Armando Morales Carmona.

Este repositorio es un trabajo académico del Doctorado en Investigación e Inteligencia Artificial del
Colegio Universitario Científico de Datos (COCID), materias DI102 · Fundamentos matemáticos para la IA y DI104 · Programación avanzada para ciencia de datos. Se publica para que la evaluación y
cualquier réplica posterior sean verificables. No representa una postura oficial de la institución.

## Código — MIT

`src/`, `notebooks/`, `main.py` y `web/` (`web/dist/app.js` incluye three.js r187 y troika-three-text, MIT; pmndrs/postprocessing, Zlib, y N8AO, ISC, de sus autores, con sus avisos al final del archivo; las tipografías de `web/fonts/` son OFL 1.1, con su licencia en la misma carpeta): licencia MIT (texto completo en [`LICENSE`](LICENSE)).

## Texto, figuras y resultados — CC BY 4.0

`reports/` (reporte y PDF), `docs/` (salvo el código), `figures/`, `results/` y las diapositivas: [Creative Commons Atribución 4.0 Internacional (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/deed.es)
([texto legal](https://creativecommons.org/licenses/by/4.0/legalcode.es)). Se pueden copiar, adaptar y
redistribuir citando la autoría, el título y el enlace a este repositorio, e indicando si hubo cambios.

## Material de terceros

- **Datos:** Loghub HDFS_v1 (Zenodo, DOI [10.5281/zenodo.8196385](https://doi.org/10.5281/zenodo.8196385)). Zenodo los publica con CC BY 4.0, y la [licencia de Loghub](https://github.com/logpai/loghub/blob/master/LICENSE) los declara de libre uso para investigación o trabajo académico, citando a Loghub (Zhu et al., 2023) y, para HDFS, a Xu et al. (2009). Aquí **no se redistribuyen**: `main.py` los descarga y verifican su MD5. El único derivado incluido es `data/processed/distinct_vectors.csv`, una tabla agregada (589 vectores de conteo distintos con su multiplicidad).
- **Artículos replicados:** los PDF tienen derechos de sus editoriales y no se incluyen; ver `docs/articulos/README.md`.
- **Dependencias de Python:** se instalan desde PyPI con sus propias licencias (BSD, MIT, PSF); no se redistribuyen.

## Uso académico

Si reutiliza este trabajo en una tarea, tesis o artículo, cítelo (autor, año, título y enlace a este repositorio) y cite
también las fuentes originales. Presentar este material como propio sin atribución es plagio, aunque la
licencia permita copiarlo.
