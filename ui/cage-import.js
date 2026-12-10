import {ocrWorker} from './imports.js?v=fc22';
import {key} from './model.js';

export function cageServerTime(local, hours=3) {
  const date=new Date(local+'Z');
  if (!Number.isFinite(date.getTime())||!Number.isFinite(hours)) return '';
  return new Date(date.getTime()-hours*3600000).toISOString().slice(0,19);
}

function similarOcrName(a,b) {
  const left=key(a).replace(/0/g,'o'), right=key(b).replace(/0/g,'o');
  return left.length===right.length&&[...left].filter((letter,i)=>letter!==right[i]).length<=1;
}

export function parseCageScreens(parts, members=[]) {
  const groups=new Set(), reports=new Map(), players=new Map(), warnings=[];
  const known=new Map(members.map(member=>[key(member.name),member.name]));
  const number=value=>Number(value?.replace(/[,.\s]/g,''));
  for (const {overview='',header='',ranking='',timestamp=''} of parts) {
    const group=header.match(/Cage\s*([12])\s*DMG\s*Rewards/i);
    if (group) groups.add(Number(group[1]));
    const rallies=number(overview.match(/Rallies:\s*(\d+)/i)?.[1]);
    const participants=number(overview.match(/Total Participants:\s*(\d+)/i)?.[1]);
    const damage=number(overview.match(/Alliance Total DMG:\s*([\d,. ]+)/i)?.[1]);
    const stamp=(timestamp+'\n'+overview).match(/(\d{4}-\d{2}-\d{2})\s*(\d{2}:\d{2}:\d{2})/);
    if ([rallies,participants,damage].every(Number.isSafeInteger)) {
      const report={rallies,participants,damage,reportAt:stamp?stamp[1]+'T'+stamp[2]:''};
      reports.set(JSON.stringify(report),report);
    }
    let name='';
    for (const line of ranking.split('\n')) {
      const player=line.match(/(?:\[|\bI)\s*FAS\s*[\]|]\s*(.+)/i);
      if (player) {
        const raw=player[1].trim();
        name=known.get(key(raw))??raw;
      }
      const points=line.match(/(?:Damage|Target)\s+Points\s*:\s*([\d,. ]+)/i);
      if (!points) continue;
      const value=number(points[1]);
      if (name&&Number.isSafeInteger(value)&&value>0) {
        const previous=players.get(key(name));
        if (previous&&previous.damage!==value) warnings.push('Conflicting damage for '+name+'. Check both readings.');
        else {
          const duplicate=[...players.values()].find(row=>row.damage===value&&similarOcrName(row.name,name)&&
            (!known.has(key(row.name))||!known.has(key(name))));
          if (!duplicate||known.has(key(name))) {
            if (duplicate) players.delete(key(duplicate.name));
            players.set(key(name),{name,damage:value});
          }
        }
      }
      name='';
    }
  }
  if (groups.size>1||reports.size>1) throw new Error('The screenshots contain conflicting sessions. Choose one Cage session at a time.');
  if (!groups.size) warnings.push('Cage group could not be read. Select it manually.');
  if (!reports.size) warnings.push('Battle Overview could not be read. Fill in the session details.');
  const report=[...reports.values()][0]??{};
  if (!report.reportAt) warnings.push('Local mail timestamp could not be read. Enter it manually.');
  return {...report,group:[...groups][0],warnings,ranking:[...players.values()].sort((a,b)=>b.damage-a.damage)};
}

async function readArea(worker, bitmap, bounds, mode, timestamp=false, locate=false) {
  const [x,y,w,h]=bounds;
  const canvas=document.createElement('canvas');
  const scale=locate?1:timestamp?4:2;
  canvas.width=Math.round(w*bitmap.width*scale);
  canvas.height=Math.round(h*bitmap.height*scale);
  const ctx=canvas.getContext('2d',{willReadFrequently:timestamp});
  ctx.drawImage(bitmap,x*bitmap.width,y*bitmap.height,w*bitmap.width,h*bitmap.height,0,0,canvas.width,canvas.height);
  if (timestamp) {
    const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
    for (let i=0;i<pixels.data.length;i+=4) {
      const shade=Math.min(...pixels.data.subarray(i,i+3))>210?0:255;
      pixels.data.fill(shade,i,i+3);
    }
    ctx.putImageData(pixels,0,0);
  }
  await worker.setParameters({tessedit_pageseg_mode:mode,tessedit_char_whitelist:timestamp?'0123456789:-':''});
  const {data}=await worker.recognize(canvas,{}, {text:true,tsv:locate});
  return locate?data.tsv:data.text;
}

