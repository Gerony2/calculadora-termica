# Calculadora de torres de refrigeración · MEC 3338

Aplicación web que reproduce el método incremental de la hoja de cálculo del curso
para el cálculo térmico de una torre de refrigeración. Calcula la psicrometría del
aire, la variación de temperatura del agua intervalo a intervalo, el NTU y la carga
característica de la torre, y muestra **en paralelo** dos resultados:

| Columna | Qué hace |
| --- | --- |
| **Excel** | Reproduce literalmente la hoja: 13 intervalos sumados, `W₂` y `Δh` fijos, `Q` desde el estado 2. |
| **Corregido** | Usa todos los intervalos y resuelve `W₂` y `Δh` con un solver 2×2 para cerrar el balance. |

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

El caudal de aire se puede introducir de dos formas, con el selector del grupo
**Aire**:

- **Volumétrico**: `V̇` en m³/s; el modelo calcula `G = V̇ / v`.
- **Másico**: `G` en kg/s de aire seco, que se usa directamente.

Al cambiar de opción el valor se convierte a partir del volumen específico de
entrada, de modo que el caudal másico `G` no cambia y el resultado es idéntico
con cualquiera de las dos. «Datos derivados» muestra ambos caudales.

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
usa todos los intervalos y resuelve el sistema

```text
Tw_final(W₂, Δh) = Ti
W_salida(W₂, Δh) = W₂
```

con un solver 2×2 damped Newton / Levenberg–Marquardt, con búsqueda de línea y
arranque automático. Las variables se escalan como `(W₂ − W₁)/(W_máx − W₁)` y
`ln(Δh)`, de modo que el resultado no depende de lo buenas que sean las
suposiciones iniciales `W₂` y `Δh`: si el usuario deja valores poco realistas, el
solver prueba primero su punto de partida, después una estimación por balance de
energía y, si hace falta, una rejilla determinista de arranques. Solo se aceptan
raíces físicas (la humedad del aire sube y el agua se enfría en cada paso, con
fuerza impulsora positiva en todos los intervalos).

El escenario intermedio (14 intervalos con `W₂ = 0.024` y `Δh = 3.1`) se muestra
como diagnóstico en la comparación. Si los supuestos fijos de la hoja dejan la
marcha fuera de la región física, las columnas Excel e intermedia se marcan como
no disponibles con su explicación, pero la columna corregida se sigue calculando
con normalidad.

### Robustez y validación

- **Datos imposibles de resolver**: la interfaz explica el motivo en lugar de
  devolver un resultado incoherente. Se comprueba que `Ti > Ts`, que `Ts` supere
  el bulbo húmedo del aire de entrada, que no se supere la presión de saturación
  del agua ni la del vapor de aire, y que el caudal de aire baste para evacuar el
  calor del agua (el aire no puede llevar más entalpía que el aire saturado a
  `Ti`, así que el caudal mínimo se calcula con ese límite).
- **Mallas muy gruesas**: si un ejercicio es físicamente posible pero el número
  de incrementos elegido es demasiado pequeño y el método explícito se sale de la
  región física, el solver corrige con malla refinada internamente (hasta 240
  intervalos) y la tarjeta lo indica. El ejemplo del curso con `N = 14` se
  resuelve directamente y conserva sus valores de referencia.
- **Entrada de aire**: los modos volumétrico y másico son intercambiables; al
  cambiar de modo se convierte el caudal con el volumen específico de entrada y
  el resultado no cambia. El caudal másico se interpreta siempre como kg/s de
  aire seco, igual que en las ecuaciones del curso.
- **Aire seco**: con humedad relativa `0 %` el punto de rocío no está definido,
  así que el cálculo del bulbo húmedo usa un límite inferior frío finito y la
  aplicación sigue funcionando.

## Cómo se usa

La calculadora arranca con todos los campos **vacíos** para que introduzcas tu
propio ejercicio. El cálculo se ejecuta automáticamente en cuanto están
completos los datos obligatorios:

`L`, `Ti`, `Ts`, caudal de aire (volumétrico o másico), `Tbs`, `HR` y `P`.

- `N` es opcional: si se deja vacío se usan **14 intervalos**.
- `W₂` y `Δh` son opcionales: si se dejan vacíos se usan `0.024` y `3.1` como
  punto de partida. Para que la columna **Excel** coincida con tu hoja, escribe
  los mismos `N`, `W₂` y `Δh` que usa tu Excel; si tu hoja cambia esas
  suposiciones, la columna Excel cambiará igual.
- Los campos numéricos aceptan coma o punto decimal (`6,7` o `6.7`), como al
  copiar datos de Excel en español.
- Mientras falten datos obligatorios se muestra una lista de los campos que
  faltan, sin errores ni resultados incompletos.
- **Restablecer** vacía el formulario y vuelve al estado inicial.
- **Cargar ejemplo** rellena el formulario con el caso del curso para ver la
  comparación de referencia.

## Ejemplo de referencia

El botón **Cargar ejemplo** rellena el **ejemplo del curso** a `P = 65 000 Pa`,
que es también el caso que fijan las pruebas.

Entradas del ejemplo: `L = 6.7 kg/s`, `Ti = 35 °C`, `Ts = 25 °C`,
`V̇ = 8.7 m³/s` (equivalentes a `G = 6.6691 kg/s` de aire seco), aire a
`18 °C` y `45 %`, `P = 65 000 Pa`, `Le = 0.8989` (constante).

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
de `1e-9` relativa. Las de `src/lib/form.test.ts` comprueban que el formulario
vacío no calcula hasta completar los datos obligatorios y que, al completarlos,
se obtiene exactamente el mismo resultado que con el ejemplo.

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
    form.ts               borrador vacío, campos obligatorios y conversión de caudal
    form.test.ts          pruebas del formulario vacío y del cálculo al completarlo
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
- Los ejercicios termodinámicamente imposibles (por ejemplo, enfriar por debajo
  del bulbo húmedo o con un caudal de aire insuficiente) se rechazan con una
  explicación; no se fuerza un resultado artificial.
- Pendiente: pestañas comparativas con Merkel y ε-NTU.
