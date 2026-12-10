import {mergeTroopProgress,troopTypes} from './troop-reports.js?v=troop-report-limit';

export function createTroopsLevelView({getState,memberStatus,head,table,field,empty,esc}) {
  const minimum={tier:null,forticlad:null};

  function render(root) {
    const players=getState().members.filter(member=>memberStatus(member)!=='left')
      .map(member=>({member,progress:mergeTroopProgress(member.troopProgress)}))
      .sort((a,b)=>a.member.name.localeCompare(b.member.name,'en',{numeric:true}));
    const entries=players.flatMap(({progress})=>Object.values(progress));
    const filtersActive=()=>minimum.tier!==null||minimum.forticlad!==null;
    const select=(key,label,any,prefix,baseLevels)=>{
      const levels=[...new Set([...baseLevels,...entries.map(entry=>entry[key]),minimum[key]])]
        .filter(level=>level!==null).sort((a,b)=>a-b);
      return field(label,'<select data-troops-minimum="'+key+'"><option value="">'+any+'</option>'+
        levels.map(level=>'<option value="'+level+'"'+(minimum[key]===level?' selected':'')+'>'+
          prefix+level+' and above</option>').join('')+'</select>');
    };

    root.innerHTML=head('Troops Level','Highest recorded Tier and Forticlad level for each troop class.')+
      '<section class="panel"><div class="troops-level-filters">'+
      select('tier','Minimum Tier','Any Tier','T',Array.from({length:10},(_,i)=>i+1))+
      select('forticlad','Minimum FC','Any FC','FC',Array.from({length:10},(_,i)=>i))+
      '</div><div data-troops-level-results></div></section>';

    const results=root.querySelector('[data-troops-level-results]');
    const renderRows=()=>{
      const rows=players.flatMap(({member,progress})=>{
        const troops=troopTypes.map(([type])=>progress[type]).map(entry=>
          entry&&entry.tier>=(minimum.tier??0)&&entry.forticlad>=(minimum.forticlad??0)?entry:null);
        if (filtersActive()&&!troops.some(Boolean)) return [];
        const name=Object.keys(progress).length?'<button type="button" class="table-action" data-action="power-player-stats:'+
          esc(member.id)+'">'+esc(member.name)+'</button>':esc(member.name);
        return ['<tr><th scope="row">'+name+'</th>'+troops.map(entry=>'<td>'+
          (entry?'T'+entry.tier+' · FC'+entry.forticlad:'—')+'</td>').join('')+'</tr>'];
      });
      results.innerHTML=rows.length?table(['Player','Shield','Bomber','Shooter'],rows.join(''),'troops-level-table'):
        filtersActive()?empty('No matching troop levels','Lower either minimum to see more results.'):
          empty('No guild members','Current guild members will appear here after import.');
    };
    for (const control of root.querySelectorAll('[data-troops-minimum]')) {
      control.onchange=()=>{
        minimum[control.dataset.troopsMinimum]=control.value===''?null:Number(control.value);
        renderRows();
      };
    }
    renderRows();
  }

  return {render};
}