export function locateDesktopCage(tsv, width, height) {
  const lines=new Map();
  for (const row of (tsv??'').split('\n')) {
    const [level,page,block,paragraph,line,,x,y,w,h,,word]=row.split('\t');
    if (level!=='5'||!word) continue;
    const id=[page,block,paragraph,line].join(':');
    if (!lines.has(id)) lines.set(id,[]);
    lines.get(id).push({word,x:Number(x),y:Number(y),w:Number(w),h:Number(h)});
  }
  const area=(x,y,w,h)=>{
    const left=Math.max(0,x),top=Math.max(0,y);
    return [left/width,top/height,(Math.min(width,x+w)-left)/width,(Math.min(height,y+h)-top)/height];
  };
  const words=[...lines.values()];
  for (const line of words) {
    const heading=line.map(word=>word.word).join(' ');
    if (!/Cage\s*[12]\s*DMG\s*Rewards/i.test(heading)) continue;
    const anchor=line.find(word=>/^Cage$/i.test(word.word));
    if (!anchor) continue;
    const {x,y,w}=anchor;
    const scale=w/46;
    return {header:heading,ranking:area(x+153*scale,y+80*scale,280*scale,582*scale)};
  }
  // Identify the in-game heading by the report counters below it.
  for (const line of words) {
    const index=line.findIndex(word=>/^Battle$/i.test(word.word));
    if (index<0||!/^Overview$/i.test(line[index+1]?.word??'')) continue;
    const {x,y,h}=line[index];
    const scale=h/13;
    const counters=words.some(other=>other.some(word=>/^Rallies:?$/i.test(word.word)&&
      word.x>x&&word.x<x+340*scale&&word.y>y&&word.y<y+115*scale));
    const rewards=words.some(other=>/Personal Damage Rewards/i.test(other.map(word=>word.word).join(' '))&&
      Math.abs(other[0].x-x)<64*scale&&other[0].y>y+120*scale&&other[0].y<y+240*scale);
    if (counters||rewards) return {
      overview:area(x+35*scale,y+39*scale,335*scale,69*scale),
      timestamp:area(x+219*scale,y-174*scale,194*scale,25*scale)
    };
  }
  return null;
}

export async function readCageScreens(files, progress, members) {
  const worker=await ocrWorker(progress);
  try {
    const parts=[];
    for (const [index,file] of files.entries()) {
      progress('Reading '+(index+1)+' / '+files.length+' · '+file.name);
      const bitmap=await createImageBitmap(file);
      try {
        const desktop=bitmap.width>bitmap.height;
        if (desktop) {
          const layout=locateDesktopCage(await readArea(worker,bitmap,[0,0,1,1],'11',false,true),bitmap.width,bitmap.height);
          if (layout?.ranking) {
            parts.push({header:layout.header,ranking:await readArea(worker,bitmap,layout.ranking,'6')});
            continue;
          }
          if (layout?.overview) {
            parts.push({overview:await readArea(worker,bitmap,layout.overview,'6'),
              timestamp:await readArea(worker,bitmap,layout.timestamp,'7',true)});
            continue;
          }
        }
        const header=await readArea(worker,bitmap,desktop?[.385,.105,.245,.36]:[.025,.10,.95,.40],'11');
        if (/Battle\s+Overview/i.test(header)) {
          const timestamp=await readArea(worker,bitmap,desktop?[.5245,.178,.098,.024]:[.565,.177,.38,.026],'7',true);
          parts.push({overview:header,timestamp});
        } else {
          const ranking=await readArea(worker,bitmap,desktop?[.476,.232,.146,.541]:[.375,.26,.54,.55],'6');
          parts.push({header,ranking});
        }
      } finally {bitmap.close();}
    }
    const result=parseCageScreens(parts,members);
    if (!result.ranking.length&&result.participants===undefined) throw new Error('No Cage results or Battle Overview could be read.');
    return result;
  } finally {await worker.terminate();}
}
