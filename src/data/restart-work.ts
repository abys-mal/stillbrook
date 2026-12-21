const pending = new Set<Promise<unknown>>();
const checkpoints = new Set<() => void | Promise<void>>();
const drafts = new Set<() => boolean>();
let settling = false;
let sealed = false;

export function hasRestartDrafts() { return [...drafts].some((dirty) => dirty()); }
export function restartWritesBlocked() { return sealed; }

export function watchRestartDraft(dirty: () => boolean) {
  drafts.add(dirty);
  return () => { drafts.delete(dirty); };
}

export function checkpointBeforeRestart(save: () => void | Promise<void>) {
  checkpoints.add(save);
  return () => { checkpoints.delete(save); };
}

export function trackWork<T>(task: Promise<T>): Promise<T> {
  pending.add(task);
  const clear = () => { pending.delete(task); };
  void task.then(clear, clear);
  return task;
}

export async function writeWork<T>(write: () => Promise<T>): Promise<T> {
  if (sealed) throw Error("restart-preparing");
  return trackWork(write());
}

export async function settleForRestart(signal: AbortSignal) {
  if (settling) throw Error("update-busy");
  settling = true;
  const release = () => { sealed = settling = false; };
  let abort: () => void = () => {};
  try {
    signal.throwIfAborted();
    if (hasRestartDrafts()) throw Error("update-dirty");
    const cancelled = new Promise<never>((_, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
    });
    const drafts = [...checkpoints].map((save) => Promise.resolve().then(save));
    await Promise.race([Promise.all([...pending, ...drafts]), cancelled]);
    while (pending.size) await Promise.race([Promise.all([...pending]), cancelled]);
    signal.throwIfAborted();
    if (hasRestartDrafts()) throw Error("update-dirty");
    sealed = true;
    return release;
  } catch (error) {
    release();
    throw error;
  } finally { signal.removeEventListener("abort", abort); }
}
