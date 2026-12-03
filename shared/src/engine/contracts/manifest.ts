import type { ControllerOrientation } from '../../platform/touch/index.ts';

export type { ControllerOrientation };

export type ButtonBit = 0 | 1 | 2 | 3;

export type ButtonGlyph = 'A' | 'B' | 'X' | 'Y';

export type ButtonKind = 'tap' | 'hold';

export interface ButtonSpec {
  readonly bit: ButtonBit;
  readonly glyph: ButtonGlyph;
  readonly label: string;
  readonly kind: ButtonKind;
  readonly cooldownMs?: number;
  readonly hapticMs?: number;
}

export type ControllerLayout =
  | {
      readonly preset: 'stick-single';
      readonly buttons: readonly [ButtonSpec];
    }
  | {
      readonly preset: 'stick-diamond';
      readonly buttons: readonly [ButtonSpec, ButtonSpec, ButtonSpec, ButtonSpec];
    }
  | {
      readonly preset: 'tap-only';
      readonly buttons: readonly [ButtonSpec];
    };

export type ScreenViewTarget = 'holistic' | 'team-1' | 'team-2' | 'team-3' | 'team-4';

export interface PlayerSlot {
  index: number;
  name: string;
  color: string;
  teamId: number | null;
  connected: boolean;
}

export type GameViewConfig =
  | {
      mode: 'holistic';
      inputBufferMode: 'zero-buffer' | 'adaptive-1tick';
    }
  | {
      mode: 'team-exclusive';
      requiredTeams: number;
      allowHolisticSpectator: boolean;
      inputBufferMode: 'zero-buffer' | 'adaptive-1tick';
    };

export interface GameManifest {
  id: string;
  title: string;
  minPlayers: number;
  maxPlayers: number;
  supportsTeams: boolean;
  maxTeams: number;
  supportsBots: boolean;
  rendererType: 'phaser-2d' | 'three-3d';
  viewConfig: GameViewConfig;
  supportedOrientations?: readonly ControllerOrientation[];
  controllerLayout: ControllerLayout;
  themeTokens: Record<string, string>;
}

export interface GameDefinition {
  manifest: GameManifest;
}
