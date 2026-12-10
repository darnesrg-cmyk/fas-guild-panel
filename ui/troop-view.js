import {forticladBadge} from './model-fc-emblem.js';
import {applyTroopReportImport,reviewTroopReportImport,troopImportMemberIds,troopImportNote,troopProfile,troopStats,troopTypes} from './troop-reports.js?v=troop-report-limit';
import {iconPaths,loadTroopCatalog,resolveTroopItem} from './troop-items.js?v=troop-tiles';

const dateFormat=new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Warsaw'});
const dateLabel=at=>dateFormat.format(new Date(at));
const labels={equipment:'Hero Equipment',include:'Include Hero Equipment',collection:'Collection',tomes:'Tomes',
  attack:'Attack',defense:'Defense',loading:'Loading item catalog…',
  loadError:'Could not load the item catalog.',retry:'Retry',missing:'Empty slot',unmatched:'Item details incomplete',
  ambiguous:'Multiple items reported for this slot',bonuses:'Bonuses',close:'Close',slot:'Slot',
  heroAtk:'Hero ATK',heroDef:'Hero DEF',heroHp:'Hero HP',minionAtk:'Minion ATK',minionDef:'Minion DEF',minionHp:'Minion HP'};
const gearRarities=['common','uncommon','rare','epic','legendary','exotic'];
const collectionRarities=gearRarities.slice(1);

function equipmentVariants(report,status) {
  const everyStat=test=>troopTypes.every(([type])=>troopStats.every(([stat])=>test(type,stat)));
  const bonus=report?.heroEquipmentTroopBonuses;
  if (status!=='Calculated from Report'&&bonus?.status==='confirmed'&&everyStat((type,stat)=>
    Number.isFinite(bonus.base?.[type]?.[stat])&&Number.isFinite(bonus.confirmedContribution?.[type]?.[stat]))) {
    const withGear=Object.fromEntries(troopTypes.map(([type])=>[type,Object.fromEntries(troopStats.map(([stat])=>
      [stat,bonus.base[type][stat]+bonus.confirmedContribution[type][stat]]))]));
    return {withGear,withoutGear:bonus.base};
  }
  if (status!=='Calculated from Report') return null;
  const {withGear,withoutGear}=report.rallyCandidate;
  const complete=everyStat((type,stat)=>Number.isFinite(withGear?.[type]?.[stat])&&
    Number.isFinite(withoutGear?.[type]?.[stat])&&withGear[type][stat]>=withoutGear[type][stat]);
  if (!complete||everyStat((type,stat)=>withGear[type][stat]===withoutGear[type][stat])) return null;
  return {withGear,withoutGear};
}

export function profileTroopMatrix({report,stats,status}) {
  const variants=equipmentVariants(report,status);
  return {values:variants?.withGear??stats,variants,includesGear:Boolean(variants)||status==='Calculated from Report'};
}

