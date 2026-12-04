import './screen.css';
import type { PlayerSlot, ScreenGameRuntime } from '@shared/engine/contracts';
import { bannerCopy } from './banner.ts';
import { buildFuseStateEnvelope, buildFuseRehydrateEvents, createFuseBoxEventsDiff } from './events.ts';
import { levelsForMask, standbyBotLevel, writeHeuristic } from './heuristic.ts';
import { createFuseBoxRenderer } from './renderer.ts';
import { createFuseBoxRoundRanking } from './round-ranking.ts';
import { scoreboardHeader, scoreboardRows, scoreRules } from './scoreboard.ts';
import { createFuseBoxSimulation } from './simulation.ts';

export function createFuseBoxScreenRuntime(): ScreenGameRuntime {
  const eventsFromHeaderDiff = createFuseBoxEventsDiff();
  return {
    createSim: () => createFuseBoxSimulation(),
    eventsFromHeaderDiff,
    rehydrateEvent: (state: Float32Array) => buildFuseStateEnvelope(state),
    rehydrateEvents: (state: Float32Array, slot: number) => buildFuseRehydrateEvents(state, slot),
    createRenderer: createFuseBoxRenderer,
    writeBotInput: writeHeuristic,
    botLevels: levelsForMask,
    standbyBotLevel,
    scoreboardHeader: (state: Float32Array) => scoreboardHeader(state),
    scoreboardRows: (
      state: Float32Array,
      names: readonly string[],
      players?: readonly PlayerSlot[],
    ) => scoreboardRows(state, names, players),
    scoreRules: (state: Float32Array) => scoreRules(state),
    bannerCopy: (state: Float32Array, names: readonly string[]) => bannerCopy(state, names),
    rematchEventType: 'fuse:rematch',
    createRoundRanking: createFuseBoxRoundRanking,
  };
}
