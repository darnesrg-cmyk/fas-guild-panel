import {reconstructRally} from './rally-reconstruction.js';

export const troopTypes=[['Shield','Shieldbearer'],['Bomber','Bomber'],['Shooter','Shooter']];
export const troopStats=[['atk','ATK'],['def','DEF'],['hp','HP'],['leth','Lethality']];
export const loadoutFields=[['heroEquipment','Hero Equipment'],['collection','Collection'],['tomes','Tomes']];

const statFields=['profileStats','controlStatsBeforeMulti','statBonusBeforeMulti','statBonus'];
const isRecord=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const gameId=value=>typeof value==='string'&&/^[1-9]\d{0,31}$/.test(value);
const natural=value=>Number.isSafeInteger(value)&&value>=0;
const reportKey=report=>JSON.stringify([report.playerId,report.reportId,report.side]);

const maxReportsPerMember=10;

function latestTroopReports(reports) {
  return reports.toSorted((a,b)=>b.at.localeCompare(a.at)).slice(0,maxReportsPerMember);
}

export function trimTroopReports(members) {
  for (const member of members) {
    if (member.troopReports?.length>maxReportsPerMember) {
      member.troopReports=latestTroopReports(member.troopReports);
    }
  }
}


export function mergeTroopProgress(first={},second={}) {
  const best={};
  for (const [type] of troopTypes) {
    for (const entry of [first?.[type],second?.[type]]) {
      if (!natural(entry?.tier)||entry.tier<1||!natural(entry.forticlad)) continue;
      const previous=best[type];
      if (!previous||entry.tier>previous.tier||
          (entry.tier===previous.tier&&entry.forticlad>previous.forticlad)) {
        best[type]={tier:entry.tier,forticlad:entry.forticlad};
      }
    }
  }
  return best;
}

export function hasPlayerStats(member) {
  if (Object.keys(mergeTroopProgress(member.troopProgress)).length) return true;
  return (member.troopReports??[]).some(report=>
    [...statFields,'rallyCandidate'].some(field=>{
      const matrix=field==='rallyCandidate'?report.rallyCandidate?.withGear:report[field];
      return troopTypes.some(([type])=>troopStats.some(([stat])=>Number.isFinite(matrix?.[type]?.[stat])));
    }));
}

function parseStats(value) {
  if (value==null) return null;
  if (!isRecord(value)) throw new Error('Invalid troop statistics.');
  const stats={};
  for (const [type] of troopTypes) {
    const group=value[type];
    if (group==null) continue;
    if (!isRecord(group)) throw new Error('Invalid '+type+' statistics.');
    for (const [stat] of troopStats) {
      if (group[stat]==null) continue;
      if (!Number.isFinite(group[stat])) throw new Error('Invalid '+type+' '+stat+' bonus.');
      (stats[type]??={})[stat]=group[stat];
    }
  }
  return Object.keys(stats).length?stats:null;
}

function parseEquipmentBonus(row) {
  const bonus=row.heroEquipmentTroopBonuses;
  if (!isRecord(bonus)||!['confirmed','partial','missing'].includes(bonus.status)||
      bonus.unit!=='percentagePoint'||bonus.mode!=='pveRally6003'||row.reportType!==6003||
      bonus.source?.controlReportId!==row.reportId||bonus.source.side!==row.side||
      !gameId(bonus.source.equipmentReportId)||bonus.source.equipmentReportId===row.reportId) return null;
  const matrix=values=>Object.fromEntries(troopTypes.map(([type,label])=>[type,Object.fromEntries(
    troopStats.map(([stat])=>[stat,Number.isFinite(values?.[label]?.[stat])?values[label][stat]:null])
  )]));
  const base=matrix(bonus.base), confirmedContribution=matrix(bonus.confirmedContribution);
  const complete=troopTypes.every(([type])=>troopStats.every(([stat])=>
    base[type][stat]!==null&&confirmedContribution[type][stat]!==null));
  const status=bonus.status==='confirmed'&&!complete?'partial':bonus.status;
  return {status,base,confirmedContribution};
}

function parseItems(value,field) {
  if (value==null) return [];
  if (!Array.isArray(value)||value.length>100) throw new Error('Invalid '+field+' list.');
  return value.map(item=>{
    if (!isRecord(item)) throw new Error('Invalid '+field+' entry.');
    const result={};
    for (const prop of ['id','type','slot','level','quality','refineLevel']) {
      if (item[prop]==null) continue;
      if (!natural(item[prop])) throw new Error('Invalid '+field+' '+prop+'.');
      result[prop]=item[prop];
    }
    if (typeof item.name==='string'&&item.name.trim()) result.name=item.name.trim().slice(0,120);
    if (result.slot==null&&result.id==null) throw new Error('A '+field+' entry has no slot or item ID.');
    return result;
  });
}

