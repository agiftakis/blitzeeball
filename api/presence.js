// BlitzeeBall — live "players online" presence counter.
// The game page POSTs a heartbeat every 30s with a random per-visit ID.
// Nothing personal is stored — just that random ID and a timestamp, in a
// Neon table (bb_presence). POST {id} = heartbeat, POST {id, bye:1} =
// leaving, GET = read-only count (used by the landing page, which never
// counts itself). "Online" = seen within the last 75 seconds. Stale rows
// are swept opportunistically so the table stays tiny. On any error the
// endpoint returns online:null and the pages simply hide the badge — a
// wrong number is never shown.
const DB = process.env.PRESENCE_DATABASE_URL;
let HOST = null;
try { HOST = new URL(DB).hostname; } catch (e) {}

async function sql(query, params) {
  const r = await fetch('https://' + HOST + '/sql', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'Neon-Connection-String': DB },
    body: JSON.stringify({ query, params: params || [] }),
  });
  if (!r.ok) throw new Error('neon ' + r.status);
  return r.json();
}

const ID_OK = /^[A-Za-z0-9-]{8,64}$/;

module.exports = async (req, res) => {
  res.setHeader('cache-control', 'no-store');
  try {
    if (!HOST) throw new Error('not configured');
    let body = req.body;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
    body = body || {};
    if (req.method === 'POST' && body.id && ID_OK.test(body.id)) {
      if (body.bye) {
        await sql('DELETE FROM bb_presence WHERE id = $1', [body.id]);
      } else {
        await sql('INSERT INTO bb_presence (id, seen_at) VALUES ($1, now()) ON CONFLICT (id) DO UPDATE SET seen_at = now()', [body.id]);
      }
      await sql("DELETE FROM bb_presence WHERE seen_at < now() - interval '10 minutes'");
    }
    const out = await sql("SELECT count(*)::int AS n FROM bb_presence WHERE seen_at > now() - interval '75 seconds'");
    res.status(200).json({ online: out.rows[0].n });
  } catch (e) {
    res.status(500).json({ online: null });
  }
};
