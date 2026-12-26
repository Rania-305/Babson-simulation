// Campus Simulation entry point.
import * as THREE from 'three';
import { SAVE } from './config.js';
import { loadCampus } from './map/campus.js';
import { buildWorld, createRenderer } from './world/world.js';
import { DAY_MINUTES } from './world/sky.js';
import { Player } from './game/player.js';
import { ThirdPersonCamera, seeThrough } from './game/camera.js';
import { Input } from './game/input.js';
import { HUD } from './ui/hud.js';
import { getSlot, setSlot, newCampusSave, storageAvailable } from './save.js';

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
const slot = Math.min(SAVE.slots - 1, Math.max(0, parseInt(params.get('slot') ?? '0', 10) || 0));
// First view of a new game: past the student to the Globe and the Park Manor halls, in early-afternoon sun
// (the clock always starts here, because saves don't store the time).
const START_HOUR = 13;
const OPENING = { bearing: 350, pitch: 0.06, dist: 13 };
// Each message is one loading step: earlier dashes stay lit and the current one pulses.
let step = -1;
const status = (t) => {
  $('#loading-status').textContent = t;
  step++;
  document.querySelectorAll('.load-steps i').forEach((dash, i) => { dash.className = i < step ? 'done' : i === step ? 'now' : ''; });
};

