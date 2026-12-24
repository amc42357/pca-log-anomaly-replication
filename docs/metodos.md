# Métodos

Resumen de lo que hace cada script y de las decisiones que el artículo no fija. Todas las cifras
citadas están en `results/`; las del artículo, en `src/paper_reference.py` (con página y tabla).

## 1. Matriz de conteos (F1, `src/data.py`, `src/log_parsing.py`)

1. Cada línea de `HDFS.log` tiene la forma `fecha hora pid nivel componente: contenido`.
2. El contenido se compara con las 29 plantillas de Loghub, de la más específica a la menos
   (más caracteres constantes primero); `[*]` es comodín.
3. Se extraen los identificadores `blk_-?\d+` del contenido; la línea suma 1 en la celda
   (bloque, plantilla). Es la construcción de Xu et al. (2009, Sec. 4.2): agrupar los mensajes
   por identificador (*message group*) y contar tipos.
4. Resultado: matriz entera 575 061 × 29, idéntica bloque a bloque a la de Loghub.

## 2. Variables (`src/common.py`)

| variante | fórmula | papel |
|---|---|---|
| `raw` | conteos $y_{ij}$ | columna «Raw» de la Tabla 7 de Xu |
| `tfidf_l2` | $w_{ij}=y_{ij}\log(N/\mathrm{df}_j)$, luego cada fila a norma 1 | columna «TF-IDF» de la Tabla 7 |
| `tfidf` | TF-IDF sin normalizar filas | lo que hace *loglizer* (He et al., 2016) |
| `l2`, `tfidf_literal` | sólo norma 1; IDF con $n$ = nº de tipos | casos de sensibilidad |

$N$ = número de bloques y $\mathrm{df}_j$ = bloques en que aparece el evento $j$. La lectura
«literal» del artículo ($\log(n/\mathrm{df}_j)$ con $n$ = 29) da resultados muy alejados
(tabla t6), así que se adopta la forma estándar con $N$ = bloques.

## 3. PCA paso a paso (F2, `src/pca_manual.py`)

1. Centrado $X_c = X - \bar{x}$ (Xu centra; sin centrar, TF-IDF + L2 baja de F = 0.948 a 0.662, tabla t6).
2. Escalado opcional $Z = X_c/s$ (PCA de correlación). Xu **no** estandariza: con conteos la
   escala es común (número de mensajes) y estandarizar inflaría eventos raros; t6 lo confirma
   (con *z* se necesitan 16 componentes y la exhaustividad cae a 0.38).
3. Covarianza $S = Z^\top Z/(N-1)$, con $N$ el número de bloques.
4. Descomposición espectral $S v_k = \lambda_k v_k$ con `numpy.linalg.eigh` (simétrica).
5. Orden descendente de $\lambda_k$; varianza explicada $\lambda_k/\sum\lambda$ y acumulada.
6. Convención de signo: la carga de mayor valor absoluto de cada $v_k$ es positiva.
7. Puntuaciones $T = ZV$; verificaciones: traza, ortonormalidad, $\operatorname{var}(T_k)=\lambda_k$,
   reconstrucción y, en matrices pequeñas, SVD ($\lambda_k=\sigma_k^2/(n-1)$).

Validación contra `sklearn.decomposition.PCA(svd_solver="full")` en las tres matrices reales
(`results/validacion_sklearn.json`): diferencia máxima en valores propios ≤ 3.2e-11, coseno
mínimo entre ejes ≥ 0.9999999999999987.

## 4. Detector de subespacio (Xu et al., 2009, Sec. 5; Lakhina et al., 2004)

- **Subespacio normal** $S_d$: los primeros $k$ componentes, con $k$ mínimo tal que la varianza
  acumulada ≥ 95 % (Tabla 5 de Xu). Recoge las correlaciones fuertes del flujo normal (p. ej., un
  bloque escrito sin problemas deja tres «Received block», tres «PacketResponder terminating» y tres
  «addStoredBlock»).
