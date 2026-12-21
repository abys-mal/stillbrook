import { renderMidi } from './midi';

self.onmessage = (event: MessageEvent<ArrayBuffer>) => {
  try {
    self.postMessage(renderMidi(event.data));
  } catch {
    self.postMessage(null);
  }
};
