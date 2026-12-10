import {mergeTroopProgress,mergeTroopReports} from './troop-reports.js?v=rally-stats';

export const key = name => name.trim().normalize('NFC').toLocaleLowerCase('pl');
export const sum = values => values.reduce((a,b) => a+b,0);
export const initial = () => ({members: [], history: []});

export function latestCompletePowerReport(state, accept=()=>true) {
  if(!state.power) return;
  const {ids,days}=state.power;
  for(const day of Object.keys(days).sort().reverse()) {
    if (!accept(days[day])) continue;
    const {expected,values}=days[day];
    if(!Number.isInteger(expected)||expected<1||!Array.isArray(values)) continue;
    const measurements=new Map(values.flatMap((value,i)=>Number.isFinite(value)&&value>0&&ids[i]?[[ids[i],value]]:[]));
    if(measurements.size===expected) return {day,measurements};
  }
}

export function syncGuildMembership(state) {
  const report=latestCompletePowerReport(state,day=>!day.historicalOnly&&!Array.isArray(day.rosterIds));
  const roster=Object.keys(state.power?.days??{}).sort().reverse()
    .find(day=>Array.isArray(state.power.days[day].rosterIds));
  const ids=roster&&(!report||roster>=report.day)
    ?new Set(state.power.days[roster].rosterIds):report?.measurements;
  if(!ids) return;
  for(const member of state.members) member.leftGuild=!ids.has(member.id);
}

export function memberStatus(member) {
  if(member.leftGuild) return 'left';
  const rank=member.rank?.trim().toUpperCase();
  if(rank==='R2') return 'farm';
  if(rank==='R1'||!member.active) return 'inactive';
  return 'active';
}

export const isForticlad = level => Number.isInteger(level) && level >= 1 && level <= 9;

export function forticladBadge(level) {
  if (!Number.isInteger(level) || level < 1 || level > 10) return '';
  const color=level<=3?'green':level<=5?'blue':level<=8?'pink':'gold';
  const label='Forticlad '+level;
  return '<span class="fc-badge" data-fc-color="'+color+'" role="img" title="'+label+'" aria-label="'+label+'">'+
    '<span aria-hidden="true">'+level+'</span></span>';
}

export function trackedRank(member) {
  if (member.leftGuild) return 'left';
  return /^R[1-5]$/.test(member.rank??'') ? member.rank : 'unknown';
}

export function recordRosterChanges(previous,state,at) {
  const priorNames=new Map(previous.members.map(member=>[member.id,member.name]));
  syncGuildMembership(state);
  for (const member of state.members) {
    const from=priorNames.get(member.id);
    if (from!==undefined&&from!==member.name) {
      (member.nickHistory??=[]).unshift({at,from,to:member.name});
    }
    const rank=trackedRank(member);
    const history=member.rankHistory??=[];
    if (history.at(-1)?.rank!==rank) {
      history.push({at,rank});
      member.rankHistory=history;
    }
  }
}

