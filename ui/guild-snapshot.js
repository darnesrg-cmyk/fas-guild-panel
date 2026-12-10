import {key, isForticlad} from './model.js';
import {localDay, lookupPower, powerDays} from './power.js';

const guildId = '156000024';
export const maxSnapshotBytes = 1024 * 1024;

export function parseGuildSnapshot(text) {
  let snapshot;
  try { snapshot=JSON.parse(text.replace(/^\uFEFF/,'')); }
  catch { throw new Error('This file is not valid JSON.'); }
  return validateGuildSnapshot(snapshot);
}

export function validateGuildSnapshot(snapshot) {
  if (snapshot?.contract!=='GuildMembersSnapshot-v1') throw new Error('Choose a GuildMembersSnapshot-v1 export.');
  if (snapshot.guildId!==guildId) throw new Error('This export belongs to a different guild.');
  const {memberCount,members}=snapshot;
  if (!Array.isArray(members)||!Number.isInteger(memberCount)||memberCount<1||memberCount>500||members.length!==memberCount) {
    throw new Error('The declared member count must match all rows in the export (1–500).');
  }
  const ids=new Set();
  return members.map((row,index)=>{
    const {playerId,name,rank,power,fcLevel,castleLevelCode}=row??{};
    const invalid=message=>new Error('Player row '+(index+1)+' · '+message);
    if (typeof playerId!=='string'||!/^[1-9]\d{0,31}$/.test(playerId)) throw invalid('Invalid player ID.');
    if (ids.has(playerId)) throw invalid('Duplicate player ID.');
    if (typeof name!=='string'||!name.trim()||name.trim().length>80) throw invalid('Invalid player name.');
    if (!Number.isInteger(rank)||rank<1||rank>5) throw invalid('Rank must be between 1 and 5.');
    if (!Number.isSafeInteger(power)||power<1) throw invalid('Power must be a positive whole number.');
    if (fcLevel!==null&&fcLevel!==0&&!isForticlad(fcLevel)) throw invalid('FC must be between 0 and 9.');
    if (castleLevelCode!==undefined&&(!Number.isSafeInteger(castleLevelCode)||castleLevelCode<1)) throw invalid('Invalid castle level code.');
    ids.add(playerId);
    return {playerId,name:name.trim(),rank:'R'+rank,power,forticlad:fcLevel};
  });
}

export function checkMeasurementDay(day, today=localDay()) {
  const date=new Date(day+'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(+date)||date.toISOString().slice(0,10)!==day||day>today) {
    throw new Error('Choose the date the data was collected, up to today.');
  }
}

export async function snapshotDigest(rows) {
  const sorted=[...rows].sort((a,b)=>a.playerId.localeCompare(b.playerId));
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(sorted)));
  return Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');
}

export function reviewGuildSnapshot(state,rows,day) {
  const latest=powerDays(state).at(-1);
  const historical=latest!==undefined&&day<latest;
  const byName=new Map(), byPlayerId=new Map(), duplicateIds=new Set(), reserved=new Set(), incomingCounts=new Map();
  for (const member of state.members) {
    const name=key(member.name);
    if (!byName.has(name)) byName.set(name,[]);
    byName.get(name).push(member);
    if (member.playerId) {
      if (byPlayerId.has(member.playerId)) duplicateIds.add(member.playerId);
      byPlayerId.set(member.playerId,member);
    }
  }
  for (const row of rows) {
    const name=key(row.name);
    incomingCounts.set(name,(incomingCounts.get(name)??0)+1);
  }
  const matches=rows.map(row=>{
    const name=key(row.name), candidates=byName.get(name)??[];
    const member=byPlayerId.get(row.playerId)??(
      candidates.length===1&&incomingCounts.get(name)===1&&!candidates[0].playerId ? candidates[0] : null);
    if (member) reserved.add(member.id);
    return {row,member,ambiguous:duplicateIds.has(row.playerId)||(!member&&candidates.length>0)};
  });
  return {
    historical,matches,
    candidates:state.members.filter(m=>!m.playerId&&!reserved.has(m.id)).sort((a,b)=>a.name.localeCompare(b.name,'pl')),
    previousPower:lookupPower(state,historical?day:latest),
    hasSavedDay:Boolean(state.power?.days[day]),
  };
}

export function resolveGuildSnapshot(state,review,choices) {
  const eligible=new Map(review.candidates.map(member=>[member.id,member]));
  const used=new Set();
  const entries=review.matches.map(({row,member})=>{
    const choice=choices.get(row.playerId);
    if (!member) {
      if (choice===(review.historical?'skip':'new')) return {row,member:null,skip:review.historical};
      member=eligible.get(choice);
      if (!member) throw new Error('Review the unmatched players before saving.');
    }
    if (used.has(member.id)) throw new Error('Assign each saved profile to only one player.');
    used.add(member.id);
    return {row,member,skip:false};
  });
  const missing=review.historical?[]:state.members.filter(member=>!member.leftGuild&&!used.has(member.id));
  return {entries,missing};
}

export function applyGuildSnapshot(state,review,resolved,{day,digest,markMissing}) {
  const data=state.power??={ids:[],days:{}};
  const prior=data.days[day];
  const values=review.historical?[...(prior?.values??[])]:[];
  const indices=new Map(data.ids.map((id,index)=>[id,index]));
  const members=new Map(state.members.map(member=>[member.id,member]));
  const rosterIds=new Set(markMissing?[]:resolved.missing.map(member=>member.id));
  for (const {row,member,skip} of resolved.entries) {
    if (skip) continue;
    let saved=members.get(member?.id);
    if (!review.historical) {
      if (!saved) {
        saved={id:crypto.randomUUID()};
        state.members.push(saved);
      }
      Object.assign(saved,{playerId:row.playerId,name:row.name,rank:row.rank,active:row.rank!=='R1'});
      if (row.forticlad!==null) saved.forticlad=row.forticlad;
      rosterIds.add(saved.id);
    }
    if (!indices.has(saved.id)) {
      indices.set(saved.id,data.ids.length);
      data.ids.push(saved.id);
    }
    values[indices.get(saved.id)]=row.power;
  }
  const report={expected:prior?.expected??review.matches.length,values};
  if (!review.historical) {
    report.expected=review.matches.length;
    report.rosterIds=[...rosterIds];
  } else if (Array.isArray(prior?.rosterIds)) {
    report.rosterIds=prior.rosterIds;
  } else {
    const priorIds=(prior?.values??[]).flatMap((value,i)=>Number.isFinite(value)&&value>0&&data.ids[i]?[data.ids[i]]:[]);
    if (!prior?.historicalOnly&&priorIds.length>0&&priorIds.length===prior?.expected) report.rosterIds=priorIds;
    else report.historicalOnly=true;
  }
  data.days[day]=report;
  ((state.guildSnapshotReceipts??={})[day]??=[]).push(digest);
}
