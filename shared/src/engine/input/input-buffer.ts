export function seqAccepted(last: number | null, seq: number): boolean {
  if (last === null) return true;
  const delta = (seq - last) & 0xffff;
  return delta >= 1 && delta <= 32767;
}
