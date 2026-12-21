// Keep the timeline and speech intact. Remove rumble below speech fundamentals,
// then gently lower the level of quiet gaps with lookahead for adjacent consonants.
export function cleanSpeech(samples: Float32Array, rate: number) {
  const interval = Math.round(rate * .02);
  const levels = new Float32Array(Math.ceil(samples.length / interval));
  const angle = 2 * Math.PI * 55 / rate;
  const cosine = Math.cos(angle);
  const alpha = Math.sin(angle) / Math.SQRT2;
  const gain = (1 + cosine) / (2 * (1 + alpha));
  const a1 = -2 * cosine / (1 + alpha), a2 = (1 - alpha) / (1 + alpha);
  let z1 = 0, z2 = 0;
  for (let frame = 0; frame < levels.length; frame++) {
    const start = frame * interval;
    const end = Math.min(samples.length, start + interval);
    let power = 0;
    for (let i = start; i < end; i++) {
      const input = samples[i], output = input * gain + z1;
      z1 = -2 * input * gain - a1 * output + z2;
      z2 = input * gain - a2 * output;
      samples[i] = output;
      power += output * output;
    }
    levels[frame] = Math.sqrt(power / (end - start));
  }
  // Exact digital silence and codec padding do not describe room noise.
  const used = levels.filter((level) => level > .0001).sort();
  if (used.length < 50) return samples;
  const floor = used[Math.floor(used.length * .2)];
  const voice = used[Math.floor(used.length * .8)];
  if (floor < .0008 || floor * 8 > voice) return samples;
  const quiet = floor * 1.3;
  const speech = Math.min(voice * .31, floor * 3.2);
  let previous = 1;
  for (let frame = 0; frame < levels.length; frame++) {
    const start = frame * interval;
    const end = Math.min(samples.length, start + interval);
    const peak = Math.max(levels[frame], levels[Math.min(frame + 1, levels.length - 1)]);
    const ratio = Math.min(1, Math.max(0, (peak - quiet) / (speech - quiet)));
    const target = .5 + .5 * ratio * ratio * (3 - 2 * ratio);
    const next = target > previous ? target : previous + (target - previous) * .35;
    for (let i = start; i < end; i++) samples[i] *= previous + (next - previous) * (i - start + 1) / interval;
    previous = next;
  }
  return samples;
}
