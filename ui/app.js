import {apiOrigin, editor, editorEnabled} from './panel-config.js';
import {createCompareView} from './compare-view.js?v=compare';
import {createTroopsLevelView} from './troops-level.js';
import {createRankingsView, rankingPages} from './rankings-view.js?v=ranking-coverage';
import {scanPower, normalizeScannedNames, reviewPower, localDay} from './power.js?v=fc-zero37';
import {cageMember, createCageView} from './cage.js?v=update-log';
import {createPowerView} from './power-view-troop-rows.js?v=collection-square';
import {hasPlayerStats} from './troop-reports.js?v=troop-report-limit';
import {openTroopImport} from './troop-view.js?v=troop-report-limit';
import {initial, key, memberStatus, syncGuildMembership, latestCompletePowerReport, sum, isForticlad, forticladBadge, recordRosterChanges, deleteMember, mergeMembers} from './model-fc-emblem.js?v=roster-endpoint';
import {parseMembers, screenshots, sheet} from './imports.js?v=fc-zero37';
import {openGuildSnapshotImport} from './guild-snapshot-view.js?v=roster-endpoint';

const $ = (s, root=document) => root.querySelector(s);
const screen = $('#screen'), dialog = $('#dialog');
const stateUrl = editor ? '/api/admin/state' : apiOrigin+'/api/state';
if (!editor && editorEnabled && apiOrigin) {
  const link=$('#editor-link');
  link.href=apiOrigin+'/editor/';
  link.hidden=false;
}

const icons = {
  home:'M3 10 12 3l9 7v10h-6v-6H9v6H3z', people:'M16 21v-2c0-3-3-4-6-4s-6 1-6 4v2m16 0v-2c0-2-1-3-3-4M14 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0zm3-4a4 4 0 0 1 0 8',
  compare:'M6 4v16m6-13v13m6-16v16M3 20h18', rankings:'M4 20h16M6 17v-5h3v5m2 0V8h3v9m2 0V4h3v13',
  troops:'M12 3 4 7v5c0 4 4 7 8 9 4-2 8-5 8-9V7zm-3 9 2 2 4-4',
  events:'M4 5h16v16H4zM4 10h16M8 3v4m8-4v4m-8 8h2m4 0h2',
  history:'M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v6l4 2', upload:'M12 16V3m-4 4 4-4 4 4M4 15v5h16v-5', check:'m5 12 4 4L19 6', plus:'M12 5v14M5 12h14', arrow:'M4 12h15m-6-6 6 6-6 6', bolt:'m13 2-8 12h6l-1 8 9-12h-6z', edit:'m4 16 12-12 4 4L8 20H4zm9-9 4 4', clipboard:'M8 5H5v16h14V5h-3M8 3h8v5H8z'
};
const ico = name => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+icons[name]+'"/></svg>';
document.querySelectorAll('[data-icon]').forEach(el => {el.innerHTML=ico(el.dataset.icon);});
const esc = v => String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const nf = new Intl.NumberFormat('en-GB');
const fmt = n => nf.format(n);
const compactPower = new Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:2});
const updateDate = new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'medium',timeZone:'Europe/Warsaw'});
const updateLabels = {
  'roster-import':'Guild roster JSON import',
  'roster-power-history':'Historical power import',
  'member-import':'Member list import',
  'player-stats':'Player Stats import',
  'power-import':'Power measurements import',
  'cage-import':'Cage results import',
  'cage-edit':'Cage session update',
  'members-edit':'Member profile update',
  'guild-update':'Dashboard update'
};
const reportDate = new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeZone:'UTC'});
const labels = {power:'Power',home:'Overview',members:'Members','troops-level':'Troops Level',cage:'Cage',rankings:'Rankings',compare:'Compare',updates:'Update Log'};
const button = (action,label,icon='',cls='') => '<button class="button '+cls+'" data-action="'+action+'">'+(icon?ico(icon):'')+label+'</button>';
const pill = (label,cls='') => '<span class="pill '+cls+'">'+label+'</span>';
const empty = (title, copy, cta='') => '<div class="empty"><strong>'+title+'</strong><p>'+copy+'</p>'+cta+'</div>';
const head = (title, desc, actions='') => '<div class="head"><div><h1>'+title+'</h1><p class="muted">'+desc+'</p></div><div class="actions">'+actions+'</div></div>';
const table = (headers,body,tableClass='') => '<div class="table-wrap"><table class="'+tableClass+'"><thead><tr>'+headers.map(x=>'<th scope="col">'+x+'</th>').join('')+'</tr></thead><tbody>'+body+'</tbody></table></div>';
let state, canEdit=false, revision=0, tab='home', profile=null, listingRoute='home', busy=false, toastTimer;
const memberFilter = {q:'',status:'all',fc:'all',sort:'name',dir:1};

