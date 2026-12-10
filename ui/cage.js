import {readCageScreens, cageServerTime} from './cage-import.js?v=desktop43';
import {parseCageJson, reviewCageJson, cageJsonServerStart} from './cage-json.js?v=cage-date51';
import {key, sum, memberStatus} from './model.js';
import {localDay} from './power.js?v=english7';

export function cageMember(members, name) {
  const match=key(name);
  const current=members.filter(m=>key(m.name)===match);
  if(current.length) return current.length===1?current[0].id:null;
  const aliases=members.filter(m=>[...(m.aliases??[]),...(m.nickHistory??[]).flatMap(change=>[change.from,change.to])].some(a=>key(a)===match));
  return aliases.length===1?aliases[0].id:null;
}

export function cageOverlap(a,b) {
  const ids=new Set(b.map(r=>r.memberId).filter(Boolean));
  const names=new Set(b.map(r=>key(r.name)));
  return a.filter(r=>(r.memberId&&ids.has(r.memberId))||names.has(key(r.name)));
}

function integer(value) {
  const digits=String(value).trim().replace(/[\s,]/g,'');
  const n=Number(digits);
  if(!/^\d+$/.test(digits)||!Number.isSafeInteger(n)) throw new Error('Enter a valid whole number.');
  return n;
}

export function parseCageRanking(text, members) {
  const seen=new Set(), ids=new Set();
  return text.split(/\r?\n/).filter(line=>line.trim()).map((line,i)=>{
    const fields=line.split(/[;\t]/);
    const [name,value]=fields.map(v=>v.trim());
    if(fields.length!==2||!name||name.length>80) throw new Error('Row '+(i+1)+' must contain a player name followed by a semicolon and DMG.');
    const memberId=cageMember(members,name);
    if(seen.has(key(name))||(memberId&&ids.has(memberId))) throw new Error('Duplicate player: '+name+'.');
    seen.add(key(name));
    if(memberId) ids.add(memberId);
    return {rank:i+1,name,damage:integer(value),memberId};
  });
}

export function cageActivity(state, limit=Infinity) {
  const sessionsByDay=new Map();
  const sessions=(state.cage??[]).slice().sort((a,b)=>b.date.localeCompare(a.date)||b.group-a.group);
  for (const session of sessions) {
    if (!sessionsByDay.has(session.date)) sessionsByDay.set(session.date,[]);
    sessionsByDay.get(session.date).push(session);
  }
  const rounds=[...sessionsByDay.values()].slice(0,limit);
  const completeDates=new Set();
  const resultsByMember=new Map();
  for (const round of rounds) {
    const date=round[0].date;
    if ([1,2].every(group=>round.some(session=>session.group===group&&
      session.ranking.length+(session.removedRankingCount??0)===session.participants))) {
      completeDates.add(date);
    }
    for (const session of round) {
      for (const row of session.ranking) {
        const id=row.memberId??cageMember(state.members,row.name);
        if (!id) continue;
        if (!resultsByMember.has(id)) resultsByMember.set(id,[]);
        resultsByMember.get(id).push({...row,date,group:session.group});
      }
    }
  }
  const rows=state.members.map(member=>{
    const results=resultsByMember.get(member.id)??[];
    const attendedDates=new Set(results.map(row=>row.date));
    const attended=attendedDates.size;
    const eligible=new Set([...completeDates,...attendedDates]).size;
    const average=results.length?Math.round(sum(results.map(row=>row.damage))/results.length):null;
    const highest=results.reduce((best,row)=>best===null||row.damage>best.damage?row:best,null);
    return {member,results,attended,eligible,average,highest};
  });
  return {rows,incomplete:rounds.length-completeDates.size};
}

