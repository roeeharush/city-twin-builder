// "What happens if X fails": walks the links of a built twin downstream.
//
// supply   -> the consumer fails too, and its own consumers are reached in turn
// network  -> the consumer loses remote control (works locally): warning, stops
// access / operational / protection -> the consumer works degraded: warning, stops
//
// Deterministic on purpose: the same twin and the same failure always give the
// same answer, which a municipality can check line by line.

const AVG_HOUSEHOLD = 3.1;

export function simulateFailure(twin, entityId, { maxDepth = 4 } = {}) {
  const byId = new Map(twin.entities.map((e) => [e.id, e]));
  const out = new Map();
  for (const link of twin.links) {
    if (!out.has(link.from)) out.set(link.from, []);
    out.get(link.from).push(link);
  }

  const affected = new Map([[entityId, { id: entityId, status: "failed", depth: 0, via: null }]]);
  const queue = [entityId];

  while (queue.length) {
    const current = queue.shift();
    const state = affected.get(current);
    if (state.status !== "failed" || state.depth >= maxDepth) continue;

    for (const link of out.get(current) ?? []) {
      const status = link.kind === "supply" ? "failed" : "degraded";
      const previous = affected.get(link.to);
      if (previous && (previous.status === "failed" || status === "degraded")) continue;
      affected.set(link.to, { id: link.to, status, depth: state.depth + 1, via: link });
      if (status === "failed") queue.push(link.to);
    }
  }

  const rows = [...affected.values()]
    .filter((row) => row.id !== entityId)
    .map((row) => ({ ...row, entity: byId.get(row.id) }))
    .filter((row) => row.entity)
    .sort((a, b) => a.depth - b.depth || b.entity.criticality - a.entity.criticality);

  const units = rows.reduce((sum, row) => sum + (row.entity.units ?? 0), 0);
  return {
    source: byId.get(entityId),
    affected: rows,
    failed: rows.filter((r) => r.status === "failed").length,
    degraded: rows.filter((r) => r.status === "degraded").length,
    residentsEstimate: Math.round(units * AVG_HOUSEHOLD),
  };
}