function toast(message) {
  $('#toast').textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(()=>{$('#toast').textContent='';},4300);
}
async function load() {
  try {
    const response = await fetch(stateUrl);
    if (!response.ok) throw new Error();
    const data = await response.json();
    if (data.revision<revision) return;
    state = data.state ?? initial();
    canEdit = data.canEdit===true;
    syncGuildMembership(state);
    revision = data.revision;
    $('#connection').textContent='Online';
    readRoute();
  } catch {
    $('#connection').textContent='Offline';
    screen.innerHTML='<section class="panel">'+empty('Dashboard temporarily unavailable','Try reconnecting to online storage.',button('reload','Try Again'))+'</section>';
  }
}
async function change(note, mutate, {trackRoster=true,kind='members-edit',memberIds}={}) {
  if (busy||!canEdit) return false;
  busy=true;
  $('#connection').textContent='Saving…';
  try {
    const next=structuredClone(state);
    mutate(next);
    const at=new Date().toISOString();
    if (trackRoster) recordRosterChanges(state,next,at);
    const previousHistory=next.history??[];
    delete next.history;
    const response=await fetch(stateUrl,{method:'PUT',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({revision,state:next,update:{kind,note,memberIds}})});
    if (response.status===409) {
      await load();
      throw new Error('Another tab updated the data. The dashboard has refreshed. Review the changes and try again.');
    }
    if (!response.ok) throw new Error('Unable to save. Try again.');
    const saved=await response.json();
    revision=saved.revision;
    next.history=[saved.entry??{at,note,kind,source:'manual'},...previousHistory];
    state=next;
    render();
    toast(note);
    return true;
  } catch(e) {toast(e.message); return false;}
  finally {busy=false; $('#connection').textContent='Online';}
}

function readRoute({focus=false}={}) {
  const route=location.hash.slice(1);
  const match=route.match(/^(members|power|troops-level|cage|rankings(?:\/(?:troop-stats|equipment|collection|tomes))?)\/player\/([^/]+)\/(overview|troops|history)$/);
  const parts=(match?.[1]??route).split('/');
  const base=match?.[1]??route;
  tab=parts[0]==='rankings'?'rankings':Object.hasOwn(labels,base)?base:'home';
  const rankingPage=Object.hasOwn(rankingPages,parts[1])?parts[1]:'troop-stats';
  listingRoute=tab==='rankings'?'rankings/'+rankingPage:tab;
  let member;
  if (match) {
    try { member=state.members.find(entry=>entry.id===decodeURIComponent(match[2])); }
    catch { /* Invalid player URLs open the originating list. */ }
  }
  profile=member?{id:member.id,view:match[3]}:null;
  $('#crumb').textContent=labels[tab]+(tab==='rankings'?' / '+rankingPages[rankingPage]:'')+(member?' / '+member.name:'');
  document.querySelectorAll('[data-tab]').forEach(el=>el.dataset.tab===tab?el.setAttribute('aria-current','page'):el.removeAttribute('aria-current'));
  render();
  if (focus&&profile) $('#player-profile-title',screen)?.focus({preventScroll:true});
}

function navigate(next) {
  const hash='#'+next;
  if (location.hash!==hash) history.pushState(null,'',hash);
  if (state) readRoute();
  if (next==='updates'&&!busy) void load();
  window.scrollTo(0,0);
}

function profileHash(id,view) {
  return '#'+listingRoute+'/player/'+encodeURIComponent(id)+'/'+view;
}

function openProfile(id,view,trigger) {
  if (!state.members.some(member=>member.id===id)) return;
  history.replaceState({profileReturn:{scroll:window.scrollY,action:trigger}},'','#'+listingRoute);
  history.pushState({openedProfile:true},'',profileHash(id,view));
  readRoute({focus:true});
  window.scrollTo(0,0);
}

function changeProfileView(view) {
  if (!profile||profile.view===view) return;
  history.replaceState(history.state,'',profileHash(profile.id,view));
  readRoute();
  $('.profile-tabs [aria-pressed=true]',screen)?.focus({preventScroll:true});
}

function leaveProfile() {
  if (history.state?.openedProfile) {
    history.back();
    return;
  }
  history.replaceState(null,'','#'+listingRoute);
  readRoute();
  window.scrollTo(0,0);
}

window.addEventListener('hashchange',()=>{
  if (!state) return;
  readRoute({focus:true});
  const restore=!profile&&history.state?.profileReturn;
  window.scrollTo(0,restore?.scroll??0);
  if (restore) {
    [...screen.querySelectorAll('[data-action]')].find(el=>el.dataset.action===restore.action)?.focus({preventScroll:true});
  }
});

function render() {
  if (!state) return;
  if (profile) {
    powerView.renderPlayer(screen,profile.id,profile.view,labels[tab]);
    return;
  }
  if (tab==='troops-level') {
    troopsLevelView.render(screen);
    return;
  }
  if (tab==='compare') {
    compareView.render(screen);
    return;
  }
  if (tab==='rankings') {
    rankingsView.render(screen,listingRoute.split('/')[1]);
    return;
  }
  screen.innerHTML = ({power:powerView.render,home,members,cage:cageView.render,updates:updateLog})[tab]();
}
function updateLog() {
  const entries=(state.history??[]).slice().sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
  const rows=entries.map(({at,kind,source,note,players})=>
    '<tr><td class="update-log-time"><time datetime="'+esc(at)+'">'+esc(updateDate.format(new Date(at)))+'</time></td>'+
    '<td><strong>'+esc(updateLabels[kind]??updateLabels['guild-update'])+'</strong>'+
    (players?.length?'<div class="update-log-detail">'+esc(players.join(', '))+'</div>':'')+
    (canEdit&&note?'<div class="muted update-log-detail">'+esc(note)+'</div>':'')+'</td>'+
    '<td>'+pill(source==='automatic'?'Automatic':'Manual',source==='automatic'?'good':'')+'</td></tr>');
  return head('Update Log','Times shown in Europe/Warsaw.',button('reload','Refresh','','light'))+
    '<section class="panel">'+(rows.length?table(['Updated At','Update','Source'],rows.join(''),'update-log-table'):
      empty('No updates yet','Saved changes will appear here.'))+'</section>';
}