function parseObservation(row) {
  if (!isRecord(row)||!gameId(row.playerId)||!gameId(row.reportId)||
      typeof row.side!=='string'||!/^[a-z][a-z_-]{0,19}$/i.test(row.side)) {
    throw new Error('Invalid player ID, report ID or side.');
  }
  const date=new Date(row.battleTimeUtc);
  if (typeof row.battleTimeUtc!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|\+00:00)$/.test(row.battleTimeUtc)||
      !Number.isFinite(+date)||date.toISOString().slice(0,19)!==row.battleTimeUtc.slice(0,19)) throw new Error('Invalid UTC battle time.');
  const report={playerId:row.playerId,reportId:row.reportId,side:row.side.toLowerCase(),at:date.toISOString()};
  for (const field of statFields) {
    const stats=parseStats(row[field]);
    if (stats) report[field]=stats;
  }
  for (const [field] of loadoutFields) {
    const items=parseItems(row[field],field);
    if (items.length) report[field]=items;
  }
  const bonus=parseEquipmentBonus(row);
  if (bonus) report.heroEquipmentTroopBonuses=bonus;
  const rallyCandidate=reconstructRally(row,report.statBonusBeforeMulti);
  if (rallyCandidate) report.rallyCandidate=rallyCandidate;
  return {playerId:row.playerId,report};
}

export function reviewTroopReportImport(text,members) {
  let payload;
  try {payload=JSON.parse(text.replace(/^\uFEFF/,''));}
  catch {throw new Error('This file is not valid JSON.');}
  if (payload?.schemaVersion!=='GuildPlayerProfiles-v1'||!Array.isArray(payload.snapshots)||
      payload.snapshots.length<1||payload.snapshots.length>500) {
    throw new Error('Choose a GuildPlayerProfiles-v1 export with 1–500 observations.');
  }
  const byId=new Map();
  for (const member of members) if (gameId(member.playerId)) {
    byId.set(member.playerId,byId.has(member.playerId)?null:member);
  }
  const changes=new Map(),progress=new Map(),unmatched=new Map(),savedByMember=new Map();
  let duplicates=0;
  const collectProgress=(playerId,value)=>{
    const incoming=mergeTroopProgress(undefined,value);
    if (!Object.keys(incoming).length) return;
    const member=byId.get(playerId);
    if (!member) return;
    const previous=progress.get(member.id)??mergeTroopProgress(member.troopProgress);
    const next=mergeTroopProgress(previous,incoming);
    if (JSON.stringify(previous)!==JSON.stringify(next)) progress.set(member.id,next);
  };
  for (const [index,row] of payload.snapshots.entries()) {
    let parsed;
    try {parsed=parseObservation(row);}
    catch (error) {throw new Error('Observation '+(index+1)+' · '+error.message);}
    const {playerId,report}=parsed;
    const member=byId.get(playerId);
    collectProgress(playerId,row.troopProgress);
    if (Array.isArray(row.joinerTroopProgress)) {
      for (const joiner of row.joinerTroopProgress) {
        collectProgress(joiner?.playerId,joiner?.troopProgress);
      }
    }
    if (!member) {
      unmatched.set(playerId,(unmatched.get(playerId)??0)+1);
      continue;
    }
    if (!savedByMember.has(member.id)) {
      savedByMember.set(member.id,new Map((member.troopReports??[]).map(saved=>[reportKey(saved),saved])));
    }
    const identity=reportKey(report), saved=savedByMember.get(member.id);
    const previous=saved.get(identity);
    const next=previous?updateReport(previous,report):report;
    if (next===previous) {
      duplicates++;
      continue;
    }
    if (!changes.has(member.id)) changes.set(member.id,new Map());
    changes.get(member.id).set(identity,next);
    saved.set(identity,next);
  }
  let added=0,updated=0;
  for (const member of members) {
    const reports=changes.get(member.id);
    if (!reports) continue;
    const retained=new Set(latestTroopReports([...savedByMember.get(member.id).values()]).map(reportKey));
    const existing=new Set((member.troopReports??[]).map(reportKey));
    for (const identity of reports.keys()) {
      if (!retained.has(identity)) reports.delete(identity);
      else if (existing.has(identity)) updated++;
      else added++;
    }
    if (!reports.size) changes.delete(member.id);
  }
  return {changes,progress,duplicates,added,updated,unmatched};
}

export function applyTroopReportImport(members,preview) {
  for (const member of members) {
    const reports=preview.changes.get(member.id);
    if (reports) {
      const byId=new Map((member.troopReports??[]).map(report=>[reportKey(report),report]));
      for (const [key,report] of reports) byId.set(key,report);
      member.troopReports=latestTroopReports([...byId.values()]);
    }
    const progress=preview.progress.get(member.id);
    if (progress) member.troopProgress=mergeTroopProgress(member.troopProgress,progress);
  }
}

export function troopImportMemberIds(preview) {
  return [...new Set([...preview.changes.keys(),...preview.progress.keys()])];
}