export function renderTroopProfile(member,{esc,table,pill}) {
  const profile=troopProfile(member.troopReports);
  const {report,status,reports,conflicting}=profile;
  const {values,variants,includesGear}=profileTroopMatrix(profile);
  const bonusFormat=new Intl.NumberFormat('en-GB',{signDisplay:'exceptZero',maximumFractionDigits:4,useGrouping:false});
  const matrix=values=>table(['Troop',...troopStats.map(([,label])=>label)],troopTypes.map(([type,label])=>
    '<tr><th scope="row">'+label+'</th>'+troopStats.map(([stat])=>{
      const value=values?.[type]?.[stat];
      return '<td class="mono">'+(Number.isFinite(value)?bonusFormat.format(value)+'%':'—')+'</td>';
    }).join('')+'</tr>').join(''),'troop-stat-matrix');
  const setIncluded=checked=>matrix((checked?variants?.withGear:variants?.withoutGear)??values);
  const progress=member.troopProgress;
  const progressSection=progress&&Object.keys(progress).length?
    '<section class="troop-section"><h3>Troop Progress</h3><div class="power-chart-summary troop-progress">'+
      troopTypes.map(([type,label])=>{
        const entry=progress[type];
        return '<div><small>'+label+'</small><strong>'+
          (entry?'<span>T'+esc(entry.tier)+'</span>'+(forticladBadge(entry.forticlad)||'<span>FC'+esc(entry.forticlad)+'</span>'):'—')+'</strong></div>';
      }).join('')+'</div></section>':'';
  const details=reports.map(item=>
    '<details class="archive-item"><summary>'+esc(dateLabel(item.at))+' · '+esc(item.side)+'</summary>'+
      '<h4>Combat Stat Bonus</h4><p class="muted">May include active buffs.</p>'+matrix(item.statBonus)+
      (item.statBonusBeforeMulti?'<h4>Report Stats Before MULTI</h4><p class="muted">May include heroes, exclusive equipment, and robot bonuses.</p>'+
        matrix(item.statBonusBeforeMulti):'')+
      (item.rallyCandidate?.withGear?'<h4>Calculated from Report</h4><p class="muted">Hero, Exclusive Equipment and robot bonuses removed. Other rally bonuses may remain.</p>'+
        matrix(item.rallyCandidate.withGear)+
        (item.rallyCandidate.withoutGear?'<h4>Without Hero Equipment</h4>'+
          matrix(item.rallyCandidate.withoutGear):''):
        item.rallyCandidate?'<p class="muted">Report calculation unavailable. The bonus data is incomplete or unsupported.</p>':'')+
      '</details>').join('');
  return {html:'<div class="player-troops" data-troop-items><div class="player-troop-summary"><section class="panel troop-section"><div class="troop-meta"><p class="muted">'+
    (report?'Report · '+esc(dateLabel(report.at)):'No report imported')+'</p>'+
    pill(status,status==='Verified'?'good':'amber')+'</div><div data-troop-matrix>'+setIncluded(includesGear)+'</div>'+
    '<label class="troop-include"><input type="checkbox" data-troop-include'+(includesGear?' checked':'')+(variants?'':' disabled')+
    '> <span>'+labels.include+'</span></label></section>'+
    progressSection+'</div><div class="troop-equipment" data-troop-equipment aria-busy="true"><p role="status">'+labels.loading+'</p></div>'+
    '<section class="troop-item-section player-trove" data-troop-trove hidden></section>'+
    troopItemDialog+
    (details?'<section class="panel troop-section player-troop-reports"><h3>Report Details</h3>'+
      (conflicting?'<p class="muted">Calculated values differ across rally reports.</p>':'')+details+'</section>':'')+'</div>',
    setIncluded};
}

export const troopItemDialog='<dialog class="troop-item-dialog" aria-labelledby="troop-item-title"></dialog>';

