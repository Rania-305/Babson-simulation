// Explore the World entry point.
import * as THREE from 'three';
import { SAVE } from './config.js';
import { loadCampus } from './map/campus.js';
import { buildWorld, createRenderer } from './world/world.js';
import { DAY_MINUTES } from './world/sky.js';
import { Player } from './game/player.js';
import { ThirdPersonCamera, seeThrough } from './game/camera.js';
import { Input } from './game/input.js';
import { Rides } from './game/rides.js';
import { parkCars } from './game/cars.js';
import { MovementSound } from './game/sound.js';
import { RideSound } from './game/ride-sound.js';
import { createMusic } from './ui/music-control.js';
import { createSoundSwitch } from './ui/sound-control.js';
import { daylight } from './world/daylight.js';
import { surfaceKinds } from './world/surfaces.js';
import { findLanding, teleport } from './game/teleport.js';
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
  const rides = world.add(new Rides(campus, world.collision, world.racks));
  parkCars(rides, world.stalls, campus.spawn); // before the player, so nobody starts inside one
  const p = save.player ?? { x: campus.spawn.x, y: campus.spawn.y, heading: campus.spawn.heading };
  player.place(p.x, p.y, p.heading);
  const cam = new ThirdPersonCamera(camera, renderer.domElement, world.collision);
  cam.snapBehind(player.yaw);
  rides.giveScooter(player); // saves don't store where it was left, so it always starts beside the player
  if (!save.player) cam.frame(OPENING);
  if (typeof save.cameraPitch === 'number') cam.pitch = save.cameraPitch;
  for (const name of ['trees', 'lamps']) seeThrough(world.scene.getObjectByName(name), cam.reach);

  const hud = new HUD($('#hud'), campus, save);
  const focus = new THREE.Vector3();
  const updateFocus = () => focus.set(player.pos.x, player.shownY + 1.6, player.pos.z);
  updateFocus();
  cam.update(0, focus, true);

  // ---------- sound ----------
  const sound = new MovementSound(), rideSound = new RideSound(sound), music = createMusic(sound);
  createSoundSwitch(sound);
  const kindAt = surfaceKinds(campus), underfoot = () => kindAt(player.mapX, player.mapY);
  player.onStep = (foot, run) => sound.step(underfoot(), { foot, run });
  player.onJump = () => sound.jump(underfoot());
  player.onLand = (impact) => sound.land(underfoot(), impact);
  // Browsers keep audio off until the first click or key press, and may suspend it again later.
  for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, () => sound.unlock(), true);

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

  // ---------- campus map ----------
  hud.onMapToggle = (open) => {
    input.enabled = cam.enabled = !open;
    input.down.clear(); input.pressed.clear(); // nothing held before or typed into the map carries over
    if (open && document.pointerLockElement) document.exitPointerLock();
  };
  hud.findSpot = (x, y, place) => findLanding(campus, world.collision, x, y, place, player.ride?.hull);
  const warp = $('#warp');
  hud.onTeleport = (spot) => {
    teleport(player, spot);
    updateFocus();
    cam.snapBehind(player.yaw);
    cam.update(0, focus, true); // cut to the new place instead of swooping across campus
    hud.toggleMap(false);
    hud.refreshLocation();
    persist(false);
    warp.classList.remove('run'); void warp.offsetWidth; warp.classList.add('run'); // brief indigo fade
  };
  // Like the pause menu below: Input blocks Tab, Space and the arrows, so the map gets its keys first.
  document.addEventListener('keydown', (e) => {
    if (paused || !hud.mapOpen) return;
    e.stopPropagation();
    hud.mapKey(e);
  }, true);

  // ---------- pause menu ----------
  const pause = $('#pause');
  const saveMsg = $('#save-msg');
  const clickHint = $('#click-hint');
  let paused = false;
  const hearing = () => {
    sound.setActive(!paused && !document.hidden);
    music.setLevel(document.hidden ? 0 : paused ? 0.5 : 1); // softer behind the menu, so its Music switch and slider can be heard
  };
  document.addEventListener('visibilitychange', hearing);
  const mainList = $('#pause-main'), settings = $('#pause-settings'), back = $('#pause-back');
  const inSettings = () => !settings.classList.contains('hidden');
  function showSettings(v) {
    mainList.classList.toggle('hidden', v);
    settings.classList.toggle('hidden', !v);
    back.classList.toggle('hidden', !v);
    $('#pause-title').textContent = v ? 'Settings' : 'Paused';
  }
  const openSettings = () => { showSettings(true); $('#btn-sound').focus(); };
  const closeSettings = () => { showSettings(false); $('#btn-settings').focus(); };
  function setPaused(v) {
    paused = v;
    hearing();
    showSettings(false);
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
  $('#btn-settings').addEventListener('click', openSettings);
  back.addEventListener('click', closeSettings);
  $('#btn-home').addEventListener('click', () => { persist(false); location.href = 'index.html'; });
  // While paused, keep keys away from Input (it blocks Tab and Space) so the menu works from the keyboard.
  document.addEventListener('keydown', (e) => {
    if (!paused || e.code === 'Escape') return;
    e.stopPropagation();
    const dir = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!dir) return;
    const items = [...(inSettings() ? settings : mainList).querySelectorAll('.menu-item')];
    const at = items.indexOf(document.activeElement.closest('.menu-row')?.querySelector('.menu-item') ?? document.activeElement); // the slider counts as its row
    items[at < 0 ? 0 : (at + dir + items.length) % items.length].focus();
    e.preventDefault();
  }, true);
  let lockedOnce = false, unlockedAt = 0;
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement) { lockedOnce = true; clickHint.classList.add('hidden'); return; }
    unlockedAt = performance.now();
    if (lockedOnce && !paused && !hud.mapOpen) setPaused(true); // Esc released the mouse
  });
  window.addEventListener('keydown', (e) => {
    if (e.repeat) return; // still held from closing the map
    if (e.code === 'Escape') {
      if (performance.now() - unlockedAt < 250) return; // same Esc that released pointer lock
      if (inSettings()) closeSettings();
      else if (!document.pointerLockElement) setPaused(!paused);
    }
    if (e.code === 'KeyM' && !paused) hud.toggleMap(true); // the open map handles its own keys
  });

  onResize((w, h) => { camera.aspect = w / h; camera.updateProjectionMatrix(); });

  // Show the finished student from the first frame; on a very slow connection start with the stand-in.
  status('Packing a backpack…');
  await Promise.race([player.model.ready, new Promise((r) => setTimeout(r, 8000))]);

  // ---------- loop ----------
  const clock = new THREE.Clock();
  function frame() {
    const dt = Math.min(0.05, clock.getDelta());
    if (!paused) {
      if (input.enabled && input.wasPressed('KeyE')) rides.interact(player);
      if (input.enabled && input.wasPressed('KeyB')) rideSound.ring(player.ride);
      player.update(dt, input, cam.yaw);
      rideSound.update(player, underfoot);
      updateFocus();
      cam.chase(dt, player);
      cam.update(dt, focus);
      save.playSeconds = (save.playSeconds || 0) + dt;
      autosave -= dt;
      if (autosave <= 0) { autosave = SAVE.autosaveSeconds; persist(true); }
    }
    music.update(daylight.night.value);
    world.sky.running = world.street.running = !paused;
    world.street.player = { x: player.mapX, y: player.mapY };
    world.update(dt, focus, camera.position, 0); // no floating building labels in game; the location card names the current place
    hud.update(dt, player, cam.yaw);
    hud.promptRide(dt, player.ride, rides.nearest(player), player.moved);
    input.endFrame();
    render(world.scene, camera);
    requestAnimationFrame(frame);
  }
  $('#loading').classList.add('done');
  frame();
  setTimeout(() => clickHint.classList.add('hidden'), 7000); // it covers the student; the HUD card repeats it
  if (!save.player) persist(false); // create the slot right away

  // handy for debugging in the console
  window.__game = { campus, world, player, rides, sound, rideSound, music, cam, hud, save, persist, renderer, info: () => renderer.info };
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
