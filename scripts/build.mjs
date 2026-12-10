import { dirname, resolve, sep } from 'node:path';
import { mkdir, writeFile, copyFile, readdir, rm } from 'node:fs/promises';
const files = {
  'index.html': ['ui/index.html', 'text/html; charset=utf-8'],
  'fas-mobile-crest.webp': ['ui/fas-mobile-crest.webp', 'image/webp'],
  'fas-banner.webp': ['ui/fas-banner.webp', 'image/webp'],
  'fas-crest.webp': ['ui/fas-crest.webp', 'image/webp'],
  'cage-fortress.webp': ['ui/cage-fortress.webp', 'image/webp'],
  'style.css': ['ui/style.css', 'text/css; charset=utf-8'],
  'style-player-profile.css': ['ui/style.css', 'text/css; charset=utf-8'],
  'style-fc-emblem.css': ['ui/style.css', 'text/css; charset=utf-8'],
  'style-fc-alignment.css': ['ui/style.css', 'text/css; charset=utf-8'],
  'style-fc-chart.css': ['ui/style.css', 'text/css; charset=utf-8'],
  'style-fc-pie.css': ['ui/style.css', 'text/css; charset=utf-8'],
  'style-troop-rows.css': ['ui/style.css', 'text/css; charset=utf-8'],
  'style-rankings.css': ['ui/style.css', 'text/css; charset=utf-8'],
  'app-rankings.js': ['ui/app.js', 'text/javascript; charset=utf-8'],
  'troops-level.js': ['ui/troops-level.js', 'text/javascript; charset=utf-8'],
  'compare-view.js': ['ui/compare-view.js', 'text/javascript; charset=utf-8'],
  'rankings-view.js': ['ui/rankings-view.js', 'text/javascript; charset=utf-8'],
  'app.js': ['ui/app.js', 'text/javascript; charset=utf-8'],
  'app-player-profile.js': ['ui/app.js', 'text/javascript; charset=utf-8'],
  'app-item-language.js': ['ui/app.js', 'text/javascript; charset=utf-8'],
  'app-fc-emblem.js': ['ui/app.js', 'text/javascript; charset=utf-8'],
  'app-fc-alignment.js': ['ui/app.js', 'text/javascript; charset=utf-8'],
  'app-fc-chart.js': ['ui/app.js', 'text/javascript; charset=utf-8'],
  'app-member-imports.js': ['ui/app.js', 'text/javascript; charset=utf-8'],
  'app-troop-notes.js': ['ui/app.js', 'text/javascript; charset=utf-8'],
  'app-equipment-toggle.js': ['ui/app.js', 'text/javascript; charset=utf-8'],
  'app-troop-rows.js': ['ui/app.js', 'text/javascript; charset=utf-8'],
  'model.js': ['ui/model.js', 'text/javascript; charset=utf-8'],
  'model-fc-emblem.js': ['ui/model.js', 'text/javascript; charset=utf-8'],
  'rally-bonuses.js': ['ui/rally-bonuses.js', 'text/javascript; charset=utf-8'],
  'rally-reconstruction.js': ['ui/rally-reconstruction.js', 'text/javascript; charset=utf-8'],
  'troop-reports.js': ['ui/troop-reports.js', 'text/javascript; charset=utf-8'],
  'troop-items.js': ['ui/troop-items.js', 'text/javascript; charset=utf-8'],
  'troop-view.js': ['ui/troop-view.js', 'text/javascript; charset=utf-8'],
  'troop-view-player-profile.js': ['ui/troop-view.js', 'text/javascript; charset=utf-8'],
  'troop-view-item-language.js': ['ui/troop-view.js', 'text/javascript; charset=utf-8'],
  'troop-view-fc-emblem.js': ['ui/troop-view.js', 'text/javascript; charset=utf-8'],
  'troop-view-fc-alignment.js': ['ui/troop-view.js', 'text/javascript; charset=utf-8'],
  'troop-view-notes.js': ['ui/troop-view.js', 'text/javascript; charset=utf-8'],
  'troop-view-equipment-toggle.js': ['ui/troop-view.js', 'text/javascript; charset=utf-8'],
  'troop-view-rows.js': ['ui/troop-view.js', 'text/javascript; charset=utf-8'],
  'guild-snapshot.js': ['ui/guild-snapshot.js', 'text/javascript; charset=utf-8'],
  'guild-snapshot-view.js': ['ui/guild-snapshot-view.js', 'text/javascript; charset=utf-8'],
  'power.js': ['ui/power.js', 'text/javascript; charset=utf-8'],
  'power-view.js': ['ui/power-view.js', 'text/javascript; charset=utf-8'],
  'power-view-player-profile.js': ['ui/power-view.js', 'text/javascript; charset=utf-8'],
  'power-view-item-language.js': ['ui/power-view.js', 'text/javascript; charset=utf-8'],
  'power-view-fc-emblem.js': ['ui/power-view.js', 'text/javascript; charset=utf-8'],
  'power-view-fc-alignment.js': ['ui/power-view.js', 'text/javascript; charset=utf-8'],
  'power-view-troop-notes.js': ['ui/power-view.js', 'text/javascript; charset=utf-8'],
  'power-view-equipment-toggle.js': ['ui/power-view.js', 'text/javascript; charset=utf-8'],
  'power-view-troop-rows.js': ['ui/power-view.js', 'text/javascript; charset=utf-8'],
  'cage-import.js': ['ui/cage-import.js', 'text/javascript; charset=utf-8'],
  'cage-json.js': ['ui/cage-json.js', 'text/javascript; charset=utf-8'],
  'cage.js': ['ui/cage.js', 'text/javascript; charset=utf-8'],
  'imports.js': ['ui/imports.js', 'text/javascript; charset=utf-8'],
  'ocr/tesseract.js': ['vendor/tesseract.js', 'text/javascript'],
  'ocr/worker.js': ['vendor/worker.js', 'text/javascript'],
  'ocr/core.js': ['vendor/core.js', 'text/javascript'],
  'ocr/tesseract-core-lstm.wasm': ['vendor/tesseract-core-lstm.wasm', 'application/wasm'],
  'ocr/eng.traineddata.gz': ['vendor/eng.traineddata.gz', 'application/octet-stream'],
  'zip.js': ['vendor/zip.js', 'text/javascript']
};
const catalogRoot = 'ui/troop-catalog';
for (const name of ['catalog', 'attributes', 'icons']) {
  files['troop-catalog/' + name + '.json'] = [catalogRoot + '/' + name + '.json', 'application/json'];
}
for (const name of await readdir(catalogRoot + '/icons')) {
  files['troop-catalog/icons/' + name] = [
    catalogRoot + '/icons/' + name,
    name.endsWith('.svg') ? 'image/svg+xml' : 'image/png'
  ];
}
const api = new URL(process.env.FAS_API_ORIGIN ?? 'http://127.0.0.1:8787');
const local = api.protocol === 'http:' && ['localhost','127.0.0.1'].includes(api.hostname);
if ((!local && api.protocol !== 'https:') || api.href !== api.origin+'/') {
  throw new Error('FAS_API_ORIGIN must be an HTTPS origin without a path.');
}
const editorOrigin = process.env.FAS_EDITOR_ORIGIN ? new URL(process.env.FAS_EDITOR_ORIGIN) : null;
if (editorOrigin && (editorOrigin.protocol !== 'https:' || editorOrigin.href !== editorOrigin.origin+'/')) {
  throw new Error('FAS_EDITOR_ORIGIN must be an HTTPS origin without a path.');
}
const out = resolve('dist/pages');
if (!out.endsWith(sep+'dist'+sep+'pages')) throw new Error('Unexpected artifact path');
await rm(out,{recursive:true,force:true});
await mkdir(out,{recursive:true});
for (const [url, [path]] of Object.entries(files)) {
  const dest = resolve(out,url);
  if (!dest.startsWith(out+sep)) throw new Error('Asset outside artifact: '+url);
  await mkdir(dirname(dest),{recursive:true});
  await copyFile(path,dest);
}
await writeFile(resolve(out,'panel-config.js'),'export const apiOrigin = '+JSON.stringify(api.origin)+';\nexport const editor = false;\nexport const editorOrigin = '+JSON.stringify(editorOrigin?.origin??'')+';\n');
