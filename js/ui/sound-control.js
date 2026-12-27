// The sound effects switch in Settings, shared by the homepage and the pause menu.
// Both pages have #btn-sound and #sound-state, and share one setting per browser.
import { SOUND_KEY } from '../config.js';

export function createSoundSwitch(sound) {
  const button = document.querySelector('#btn-sound'), state = document.querySelector('#sound-state');
  try { sound.setMuted(localStorage.getItem(SOUND_KEY) === 'off'); } catch {}
  const show = () => { state.textContent = sound.muted ? 'Off' : 'On'; };
  button.addEventListener('click', () => {
    sound.setMuted(!sound.muted);
    show();
    try { localStorage.setItem(SOUND_KEY, sound.muted ? 'off' : 'on'); } catch {}
  });
  show();
}
