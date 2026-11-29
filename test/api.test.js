const test = require('node:test');
const assert = require('node:assert');
const leer = require('../api/leer.js');
const agente = require('../api/agente.js');

async function llamar(fn, body, contenido) {
  global.fetch = async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: contenido } }] }) });
  const res = { status(c) { this.codigo = c; return this; }, json(j) { this.cuerpo = j; return this; } };
  await fn({ method: 'POST', body, headers: { 'x-vercel-oidc-token': 'prueba' } }, res);
  return res;
}

test('leer devuelve los datos de la IA', async () => {
  const r = await llamar(leer, { texto: 'hola' }, '```json\n{"monto":480}\n```');
  assert.deepStrictEqual([r.codigo, r.cuerpo.lectura.monto], [200, 480]);
});

test('agente devuelve acciones y tolera respuestas rotas', async () => {
  const ok = await llamar(agente, { pedido: 'paga', estado: {} }, '{"respuesta":"ok","acciones":[{"tipo":"pagar","facturaId":"F1"}]}');
  assert.strictEqual(ok.cuerpo.acciones.length, 1);
  const mal = await llamar(agente, { pedido: 'paga', estado: {} }, 'no es json');
  assert.strictEqual(mal.codigo, 502);
});

test('rechaza entradas vacías', async () => {
  assert.strictEqual((await llamar(agente, { pedido: '' }, '{}')).codigo, 400);
});

test('si el primer modelo falla, usa el segundo', async () => {
  const usados = [];
  global.fetch = async (_, o) => {
    usados.push(JSON.parse(o.body).model);
    return usados.length === 1 ? { ok: false, status: 403, text: async () => 'no' }
      : { ok: true, json: async () => ({ choices: [{ message: { content: '{"monto":1}' } }] }) };
  };
  const res = { status(c) { this.codigo = c; return this; }, json(j) { this.cuerpo = j; return this; } };
  await leer({ method: 'POST', body: { texto: 'hola' }, headers: { 'x-vercel-oidc-token': 'prueba' } }, res);
  assert.deepStrictEqual([res.codigo, res.cuerpo.modelo, usados.length], [200, 'google/gemini-2.5-flash-lite', 2]);
});

test('las cuentas del estado las hace el código antes de llamar a la IA', async () => {
  let enviado;
  global.fetch = async (_, o) => { enviado = JSON.parse(o.body).messages[1].content; return { ok: true, json: async () => ({ choices: [{ message: { content: '{"acciones":[]}' } }] }) }; };
  const res = { status(c) { this.codigo = c; return this; }, json(j) { this.cuerpo = j; return this; } };
  const estado = { solesDisponibles: 324.71, tasaSolesPorUSDT: 3.5714, facturas: [{ monto: 480, apartado: 160, moneda: 'PEN' }, { monto: 90, apartado: 18, moneda: 'USDT' }] };
  await agente({ method: 'POST', body: { pedido: '¿alcanza?', estado }, headers: { 'x-vercel-oidc-token': 'prueba' } }, res);
  assert.match(enviado, /"faltaTotalSoles":577\.15,"alcanzaParaTodas":false/);
});

test('precio: si belo limita los pedidos, usa el último dato bueno y lo dice', async () => {
  const precio = require('../api/precio.js');
  const nuevo = () => ({ setHeader() {}, status(c) { this.codigo = c; return this; }, json(j) { this.cuerpo = j; return this; } });
  global.fetch = async () => ({ ok: false, status: 429 });
  const sin = nuevo(); await precio({}, sin); assert.strictEqual(sin.codigo, 502);
  global.fetch = async () => ({ ok: true, json: async () => [{ pairCode: 'USDTPERT', ask: '3.571428571', bid: '3.4' }] });
  const bien = nuevo(); await precio({}, bien); assert.strictEqual(bien.cuerpo.venta, 3.5714);
  global.fetch = async () => ({ ok: false, status: 429 });
  const luego = nuevo(); await precio({}, luego);
  assert.deepStrictEqual([luego.codigo, luego.cuerpo.venta], [200, 3.5714]);
  assert.match(luego.cuerpo.fuente, /hace 0 min/);
});

test('la respuesta nunca afirma que algo ya se hizo', async () => {
  for (const frase of ['He registrado el pago de la panadería.', 'Aparté S/ 95 para El Roble.', 'La factura ha sido pagada.']) {
    const r = await llamar(agente, { pedido: 'ya pagué', estado: {} }, JSON.stringify({ respuesta: frase, acciones: [] }));
    assert.match(r.cuerpo.respuesta, /Todavía no hice nada/, frase);
  }
  const bien = 'Te propongo apartar para El Roble. Márcalo cuando ya lo hayas pagado.';
  const r = await llamar(agente, { pedido: 'qué hago', estado: {} }, JSON.stringify({ respuesta: bien, acciones: [] }));
  assert.strictEqual(r.cuerpo.respuesta, bien);
});

test('un tema ajeno no se contesta ni propone acciones', async () => {
  const r = await llamar(agente, { pedido: 'resume un libro', estado: {} },
    '{"fueraDeTema":true,"respuesta":"El libro trata de...","acciones":[{"tipo":"ahorrar"}]}');
  assert.deepStrictEqual([r.cuerpo.acciones, r.cuerpo.respuesta], [[], 'Solo puedo ayudarte con tu caja, tus cobros y los pagos a tus proveedores.']);
});
