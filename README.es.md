# TraceEdge

**In development · Datos y mediciones locales**

[Ver la demo local · 50 s](docs/demo.mp4) · [Subtítulos en español](docs/demo.es.vtt) · [English captions](docs/demo.en.vtt)

[English](README.md) · [Protocolo](docs/protocol.md) · [Mediciones](docs/evidence.md) · [Entrevista](docs/study.md)

Una planta transmite temperatura, humedad y velocidad de motores. Una entrega puede repetirse o reutilizar una secuencia con un valor distinto. TraceEdge conserva la primera lectura válida, reconoce los reenvíos idénticos y registra los conflictos. Una lectura fuera del intervalo operativo sigue siendo útil.

## Recorrido técnico

![¿Coinciden los dos validadores?](docs/decision.es.svg)

Compara los resultados antes que los tiempos. Los validadores reciben los mismos eventos binarios. El ensayo HTTP incluye el costo de almacenamiento compartido. La mediana y el percentil 95 responden preguntas distintas.

[Pruebas y resultados](docs/evidence.md) · [Guía de estudio](docs/study.md) · [Asistencia de IA](docs/AI-ASSISTANCE.md)

## Ejecutar

Usa Node 24.22.3, npm 11, Git y Rust mediante rustup en macOS o Linux.

```sh
rustup toolchain install 1.100.1 --profile minimal --component rustfmt --component clippy --target wasm32-unknown-unknown
npm ci --ignore-scripts
npm run setup
npm run build
npm run dev
```

Abre [la consola](http://127.0.0.1:6217/). Control+C detiene el proceso. Las claves se generan de forma privada en `.dev.vars`. Cada planta tiene una base SQLite local dentro de su Durable Object. El [diagrama](README.md#architecture) indica dónde se aplica cada regla.

En una planta vacía selecciona **Send batch**, semilla 8294, 32 registros mixtos y Rust/WASM. **Dry run** debe indicar 22 registros válidos y 10 rechazados. Envíalos, descarga el recibo y reproduce los mismos bytes con TypeScript. El segundo intento detecta los 22 duplicados. Prueba después un cambio de valor con la misma secuencia y comprueba que se conserva el original.

![Mismos bytes procesados con el segundo motor](docs/images/replay.png)

## Verificación

Ejecuta `npx playwright install chromium`, `npm run lint`, `npm test` y `npm run e2e`. Usa `npm run bench` para medir la versión actual en un entorno local aislado. En **Benchmark** puedes revisar los datos registrados, la mediana y el percentil 95.

WASM obtuvo un tiempo menor al validar lotes en memoria. La diferencia fue pequeña al incluir la solicitud HTTP y el almacenamiento. Agrupar las escrituras coincidió con una reducción de la mediana de unos 8,9 a 7,1 ms. El informe conserva los datos de ambas series y sus limitaciones. Son mediciones sobre una sola máquina.

Los perfiles y plantas son sintéticos. No hay servicios contratados, sensores reales ni despliegue. La revisión personal y los ejercicios siguen pendientes.
