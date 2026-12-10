import {cageActivity} from './cage.js?v=activity27';
import {mountTroopItems,renderTroopProfile} from './troop-view-rows.js?v=collection-square';
import {key, forticladBadge, rankTimeline} from './model-fc-emblem.js';
import {localDay,shiftDay,sundayOf,scanPower,parsePowerRows,powerData,powerDays,lookupPower,standings,reviewPower,monthlyGrowth,normalizeScannedNames} from './power.js?v=fc-zero37';

export function createPowerView(ui) {
  const {getState,change,modal,field,button,pill,empty,head,table,esc,toast,dialog}=ui;
  let day='', q='', order='power', direction=-1;
  const dateFormat=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
  const axisDateFormat=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});
  const shortDate=day=>dateFormat.format(new Date(day));
  const powerFormat = new Intl.NumberFormat('en',{useGrouping:false,minimumFractionDigits:1,maximumFractionDigits:1});
  const growthFormat = new Intl.NumberFormat('en',{useGrouping:false,minimumFractionDigits:1,maximumFractionDigits:1,signDisplay:'exceptZero'});
  const averageFormat = new Intl.NumberFormat('en',{useGrouping:false,minimumFractionDigits:1,maximumFractionDigits:2,signDisplay:'exceptZero'});
  const powerText = value => powerFormat.format(value/1e6)+'M';
  const changeText = (value,format=growthFormat) => value===null?'No comparison':format.format(value/1e6)+'M';
  const periodText = period => period&&period.elapsed<30?'<small class="power-period">'+period.elapsed+' days of data</small>':'';
  const stateDay = state => day || powerDays(state).at(-1) || localDay();
  const rankHeader = (id,text)=>'<button data-power-sort="'+id+'">'+text+(order===id?(direction>0?' ↑':' ↓'):' ↕')+'</button>';
  const difference=(current,base,id)=>base.has(id)?current.get(id)-base.get(id):null;

  function render() {
    const state=getState(), days=powerDays(state), selected=stateDay(state);
    const current=lookupPower(state,selected), yesterday=lookupPower(state,shiftDay(selected,-1)), week=lookupPower(state,shiftDay(selected,-7));
    const snapshot=powerData(state).days[selected];
    const monthStart=shiftDay(selected,-30);
    const recent=new Map(days.filter(d=>d>=monthStart&&d<selected).map(d=>[d,lookupPower(state,d)]));
    const recentSunday=sundayOf(selected);
    const rows=state.members.flatMap(m=>{
      if(!current.has(m.id)) return [];
      const power=current.get(m.id);
      const month=monthlyGrowth(selected,power,d=>recent.get(d)?.get(m.id));
      return [{...m,power,month,monthly:month?.growth??null,average:month?.average??null,
        daily:difference(current,yesterday,m.id),weekly:difference(current,week,m.id)}];
    })
      .filter(r=>key(r.name).includes(key(q))).sort((a,b)=>{
        const x=a[order],y=b[order];
        if(x===null||y===null) return (x===null)-(y===null)||a.name.localeCompare(b.name,'pl');
        return direction*(typeof x==='string'?x.localeCompare(y,'pl',{numeric:true}):x-y)||a.name.localeCompare(b.name,'pl');
      });
    return head('Member Power','Track daily power measurements and guild growth.',(ui.canEdit()?button('power-import','Import Screenshots','upload'):''))+
      '<div class="split"><section class="panel"><div class="panel-head"><h2>Latest Measurement</h2></div>'+
      (days.length?'<p><strong>'+shortDate(days.at(-1))+'</strong> · '+lookupPower(state,days.at(-1)).size+' / '+powerData(state).days[days.at(-1)].expected+' members</p>':
        '<p>Import a complete set of screenshots from <strong>Alliance Members</strong>.</p>')+'</section>'+
      '<section class="panel"><div class="panel-head"><h2>Guild Announcements</h2></div><div class="actions power-announcements">'+
      button('power-daily','Daily','clipboard','light compact')+button('power-weekly','Weekly','clipboard','light compact')+
      '</div><p class="muted"><small>Weekly announcement for Monday · '+shortDate(shiftDay(recentSunday,-7))+'–'+shortDate(recentSunday)+'</small></p></section></div>'+
      '<section class="panel"><div class="panel-head"><h2>Power Rankings</h2>'+(snapshot?pill(current.size+' / '+snapshot.expected+' · '+shortDate(selected),'good'):'')+'</div>'+
      (days.length?'<div class="toolbar"><input type="search" data-power-search aria-label="Search by player name" placeholder="Search by player name…" value="'+esc(q)+'">'+
      '<select data-power-day aria-label="Measurement Date">'+days.toReversed().map(d=>'<option value="'+d+'"'+(selected===d?' selected':'')+'>'+shortDate(d)+'</option>').join('')+'</select></div>':'')+
      (rows.length?table([rankHeader('name','Player'),rankHeader('rank','Rank'),rankHeader('power','Power'),rankHeader('daily','1-Day Change'),rankHeader('weekly','7-Day Change'),rankHeader('monthly','30-Day Change'),rankHeader('average','Avg. per Day')],
        rows.map(r=>'<tr><td class="nowrap"><span class="player-name-with-fc"><button class="table-action" data-action="power-player:'+r.id+'">'+esc(r.name)+'</button>'+forticladBadge(r.forticlad)+'</span></td><td>'+esc(r.rank||'—')+'</td><td class="mono">'+powerText(r.power)+'</td><td class="mono '+(r.daily===null?'muted':r.daily>0?'positive':'')+'">'+changeText(r.daily)+'</td><td class="mono '+(r.weekly===null?'muted':r.weekly>0?'positive':'')+'">'+changeText(r.weekly)+'</td>'+
          '<td class="mono '+(r.monthly===null?'muted':r.monthly>0?'positive':'')+'">'+changeText(r.monthly)+periodText(r.month)+'</td>'+
          '<td class="mono '+(r.average===null?'muted':r.average>0?'positive':'')+'">'+changeText(r.average,averageFormat)+'</td></tr>').join(''),'power-rankings'):
        empty(days.length?'No matching players':'No measurements',days.length?'Change the search term.':'Member power will appear here after the first import.'))+'</section>';
  }

  function playerRankHistory(member) {
    const {history,totals,total}=rankTimeline(member);
    const label=rank=>({R1:'R1 · Inactive',R2:'R2 · Farm Account',left:'Left the Guild',unknown:'Unknown'})[rank]??rank;
    const percent=new Intl.NumberFormat('en',{style:'percent',maximumFractionDigits:1});
    const duration=ms=>{
      const minutes=Math.floor(ms/60000);
      if (!minutes) return ms?'&lt;1 min':'0 min';
      const days=Math.floor(minutes/1440), hours=Math.floor(minutes/60)%24;
      return days?days+' d '+hours+' h':hours?hours+' h '+minutes%60+' min':minutes+' min';
    };
    return '<section><h3>Rank History</h3>'+
      (history.length?'<p class="muted"><small>Tracked since '+shortDate(history[0].at)+
        ' · Shares are based on tracked time in the guild.</small></p>'+
        table(['Rank','Time','Share'],[...totals].sort(([a],[b])=>a.localeCompare(b)).map(([rank,ms])=>
          '<tr><td>'+esc(label(rank))+'</td><td>'+duration(ms)+'</td><td>'+(total?percent.format(ms/total):'—')+'</td></tr>'
        ).join(''),'numeric-after-first')+
        '<details class="archive-item"><summary>Rank Changes</summary>'+
        table(['Date','Previous Rank','New Rank'],history.map(({at,rank},index)=>
          '<tr><td>'+shortDate(at)+'</td><td>'+esc(index?label(history[index-1].rank):'—')+'</td><td>'+esc(label(rank))+'</td></tr>'
        ).reverse().join(''))+'</details>':
        '<p class="muted">Tracking starts with the next saved dashboard update.</p>')+'</section>';
  }

  function playerRecords(state, member) {
    const changes=[...(member.nickHistory??[])];
    const {results,attended,eligible,average}=cageActivity(state).rows.find(row=>row.member.id===member.id);
    const damage=results.map(row=>row.damage);
    const metric=(label,value)=>'<div><small>'+label+'</small><strong>'+value+'</strong></div>';
    return '<section><h3>Cage History</h3><div class="power-chart-summary cage-profile-summary">'+
      metric('Participation',eligible?attended+'/'+eligible:'—')+
      metric('Latest DMG',damage.length?ui.fmt(damage[0]):'—')+
      metric('Highest DMG',damage.length?ui.fmt(Math.max(...damage)):'—')+
      metric('Average DMG per Result',damage.length?ui.fmt(average):'—')+
      '</div><p class="muted"><small>Participation counts recorded results by event day. Cage 1 and Cage 2 on the same day count as one round. Incomplete rounds count only when the player has a recorded result.</small></p>'+
      (results.length?table(['Date','Session','Place','Damage Points'],results.map(row=>
        '<tr><td>'+shortDate(row.date)+'</td><td>Cage '+esc(row.group)+'</td><td>'+esc(row.rank)+'</td><td class="mono">'+ui.fmt(row.damage)+
        (row.inferred?' <small>(calculated)</small>':'')+'</td></tr>').join(''),'cage-rankings'):
        '<p class="muted">No recorded Cage results.</p>')+'</section>'+
      '<section><h3>Nickname History</h3>'+
      (member.aliases?.length?'<p class="muted">Also recorded as '+member.aliases.map(esc).join(', ')+'</p>':'')+
      (changes.length?table(['Date','Previous Nickname','New Nickname'],changes.map(change=>
        '<tr><td>'+shortDate(change.at)+'</td><td>'+esc(change.from)+'</td><td>'+esc(change.to)+'</td></tr>').join('')):
        '<p class="muted">No recorded nickname changes.</p>')+'</section>';
  }

  function renderPlayer(root,id,view,originLabel) {
    const state=getState(), member=state.members.find(m=>m.id===id);
    if(!member) return;
    const showTroops=view==='troops',showHistory=view==='history';
    const tabs='<nav class="profile-tabs" aria-label="Player profile views">'+
      '<button type="button" class="button light" data-profile-view="overview" aria-pressed="'+!showTroops+'">Overview</button>'+
      '<button type="button" class="button light" data-profile-view="troops" aria-pressed="'+showTroops+'">Troop Stats</button></nav>';
    const show=body=>{
      root.innerHTML='<article class="player-profile" aria-labelledby="player-profile-title">'+
        '<div class="player-profile-head"><div class="player-profile-identity">'+
        '<h1 id="player-profile-title" tabindex="-1">'+esc(member.name)+'</h1>'+
        (member.rank?pill(esc(member.rank),'badge-rank'):'')+forticladBadge(member.forticlad)+'</div>'+
        button('profile-back','Back to '+originLabel,'','light')+'</div>'+
        tabs+body+'</article>';
      for (const tab of root.querySelectorAll('[data-profile-view]')) {
        tab.onclick=()=>ui.changeProfileView(tab.dataset.profileView);
      }
    };
    if (showTroops) {
      const statsView=renderTroopProfile(member,ui);
      show(statsView.html);
      mountTroopItems(root,member,ui,statsView.setIncluded);
      return;
    }
    const {ids,days}=powerData(state);
    const index=ids.indexOf(id);
    const points=powerDays(state).flatMap(date=>{
      const value=days[date].values[index];
      return Number.isFinite(value)&&value>0?[{date,value}]:[];
    });
    const switcher='<button type="button" class="button light player-history-toggle">'+
      (showHistory?'Back to Chart':'Detailed History')+'</button>';
    const heading='<div class="panel-head"><h2>'+(showHistory?'Power Measurement History':'Power Over Time')+'</h2>'+
      (points.length?switcher:'')+'</div>';
    const records=playerRankHistory(member)+playerRecords(state,member);
    const overview=power=>'<div class="player-overview"><section class="panel player-power">'+heading+power+
      '</section><div class="player-records">'+records+'</div></div>';
    if(!points.length) {
      show(overview(empty('No measurements','Power history will appear after the first measurement is saved.')));
      return;
    }
    const values=new Map(points.map(p=>[p.date,p.value]));
    if(showHistory) {
      const rows=points.toReversed().map(p=>{
        const old=values.get(shiftDay(p.date,-1));
        return '<tr><td>'+shortDate(p.date)+'</td><td>'+powerText(p.value)+'</td><td>'+changeText(old===undefined?null:p.value-old)+'</td></tr>';
      });
      show(overview(table(['Date','Power','Daily Change'],rows.join(''),'numeric-after-first')));
    } else {
      const latest=points.at(-1);
      const month=monthlyGrowth(latest.date,latest.value,d=>values.get(d));
      const info='<div class="power-chart-summary"><div><small>Latest Measurement</small><strong>'+powerText(latest.value)+'</strong></div>'+
        '<div><small>30-Day Change</small><strong class="'+(month?.growth>0?'positive':'')+'">'+(month?changeText(month.growth):'—')+'</strong>'+periodText(month)+'</div>'+
        '<div><small>Average per Day</small><strong class="'+(month?.average>0?'positive':'')+'">'+(month?changeText(month.average,averageFormat):'—')+'</strong></div></div>';
      show(overview(info+playerChart(points)));
      const picker=root.querySelector('#power-chart-point');
      if(picker) picker.oninput=()=>{
        const point=points[Number(picker.value)];
        const position=root.querySelector('[data-point-index="'+picker.value+'"]');
        const marker=root.querySelector('#power-chart-marker');
        marker.setAttribute('cx',position.getAttribute('cx'));
        marker.setAttribute('cy',position.getAttribute('cy'));
        root.querySelector('#power-chart-value').textContent=shortDate(point.date)+' · '+powerText(point.value);
        picker.setAttribute('aria-valuetext',shortDate(point.date)+' · '+powerText(point.value));
      };
    }
    root.querySelector('.player-history-toggle').onclick=()=>{
      ui.changeProfileView(showHistory?'overview':'history');
      root.querySelector('.player-history-toggle')?.focus();
    };
  }

  function playerChart(points) {
    const left=66,right=580,top=16,bottom=190;
    const first=points[0], latest=points.at(-1);
    const start=Date.parse(first.date), end=Date.parse(latest.date);
    const values=points.map(p=>p.value);
    const min=Math.min(...values), max=Math.max(...values);
    const rawStep=Math.max((max-min)/4,100000);
    const magnitude=10**Math.floor(Math.log10(rawStep));
    const step=([1,2,5,10].find(n=>n*magnitude>=rawStep))*magnitude;
    const low=Math.max(0,Math.floor(min/step)*step-(min===max?step:0));
    const high=Math.max(low+step,Math.ceil(max/step)*step+(min===max?step:0));
    const compact=new Intl.NumberFormat('en-GB',{maximumFractionDigits:3});
    const coords=points.map(p=>({
      x:end===start?(left+right)/2:left+(right-left)*(Date.parse(p.date)-start)/(end-start),
      y:bottom-(bottom-top)*(p.value-low)/(high-low)
    }));
    const ticks=[];
    for(let value=low;value<=high;value+=step){
      const y=bottom-(bottom-top)*(value-low)/(high-low);
      ticks.push('<line x1="'+left+'" y1="'+y+'" x2="'+right+'" y2="'+y+'"/><text x="'+(left-8)+'" y="'+(y+4)+'" text-anchor="end">'+compact.format(value/1e6)+'</text>');
    }
    const last=coords.at(-1);
    const chart='<svg class="power-chart" viewBox="0 0 600 220" role="img" aria-label="Power chart in millions from '+shortDate(first.date)+' to '+shortDate(latest.date)+'">'+
      '<g class="power-grid">'+ticks.join('')+'</g>'+
      (coords.length>1?'<polyline points="'+coords.map(p=>p.x+','+p.y).join(' ')+'"/>':'')+
      coords.map((p,i)=>'<circle data-point-index="'+i+'" cx="'+p.x+'" cy="'+p.y+'" r="2.4"/>').join('')+
      '<circle id="power-chart-marker" cx="'+last.x+'" cy="'+last.y+'" r="5"/>'+
      '<text x="'+coords[0].x+'" y="211" text-anchor="'+(coords.length>1?'start':'middle')+'">'+axisDateFormat.format(new Date(first.date))+'</text>'+
      (coords.length>1?'<text x="'+last.x+'" y="211" text-anchor="end">'+axisDateFormat.format(new Date(latest.date))+'</text>':'')+'</svg>';
    const reading=shortDate(latest.date)+' · '+powerText(latest.value);
    return '<div class="power-chart-panel"><small>Power (Millions)</small>'+chart+
      (points.length>1?'<label class="power-chart-picker"><span>Select a Measurement</span><input id="power-chart-point" type="range" min="0" max="'+(points.length-1)+'" value="'+(points.length-1)+'" aria-valuetext="'+reading+'"></label>':'')+
      '<output id="power-chart-value">'+reading+'</output></div>';
  }

  function announcement(weekly) {
    const state=getState(), selected=stateDay(state), end=weekly?sundayOf(selected):selected, start=shiftDay(end,weekly?-7:-1);
    const rankings=standings(state,end,start), best=rankings[0];
    const title=weekly?'Weekly Announcement':'Daily Announcement';
    const comparison=shortDate(start)+' – '+shortDate(end)+' · '+rankings.length+' compared out of '+lookupPower(state,end).size+' players';
    if(!best||best.growth<=0) {
      modal(title,'<p>'+esc(comparison)+'</p><div class="notice">'+
        (!best?'No comparable measurements for this period.':'No player gained power in this period.')+'</div>');
      return;
    }
    const winners=rankings.filter(r=>r.growth===best.growth);
    const gain=powerText(best.growth);
    const titleEn=weekly?'Top Weekly Power Growth':'Top Daily Power Growth';
    const text='🏆 '+titleEn+' ('+start+' → '+end+')\n'+winners.map(r=>r.name).join(', ')+' · +'+gain+' power'+(winners.length>1?' each':'')+'. Congratulations!';
    modal(title,'<p class="muted">'+esc(comparison)+'</p>'+field('Guild Notice Text','<textarea rows="5" readonly id="power-copy-text">'+esc(text)+'</textarea>')+
      '<div class="actions">'+button('power-copy','Copy Announcement','clipboard')+'</div>');
    dialog.querySelector('[data-action=power-copy]').onclick=async()=>{
      try {await navigator.clipboard.writeText(text);toast('Announcement copied.');}
      catch {dialog.querySelector('#power-copy-text').select();toast('Text selected for copying.');}
    };
  }

  function importPower() {
    modal('Import Power Measurements',
      '<div class="form-row">'+field('Measurement Date','<input id="power-date" type="date" value="'+localDay()+'" max="'+localDay()+'" required>')+
      field('Total Members Shown in the Online Header','<input id="power-expected" type="number" min="1" max="500" placeholder="e.g. 98" required>')+'</div>'+
      '<div class="files">'+field('Choose the Complete Set of Alliance Members Screenshots','<input id="power-files" type="file" multiple accept="image/*"><small>Mobile and full desktop screenshots are supported in any order.</small>')+'</div>'+
      '<label class="checks"><input type="checkbox" id="power-append"> Add to the current extracted data</label>'+
      '<p class="muted" id="power-progress" role="status"></p>'+
      field('Extracted Data','<textarea id="power-raw" rows="6" placeholder="Player; power; rank; FC\nDarnes_rg; 809.9M; R4; 7" spellcheck="false"></textarea><small>Use one player per row. Correct names and numbers before saving. Leave FC blank to keep the last recorded level.</small>')+
      '<div id="power-review"></div><p class="feedback" id="power-error" role="alert"></p><div class="actions">'+
      button('power-check','Review Measurements','check','light')+button('power-save','Save Measurements','upload')+'</div>');
    const find=id=>dialog.querySelector('#'+id);
    const expected=find('power-expected'), date=find('power-date'), raw=find('power-raw'), files=find('power-files');
    const progress=find('power-progress'), error=find('power-error'), review=find('power-review');
    const save=dialog.querySelector('[data-action=power-save]'), check=dialog.querySelector('[data-action=power-check]');
    const savedDay=()=>date.value;
    let result=null, identity=null, basis=null, scanning=false;
    function clear() {
      result=null;identity=null;basis=null;review.innerHTML='';error.textContent='';save.disabled=true;
    }
    clear();
    for(const el of [date,expected,raw]) el.oninput=clear;
    function inspect() {
      clear();
      const state=getState(), n=Number(expected.value), d=savedDay();
      result=parsePowerRows(raw.value);
      basis=state;
      identity=reviewPower(state,result.rows,d);
      const {incoming,missing}=identity;
      const complete=Number.isInteger(n)&&n>=1&&n<=500&&result.rows.length===n;
      const validDate=d&&d<=localDay()&&date.validity.valid;
      const overwrites=Object.hasOwn(powerData(state).days,d);
      const corrections=incoming.filter(row=>row.suggested.length);
      review.innerHTML='<div id="power-import-summary">'+ui.importSummary(result.rows,{
        expected:n,known:identity.names,historical:powerDays(state).at(-1)>d
      })+'</div><div class="notice '+(complete?'info':'')+'"><strong>'+result.rows.length+' / '+(n||'?')+' unique players</strong>'+
        (result.duplicates.length?' · skipped '+result.duplicates.length+' duplicates':'')+
        (!complete?' · a complete roster is required to save':'')+'</div>'+
        (result.errors.length?'<p class="feedback">'+result.errors.map(esc).join('<br>')+'</p>':'')+
        (corrections.length?'<details class="archive-item"><summary>Suggested OCR Corrections · '+corrections.length+'</summary>'+
          '<p class="muted">Choose a roster name only if it matches the screenshot.</p>'+
          corrections.map((r,i)=>field(esc(r.name)+' · '+powerText(r.power),'<select data-ocr-correction="'+i+'"><option value="">Choose a roster name</option>'+
            r.suggested.map(id=>missing.find(m=>m.id===id)).map(m=>'<option value="'+esc(m.id)+'">'+esc(m.name)+'</option>').join('')+'</select>')).join('')+'</details>':'')+
        (!complete&&missing.length?'<details class="archive-item"><summary>Missing from the Previous Roster · '+missing.length+'</summary><p>'+
          missing.map(m=>esc(m.name)).join(', ')+'</p></details>':'')+
        (result.entries.length?'<details class="archive-item" id="power-editable-preview"'+(!complete||result.errors.length?' open':'')+'><summary>Measurement Preview · '+result.entries.length+' rows</summary>'+
          table(['Player','Power','Rank','FC','Actions'],result.entries.map(row=>'<tr><td>'+esc(row.name)+'</td><td>'+esc(row.power)+'</td><td>'+esc(row.rank||'—')+'</td><td>'+esc(row.fc==='0'?'FC 0':row.fc||'—')+
            '</td><td><button type="button" class="table-action" data-edit-measurement="'+row.index+'">Edit</button></td></tr>').join(''),'power-import-preview')+'</details>':'')+
        (complete&&!result.errors.length&&validDate?
        (incoming.length?'<div class="panel-head power-review-head"><div><h3>Unknown Player Names</h3><p class="muted">Confirm new players or link the name to a missing member.</p></div></div>'+
          incoming.map((r,i)=>{
            const suggestions=r.suggested.map(id=>missing.find(m=>m.id===id));
            const option=m=>'<option value="'+m.id+'">Rename from: '+esc(m.name)+'</option>';
            return field(esc(r.name)+' · '+powerText(r.power),'<select data-identity="'+i+'"><option value="">Choose an Action</option><option value="new">New Player</option>'+
              (suggestions.length?'<optgroup label="Suggested Renames">'+suggestions.map(option).join('')+'</optgroup>':'')+
              (missing.some(m=>!r.suggested.includes(m.id))?'<optgroup label="Other Missing Members">'+missing.filter(m=>!r.suggested.includes(m.id)).map(option).join('')+'</optgroup>':'')+'</select>');
          }).join('')+
          (!missing.length?'<label class="checks"><input type="checkbox" id="power-all-new"> Mark all unknown names as new players</label>':''):'')+
        '<div id="power-departures"></div>'+
        (overwrites?'<label class="checks"><input type="checkbox" id="power-overwrite"> I confirm replacing the measurements for this date</label>':''):'');
      for (const trigger of review.querySelectorAll('[data-edit-measurement]')) trigger.onclick=()=>{
        const index=Number(trigger.dataset.editMeasurement);
        const row=result.entries.find(entry=>entry.index===index);
        ui.editImportRow(review,trigger,row,values=>{
          const lines=raw.value.split(/\r?\n/);
          lines[index]=[values.name,values.power,values.rank,values.fc].join('; ');
          raw.value=lines.join('\n');
          inspect();
          const editable=find('power-editable-preview');
          if (editable) editable.open=true;
          review.querySelector('[data-edit-measurement="'+index+'"]')?.focus();
        });
      };
      if(!validDate) error.textContent='Enter a valid measurement date.';
      for(const select of review.querySelectorAll('[data-ocr-correction]')) select.onchange=()=>{
        const corrected=missing.find(m=>m.id===select.value);
        if(!corrected) return;
        const source=key(corrections[Number(select.dataset.ocrCorrection)].name);
        raw.value=raw.value.split(/\r?\n/).map(line=>{
          const delimiter=line.includes('\t')?'\t':';';
          const offset=line.indexOf(delimiter);
          return offset>=0&&key(line.slice(0,offset))===source?corrected.name+line.slice(offset):line;
        }).join('\n');
        inspect();
        const details=review.querySelector('details:has([data-ocr-correction])');
        if(details) details.open=true;
      };
      const all=find('power-all-new');
      if(all) all.onchange=()=>{
        review.querySelectorAll('[data-identity]').forEach(select=>{select.value=all.checked?'new':'';});
        updateDepartures();
      };
      for(const select of review.querySelectorAll('[data-identity]')) select.onchange=updateDepartures;
      updateDepartures();
      save.disabled=!complete||!!result.errors.length||!validDate;
    }
    function choices() {return [...review.querySelectorAll('[data-identity]')].map(select=>select.value);}
    function updateDepartures() {
      const el=find('power-departures');
      if(!el) return;
      const selected=choices(), leaving=identity.missing.filter(m=>!selected.includes(m.id));
      const historical=powerDays(basis).at(-1)>savedDay();
      const known=new Map(identity.names);
      const missingById=new Map(identity.missing.map(member=>[member.id,member]));
      identity.incoming.forEach((row,index)=>{
        const member=missingById.get(selected[index]);
        if (member) known.set(key(row.name),member);
      });
      find('power-import-summary').innerHTML=ui.importSummary(result.rows,{
        expected:Number(expected.value),known,historical
      });
      const requireConfirm=!historical&&leaving.length>0&&selected.every(Boolean);
      el.innerHTML=requireConfirm?'<label class="checks"><input type="checkbox" id="power-left"> I confirm marking these players as Left the Guild ('+
        leaving.length+'): '+leaving.map(m=>esc(m.name)).join(', ')+'</label>':'';
    }
    check.onclick=inspect;
    files.onchange=async()=>{
      const selected=[...files.files];
      if(!selected.length||scanning) return;
      scanning=true;clear();files.disabled=true;raw.disabled=true;check.disabled=true;
      try {
        progress.textContent='Starting OCR…';
        const scan=await scanPower(selected,msg=>{progress.textContent=msg;});
        if(!dialog.contains(files)) return;
        if(!scan.rows.length) throw new Error(scan.warnings.join(' · ')||'No player cards found. Choose screenshots of Alliance Members.');
        const recognized=normalizeScannedNames(scan.rows,getState().members);
        const text=recognized.map(r=>r.name+'; '+r.power+'; '+r.rank+'; '+(r.forticlad??'')).join('\n');
        raw.value=find('power-append').checked&&raw.value.trim()?raw.value.trimEnd()+'\n'+text:text;
        if(scan.counts.length===1) expected.value=scan.counts[0];
        if(scan.counts.length>1) expected.value='';
        progress.textContent=(scan.counts.length>1?'The screenshots show different member counts ('+scan.counts.join(', ')+'). Check that they are all from the same day. ':
          'OCR complete. Check the results against the screenshots. ')+scan.warnings.join(' · ');
        inspect();
      } catch(e) {
        progress.textContent='';error.textContent=e.message||'Unable to read the screenshots.';
      } finally {scanning=false;files.disabled=false;raw.disabled=false;check.disabled=false;}
    };
    save.onclick=async()=>{
      const state=getState();
      if(state!==basis||!result||!identity) {inspect();error.textContent='Review the updated preview before saving.';return;}
      const d=savedDay(), n=Number(expected.value), selected=choices(), {names,missing,incoming}=identity;
      const moved=selected.filter(v=>v&&v!=='new');
      if(selected.length!==incoming.length||selected.some(v=>!v)){error.textContent='Confirm every unknown player name.';return;}
      if(new Set(moved).size!==moved.length){error.textContent='Assign at most one new name to each player.';return;}
      if(find('power-left')&&!find('power-left').checked){error.textContent='Confirm the missing players or correct the extracted data.';return;}
      if(find('power-overwrite')&&!find('power-overwrite').checked){error.textContent='Confirm that you want to replace the saved measurements.';return;}
      const historic=powerDays(state).at(-1)>d;
      if(historic&&moved.length){error.textContent='When importing older measurements, use current player names to preserve their history.';return;}
      save.disabled=true;
      const decisions=new Map(incoming.map((r,i)=>[key(r.name),selected[i]]));
      const renames=incoming.flatMap((r,i)=>selected[i]!=='new'?[missing.find(m=>m.id===selected[i]).name+' → '+r.name]:[]);
      const applied=await change('Power measurements '+d+' · '+n+' players'+(renames.length?' · '+renames.join(', '):''),s=>{
        const data=s.power??={ids:[],days:{}};
        const indices=new Map(data.ids.map((id,i)=>[id,i]));
        const members=new Map(s.members.map(m=>[m.id,m]));
        const values=[];
        for(const r of result.rows){
          const name=key(r.name), old=names.get(name), decision=decisions.get(name);
          let m=members.get(old?.id??decision);
          if(!m) {
            m={id:crypto.randomUUID(),name:r.name,rank:r.rank,active:!historic};
            s.members.push(m);
          } else if(!historic) {
            if(decision&&decision!=='new'&&m.name!==r.name) m.name=r.name;
            if(r.rank) m.rank=r.rank;
          }
          if(!historic&&r.forticlad!==null) m.forticlad=r.forticlad;
          if(!indices.has(m.id)){indices.set(m.id,data.ids.length);data.ids.push(m.id);}
          values[indices.get(m.id)]=r.power;
        }
        data.days[d]={expected:n,values};
      },{kind:'power-import'});
      if(applied){day=d;dialog.close();ui.navigate('power');}
      else save.disabled=false;
    };
  }

  function bind(screen, rerender) {
    screen.addEventListener('click',e=>{
      const sort=e.target.closest('[data-power-sort]');
      if(!sort) return;
      const next=sort.dataset.powerSort;
      direction=order===next?-direction:['name','rank'].includes(next)?1:-1;
      order=next;
      rerender();
      screen.querySelector('[data-power-sort="'+next+'"]')?.focus();
    });
    screen.addEventListener('change',e=>{if(e.target.hasAttribute('data-power-day')){day=e.target.value;rerender();}});
    screen.addEventListener('input',e=>{
      if(!e.target.hasAttribute('data-power-search')) return;
      q=e.target.value;
      rerender();
      screen.querySelector('[data-power-search]')?.focus();
    });
  }
  function action(name,id) {
    if(name==='power-import') importPower();
    if(name==='power-player') ui.openProfile(id,'overview',name+':'+id);
    if(name==='power-player-stats') ui.openProfile(id,'troops',name+':'+id);
    if(name==='power-daily'||name==='power-weekly') announcement(name==='power-weekly');
  }
  return {render,renderPlayer,bind,action};
}
