let catalogRequest;
const assetRoot = new URL('./troop-catalog/', import.meta.url).href;

export function loadTroopCatalog() {
  return catalogRequest ??= Promise.all(['catalog', 'attributes', 'icons'].map(async name => {
    const response = await fetch(assetRoot + name + '.json');
    if (!response.ok) throw new Error('Could not load ' + name);
    return response.json();
  })).then(([catalog, attributes, manifest]) => ({catalog, attributes, manifest})).catch(error => {
    catalogRequest = undefined;
    throw error;
  });
}

export function iconPaths(manifest, iconKey) {
  const fallback = assetRoot + manifest.placeholder.path;
  const icon = manifest.icons[iconKey];
  return {fallback, src: icon?.status === 'available' ? assetRoot + icon.path : fallback};
}

export function resolveTroopItem(catalog, field, item) {
  if (item.ambiguous) return null;
  if (field === 'heroEquipment') {
    const {type, slot, quality, level, refineLevel} = item;
    const key = [type, slot, quality].join(':');
    const display = catalog.display[key];
    if (!display) return null;
    const property = catalog.properties[key + ':' + level];
    const reform = catalog.reform[refineLevel];
    const scale = raw => Math.floor(raw * (10000 + reform.attrUp) / 10000);
    const attrsRaw = {};
    let flat;
    if (property && reform) {
      for (const [id, raw] of Object.entries(property.baseAttrsRaw)) attrsRaw[id] = scale(raw);
      for (const effect of property.effects) {
        if (level >= effect.minEnhancement) {
          const {attributeId, raw} = effect;
          attrsRaw[attributeId] = (attrsRaw[attributeId] ?? 0) + raw;
        }
      }
      flat = Object.fromEntries(Object.entries(property.baseFlat).map(([id, raw]) => [id, scale(raw)]));
    }
    return {...display, enhancement: level, reformLevel: refineLevel, attrsRaw, flat, incomplete: !property || !reform};
  }
  const entry = catalog[field][item.id];
  if (!entry || (item.slot != null && entry.slot !== item.slot) ||
      (field === 'tomes' && item.type != null && entry.type !== item.type)) return null;
  return entry;
}
