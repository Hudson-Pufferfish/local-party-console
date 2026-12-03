import { Show, type VoidComponent } from 'solid-js';
import type { RoomPhase } from '@shared/engine/net';

export function canQuitController(joined: boolean, phase: RoomPhase): boolean {
  return joined && phase === 'lobby';
}

export interface OwnPressGuard {
  down: () => void;
  cancel: () => void;
  accept: (clickDetail: number) => boolean;
}

export function createOwnPressGuard(): OwnPressGuard {
  let armed = false;
  return {
    down() {
      armed = true;
    },
    cancel() {
      armed = false;
    },
    accept(clickDetail) {
      const ok = armed || clickDetail === 0;
      armed = false;
      return ok;
    },
  };
}

export const QuitButton: VoidComponent<{
  visible: boolean;
  disabled?: boolean;
  onQuit: () => void;
}> = (props) => {
  const guard = createOwnPressGuard();
  return (
    <Show when={props.visible}>
      <button
        type="button"
        class="quit-btn"
        aria-label="Quit room"
        disabled={props.disabled === true}
        onPointerDown={() => {
          guard.down();
        }}
        onPointerCancel={() => {
          guard.cancel();
        }}
        onMouseDown={(event) => {
          event.preventDefault();
        }}
        onClick={(event) => {
          if (!guard.accept(event.detail)) return;
          if (props.disabled === true) return;
          props.onQuit();
        }}
      >
        QUIT
      </button>
    </Show>
  );
};
