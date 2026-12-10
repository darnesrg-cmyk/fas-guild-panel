import {key, isForticlad} from './model.js?v=fc21';
import {ocrWorker} from './imports.js?v=fc22';

export function localDay(date=new Date()) {
  return new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw'}).format(date);
}
export function shiftDay(day, delta) {
  const value = new Date(day+'T00:00:00Z');
  value.setUTCDate(value.getUTCDate()+delta);
  return value.toISOString().slice(0,10);
}
export function sundayOf(day) {
  return shiftDay(day,-new Date(day+'T00:00:00Z').getUTCDay());
}
export function parsePower(value) {
  const compact=value.trim().replace(/[\s\u00a0]/g,'').replace(',','.');
  const match=compact.match(/^(\d+(?:\.\d{1,4})?)([KMB])?$/i);
  if (!match || (!match[2] && match[1].includes('.'))) return null;
  const result=Math.round(Number(match[1])*({K:1e3,M:1e6,B:1e9}[match[2]?.toUpperCase()]??1));
  return Number.isSafeInteger(result)&&result>0?result:null;
}

export function powerLines(tsv) {
  const lines=new Map();
  for(const line of tsv.split('\n').slice(1)) {
    const [level,page,block,para,num,,x,y,w,h,conf,...words]=line.split('\t');
    if(level!=='5'||!words.join('').trim()) continue;
    const id=[page,block,para,num].join(':');
    if(!lines.has(id)) lines.set(id,[]);
    lines.get(id).push({text:words.join('\t'),x:Number(x),y:Number(y),w:Number(w),h:Number(h),conf:Number(conf)});
  }
  return [...lines.values()].map(words=>({
    words,text:words.map(w=>w.text).join(' '),
    x:Math.min(...words.map(w=>w.x)),y:Math.min(...words.map(w=>w.y)),
    h:Math.max(...words.map(w=>w.y+w.h))-Math.min(...words.map(w=>w.y))
  }));
}
function powerToken(text) {
  const match=text.match(/(?:^|[^\d.,])(\d{1,5}(?:[.,]\d{1,4})?\s*[KMB])\b/i);
  return match ? parsePower(match[1]) : null;
}
export function readCards(lines,width, rankAt=()=>'', nameWidth=1, numberLines=[]) {
  const rows=[];
  for(const line of lines) {
    const initial=powerToken(line.text);
    if(!initial) continue;
    const clean=numberLines.filter(l=>Math.abs(l.y-line.y)<width*.019)
      .sort((a,b)=>Math.abs(a.y-line.y)-Math.abs(b.y-line.y)).find(l=>powerToken(l.text));
    const power=clean?powerToken(clean.text):initial;
    if(!power) continue;
    const possible=lines.filter(other=>{
      const diff=line.y-other.y;
      return diff>width*.026 && diff<width*.082 && /[\p{L}\p{N}]/u.test(other.text) && !/\d(?:[.,]\d+)?\s*[KMB]\b/i.test(other.text)
        && !/^(?:online|ago|branches|actives|members)$/i.test(other.text);
    }).sort((a,b)=>Math.abs((line.y-a.y)-width*.049)-Math.abs((line.y-b.y)-width*.049) || b.text.length-a.text.length);
    const label=possible[0];
    const name=label?.text.replace(/^[|!‘’“”\s]+|[|‘’“”\s]+$/g,'').trim();
    if(!name || name.length>80 || label.x > width*nameWidth) continue;
    rows.push({name,power,rank:rankAt(line.y),y:line.y});
  }
  return rows;
}
function crop(bitmap, left, top, right, bottom, options={}) {
  const {threshold=null,invert=false,scale=Math.min(2,1600/bitmap.width)}=options;
  const w=(right-left)*bitmap.width,h=bottom-top;
  const canvas=document.createElement('canvas');
  canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
  const ctx=canvas.getContext('2d',{willReadFrequently:threshold!==null});
  ctx.drawImage(bitmap,left*bitmap.width,top,w,h,0,0,canvas.width,canvas.height);
  if(threshold!==null){
    const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
    for(let i=0;i<pixels.data.length;i+=4){
      const v=pixels.data[i]*.299+pixels.data[i+1]*.587+pixels.data[i+2]*.114;
      const shade=(invert?v>threshold:v<threshold)?0:255;
      pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=shade;
    }
    ctx.putImageData(pixels,0,0);
  }
  return {canvas,scale,top};
}
async function scan(worker,frame) {
  const {data}=await worker.recognize(frame.canvas,{}, {text:true,tsv:true});
  return powerLines(data.tsv??'').map(line=>({...line,y:line.y/frame.scale+frame.top,h:line.h/frame.scale,x:line.x/frame.scale}));
}

