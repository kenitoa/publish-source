import type { GameState } from './game';
import { createEconomyExtension } from './economy-extension';
import { assertGameState, assertLegacyGameState } from './save-validation';

/** Pure additive upgrade. Invalid/future snapshots never turn into new games. */
export function migrateGameState(value: unknown): GameState {
  if(value!==null&&typeof value==='object'&&Object.hasOwn(value,'schemaVersion')&&(value as Record<string,unknown>)['schemaVersion']===2){assertGameState(value);return structuredClone(value);}
  assertLegacyGameState(value);
  const legacy=structuredClone(value);
  const state:GameState={...legacy,schemaVersion:2,economyVersion:'1.1',contentVersion:'1.1',extension:createEconomyExtension(legacy.company),progress:{...legacy.progress,settings:{...legacy.progress.settings,musicVolume:1,effectsVolume:1,storyAutoAdvance:false,quickMenuIds:['staff','products']}}};
  assertGameState(state);return state;
}
