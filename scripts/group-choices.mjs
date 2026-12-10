// Receives the already ordered catalog. A display group never owns a route.
export function groupChoices(groups, providerName, sourceLabel) {
  const pixelSources = new Map([
    ['pixel-codex', 'native'],
    ['pixel-codex-subscription', 'subscription'],
    ['pixel-api', 'api'],
  ]);
  const ids = new Map();
  const names = new Map();
  const nameKey = model => model.name.trim().toLowerCase();
  const record = (index, key, provider) => {
    if (!index.has(key)) index.set(key, new Set());
    index.get(key).add(provider);
  };
  for (const group of groups) {
    if (!pixelSources.has(group.id)) continue;
    for (const model of group.models) {
      record(ids, model.id, group.id);
      record(names, nameKey(model), group.id);
    }
  }
  const result = [];
  const pixel = { key: 'family/pixel', label: 'Pixel', rows: [] };
  for (const group of groups) {
    if (group.models.length === 0) continue;
    const provider = { id: group.id, name: providerName(group) };
    const source = pixelSources.get(group.id);
    const display = source === undefined
      ? { key: `provider/${group.id}`, label: provider.name, rows: [] }
      : pixel;
    if (display.rows.length === 0) result.push(display);
    for (const model of group.models) {
      const duplicate = source !== undefined &&
        (ids.get(model.id).size > 1 || names.get(nameKey(model)).size > 1);
      const prefix = duplicate ? `${sourceLabel(source)}: ` : '';
      display.rows.push({ provider, model, name: prefix + model.name, prefix });
    }
  }
  return result;
}