function home() {
  const report=latestCompletePowerReport(state);
  const power=report?sum([...report.measurements.values()]):null;
  const powerCard='<section class="metric guild-power"><div>'+
    '<h2>Total Guild Power</h2><strong class="number"'+(power===null?'':' title="'+fmt(power)+'"')+'>'+
    (power===null?'—':compactPower.format(power))+'</strong><small>'+
    (report?reportDate.format(new Date(report.day))+' · '+report.measurements.size+' members':'No complete power report yet')+
    '</small></div></section>';
  const counts={active:0,inactive:0,farm:0,left:0};
  for(const member of state.members) counts[memberStatus(member)]++;
  const cards=[
    ['check',counts.active,'Active','active'],
    ['people',counts.inactive,'Inactive','inactive'],
    ['people',counts.farm,'Farm Accounts','farm'],
    ['history',counts.left,'Left the Guild','left']
  ];
  return '<div class="guild-banner"><img src="./fas-banner.webp" alt="FAS · Family and Strength · Server 312"><div class="guild-banner-mobile"><span class="guild-banner-shield" aria-hidden="true"></span><div><strong>FAS</strong><span>Family and Strength</span><small>Server 312</small></div></div></div>'+head('Guild Dashboard','Track member power, manage the roster, and review Cage sessions.',
    button('go-power','Power','bolt','light')+button('go-members','Members','people','light')+button('go-cage','Cage','events','light'))+
    powerCard+'<section class="metrics guild-status" aria-label="Guild status">'+cards.map(([icon,n,label,status])=>
      '<div class="metric '+status+'"><span class="tile-icon">'+ico(icon)+'</span><div class="label">'+label+'</div><strong class="number">'+fmt(n)+'</strong></div>').join('')+'</section>'+forticladOverview(state.members);
}

const forticladGroup = member => isForticlad(member.forticlad)||member.forticlad===0?member.forticlad:10;
const forticladLabel = level => level===0?'FC 0':level===10?'FC Not Recorded':'FC '+level;
const forticladGroups = [0,1,2,3,4,5,6,7,8,9,10];
const forticladSelect = (name,value,blank) => '<select name="'+name+'"><option value="">'+blank+'</option>'+
  forticladGroups.filter(level=>level!==10).map(level=>'<option value="'+level+'"'+
    (value!=null&&String(value)===String(level)?' selected':'')+'>'+forticladLabel(level)+'</option>').join('')+'</select>';

function forticladOverview(members) {
  const counts = Array(11).fill(0);
  for (const member of members) {
    if (memberStatus(member)!=='left') counts[forticladGroup(member)]++;
  }
  const total = sum(counts);
  const colors = ['#757784','#d0a451','#e67e66','#82ab68','#64b6aa','#7ea9e9','#a68ce6','#e282af','#edd079','#9ebce0','#a29b9b'];
  const percent = new Intl.NumberFormat('en',{style:'percent',maximumFractionDigits:1});
  const pointOnEdge = count => {
    const angle = 2*Math.PI*(count%total)/total;
    return (50+50*Math.sin(angle))+' '+(50-50*Math.cos(angle));
  };
  let start=0;
  const segments=[], legend=[];
  for (const level of forticladGroups) {
    const count=counts[level];
    if (!count) continue;
    const end=start+count;
    const color=colors[level];
    const label = forticladLabel(level);
    const details = fmt(count)+' · '+percent.format(count/total);
    const fullCircle=count===total;
    const tag=fullCircle?'circle':'path';
    const geometry=fullCircle?'cx="50" cy="50" r="50"':
      'd="M 50 50 L '+pointOnEdge(start)+' A 50 50 0 '+(count>total/2?1:0)+' 1 '+pointOnEdge(end)+' Z"';
    segments.push('<'+tag+' '+geometry+' fill="'+color+'" data-action="filter-fc:'+level+
      '"><title>'+label+' · '+details+'</title></'+tag+'>');
    legend.push('<li><button type="button" data-action="filter-fc:'+level+'"><i aria-hidden="true" style="--fc-color:'+color+
      '"></i><span>'+label+'</span><small>'+details+'</small></button></li>');
    start=end;
  }
  return '<section class="panel"><div class="panel-head"><h2>Forticlad Distribution</h2><small>'+
    fmt(total)+' current members</small></div>'+
    (total?'<div class="fc-chart"><svg class="fc-pie" viewBox="0 0 100 100" aria-hidden="true">'+segments.join('')+'</svg><ul aria-label="Filter members by Forticlad level">'+legend.join('')+'</ul></div>':
      '<p class="muted">No current members to show.</p>')+'</section>';
}

