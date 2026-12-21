import { expect, test } from 'vitest';
import { checkpointBeforeRestart, settleForRestart, watchRestartDraft, writeWork } from '../../src/data/restart-work';

test('restart drains writes and checkpoints, then freezes mutation until released', async () => {
  let completed!: () => void;
  const pending = new Promise<void>((resolve) => { completed = resolve; });
  const saved: string[] = [];
  const stop = checkpointBeforeRestart(() => writeWork(async () => { saved.push('memory draft'); }));
  const writing = writeWork(async () => { await pending; saved.push('annotation'); });
  const ready = settleForRestart(new AbortController().signal);
  expect(saved).toEqual([]);
  completed();
  const release = await ready;
  try {
    await writing;
    expect(saved.slice().sort()).toEqual(['annotation', 'memory draft']);
    await expect(writeWork(async () => { saved.push('late change'); })).rejects.toThrow('restart-preparing');
  } finally { release(); stop(); }
  await writeWork(async () => { saved.push('after retry'); });
  expect(saved.at(-1)).toBe('after retry');
});

test('dirty manual drafts and failed checkpoints postpone the restart without losing edits', async () => {
  const draft = { text: 'Unsaved note', saved: '' };
  const stop = watchRestartDraft(() => draft.text !== draft.saved);
  try {
    await expect(settleForRestart(new AbortController().signal)).rejects.toThrow('update-dirty');
    expect(draft.text).toBe('Unsaved note');
  } finally { stop(); }
  const stopCheckpoint = checkpointBeforeRestart(() => { throw Error('storage unavailable'); });
  try { await expect(settleForRestart(new AbortController().signal)).rejects.toThrow('storage unavailable'); }
  finally { stopCheckpoint(); }
  const release = await settleForRestart(new AbortController().signal);
  release();
});

test('cancelling a restart leaves an in-flight write intact and allows a retry', async () => {
  const controller = new AbortController();
  let completed!: (value: string) => void;
  const pending = new Promise<string>((resolve) => { completed = resolve; });
  const writing = writeWork(() => pending);
  const ready = settleForRestart(controller.signal);
  controller.abort();
  await expect(ready).rejects.toMatchObject({ name: 'AbortError' });
  completed('saved');
  expect(await writing).toBe('saved');
  const release = await settleForRestart(new AbortController().signal);
  release();
});
