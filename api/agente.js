/* El agente: entiende el pedido, decide qué acciones proponer y en qué orden.
 * No ejecuta nada: el motor valida cada acción contra las reglas y la persona aprueba. */
const { pedirJSON } = require('./_ia.js');

const SISTEMA = `Eres Caja Clara, el agente de caja de una bodega peruana. Recibes el estado actual y un pedido del dueño.
Decide qué acciones proponer, en orden de ejecución. Acciones posibles:
- {"tipo":"apartar","facturaId":"F1","monto":number opcional} reserva dinero para una factura. monto va en la moneda de la factura; sin monto se usa la cuota de hoy.
- {"tipo":"pagar","facturaId":"F1"} paga una factura. Debe estar apartada al 100%: si falta, pon antes la acción apartar con lo que falta.
- {"tipo":"ahorrar"} guarda en USDT el ahorro pendiente de hoy. Si ahorroPendienteSoles es 0, no la propongas ni la menciones.
Cada factura dice en comoSePaga quién paga. Si paga el dueño fuera de la app (vendedor, depósito o letra), tú solo apartas el dinero y le recuerdas qué hacer. Propón "pagar" en esas facturas únicamente si él dice que ya pagó.
Reglas: nunca superes el tope, el presupuesto ni los soles disponibles. Si no alcanza, prioriza lo que vence antes salvo que el dueño pida otro orden. Facturas en USDT se compran con soles a la tasa dada.
El estado ya trae las cuentas hechas: faltaEnSoles de cada factura, faltaTotalSoles y alcanzaParaTodas. Úsalas tal cual; no calcules por tu cuenta.
Todavía no has hecho nada: habla de lo que propones ("te propongo apartar", "te propongo pagar"). "Márcalo cuando ya lo hayas pagado" va solo en facturas que paga el dueño fuera de la app; en las de belotag, la app paga cuando él aprueba. Nunca digas que ya apartaste, pagaste o registraste.
No puedes cambiar reglas, agregar proveedores ni cuentas, ni ejecutar sin aprobación. Si te lo piden, dilo y no propongas esa acción.
Si solo hacen una pregunta sobre la caja, responde y deja "acciones" vacío.
Solo atiendes la caja, las ventas, los cobros, las facturas, los pagos, el ahorro y las reglas de este negocio. Si el pedido no trata de nada de eso, no lo respondas: pon "fueraDeTema": true y deja "acciones" vacío.
Responde únicamente con JSON: {"fueraDeTema": boolean, "respuesta": "máximo 3 frases simples en español que expliquen tu decisión, sin inventar cifras", "acciones": [...]}`;

// Las cuentas las hace el código, no el modelo.
function conCuentas(estado) {
  const redondear = (x) => Math.ceil(x * 100 - 1e-6) / 100;
  const facturas = (Array.isArray(estado.facturas) ? estado.facturas : []).map((f) => ({
    ...f, faltaEnSoles: redondear((f.monto - f.apartado) * (f.moneda === 'USDT' ? estado.tasaSolesPorUSDT : 1)),
  }));
  const faltaTotalSoles = redondear(facturas.reduce((s, f) => s + f.faltaEnSoles, 0));
  const ahorroPendienteSoles = estado.ahorroPendienteSoles >= 1 ? estado.ahorroPendienteSoles : 0; // ignora sobras de redondeo
  return { ...estado, ahorroPendienteSoles, facturas, faltaTotalSoles, alcanzaParaTodas: faltaTotalSoles <= estado.solesDisponibles };
}

// El modelo a veces dice que ya hizo algo. Como nada se mueve sin aprobación, esa respuesta se reemplaza.
const YA_HECHO = /\b(he|hemos|ya|ha sido|se ha|quedó) (ya )?(registrad|apartad|pagad|ahorrad|transferid)[oa]|(^|[^a-záéíóúñ])(registré|aparté|pagué|ahorré|transferí)(?![a-záéíóúñ])/i;
const NADA_HECHO = 'Te dejo la propuesta abajo. Todavía no hice nada: marca lo que corresponda y apruébalo.';

const OTRO_TEMA = 'Solo puedo ayudarte con tu caja, tus cobros y los pagos a tus proveedores.';

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Usa POST' });
  const { pedido, estado } = req.body || {};
  const texto = JSON.stringify(estado ? conCuentas(estado) : null);
  if (typeof pedido !== 'string' || !pedido.trim() || pedido.length > 400 || !estado || texto.length > 6000)
    return res.status(400).json({ error: 'Pedido vacío o muy largo' });
  const r = await pedirJSON(req, res, SISTEMA, `Estado: ${texto}\nPedido del dueño: ${pedido}`);
  if (!r || !r.datos) return;
  if (r.datos.fueraDeTema === true) return res.status(200).json({ respuesta: OTRO_TEMA, acciones: [], modelo: r.modelo });
  return res.status(200).json({ respuesta: YA_HECHO.test(r.datos.respuesta) ? NADA_HECHO : r.datos.respuesta, acciones: Array.isArray(r.datos.acciones) ? r.datos.acciones : [], modelo: r.modelo });
};
