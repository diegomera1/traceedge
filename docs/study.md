# Guía de entrevista de TraceEdge

## Cómo explicarlo

Una planta envía lotes de mediciones. El problema es distinguir una medida imposible, un dato válido fuera de límites y la repetición de un evento. El formato tiene 32 bytes. Los dos validadores producen códigos, y la misma capa de almacenamiento decide si el evento es nuevo, idéntico o conflictivo.

## Ruta por el código

1. Lee `docs/protocol.md`. Dibuja una fila y localiza los enteros con signo, la versión y los límites.
2. En `shared/protocol.ts`, compara la codificación de un valor negativo con la lectura mediante DataView. ¿Qué ocurre si el búfer empieza en una posición distinta de cero?
3. En `validator/src/lib.rs`, interpreta los tipos, los límites de memoria, el área de trabajo y los puntos de entrada exportados. Explica por qué `shared/validate.ts` copia la salida antes de reutilizar la memoria.
4. En `worker/index.ts`, sigue la credencial hasta el nombre del Durable Object. Explica qué permisos tiene el auditor y por qué el cambio de rol sigue siendo una simulación.
5. En `worker/storage.ts`, identifica la transacción y el orden de entrada. Busca el caso de dos eventos válidos con la misma identidad y valores distintos dentro de una solicitud.
6. En `bench/trial.ts` compara los temporizadores, el calentamiento, los cuerpos binarios y el orden alternado. Revisa `bench/stats.ts` y calcula la mediana de una muestra pequeña antes de consultar el informe.

## Ejercicios pendientes para Diego

- Añade un cuarto tipo de medición con un intervalo físico propio. Diseña primero un caso límite y un rechazo. Versiona el contrato si cambia la compatibilidad.
- Construye una reproducción mínima de un sensor que reinicia su secuencia. Propón una identidad que permita distinguir un reinicio de un reenvío.
- Cambia el generador para introducir más duplicados que errores físicos. Mide el recorrido de comparación de bytes sin mezclarlo con el experimento de inserción anterior.
- Usa una extracción limpia y el parche del informe para reproducir el método anterior. Compara tres tamaños de lote sin publicar únicamente el mejor resultado.

## Preguntas y depuración

- ¿Por qué una temperatura de 9,5 °C puede ser válida y producir una alerta?
- El segundo validador devuelve una lectura modificada y el primero también cambia. Comprueba si se expuso una vista de memoria que sigue usando la instancia Wasm.
- Un sensor reenvía la misma secuencia con un valor diferente. Explica qué conserva la aplicación y por qué la respuesta del lote puede seguir siendo HTTP 200.
- ¿Qué significa una razón mediana entre pares de 1,002? ¿Por qué importa mirar también el percentil 95 y el número de pares ganados por cada motor?
- ¿Qué parte del experimento falla si se miden solo tiempos dentro del Worker? ¿Cómo aislarías el tránsito de red en una prueba posterior autorizada?

Codex generó la implementación inicial, los casos y el informe. La [evidencia](evidence.md) cubre experimentos locales. El estudio, una modificación independiente y la validación personal de Diego siguen pendientes.