async function main() {
  const save = getSlot('campus', slot) ?? newCampusSave();
  const campus = await loadCampus(status);
  const stage = $('#stage');
  const { renderer, onResize, render } = createRenderer(stage);
  const world = await buildWorld(campus, status, { sky: { hour: START_HOUR, dayMinutes: DAY_MINUTES.game } });

  const camera = new THREE.PerspectiveCamera(50, stage.clientWidth / stage.clientHeight, 0.3, 4000);
  const input = new Input();
  const player = new Player(world.collision, campus.bounds);
  world.scene.add(player.model.root);
  const p = save.player ?? { x: campus.spawn.x, y: campus.spawn.y, heading: campus.spawn.heading };
  player.place(p.x, p.y, p.heading);
  const cam = new ThirdPersonCamera(camera, renderer.domElement, world.collision);
  cam.snapBehind(player.yaw);
  if (!save.player) cam.frame(OPENING);
  if (typeof save.cameraPitch === 'number') cam.pitch = save.cameraPitch;
  for (const name of ['trees', 'lamps']) seeThrough(world.scene.getObjectByName(name), cam.reach);

  const hud = new HUD($('#hud'), campus, save);
  const focus = new THREE.Vector3();
  const updateFocus = () => focus.set(player.pos.x, player.shownY + 1.6, player.pos.z);
  updateFocus();
  cam.update(0, focus, true);

  // ---------- saving ----------
  const canSave = storageAvailable();
  function persist(showToast = true) {
    save.player = { x: +player.mapX.toFixed(2), y: +player.mapY.toFixed(2), heading: Math.round(player.heading) };
    save.cameraPitch = +cam.pitch.toFixed(3);
    const ok = canSave && setSlot('campus', slot, save);
    if (showToast) hud.flashSaved(ok);
    return ok;
  }
  let autosave = SAVE.autosaveSeconds;
  window.addEventListener('pagehide', () => persist(false));
  document.addEventListener('visibilitychange', () => { if (document.hidden) persist(false); });
  if (!canSave) hud.toast('<div class="toast-kicker">Heads up</div><div class="toast-sub">Browser storage is blocked, so progress can’t be saved in this window.</div>');

  // ---------- pause menu ----------
  const pause = $('#pause');
  const saveMsg = $('#save-msg');
  const clickHint = $('#click-hint');
  let paused = false;
  function setPaused(v) {
    paused = v;
    pause.classList.toggle('hidden', !v);
    document.body.classList.toggle('paused', v); // hides the HUD behind the menu
    // no focus ring on open: the amber dash already marks Resume, and the ring appears once arrows or Tab are used
    if (v) { saveMsg.textContent = ''; $('#btn-resume').focus({ focusVisible: false }); }
    input.enabled = !v;
    cam.enabled = !v;
    if (v && document.pointerLockElement) document.exitPointerLock();
  }
  $('#btn-resume').addEventListener('click', () => { setPaused(false); renderer.domElement.requestPointerLock?.()?.catch?.(() => {}); });
  $('#btn-save').addEventListener('click', () => { saveMsg.textContent = persist(false) ? 'Saved' : 'Couldn’t save, browser storage is blocked'; });
  $('#btn-home').addEventListener('click', () => { persist(false); location.href = 'index.html'; });
  // While paused, keep keys away from Input (it blocks Tab and Space) so the menu works from the keyboard.
  document.addEventListener('keydown', (e) => {
    if (!paused || e.code === 'Escape') return;
    e.stopPropagation();
    const dir = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!dir) return;
    const items = [...pause.querySelectorAll('.menu-item')];
    const at = items.indexOf(document.activeElement);
    items[at < 0 ? 0 : (at + dir + items.length) % items.length].focus();
    e.preventDefault();
  }, true);
  let lockedOnce = false, unlockedAt = 0;
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement) { lockedOnce = true; clickHint.classList.add('hidden'); return; }
    unlockedAt = performance.now();
    if (lockedOnce && !paused && hud.bigMap.classList.contains('hidden')) setPaused(true); // Esc released the mouse
  });
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape') {
      if (!hud.bigMap.classList.contains('hidden')) { hud.toggleMap(false); input.enabled = cam.enabled = true; return; }
      if (performance.now() - unlockedAt < 250) return; // same Esc that released pointer lock
      if (!document.pointerLockElement) setPaused(!paused);
    }
    if (e.code === 'KeyM' && !paused) {
      const open = hud.toggleMap();
      input.enabled = !open; cam.enabled = !open;
      if (open && document.pointerLockElement) document.exitPointerLock();
    }
  });

  // the map's own Close button only hides the map, so hand control back here
  hud.bigMap.querySelector('[data-close]').addEventListener('click', () => { input.enabled = cam.enabled = true; });

  onResize((w, h) => { camera.aspect = w / h; camera.updateProjectionMatrix(); });

  // Show the finished student from the first frame; on a very slow connection start with the stand-in.
  status('Packing a backpack…');
  await Promise.race([player.model.ready, new Promise((r) => setTimeout(r, 8000))]);

  // ---------- loop ----------
  const clock = new THREE.Clock();
  function frame() {
    const dt = Math.min(0.05, clock.getDelta());
    if (!paused) {
      player.update(dt, input, cam.yaw);
      updateFocus();
      cam.update(dt, focus);
      save.playSeconds = (save.playSeconds || 0) + dt;
      autosave -= dt;
      if (autosave <= 0) { autosave = SAVE.autosaveSeconds; persist(true); }
    }
    world.sky.running = !paused;
    world.update(dt, focus, camera.position, 0); // no floating building labels in game; the minimap caption names the current place
    hud.update(dt, player, cam.yaw);
    input.endFrame();
    render(world.scene, camera);
    requestAnimationFrame(frame);
  }
  $('#loading').classList.add('done');
  frame();
  setTimeout(() => clickHint.classList.add('hidden'), 7000); // it covers the student; the HUD card repeats it
  if (!save.player) persist(false); // create the slot right away

  // handy for debugging in the console
  window.__game = { campus, world, player, cam, save, persist, renderer, info: () => renderer.info };
}

main().catch((err) => {
  console.error(err);
  status('');
  const e = document.createElement('p');
  e.className = 'error';
  e.textContent = location.protocol === 'file:'
    ? 'The game has to be served over http (browsers block loading map data from file://). Run serve.ps1 and open http://localhost:8080/.'
    : `Something went wrong while building campus: ${err.message}`;
  $('.loading .home-panels').appendChild(e);
  $('.load-steps')?.remove();
});
