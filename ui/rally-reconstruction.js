import {calculateHeroAndEeAdd,calculateRallyRobotAdd,addMatrix,cells} from './rally-bonuses.js';

const mappingVersion=1;
const round=value=>Number(value.toFixed(2));

export function reconstructRally(row,beforeMulti) {
  if (row.side.toLowerCase()!=='attack'||![6003,6009].includes(row.reportType)||
      !('heroes' in row||'robot' in row)) return null;
  try {
    if (!cells.every(({type,stat})=>Number.isFinite(beforeMulti?.[type]?.[stat]))) {
      throw new Error('Incomplete pre-MULTI stats');
    }
    const {heroes,ee}=calculateHeroAndEeAdd(row.heroes);
    const robotAbsent=row.robot===null&&(row.robotStatus==='absent'||row.robotPresent===false);
    if (!robotAbsent&&!(Number.isSafeInteger(row.robot?.armorId)&&row.robot.armorId>0&&
        Number.isSafeInteger(row.robot.level)&&row.robot.level>0&&row.robot.attributesRaw?.length)) {
      throw new Error('Incomplete robot data');
    }
    const robot=calculateRallyRobotAdd(robotAbsent?[]:row.robot.attributesRaw);
    if (robot.outsideMatrix.some(attribute=>attribute.effectAttr!==300077)) {
      throw new Error('Unmapped robot attribute');
    }
    const gearRaw=row.equipmentAttrsRaw;
    const validGear=gearRaw&&typeof gearRaw==='object'&&!Array.isArray(gearRaw)&&
      Object.entries(gearRaw).every(([id,value])=>/^\d+$/.test(id)&&Number.isFinite(value));
    const gear=validGear?addMatrix(gearRaw):null;
    const withGear={}, withoutGear=gear?{}:null;
    for (const {type,stat} of cells) {
      const value=beforeMulti[type][stat]-heroes[type][stat]-ee[type][stat]-robot.add[type][stat];
      if (!Number.isFinite(value)) throw new Error('Invalid reconstructed value');
      (withGear[type]??={})[stat]=round(value);
      if (gear) (withoutGear[type]??={})[stat]=round(value-gear[type][stat]);
    }
    return {mappingVersion,withGear,withoutGear};
  } catch {
    return {mappingVersion,withGear:null};
  }
}
