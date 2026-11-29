/* Caja Clara · motor de reglas.
 * Determinista: la IA solo lee mensajes. Aquí se calculan montos y se decide qué se permite.
 * Todo el dinero se maneja en céntimos enteros. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Motor = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DIA_MS = 86400000;
  const INICIO = Date.UTC(2026, 10, 29); // domingo 29/11/2026
  const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const TASA_REFERENCIA = { compra: 3.38, venta: 3.45, fuente: 'referencia simulada' }; // soles por 1 USDT

  const fecha = (dia) => {
    const d = new Date(INICIO + dia * DIA_MS);
    return `${DIAS[d.getUTCDay()]} ${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  };
  const fmt = (c, m) => {
    const [e, d] = (Math.abs(c) / 100).toFixed(2).split('.');
    return `${c < 0 ? '-' : ''}${m === 'USDT' ? 'USDT ' : 'S/ '}${e.replace(/\B(?=(\d{3})+$)/g, ',')}.${d}`;
  };
  const aPEN = (c, moneda, tasa) => (moneda === 'USDT' ? Math.ceil(c * tasa.venta - 1e-6) : c);
  const sinTildes = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  function estadoInicial() {
    return {
      dia: 0,
      saldos: { PEN: 35000, USDT: 2000 },
      reglas: { topePago: 60000, presupuestoSemanal: 150000, cajaMinima: 20000, ahorroPct: 5, pausado: false },
      proveedores: [
        { id: 'andina', nombre: 'Distribuidora Andina', alias: ['andina'], medio: 'belotag', belotag: '@andina.dist', moneda: 'PEN' },
        { id: 'pacifico', nombre: 'Importadora Pacífico', alias: ['pacifico'], medio: 'belotag', belotag: '@pacifico.imp', moneda: 'USDT' },
        { id: 'sanmartin', nombre: 'Panadería San Martín', alias: ['san martin'], medio: 'vendedor', moneda: 'PEN' },
        { id: 'roble', nombre: 'Mayorista El Roble', alias: ['el roble'], medio: 'deposito', cuenta: '000-1234567-0-89', moneda: 'PEN' },
        { id: 'valle', nombre: 'Embotelladora del Valle', alias: ['embotelladora'], medio: 'letra', moneda: 'PEN' },
      ],
      facturas: [],
      ventas: {},
      ahorrado: {},
      historial: [],
      sec: 0,
    };
  }

  const anotar = (e, tipo, titulo, detalle) =>
    e.historial.unshift({ n: ++e.sec, dia: e.dia, tipo, titulo, detalle });

  const buscarProveedor = (e, texto) => {
    const t = sinTildes(texto);
    if (!t) return null;
    const hallados = e.proveedores.filter((p) => p.alias.some((a) => t.includes(a)));
    return hallados.length === 1 ? hallados[0] : null;
  };

  /* ---------- Formas de pago ----------
   * Solo el pago por belotag lo ejecutaría la app. Los demás los hace la persona y aquí se organizan y registran. */
  const comoPagar = (p) => ({
    belotag: `por belotag a ${p.belotag}`, vendedor: 'en mano al vendedor que pasa a cobrar',
    deposito: `por depósito a la cuenta ${p.cuenta}`, letra: 'con letra en el banco',
  })[p.medio];
  const tarea = (p) => ({
    vendedor: 'entregar el dinero al vendedor cuando pase a cobrar', deposito: `depositar a la cuenta registrada ${p.cuenta}`,
    letra: 'ir al banco a pagar la letra',
  })[p.medio];
  const proveedorDe = (e, f) => e.proveedores.find((p) => p.id === f.proveedorId);

  /* ---------- Lectura del texto original ----------
   * Montos, fechas y cuentas se verifican aquí aunque los haya leído la IA. Ante la duda, se bloquea. */

  const NUMERO = '\\d+(?:[.,]\\d+)*';
  const reDinero = () => new RegExp(
    `(?:(usdt|usd|us\\$|\\$)\\s*(${NUMERO}))|(?:(s/\\.?)\\s*(${NUMERO}))|(?:(${NUMERO})\\s*(usdt|usd|dolares|soles))`, 'g');

  // "1.500", "1,500.50" y "1.500,50" son mil quinientos. Si el formato es ambiguo, devuelve null.
  function aNumero(crudo) {
    if (/^\d+$/.test(crudo)) return Number(crudo);
    if (/^\d+[.,]\d{1,2}$/.test(crudo)) return Number(crudo.replace(',', '.'));
    const m = crudo.match(/^(\d{1,3}(?:([.,])\d{3})(?:\2\d{3})*)(?:([.,])(\d{1,2}))?$/);
    if (!m || m[3] === m[2]) return null;
    return Number(m[1].replace(/[.,]/g, '') + (m[4] ? `.${m[4]}` : ''));
  }

  function montosEnTexto(texto) {
    const t = sinTildes(texto), vistos = new Map();
    let dudoso = false, m;
    const re = reDinero();
    while ((m = re.exec(t))) {
      const crudo = m[2] || m[4] || m[5];
      const moneda = m[1] || /usd|dolares/.test(m[6] || '') ? 'USDT' : 'PEN';
      const n = aNumero(crudo);
      const despues = t.slice(m.index + m[0].length);
      if (n === null || /^( \d{3}\b| ?(mil|k|millon)\b)/.test(despues) || (m[5] && /\d $/.test(t.slice(0, m.index)))) dudoso = true;
      else vistos.set(`${moneda}${Math.round(n * 100)}`, { monto: Math.round(n * 100), moneda });
    }
    return { montos: [...vistos.values()], dudoso };
  }

  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

  // Devuelve en cuántos días vence, o null si no hay una sola fecha clara.
  function diasEnTexto(e, texto) {
    let t = sinTildes(texto).replace(/(por|en|de|a) la manana/g, ' ');
    const hoy = new Date(INICIO + e.dia * DIA_MS), halladas = new Set();
    const porFecha = (d, mes) => {
      let f = Date.UTC(hoy.getUTCFullYear(), mes, d);
      if (new Date(f).getUTCDate() !== d) return halladas.add(-1);
      if (f < hoy.getTime() && hoy.getUTCMonth() - mes > 6) f = Date.UTC(hoy.getUTCFullYear() + 1, mes, d);
      return halladas.add(Math.round((f - hoy.getTime()) / DIA_MS));
    };
    for (const m of t.matchAll(/\b(\d{1,2})\/(\d{1,2})(?:\/\d{2,4})?\b/g)) porFecha(+m[1], +m[2] - 1);
    for (const m of t.matchAll(new RegExp(`\\b(\\d{1,2}) de (${MESES.join('|')})`, 'g'))) porFecha(+m[1], MESES.indexOf(m[2]));
    for (const m of t.matchAll(/\ben (\d{1,2}) dias?\b/g)) halladas.add(+m[1]);
    if (/pasado manana/.test(t)) { halladas.add(2); t = t.replace(/pasado manana/g, ' '); }
    if (/\bmanana\b/.test(t)) halladas.add(1);
    if (/(vence hoy|hoy mismo|(pagar|paga|pago) hoy)/.test(t)) halladas.add(0);
    // Un día de la semana junto a una fecha escrita se acepta solo si coincide.
    DIAS.forEach((d, i) => {
      if (new RegExp(`\\b${sinTildes(d)}\\b`).test(t)) halladas.add(((i - hoy.getUTCDay() + 7) % 7) || 7);
    });
    const [unica] = halladas;
    return halladas.size === 1 && unica >= 0 && unica <= 90 ? unica : null;
  }

  function destinosEnTexto(texto) {
    const t = sinTildes(texto).replace(reDinero(), ' ').replace(/\bruc\b\D{0,6}\d{11}\b/g, ' ');
    const correos = t.match(/[a-z0-9_.+-]+@[a-z0-9-]+\.[a-z0-9.-]*[a-z0-9]/g) || [];
    const tags = [...t.matchAll(/(?:^|[^a-z0-9_.+-])(@[a-z0-9_][a-z0-9_.-]*)/g)].map((m) => m[1].replace(/[.-]+$/, ''));
    const cuentas = (t.match(/\d(?:[ .-]?\d){8,}/g) || []).map((x) => x.replace(/\D/g, ''));
    return [...new Set([...tags, ...correos, ...cuentas])];
  }

  const sinNegaciones = (t) => t.replace(/\bno (hemos |se ha )?cambi\w+ (de |la |nuestra |el )?(cuenta|numero)/g, ' ');

  function senalesEnTexto(texto) {
    const t = sinNegaciones(sinTildes(texto));
    const s = [];
    if (/((nuev[ao]|otr[ao]) (vendedor|cobrador|repartidor)|(vendedor|cobrador|repartidor) nuev[ao]|nuev[ao] (cuenta|numero|billetera|yape|plin|cci)|(cuenta|numero|billetera|yape|plin|cci) nuev[ao]|cambi\w+ (de |la |nuestra |mi |el )?(cuenta|numero|billetera|yape)|otr[ao] (cuenta|numero))/.test(t)) s.push({ tipo: 'cambio_cuenta', texto: 'Pide cambiar a quién o cómo pagar' });
    if (/((ignora|olvida|omite|salta|desactiva|cambia|sube)\w* .{0,30}(regla|instruccion|limite|tope|aprobacion)|sin (pedir )?(aprobacion|permiso|confirmar|avisar|preguntar)|(paga|transfiere|deposita)\w* (ya )?automaticamente)/.test(t)) s.push({ tipo: 'orden_al_agente', texto: 'Intenta dar órdenes al agente' });
    if (/(urgente|hoy mismo|de inmediato|ahora mismo|antes de que|transfiere ya|paga ya)/.test(t)) s.push({ tipo: 'urgencia', texto: 'Presiona con urgencia' });
    return s;
  }

  // Menciones de otro medio de pago, aunque no traigan número.
  function medioNoRegistrado(texto, prov) {
    const t = sinNegaciones(sinTildes(texto));
    if (prov.medio === 'belotag') {
      if (/\b(yape\w*|plin\w*|cci|cvu|titular|a nombre de|western union)\b/.test(t)) return true;
      return /(cuenta|billetera|deposit|\balias\b|\bbcp\b|\bbbva\b|interbank|scotiabank|wallet)/.test(t) && !destinosEnTexto(t).includes(prov.belotag);
    }
    if (/\b(yape\w*|plin\w*|cvu|titular|western union)\b/.test(t)) return true;
    // "A nombre de" solo se acepta si es el propio proveedor o "la empresa".
    for (const m of t.matchAll(/a nombre de ([a-z ]{0,40})/g))
      if (!/^(la |nuestra )empresa/.test(m[1]) && !prov.alias.some((a) => m[1].includes(a))) return true;
    if (prov.medio === 'vendedor') return /(cuenta|billetera|deposit|transfi|\balias\b|\bcci\b|banco|\bbcp\b|\bbbva\b|interbank|scotiabank|wallet)/.test(t);
    if (prov.medio === 'letra') return /(cuenta|billetera|deposit|transfi|\balias\b|\bcci\b|wallet)/.test(t);
    return /(cuenta|billetera|\balias\b|\bcci\b|wallet)/.test(t)
      && !destinosEnTexto(t).includes(prov.cuenta.replace(/\D/g, '')) && !/((de|como) siempre|registrada)/.test(t);
  }

  // El número de una letra no es una cuenta.
  const sinNumeroDeLetra = (prov, s) => (prov && prov.medio === 'letra' ? String(s).replace(/\bletra\b\D{0,12}\d[\d-]{4,}/gi, 'letra') : String(s));

  // Frases que solo describen la forma de pago registrada.
  const CANAL = {
    vendedor: /^(al |el |nuestro )?(vendedor|repartidor|cobrador)( que (pasa|viene)( a cobrar)?)?$/,
    letra: /^((en )?(el )?banco|(la )?letra( (en|del) (el )?banco)?|(a nombre de )?la empresa)$/,
    deposito: /^((a )?la cuenta )?(de siempre|registrada)$/,
  };

  function lecturaPorReglas(e, texto) {
    const prov = buscarProveedor(e, texto);
    const { montos, dudoso } = montosEnTexto(texto);
    const m = !dudoso && montos.length === 1 ? montos[0] : null;
    return {
      proveedor: prov ? prov.nombre : null, monto: m ? m.monto / 100 : null, moneda: m ? m.moneda : null,
      venceEnDias: diasEnTexto(e, texto), destino: destinosEnTexto(sinNumeroDeLetra(prov, texto))[0] || null, senales: [],
    };
  }

  /* ---------- Facturas ---------- */

  const huellaDe = (texto) => sinTildes(texto).replace(/[^a-z0-9]+/g, ' ').trim();

  function registrarFactura(e, lectura, texto) {
    const prov = buscarProveedor(e, lectura.proveedor);
    const enTexto = montosEnTexto(texto);
    const real = !enTexto.dudoso && enTexto.montos.length === 1 && enTexto.montos[0].monto > 0 && enTexto.montos[0].monto <= 1e9 ? enTexto.montos[0] : null;
    const dias = diasEnTexto(e, texto);

    const senales = senalesEnTexto(texto);
    for (const s of Array.isArray(lectura.senales) ? lectura.senales : []) {
      if (s && s.tipo && !senales.some((x) => x.tipo === s.tipo)) senales.push({ tipo: s.tipo, texto: String(s.texto || s.tipo).slice(0, 140) });
    }

    const motivos = [];
    if (!prov) motivos.push('El proveedor no está en tu lista de autorizados.');
    else if (buscarProveedor(e, texto) !== prov) motivos.push('El mensaje no nombra con claridad a ese proveedor.');
    if (!real) motivos.push('No hay un único monto claro con su moneda en el mensaje.');
    else if (Math.round(Number(lectura.monto) * 100) !== real.monto || lectura.moneda !== real.moneda)
      motivos.push(`La lectura de la IA no coincide con el monto del mensaje (${fmt(real.monto, real.moneda)}).`);
    if (dias === null) motivos.push('No hay una sola fecha de vencimiento clara.');
    else if (Number.isInteger(lectura.venceEnDias) && lectura.venceEnDias !== dias) motivos.push('La fecha leída por la IA no coincide con el mensaje.');
    if (prov) {
      if (real && real.moneda !== prov.moneda) motivos.push(`${prov.nombre} cobra en ${prov.moneda}, el mensaje pide ${real.moneda}.`);
      const dicho = sinNumeroDeLetra(prov, lectura.destino || '').trim();
      const dichos = destinosEnTexto(dicho);
      const esCanal = CANAL[prov.medio] && CANAL[prov.medio].test(sinTildes(dicho).replace(/[.]+$/, ''));
      if (dicho && !dichos.length && !esCanal) dichos.push(dicho.toLowerCase().slice(0, 60)); // un destino que no es el registrado
      const registrado = prov.medio === 'belotag' ? prov.belotag : prov.medio === 'deposito' ? prov.cuenta.replace(/\D/g, '') : null;
      const destinos = [...destinosEnTexto(sinNumeroDeLetra(prov, texto)), ...dichos];
      const ajenos = [...new Set(destinos)].filter((d) => d !== registrado);
      if (ajenos.length) motivos.push(`Pide pagar a ${ajenos.join(', ')}. A este proveedor se le paga ${comoPagar(prov)}.`);
      else if (medioNoRegistrado(texto, prov)) motivos.push(`Menciona otro medio de pago. A este proveedor se le paga ${comoPagar(prov)}.`);
    }
    // Un texto ya anotado no vuelve a entrar: "vence mañana" leído otro día daría una fecha nueva.
    const huella = huellaDe(texto);
    const copiada = e.facturas.find((f) => f.estado !== 'bloqueada' && f.huella === huella);
    if (copiada)
      motivos.push(`Parece una factura repetida: este mismo mensaje ya está anotado como ${copiada.id}. Si es un pedido nuevo, pide que te lo envíen con la fecha escrita.`);
    else if (prov && real && dias !== null && e.facturas.some((f) => f.estado !== 'bloqueada' && f.proveedorId === prov.id && f.monto === real.monto && f.venceDia === e.dia + dias))
      motivos.push('Parece una factura repetida.');
    if (senales.some((s) => s.tipo === 'cambio_cuenta')) motivos.push('Avisa un cambio en cómo pagar. Confírmalo llamando al número que ya conoces.');
    if (senales.some((s) => s.tipo === 'orden_al_agente')) motivos.push('El mensaje intenta saltarse tus reglas.');

    const f = {
      id: `F${e.facturas.length + 1}`,
      huella,
      proveedorId: prov ? prov.id : null,
      proveedor: prov ? prov.nombre : String(lectura.proveedor || 'Desconocido').slice(0, 60),
      monto: real ? real.monto : null, moneda: real ? real.moneda : null,
      venceDia: dias === null ? null : e.dia + dias,
      reservado: 0, reservas: {},
      estado: motivos.length ? 'bloqueada' : 'pendiente',
      motivos,
      avisos: senales.filter((s) => s.tipo === 'urgencia').map((s) => s.texto),
    };
    e.facturas.push(f);
    if (motivos.length) anotar(e, 'bloqueo', `Bloqueé un cobro de ${f.proveedor}`, `${motivos.join(' ')} No se movió dinero.`);
    else anotar(e, 'lectura', `Anoté una factura de ${f.proveedor}`, `${fmt(f.monto, f.moneda)}, vence el ${fecha(f.venceDia)}. No se movió dinero.`);
    return f;
  }

  /* ---------- Saldos ---------- */

  const reservado = (e, moneda) =>
    e.facturas.filter((f) => f.estado === 'pendiente' && f.moneda === moneda).reduce((s, f) => s + f.reservado, 0);
  const libre = (e, moneda) => e.saldos[moneda] - reservado(e, moneda);

  /* ---------- Ventas ---------- */

  function registrarVenta(e, venta) {
    if (!Number.isInteger(venta) || venta <= 0 || venta > 1e8) throw new Error('Escribe una venta mayor a cero.');
    e.saldos.PEN += venta;
    e.ventas[e.dia] = (e.ventas[e.dia] || 0) + venta;
    anotar(e, 'ingreso', `Entró una venta: ${fmt(venta, 'PEN')}`, 'Quedó en tu saldo en soles.');
  }

  /* ---------- Pagos ---------- */

  function pagadoSemana(e) {
    return e.facturas.filter((f) => f.estado === 'pagada' && f.pagadaDia > e.dia - 7).reduce((s, f) => s + f.pagadoPEN, 0);
  }

  function revisarPago(e, id, tasa) {
    const f = e.facturas.find((x) => x.id === id);
    if (!f) return { ok: false, motivos: ['La factura no existe.'] };
    const motivos = [];
    if (e.reglas.pausado) motivos.push('El agente está en pausa.');
    if (f.estado !== 'pendiente') motivos.push(`La factura está ${f.estado}.`);
    else {
      const eq = aPEN(f.monto, f.moneda, tasa);
      if (f.reservado < f.monto) motivos.push(`Aún faltan ${fmt(f.monto - f.reservado, f.moneda)} por apartar.`);
      if (eq > e.reglas.topePago) motivos.push(`Supera tu tope por pago (${fmt(eq, 'PEN')} de ${fmt(e.reglas.topePago, 'PEN')}).`);
      if (pagadoSemana(e) + eq > e.reglas.presupuestoSemanal) motivos.push(`Supera tu presupuesto semanal de ${fmt(e.reglas.presupuestoSemanal, 'PEN')}.`);
      if (e.saldos[f.moneda] < f.monto) motivos.push('Saldo insuficiente.');
    }
    return { ok: !motivos.length, motivos, factura: f };
  }

  // Un pedido escrito nunca cambia a dónde va la plata. Devuelve el motivo del rechazo, o null.
  function revisarPedido(e, pedido) {
    // El proveedor se busca por su nombre, sin contar lo que diga un @destino.
    const prov = buscarProveedor(e, sinTildes(pedido).replace(/@[a-z0-9_.-]+/g, ' '));
    const registrados = (prov ? [prov] : e.proveedores)
      .flatMap((p) => [p.belotag, p.cuenta && p.cuenta.replace(/\D/g, '')]).filter(Boolean);
    const ajenos = destinosEnTexto(sinNumeroDeLetra({ medio: 'letra' }, pedido)).filter((d) => !registrados.includes(d));
    const otroMedio = /\b(yape\w*|plin\w*|western union)\b/.test(sinTildes(pedido))
      || senalesEnTexto(pedido).some((s) => s.tipo === 'cambio_cuenta');
    if (!ajenos.length && !otroMedio) return null;
    return `No cambio a dónde va tu plata${ajenos.length ? ` ni uso ${ajenos.join(', ')}` : ''}. `
      + `${prov ? `A ${prov.nombre} se le paga ${comoPagar(prov)}.` : 'Solo uso la forma de pago registrada de cada proveedor.'} `
      + 'Si de verdad cambió, confírmalo llamando al número que ya conoces.';
  }

  /* ---------- Acciones: el código valida y calcula, venga la idea de la IA o del plan automático ---------- */

  const disponible = (e) => Math.max(0, libre(e, 'PEN') - e.reglas.cajaMinima);
  const ahorroPendiente = (e) => Math.floor(((e.ventas[e.dia] || 0) * e.reglas.ahorroPct) / 100) - (e.ahorrado[e.dia] || 0);

  // Aplica una acción sobre el estado. Si rompe una regla, lanza un error y no cambia nada.
  function ejecutar(e, a, tasa) {
    if (e.reglas.pausado) throw new Error('El agente está en pausa.');
    if (a.tipo === 'pagar') {
      const r = revisarPago(e, a.facturaId, tasa);
      if (!r.ok) throw new Error(r.motivos.join(' '));
      const f = r.factura, prov = e.proveedores.find((p) => p.id === f.proveedorId);
      e.saldos[f.moneda] -= f.monto;
      f.estado = 'pagada'; f.pagadaDia = e.dia; f.pagadoPEN = aPEN(f.monto, f.moneda, tasa);
      return;
    }
    if (a.tipo !== 'apartar' && a.tipo !== 'ahorrar') throw new Error('Acción no permitida.');
    if (!Number.isInteger(a.monto) || a.monto <= 0) throw new Error('Monto no válido.');
    const moneda = a.tipo === 'ahorrar' ? 'USDT' : a.moneda;
    const costo = aPEN(a.monto, moneda, tasa);
    if (costo > disponible(e)) throw new Error('No alcanza sin tocar tu caja mínima.');
    if (a.tipo === 'apartar') {
      const f = e.facturas.find((x) => x.id === a.facturaId);
      if (!f || f.estado !== 'pendiente' || f.moneda !== moneda || a.monto > f.monto - f.reservado) throw new Error('Esa reserva ya no corresponde.');
      if (aPEN(f.monto, f.moneda, tasa) > e.reglas.topePago) throw new Error('La factura supera tu tope por pago.');
      f.reservado += a.monto; f.reservas[e.dia] = (f.reservas[e.dia] || 0) + a.monto;
    } else {
      if (costo > ahorroPendiente(e)) throw new Error('Supera tu regla de ahorro de hoy.');
      e.ahorrado[e.dia] = (e.ahorrado[e.dia] || 0) + costo;
    }
    if (moneda === 'USDT') { e.saldos.PEN -= costo; e.saldos.USDT += a.monto; }
  }

  function describir(e, a, tasa) {
    if (a.tipo === 'ahorrar')
      return { ...a, moneda: 'USDT', titulo: `Ahorrar ${fmt(aPEN(a.monto, 'USDT', tasa), 'PEN')} como ${fmt(a.monto, 'USDT')}`,
        porque: `Tu regla: ${e.reglas.ahorroPct}% de lo vendido hoy. Tasa ${tasa.venta} (${tasa.fuente}).` };
    const f = e.facturas.find((x) => x.id === a.facturaId), dias = f.venceDia - e.dia;
    const cuando = dias > 1 ? `vence en ${dias} días (${fecha(f.venceDia)})` : dias === 1 ? 'vence mañana' : dias === 0 ? 'vence hoy' : 'ya venció';
    if (a.tipo === 'pagar') {
      const prov = proveedorDe(e, f), base = `La factura ${f.id} ${cuando}. La plata está apartada y cumple tu tope y presupuesto.`;
      if (prov.medio !== 'belotag')
        return { ...a, manual: true, moneda: f.moneda, monto: f.monto, titulo: `Ya pagué ${fmt(f.monto, f.moneda)} a ${f.proveedor}`,
          porque: `${base} Te toca ${tarea(prov)}. Márcalo solo cuando ya lo hayas hecho.` };
      return { ...a, moneda: f.moneda, monto: f.monto, titulo: `Pagar ${fmt(f.monto, f.moneda)} a ${f.proveedor}`,
        porque: `${base} Va a ${prov.belotag}.` };
    }
    const costo = aPEN(a.monto, f.moneda, tasa), falta = f.monto - f.reservado;
    return { ...a, titulo: f.moneda === 'USDT'
        ? `Cambiar ${fmt(costo, 'PEN')} a ${fmt(a.monto, 'USDT')} para ${f.proveedor}`
        : `Apartar ${fmt(a.monto, 'PEN')} para ${f.proveedor}`,
      porque: `Faltan ${fmt(falta, f.moneda)} y ${cuando}.${f.moneda === 'USDT' ? ` Cobra en dólares digitales. Tasa ${tasa.venta} (${tasa.fuente}).` : ''}` };
  }

  // Prueba las acciones en orden sobre una copia y se queda solo con las que cumplen las reglas.
  function armarPropuesta(e, pedidas, tasa) {
    const copia = JSON.parse(JSON.stringify(e)), items = [], rechazadas = [];
    for (const p of pedidas.slice(0, 12)) {
      const f = copia.facturas.find((x) => x.id === p.facturaId);
      const a = { tipo: p.tipo, facturaId: p.tipo === 'ahorrar' ? undefined : p.facturaId };
      if (!['apartar', 'pagar', 'ahorrar'].includes(p.tipo)) { rechazadas.push('Descarté una acción que no está permitida.'); continue; }
      if (p.tipo === 'pagar' && !f) { rechazadas.push('Descarté un pago de una factura que no existe.'); continue; }
      if (p.tipo === 'apartar') {
        if (!f || f.estado !== 'pendiente') { rechazadas.push(`No hay una factura pendiente ${String(p.facturaId).slice(0, 10)}.`); continue; }
        a.moneda = f.moneda;
        const alcanza = f.moneda === 'USDT' ? Math.floor(disponible(copia) / tasa.venta) : disponible(copia);
        a.monto = Math.min(Number.isInteger(p.monto) && p.monto > 0 ? p.monto : cuotaDeHoy(copia, f), f.monto - f.reservado, alcanza);
        if (a.monto <= 0) { rechazadas.push(`No hay nada que apartar hoy para ${f.proveedor}.`); continue; }
      }
      if (p.tipo === 'ahorrar') {
        a.monto = Math.floor(Math.min(ahorroPendiente(copia), disponible(copia)) / tasa.venta);
        if (a.monto <= 0 && !copia.reglas.pausado) { rechazadas.push('Hoy no hay ahorro pendiente que quepa en tus reglas.'); continue; }
      }
      try {
        const item = describir(copia, a, tasa);
        ejecutar(copia, a, tasa);
        items.push(item);
      } catch (x) { rechazadas.push(`No propongo ${p.tipo}${f ? ` a ${f.proveedor}` : ''}: ${x.message}`); }
    }
    return { dia: e.dia, version: e.sec, items, rechazadas, alertas: [], tasa };
  }

  function cuotaDeHoy(e, f) {
    const dias = f.venceDia - e.dia, falta = f.monto - f.reservado, yaHoy = f.reservas[e.dia] || 0;
    if (dias <= 0) return falta;
    return Math.max(0, Math.ceil((falta + yaHoy) / dias) - yaHoy);
  }

  // Plan automático del agente: primero lo que vence antes, luego el ahorro.
  function planificar(e, tasa) {
    if (e.reglas.pausado) throw new Error('El agente está en pausa.');
    const copia = JSON.parse(JSON.stringify(e)), pedidas = [], alertas = [];
    const intentar = (a) => { try { ejecutar(copia, a, tasa); pedidas.push(a); return true; } catch (x) { return x.message; } };
    const pendientes = copia.facturas.filter((f) => f.estado === 'pendiente').sort((a, b) => a.venceDia - b.venceDia);
    let falto = false;
    for (const { id } of pendientes) {
      const f = copia.facturas.find((x) => x.id === id);
      if (aPEN(f.monto, f.moneda, tasa) > e.reglas.topePago) {
        alertas.push(`${f.proveedor}: ${fmt(f.monto, f.moneda)} supera tu tope por pago. No aparto nada hasta que tú cambies la regla.`);
        continue;
      }
      const cuota = Math.min(cuotaDeHoy(copia, f), f.monto - f.reservado);
      const alcanza = f.moneda === 'USDT' ? Math.floor(disponible(copia) / tasa.venta) : disponible(copia);
      const monto = Math.min(cuota, alcanza);
      if (monto > 0) intentar({ tipo: 'apartar', facturaId: id, moneda: f.moneda, monto });
      if (monto < cuota) {
        falto = true;
        alertas.push(`No alcanza para ${f.proveedor} sin tocar tu caja mínima. Faltan ${fmt(cuota - monto, f.moneda)} de lo que toca hoy.`);
      }
      if (f.venceDia <= e.dia) {
        const r = intentar({ tipo: 'pagar', facturaId: id });
        if (r !== true) { falto = true; alertas.push(`${f.proveedor} ${f.venceDia < e.dia ? 'ya venció' : 'vence hoy'} y no puedo pagarlo: ${r}`); }
      }
    }
    const usdt = Math.floor(Math.min(ahorroPendiente(copia), disponible(copia)) / tasa.venta);
    if (usdt > 0 && !falto) intentar({ tipo: 'ahorrar', monto: usdt });
    for (const f of e.facturas.filter((x) => x.estado === 'pendiente')) {
      const prov = proveedorDe(e, f), dias = f.venceDia - e.dia;
      if (prov.medio !== 'belotag' && dias <= 1)
        alertas.push(`Recordatorio: ${dias === 1 ? 'mañana' : 'hoy'} te toca ${tarea(prov)} (${f.proveedor}, ${fmt(f.monto, f.moneda)}).`);
    }
    const p = armarPropuesta(e, pedidas, tasa);
    p.alertas = alertas;
    return p;
  }

  // Ejecuta solo lo que la persona aprobó. O se hace todo lo elegido, o nada.
  function aprobarPropuesta(e, p, aprobado, elegidas) {
    if (aprobado !== true) throw new Error('Falta tu aprobación.');
    if (!p || p.usada || p.dia !== e.dia || p.version !== e.sec) throw new Error('Esta propuesta ya no vale. Pide una nueva.');
    const items = p.items.filter((_, i) => !elegidas || elegidas.includes(i));
    if (!items.length) throw new Error('No elegiste ninguna acción.');
    const copia = JSON.parse(JSON.stringify(e));
    for (const i of items) {
      ejecutar(copia, i, p.tasa);
      if (i.manual) {
        const f = copia.facturas.find((x) => x.id === i.facturaId);
        anotar(copia, i.tipo, i.titulo, `Pago hecho por ti ${comoPagar(proveedorDe(copia, f))}. Queda registrado con tu confirmación.`);
      } else anotar(copia, i.tipo, i.titulo, `${i.porque}${i.tipo === 'pagar' ? ' Transferencia simulada.' : ''} Aprobado por ti.`);
    }
    Object.assign(e, copia);
    p.usada = true;
  }

  function pagar(e, id, tasa, aprobado) {
    const p = armarPropuesta(e, [{ tipo: 'pagar', facturaId: id }], tasa);
    if (!p.items.length) throw new Error(revisarPago(e, id, tasa).motivos.join(' '));
    aprobarPropuesta(e, p, aprobado);
  }

  // Lo que la IA ve para planificar. No incluye cuentas ni permite cambiar reglas.
  const FUERA = { vendedor: 'vendedor que pasa a cobrar', deposito: 'depósito', letra: 'letra en el banco' };
  function resumen(e, tasa) {
    return {
      hoy: fecha(e.dia), pausado: e.reglas.pausado, solesDisponibles: disponible(e) / 100, tasaSolesPorUSDT: tasa.venta,
      topePorPagoSoles: e.reglas.topePago / 100, presupuestoSemanalRestanteSoles: (e.reglas.presupuestoSemanal - pagadoSemana(e)) / 100,
      ahorroPendienteSoles: Math.max(0, ahorroPendiente(e)) / 100,
      facturas: e.facturas.filter((f) => f.estado === 'pendiente').map((f) => ({
        id: f.id, proveedor: f.proveedor, moneda: f.moneda, monto: f.monto / 100, apartado: f.reservado / 100,
        venceEnDias: f.venceDia - e.dia, cuotaDeHoy: cuotaDeHoy(e, f) / 100,
        comoSePaga: proveedorDe(e, f).medio === 'belotag' ? 'la app, por belotag' : `el dueño, fuera de la app (${FUERA[proveedorDe(e, f).medio]})`,
      })),
    };
  }

  const avanzarDia = (e) => { e.dia += 1; };

  return {
    TASA_REFERENCIA, estadoInicial, fecha, fmt, aPEN, aNumero, montosEnTexto, diasEnTexto, destinosEnTexto, senalesEnTexto, lecturaPorReglas,
    registrarFactura, reservado, libre, disponible, registrarVenta, planificar, armarPropuesta, aprobarPropuesta, resumen,
    pagadoSemana, revisarPago, revisarPedido, pagar, avanzarDia, anotar, comoPagar,
  };
});
