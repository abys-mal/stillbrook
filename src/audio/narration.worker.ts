import { cleanSpeech } from './speech-cleanup';
import { monoWave } from './wave';

self.onmessage = (event: MessageEvent<{ samples: Float32Array; rate: number }>) => {
  const { samples, rate } = event.data;
  self.postMessage(monoWave(cleanSpeech(samples, rate), rate));
};
