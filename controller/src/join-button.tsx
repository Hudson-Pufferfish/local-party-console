import type { VoidComponent } from 'solid-js';

export const JoinButton: VoidComponent<{
  disabled?: boolean;
  onJoin: () => void;
}> = (props) => {
  return (
    <button
      type="button"
      class="arcade-button join-btn"
      disabled={props.disabled === true}
      onPointerDown={(event) => {
        event.preventDefault();
      }}
      onClick={() => {
        if (props.disabled === true) return;
        props.onJoin();
      }}
    >
      JOIN
    </button>
  );
};
