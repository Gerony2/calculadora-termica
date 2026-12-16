<<<<<<< HEAD
# Calculadora de torres de refrigeración · MEC 3338

Aplicación web que reproduce el método incremental de la hoja de cálculo del curso
para el cálculo térmico de una torre de refrigeración. Calcula la psicrometría del
aire, la variación de temperatura del agua intervalo a intervalo, el NTU y la carga
característica de la torre, y muestra **en paralelo** dos resultados:

| Columna | Qué hace |
| --- | --- |
| **Excel** | Reproduce literalmente la hoja: 13 intervalos sumados, `W₂` y `Δh` fijos, `Q` desde el estado 2. |
| **Corregido** | Usa los 14 intervalos y resuelve `W₂` y `Δh` con un Newton 2×2 para cerrar el balance. |

Todo se ejecuta en el navegador; no hay servidor ni envío de datos.

## Inicio rápido

```bash
npm install
npm run dev        # http://localhost:5173
```

Otros comandos:

```bash
npm test           # pruebas de regresión contra el ejemplo del Excel
npm run build      # genera dist/ (sitio estático)
npm run preview    # sirve dist/ localmente
```

Requiere Node.js 20 o superior.

## Modelo

### Psicrometría

La presión de saturación usa la expresión de Antoine del Excel del curso, no la
formulación ASHRAE:

```text
Pvs(T) = 10^((2146.496 − 10.2858·(T + 273.15)) / (35.859 − (T + 273.15)))   [Pa]
```

Con ella se calculan:

```text
W  = 0.621988 · Pv / (P − Pv)            humedad específica (kg/kg aire seco)
h  = 1.006·T + W·(2501 + 1.86·T)         entalpía del aire húmedo (kJ/kg)
v  = 287·(T + 273.15) / (P − Pv)         volumen específico (m³/kg)
G  = V̇ / v                              caudal másico de aire seco (kg/s)
```

La humedad relativa que se muestra usa `0.62198` en el denominador, igual que la
hoja, para que los valores coincidan dígito a dígito.

### Método incremental

Se avanza desde el agua fría (entrada de aire) hacia el agua caliente (salida de
aire). En cada intervalo la entalpía del aire sube un `Δh` constante y la humedad
se obtiene de la relación de Lewis:

```text
Δw = Δh / [ Le·(hw − ha)/(Ww − Wa) + (1 − Le)·(2501 + 1.86·Tw) ]

ΔT = −(Δh − cpw·Tw·Δw) / [ ((L/G) − (W2 − Wa))·cpw ]

cpw = 4.186 kJ/(kg·K)
```

El aporte de cada intervalo al número de unidades de transferencia es

```text
J = prom(Δw) / (prom(Ww) − prom(Wa))
NTU = Σ J
CT  = NTU · G / L
```

El calor rechazado se calcula con el aire: `Q = G·(h_salida − h_entrada)`, y la
evaporación con `G·(W_salida − W_entrada)`.

### Número de Lewis

El número de Lewis es una constante del modelo: `Le = 0.8989`, el valor que usa
la hoja del curso. No se expone en la interfaz ni se interpola por estado.

La tabla de Lewis del curso (Le forzada y natural en función de la temperatura y
del grado de saturación) sigue en `src/thermo/lewis.ts` como referencia, pero el
cálculo no la consulta.

### Las dos columnas

La hoja etiqueta 14 intervalos, pero:

- `SUM(J32:J44)` suma solo **13** intervalos (filas 32 a 44).
- `Q aire = B19·(L25−L12)` arranca en el estado 2, no en el 1.
- `W₂ = 0.024` y `Δh = 3.1` son valores supuestos que no cierran el balance: el
  agua termina en 34.95 °C en vez de 35 °C.

La columna **Excel** replica ese comportamiento. La columna **Corregido**
usa los 14 intervalos y resuelve el sistema

```text
Tw_final(W₂, Δh) = Ti
W_salida(W₂, Δh) = W₂
```

con un Newton 2×2 con búsqueda de línea. El escenario intermedio (14 intervalos
con `W₂ = 0.024` y `Δh = 3.1`) se muestra como diagnóstico en la comparación.

## Ejemplo de referencia

La aplicación arranca con **condiciones al nivel del mar** (`P = 101 325 Pa`) y
mantiene el resto de entradas del caso del curso. Las suposiciones iniciales de
`W₂` y `Δh` también se ajustan al nivel del mar (`0.015 kg/kg` y `1.98 kJ/kg`),
porque con los valores de la hoja la columna **Excel** dejaría de tener sentido.
El botón **Ejemplo Excel** recarga el caso de la hoja, con `P = 65 000 Pa`, que
es el que fijan las pruebas.

Entradas del ejemplo: `L = 6.7 kg/s`, `Ti = 35 °C`, `Ts = 25 °C`, `V̇ = 8.7 m³/s`,
aire a `18 °C` y `45 %`, `P = 65 000 Pa`, `Le = 0.8989` (constante).

| Resultado | Excel | Corregido |
| --- | ---: | ---: |
| W₂ (kg/kg) | 0.024000 | 0.024361 |
| Δh (kJ/kg) | 3.1000 | 3.1141 |
| NTU | 0.51445 | 0.54708 |
| CT | 0.51208 | 0.54456 |
| Q (kW) | 268.77 | 290.75 |
| Evaporación (kg/s) | 0.10077 | 0.10122 |
| Tbs aire salida (°C) | 22.987 | 23.009 |
| HR aire salida (%) | 85.51 | 85.63 |
| Tw final (°C) | 34.952 | 35.000 |

Las pruebas de `src/thermo/incremental.test.ts` fijan estos valores con tolerancia
de `1e-9` relativa.

## Estructura

```text
src/
  thermo/
    psychrometrics.ts     Antoine, humedad, entalpía, volumen, bulbo húmedo
    lewis.ts              tabla de Lewis del curso (referencia, no usada)
    incremental.ts        marcha incremental, escenarios y solver 2×2
    incremental.test.ts   regresión contra el Excel
    lewis.test.ts         nodos, interpolación y umbral de régimen
  components/
    charts.tsx            gráficas SVG (líneas y barras) sin dependencias
    ui.tsx                campos, pestañas, tarjetas y métricas
    icons.tsx             iconos SVG
  lib/
    format.ts             formato numérico
    csv.ts                exportación CSV compatible con Excel
  App.tsx                 interfaz y comparación
  index.css               estilos
```

## Despliegue

`npm run build` genera un sitio estático en `dist/`. Como `vite.config.ts` usa
`base: './'`, la carpeta se puede publicar tal cual en GitHub Pages, Netlify,
Vercel o cualquier servidor estático, incluso en un subdirectorio.

La exportación CSV usa punto y coma como separador y coma decimal, de modo que
Excel en español la abre directamente.

## Limitaciones y siguientes pasos

- El modelo es el incremental del curso, no un diseño mecánico de torre.
- La presión de saturación es la de Antoine del Excel; no se ofrece ASHRAE.
- Pendiente: pestañas comparativas con Merkel y ε-NTU.
=======
# calculadora-termica
Calculadora termica para calcular las torres de refrigeración
>>>>>>> e26f7090ab51cf693990db4519c1f9ae7214cec7
