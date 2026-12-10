import {isForticlad} from './model.js?v=fc21';

const absolute = path => new URL(path, import.meta.url).href;

const loadScript = path => new Promise((resolve,reject) => {
  const script = document.createElement('script');
  script.src = path;
  script.onload = resolve;
  script.onerror = () => reject(new Error('Unable to load the import module.'));
  document.head.append(script);
});

export async function ocrWorker(progress) {
  if (!window.Tesseract) await loadScript(absolute('./ocr/tesseract.js'));
  return new Promise((resolve,reject) => {
    const timer=setTimeout(()=>reject(new Error('OCR could not start. Try again.')),45000);
    const fail=error=>{clearTimeout(timer);reject(new Error(String(error)));};
    Tesseract.createWorker('eng', 1, {
    workerPath: absolute('./ocr/worker.js'), corePath: absolute('./ocr/core.js'),
    langPath: absolute('./ocr'), workerBlobURL:false, errorHandler:fail,
    logger: m => progress(m.status === 'recognizing text' ? 'Reading image · ' + Math.round(m.progress*100) + '%' : 'Starting OCR…')
    }).then(worker=>{clearTimeout(timer);resolve(worker);},fail);
  });
}

export async function screenshots(files, progress) {
  const worker=await ocrWorker(progress);
  try {
    const texts = [];
    for (const file of files) {
      progress('Reading · '+file.name);
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      const scale = Math.min(1.6, 2300/Math.max(bitmap.width,bitmap.height));
      canvas.width = Math.round(bitmap.width*scale);
      canvas.height = Math.round(bitmap.height*scale);
      const context = canvas.getContext('2d');
      context.fillStyle = '#fff';
      context.fillRect(0,0,canvas.width,canvas.height);
      context.drawImage(bitmap,0,0,canvas.width,canvas.height);
      bitmap.close();
      const {data} = await worker.recognize(canvas);
      texts.push(data.text.trim());
    }
    return texts.join('\n');
  } finally { await worker.terminate(); }
}

export async function sheet(file) {
  if (!window.JSZip) await loadScript(absolute('./zip.js'));
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const xml = async name => {
    const item = zip.file(name);
    return item && new DOMParser().parseFromString(await item.async('string'),'application/xml');
  };
  const strings = (await xml('xl/sharedStrings.xml'))?.querySelectorAll('si') ?? [];
  const workbook = await xml('xl/workbook.xml');
  const rels = await xml('xl/_rels/workbook.xml.rels');
  const firstSheet=workbook?.querySelector('sheet');
  const name=firstSheet?.getAttribute('name');
  const relationship=[...(rels?.querySelectorAll('Relationship')??[])]
    .find(r=>r.getAttribute('Id')===firstSheet?.getAttribute('r:id'));
  const target=relationship?.getAttribute('Target');
  const path=target ? (target.startsWith('/') ? target.slice(1) : 'xl/'+target) : 'xl/worksheets/sheet1.xml';
  const document=await xml(path);
  if (!document||document.querySelector('parsererror')) throw new Error('Unable to read worksheet '+(name||'1')+'.');
  return [...document.querySelectorAll('row')].map(row=>{
    const values = [];
    for (const c of row.querySelectorAll('c')) {
      const ref = c.getAttribute('r')?.match(/^[A-Z]+/)?.[0] ?? 'A';
      const index = [...ref].reduce((acc,x)=>acc*26+x.charCodeAt(0)-64,0)-1;
      const v = c.querySelector('v')?.textContent ?? '';
      const type = c.getAttribute('t');
      values[index] = type==='s'&&v!=='' ? strings[Number(v)]?.textContent ?? '' : type==='inlineStr' ? c.querySelector('is')?.textContent ?? '' : v;
    }
    return values.join('\t');
  }).join('\n');
}

export function parseMembers(text) {
  return text.split(/\r?\n/).flatMap((line, index) => {
    line = line.trim();
    if (!line) return [];
    const delim = line.includes('\t') ? '\t' : line.includes(';') ? ';' : line.includes(',') ? ',' : null;
    const cols = splitDelimited(line,delim);
    const name = cols[0]?.trim() ?? '';
    const second = cols[1]?.trim() ?? '';
    if (/^(nick(name)?|name|player|member|gracz|nazwa)$/i.test(name) && (!second || /status|rank|ranga|active/i.test(second))) return [];
    const rank = [second,cols[2]].find(v=>/^R[1-5]$/i.test(v ?? ''))?.toUpperCase() ?? '';
    const status = /^R[1-5]$/i.test(second) ? (cols[2] ?? '').trim() : second;
    const inactive = /^(nieaktywny|nieaktywna|inactive|0|false|no)$/i.test(status);
    const valid = !status || inactive || /^(aktywny|aktywna|active|1|true|yes)$/i.test(status);
    const level = cols[3]?.trim() ?? '';
    const forticlad = level ? Number(level) : null;
    const error = !name || !valid ? 'Check the player name or status' :
      level && (level!=='0' && (!/^[1-9]$/.test(level) || !isForticlad(forticlad))) ? 'Enter 0 for FC 0 or an FC level from 1 to 9' : '';
    return [{index,name,rank,forticlad,active:!inactive,statusExplicit:!!status,error}];
  });
}

function splitDelimited(line, delim) {
  const cols = [''];
  let quoted = false;
  for (let i=0; i<line.length; i++) {
    const c = line[i];
    if (c==='"') {
      if (quoted && line[i+1]==='"') {cols[cols.length-1]+='"'; i++;}
      else quoted = !quoted;
    } else if (c===delim && !quoted) cols.push('');
    else cols[cols.length-1]+=c;
  }
  return cols;
}