// The desktop game renders a tall, dark Alliance Members panel over the map.
export function desktopPanel(data,width,height) {
  const frame=(x,y)=>{
    const i=(y*width+x)*4, r=data[i], g=data[i+1], b=data[i+2];
    return r>=38&&r<=44&&Math.abs(r-g)<=3&&Math.abs(r-b)<=3;
  };
  const candidates=new Map();
  for(let y=0;y<height*.34;y+=Math.max(2,Math.round(height/250))) {
    let x=0;
    while(x<width) {
      if(!frame(x,y)){x++;continue;}
      const left=x;
      while(x<width&&frame(x,y)) x++;
      const span=x-left;
      if(span<width*.15||span>width*.72||span<220) continue;
      const key=left+':'+x;
      const candidate=candidates.get(key)??{left,right:x,votes:0};
      candidate.votes++;
      candidates.set(key,candidate);
    }
  }
  const winner=[...candidates.values()].sort((a,b)=>b.votes-a.votes)[0];
  if(!winner||winner.votes<3) return null;
  const {left,right}=winner;
  const inset=Math.round((right-left)*.025);
  let top=height,bottom=-1;
  for(let y=0;y<height;y++) {
    if(frame(left+inset,y)&&frame(right-inset-1,y)) {
      top=Math.min(top,y);bottom=y;
    }
  }
  if(bottom-top<right-left) return null;
  return {left,top,right,bottom:bottom+1};
}

function cropDesktop(bitmap) {
  const canvas=document.createElement('canvas');
  canvas.width=bitmap.width;canvas.height=bitmap.height;
  const context=canvas.getContext('2d',{willReadFrequently:true});
  context.drawImage(bitmap,0,0);
  const panel=desktopPanel(context.getImageData(0,0,canvas.width,canvas.height).data,canvas.width,canvas.height);
  if(!panel) return null;
  return crop(bitmap,panel.left/bitmap.width,panel.top,panel.right/bitmap.width,panel.bottom,{scale:1}).canvas;
}

function desktopCards(bitmap, top) {
  const {width:w,height:h}=bitmap;
  const pixels=bitmap.getContext('2d').getImageData(0,0,w,h).data;
  const cards=[];
  for(const column of [0,1]){
    const x=Math.round(w*(column===0?.474:.94));
    const bright=(dx,y)=>{
      const i=(y*w+x+dx)*4;
      return pixels[i]*.299+pixels[i+1]*.587+pixels[i+2]*.114>=151;
    };
    let start=null;
    for(let y=top;y<=h;y++){
      const light=y<h&&[-3,0,3].filter(dx=>bright(dx,y)).length>=2;
      if(light&&start===null) start=y;
      if(!light&&start!==null){
        if(y-start>w*.104&&y-start<w*.23&&start>top+2) cards.push({column,y:start});
        start=null;
      }
    }
  }
  return cards.sort((a,b)=>a.y-b.y||a.column-b.column);
}

async function scanDesktopFields(worker,bitmap,cards,field) {
  if(!cards.length) return [];
  const w=bitmap.width, scale=3, slot=Math.round(w*.087*scale);
  const canvas=document.createElement('canvas');
  canvas.width=Math.round(w*.31*scale);
  canvas.height=slot*cards.length;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
  cards.forEach((card,i)=>{
    const isName=field==='name';
    const left=card.column===0?(isName?.198:.242):(isName?.663:.706);
    const width=w*(isName?.285:.175);
    const height=w*.044;
    const y=card.y+w*(isName?.017:.066);
    ctx.drawImage(bitmap,left*w,y,width,height,8,slot*i+8,width*scale,height*scale);
  });
  const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
  for(let i=0;i<pixels.data.length;i+=4){
    const v=pixels.data[i]*.299+pixels.data[i+1]*.587+pixels.data[i+2]*.114;
    const shade=v<122?0:255;
    pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=shade;
  }
  ctx.putImageData(pixels,0,0);
  const lines=await scan(worker,{canvas,scale:1,top:0});
  return cards.map((_,i)=>lines.filter(l=>Math.floor((l.y+l.h/2)/slot)===i)
    .sort((a,b)=>a.x-b.x).map(l=>l.text).join(' ').trim());
}

