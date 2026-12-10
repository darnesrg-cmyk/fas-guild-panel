import {cageActivity} from './cage.js?v=update-log';
import {lookupPower, powerDays} from './power.js?v=fc-zero37';
import {troopProfile, troopStats, troopTypes} from './troop-reports.js?v=troop-report-limit';
import {profileTroopMatrix} from './troop-view-rows.js?v=troop-report-limit';

const number = new Intl.NumberFormat('en-GB', {maximumFractionDigits: 2});
const signed = new Intl.NumberFormat('en-GB', {maximumFractionDigits: 2, signDisplay: 'exceptZero'});
const date = new Intl.DateTimeFormat('en-GB', {dateStyle: 'medium', timeZone: 'Europe/Warsaw'});
const formatDate = value => Number.isFinite(Date.parse(value)) ? date.format(new Date(value)) : '';
const formatted = (value, unit='') => Number.isFinite(value) ? number.format(value)+unit : '—';

export function createCompareView({getState, esc, head}) {
  const selected=['',''];

  function comparison(state, players) {
    const power=players.map(()=>null);
    for (const day of powerDays(state).reverse()) {
      const measurements=lookupPower(state,day);
      players.forEach(({id},index)=>{
        const value=measurements.get(id);
        if (!power[index]&&Number.isFinite(value)) power[index]={day,value};
      });
      if (power.every(Boolean)) break;
    }
    const profiles=players.map(player=>troopProfile(player.troopReports));
    const matrices=profiles.map(profileTroopMatrix);
    const activity=cageActivity(state).rows;
    const cage=players.map(({id})=>activity.find(row=>row.member.id===id));
    const row=(label, cells, difference=null, suffix='')=>{
      const delta=Number.isFinite(difference) ? signed.format(difference) : null;
      return '<tr><th scope="row">'+esc(label)+'</th>'+
        cells.map(({value,detail})=>'<td>'+esc(value)+
          (detail?'<small>'+esc(detail)+'</small>':'')+'</td>').join('')+
        '<td class="compare-delta'+(delta&&delta!=='0'?' compare-delta-value':'')+'">'+
        (delta===null?'—':esc(delta+suffix))+'</td></tr>';
    };
    const texts=(label,values)=>row(label,values.map(value=>({value:value||'—'})));
    const numeric=(label,values,{unit='',detail=[],compare=true,suffix=''}={})=>{
      const delta=compare&&values.every(Number.isFinite) ? values[0]-values[1] : null;
      const diff=delta===null ? null : Number(delta.toFixed(2));
      return row(label,values.map((value,i)=>({value:formatted(value,unit),detail:detail[i]})),diff,suffix);
    };
    const section=(title,rows)=>'<section class="panel compare-section"><h2>'+esc(title)+'</h2>'+
      '<table aria-label="'+esc(title)+'"><colgroup><col><col><col><col></colgroup><thead><tr>'+
      '<th scope="col">Metric</th>'+players.map(player=>'<th scope="col">'+esc(player.name)+'</th>').join('')+
      '<th scope="col"><abbr title="First player minus second player">Δ</abbr></th></tr></thead>'+
      '<tbody>'+rows.join('')+'</tbody></table></section>';
    return section('Overview',[
      texts('Guild rank',players.map(player=>player.rank)),
      texts('Forticlad',players.map(player=>Number.isInteger(player.forticlad)?'FC '+player.forticlad:null)),
      numeric('Power',power.map(item=>item?.value),{
        detail:power.map(item=>formatDate(item?.day)),compare:power[0]?.day===power[1]?.day
      })
    ])+section('Troop progress',troopTypes.map(([type,name])=>texts(name,players.map(player=>{
      const troop=player.troopProgress?.[type];
      return troop?'T'+troop.tier+' · FC '+troop.forticlad:null;
    }))))+section('Troop bonuses',[
      row('Report',profiles.map(({report,status,conflicting},i)=>({
        value:report?formatDate(report.at)||'Date unavailable':'No report',
        detail:report?(conflicting?'Conflicting reports':status)+(matrices[i].includesGear?' · With gear':''):''
      }))),
      ...troopTypes.flatMap(([type,name])=>troopStats.map(([stat,label])=>numeric(
        name+' '+label,matrices.map(({values})=>values?.[type]?.[stat]),{unit:'%',suffix:' pp'}
      )))
    ])+section('Cage history',[
      texts('Recorded rounds',cage.map(item=>item.eligible ? item.attended+' / '+item.eligible : null)),
      numeric('Average damage per result',cage.map(item=>item.average)),
      numeric('Best damage',cage.map(item=>item.highest?.damage)),
    ]);
  }

  return {render(root) {
    const state=getState();
    const roster=state.members.filter(member=>!member.leftGuild)
      .sort((a,b)=>a.name.localeCompare(b.name,'en',{sensitivity:'base'}));
    const byId=new Map(roster.map(player=>[player.id,player]));
    for (const [index,id] of selected.entries()) if (!byId.has(id)) selected[index]='';
    root.innerHTML=head('Compare','Compare two guild members side by side.')+
      '<section class="panel compare-controls" aria-label="Choose players">'+
      ['First player','Second player'].map(label=>'<label class="field"><span>'+label+'</span>'+
        '<select data-compare-player></select></label>').join('')+
      '<button class="button light" type="button" data-compare-swap>Swap players</button>'+
      '</section><div class="compare-results" data-compare-results></div>';
    const selects=[...root.querySelectorAll('[data-compare-player]')];
    const swap=root.querySelector('[data-compare-swap]');
    const results=root.querySelector('[data-compare-results]');

    function refresh() {
      selects.forEach((select,index)=>{
        select.innerHTML='<option value="">Select a player</option>'+roster.map(player=>
          '<option value="'+esc(player.id)+'"'+(selected[1-index]===player.id?' disabled':'')+'>'+
          esc(player.name)+'</option>').join('');
        select.value=selected[index];
      });
      swap.disabled=!selected.every(Boolean);
      results.innerHTML=swap.disabled?'<p class="panel muted" role="status">'+
        (roster.length<2?'At least two current guild members are needed.':'Select two different players to see their stats.')+
        '</p>':comparison(state,selected.map(id=>byId.get(id)));
    }

    selects.forEach((select,index)=>select.addEventListener('change',()=>{
      if (select.value!==selected[1-index]) selected[index]=select.value;
      refresh();
    }));
    swap.addEventListener('click',()=>{selected.reverse(); refresh();});
    refresh();
  }};
}