function toolbar(statuses, placeholder='Search by player name…') {
  const f=memberFilter;
  return '<div class="toolbar"><input type="search" aria-label="Search" placeholder="'+placeholder+'" value="'+esc(f.q)+'" data-filter="q">'+
    '<select aria-label="Filter" data-filter="status">'+statuses.map(([value,label])=>'<option value="'+value+'"'+(value===f.status?' selected':'')+'>'+label+'</option>').join('')+'</select>'+
    '<select aria-label="Forticlad level" data-filter="fc"><option value="all">All FC levels</option>'+
    forticladGroups.map(level=>'<option value="'+level+'"'+(String(level)===f.fc?' selected':'')+'>'+forticladLabel(level)+'</option>').join('')+'</select></div>';
}
function sorted(rows, fields) {
  const {q,sort,dir}=memberFilter;
  const field=fields[sort] ?? fields.name;
  return rows.filter(r=>key(fields.name(r)).includes(key(q))).sort((a,b)=>{
    const x=field(a),y=field(b);
    return dir*(typeof x==='number'?x-y:String(x).localeCompare(y,'pl',{numeric:true})) || fields.name(a).localeCompare(fields.name(b),'pl');
  });
}
function th(field, label) {
  const f=memberFilter;
  return '<button data-sort="'+field+'">'+label+(f.sort===field?(f.dir===1?' ↑':' ↓'):' ↕')+'</button>';
}
const statuses = [['all','All'],['current','Current Members'],['active','Active'],['inactive','Inactive'],['farm','Farm Account'],['left','Left the Guild']];
const statusLabels = {active:'Active',inactive:'Inactive',farm:'Farm Account',left:'Left the Guild'};
const statusPill = m => {
  const status=memberStatus(m);
  return pill(statusLabels[status],status==='active'?'good':status==='farm'?'amber':'');
};
function members() {
  const f=memberFilter;
  const rows=sorted(state.members.filter(member=>{
    const status=memberStatus(member);
    const matchesStatus=f.status==='all'||f.status===status||(f.status==='current'&&status!=='left');
    return matchesStatus&&(f.fc==='all'||(status!=='left'&&String(forticladGroup(member))===f.fc));
  }),{
    name:m=>m.name, playerId:m=>String(m.playerId??''), rank:m=>m.rank, status:m=>statusLabels[memberStatus(m)]
  });
  return head('Members','Manage the guild roster, ranks, and member status.',
    canEdit?button('import-guild-json','Import JSON','upload')+button('import-troop-stats','Import Troop Stats','upload','light')+button('import-members','Import Screenshots','upload','light')+
      button('new-member','Add Member','plus','light'):'')+
    '<section class="panel"><div class="panel-head"><h2>Member List</h2>'+pill(state.members.filter(m=>memberStatus(m)==='active').length+' active · '+state.members.length+' total','good')+'</div>'+
    toolbar(statuses)+(f.fc==='all'?'':'<p class="muted">'+fmt(rows.length)+' matching members</p>')+
    (rows.length?table([th('name','Player'),...(canEdit?[th('playerId','Player ID')]:[]),th('rank','Rank'),th('status','Status'),'Player Stats',...(canEdit?['Actions']:[])],rows.map(m=>
      '<tr><td><span class="player-name-with-fc"><button class="table-action" data-action="power-player:'+m.id+'">'+esc(m.name)+'</button>'+forticladBadge(m.forticlad)+'</span></td>'+
      (canEdit?'<td class="mono nowrap">'+esc(m.playerId||'—')+'</td>':'')+
      '<td>'+pill(esc(m.rank||'—'),'badge-rank')+'</td><td>'+statusPill(m)+'</td>'+
      '<td>'+(hasPlayerStats(m)?'<button type="button" class="table-action nowrap" data-action="power-player-stats:'+esc(m.id)+
        '" aria-label="View stats for '+esc(m.name)+'">View Stats</button>':'')+'</td>'+
      (canEdit?'<td><button class="table-action" data-action="member:'+m.id+'">Edit</button></td>':'')+'</tr>').join('')):
      empty(state.members.length?'No matching members':'No members yet',state.members.length?'Change the filter or search term.':'Add a member or import a roster.'))+'</section>';
}
function modal(title, body) {
  dialog.innerHTML='<div class="dialog-head"><h2 id="dialog-title">'+title+'</h2><button class="close" aria-label="Close" data-action="close">×</button></div><div class="dialog-body">'+body+'</div>';
  if (!dialog.open) dialog.showModal();
}
const field=(label,input)=>'<label class="field">'+label+input+'</label>';
const submit=(label='Save')=>'<div class="feedback" role="alert"></div><div class="actions"><button type="submit" class="button">'+label+'</button></div>';
function form(title, fields, handler, label) {
  modal(title,'<form class="dialog-body" style="padding:0">'+fields+submit(label)+'</form>');
  const el=$('form',dialog);
  el.onsubmit=async event=>{
    event.preventDefault();
    const b=$('button[type=submit]',el);
    b.disabled=true;
    try {if(await handler(new FormData(el))) dialog.close();}
    catch(e) {$('.feedback',el).textContent=e.message;}
    finally {b.disabled=false;}
  };
}
function editMember(id) {
  const m=state.members.find(m=>m.id===id);
  form(m?'Edit Member':'Add Member',field('Player','<input name="name" maxlength="80" required value="'+esc(m?.name)+'">')+
    '<div class="form-row">'+field('Rank','<select name="rank">'+['','R1','R2','R3','R4','R5'].map(r=>'<option value="'+r+'"'+(m?.rank===r?' selected':'')+'>'+(r||'None')+'</option>').join('')+'</select>')+
    field('Status for Other Ranks','<select name="active"><option value="1">Active</option><option value="0"'+(m&&!m.active?' selected':'')+'>Inactive</option></select>')+'</div>'+field('Forticlad Level',forticladSelect('forticlad',m?.forticlad,'FC Not Recorded'))+'<p class="muted"><small>R1 members are inactive. R2 members are farm accounts.</small></p>',
    data=>{
      const name=data.get('name').trim(),rank=data.get('rank'),active=data.get('active')==='1';
      const forticlad=data.get('forticlad')?Number(data.get('forticlad')):null;
      if (forticlad!==null&&forticlad!==0&&!isForticlad(forticlad)) throw new Error('Enter a Forticlad level from 1 to 9.');
      if (!name) throw new Error('Enter a player name.');
      if (state.members.some(x=>x.id!==id&&key(x.name)===key(name))) throw new Error('This player name is already on the list.');
      const details=statusLabels[memberStatus({...m,rank,active})]+(rank?', '+rank:'');
      return change(m?'Updated '+m.name+' → '+name+' ('+details+')':'Added '+name+' ('+details+')',s=>{
        if (m) Object.assign(s.members.find(x=>x.id===id),{name,rank,active,forticlad});
        else s.members.push({id:crypto.randomUUID(),name,rank,active,forticlad});
      });
    });
  if (m) {
    const formElement=$('form',dialog);
    const actions=$('.actions',formElement);
    actions.insertAdjacentHTML('beforeend',
      (state.members.length>1?'<button type="button" class="button light" data-merge-member>Merge Profiles</button>':'')+
      '<button type="button" class="button danger" data-delete-member>Delete Player</button>');
    const merge=$('[data-merge-member]',actions);
    if (merge) merge.onclick=()=>editMemberMerge(m);
    $('[data-delete-member]',actions).onclick=()=>confirmMemberDeletion(m);
  }
}

