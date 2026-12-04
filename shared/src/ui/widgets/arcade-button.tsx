import { createEffect, onCleanup, type VoidComponent } from 'solid-js';
import { parseCssColorToHex, pickContrastInk } from '../theme-provider.ts';
import { bindArcadeButton, type ArcadeButtonBinding } from './arcade-button-press.ts';

export const ArcadeButton: VoidComponent<{
  label: string;
  color?: string;
  ink?: string;
  disabled?: boolean;
  onPressedChange: (pressed: boolean, timeStamp: number) => void;
}> = (props) => {
  let binding: ArcadeButtonBinding | undefined;

  createEffect(
    () => Boolean(props.disabled),
    (disabled) => {
      if (disabled) binding?.release();
    },
  );

  onCleanup(() => {
    binding?.unbind();
    binding = undefined;
  });

  const buttonStyle = () => {
    const raw = props.color;
    if (raw === undefined || raw === '') {
      return props.ink !== undefined ? { color: props.ink } : undefined;
    }
    const resolvedInk = props.ink ?? (parseCssColorToHex(raw) !== null ? pickContrastInk(raw) : undefined);
    return resolvedInk !== undefined ? { background: raw, color: resolvedInk } : { background: raw };
  };

  return (
    <button
      ref={(el) => {
        binding?.unbind();
        binding = bindArcadeButton(el, {
          isDisabled: () => Boolean(props.disabled),
          onPressedChange: (pressed, timeStamp) => props.onPressedChange(pressed, timeStamp),
        });
      }}
      type="button"
      class="arcade-button"
      disabled={props.disabled}
      style={buttonStyle()}
    >
      {props.label}
    </button>
  );
};