export function createTroopItemTiles({attributes,manifest},esc) {
  const format=new Intl.NumberFormat('en',{maximumFractionDigits:2,signDisplay:'exceptZero'});
  const items=[];
  const image=(item,lazy=false)=>{
    const {src,fallback}=iconPaths(manifest,item?.iconKey);
    return '<img alt=""'+(lazy?' loading="lazy"':'')+' src="'+esc(src)+'"'+
      (src!==fallback?' data-fallback="'+esc(fallback)+'"':'')+'>';
  };
  const watchImages=container=>{
    for (const img of container.querySelectorAll('img[data-fallback]')) {
      const fallback=()=>{img.src=img.dataset.fallback;};
      img.addEventListener('error',fallback,{once:true});
      if (img.complete&&!img.naturalWidth) fallback();
    }
  };
  const tile=(field,source,slot,item)=>{
    const name=item?.name.en??source?.name??(source?.id!=null?'#'+source.id:labels.unmatched);
    const badges=[];
    if (item?.tier>0) badges.push(['tier','T'+item.tier]);
    if (field==='heroEquipment'&&source?.level!=null) badges.push(['enhance','+'+source.level]);
    if (field==='heroEquipment'&&source?.refineLevel!=null) badges.push(['reform','Lv.'+source.refineLevel]);
    if (item?.stars>0) badges.push(['stars','★'.repeat(item.stars)]);
    if (item?.roman) badges.push(['roman',item.roman]);
    if (!source) return '<div class="troop-item troop-item-empty" title="'+esc(labels.missing)+'" aria-label="'+esc(labels.missing)+'">'+image(null)+'</div>';
    const index=items.push({item,source,name,badges,slot})-1;
    const rarity=field==='heroEquipment'?gearRarities[item?.rarity-1]:
      field==='collection'?collectionRarities[item?.quality-1]:null;
    const rarityAttr=rarity?' data-item-rarity="'+rarity+'"':'';
    const label=[name,...badges.map(([,value])=>value),field==='tomes'&&slot!=null?labels.slot+' '+slot:null].filter(Boolean);
    return '<button type="button" class="troop-item'+(item?'':' troop-item-unmatched')+'" data-troop-item="'+index+
      '"'+rarityAttr+' aria-haspopup="dialog" aria-label="'+esc(label.join(' · '))+'">'+image(item,true)+
      badges.map(([kind,value])=>'<span class="troop-overlay '+kind+'">'+esc(value)+'</span>').join('')+'</button>';
  };
  function bind(root) {
    let trigger;
    watchImages(root);

    const detail=root.querySelector('.troop-item-dialog');
    detail.addEventListener('close',()=>trigger?.focus({preventScroll:true}));
    for (const button of root.querySelectorAll('[data-troop-item]')) {
      button.onclick=()=>{
        trigger=button;
        const {item,source,name,badges,slot}=items[Number(button.dataset.troopItem)];
        const rows=Object.entries(item?.attrsRaw??{}).map(([key,raw])=>{
          const attr=attributes[key];
          const percent=attr?.unit==='centiPercentagePoint';
          return [attr?.en??'#'+key,format.format(percent?raw/100:raw)+(percent?'%':'')];
        });
        for (const [key,value] of Object.entries(item?.flat??{})) rows.push([labels[key]??key,format.format(value)]);
        const development=[slot!=null?labels.slot+' '+slot:null,item?.qualityName?.en??item?.stage?.en,
          ...badges.map(([kind,value])=>kind==='reform'?'Reform '+value:value)].filter(Boolean).join(' · ');
        detail.innerHTML='<div class="dialog-head"><h3 id="troop-item-title">'+esc(name)+'</h3>'+
          '<button type="button" class="close" aria-label="'+labels.close+'" autofocus>×</button></div>'+
          '<div class="troop-detail-body">'+image(item)+'<p>'+esc(development)+'</p>'+
          '<h4>'+labels.bonuses+'</h4>'+
          (rows.length?'<dl>'+rows.map(([label,value])=>'<div><dt>'+esc(label)+'</dt><dd>'+esc(value)+'</dd></div>').join('')+'</dl>':'')+
          (source.ambiguous||!item||item.incomplete?'<p class="muted">'+(source.ambiguous?labels.ambiguous:labels.unmatched)+'</p>':rows.length?'':'<p>—</p>')+'</div>';
        detail.querySelector('button').onclick=()=>detail.close();
        watchImages(detail);
        detail.showModal();
      };
    }
  }
  return {tile,bind};
}