export function mergeMembers(state, firstId, secondId, nicknameId, resolveCageMember, at=new Date().toISOString()) {
  const first=state.members.find(member=>member.id===firstId);
  const second=state.members.find(member=>member.id===secondId);
  if (!first||!second||first===second) throw new Error('Choose two different saved profiles.');
  if (first.playerId&&second.playerId&&first.playerId!==second.playerId) {
    throw new Error('These profiles have different in-game player IDs and cannot be merged.');
  }
  const preferred=[first,second].find(member=>member.id===nicknameId);
  if (!preferred) throw new Error('Choose which nickname to keep.');
  const alternate=preferred===first?second:first;
  const current=preferred.leftGuild&&!alternate.leftGuild?alternate:preferred;
  const other=current===first?second:first;
  const survivor=first.playerId&&!second.playerId?first:second.playerId&&!first.playerId?second:current;
  const removed=survivor===first?second:first;
  const pair=new Set([firstId,secondId]);
  if (state.members.some(member=>!pair.has(member.id)&&key(member.name)===key(preferred.name))) {
    throw new Error('Another profile already uses this nickname.');
  }

  if (state.power) {
    const {ids,days}=state.power;
    const savedIndex=ids.indexOf(survivor.id), removedIndex=ids.indexOf(removed.id);
    const hasPower=value=>Number.isFinite(value)&&value>0;
    for (const report of Object.values(days)) {
      if (Array.isArray(report.rosterIds)) {
        report.rosterIds=[...new Set(report.rosterIds.map(id=>pair.has(id)?survivor.id:id))];
      }
      if (savedIndex<0||removedIndex<0) continue;
      const saved=report.values[savedIndex], dropped=report.values[removedIndex];
      if (hasPower(saved)&&hasPower(dropped)) {
        report.expected=Math.max(1,report.expected-1);
        if (preferred===removed) report.values[savedIndex]=dropped;
      } else if (hasPower(dropped)) report.values[savedIndex]=dropped;
      report.values.splice(removedIndex,1);
    }
    if (removedIndex>=0) {
      if (savedIndex>=0) ids.splice(removedIndex,1);
      else ids[removedIndex]=survivor.id;
    }
  }

  for (const session of state.cage??[]) {
    const matches=session.ranking.map(row=>({row,id:row.memberId??resolveCageMember(state.members,row.name)}))
      .filter(({id})=>pair.has(id));
    if (!matches.length) continue;
    const winner=(matches.find(({id})=>id===preferred.id)??matches[0]).row;
    const duplicates=new Set(matches.filter(({row})=>row!==winner).map(({row})=>row));
    winner.memberId=survivor.id;
    if (duplicates.size) {
      session.ranking=session.ranking.filter(row=>!duplicates.has(row));
      session.removedRankingCount=(session.removedRankingCount??0)+duplicates.size;
    }
  }

  const aliases=[...new Set([first.name,second.name,...(first.aliases??[]),...(second.aliases??[])])]
    .filter(name=>name!==preferred.name);
  const nickHistory=[...new Map([...(first.nickHistory??[]),...(second.nickHistory??[])]
    .map(change=>[JSON.stringify([change.at,change.from,change.to]),change])).values()]
    .sort((a,b)=>b.at.localeCompare(a.at));
  const rankHistory=[...new Map([...(alternate.rankHistory??[]),...(preferred.rankHistory??[])]
    .map(change=>[change.at,change])).values()].sort((a,b)=>a.at.localeCompare(b.at));
  const playerId=first.playerId||second.playerId;
  Object.assign(survivor,{name:preferred.name,rank:current.rank||other.rank,active:current.active,
    leftGuild:current.leftGuild,forticlad:current.forticlad??other.forticlad,aliases,nickHistory,rankHistory});
  if (playerId) survivor.playerId=playerId;
  if (first.troopProgress||second.troopProgress) {
    survivor.troopProgress=mergeTroopProgress(first.troopProgress,second.troopProgress);
  }
  if (first.troopReports||second.troopReports) {
    survivor.troopReports=mergeTroopReports(alternate.troopReports,preferred.troopReports);
  }
  state.members=state.members.filter(member=>member!==removed);
  syncGuildMembership(state);
  if (rankHistory.length&&rankHistory.at(-1).rank!==trackedRank(survivor)) {
    rankHistory.push({at,rank:trackedRank(survivor)});
  }
}

export function deleteMember(state, memberId, resolveCageMember) {
  const member=state.members.find(entry=>entry.id===memberId);
  if (!member) throw new Error('This player is no longer on the list.');
  if (state.power) {
    const {ids,days}=state.power;
    const index=ids.indexOf(memberId);
    const membershipReport=latestCompletePowerReport(state,day=>!day.historicalOnly&&!Array.isArray(day.rosterIds));
    for (const [day,report] of Object.entries(days)) {
      if (Array.isArray(report.rosterIds)) {
        report.rosterIds=report.rosterIds.filter(id=>id!==memberId);
      }
      if (index<0) continue;
      const [measurement]=report.values.splice(index,1);
      if (!Number.isFinite(measurement)||measurement<=0) continue;
      report.expected=Math.max(0,report.expected-1);
      if (!report.expected&&!report.rosterIds&&!report.values.some(value=>Number.isFinite(value)&&value>0)) {
        // An empty current roster must not fall back to an older report.
        if (day===membershipReport?.day) report.rosterIds=[];
        else delete days[day];
      }
    }
    if (index>=0) ids.splice(index,1);
  }
  for (const session of state.cage??[]) {
    const ranking=session.ranking.filter(row=>
      (row.memberId??resolveCageMember(state.members,row.name))!==memberId);
    const count=session.ranking.length-ranking.length;
    if (count) {
      session.ranking=ranking;
      session.removedRankingCount=(session.removedRankingCount??0)+count;
    }
  }
  state.members=state.members.filter(entry=>entry.id!==memberId);
}

export function rankTimeline(member, now=Date.now()) {
  const history=member.rankHistory??[];
  const totals=new Map();
  let total=0;
  for (let index=0;index<history.length;index++) {
    const {at,rank}=history[index];
    const end=index+1<history.length?Date.parse(history[index+1].at):now;
    const elapsed=Math.max(0,end-Date.parse(at));
    if (rank==='left') continue;
    totals.set(rank,(totals.get(rank)??0)+elapsed);
    total+=elapsed;
  }
  return {history,totals,total};
}
