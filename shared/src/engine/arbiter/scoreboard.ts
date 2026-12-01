export function shortTag(name: string, slot: number): string {
  const raw = name.trim().toUpperCase();
  let hasAlnum = false;
  let tag = '';
  for (let index = 0; index < raw.length; index += 1) {
    const code = raw.charCodeAt(index);
    if ((code >= 48 && code <= 57) || (code >= 65 && code <= 90)) {
      hasAlnum = true;
    }
    if (code >= 32 && code <= 126 && tag.length < 6) {
      tag += raw.charAt(index);
    }
    if (hasAlnum && tag.length === 6) break;
  }
  if (!hasAlnum) return `P${slot + 1}`;
  const trimmed = tag.trim();
  return trimmed.length > 0 ? trimmed : `P${slot + 1}`;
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
