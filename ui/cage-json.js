import {sum} from './model.js';

const localTime=new Intl.DateTimeFormat('sv-SE',{
  timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit',
  hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'
});
const positiveId=value=>typeof value==='string'&&/^[1-9]\d{0,31}$/.test(value);
const validNumber=value=>Number.isSafeInteger(value)&&value>=0;
const sessionKey=session=>session.date+'|'+session.group;

function cageJsonServerStartIso(session) {
  if (!session.eventTimeUtc||!session.reportAt) return '';
  const localEnd=Date.parse(session.reportAt+'Z');
  if (!Number.isFinite(localEnd)) return '';
  const minute=60_000;
  return new Date((Math.round(localEnd/minute)-210)*minute).toISOString();
}

export function cageJsonServerStart(session) {
  const start=cageJsonServerStartIso(session);
  if (!start) return '';
  const clock=start.slice(11,16);
  return start.slice(0,10)===session.date?clock:start.slice(0,10)+' '+clock;
}

export function parseCageJson(text,members,resolveName) {
  let payload;
  try {payload=JSON.parse(text.replace(/^\uFEFF/,''));}
  catch {throw new Error('This file is not valid JSON.');}
  if (payload?.contract!=='CageResults-v1'||!Array.isArray(payload.sessions)||!payload.sessions.length||payload.sessions.length>100) {
    throw new Error('Choose a CageResults-v1 export with 1–100 sessions.');
  }
  const membersByGameId=new Map(members.filter(member=>member.playerId).map(member=>[member.playerId,member.id]));
  const membersById=new Map(members.map(member=>[member.id,member]));
  const datesAndGroups=new Set(), mailIds=new Set();
  return payload.sessions.map((row,index)=>{
    const fail=message=>{throw new Error('Session '+(index+1)+' · '+message);};
    const {mailId,eventTimeUtc,cageNumber,rallies,participants,totalDamage,players}=row??{};
    if (row?.guildId!=='156000024'||row?.serverId!==312) fail('The export belongs to another guild or server.');
    if (!positiveId(mailId)||mailIds.has(mailId)) fail('Invalid or duplicate mail ID.');
    mailIds.add(mailId);
    const time=new Date(eventTimeUtc);
    if (typeof eventTimeUtc!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(eventTimeUtc)||
      !Number.isFinite(+time)||time.toISOString().slice(0,19)!==eventTimeUtc.slice(0,19)) fail('Invalid UTC event time.');
    if (![1,2].includes(cageNumber)) fail('Cage must be 1 or 2.');
    if (![rallies,participants,totalDamage].every(validNumber)||!Array.isArray(players)||players.length>participants||players.length>500) {
      fail('Check the rally count, participants, damage total and ranking.');
    }
    const parts=Object.fromEntries(localTime.formatToParts(time).map(({type,value})=>[type,value]));
    const endingDay=parts.year+'-'+parts.month+'-'+parts.day;
    const session={group:cageNumber,rallies,participants,damage:totalDamage,
      reportAt:endingDay+'T'+parts.hour+':'+parts.minute+':'+parts.second,eventTimeUtc:time.toISOString()};
    session.date=cageJsonServerStartIso(session).slice(0,10);
    const key=sessionKey(session);
    if (datesAndGroups.has(key)) fail('The file contains more than one ranking for the same date and Cage.');
    datesAndGroups.add(key);

    const ranks=new Set(), playerIds=new Set(), linkedIds=new Set();
    session.ranking=players.map((player,playerIndex)=>{
      const {rank,playerId,name,damage}=player??{};
      if (!validNumber(rank)||rank<1||rank>participants||ranks.has(rank)||!positiveId(playerId)||
          playerIds.has(playerId)||typeof name!=='string'||!name.trim()||name.trim().length>80||!validNumber(damage)) {
        fail('Invalid or duplicate player at row '+(playerIndex+1)+'.');
      }
      ranks.add(rank);
      playerIds.add(playerId);
      const byName=membersById.get(resolveName(members,name));
      const memberId=membersByGameId.get(playerId)??(byName&&!byName.playerId?byName.id:null);
      if (memberId&&linkedIds.has(memberId)) fail('More than one result matches the same member profile.');
      if (memberId) linkedIds.add(memberId);
      return {rank,name:name.trim(),damage,memberId};
    }).sort((a,b)=>a.rank-b.rank);
    if (!Number.isSafeInteger(sum(session.ranking.map(player=>player.damage)))) fail('Damage sum exceeds the supported range.');
    return session;
  });
}

export function reviewCageJson(sessions,existing,overlap) {
  const indexed=new Map(existing.map(session=>[sessionKey(session),session]));
  const staged=new Map(indexed);
  const incomingKeys=new Set(sessions.map(sessionKey));
  const reviewed=sessions.map(session=>{
    const key=sessionKey(session);
    const endingKey=sessionKey({...session,date:session.reportAt.slice(0,10)});
    const legacy=indexed.get(endingKey);
    const moved=legacy&&endingKey!==key&&!incomingKeys.has(endingKey)&&legacy.eventTimeUtc===session.eventTimeUtc;
    const previous=indexed.get(key)??(moved?legacy:undefined);
    if (previous&&sessionKey(previous)!==key) staged.delete(sessionKey(previous));
    staged.set(key,session);
    return {session,previous};
  });
  return reviewed.map(({session,previous})=>{
    const identical=previous&&['date','rallies','participants','damage','eventTimeUtc'].every(field=>previous[field]===session[field])&&
      previous.ranking.length===session.ranking.length&&session.ranking.every((row,i)=>
        ['rank','name','damage','memberId'].every(field=>(row[field]??null)===(previous.ranking[i][field]??null)));
    const paired=staged.get(sessionKey({...session,group:3-session.group}));
    return {session,previous,identical,
      overlap:paired?overlap(session.ranking,paired.ranking):[],
      total:sum(session.ranking.map(row=>row.damage)),
      unmatched:session.ranking.filter(row=>!row.memberId).map(row=>row.name)};
  });
}