export function troopImportNote(preview) {
  return preview.added+' new, '+preview.updated+' updated troop reports · '+preview.progress.size+' progress updates';
}

function updateReport(saved,incoming) {
  const next={...saved};
  const assign=(field,value)=>{
    if (JSON.stringify(value)!==JSON.stringify(saved[field])) next[field]=value;
  };
  for (const field of statFields) {
    if (!incoming[field]) continue;
    const merged={...saved[field]};
    for (const [type,stats] of Object.entries(incoming[field])) merged[type]={...merged[type],...stats};
    assign(field,merged);
  }
  for (const [field] of loadoutFields) {
    if (incoming[field]) assign(field,incoming[field]);
  }
  if (incoming.heroEquipmentTroopBonuses) assign('heroEquipmentTroopBonuses',incoming.heroEquipmentTroopBonuses);
  const candidate=incoming.rallyCandidate, previous=saved.rallyCandidate;
  if (candidate?.withGear&&(!previous?.withGear||candidate.mappingVersion>=previous.mappingVersion)) {
    const sameValues=JSON.stringify(candidate.withGear)===JSON.stringify(previous?.withGear);
    assign('rallyCandidate',sameValues&&!candidate.withoutGear&&previous?.withoutGear
      ?{...candidate,withoutGear:previous.withoutGear}:candidate);
  } else if (candidate&&!previous) assign('rallyCandidate',candidate);
  return Object.keys(next).every(field=>next[field]===saved[field])?saved:next;
}

function enrichReport(saved,incoming) {
  const missing=Object.fromEntries(Object.entries(incoming).filter(([key])=>saved[key]==null));
  const candidate=incoming.rallyCandidate;
  if (candidate?.withGear&&(!saved.rallyCandidate?.withGear||
      (!saved.rallyCandidate.withoutGear&&candidate.withoutGear)||
      candidate.mappingVersion>saved.rallyCandidate.mappingVersion)) missing.rallyCandidate=candidate;
  return Object.keys(missing).length?{...saved,...missing}:saved;
}

export function mergeTroopReports(first=[],second=[]) {
  const merged=new Map(first.map(report=>[reportKey(report),report]));
  for (const report of second) {
    const key=reportKey(report), previous=merged.get(key);
    merged.set(key,previous?enrichReport(report,previous):report);
  }
  return latestTroopReports([...merged.values()]).reverse();
}

export function troopProfile(reports=[]) {
  const newest=latestTroopReports(reports);
  const complete=matrix=>troopTypes.every(([type])=>
    troopStats.every(([stat])=>Number.isFinite(matrix?.[type]?.[stat])));
  const estimate=newest.map(report=>{
    if (complete(report.profileStats)) return {report,stats:report.profileStats,status:'Verified'};
    if (report.rallyCandidate?.withGear) return {report,stats:report.rallyCandidate.withGear,status:'Calculated from Report'};
    if (complete(report.controlStatsBeforeMulti)) {
      return {report,stats:report.controlStatsBeforeMulti,status:'Control Measurement'};
    }
    return null;
  }).find(Boolean);
  const report=estimate?.report??newest.find(item=>item.profileStats||item.controlStatsBeforeMulti)??newest[0];
  const stats=estimate?.stats??report?.profileStats??report?.controlStatsBeforeMulti;
  const status=estimate?.status??'Partial Data';
  const conflicting=status==='Calculated from Report'&&newest.some(item=>
    item.at===report.at&&item.rallyCandidate?.withGear&&troopTypes.some(([type])=>
      troopStats.some(([stat])=>Math.abs(stats[type][stat]-item.rallyCandidate.withGear[type][stat])>0.01)));

  const loadout={};
  for (const [field] of loadoutFields) {
    const slots=new Map();
    for (const entry of newest.toReversed()) {
      const items=entry[field]??[];
      const slotKey=item=>item.slot!=null?(field==='collection'?'':item.type??'')+':'+item.slot:'id:'+item.id;
      const counts=new Map();
      for (const item of items) {
        const key=slotKey(item);
        counts.set(key,(counts.get(key)??0)+1);
      }
      for (const item of items) {
        const key=slotKey(item);
        if (counts.get(key)>1) {
          slots.set(key,{type:item.type,slot:item.slot,id:item.id,ambiguous:true});
          continue;
        }
        const previous=slots.get(key);
        // Keep missing fields for the same item, but clear stale labels when an item or quality changes.
        const replaced=(item.id!=null&&previous?.id!=null&&item.id!==previous.id)||
          (item.quality!=null&&previous?.quality!=null&&item.quality!==previous.quality);
        slots.set(key,{...(replaced||previous?.ambiguous?{}:previous),...item});
      }
    }
    loadout[field]=[...slots.values()].sort((a,b)=>(a.type??0)-(b.type??0)||(a.slot??0)-(b.slot??0));
  }
  return {report,stats,status,loadout,reports:newest,conflicting};
}