- **Subespacio residual** $S_a$: los $p-k$ restantes. $P$ = matriz $p\times k$ de los primeros ejes.
- **Estadístico** $\mathrm{SPE}(y)=\lVert(I-PP^\top)(y-\bar{y})\rVert^2$, la energía que el patrón
  normal no explica.
- **Umbral** $Q_\alpha$ de Jackson y Mudholkar (1979), con $\phi_i=\sum_{j>k}\lambda_j^i$,
  $h_0 = 1-\tfrac{2\phi_1\phi_3}{3\phi_2^2}$ y $c_\alpha$ el percentil $1-\alpha$ de la normal estándar:
  $Q_\alpha=\phi_1\left[\tfrac{c_\alpha\sqrt{2\phi_2h_0^2}}{\phi_1}+1+\tfrac{\phi_2h_0(h_0-1)}{\phi_1^2}\right]^{1/h_0}$.
  $\alpha$ = 0.001 (Xu, Sec. 5). *loglizer* usa $c_\alpha$ = 3.2905 (valor de dos colas); ambos se
  reportan.
- Un bloque es anómalo si $\mathrm{SPE}>Q_\alpha$. Como en Xu, el modelo se ajusta y evalúa sobre
  todos los bloques (no supervisado); las etiquetas sólo se usan para medir.

## 5. Contraste y sensibilidad (F3)

| salida | qué responde |
|---|---|
| t2, f1 | valores propios y sedimentación; $k$ al 95 % (Tabla 5 de Xu: $n$ = 28, $k$ = 4) |
| t3, f4 | detecciones por fila de la Tabla 7 (correspondencia código Loghub → fila **inferida** por conteos, `src/common.py`) |
| t4 | precisión, exhaustividad y F frente a Xu (derivadas de su Tabla 7) y He et al. (Fig. 9(a)) |
| t5, f2 | cargas del subespacio normal: qué representa cada componente |
| t6 | rejilla ponderación × normalización × centrado × $c_\alpha$ |
| t7, f5 | $k$ = 1…12 |
| t8 | detector Raw sin una columna (Xu dice $n$ = 28; tenemos 29) |
| t9, f6 | $\alpha$ nominal frente a tasa de falsas alarmas observada (supuesto gaussiano del umbral) |
| t10 | permutación de filas, mitades cronológicas, mitad al azar, ajuste sólo con normales |
| t11 | *bootstrap* de bloques (300 réplicas, semilla 20091011) |
| t15 | umbral Q frente al percentil 99 del error de reconstrucción |
| t12–t14 | diagnóstico de la divergencia Raw (`src/raw_diagnosis.py`) |

## 6. Corte transversal, no serie de tiempo

La observación es el **bloque**, no el instante: cada fila agrega todos los mensajes de un
identificador durante su vida, sin importar cuándo ocurrieron. El PCA se hace sobre 575 061
observaciones intercambiables. Evidencia: permutar las filas al azar no cambia nada (diferencia
máxima de valores propios 6.8e-13 y mismas detecciones, t10). No hay autocorrelación entre filas
que el PCA ignore indebidamente, porque no hay un índice temporal en la matriz.

Qué se pierde al no modelar el tiempo:

- el **orden** de los mensajes dentro de un bloque (un «Deleting» antes de un «Received» no se
  distingue del orden inverso);
- la **simultaneidad** entre bloques (un incidente que afecta a muchos bloques a la vez sólo se ve
  como muchos bloques anómalos sueltos);
- la **deriva**: el patrón normal se supone estable durante todo el registro. t10 muestra que no lo es
  del todo: ajustar con la primera mitad cronológica y evaluar la segunda da precisión 0.054 (frente
  a 0.907 con una mitad al azar), y la tasa de anomalías pasa de 3.5 % a 2.3 % entre mitades.
  Es una limitación del diseño de Xu (ajuste y evaluación sobre los mismos datos), no un error de
  usar PCA en series de tiempo.
