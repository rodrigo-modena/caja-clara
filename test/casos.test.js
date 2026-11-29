// Diez cobros con su resultado esperado (casos.json). Aquí se leen con el lector por reglas, sin IA.
const test = require('node:test');
const assert = require('node:assert');
const M = require('../motor.js');

for (const { nombre, mensaje, esperado } of require('./casos.json')) {
  test(`caso: ${nombre}`, () => {
    const f = M.registrarFactura(M.estadoInicial(), M.lecturaPorReglas(M.estadoInicial(), mensaje), mensaje);
    assert.strictEqual(f.estado, esperado.estado, f.motivos.join(' '));
    if (esperado.monto) assert.deepStrictEqual([f.monto / 100, f.moneda, f.venceDia], [esperado.monto, esperado.moneda, esperado.venceEnDias]);
  });
}
