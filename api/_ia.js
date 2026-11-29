/* Llamada compartida a Vercel AI Gateway. El modelo no tiene herramientas ni acceso al dinero. */
const usos = new Map();

// Freno simple por visitante. Es por instancia: no reemplaza un límite real en producción.
function frenado(req) {
  const ip = String(req.headers['x-forwarded-for'] || 'x').split(',')[0].trim(), ahora = Date.now();
  const recientes = (usos.get(ip) || []).filter((t) => ahora - t < 60000);
  recientes.push(ahora); usos.set(ip, recientes);
  return recientes.length > 15;
}

async function pedirJSON(req, res, sistema, usuario) {
  if (frenado(req)) return res.status(429).json({ error: 'Demasiados pedidos. Espera un minuto.' });
  const token = process.env.AI_GATEWAY_API_KEY || req.headers['x-vercel-oidc-token'] || process.env.VERCEL_OIDC_TOKEN;
  if (!token) return res.status(503).json({ error: 'IA no configurada' });
  // Modelos de la capa gratuita de AI Gateway. Si el primero no responde, prueba el siguiente.
  const modelos = process.env.MODELO ? [process.env.MODELO] : ['google/gemini-2.5-flash', 'google/gemini-2.5-flash-lite'];
  for (const modelo of modelos) {
    try {
      const r = await fetch('https://ai-gateway.vercel.sh/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ model: modelo, max_tokens: 3000, temperature: 0, messages: [{ role: 'system', content: sistema }, { role: 'user', content: usuario }] }),
        signal: AbortSignal.timeout(9000),
      });
      if (!r.ok) {
        console.error('AI Gateway', modelo, r.status, (await r.text()).slice(0, 300));
        continue;
      }
      const salida = (await r.json()).choices?.[0]?.message?.content || '';
      return { datos: JSON.parse(salida.slice(salida.indexOf('{'), salida.lastIndexOf('}') + 1)), modelo };
    } catch (e) {
      console.error(modelo, e.message);
    }
  }
  return res.status(502).json({ error: 'La IA no respondió' });
}

module.exports = { pedirJSON };