function editMemberMerge(member) {
  const basis=state;
  const candidates=state.members.filter(item=>item.id!==member.id)
    .sort((a,b)=>a.name.localeCompare(b.name,'en'));
  form('Merge Profiles','<p>Merge <strong>'+esc(member.name)+'</strong> with another profile for the same player.</p>'+
    field('Second Profile','<select name="second" required><option value="">Choose a player</option>'+
      candidates.map(item=>'<option value="'+esc(item.id)+'">'+esc(item.name+' · '+statusLabels[memberStatus(item)])+'</option>').join('')+'</select>')+
    field('Nickname to Keep','<select name="nickname" required disabled><option value="">Choose a nickname</option></select>')+
    '<p class="muted">Both histories move into one profile. If both profiles have power for the same date or a result in the same Cage session, the chosen nickname’s record takes priority.</p>',
    data=>{
      if (state!==basis) throw new Error('The dashboard changed. Open Edit to review the current profiles.');
      const second=candidates.find(item=>item.id===data.get('second'));
      const chosen=[member,second].find(item=>item?.id===data.get('nickname'));
      if (!second||!chosen) throw new Error('Choose the second profile and the nickname to keep.');
      return change('Merged '+member.name+' and '+second.name+' as '+chosen.name,
        next=>mergeMembers(next,member.id,second.id,chosen.id,cageMember),{trackRoster:false});
    },'Merge Profiles');
  const formElement=$('form',dialog);
  const second=$('[name=second]',formElement), nickname=$('[name=nickname]',formElement);
  const save=$('[type=submit]',formElement);
  save.disabled=true;
  second.onchange=()=>{
    const selected=candidates.find(item=>item.id===second.value);
    nickname.replaceChildren(new Option('Choose a nickname',''));
    nickname.disabled=!selected;
    save.disabled=true;
    if (selected) {
      for (const item of [member,selected]) {
        const label=member.name===selected.name?item.name+' · '+statusLabels[memberStatus(item)]:item.name;
        nickname.add(new Option(label,item.id));
      }
    }
  };
  nickname.onchange=()=>{save.disabled=!nickname.value;};
  $('.actions',formElement).insertAdjacentHTML('beforeend','<button type="button" class="button light" data-cancel-merge>Cancel</button>');
  $('[data-cancel-merge]',formElement).onclick=()=>editMember(member.id);
}

function confirmMemberDeletion(member) {
  const basis=state;
  modal('Delete Player','<p><strong>'+esc(member.name)+'</strong></p>'+
    '<p>This permanently deletes the profile, all power measurements, nickname and rank history, and individual Cage results.</p>'+
    '<div class="actions">'+button('cancel-member-deletion','Cancel','','light')+
    button('confirm-member-deletion','Delete Player','','danger')+'</div>');
  const cancel=$('[data-action=cancel-member-deletion]',dialog);
  const confirm=$('[data-action=confirm-member-deletion]',dialog);
  cancel.onclick=()=>editMember(member.id);
  cancel.focus();
  confirm.onclick=async ()=>{
    if (state!==basis) {dialog.close();return;}
    cancel.disabled=confirm.disabled=true;
    const saved=await change('Deleted '+member.name,s=>deleteMember(s,member.id,cageMember),{trackRoster:false});
    if (!confirm.isConnected) return;
    if (saved||state!==basis) dialog.close();
    else cancel.disabled=confirm.disabled=false;
  };
}
function editImportRow(container, trigger, row, apply) {
  const editor=document.createElement('form');
  editor.className='archive-item';
  editor.innerHTML='<div class="dialog-body"><h3>Edit Import Row</h3>'+
    field('Player','<input name="name" required maxlength="80" value="'+esc(row.name)+'">')+
    (row.power!==undefined?field('Power','<input name="power" required value="'+esc(row.power)+'">'):'')+
    field('Rank','<select name="rank">'+['','R1','R2','R3','R4','R5'].map(rank=>
      '<option value="'+rank+'"'+(row.rank.toUpperCase()===rank?' selected':'')+'>'+(rank||'Keep saved rank')+'</option>').join('')+'</select>')+
    field('FC',forticladSelect('fc',row.fc,'Keep saved FC'))+
    '<p class="feedback" role="alert"></p><div class="actions"><button type="submit" class="button">Apply Correction</button>'+
    '<button type="button" class="button light">Cancel</button></div></div>';
  container.querySelector('form')?.remove();
  container.prepend(editor);
  editor.querySelector('[name=name]').focus();
  editor.querySelector('[type=button]').onclick=()=>{editor.remove();trigger.focus();};
  editor.onsubmit=event=>{
    event.preventDefault();
    const data=new FormData(editor);
    const name=data.get('name').trim(), power=data.get('power')?.trim();
    if (!name||/[;\t]/.test(name)|| (power!==undefined&&!/^[\d., KMB]+$/i.test(power))) {
      $('.feedback',editor).textContent='Check the player name and power.';
      return;
    }
    const values={name,power,rank:data.get('rank'),fc:data.get('fc')};
    editor.remove();
    apply(values);
  };
}

