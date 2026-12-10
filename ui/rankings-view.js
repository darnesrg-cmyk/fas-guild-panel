import {troopProfile,troopStats,troopTypes} from './troop-reports.js?v=troop-report-limit';
import {createTroopItemTiles,profileTroopMatrix,troopItemDialog} from './troop-view-rows.js?v=troop-report-limit';
import {loadTroopCatalog,resolveTroopItem} from './troop-items.js?v=troop-tiles';

export const rankingPages={
  'troop-stats':'Troop Stats',
  equipment:'Hero Equipment',
  collection:'Warden’s Trove Collection',
  tomes:'Tomes'
};

const numberFormat=new Intl.NumberFormat('en-GB',{maximumFractionDigits:4});
const collectionSlots=['Knuckles','Helmet','Frag Grenade','HE Grenade','Short Gun','Long Gun'];
const equipmentSlots=['Gloves','Headgear','Outerwear','Boots'];
const tomeSlots=['ATK 1','ATK 2','ATK 3','DEF 1','DEF 2','DEF 3'];
const gearField={equipment:'heroEquipment',collection:'collection',tomes:'tomes'};
const groupColumns=labels=>troopTypes.map(([,group],i)=>({
  group,
  columns:labels(i).map(([key,label])=>({key,label}))
}));
const statGroups=[
  ...troopTypes.map(([type,group])=>({
    group,
    columns:troopStats.map(([stat,label])=>({key:type+'-'+stat,label}))
  })),
  {group:null,columns:[{key:'average',label:'Average Bonus'}]}
];
const groupsByPage={
  'troop-stats':statGroups,
  equipment:groupColumns(i=>equipmentSlots.map((label,j)=>[(i+1)+'-'+(j+1),label])),
  collection:groupColumns(i=>collectionSlots.slice(i*2,i*2+2).map((label,j)=>[String(i*2+j+1),label])),
  tomes:groupColumns(i=>tomeSlots.map((label,j)=>[(i+1)+'-'+(j+1),label]))
};

function statCells(profile) {
  const {values}=profileTroopMatrix(profile);
  const fields=troopTypes.flatMap(([type])=>troopStats.map(([stat])=>[type+'-'+stat,values?.[type]?.[stat]]));
  const cells=new Map(fields.filter(([,value])=>Number.isFinite(value)).map(([key,value])=>
    [key,{order:[value],text:numberFormat.format(value)+'%'}]));
  if (cells.size===fields.length) {
    const average=fields.reduce((total,[,value])=>total+value,0)/fields.length;
    cells.set('average',{order:[average],text:numberFormat.format(average)+'%'});
  }
  return cells;
}

function itemCells(page,loadout,catalog) {
  const field=gearField[page];
  const slots=new Map();
  for (const source of loadout[field]) {
    const entry=field==='heroEquipment'?null:catalog[field][source.id];
    const slot=field==='collection'?(entry?.slot??source.slot):(source.slot??entry?.slot);
    const type=source.type??entry?.type;
    const key=field==='collection'?String(slot):type+'-'+slot;
    if (slots.has(key)) {
      slots.set(key,null);
      continue;
    }
    const item=resolveTroopItem(catalog,field,source);
    if (!item) {
      slots.set(key,null);
      continue;
    }
    const order=page==='equipment'?
      [item.rarity,item.tier,item.enhancement??-1,item.reformLevel??-1]:[item.level];
    slots.set(key,{order,item,source,slot});
  }
  return new Map(groupsByPage[page].flatMap(({columns})=>columns)
    .filter(({key})=>slots.get(key)).map(({key})=>[key,slots.get(key)]));
}

function compareRows(a,b,{key,direction}) {
  const byName=a.name.localeCompare(b.name,'en',{numeric:true});
  if (key==='player') return direction*byName;
  const left=a.cells.get(key)?.order,right=b.cells.get(key)?.order;
  if (!left||!right) return Number(!left)-Number(!right)||byName;
  for (let i=0;i<left.length;i++) {
    const difference=left[i]-right[i];
    if (difference) return direction*difference;
  }
  return byName;
}

