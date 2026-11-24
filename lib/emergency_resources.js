// Illustrative simulation, not a calibrated battery or motor model.
export const RESOURCE_MODEL = 'emergency-resources-v2';
export function routeBatteryUse(data, card) {
  return (data.resources?.base_cost_pct ?? 0) + card.E1_battery_pct * (data.resources?.battery_scale ?? 1);
}
export function initialResources(data) {
  return { battery_pct: data.resources?.battery_pct ?? 28, temperature_c: data.resources?.temperature_c ?? 42 };
}
export function nextResources(data, before, card) {
  const settings = data.resources || {}, ambient = settings.ambient_c ?? 25;
  const duration = card.playback_duration_s ?? card.time_s;
  const heat = Math.max(0, card.E1_motor_temp_c - 38) * (settings.heat_gain ?? 1.1);
  return {
    battery_pct: Math.max(0, before.battery_pct - routeBatteryUse(data, card)),
    temperature_c: ambient + (before.temperature_c - ambient) * Math.exp(-duration / (settings.cooling_seconds ?? 120)) + heat,
  };
}
export function resourceHistory(data, segments = []) {
  let state = initialResources(data);
  return segments.map(segment => {
    const card = data.segments[`${segment.from}>${segment.to}`]?.cards.find(c => c.id === segment.chosen);
    if (!card) throw new Error(`Missing emergency route ${segment.from}>${segment.to}:${segment.chosen}`);
    const before = state, after = nextResources(data, before, card); state = after;
    return { model: RESOURCE_MODEL, before, after };
  });
}
export function currentResources(data, segments = []) {
  return resourceHistory(data, segments).at(-1)?.after || initialResources(data);
}
export function interpolateResources(before, after, progress) {
  const p = Math.max(0, Math.min(1, progress));
  return Object.fromEntries(['battery_pct', 'temperature_c'].map(k => [k, before[k] + (after[k] - before[k]) * p]));
}
export function emergencyPlans(data, visited = [], state = initialResources(data)) {
  const remaining = data.goals.map(g => g.id).filter(id => !visited.includes(id));
  const permute = a => a.length ? a.flatMap((id, i) => permute(a.filter((_, j) => i !== j)).map(tail => [id, ...tail])) : [[]];
  return permute(remaining).map(order => {
    let options = [{ state, time_s: 0 }], from = visited.at(-1) || 'start';
    for (const to of order) {
      const entry = data.segments[`${from}>${to}`];
      if (!entry) return { order, cases: 0 };
      const ids = new Set(entry.sets.flat());
      options = options.flatMap(o => entry.cards.filter(c => ids.has(c.id)).map(c => ({ state: nextResources(data, o.state, c), time_s: o.time_s + c.time_s })));
      from = to;
    }
    const range = f => [Math.min(...options.map(f)), Math.max(...options.map(f))];
    return { order, cases: options.length, time_s: range(o => o.time_s), battery_pct: range(o => o.state.battery_pct), temperature_c: range(o => o.state.temperature_c) };
  });
}