function importSummary(rows, {expected, known, historical=false}) {
  const names=new Set(), unmatched=[], rankChanges=[], fcChanges=[];
  for (const row of rows) {
    const name=key(row.name);
    if (!name||names.has(name)) continue;
    names.add(name);
    const previous=known.get(name);
    if (!previous) unmatched.push(row.name);
    if (!previous||historical||row.error) continue;
    if (row.rank&&row.rank!==previous.rank) rankChanges.push([row.name,previous.rank,row.rank]);
    if (row.forticlad!=null&&row.forticlad!==previous.forticlad) {
      fcChanges.push([row.name,forticladLabel(forticladGroup(previous)),forticladLabel(row.forticlad)]);
    }
  }
  const details=(label,changes)=>'<details class="archive-item"><summary>'+label+' · '+changes.length+
    '</summary><ul>'+changes.map(change=>'<li>'+esc(change[0])+': '+esc(change[1]||'Unknown')+' → '+esc(change[2])+'</li>').join('')+'</ul></details>';
  return '<section class="archive-item" aria-label="Import summary"><h3>Import Summary</h3><p><strong>'+
    names.size+(expected?' / '+expected:'')+' unique player names</strong> · '+(names.size-unmatched.length)+' matched to the roster</p>'+
    (expected&&names.size!==expected?'<p class="muted">The count differs from the reported roster size.</p>':'')+
    (historical?'<p class="muted">Historical measurements do not update current rank or FC.</p>':
      '<p class="muted">'+fcChanges.length+' FC updates · '+rankChanges.length+' rank updates</p>'+
      (fcChanges.length?details('FC Updates',fcChanges):'')+(rankChanges.length?details('Rank Updates',rankChanges):''))+
    (unmatched.length?'<details class="archive-item"><summary>Names to Review · '+unmatched.length+'</summary><p>'+
      unmatched.map(esc).join(', ')+'</p></details>':'')+'</section>';
}

