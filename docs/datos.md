# Datos: procedencia, licencia y reconstrucción

## Qué datos son

Registros de consola (*console logs*) del sistema de archivos distribuido de Hadoop (HDFS) que
Xu et al. (2009) generaron en un clúster de Amazon EC2 con cargas de trabajo de referencia y
etiquetaron a mano con reglas por tipo de problema. El artículo describe 203 nodos y 48 horas
(Sec. 6.3; cifras transcritas en `src/paper_reference.py`). La versión pública es el conjunto
**HDFS_v1** de **Loghub**, la colección de registros mantenida por el grupo LOGPAI (Zhu et al., 2023).

| campo | valor |
|---|---|
| repositorio | Zenodo, registro 8196385 (DOI [10.5281/zenodo.8196385](https://doi.org/10.5281/zenodo.8196385)), publicado el 2023-07-31 |
| fichero | `HDFS_v1.zip`, 186 645 559 bytes (178 MiB) |
| MD5 (publicado por Zenodo) | `76a24b4d9a6164d543fb275f89773260` |
| SHA-256 (calculado aquí) | `04f919f2185821f23f045dca611a7586429bdabc601bd7b43f30005f8e289b01` |
| licencia | CC BY 4.0 (campo `license` del registro de Zenodo); el `LICENSE` del repositorio de Loghub en GitHub (<https://github.com/logpai/loghub>) lo declara «libremente disponible para trabajo de investigación o académico», pide remitir a ese repositorio y citar el artículo de Loghub, e incluir su aviso en las copias de los datos (comprobado el 2026-11-27) |
| citación pedida | Xu et al. (2009) y Zhu et al. (2023), según el `README.md` del zip |
| tamaño descomprimido | 1 828 043 147 bytes (1.7 GiB); `HDFS.log` ocupa 1 577 982 906 bytes |
| rango temporal de `HDFS.log` | primera línea `081109 203518`, última `081111 111628` (9–11 nov 2008) |

Contenido del zip:

| fichero | uso en la réplica |
|---|---|
| `HDFS.log` | registro crudo; lo analizamos con nuestro propio *parser* (`src/log_parsing.py`) |
| `preprocessed/HDFS.log_templates.csv` | las 29 plantillas de mensaje (E1–E29) |
| `preprocessed/anomaly_label.csv` | etiqueta normal/anómalo de cada bloque |
| `preprocessed/Event_occurrence_matrix.csv` | matriz de Loghub; sólo para auditar la nuestra y leer el código de tipo de anomalía |
| `preprocessed/Event_traces.csv`, `HDFS.npz` | no se usan (`data.py` no extrae el `.npz`) |

## Cómo descargar

```bash
curl -L -o data/raw/HDFS_v1.zip "https://zenodo.org/api/records/8196385/files/HDFS_v1.zip/content"
md5 -q data/raw/HDFS_v1.zip      # macOS; en Linux: md5sum
# debe dar 76a24b4d9a6164d543fb275f89773260
```

`main.py` hace la descarga si falta el fichero y aborta si el MD5 no coincide. `src/data.py`
descomprime en `data/raw/HDFS_v1/`.

## Qué se versiona y qué no

- **No** se versionan el zip, el log crudo ni la matriz completa (`data/raw/`, `data/processed/*.npz`):
  pesan 1.8 GB y se regeneran con el MD5 de arriba. Están en `.gitignore`.
- **Sí** se versiona `data/processed/distinct_vectors.csv` (36 KB): los 589 vectores de conteo distintos
  con su multiplicidad y cuántos bloques anómalos tiene cada uno. Con ese fichero se reconstruye la
  matriz de 575 061 filas sin descargar nada (cada fila repetida `n_blocks` veces), aunque se pierde
  el identificador de bloque y el código de tipo de anomalía. SHA-256:
  `d2ab91c2ea5e8490351d09b7f0035072bb7204fef7c8ec15a9ee2d9e2ea004a3`.

## Reconstrucción y auditoría (`results/auditoria.json`)

| comprobación | resultado |
|---|---|
| líneas de `HDFS.log` | 11 175 629 |
| líneas sin plantilla / sin bloque / con varios bloques | 0 / 0 / 0 |
| bloques obtenidos por nuestro *parser* | 575 061 |
| bloques en la matriz de Loghub | 575 061 (todos en ambas) |
| bloques con vector distinto al de Loghub | **0** |
| tipos de evento con algún conteo | 29 de 29 |
| bloques anómalos | 16 838 (2.93 %) |
| vectores distintos | 589 (9 con etiquetas mezcladas) |

Frente a lo que describen los artículos (tabla `results/t1_datos`): Xu et al. reportan
11 197 954 mensajes con identificador de bloque, 575 139 bloques, 16 916 anomalías y 680 vectores
distintos; He et al. (2016) reportan exactamente nuestras cifras de mensajes (11 175 629), bloques
(575 061) y anomalías (16 838). La versión pública tiene, pues, 22 325 mensajes y 78 bloques menos
que la que usó Xu; las 78 anomalías que faltan caen todas en las filas 9 y 11 de su Tabla 7 (197 frente
a 119; las otras nueve filas coinciden exactas). Loghub no documenta el filtrado.

## Unidad de observación

Cada fila es un **bloque** de HDFS (identificador `blk_…`) y cada columna un tipo de mensaje. La celda
cuenta cuántas veces apareció ese tipo de mensaje con ese identificador en todo el registro. Es un
corte transversal de 575 061 bloques; no se usa el orden temporal (ver `docs/metodos.md`, §6).
