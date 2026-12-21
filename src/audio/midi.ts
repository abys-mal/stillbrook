import { monoWave } from './wave';

// A bounded Standard MIDI File reader for melodic accompaniment. Channels share a
// soft, polyphonic keyboard voice; channel 10 percussion is intentionally silent.
interface Note { tick: number; end: number; key: number; velocity: number }
interface Tempo { tick: number; micros: number }

export function renderMidi(buffer: ArrayBuffer) {
  if (buffer.byteLength < 22 || buffer.byteLength > 1024 * 1024) throw Error('midi-size');
  const view = new DataView(buffer);
  if (view.getUint32(0) !== 0x4d546864 || view.getUint32(4) !== 6 || view.getUint16(8) > 1) throw Error('midi-header');
  const tracks = view.getUint16(10);
  const division = view.getUint16(12);
  if (!tracks || tracks > 64 || !division || division & 0x8000) throw Error('midi-division');
  const notes: Note[] = [];
  const tempos: Tempo[] = [{ tick: 0, micros: 500_000 }];
  let offset = 14;
  for (let index = 0; index < tracks; index++) {
    if (view.getUint32(offset) !== 0x4d54726b) throw Error('midi-track');
    const end = offset + 8 + view.getUint32(offset + 4);
    offset += 8;
    if (end > view.byteLength) throw Error('midi-track');
    let tick = 0, status = 0;
    const active = new Map<number, Note>();
    const byte = () => {
      if (offset >= end) throw Error('midi-boundary');
      return view.getUint8(offset++);
    };
    const variable = () => {
      let number = 0;
      for (let i = 0; i < 4; i++) {
        const value = byte();
        number = number * 128 + (value & 127);
        if (value < 128) return number;
      }
      throw Error('midi-variable');
    };
    while (offset < end) {
      tick += variable();
      let event = byte();
      if (event < 128) { offset--; event = status; }
      if (event === 255) {
        const type = byte();
        const size = variable();
        if (type === 81 && size === 3) tempos.push({ tick, micros: byte() * 65536 + byte() * 256 + byte() });
        else offset += size;
      } else if (event === 240 || event === 247) {
        const size = variable();
        offset += size;
        status = 0;
      } else {
        if (event < 128 || event >= 240) throw Error('midi-event');
        status = event;
        const command = event >> 4;
        const channel = event & 15;
        const key = byte();
        const velocity = command === 12 || command === 13 ? 0 : byte();
        if (channel === 9 || (command !== 8 && command !== 9)) continue;
        const slot = channel * 128 + key;
        const prior = active.get(slot);
        if (prior) { prior.end = tick; active.delete(slot); notes.push(prior); }
        if (command === 9 && velocity) active.set(slot, { tick, end: tick, key, velocity });
        if (notes.length > 8000) throw Error('midi-notes');
      }
    }
    for (const note of active.values()) { note.end = tick; notes.push(note); }
    offset = end;
  }
  if (!notes.length || tempos.length > 1000) throw Error('midi-notes');
  tempos.sort((a, b) => a.tick - b.tick);
  let total = 0;
  const points = tempos.map((tempo, index) => {
    const previous = tempos[index - 1];
    if (previous) total += (tempo.tick - previous.tick) * previous.micros / division / 1e6;
    return { ...tempo, time: total };
  });
  const timeAt = (tick: number) => {
    const point = points.findLast((item) => item.tick <= tick)!;
    return point.time + (tick - point.tick) * point.micros / division / 1e6;
  };
  const duration = Math.max(...notes.map((note) => timeAt(note.end))) + .35;
  if (duration <= .35 || duration > 600) throw Error('midi-duration');

  const sampleRate = 24000;
  const frames = Math.ceil(duration * sampleRate);
  const audio = new Float32Array(frames);
  const waveSize = 2048;
  const waves = new Map<number, Float32Array>();
  const attack = Math.round(.014 * sampleRate);
  const release = Math.round(.14 * sampleRate);
  const decay = Math.exp(-1 / (.19 * sampleRate));
  let work = 0;
  for (const note of notes) {
    const start = Math.floor(timeAt(note.tick) * sampleRate);
    const length = Math.max(Math.round(.045 * sampleRate), Math.floor(timeAt(note.end) * sampleRate) - start);
    const finish = Math.min(length + release, frames - start);
    work += finish;
    if (work > 150_000_000) throw Error('midi-duration');
    const frequency = 440 * 2 ** ((note.key - 69) / 12);
    const increment = frequency * waveSize / sampleRate;
    const peak = .15 * Math.max(.1, note.velocity / 127);
    let wave = waves.get(note.key);
    if (!wave) {
      wave = Float32Array.from({ length: waveSize }, (_, index) => {
        const phase = index * 2 * Math.PI / waveSize;
        return Math.sin(phase) + (frequency * 2 < sampleRate / 2 ? .24 * Math.sin(phase * 2) : 0) +
          (frequency * 3 < sampleRate / 2 ? .08 * Math.sin(phase * 3) : 0);
      });
      waves.set(note.key, wave);
    }
    let phase = 0, tone = 1;
    for (let i = 0; i < finish; i++) {
      const envelope = i < attack ? i / attack : i < length ? 1 : (length + release - i) / release;
      audio[start + i] += wave[Math.floor(phase)] * envelope * (.59 + .41 * tone) * peak;
      phase += increment;
      if (phase >= waveSize) phase %= waveSize;
      tone *= decay;
    }
  }
  return monoWave(audio, sampleRate, (sample) => sample / (1 + .25 * Math.abs(sample)));
}