function openImport() {
  let source='text', parsed=[], expectedCounts=[], suggestions=new Map();
  modal('Import Members',
    '<div class="files">'+field('Choose One or More Files','<input id="import-files" type="file" multiple accept="image/*,.csv,.tsv,.txt,.xlsx,.json"><small>PNG, JPG, WebP, CSV, TSV, TXT, XLSX, or JSON. Alliance Members screenshots can update ranks and FC levels.</small>')+'</div>'+
    '<div id="import-progress" class="muted" role="status"></div>'+
    field('Data to Review','<textarea id="import-text" rows="6" spellcheck="false"></textarea><small id="import-hint"></small>')+
    '<label class="checks" id="import-roster"><input type="checkbox" id="deactivate-missing"> Mark members missing from the full roster as inactive</label>'+
    '<div id="import-preview"></div><div class="feedback" id="import-error" role="alert"></div>'+
    '<div class="actions">'+button('preview-import','Review Rows','check','light')+button('commit-import','Save Selected','upload')+'</div>');
  const get = id => $('#'+id,dialog);
  const textarea=get('import-text'), preview=get('import-preview'), progress=get('import-progress');
  const error=get('import-error'), commit=$('[data-action=commit-import]',dialog);
  const importCell=value=>'"'+String(value??'').replaceAll('"','""')+'"';
  const roster=()=>new Map(state.members.map(m=>[key(m.name),m]));
  function invalidate() {parsed=[]; preview.innerHTML=''; commit.disabled=true; error.textContent='';}
  textarea.placeholder='Player; status; rank; FC\nDarnes_rg; active; R4; 7';
  get('import-hint').textContent='Enter one player per row. Optionally add status, rank and FC separated by semicolons. Leave FC blank to keep the saved level.';
  textarea.oninput=invalidate;
  invalidate();
  function needsNameReview(row, known) {
    return source==='ocr'&&!known.has(key(row.name));
  }
  function checkRows() {
    const seen=new Map(), known=roster();
    error.textContent='';
    parsed=parseMembers(textarea.value);
    parsed.forEach(r=>{
      if (r.name.length>80) r.error='Player name exceeds 80 characters';
      const name=key(r.name);
      if (!r.error && seen.has(name)) {
        const prior=seen.get(name);
        const equal=prior.active===r.active&&prior.statusExplicit===r.statusExplicit&&prior.rank===r.rank&&prior.forticlad===r.forticlad;
        r.error=equal?'Duplicate row':'Conflicting entries. Correct both rows.';
        if (!equal) prior.error=r.error;
      } else if (!r.error) seen.set(name,r);
    });
    function previewStatus(row) {
      const previous=known.get(key(row.name));
      const rank=row.rank||previous?.rank||'';
      const active=row.statusExplicit?row.active:previous?.active??true;
      return statusLabels[memberStatus({...previous,rank,active})]+(rank?' / '+rank:'');
    }
    const valid=parsed.filter(r=>!r.error).length;
    const rowsToReview=parsed.filter(row=>!row.error&&needsNameReview(row,known)).length;
    preview.innerHTML=parsed.length?
      importSummary(parsed.filter(row=>!row.error),{expected:expectedCounts.length===1?expectedCounts[0]:null,known})+
      '<p class="muted">'+valid+' valid · '+(parsed.length-valid)+' invalid</p>'+
      (rowsToReview?'<p class="notice">Review '+rowsToReview+' unrecognized names. Select a saved name, use Edit, or tick the row to add a new member.</p>':'')+
      (source==='ocr'&&valid?'<label class="checks"><input id="all-preview" type="checkbox"> Select all recognized members</label>':'')+
      '<div class="import-preview">'+table(['Import','Player','Status / Rank','FC','Validation','Actions'],parsed.map((r,i)=>
        '<tr><td><input type="checkbox" aria-label="Import '+esc(r.name)+'" data-row="'+i+'" '+(r.error?'disabled':source==='ocr'?'':'checked')+'></td><td>'+esc(r.name)+
        (!r.error&&needsNameReview(r,known)&&suggestions.has(key(r.name))?
          '<br><select data-name-review="'+i+'" aria-label="Correct '+esc(r.name)+'"><option value="">Choose saved name</option>'+
          suggestions.get(key(r.name)).map(name=>'<option>'+esc(name)+'</option>').join('')+'</select>':'')+'</td><td>'+
        esc(previewStatus(r))+'</td><td>'+esc(forticladLabel(forticladGroup({forticlad:r.forticlad??known.get(key(r.name))?.forticlad})))+'</td><td>'+esc(r.error||(needsNameReview(r,known)?'Check name':'Ready'))+'</td><td><button type="button" class="table-action" data-edit-import="'+i+'">Edit</button></td></tr>').join(''))+'</div>':
      '<p class="muted">Paste data or choose a file.</p>';
    const all=get('all-preview');
    if (all) all.onchange=()=>preview.querySelectorAll('input[data-row]:enabled').forEach(el=>{
      if (!needsNameReview(parsed[Number(el.dataset.row)],known)) el.checked=all.checked;
    });
    for (const select of preview.querySelectorAll('[data-name-review]')) select.onchange=()=>{
      if (!select.value) return;
      const row=parsed[Number(select.dataset.nameReview)];
      const lines=textarea.value.split(/\r?\n/);
      lines[row.index]=[select.value,row.statusExplicit?(row.active?'active':'inactive'):'',row.rank,row.forticlad].map(importCell).join(';');
      textarea.value=lines.join('\n');
      checkRows();
    };
    for (const trigger of preview.querySelectorAll('[data-edit-import]')) trigger.onclick=()=>{
      const row=parsed[Number(trigger.dataset.editImport)];
      editImportRow(preview,trigger,{...row,fc:row.forticlad},values=>{
        const checked=new Set([...preview.querySelectorAll('[data-row]:checked')].map(input=>parsed[Number(input.dataset.row)].index));
        const lines=textarea.value.split(/\r?\n/);
        lines[row.index]=[values.name,row.statusExplicit?(row.active?'active':'inactive'):'',values.rank,values.fc].map(importCell).join(';');
        textarea.value=lines.join('\n');
        checkRows();
        preview.querySelectorAll('[data-row]:enabled').forEach(input=>{
          input.checked=checked.has(parsed[Number(input.dataset.row)].index);
        });
        preview.querySelector('[data-edit-import="'+trigger.dataset.editImport+'"]')?.focus();
      });
    };
    commit.disabled=!valid;
  }
  $('[data-action=preview-import]',dialog).onclick=checkRows;
  get('import-files').onchange=async e=>{
    const files=[...e.target.files];
    if (!files.length) return;
    const origin=get('import-files'), check=$('[data-action=preview-import]',dialog);
    invalidate();
    origin.disabled=true;
    check.disabled=true;
    expectedCounts=[];
    suggestions=new Map();
    const texts=[];
    const csv=importCell;
    const images=files.filter(f=>f.type.startsWith('image/')||/\.(png|jpe?g|webp|bmp|gif)$/i.test(f.name));
    source=images.length?'ocr':'file';
    try {
      for(const file of files.filter(f=>!images.includes(f))) {
        progress.textContent='Loading · '+file.name;
        if (/\.xlsx$/i.test(file.name)) texts.push(await sheet(file));
        else if (/\.json$/i.test(file.name)) {
          const values=JSON.parse(await file.text());
          if (!Array.isArray(values)) throw new Error('The JSON file must contain an array of entries.');
          texts.push(values.map(v=>typeof v==='string'?csv(v)+';':
            [v.name??v.nick,v.status??v.active,v.rank,v.forticlad??v.fc].map(csv).join(';')).join('\n'));
        } else texts.push(await file.text());
      }
      const updateProgress=msg=>{progress.textContent=msg;};
      let warnings=[];
      if (images.length) {
        textarea.disabled=true;
        const scan=await scanPower(images,updateProgress,{requireMemberPanel:true});
        if (!dialog.contains(origin)) return;
        expectedCounts=scan.counts;
        const grouped=new Map();
        const recognized=normalizeScannedNames(scan.rows,state.members);
        const namesById=new Map(state.members.map(member=>[member.id,member.name]));
        for (const row of reviewPower(state,recognized,localDay()).incoming) {
          if (row.suggested.length) suggestions.set(key(row.name),row.suggested.map(id=>namesById.get(id)));
        }
        for (const row of recognized) {
          const name=key(row.name);
          if (!grouped.has(name)) grouped.set(name,{name:row.name,ranks:new Set(),levels:new Set()});
          const entry=grouped.get(name);
          if (row.rank) entry.ranks.add(row.rank);
          if (row.forticlad!=null) entry.levels.add(row.forticlad);
        }
        const conflicts=[];
        for (const {name,ranks,levels} of grouped.values()) {
          if (levels.size>1) conflicts.push(name);
          texts.push([name,'',ranks.size===1?[...ranks][0]:'',levels.size===1?[...levels][0]:''].map(csv).join(';'));
        }
        warnings=scan.warnings;
        if (conflicts.length) warnings.push('Conflicting FC readings. Verify '+conflicts.join(', ')+'.');
        if (scan.unrecognized.length) texts.push(await screenshots(scan.unrecognized,updateProgress));
        if (!dialog.contains(origin)) return;
        if (!texts.some(value=>value.trim())) throw new Error(warnings.join(' · ')||'No member cards found.');
      }
      textarea.value=texts.join('\n');
      progress.textContent=images.length?'Review player names, ranks and FC levels. '+warnings.join(' · '):'Files loaded. Review the rows before saving.';
      checkRows();
    } catch(e) {error.textContent=e.message||'Unable to read the file.'; progress.textContent='';}
    finally {origin.disabled=false;check.disabled=false;textarea.disabled=false;}
  };
  commit.onclick=async ()=>{
    const selected=[...preview.querySelectorAll('[data-row]:checked')].map(el=>parsed[Number(el.dataset.row)]);
    if (!selected.length) {error.textContent='Select at least one reviewed row.'; return;}
    const deactivate=get('deactivate-missing').checked;
    if (deactivate&&(selected.length!==parsed.length||parsed.some(r=>r.error)||
        (source==='ocr'&&(expectedCounts.length!==1||selected.length!==expectedCounts[0])))) {
      error.textContent='To mark missing members inactive, review and select the full roster. For screenshots, the selected count must match the in-game member total.';
      return;
    }
    commit.disabled=true;
    const importedNames=new Set(selected.map(r=>key(r.name)));
    const changedMissing=deactivate?state.members.filter(m=>m.active&&!importedNames.has(key(m.name))).length:0;
    const applied=await change('Member import · '+selected.length+' entries'+(changedMissing?' · marked inactive: '+changedMissing:''),s=>{
      const known=new Map(s.members.map(m=>[key(m.name),m]));
      for(const r of selected) {
        const m=known.get(key(r.name));
        if(m) {
          m.name=r.name;
          if(r.statusExplicit) m.active=r.active;
          if(r.rank) m.rank=r.rank;
          if(r.forticlad!==null) m.forticlad=r.forticlad;
        } else s.members.push({id:crypto.randomUUID(),name:r.name,active:r.active,rank:r.rank,forticlad:r.forticlad});
      }
      if(deactivate) for(const m of s.members) if(!importedNames.has(key(m.name))) m.active=false;
    },{kind:'member-import'});
    if(applied) {dialog.close();navigate('members');}
    commit.disabled=false;
  };
}

