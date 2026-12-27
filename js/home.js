// Homepage: menu over a slow 3D flyover of the real campus.
import * as THREE from 'three';
import { SAVE } from './config.js';
import { loadCampus } from './map/campus.js';
import { buildWorld, createRenderer } from './world/world.js';
import { DAY_MINUTES, HOURS } from './world/sky.js';
import { daylight } from './world/daylight.js';
import { MovementSound } from './game/sound.js';
import { createMusic } from './ui/music-control.js';
import { createSoundSwitch } from './ui/sound-control.js';
import { loadStore, deleteSlot, exportSaves, importSaves, formatAgo, formatPlayTime, storageAvailable } from './save.js';

const $ = (s) => document.querySelector(s);

// ---------- panels ----------
const panels = ['main', 'modes', 'campus', 'settings', 'saves', 'credits'];
const panelEl = (name) => $(`#panel-${name}`);
const backBtn = $('#btn-back');
const currentPanel = () => panels.find((p) => !panelEl(p).classList.contains('hidden'));

function show(name) {
  const from = currentPanel();
  for (const p of panels) panelEl(p).classList.toggle('hidden', p !== name);
  backBtn.classList.toggle('hidden', !panelEl(name).dataset.parent);
  document.querySelectorAll('.home-nav [data-show]').forEach((b) => b.toggleAttribute('aria-current', b.dataset.show === name));
  if (name === 'campus') renderSlots();
  // going back returns focus to the control that opened the panel we just left
  const opener = panelEl(name).querySelector(`[data-show="${from}"]`)
    ?? (name === 'main' ? $(`.home-nav [data-show="${from}"]`) : null);
  (opener ?? panelEl(name).querySelector('button:not(:disabled), a'))?.focus({ preventScroll: true });
}
document.querySelectorAll('[data-show]').forEach((b) => b.addEventListener('click', () => show(b.dataset.show)));

const goBack = () => { const { parent } = panelEl(currentPanel()).dataset; if (parent) show(parent); };
backBtn.addEventListener('click', goBack);
if (location.hash === '#modes') show('modes'); // coming back from the Founder Mode page

// Up / Down move through the open panel, Esc goes back
document.addEventListener('keydown', (e) => {
  const panel = panelEl(currentPanel());
  if (e.key === 'Escape') { goBack(); return; }
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (!step) return;
  const items = [...panel.querySelectorAll('button:not(:disabled), a')];
  const at = items.indexOf(document.activeElement.closest('.menu-row')?.querySelector('.menu-item') ?? document.activeElement); // the slider counts as its row
  items[at < 0 ? 0 : (at + step + items.length) % items.length].focus();
  e.preventDefault();
});

function renderSlots() {
  const list = $('#slot-list');
  list.innerHTML = '';
  if (!storageAvailable()) {
    const n = document.createElement('p');
    n.className = 'slot-notice';
    n.textContent = 'Browser storage is blocked here (private window?). You can still play, but progress won’t be saved.';
    list.appendChild(n);
  }
  const store = loadStore();
  for (let i = 0; i < SAVE.slots; i++) {
    const s = store.slots.campus[i];
    const row = document.createElement('div');
    row.className = 'slot';
    const main = document.createElement('div');
    main.className = 'slot-main';
    const title = document.createElement('b');
    const meta = document.createElement('small');
    title.textContent = `Slot ${i + 1}`;
    if (s) {
      meta.textContent = `${formatPlayTime(s.playSeconds || 0)} played, ${(s.discovered || []).length} places found, saved ${formatAgo(s.savedAt)}`;
    } else {
      meta.textContent = 'Empty';
    }
    main.append(title, meta);
    const play = document.createElement('a');
    play.className = 'text-btn strong';
    play.href = `campus.html?slot=${i}`;
    play.textContent = s ? 'Continue' : 'New game';
    row.append(main, play);
    if (s) {
      const del = document.createElement('button');
      del.className = 'text-btn';
      del.textContent = 'Delete';
      del.setAttribute('aria-label', `Delete slot ${i + 1}`);
      del.addEventListener('click', () => {
        if (confirm(`Delete save slot ${i + 1}? This can’t be undone.`)) { deleteSlot('campus', i); renderSlots(); }
      });
      row.appendChild(del);
    }
    list.appendChild(row);
  }
}

$('#btn-export').addEventListener('click', () => exportSaves());
$('#btn-import').addEventListener('click', () => $('#file-import').click());
$('#file-import').addEventListener('change', async (e) => {
  const f = e.target.files?.[0];
  if (!f) return;
  const msg = $('#import-msg');
  try {
    await importSaves(f);
    msg.textContent = 'Saves imported.';
  } catch (err) {
    msg.textContent = err.message || 'Import failed.';
  }
  e.target.value = '';
});

// note the most recent save next to Explore the World
(function primeContinue() {
  const store = loadStore();
  const recent = store.slots.campus.map((s, i) => ({ s, i })).filter((x) => x.s).sort((a, b) => b.s.savedAt - a.s.savedAt)[0];
  if (recent) {
    $('#campus-sub').textContent = `Slot ${recent.i + 1}, ${formatPlayTime(recent.s.playSeconds || 0)} played`;
  }
})();

// ---------- settings ----------
// Same tune and settings as in the game. No footsteps here: MovementSound holds the sound effects switch and the audio context, which browsers keep off until the first click or key press.
const sound = new MovementSound(), music = createMusic(sound);
createSoundSwitch(sound);
for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, () => sound.unlock(), true);
document.addEventListener('visibilitychange', () => music.setLevel(document.hidden ? 0 : 1));

// ---------- flyover background ----------
async function flyover() {
  const stage = $('#stage');
  const campus = await loadCampus();
  const { onResize, render } = createRenderer(stage);
  const world = await buildWorld(campus, undefined, { sky: { hour: HOURS.dusk, dayMinutes: DAY_MINUTES.home } });
  const camera = new THREE.PerspectiveCamera(50, stage.clientWidth / stage.clientHeight, 1, 4000);
  const center = new THREE.Vector3(80, 0, -170);
  // Ground height around the flight circle at radius r, averaged over a wide arc: the camera drifts with the
  // big hills instead of bobbing over every small one.
  const landAt = (angle, r) => {
    let sum = 0, total = 0;
    for (let i = -8; i <= 8; i++) {
      const a = angle + i * 0.1, w = 1 + Math.cos((i / 9) * Math.PI);
      sum += w * campus.terrain.heightAt(center.x + Math.sin(a) * r, -(center.z + Math.cos(a) * r)); total += w;
    }
    return sum / total;
  };
  const focus = new THREE.Vector3();
  let t = 0.6;
  const clock = new THREE.Clock();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function frame() {
    const dt = Math.min(0.05, clock.getDelta());
    if (!reduced) t += dt * 0.025;
    const r = 330;
    camera.position.set(center.x + Math.sin(t) * r, landAt(t, r) + 90, center.z + Math.cos(t) * r);
    focus.set(center.x + Math.sin(t + 0.5) * 60, landAt(t + 0.5, 60) + 22, center.z + Math.cos(t + 0.5) * 60);
    camera.lookAt(focus);
    world.update(dt, focus, camera.position, 0);
    music.update(daylight.night.value);
    render(world.scene, camera);
    requestAnimationFrame(frame);
  }
  onResize((w, h) => { camera.aspect = w / h; camera.updateProjectionMatrix(); });
  frame();
  $('#stage').classList.add('ready');
}
flyover().catch((e) => console.warn('Flyover unavailable:', e));