export function mountTroopItems(container,member,{esc},setIncluded) {
  const root=container.querySelector('[data-troop-items]');
  const equipment=root.querySelector('[data-troop-equipment]');
  const trove=root.querySelector('[data-troop-trove]');
  const include=container.querySelector('[data-troop-include]');
  const matrix=container.querySelector('[data-troop-matrix]');
  include.onchange=()=>{matrix.innerHTML=setIncluded(include.checked);};
  const {loadout}=troopProfile(member.troopReports);

  async function mount() {
    equipment.setAttribute('aria-busy','true');
    try {
      const data=await loadTroopCatalog();
      if (!root.isConnected) return;
      render(data);
    } catch {
      if (!root.isConnected) return;
      equipment.innerHTML='<p role="status">'+labels.loadError+'</p><button type="button" class="button light">'+labels.retry+'</button>';
      equipment.querySelector('button').onclick=mount;
    } finally {
      equipment.removeAttribute('aria-busy');
    }
  }

  function render(data) {
    const {catalog}=data;
    const tiles=createTroopItemTiles(data,esc);
    const tile=(field,source,slot)=>tiles.tile(field,source,slot,source?resolveTroopItem(catalog,field,source):null);
    const rows=Object.fromEntries(Object.entries(loadout).map(([field,entries])=>[field,entries.map(source=>{
      const entry=field==='heroEquipment'?null:catalog[field][source.id];
      const slot=field==='collection'?(entry?.slot??source.slot):(source.slot??entry?.slot);
      return {source,slot,type:source.type??entry?.type};
    })]));
    const slotTile=(field,entries,slot)=>{
      const matches=entries.filter(entry=>entry.slot===slot);
      const source=matches.length>1?{ambiguous:true}:matches[0]?.source;
      return tile(field,source,slot);
    };
    const grid=(field,entries,slots,columns)=>'<div class="troop-grid troop-grid-'+columns+'">'+
      slots.map(slot=>slotTile(field,entries,slot)).join('')+'</div>';
    const unmatched=(field,entries,min,max)=> {
      const invalid=entries.filter(entry=>!(entry.slot>=1&&entry.slot<=max&&
        (field==='collection'||(entry.type>=1&&entry.type<=min))));
      return invalid.length?'<div class="troop-grid troop-grid-3">'+
        invalid.map(({source,slot})=>tile(field,source,slot)).join('')+'</div>':'';
    };
    const collection=troopTypes.map(([,label])=>'<h5>'+label+'</h5>').join('')+
      [1,2].flatMap(row=>troopTypes.map((_,column)=>
        '<div class="troop-collection-slot">'+slotTile('collection',rows.collection,column*2+row)+'</div>')).join('');
    const tomes=troopTypes.map(([,label],i)=>'<section class="troop-tome-row"><h5>'+label+'</h5>'+
      grid('tomes',rows.tomes.filter(entry=>entry.type===i+1),[1,2,3,4,5,6],6)+'</section>').join('');
    equipment.innerHTML='<h3>'+labels.equipment+'</h3>'+
      '<section class="troop-item-section">'+troopTypes.map(([,label],i)=>'<h4>'+label+'</h4>'+
        grid('heroEquipment',rows.heroEquipment.filter(entry=>entry.type===i+1),[1,2,3,4],4)).join('')+
        unmatched('heroEquipment',rows.heroEquipment,3,4)+'</section>';
    trove.innerHTML='<h3>Warden’s Trove</h3><div class="troop-trove-grid">'+
      '<section><h4>'+labels.collection+'</h4><div class="troop-collection">'+collection+'</div>'+
        unmatched('collection',rows.collection,0,6)+'</section>'+
      '<section><h4>'+labels.tomes+'</h4><div class="troop-tomes">'+
        '<div class="troop-tomes-legend"><span>'+labels.attack+'</span><span>'+labels.defense+'</span></div>'+
        tomes+'</div>'+unmatched('tomes',rows.tomes,3,6)+'</section></div>';
    trove.hidden=false;
    tiles.bind(root);
  }
  void mount();
}

export function openTroopImport({getState,form,field,dialog,change,esc,fmt}) {
  let basis,preview;
  form('Import Troop Stats',
    field('JSON Export','<input type="file" name="json" accept=".json,application/json" required><small>GuildPlayerProfiles-v1</small>')+
    '<div data-troop-review aria-live="polite"></div>',async ()=>{
      if (!preview||basis!==getState()) throw new Error('Choose the JSON file again to refresh the preview.');
      if (!preview.changes.size&&!preview.progress.size) return false;
      return change(troopImportNote(preview),state=>applyTroopReportImport(state.members,preview),{
        trackRoster:false,kind:'player-stats',memberIds:troopImportMemberIds(preview),
      });
    },'Save Reports');
  const element=dialog.querySelector('form');
  const input=element.elements.json,save=element.querySelector('[type=submit]');
  const review=element.querySelector('[data-troop-review]'),feedback=element.querySelector('.feedback');
  save.disabled=true;
  input.onchange=async ()=>{
    preview=null;
    save.disabled=true;
    feedback.textContent='';
    review.innerHTML='';
    const file=input.files[0];
    if (!file) return;
    try {
      if (file.size>2*1024*1024) throw new Error('Choose a JSON file up to 2 MB.');
      const content=await file.text();
      if (input.files[0]!==file||!element.isConnected) return;
      basis=getState();
      preview=reviewTroopReportImport(content,basis.members);
      review.innerHTML='<p>'+fmt(preview.added)+' new reports · '+fmt(preview.updated)+
        ' updated reports · '+fmt(preview.progress.size)+' troop progress updates · '+fmt(preview.duplicates)+
        ' unchanged reports</p>'+
        (preview.unmatched.size?'<details class="archive-item" open><summary>Unmatched Report Leaders · '+fmt(preview.unmatched.size)+
          '</summary><p>These leaders’ reports will be skipped. Matched joiners can still receive troop progress updates.</p><ul>'+
          [...preview.unmatched].map(([id,total])=>'<li>'+esc(id)+' · '+fmt(total)+'</li>').join('')+'</ul></details>':'');
      save.disabled=!preview.changes.size&&!preview.progress.size;
    } catch (error) {
      if (input.files[0]===file) feedback.textContent=error.message;
    }
  };
}