// Sample only the colored badge next to the building icon, never the plain level.
async function scanForticlad(worker, bitmap, rows) {
  if (!rows.length) return;
  const source = document.createElement('canvas');
  source.width = bitmap.width;
  source.height = bitmap.height;
  const sourceContext = source.getContext('2d', {willReadFrequently:true});
  sourceContext.drawImage(bitmap, 0, 0);
  const sheet = document.createElement('canvas');
  const slot = 72;
  sheet.width = 72;
  sheet.height = slot * rows.length;
  const context = sheet.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, sheet.width, sheet.height);
  const w = source.width;
  let candidates = 0;
  rows.forEach((row, index) => {
    const {x, y} = row.badge;
    const radius = row.rank==='R5' ? .041 : .033;
    const left = Math.round(w * (x - radius)), top = Math.round(y - w * .026);
    const width = Math.round(w * radius * 2), height = Math.round(w * .054);
    const pixels = sourceContext.getImageData(left, top, width, height).data;
    let minX=width, maxX=0, minY=height, maxY=0, colored=0;
    for (let py=0; py<height; py++) {
      for (let px=0; px<width; px++) {
        const offset = (py * width + px) * 4;
        const [r,g,b] = pixels.subarray(offset, offset+3);
        const pink = r>g+28 && b>g+14;
        const blue = b>r+30 && b>g+12;
        const green = g>r+36 && g>b+30 && Math.min(r,b)<135;
        if (!pink&&!blue&&!green) continue;
        minX=Math.min(minX,px); maxX=Math.max(maxX,px);
        minY=Math.min(minY,py); maxY=Math.max(maxY,py); colored++;
      }
    }
    const bw=maxX-minX+1, bh=maxY-minY+1;
    if (bw<w*.019||bh<w*.018||bw>=width||colored<bw*bh*.24) return;
    const digitWidth=Math.round(bw*.43), digitHeight=Math.round(bh*.68);
    const digit=sourceContext.getImageData(left+Math.round((minX+maxX-digitWidth)/2),
      top+Math.round((minY+maxY-digitHeight)/2),digitWidth,digitHeight);
    const glyph=document.createElement('canvas');
    glyph.width=digitWidth; glyph.height=digitHeight;
    for (let i=0; i<digit.data.length; i+=4) {
      const shade=Math.min(digit.data[i],digit.data[i+1],digit.data[i+2])>=173?0:255;
      digit.data[i]=digit.data[i+1]=digit.data[i+2]=shade;
    }
    glyph.getContext('2d').putImageData(digit,0,0);
    const targetWidth=Math.round(42*digitWidth/digitHeight);
    context.drawImage(glyph,(sheet.width-targetWidth)/2,index*slot+15,targetWidth,42);
    candidates++;
  });
  if (!candidates) return;
  await worker.setParameters({tessedit_char_whitelist:'123456789',tessedit_pageseg_mode:'6'});
  try {
    const lines=await scan(worker,{canvas:sheet,scale:1,top:0});
    for (const line of lines) {
      const index=Math.floor((line.y+line.h/2)/slot);
      const level=Number(line.text);
      if (/^[1-9]$/.test(line.text)&&line.words[0].conf>=85&&rows[index]) rows[index].forticlad=level;
    }
  } finally {
    await worker.setParameters({tessedit_char_whitelist:'',tessedit_pageseg_mode:'11'});
  }
}

