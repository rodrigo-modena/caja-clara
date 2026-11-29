/* Consulta la API pública de precios de belo (documentada para el hackathon).
 * Si no encuentra el par USDT/soles o el valor no es razonable, la app usa su referencia simulada. */
let ultimo = null; // último precio bueno, por si belo limita los pedidos

module.exports = async (req, res) => {
  try {
    const r = await fetch('https://api.belo.app/public/price', { signal: AbortSignal.timeout(6000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const cuerpo = await r.json();
    const lista = Array.isArray(cuerpo) ? cuerpo : Object.values(cuerpo).find(Array.isArray) || Object.entries(cuerpo).map(([pair, v]) => ({ pair, ...v }));
    const nombre = (x) => String(x.pairCode || x.pair || x.symbol || '').toUpperCase().replace(/[^A-Z]/g, '');
    const par = ['USDTPERT', 'USDTPEN'].map((n) => lista.find((x) => nombre(x) === n)).find(Boolean);
    if (!par) throw new Error('Par USDT/soles no encontrado');
    const venta = Number(par.ask), compra = Number(par.bid);
    if (!(venta > 2 && venta < 6 && compra > 2 && compra <= venta)) throw new Error('Precio fuera de rango');
    const corto = (x) => Math.round(x * 10000) / 10000;
    const fuente = `API pública de belo, USDT/${nombre(par) === 'USDTPERT' ? 'PERt' : 'PEN'}`;
    ultimo = { precio: { compra: corto(compra), venta: corto(venta), fuente }, hora: Date.now() };
    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=1800');
    return res.status(200).json(ultimo.precio);
  } catch (e) {
    console.error('precio', e.message);
    const minutos = ultimo ? Math.round((Date.now() - ultimo.hora) / 60000) : Infinity;
    if (minutos <= 30) return res.status(200).json({ ...ultimo.precio, fuente: `${ultimo.precio.fuente}, dato de hace ${minutos} min` });
    return res.status(502).json({ error: 'Precio no disponible' });
  }
};
