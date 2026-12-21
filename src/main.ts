import './styles.css';
import { mount } from 'svelte';
import App from './App.svelte';
import { audioPlayer } from './audio/engine.svelte';
import { prepareData } from './data/start';
import { dataCopy } from './data/copy';
import { initialSettings } from './lib/profile';

const root = document.getElementById('app');
if (!root) throw new Error('Missing Stillbrook application root');
void prepareData().then(() => {
  audioPlayer.restore();
  mount(App, { target: root });
}).catch(async (error) => {
  const t = dataCopy(initialSettings(navigator.language).language);
  const conflict = String(error).includes('backup-conflict');
  const notice = document.createElement('p');
  notice.className = 'status error';
  notice.setAttribute('role', 'alert');
  notice.textContent = conflict ? t.conflictRetained : String(error).includes('backup-local-damaged') ? t.localRecoveryDamaged
    : String(error).includes('backup-lock-unavailable') ? t.lockUnavailable : t.recovery;
  const controls = document.createElement('div');
  controls.className = 'inline-actions';
  const control = (label: string, action: () => void) => {
    const button = document.createElement('button');
    button.className = 'button outline';
    button.textContent = label;
    button.onclick = action;
    controls.append(button);
    return button;
  };
  root.append(notice);
  const guidance = document.createElement('p');
  if (conflict) {
    guidance.textContent = t.keepCurrentHelp;
    root.append(guidance);
  }
  root.append(controls);
  control(t.retry, () => location.reload());
  const { loadSafetyBackup, keepCurrentAfterConflict, safetyKind } = await import('./data/storage');
  const safety = await safetyKind().catch(() => undefined);
  if (safety === 'local' && conflict) guidance.textContent = t.localRecoveryHelp;
  if (safety === 'portable') control(t.safety, () => {
    void loadSafetyBackup().then(async (blob) => {
      if (blob) (await import('./data/service')).downloadSafety(blob);
    }).catch(() => { notice.textContent = t.localRecoveryDamaged; });
  });
  if (conflict) {
    const keep = control(t.keepCurrent, () => {
      keep.disabled = true;
      void keepCurrentAfterConflict().then(() => {
        if (safety === 'local') history.replaceState(null, '', '#/data?section=backup');
        location.reload();
      }).catch(() => {
        keep.disabled = false;
        notice.textContent = t.error;
      });
    });
  }
});