export function createRankingsView({getState,memberStatus,esc,empty,navigate}) {
  const sorts=new Map();
  let catalogData;

  function renderTable(container,page,rows,sort) {
    if (!rows.length) {
      container.innerHTML=empty('No ranking data','Matching reports for current guild members will appear here after import.');
      return;
    }
    const field=gearField[page];
    const tiles=field?createTroopItemTiles(catalogData,esc):null;
    const groups=groupsByPage[page];
    const columns=groups.flatMap(group=>group.columns);
    const header=({key,label},rowspan=false)=>{
      const active=key===sort.key;
      const direction=sort.direction===1?'ascending':'descending';
      return '<th scope="col"'+(rowspan?' rowspan="2"':'')+(active?' aria-sort="'+direction+'"':'')+
        (key==='player'?' class="ranking-player"':'')+'><button type="button" data-ranking-sort="'+key+'">'+label+
        ' <span aria-hidden="true">'+(active?(sort.direction===1?'↑':'↓'):'↕')+'</span></button></th>';
    };
    const headings='<tr>'+header({key:'player',label:'Player'},true)+groups.map(({group,columns})=>
      group?'<th scope="colgroup" colspan="'+columns.length+'">'+group+'</th>':header(columns[0],true)).join('')+
      '</tr><tr>'+groups.filter(({group})=>group).flatMap(({columns})=>columns.map(col=>header(col))).join('')+'</tr>';
    const body=rows.toSorted((a,b)=>compareRows(a,b,sort)).map(row=>
      '<tr><th scope="row" class="ranking-player"><button type="button" class="table-action" data-action="power-player-stats:'+
      esc(row.id)+'">'+esc(row.name)+'</button>'+(row.status?'<small>'+esc(row.status)+'</small>':'')+'</th>'+
      columns.map(({key})=>{
        const cell=row.cells.get(key);
        if (tiles) {
          return '<td class="ranking-item-cell">'+(cell?tiles.tile(field,cell.source,cell.slot,cell.item):'—')+'</td>';
        }
        return '<td'+(key==='average'?' class="ranking-average"':'')+'>'+(cell?esc(cell.text):'—')+'</td>';
      }).join('')+'</tr>').join('');
    container.innerHTML='<div class="table-wrap ranking-scroll" tabindex="0" role="region" aria-label="'+
      esc(rankingPages[page])+' ranking table"><table class="ranking-table"><colgroup span="1"></colgroup>'+
      groups.map(({columns})=>'<colgroup span="'+columns.length+'"></colgroup>').join('')+
      '<thead>'+headings+'</thead><tbody>'+body+'</tbody></table></div>'+(tiles?troopItemDialog:'');
    tiles?.bind(container);

    container.querySelectorAll('[data-ranking-sort]').forEach(button=>{
      button.onclick=()=>{
        const key=button.dataset.rankingSort;
        const scroll=container.querySelector('.ranking-scroll').scrollLeft;
        sort.direction=sort.key===key?-sort.direction:key==='player'?1:-1;
        sort.key=key;
        renderTable(container,page,rows,sort);
        container.querySelector('.ranking-scroll').scrollLeft=scroll;
        container.querySelector('[data-ranking-sort="'+key+'"]').focus({preventScroll:true});
      };
    });
  }

  function render(root,page) {
    const stats=page==='troop-stats';
    const sort=sorts.get(page)??{key:stats?'average':'player',direction:stats?-1:1};
    sorts.set(page,sort);
    root.innerHTML='<div class="head"><h1>Rankings</h1></div><nav class="ranking-tabs" aria-label="Ranking categories">'+
      Object.entries(rankingPages).map(([route,label])=>'<button type="button" class="button light" data-ranking-page="'+route+'"'+
        (page===route?' aria-current="page"':'')+'>'+label+'</button>').join('')+
      '</nav><section class="panel ranking-panel" aria-label="'+esc(rankingPages[page])+'">'+
      '<p class="ranking-note" data-ranking-coverage role="status" hidden></p>'+
      (stats?'<p class="muted ranking-note">Average Bonus is shown when all 12 troop bonuses are available.</p>':'')+
      '<div data-ranking-results></div></section>';
    root.querySelectorAll('[data-ranking-page]').forEach(button=>{
      button.onclick=()=>{
        if (button.dataset.rankingPage===page) return;
        navigate('rankings/'+button.dataset.rankingPage);
        root.querySelector('.ranking-tabs [aria-current="page"]')?.focus({preventScroll:true});
      };
    });
    const target=root.querySelector('[data-ranking-results]');
    const coverage=root.querySelector('[data-ranking-coverage]');
    const columnCount=groupsByPage[page].reduce((count,group)=>count+group.columns.length,0);
    const show=()=>{
      let active=0, complete=0;
      const rows=getState().members.flatMap(member=>{
        const status=memberStatus(member);
        if (status==='left') return [];
        const profile=troopProfile(member.troopReports);
        const cells=stats?statCells(profile):itemCells(page,profile.loadout,catalogData.catalog);
        if (status==='active') {
          active++;
          if (cells.size===columnCount&&(stats||[...cells.values()].every(cell=>!cell.item.incomplete))) complete++;
        }
        return cells.size?[{id:member.id,name:member.name,status:stats?profile.status:null,cells}]:[];
      });
      coverage.innerHTML='<strong>'+complete+' / '+active+'</strong> active players with complete data';
      coverage.hidden=false;
      renderTable(target,page,rows,sort);
    };
    const load=async ()=>{
      target.innerHTML='<p class="muted" role="status">Loading item catalog…</p>';
      try {
        catalogData=await loadTroopCatalog();
      } catch {
        if (!target.isConnected) return;
        target.innerHTML='<p role="status">Could not load the item catalog.</p><button type="button" class="button light">Retry</button>';
        target.querySelector('button').onclick=load;
        return;
      }
      if (target.isConnected) show();
    };
    if (stats||catalogData) show();
    else void load();
  }

  return {render};
}
