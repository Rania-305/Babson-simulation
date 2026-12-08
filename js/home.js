// Homepage: menu over a slow 3D flyover of the real campus.
import * as THREE from 'three';
import { SAVE } from './config.js';
import { loadCampus } from './map/campus.js';
import { buildWorld, createRenderer } from './world/world.js';
import { loadStore, deleteSlot, exportSaves, importSaves, formatAgo, formatPlayTime, storageAvailable } from './save.js';

const $ = (s) => document.querySelector(s);

// ---------- panels ----------
const panels = ['main', 'campus', 'saves', 'credits'];
function show(name) {
  for (const p of panels) $(`#panel-${p}`).classList.toggle('hidden', p !== name);
  if (name === 'campus') renderSlots();
  const first = $(`#panel-${name}`).querySelector('button, a');
  first?.focus({ preventScroll: true });
}
document.querySelectorAll('[data-show]').forEach((b) => b.addEventListener('click', () => show(b.dataset.show)));

function renderSlots() {
  const list = $('#slot-list');
  list.innerHTML = '';
  if (!storageAvailable()) {
    const n = document.createElement('p');
    n.className = 'notice';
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
    if (s) {
      title.textContent = `Slot ${i + 1} · Lv ${s.stats?.level ?? 1}`;
      meta.textContent = `${formatPlayTime(s.playSeconds || 0)} played · ${(s.discovered || []).length} places found · saved ${formatAgo(s.savedAt)}`;
    } else {
      title.textContent = `Slot ${i + 1}`;
      meta.textContent = 'Empty — start a new student';
    }
    main.append(title, meta);
    const play = document.createElement('a');
    play.className = 'btn small';
    play.href = `campus.html?slot=${i}`;
    play.textContent = s ? 'Continue' : 'New game';
    row.append(main, play);
    if (s) {
      const del = document.createElement('button');
      del.className = 'btn small ghost';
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

// quick "Continue" on the main card if there is a recent save
(function primeContinue() {
  const store = loadStore();
  const recent = store.slots.campus.map((s, i) => ({ s, i })).filter((x) => x.s).sort((a, b) => b.s.savedAt - a.s.savedAt)[0];
  if (recent) {
    const sub = $('#campus-sub');
    sub.textContent = `Continue slot ${recent.i + 1} · ${formatPlayTime(recent.s.playSeconds || 0)} played`;
  }
})();

// ---------- flyover background ----------
async function flyover() {
  const stage = $('#stage');
  const campus = await loadCampus();
  const { renderer, onResize } = createRenderer(stage);
  const world = await buildWorld(campus);
  const camera = new THREE.PerspectiveCamera(50, stage.clientWidth / stage.clientHeight, 1, 4000);
  const center = new THREE.Vector3(80, 0, -170);
  const focus = new THREE.Vector3();
  let t = 0.6;
  const clock = new THREE.Clock();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function frame() {
    const dt = Math.min(0.05, clock.getDelta());
    if (!reduced) t += dt * 0.025;
    const r = 430;
    camera.position.set(center.x + Math.sin(t) * r, 210, center.z + Math.cos(t) * r);
    focus.set(center.x + Math.sin(t + 0.5) * 60, 0, center.z + Math.cos(t + 0.5) * 60);
    camera.lookAt(focus);
    world.update(dt, focus, camera.position, 0);
    renderer.render(world.scene, camera);
    requestAnimationFrame(frame);
  }
  onResize((w, h) => { camera.aspect = w / h; camera.updateProjectionMatrix(); });
  frame();
  $('#stage').classList.add('ready');
}
flyover().catch((e) => console.warn('Flyover unavailable:', e));
