import { PLAYER_COLORS } from '../../ui/player-colors.ts';
import type { ArbiterSlotLayout } from './match-arbiter.ts';

const MAX_TAG_LENGTH = 6;
const FALLBACK_SEPARATORS = ['-', '#', '_', '.'] as const;

interface ParsedTag {
  readonly base: string;
  readonly full: string;
}

function parseTag(name: string, slot: number): ParsedTag {
  const raw = name.trim().toUpperCase();
  let hasAlnum = false;
  let full = '';
  for (let index = 0; index < raw.length; index += 1) {
    const code = raw.charCodeAt(index);
    if ((code >= 48 && code <= 57) || (code >= 65 && code <= 90)) {
      hasAlnum = true;
    }
    if (code >= 32 && code <= 126) {
      full += raw.charAt(index);
    }
  }
  if (!hasAlnum) {
    const fallback = `P${slot + 1}`;
    return { base: fallback, full: fallback };
  }
  const base = full.slice(0, MAX_TAG_LENGTH).trim();
  if (base.length === 0) {
    const fallback = `P${slot + 1}`;
    return { base: fallback, full: fallback };
  }
  return { base, full };
}

function baseShortTag(name: string, slot: number): string {
  return parseTag(name, slot).base;
}

function pickFallbackTag(base: string, slot: number, taken: ReadonlySet<string>): string {
  const num = String(slot + 1);
  for (const sep of FALLBACK_SEPARATORS) {
    const suffix = `${sep}${num}`;
    if (suffix.length <= MAX_TAG_LENGTH) {
      const prefix = base.slice(0, Math.min(base.length, MAX_TAG_LENGTH - suffix.length)).trimEnd();
      const candidate = `${prefix}${suffix}`;
      if (!taken.has(candidate)) return candidate;
    }
  }
  const slotTag = `P${num}`.slice(0, MAX_TAG_LENGTH);
  if (!taken.has(slotTag)) return slotTag;
  for (let counter = 1; ; counter += 1) {
    const suffix = `#${counter.toString(36).toUpperCase()}`;
    const prefix = base.slice(0, Math.max(0, MAX_TAG_LENGTH - suffix.length)).trimEnd();
    const candidate = `${prefix}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
}

export function disambiguateTags(names: readonly string[]): string[] {
  const count = names.length;
  if (count === 0) return [];

  const parsed: Array<ParsedTag | undefined> = new Array(count);
  const groups = new Map<string, number[]>();
  const vacantSlots: number[] = [];
  for (let slot = 0; slot < count; slot += 1) {
    const rawName = names[slot] ?? '';
    if (rawName.trim() === '') {
      vacantSlots.push(slot);
      continue;
    }
    const entry = parseTag(rawName, slot);
    parsed[slot] = entry;
    const list = groups.get(entry.base);
    if (list === undefined) {
      groups.set(entry.base, [slot]);
    } else {
      list.push(slot);
    }
  }

  const result: string[] = new Array(count);
  const taken = new Set<string>();
  const collisions: Array<{ base: string; slots: number[] }> = [];

  for (const [base, slots] of groups) {
    if (slots.length === 1) {
      const slot = slots[0]!;
      result[slot] = base;
      taken.add(base);
    } else {
      collisions.push({ base, slots });
    }
  }

  for (const { base, slots } of collisions) {
    let unresolved = slots;
    let maxLen = 0;
    for (const slot of unresolved) {
      const len = parsed[slot]!.full.length;
      if (len > maxLen) maxLen = len;
    }

    const prefix = base.slice(0, MAX_TAG_LENGTH - 1);

    for (let k = MAX_TAG_LENGTH - 1; k < maxLen && unresolved.length > 1; k += 1) {
      const candidates = new Map<number, string>();
      const candidateCounts = new Map<string, number>();
      let firstCandidate: string | undefined;
      let anyDiff = false;

      for (const slot of unresolved) {
        const full = parsed[slot]!.full;
        const ch = k < full.length ? full.charAt(k) : '';
        const candidate = ch !== '' && ch !== ' '
          ? `${prefix}${ch}`.trimEnd()
          : base;
        candidates.set(slot, candidate);
        candidateCounts.set(candidate, (candidateCounts.get(candidate) ?? 0) + 1);
        if (firstCandidate === undefined) {
          firstCandidate = candidate;
        } else if (candidate !== firstCandidate) {
          anyDiff = true;
        }
      }

      if (!anyDiff) continue;

      const nextUnresolved: number[] = [];
      for (const slot of unresolved) {
        const candidate = candidates.get(slot)!;
        if (candidateCounts.get(candidate) === 1 && !taken.has(candidate)) {
          result[slot] = candidate;
          taken.add(candidate);
        } else {
          nextUnresolved.push(slot);
        }
      }
      unresolved = nextUnresolved;
    }

    for (const slot of unresolved) {
      const fallback = pickFallbackTag(base, slot, taken);
      result[slot] = fallback;
      taken.add(fallback);
    }
  }

  for (const slot of vacantSlots) {
    const fallbackBase = `P${slot + 1}`;
    const tag = fallbackBase.length <= MAX_TAG_LENGTH && !taken.has(fallbackBase)
      ? fallbackBase
      : pickFallbackTag(fallbackBase, slot, taken);
    result[slot] = tag;
    taken.add(tag);
  }

  return result;
}

export function shortTag(name: string, slot: number, allNames?: readonly string[]): string {
  if (allNames !== undefined && allNames.length > 0) {
    return disambiguateTags(allNames)[slot] ?? baseShortTag(name, slot);
  }
  return baseShortTag(name, slot);
}

export interface ScoreRow {
  readonly slot: number;
  readonly color: string;
  readonly name: string;
  readonly score: number | string;
  readonly status?: 'LIVE' | 'AWAY';
  readonly ratio?: number;
}

export interface ScorePlayerStatus {
  readonly index: number;
  readonly connected: boolean;
}

export interface ScoreRuleRow {
  readonly label: string;
  readonly value: string;
}

export interface ScoreRules {
  readonly guide?: readonly string[];
  readonly rows: readonly ScoreRuleRow[];
}

export const ORDINALS = ['1ST', '2ND', '3RD', '4TH', '5TH', '6TH', '7TH', '8TH'] as const;

const FALLBACK_COLOR = '#111111';

export function thresholdHeader(count: number, target: number, suddenDeath: boolean): string {
  if (count < 2) return '';
  if (suddenDeath) return 'SUDDEN DEATH';
  return `THRESHOLD: ${target}`;
}

export function placementScoreRules(
  count: number,
  guide: readonly string[],
  suddenDeath: boolean,
): ScoreRules | null {
  if (count < 2) return null;
  if (suddenDeath) {
    return { guide, rows: [{ label: ORDINALS[0], value: '+1 PTS' }] };
  }
  const rows: ScoreRuleRow[] = [];
  for (let rank = 1; rank <= count; rank += 1) {
    rows.push({
      label: ORDINALS[rank - 1] ?? `${rank}TH`,
      value: `+${count - rank} PTS`,
    });
  }
  return { guide, rows };
}

export function buildScoreboardRows(
  state: Float32Array,
  layout: ArbiterSlotLayout,
  names: readonly string[],
  players?: readonly ScorePlayerStatus[],
): ScoreRow[] {
  const tags = disambiguateTags(names);
  const rows: ScoreRow[] = [];
  for (let index = 0; index < layout.slots; index += 1) {
    if (!layout.includeSlot(state, index)) continue;
    const score = layout.scoreAt(state, index);
    const tag = tags[index] ?? shortTag(names[index] ?? '', index);
    const player = players?.find((entry) => entry.index === index);
    if (player === undefined) {
      rows.push({
        slot: index,
        color: PLAYER_COLORS[index] ?? FALLBACK_COLOR,
        name: tag,
        score,
      });
    } else {
      rows.push({
        slot: index,
        color: PLAYER_COLORS[index] ?? FALLBACK_COLOR,
        name: tag,
        score,
        status: player.connected ? 'LIVE' : 'AWAY',
      });
    }
  }
  return rows;
}
