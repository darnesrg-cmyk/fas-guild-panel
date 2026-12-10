import {localDay} from './power.js';
import {applyGuildSnapshot, checkMeasurementDay, maxSnapshotBytes, parseGuildSnapshot,
  resolveGuildSnapshot, reviewGuildSnapshot, snapshotDigest} from './guild-snapshot.js?v=roster-endpoint';

export function openGuildSnapshotImport({getState,change,modal,field,button,esc,fmt,dialog}) {
  modal('Import Guild JSON',
    field('Guild Export','<input id="guild-file" type="file" accept=".json,application/json"><small>GuildMembersSnapshot-v1</small>')+
    field('Measurement Date','<input id="guild-date" type="date" required max="'+localDay()+'"><small>Use the date the data was collected in the game.</small>')+
    '<div class="actions">'+button('guild-today','Today','','light')+'</div>'+
    '<p id="guild-status" class="muted" role="status"></p><div id="guild-review"></div>'+
    '<p id="guild-error" class="feedback" role="alert"></p>'+
    '<div class="actions">'+button('guild-save','Save Import','upload')+'</div>');
  const find=selector=>dialog.querySelector(selector);
  const file=find('#guild-file'), date=find('#guild-date'), status=find('#guild-status');
  const preview=find('#guild-review'), error=find('#guild-error'), save=find('[data-action=guild-save]');
  const today=find('[data-action=guild-today]');
  let rows, digest, basis, review, resolved, reviewedDay, readVersion=0, choices=new Map();
  save.disabled=true;

  function summary(entries) {
    const changes={power:0, names:[], ranks:[], levels:[], added:[]};
    for (const {row,member,skip} of entries) {
      if (skip) continue;
      if (!member) changes.added.push(row.name);
      else if (!review.historical) {
        if (member.name!==row.name) changes.names.push(member.name+' → '+row.name);
        if (member.rank!==row.rank) changes.ranks.push(row.name+' · '+(member.rank||'—')+' → '+row.rank);
        if (row.forticlad!==null&&member.forticlad!==row.forticlad) changes.levels.push(row.name+' · '+(member.forticlad??'—')+' → FC '+row.forticlad);
      }
      if (!member||review.previousPower.get(member.id)!==row.power) changes.power++;
    }
    const details=(label,items)=>items.length?'<details class="archive-item"><summary>'+label+' · '+items.length+
      '</summary><ul>'+items.map(item=>'<li>'+esc(item)+'</li>').join('')+'</ul></details>':'';
    return '<section class="archive-item"><h3>Import Summary</h3><p>'+fmt(rows.length)+' players in export · '+
      fmt(changes.power)+' new or changed power measurements</p>'+
      details('New Members',changes.added)+details('Nickname Updates',changes.names)+
      details('Rank Updates',changes.ranks)+details('FC Updates',changes.levels)+
      '</section>';
  }

  function updateChoices() {
    resolved=null;
    const changes=preview.querySelector('#guild-changes');
    if (!changes) return;
    const selects=[...preview.querySelectorAll('[data-guild-player]')];
    const selected=selects.map(select=>select.value).filter(value=>value&&value!=='new'&&value!=='skip');
    const ready=selects.every(select=>select.value)&&new Set(selected).size===selected.length;
    if (ready) resolved=resolveGuildSnapshot(basis,review,choices);
    const entries=resolved?.entries??review.matches;
    const skipped=entries.filter(entry=>entry.skip).length;
    changes.innerHTML=summary(entries.filter(entry=>resolved||entry.member))+
      (skipped?'<p class="muted">'+fmt(skipped)+' unmatched players will be skipped.</p>':'')+
      (resolved?.missing.length?'<details class="archive-item"><summary>Missing From Export · '+fmt(resolved.missing.length)+
        '</summary><ul>'+resolved.missing.map(member=>'<li>'+esc(member.name)+'</li>').join('')+'</ul></details>'+
        '<label class="checks"><input type="checkbox" id="guild-mark-missing"> Mark these missing players as Left the Guild</label>':'')+
      (ready&&review.hasSavedDay&&skipped!==rows.length?
        '<label class="checks"><input type="checkbox" id="guild-confirm-day"> Update measurements already saved for this date</label>':'');
    const confirm=changes.querySelector('#guild-confirm-day');
    const updateSave=()=>{save.disabled=!resolved||skipped===rows.length||Boolean(confirm&&!confirm.checked);};
    updateSave();
    if (confirm) confirm.onchange=updateSave;
    error.textContent=new Set(selected).size!==selected.length?'Assign each saved profile to only one player.':'';
  }

  function inspect() {
    preview.innerHTML='';
    save.disabled=true;
    resolved=null;
    error.textContent='';
    if (!rows||!date.value) return;
    reviewedDay=date.value;
    try { checkMeasurementDay(reviewedDay); }
    catch (e) { error.textContent=e.message; return; }
    basis=getState();
    if (basis.guildSnapshotReceipts?.[reviewedDay]?.includes(digest)) {
      preview.innerHTML='<p class="notice">This snapshot was already imported for the selected date.</p>';
      return;
    }
    review=reviewGuildSnapshot(basis,rows,reviewedDay);
    const unmatched=review.matches.filter(entry=>!entry.member);
    const options=review.candidates.map(member=>'<option value="'+esc(member.id)+'">'+esc(member.name)+'</option>').join('');
    preview.innerHTML=(review.historical?'<p class="notice">Historical import · power history only.</p>':'')+
      (unmatched.length?'<section class="archive-item"><h3>Players to Review · '+fmt(unmatched.length)+'</h3>'+
        '<p class="muted">Link a saved profile or choose '+(review.historical?'Skip this player.':'Add as new member.')+'</p>'+
        unmatched.map(({row})=>field(esc(row.name+' · '+row.rank+' · '+fmt(row.power)+' · ID '+row.playerId),
          '<select data-guild-player="'+row.playerId+'"><option value="">Choose an option</option>'+
          (review.historical?'<option value="skip">Skip this player</option>':'<option value="new">Add as new member</option>')+
          options+'</select>')).join('')+'</section>':'')+
      '<div id="guild-changes"></div>';
    for (const select of preview.querySelectorAll('[data-guild-player]')) {
      select.value=choices.get(select.dataset.guildPlayer)??'';
      select.onchange=()=>{
        choices.set(select.dataset.guildPlayer,select.value);
        updateChoices();
      };
    }
    updateChoices();
  }

  date.onchange=()=>{choices=new Map();inspect();};
  today.onclick=()=>{date.value=localDay();date.onchange();};
  file.onchange=async ()=>{
    const version=++readVersion;
    rows=null;
    choices=new Map();
    status.textContent='';
    inspect();
    const chosen=file.files[0];
    if (!chosen) return;
    try {
      if (chosen.size>maxSnapshotBytes) throw new Error('Choose a JSON export smaller than 1 MB.');
      const parsed=parseGuildSnapshot(await chosen.text());
      const fingerprint=await snapshotDigest(parsed);
      if (version!==readVersion||!file.isConnected) return;
      rows=parsed;
      digest=fingerprint;
      status.textContent=fmt(rows.length)+' players loaded'+(date.value?'.':' · choose a measurement date to continue.');
      inspect();
    } catch (e) {
      if (version===readVersion) error.textContent=e.message;
    }
  };

  save.onclick=async ()=>{
    if (!resolved||save.disabled) return;
    if (getState()!==basis||date.value!==reviewedDay) {
      choices=new Map();
      inspect();
      error.textContent='Review the updated preview before saving.';
      return;
    }
    const day=reviewedDay;
    const entries=resolved.entries.filter(entry=>!entry.skip).length;
    const markMissing=Boolean(preview.querySelector('#guild-mark-missing:checked'));
    const fields=[...dialog.querySelectorAll('input,select,button')].filter(element=>!element.disabled&&element.dataset.action!=='close');
    for (const element of fields) element.disabled=true;
    const saved=await change('Guild JSON import '+day+' · '+entries+' players',
      state=>applyGuildSnapshot(state,review,resolved,{day,digest,markMissing}),{trackRoster:!review.historical,kind:review.historical?'roster-power-history':'roster-import'});
    if (!save.isConnected) return;
    if (saved) dialog.close();
    for (const element of fields) element.disabled=false;
    if (!saved&&getState()!==basis) {
      choices=new Map();
      inspect();
      error.textContent='The saved data changed. Review the updated preview before saving.';
    }
  };
}