export function createCageView(ui) {
  const {getState,change,form,field,button,pill,empty,head,table,esc,fmt,navigate}=ui;
  let selected='', baseline='', activityRange='recent';
  const activityColumns=[
    ['player','Player',row=>row.member.name],
    ['participation','Participation',row=>row.eligible?row.attended:null],
    ['attendance','Attendance',row=>row.eligible?row.attended/row.eligible:null],
    ['average','Average DMG',row=>row.average],
    ['latest','Latest DMG',row=>row.results[0]?.damage??null],
    ['highest','Highest DMG',row=>row.highest?.damage??null]
  ];
  let activitySort='attendance', activityDirection=-1;
  const editions=()=>(getState().cage??[]).slice().sort((a,b)=>b.date.localeCompare(a.date)||a.group-b.group);
  const dateFormat=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
  const dateLabel=d=>dateFormat.format(new Date(d));
  const label=e=>'Cage '+e.group+' · '+dateLabel(e.date);
  const td=(value)=>'<td>'+value+'</td>';
  const tr=(values)=>'<tr>'+values.map(td).join('')+'</tr>';
  const delta=n=>'<span class="'+(n>0?'positive':'')+'">'+(n>0?'+':'')+fmt(n)+'</span>';
  const selectOptions=(items,value)=>items.map(e=>'<option value="'+esc(e.id)+'"'+(value===e.id?' selected':'')+'>'+esc(label(e))+'</option>').join('');
  const rankingKey=r=>r.memberId?'id:'+r.memberId:'name:'+key(r.name);

  function render() {
    const events=editions(), active=events.find(e=>e.id===selected)??events[0];
    const title=head('Cage History','Cage 1 and Cage 2 run on the same day every two days. Each player can join one group per round.',
      (ui.canEdit()?button('cage-json','Import JSON','upload')+button('cage-add','Add Session','plus','light')+
        button('cage-import','Import Screenshots','upload','light'):''));
    if(!active) return title+'<section class="panel">'+empty('No saved sessions','Add the first Battle Overview and player rankings.')+'</section>';
    selected=active.id;
    const other=events.find(e=>e.id===baseline&&e.id!==active.id);
    const serverStart=cageJsonServerStart(active);
    const ranking=active.ranking;
    const recorded=sum(ranking.map(r=>r.damage));
    const metrics=[['Rallies',active.rallies],['Participants',active.participants],['Alliance Total DMG',active.damage],['Avg. DMG per Rally',active.rallies?Math.round(active.damage/active.rallies):null]];
    const daySessions=events.filter(e=>e.date===active.date);
    return title+round(daySessions,active.date,[...new Set(events.map(e=>e.date))])+
      '<section class="panel"><div class="panel-head"><h2>Battle Overview</h2>'+(ui.canEdit()?button('cage-edit','Edit Session','edit','light compact'):'')+'</div>'+
      '<div class="toolbar cage-controls">'+field('Session','<select data-cage-select="selected">'+selectOptions(daySessions,active.id)+'</select>')+
      field('Compare With','<select data-cage-select="baseline"><option value="">Select another session</option>'+selectOptions(events.filter(e=>e.id!==active.id),other?.id)+'</select>')+'</div>'+
      '<div class="metrics cage-metrics">'+metrics.map(([name,value])=>'<div class="metric"><div class="label">'+name+'</div><strong class="number">'+(value===null?'—':fmt(value))+'</strong></div>').join('')+'</div>'+
      (serverStart?'<p class="muted cage-report"><small>Cage Start (Server Time) · '+esc(serverStart)+'</small></p>':
        active.reportAt?'<p class="muted cage-report"><small>In-Game Mail Timestamp · '+esc(active.reportAt.replace('T',' '))+
          (active.serverReportAt?' local · '+esc(active.serverReportAt.replace('T',' '))+' server':'')+'</small></p>':'')+'</section>'+
      (other?comparison(active,other,metrics):'')+
      '<section class="panel"><div class="panel-head"><div><h2>Player Rankings</h2><p class="muted">'+esc(label(active))+'</p></div>'+pill(ranking.length+' / '+active.participants+' results',ranking.length===active.participants?'good':'amber')+'</div>'+
      (ranking.length!==active.participants||recorded!==active.damage?'<div class="notice">Total recorded results · '+fmt(recorded)+' DMG. Battle Overview reports '+fmt(active.damage)+' DMG and '+active.participants+' participants.</div>':'')+
      (ranking.length?table(['Place','Player','Damage Points'],ranking.map(r=>tr([r.rank,esc(r.name),fmt(r.damage)+(r.inferred?' <small class="cage-estimate">(calculated)</small>':'')])).join(''),'cage-rankings'):empty('No player results','Edit the session to add player rankings.'))+'</section>'+activity();
  }

  function activity() {
    const {rows,incomplete}=cageActivity(getState(),activityRange==='all'?Infinity:10);
    const rate=row=>row.eligible?row.attended/row.eligible:-1;
    const value=activityColumns.find(([id])=>id===activitySort)[2];
    const sorted=rows.filter(row=>memberStatus(row.member)!=='left').sort((a,b)=>{
      const left=value(a), right=value(b);
      if (left===null||right===null) {
        if (left!==right) return left===null?1:-1;
      } else {
        const order=typeof left==='string'?left.localeCompare(right,undefined,{numeric:true}):left-right;
        if (order) return order*activityDirection;
      }
      return rate(b)-rate(a)||b.attended-a.attended||(b.average??-1)-(a.average??-1)||
        a.member.name.localeCompare(b.member.name);
    });
    const headers=activityColumns.map(([id,label])=>{
      const indicator=id===activitySort?(activityDirection===1?'↑':'↓'):'↕';
      return '<button type="button" data-cage-sort="'+id+'" aria-label="'+label+
        (id===activitySort?(activityDirection===1?', ascending':', descending'):'')+
        '">'+label+' <span aria-hidden="true">'+indicator+'</span></button>';
    });
    const percent=new Intl.NumberFormat('en',{style:'percent',maximumFractionDigits:1});
    return '<section class="panel"><div class="panel-head"><h2>Cage Activity Ranking</h2>'+
      field('Period','<select data-cage-select="activity"><option value="recent">Last 10 rounds</option>'+
        '<option value="all"'+(activityRange==='all'?' selected':'')+'>All history</option></select>')+'</div>'+
      (incomplete?'<p class="notice">'+fmt(incomplete)+' incomplete rounds. Recorded participation counts. Missing results on those days are treated as unknown.</p>':'')+
      (sorted.length?table(headers,sorted.map(row=>tr([
        button('power-player:'+row.member.id,esc(row.member.name),'','light compact'),
        row.eligible?row.attended+'/'+row.eligible:'—',
        row.eligible?percent.format(rate(row)):'—',
        row.average===null?'—':fmt(row.average),
        row.results.length?fmt(row.results[0].damage)+'<br><small>'+dateLabel(row.results[0].date)+'</small>':'—',
        row.highest?fmt(row.highest.damage)+'<br><small>'+dateLabel(row.highest.date)+'</small>':'—'
      ])).join(''),'numeric-after-first cage-activity-table'):empty('No current members','Add members to see the activity ranking.'))+'</section>';
  }

  function round(items,date,dates) {
    const damage=sum(items.map(e=>e.damage)), rallies=sum(items.map(e=>e.rallies));
    const participants=sum(items.map(e=>e.participants));
    const duplicates=items.length===2?cageOverlap(items[0].ranking,items[1].ranking):[];
    return '<section class="panel"><div class="panel-head">'+
      field('Event Date','<select data-cage-select="date">'+dates.map(day=>
        '<option value="'+esc(day)+'"'+(day===date?' selected':'')+'>'+esc(dateLabel(day))+'</option>'
      ).join('')+'</select>')+
      pill(items.length+' / 2 groups',items.length===2?'good':'amber')+'</div>'+
      (duplicates.length?'<div class="notice">Players recorded in both groups · '+duplicates.map(r=>esc(r.name)).join(', ')+'</div>':'')+
      table(['Group','Rallies','Participants','Alliance Total DMG'],items.map(e=>tr(['Cage '+e.group,fmt(e.rallies),fmt(e.participants),fmt(e.damage)])).join('')+
        (items.length===2?tr(['<strong>Total</strong>',fmt(rallies),duplicates.length?'—':fmt(participants),fmt(damage)]):''),'numeric-after-first')+'</section>';
  }

  function comparison(active,other,metrics) {
    const otherValues=[other.rallies,other.participants,other.damage,other.rallies?Math.round(other.damage/other.rallies):null];
    const reference=new Map(other.ranking.map(r=>[rankingKey(r),r]));
    const common=active.ranking.flatMap(r=>{
      const previous=reference.get(rankingKey(r));
      return previous?[tr([esc(r.name),fmt(r.damage),fmt(previous.damage),delta(r.damage-previous.damage)])]:[];
    });
    return '<section class="panel"><div class="panel-head"><h2>Session Comparison</h2></div>'+
      table(['Metric',esc(label(active)),esc(label(other)),'Difference'],metrics.map(([name,value],i)=>{
        const ref=otherValues[i];
        return tr([name,value===null?'—':fmt(value),ref===null?'—':fmt(ref),value===null||ref===null?'—':delta(value-ref)]);
      }).join(''),'numeric-after-first')+
      '<h3 class="cage-report">Players with Results in Both Sessions</h3>'+
      (active.date===other.date?'<p class="muted">Each player can join one group per round.</p>':common.length?table(['Player',esc(label(active)),esc(label(other)),'DMG Difference'],common.join(''),'numeric-after-first'):empty('No shared player results',''))+'</section>';
  }

  function edit(existing, importing=false) {
    let imported=false;
    const number=(name,value,min)=>'<input name="'+name+'" type="number" min="'+min+'" step="1" required value="'+esc(value)+'">';
    form(existing?'Edit Cage Session':importing?'Import Cage Screenshots':'Add Cage Session',
      (importing?field('Battle Overview and Damage Ranking','<input type="file" name="screens" multiple accept="image/*"><small>Choose all screenshots for one Cage session.</small>')+
        field('Hours to Subtract from Local Time','<input name="offset" type="number" min="-24" max="24" step="0.5" value="3">')+
        '<p data-import-progress class="muted" role="status"></p><p data-import-summary class="notice" role="status"></p>':'')+
      '<div class="form-row">'+field('Event Date','<input name="date" type="date" required value="'+(existing?.date??localDay())+'">')+
      field('Group','<select name="group">' +(importing?'<option value="">Select Cage</option>':'')+'<option value="1">Cage 1</option><option value="2"'+(existing?.group===2?' selected':'')+'>Cage 2</option></select>')+'</div>'+
      '<div class="form-row">'+field('Rallies',number('rallies',existing?.rallies,0))+
      field('Total Participants',number('participants',existing?.participants,0))+'</div>'+
      field('Alliance Total DMG','<input name="damage" inputmode="numeric" required value="'+esc(existing?.damage)+'">')+
      field(importing?'In-Game Mail Timestamp (Local)':'In-Game Mail Timestamp','<input name="reportAt" type="datetime-local" step="1" value="'+esc(existing?.reportAt)+'">')+
      field('Player Rankings','<textarea name="ranking" rows="8" spellcheck="false" placeholder="Darnes_rg; 15,279,351,479">'+esc(existing?.ranking.map(r=>r.name+'; '+r.damage).join('\n')??'')+'</textarea><small>Use one player per row in game ranking order. Separate the player name and DMG with a semicolon.</small>'),
      async data=>{
        if (importing&&!imported) throw new Error('Read the screenshots before saving.');
        const date=data.get('date'), group=integer(data.get('group')), damage=integer(data.get('damage'));
        const rallies=integer(data.get('rallies')), participants=integer(data.get('participants'));
        const ranking=parseCageRanking(data.get('ranking'),getState().members);
        if (![1,2].includes(group)) throw new Error('Select Cage 1 or Cage 2.');
        if (importing&&(ranking.length!==participants||sum(ranking.map(row=>row.damage))!==damage)&&!data.has('confirmIncomplete')) {
          throw new Error('Review the mismatch in player count or total damage, then confirm it before saving.');
        }
        if(ranking.length>participants) throw new Error('The ranking has more entries than the reported participant count.');
        if(editions().some(e=>e.date===date&&e.group===group&&e.id!==existing?.id)) throw new Error('This session already exists. Open it to edit the results.');
        const existingRows=new Map((existing?.ranking??[]).map(r=>[key(r.name),r]));
        for(const row of ranking) {
          const previous=existingRows.get(key(row.name));
          if(previous?.inferred&&previous.damage===row.damage) row.inferred=true;
          if(previous?.memberId) row.memberId=previous.memberId;
        }
        const paired=editions().find(e=>e.date===date&&e.group!==group&&e.id!==existing?.id);
        const overlaps=paired?cageOverlap(ranking,paired.ranking):[];
        if(overlaps.length) throw new Error('Already recorded in Cage '+paired.group+' for this round: '+overlaps.map(r=>r.name).join(', ')+'.');
        const edition={id:existing?.id??crypto.randomUUID(),date,group,rallies,participants,damage,reportAt:data.get('reportAt'),...(importing?{serverReportAt:cageServerTime(data.get('reportAt'),Number(data.get('offset')))}:existing?.serverReportAt&&existing.reportAt===data.get('reportAt')?{serverReportAt:existing.serverReportAt}:{}),ranking};
        if (existing?.eventTimeUtc&&existing.date===date&&
          Date.parse(existing.reportAt+'Z')===Date.parse(edition.reportAt+'Z')) {
          edition.eventTimeUtc=existing.eventTimeUtc;
          edition.reportAt=existing.reportAt;
        }
        if (existing?.date===date&&existing.group===group&&existing.removedRankingCount) {
          edition.removedRankingCount=Math.min(existing.removedRankingCount,participants-ranking.length);
        }
        const saved=await change((existing?'Updated ':'Saved')+label(edition),state=>{
          const entries=state.cage??=[];
          const index=entries.findIndex(e=>e.id===edition.id);
          if(index>=0) entries[index]=edition;else entries.push(edition);
        },{kind:importing?'cage-import':'cage-edit'});
        if(saved){selected=edition.id;navigate('cage');}
        return saved;
      });
    if (importing) bindImport(()=>{imported=true;});
  }

  function importJson() {
    let basis, preview=[];
    form('Import Cage JSON',
      field('JSON Export','<input type="file" name="json" accept=".json,application/json" required><small>CageResults-v1</small>')+
      '<div data-json-review aria-live="polite"></div>',
      async data=>{
        if (basis!==getState()) throw new Error('Dashboard data changed. Choose the JSON file again to refresh the preview.');
        const pending=preview.filter(item=>!item.identical);
        if (!pending.length) throw new Error('There are no new or changed sessions to save.');
        if (pending.some(item=>item.overlap.length)) throw new Error('Resolve players recorded in both Cage groups before importing.');
        if (pending.some(item=>item.previous)&&!data.has('replace')) throw new Error('Confirm replacement of the saved sessions.');
        if (pending.some(item=>isIncomplete(item))&&!data.has('incomplete')) throw new Error('Confirm the ranking discrepancies.');
        const imported=pending.map(({session,previous})=>({...session,id:previous?.id??crypto.randomUUID()}));
        const saved=await change('Imported Cage JSON · '+imported.length+' sessions',state=>{
          const sessions=state.cage??=[];
          for (const edition of imported) {
            const index=sessions.findIndex(existing=>existing.id===edition.id);
            if (index<0) sessions.push(edition);
            else sessions[index]=edition;
          }
        },{trackRoster:false,kind:'cage-import'});
        if (saved) {
          selected=imported[0].id;
          navigate('cage');
        }
        return saved;
      },'Save Sessions');
    const element=ui.dialog.querySelector('form');
    const input=element.elements.json, review=element.querySelector('[data-json-review]');
    const feedback=element.querySelector('.feedback'), save=element.querySelector('[type=submit]');
    const isIncomplete=({session,total})=>session.ranking.length!==session.participants||total!==session.damage;
    save.disabled=true;
    input.onchange=async ()=>{
      preview=[];
      review.innerHTML='';
      feedback.textContent='';
      save.disabled=true;
      const file=input.files[0];
      if (!file) return;
      try {
        if (file.size>2*1024*1024) throw new Error('Choose a JSON file up to 2 MB.');
        const content=await file.text();
        if (input.files[0]!==file||!element.isConnected) return;
        basis=getState();
        preview=reviewCageJson(parseCageJson(content,basis.members,cageMember),basis.cage??[],cageOverlap);
        const pending=preview.filter(item=>!item.identical);
        review.innerHTML=preview.map(item=>{
          const {session,identical,previous,overlap,total,unmatched}=item;
          return '<details class="archive-item"><summary>'+esc(label(session))+' · '+
            (identical?'Already imported':previous?.date!==undefined&&previous.date!==session.date?
              'Correct date from '+esc(dateLabel(previous.date)):previous?'Replace existing session':'New session')+'</summary>'+
            '<p>'+fmt(session.rallies)+' rallies · '+fmt(session.ranking.length)+' / '+fmt(session.participants)+
            ' results · '+fmt(session.damage)+' total DMG</p>'+
            '<p class="muted">Cage Start (Server Time) · '+esc(cageJsonServerStart(session))+'</p>'+
            (isIncomplete(item)?'<p class="notice">Ranking total · '+fmt(total)+' DMG. Check the reported totals above.</p>':'')+
            (overlap.length?'<p class="notice">Also in the other Cage group · '+overlap.map(row=>esc(row.name)).join(', ')+'</p>':'')+
            (unmatched.length?'<p class="muted">No matching member profile · '+unmatched.map(esc).join(', ')+'</p>':'')+
            table(['Place','Player','Damage Points'],session.ranking.map(row=>tr([row.rank,esc(row.name),fmt(row.damage)])).join(''),'cage-rankings')+
            '</details>';
        }).join('')+
          (pending.some(item=>item.previous)?'<label class="checks"><input type="checkbox" name="replace" required> Replace the listed sessions already saved in Cage</label>':'')+
          (pending.some(isIncomplete)?'<label class="checks"><input type="checkbox" name="incomplete" required> Save despite the ranking discrepancies</label>':'');
        if (pending.some(item=>item.overlap.length)) feedback.textContent='Some players are listed in both Cage groups. Review the session details.';
        save.disabled=!pending.length||pending.some(item=>item.overlap.length);
      } catch (error) {
        if (input.files[0]===file) feedback.textContent=error.message;
      }
    };
  }
  function bindImport(onRead) {
    const form=ui.dialog.querySelector('form');
    const fields=form.elements;
    const progress=form.querySelector('[data-import-progress]');
    const summary=form.querySelector('[data-import-summary]');
    const save=form.querySelector('[type=submit]');
    let warnings=[];
    let autoDate='';
    const update=()=>{
      const server=cageServerTime(fields.reportAt.value,Number(fields.offset.value));
      if (server&&(!fields.date.value||fields.date.value===autoDate)) fields.date.value=server.slice(0,10);
      autoDate=server.slice(0,10);
      const lines=fields.ranking.value.split(/\r?\n/).filter(line=>line.trim());
      const total=sum(lines.map(line=>Number(line.split(';')[1]?.replace(/[\s,]/g,''))||0));
      summary.textContent=lines.length+' / '+(fields.participants.value||'?')+' player results · '+fmt(total)+' DMG'+
        (server?' · Server time: '+server.replace('T',' '):'');
      if (lines.length!==Number(fields.participants.value)||total!==Number(fields.damage.value.replace(/,/g,''))) {
        const label=document.createElement('label');
        label.className='checks';
        label.innerHTML='<input type="checkbox" name="confirmIncomplete"> Save despite the mismatch after review';
        summary.append(label);
      }
    };
    save.disabled=true;
    fields.date.value='';
    form.addEventListener('input',event=>{
      if (['reportAt','offset','ranking','participants','damage'].includes(event.target.name)) update();
    });
    fields.screens.onchange=async()=>{
      const files=[...fields.screens.files];
      if (!files.length) return;
      fields.screens.disabled=true;
      save.disabled=true;
      try {
        const result=await readCageScreens(files,message=>{progress.textContent=message;},getState().members);
        if (!form.isConnected) return;
        for (const name of ['group','rallies','participants','damage','reportAt']) fields[name].value=result[name]??'';
        fields.date.value='';
        fields.ranking.value=result.ranking.map(row=>row.name+'; '+row.damage).join('\n');
        warnings=result.warnings;
        progress.textContent=warnings.join(' ')||'OCR complete. Review the session details and ranking before saving.';
        update();
        onRead();
        save.disabled=false;
      } catch (error) {progress.textContent=error.message;}
      finally {fields.screens.disabled=false;}
    };
  }
  function bind(screen,rerender) {
    screen.addEventListener('click',event=>{
      const control=event.target.closest('[data-cage-sort]');
      if (!control) return;
      const sort=control.dataset.cageSort;
      activityDirection=sort===activitySort?-activityDirection:sort==='player'?1:-1;
      activitySort=sort;
      const scroll=control.closest('.table-wrap')?.scrollLeft??0;
      rerender();
      const replacement=screen.querySelector('[data-cage-sort="'+sort+'"]');
      const wrapper=replacement?.closest('.table-wrap');
      if (wrapper) wrapper.scrollLeft=scroll;
      replacement?.focus({preventScroll:true});
    });
    screen.addEventListener('change',e=>{
      const type=e.target.dataset.cageSelect;
      if(type==='selected') selected=e.target.value;
      else if(type==='date') {
        const events=editions();
        const daySessions=events.filter(session=>session.date===e.target.value);
        const group=events.find(session=>session.id===selected)?.group;
        selected=(daySessions.find(session=>session.group===group)??daySessions[0])?.id??selected;
      }
      else if(type==='baseline') baseline=e.target.value;
      else if(type==='activity') activityRange=e.target.value;
      else return;
      rerender();
      screen.querySelector('[data-cage-select="'+type+'"]')?.focus();
    });
  }
  function action(command) {
    if (!ui.canEdit()) return;
    if(command==='cage-add') edit();
    if(command==='cage-json') importJson();
    if(command==='cage-import') edit(null,true);
    if(command==='cage-edit') edit(editions().find(e=>e.id===selected));
  }
  return {render,bind,action};
}