export async function scanPower(files,progress,{requireMemberPanel=false}={}) {
  let currentFile='';
  const worker=await ocrWorker(message=>progress(currentFile?currentFile+' · '+message:message));
  const rows=[], counts=new Set(), warnings=[], unrecognized=[];
  try {
    await worker.setParameters({tessedit_pageseg_mode:'11',preserve_interword_spaces:'1'});
    for(const [i,file] of files.entries()){
      currentFile='Screenshot '+(i+1)+' / '+files.length+' · '+file.name;
      progress(currentFile);
      const before=rows.length;
      let image;
      try{
        image=await createImageBitmap(file);
        const desktop=image.width>image.height;
        const bitmap=desktop?cropDesktop(image):image;
        if(!bitmap||bitmap.width<220){
          unrecognized.push(file);
          warnings.push(file.name+' · Alliance Members panel not found');
          continue;
        }
        const w=bitmap.width,h=bitmap.height;
        const full=await scan(worker,crop(bitmap,0,0,1,h,{scale:desktop?1.5:Math.min(1,1000/w)}));
        if((desktop||requireMemberPanel)&&!full.some(l=>/alliance\s+members/i.test(l.text))){
          unrecognized.push(file);
          warnings.push(file.name+' · Alliance Members panel not found');
          continue;
        }
        const online=full.find(l=>/online\s*[:;]?\s*\d+\s*\/\s*(\d{1,3})/i.test(l.text));
        if(online) counts.add(Number(online.text.match(/\/\s*(\d{1,3})/)[1]));
        const desktopRanks=desktop?await scan(worker,crop(bitmap,.053,Math.round(online?.y??0),.37,h,{scale:2})):[];
        const headings=[...full,...desktopRanks].flatMap(l=>{
          const rank=l.text.match(/\bR\s*([1-4])\b/i)?.[1] ??
            (/\bBranches\b/i.test(l.text)?'4':/\bActives\b/i.test(l.text)?'3':/\bFarms\b/i.test(l.text)?'2':/\bInactives\b/i.test(l.text)?'1':'');
          return rank&&l.x<w*.25 ? [{y:l.y,rank:'R'+rank}] : [];
        }).sort((a,b)=>a.y-b.y);
        let top=desktop&&online?Math.round(online.y+w*.06):0;
        const cards=desktop?desktopCards(bitmap,top):[];
        if(online&&(!desktop||(cards[0]?.y??h)>online.y+w*.39)){
          const leaderTop=Math.round(online.y+w*(desktop?.075:.15)), leaderBottom=Math.min(h,Math.round(online.y+w*(desktop?.232:.285)));
          if(leaderBottom>leaderTop){
            const leader=await scan(worker,crop(bitmap,.343,leaderTop,.86,leaderBottom,{threshold:175,invert:true}));
            const cards=readCards(leader,w,()=> 'R5');
            if(cards.length) {
              rows.push({...cards[0],badge:{x:.746,y:cards[0].y+w*.016}});
              const heading=headings.find(l=>l.y>leaderBottom&&l.y<leaderBottom+w*.26);
              top=Math.min(h,Math.round(heading ? heading.y+w*.07 : leaderBottom+w*.25));
            }
          }
        }
        const rankAt=y=>headings.findLast(l=>l.y<y)?.rank??'';
        if(desktop){
          const names=await scanDesktopFields(worker,bitmap,cards,'name');
          const numbers=await scanDesktopFields(worker,bitmap,cards,'power');
          cards.forEach((card,j)=>{
            const power=powerToken(numbers[j]);
            const name=names[j].replace(/^[|!‘’“”[\s.]+|[|‘’“”\s]+$/g,'').trim();
            if(power&&name) rows.push({name,power,rank:rankAt(card.y),y:card.y,badge:{x:card.column===0?.272:.747,y:card.y+w*.132}});
            else warnings.push(file.name+' · could not read '+(name||'card '+(j+1))+(power?' ('+power/1e6+'M)':''));
          });
        } else if(h-top>w*.08) {
          for(const [left,right,numberLeft,numberRight] of [[.189,.49,.242,.422],[.663,.954,.705,.885]]){
            const lines=await scan(worker,crop(bitmap,left,top,right,h,{threshold:110}));
            const numeric=await scan(worker,crop(bitmap,numberLeft,top,numberRight,h,{threshold:115}));
            rows.push(...readCards(lines,w,rankAt,.13,numeric).map(row=>({...row,
              badge:{x:left<.5?.271:.744,y:row.y+w*.058}})));
          }
        }
        await scanForticlad(worker,bitmap,rows.slice(before));
        if(rows.length===before) warnings.push(file.name+' · no player cards detected');
      } catch(error){
        warnings.push(file.name+' · '+(error.message||'unable to read screenshot'));
      } finally{image?.close();}
    }
    return {rows,counts:[...counts],warnings,unrecognized};
  } finally {await worker.terminate();}
}

function nickShape(name) {
  return key(name).normalize('NFKC').replace(/[\s_.,'’`‘“”"()[\]|!-]/gu,'');
}

export function normalizeScannedNames(rows,members) {
  const roster=new Map(members.map(m=>[key(m.name),m.name]));
  const shapes=new Map();
  for (const member of members) {
    const shape=nickShape(member.name);
    const matches=shapes.get(shape)??[];
    matches.push(member.name);
    shapes.set(shape,matches);
  }
  const claimed=new Set(rows.map(r=>key(r.name)).filter(name=>roster.has(name)));
  return rows.map(row=>{
    const exact=roster.get(key(row.name));
    if (exact) return {...row,name:exact};
    const shape=nickShape(row.name);
    const matches=shapes.get(shape)??[];
    const [candidate]=matches;
    // Keep ambiguous or conflicting names available for manual review.
    if (shape.length<4||matches.length!==1||
        (claimed.has(key(candidate))&&!rows.some(other=>key(other.name)===key(candidate)&&
          other.power===row.power&&(!other.rank||!row.rank||other.rank===row.rank)))) return row;
    return {...row,name:candidate};
  });
}

export function parsePowerRows(text) {
  const rows=[], errors=[], duplicates=[], entries=[], seen=new Map();
  text.split(/\r?\n/).forEach((line,index)=>{
    if(!line.trim()) return;
    const parts=line.split(line.includes('\t')?'\t':';');
    const [name,raw,rank='',fc='']=parts.map(v=>v.trim());
    if(/^(nick|name|player)$/i.test(name)&&/^(moc|power)$/i.test(raw??'')) return;
    const entry={index,name,power:raw??'',rank,fc};
    entries.push(entry);
    const power=parsePower(raw??'');
    if(!name||name.length>80||!power||parts.length>4||(rank&&!/^R[1-5]$/i.test(rank))||(fc&&fc!=='0'&&!isForticlad(Number(fc)))){
      errors.push('Row '+(index+1)+' · check the player name, power, rank, and Forticlad level.');return;
    }
    const row={name,power,rank:rank.toUpperCase(),forticlad:fc?Number(fc):null};
    const previous=seen.get(key(name));
    if(previous){
      if(previous.power!==power||(previous.rank&&row.rank&&previous.rank!==row.rank)||(previous.forticlad!=null&&row.forticlad!=null&&previous.forticlad!==row.forticlad))
        errors.push('Conflicting results for '+name+' · correct the duplicate rows.');
      else {
        duplicates.push(name);
        if(!previous.rank) previous.rank=row.rank;
        previous.forticlad??=row.forticlad;
      }
      return;
    }
    seen.set(key(name),row);rows.push(row);
  });
  return {rows,errors,duplicates,entries};
}

export const powerData = state => state.power ?? {ids:[],days:{}};
export const powerDays = state => Object.keys(powerData(state).days).sort();
export function lookupPower(state,day) {
  const {ids,days}=powerData(state);
  return new Map((days[day]?.values??[]).flatMap((v,i)=>v?[[ids[i],v]]:[]));
}
export function monthlyGrowth(day, value, measurement) {
  for(let elapsed=30;elapsed>0;elapsed--) {
    const start=shiftDay(day,-elapsed);
    const earlier=measurement(start);
    if(earlier===undefined) continue;
    const growth=value-earlier;
    return {growth, average:growth/elapsed, elapsed, start};
  }
  return null;
}

export function standings(state,end,start) {
  const old=lookupPower(state,start), now=lookupPower(state,end);
  return state.members.flatMap(m=>now.has(m.id)&&old.has(m.id)?
    [{...m,growth:now.get(m.id)-old.get(m.id)}]:[])
    .sort((a,b)=>b.growth-a.growth||a.name.localeCompare(b.name,'pl'));
}
function similarity(a,b) {
  const x=[...key(a)], y=[...key(b)];
  let last=y.map((_,i)=>i+1);last.unshift(0);
  x.forEach((letter,i)=>{
    const current=[i+1];
    y.forEach((c,j)=>{current.push(Math.min(current[j]+1,last[j+1]+1,last[j]+Number(c!==letter)));});
    last=current;
  });
  return 1-last[y.length]/Math.max(x.length,y.length,1);
}
export function reviewPower(state,rows,day) {
  const names=new Map(state.members.map(m=>[key(m.name),m]));
  const baseDay=powerDays(state).findLast(d=>d<=day);
  const previous=lookupPower(state,baseDay);
  const keys=new Set(rows.map(r=>key(r.name)));
  const missing=state.members.filter(m=>!keys.has(key(m.name))&&(baseDay?previous.has(m.id):true));
  const incoming=rows.filter(r=>!names.has(key(r.name))).map(r=>{
    const suggested=missing.flatMap(m=>{
      const power=previous.get(m.id),sim=similarity(m.name,r.name);
      const gap=power?Math.abs(r.power-power)/power:Infinity;
      const rankOkay=!r.rank||!m.rank||r.rank===m.rank;
      const nonLatin=/[\p{Script=Cyrillic}\p{Script=Han}]/u.test(m.name);
      if(sim<.64&&!(rankOkay&&gap<(nonLatin?.06:.025))) return [];
      return [{m,priority:sim+(rankOkay?0.12:0)+(Number.isFinite(gap)?Math.max(0,.32-gap*4):0)}];
    }).sort((a,b)=>b.priority-a.priority);
    return {...r,suggested:suggested.slice(0,3).map(x=>x.m.id)};
  });
  return {names,missing,incoming,baseDay};
}
