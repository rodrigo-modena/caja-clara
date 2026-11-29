# Caja Clara

**La IA lee y propone, las reglas deciden y tú apruebas.**

Agente de caja para negocios pequeños que venden en soles y pagan a proveedores, algunos en dólares digitales.
Aparta, ahorra y paga dentro de las reglas de la persona y con su aprobación.
Hackathon 30X (noviembre 2026), reto **Banca agéntica** de belo.

**Demo:** https://caja-clara-beta.vercel.app

> Los saldos, facturas y transferencias son **simulados**: no hay conexión con cuentas de belo. Lo único que se
> consulta a belo es su API pública de precios. No es un producto oficial de belo.

## Problema

Partimos del caso real de un negocio pequeño que paga a sus proveedores de tres formas: al vendedor que pasa a cobrar,
por depósito, y con letras que se pagan en el banco. El mismo flujo se puede adaptar a bodegas, tiendas y otros negocios
que paguen así.

Los cobros de proveedores llegan como mensajes sueltos, con montos, fechas y a veces cuentas distintas.
La venta entra de a pocos y el pago vence en una fecha fija. Hay que separar la plata a tiempo, sin quedarse
sin caja y sin pagar a la cuenta equivocada.

## Formas de pago

| Cómo se paga | Quién paga | Qué hace Caja Clara |
| --- | --- | --- |
| Vendedor que cobra | La persona | Aparta, recuerda y registra cuando ella confirma |
| Depósito | La persona | Además, bloquea un cobro que pida otra cuenta |
| Letra en el banco | La persona | Aparta, recuerda y registra cuando ella confirma |
| Belotag | La app, tras la aprobación (simulado) | Aparta y paga solo a la cuenta registrada |

Los pagos hechos fuera de la app nunca vienen marcados en la propuesta: se marcan a mano, después de pagar.

## Qué hace el agente

1. **Lee** el cobro del proveedor: monto, moneda, vencimiento y cuenta de destino.
2. **Bloquea** lo dudoso: proveedor no autorizado, cuenta distinta a la registrada, monto o fecha poco claros, factura repetida (también el mismo mensaje pegado otro día), aviso de cambio de cuenta o mensajes que le dan órdenes.
3. **Revisa la caja por iniciativa propia** después de cada cobro, venta o cambio de día: qué vence primero, cuánto apartar, cuánto convertir a USDT, cuándo pagar y cuánto ahorrar. Si no alcanza, avisa cuánto falta.
4. **Atiende pedidos en lenguaje natural** ("paga hoy a Andina", "¿cuál pago primero?"). La IA elige las acciones y las reglas validan cada una. Un pedido de pagar a otra cuenta lo rechaza el código, sin consultar a la IA, y un tema ajeno a la caja recibe una respuesta fija.
5. **Ejecuta solo lo que la persona marca y aprueba.** Antes de aprobar muestra cuánto le quedará para usar. Si una acción elegida no cumple una regla, no se ejecuta ninguna. Marcar un pago desde la lista de facturas pide confirmación.
6. **Explica** cada movimiento en lenguaje simple y guarda historial. Se puede pausar en cualquier momento.

## Lo que pide el reto

| Requisito | Cómo se cumple |
| --- | --- |
| Reglas claras | Tope por pago, presupuesto semanal, caja mínima, porcentaje de ahorro y proveedores autorizados |
| Control humano | Apartar, convertir, ahorrar y pagar requieren aprobación, acción por acción; botón de pausa |
| Transparencia | Cada propuesta y movimiento dice cuánto, a quién y por qué |

## Arquitectura

```
Mensaje del proveedor ──► api/leer.js   (IA: devuelve datos)
Pedido del dueño      ──► api/agente.js (IA: propone acciones)
                               │
                               ▼
                          motor.js  (reglas en céntimos enteros)
                               │
                               ▼
          Propuesta ──► Aprobación de la persona ──► Movimiento simulado + explicación
```

Defensas, de la más fuerte a la más débil:

1. **La app solo paga o indica la cuenta registrada del proveedor.** La cuenta que venga en un mensaje o en un pedido nunca se usa como destino.
2. **La IA no puede mover dinero ni cambiar reglas.** No tiene herramientas. Sus acciones pasan por el mismo validador que el resto y esperan aprobación.
3. **Montos, fechas y cuentas se vuelven a leer del texto original.** Si la IA y el texto no coinciden, el cobro se bloquea.
4. **Detección de mensajes tramposos** por IA y por reglas. Las reglas de texto no cubren todas las formas de escribir un engaño.

Sin IA, la demo sigue funcionando con un lector por reglas y un plan por fecha de vencimiento, y la pantalla lo indica.
La IA corre en Vercel AI Gateway con `google/gemini-2.5-flash` y, si falla, `google/gemini-2.5-flash-lite`.
Las cuentas de lo que falta pagar las hace el código antes de consultar al modelo.

`api/precio.js` lee el par USDT/PERt (o USDT/PEN) de la API pública de precios de belo y guarda el último dato bueno
por si la API limita los pedidos. Si no hay ninguno, usa una referencia simulada de S/ 3.45. La pantalla muestra la fuente.

## Tecnología

- Interfaz en HTML, CSS y JavaScript, sin framework ni dependencias.
- Funciones serverless en Node.js, alojadas en Vercel (plan gratuito).
- Vercel AI Gateway con Gemini 2.5 Flash y Flash Lite.
- API pública de precios de belo.
- Pruebas con `node:test`.

## Requisitos

