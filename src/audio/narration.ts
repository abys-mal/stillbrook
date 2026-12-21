export async function quieterNarration(original: Blob, signal: AbortSignal) {
  const context = new OfflineAudioContext(1, 1, 32000);
  const bytes = await original.arrayBuffer();
  signal.throwIfAborted();
  const decoded = await context.decodeAudioData(bytes);
  signal.throwIfAborted();
  // Fall back to the original for unusually long files or a non-mono source.
  if (!decoded.length || decoded.duration > 20 * 60 || decoded.numberOfChannels !== 1) return;
  const samples = new Float32Array(decoded.getChannelData(0));
  const worker = new Worker(new URL('./narration.worker.ts', import.meta.url), { type: 'module' });
  const stopped = () => worker.terminate();
  try {
    return await new Promise<Blob>((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      worker.onmessage = ({ data }) => data instanceof Blob ? resolve(data) : reject(Error('narration'));
      worker.onerror = () => reject(Error('narration'));
      worker.postMessage({ samples, rate: decoded.sampleRate }, [samples.buffer]);
    });
  } finally { stopped(); }
}