async function action(name) {
  const [command,id]=name.split(':');
  if (command==='close') return dialog.close();
  if (command==='reload') return load();
  if (command==='profile-back') return leaveProfile();
  if (!state||busy) return;
  if (!canEdit&&['import-guild-json','import-troop-stats','import-members','new-member','member','power-import','cage-add','cage-edit','cage-import','cage-json'].includes(command)) return;
  if (command.startsWith('cage-')) return cageView.action(command);
  if (command.startsWith('power-')) return powerView.action(command,id);
  if (command==='filter-fc') {
    Object.assign(memberFilter,{fc:id,status:'all',q:''});
    navigate('members');
    $('[data-filter=fc]',screen)?.focus();
    return;
  }
  if (command.startsWith('go-')) return navigate(command.slice(3));
  if (command==='import-troop-stats') return openTroopImport({getState:()=>state,form,field,dialog,change,esc,fmt});
  if (command==='import-guild-json') return openGuildSnapshotImport({
    getState:()=>state,change,modal,field,button,esc,fmt,dialog
  });
  if (command==='import-members') return openImport();
  if (command==='new-member'||command==='member') return editMember(id);
}
$('#nav').addEventListener('click',e=>{const b=e.target.closest('[data-tab]');if(b) navigate(b.dataset.tab);});
screen.addEventListener('click',e=>{
  const b=e.target.closest('button, .fc-pie [data-action]');
  if (!b) return;
  if (b.dataset.action) return action(b.dataset.action);
  if (b.dataset.sort) {
    const f=memberFilter,field=b.dataset.sort;
    f.dir=f.sort===field?-f.dir:1;
    f.sort=field;
    render();
    screen.querySelector('[data-sort="'+field+'"]')?.focus();
  }
});
screen.addEventListener('input',e=>{
  const input=e.target;
  if(input.dataset.filter!=='q') return;
  memberFilter.q=input.value;
  render();
  const replacement=$('[data-filter=q]',screen);
  replacement?.focus();
});
screen.addEventListener('change',e=>{
  const filter=e.target.dataset.filter;
  if(filter!=='status'&&filter!=='fc') return;
  memberFilter[filter]=e.target.value;
  render();
  $('[data-filter='+filter+']',screen)?.focus();
});
dialog.addEventListener('click',event=>{if(event.target.closest('[data-action=close]')) dialog.close();});
const troopsLevelView=createTroopsLevelView({getState:()=>state,memberStatus,head,table,field,empty,esc});
const compareView=createCompareView({getState:()=>state,esc,head});
const rankingsView=createRankingsView({getState:()=>state,memberStatus,esc,empty,navigate});
const powerView=createPowerView({canEdit:()=>canEdit,getState:()=>state,change,modal,field,button,pill,empty,head,table,esc,fmt,toast,dialog,navigate,openProfile,changeProfileView,importSummary,editImportRow});
powerView.bind(screen,render);
const cageView=createCageView({dialog,canEdit:()=>canEdit,getState:()=>state,change,form,field,button,pill,empty,head,table,esc,fmt,navigate});
cageView.bind(screen,render);
load();
