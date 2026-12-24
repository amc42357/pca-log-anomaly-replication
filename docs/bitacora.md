# Bitácora de experimentos

Registro de cada experimento del análisis: qué se corrió, con qué variante, qué métrica se mira, la semilla
y en qué quedó. Todos los resultados se regeneran con `python main.py`; la columna «salida» dice dónde
quedan. Los pasos aleatorios usan la semilla 20091011.

| ID | fecha | experimento | variante o modelo | métrica principal | resultado | semilla | salida | estado |
|---|---|---|---|---|---|---|---|---|
| X01 | 2026-11-24 | Reconstrucción y auditoría de los datos | *parser* propio frente a la matriz de Loghub | filas distintas | 0 de 575 061 bloques | — | `results/t1_datos.*`, `auditoria.json` | cerrado |
| X02 | 2026-11-24 | PCA paso a paso frente a scikit-learn | conteos, TF-IDF + L2, TF-IDF | diferencia máxima en λ | ≤ 3.2 × 10⁻¹¹ | — | `results/validacion_sklearn.json` | cerrado |
| X03 | 2026-11-24 | Tabla 5 de Xu et al.: número de componentes | regla del 95 % | k | conteos 4 (= artículo); TF-IDF + L2 5 | — | `results/t2_varianza.*` | cerrado |
| X04 | 2026-11-24 | Tabla 7 de Xu et al.: anomalías por tipo | TF-IDF + L2 | VP / FP, F | 16 763 / 1 748, F 0.948 (artículo 16 808 / 1 746, 0.948) | — | `results/t3_tabla7.*`, `t4_metricas.*` | replicado |
| X05 | 2026-11-24 | Tabla 7, variante de conteos crudos | 29 columnas, k = 4 | VP / FP | 4 374 / 14 496 (artículo 10 217 / 1 797) | — | `results/t3_tabla7.*`, `t4_metricas.*` | diverge → X11 |
| X06 | 2026-11-24 | Réplica de He et al. (2016), Fig. 9(a) | conteos con TF-IDF, sin normalizar | precisión / exhaustividad / F | 0.977 / 0.666 / 0.792 (artículo 0.98 / 0.67 / 0.79) | — | `results/t4_metricas.*` | replicado |
| X07 | 2026-11-25 | Rejilla de preprocesamiento | 5 representaciones × centrado × c_α | F | mejor: TF-IDF + L2 centrado; estandarizar exige 16 componentes | — | `results/t6_rejilla.*` | cerrado |
| X08 | 2026-11-25 | Número de componentes | k = 1…12 | F | conteos: F 0.245 / 0.715 / 0.935 con k = 4 / 5 / 6 | — | `results/t7_k.*`, `figures/f5_k.*` | cerrado |
| X09 | 2026-11-25 | Supuesto gaussiano del umbral Q | α de 0.05 a 10⁻⁵ | FP / bloques normales frente a α | conteos: 2.6 % con α = 0.001 (no lo controla); TF-IDF + L2: 0.35 % con α = 0.01 | — | `results/t9_alfa.*`, `figures/f6_alfa.*` | cerrado |
| X10 | 2026-11-26 | Corte de la muestra | permutación, mitades cronológicas, mitad al azar | F fuera de muestra | al azar 0.949; cronológico 0.10–0.13 (deriva del patrón normal) | 20091011 | `results/t10_corte.*` | cerrado |
| X11 | 2026-11-26 | Diagnóstico de la variante de conteos crudos | omitir cada columna; k = 3, 4, 5 | distancia L1 al perfil de Xu | sin E2: 100 (k = 3); 29 columnas y k = 5: 265; ninguna reproduce k = 4 con n = 28 | — | `results/t8_columnas.*`, `t12`–`t14`, `diagnostico_raw.json` | no identificable |
| X12 | 2026-11-26 | Incertidumbre muestral | *bootstrap* de bloques, 300 réplicas | IC 95 % de F | conteos 0.245 [0.240, 0.251]; TF-IDF + L2 0.948 [0.946, 0.951]; k estable al 100 % | 20091011 | `results/t11_bootstrap.*` | cerrado |
| X13 | 2026-12-03 | Reproducción desde una copia nueva | clon del repositorio, `pip install -r requirements.txt`, `python main.py` | ficheros idénticos | 34 tablas y JSON y 12 figuras idénticos byte a byte (sólo cambia el tiempo registrado) | 20091011 | todo `results/` y `figures/` | cerrado |
| X14 | 2026-12-23 | Umbral Q frente a umbral empírico | percentil 99 del SPE (error de reconstrucción) | precisión / exhaustividad / F | TF-IDF + L2: 1.000 / 0.307 / 0.470 (Q: 0.906 / 0.996 / 0.948); marca a lo sumo el 1 % y hay 2.93 % de anómalos | — | `results/t15_umbral.*` | cerrado |
| X15 | 2026-12-23 | Repetición completa desde los datos crudos | `python main.py`, con el paso X14 añadido | ficheros idénticos | tablas t1–t14 y 12 figuras sin cambios | 20091011 | todo `results/` y `figures/` | cerrado |

## Decisiones que salieron de los experimentos

- **X05 → X11.** La divergencia de los conteos crudos no es ruido: el *bootstrap* (X12) da k = 4 en todas las
  réplicas. Se buscó la causa columna por columna. Lo que más se acerca es omitir E2, que haría coherente el
  n = 28 de la Tabla 5, pero así k baja a 3. Con los datos públicos no se puede saber qué decisión tomó el
  artículo.
- **X09.** Con conteos, el umbral Q no controla la tasa de falsas alarmas. Por eso el reporte no compara α
  nominales, sino tasas observadas.
- **X10.** El artículo evalúa dentro de la muestra. Con una partición cronológica el detector se degrada, y se
  reporta como limitación, no como fallo de la réplica.
