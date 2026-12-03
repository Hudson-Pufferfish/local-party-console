export interface AudioUnlock {
  resume(): void;
  close(): void;
}

/**
 * Opens one `AudioContext` and plays a silent oscillator (gain 0.0001) so the
 * browser keeps the audio output open. A `pointerdown` on `window` resumes the
 * context if the browser suspended it. If `AudioContext` is missing or throws,
 * the handle is a no-op.
 */
export function createAudioUnlock(): AudioUnlock {
  let audio: AudioContext | null = null;

  function resume(): void {
    if (audio !== null && audio.state === 'suspended') void audio.resume();
  }

  try {
    const Ctx = window.AudioContext;
    audio = new Ctx();
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    gain.gain.value = 0.0001;
    osc.connect(gain);
    gain.connect(audio.destination);
    osc.start();
    window.addEventListener('pointerdown', resume);
  } catch {
    audio = null;
  }

  return {
    resume,
    close(): void {
      window.removeEventListener('pointerdown', resume);
      void audio?.close();
    },
  };
}
