// The music switch and volume slider, shared by the homepage and the pause menu.
// Both pages have #btn-music, #music-state and #music-volume, and share one setting per browser.
import { MUSIC_KEY, MUSIC_VOLUME_KEY } from '../config.js';
import { Music } from '../game/music.js';

const QUIETEST = 20; // switching the music back on never leaves it too soft to notice

export function createMusic(sound) {
  const button = document.querySelector('#btn-music'), state = document.querySelector('#music-state'), slider = document.querySelector('#music-volume');
  const music = new Music(sound);
  try {
    music.setMuted(localStorage.getItem(MUSIC_KEY) === 'off');
    const saved = parseInt(localStorage.getItem(MUSIC_VOLUME_KEY), 10);
    if (saved > 0 && saved <= 100) music.setVolume(saved);
  } catch {}

  const show = () => {
    const value = music.muted ? 0 : music.setting;
    state.textContent = music.muted ? 'Off' : 'On';
    slider.value = value;
    slider.style.setProperty('--fill', `${value}%`);
  };
  const changed = () => {
    show();
    try {
      localStorage.setItem(MUSIC_KEY, music.muted ? 'off' : 'on');
      localStorage.setItem(MUSIC_VOLUME_KEY, music.setting);
    } catch {}
  };
  button.addEventListener('click', () => {
    if (music.muted) music.setVolume(Math.max(QUIETEST, music.setting));
    music.setMuted(!music.muted);
    changed();
  });
  // all the way down is the same as off; moving up again switches it on
  slider.addEventListener('input', () => {
    const value = +slider.value;
    if (value) music.setVolume(value);
    music.setMuted(!value);
    changed();
  });
  show();
  return music;
}