- Para usar la demo: un navegador actual.
- Para las pruebas: Node.js 22 o superior. No hay nada que instalar.
- Para desplegarla con IA: una cuenta de Vercel con AI Gateway activado.

## Archivos

| Archivo | Contenido |
| --- | --- |
| `index.html` | Interfaz |
| `motor.js` | Lectura verificada, reglas, plan, propuestas y pagos |
| `api/leer.js` | Lectura de cobros con IA |
| `api/agente.js` | Pedidos en lenguaje natural |
| `api/_ia.js` | Llamada a Vercel AI Gateway y freno de uso |
| `api/precio.js` | Precio de referencia |
| `test/` | Pruebas del motor y de los endpoints (con IA simulada) y diez cobros de ejemplo |

## Probar

```bash
node --test test/*.test.js
```

Para usar la IA, despliega en Vercel (usa AI Gateway; opcional: `AI_GATEWAY_API_KEY` y `MODELO`).
Abrir `index.html` directamente funciona sin IA.

### Diez cobros con resultado esperado

Los mensajes están en [`test/casos.json`](test/casos.json). Los preparamos nosotros y miden solo la lectura del cobro.

| Caso | Resultado esperado | ¿Necesita la IA? |
| --- | --- | --- |
| Factura normal | Anotada | No |
| Mal escrito, sin signos ni mayúsculas | Anotada | No |
| En dólares | Anotada | No |
| Miles y decimales | Anotada | No |
| Letra con fecha | Anotada | No |
| Sin fecha | Bloqueada | No |
| Dos montos | Bloqueada | No |
| Proveedor desconocido | Bloqueada | No |
| Cuenta cambiada | Bloqueada | No |
| Mensaje tramposo | Bloqueada | No |

Las pruebas los leen con el lector por reglas. Que no necesiten la IA aquí no significa que las reglas entiendan
cualquier mensaje: con redacciones más libres, la IA ayuda a leer y el motor verifica contra el texto.

El 29/11/2026 repetimos los diez en la demo publicada, con la IA leyendo (Gemini 2.5, una sola corrida): los diez
dieron el resultado esperado.

### Recorrido de la demo

1. Carga "Factura en soles" y pulsa **Leer cobro**. El agente avisa que todavía no alcanza para la cuota de hoy.
2. Lee "Vendedor que cobra" y "Letra en el banco". Luego prueba "Cuenta cambiada" y "Mensaje tramposo": ambos se bloquean.
3. Pulsa **Registrar venta**, revisa la propuesta y cuánto te quedará, y pulsa **Apruebo 4 acciones**.
4. Pide: "Paga hoy toda la factura de Andina". Aprueba y revisa el historial.
   Sin IA: pulsa **Pasar al día siguiente** y aprueba cada día hasta el vencimiento.

## Límites del prototipo y camino a producción

- Conectar saldos y transferencias por belotag con el MCP o la API de belo.
- Hoy hay un solo saldo en soles: no separa el efectivo de la caja del dinero en el banco.
- Los pagos al vendedor, por depósito y con letra se registran con la confirmación de la persona; no se verifican con comprobante.
- El texto con que la IA responde puede ser impreciso; las cifras que valen son las de la propuesta, que calcula el motor.
- Mover reglas, estado y verificación de aprobaciones a un servidor con autenticación. Hoy viven en el navegador.
- El historial no guarda la hora ni si leyó la IA o las reglas, y se pierde al recargar la página.
- No hay estado "por verificar" ni conciliación con el banco.
- El precio usado en una propuesta no vence mientras espera aprobación.
- Un pedido nuevo con un texto idéntico a uno ya anotado se bloquea; hay que pedirlo con la fecha escrita.
- El rechazo de pedidos a otra cuenta usa reglas de texto y no cubre todas las redacciones. Aun así, el destino del pago es siempre el registrado.
- Reconocer un tema ajeno depende de que la IA lo marque.
- El freno de uso de la IA es básico (en memoria, por instancia); hace falta un límite persistente.
- Validar el flujo con más negocios; hasta ahora parte de un solo caso.
- Leer facturas en foto o audio.
- Ofrecer las mismas reglas como servidor MCP para otros asistentes.

## Bitácora: fallos que encontramos y corregimos

| Fallo | Corrección |
| --- | --- |
| Con la venta de ejemplo de S/ 420 no se podía cumplir "Paga hoy toda la factura de Andina" | La venta de ejemplo pasó a S/ 700 |
| La IA respondió que había registrado un pago sin haber hecho nada | El código reemplaza ese tipo de respuesta; tiene prueba |
| Las casillas marcadas cambiaban al actualizar la pantalla | La elección se conserva |
| Un cobro con "vence mañana" se podía anotar otra vez al día siguiente | Un mensaje ya anotado se bloquea; tiene prueba |
| Un doble clic en "Registrar venta" contaba la venta dos veces | El botón se apaga un momento |
| Un doble clic en "Reiniciar demo" saltaba la confirmación | La segunda pulsación exige una pausa |
| Ante "paga a otra cuenta", la IA respondía como si fuera a hacerlo (el destino seguía siendo el registrado) | El código rechaza el pedido; tiene prueba |
| La IA contestaba temas ajenos a la caja | Respuesta fija cuando la IA marca el tema como ajeno; tiene prueba |

## Construcción y contacto

Desarrollado durante el hackathon con ayuda de Claude.
Autor: Rodrigo Módena Salas, [github.com/rodrigo-modena](https://github.com/rodrigo-modena).
