'use strict';

const $ = id => document.getElementById(id);
const canvas = document.querySelector('canvas');
const gameCtx = canvas.getContext('2d');
const tutorialCanvas = $('tutorial-canvas');
const tutorialCtx = tutorialCanvas.getContext('2d');
let ctx = gameCtx;
const spiral = document.createElement('canvas');
const fontFamily = getComputedStyle(document.documentElement).fontFamily;
const tau = Math.PI * 2;
const profiles = {
  Easy:   { speed: .66, interval: .84, life: 12, shrink: 3, targetCap: 15, aimFraction: 1 },
  Medium: { speed: .95, interval: .78, life: 9, shrink: 2, targetCap: 11, aimFraction: .5 },
  Hard:   { speed: 1.33, interval: .69, life: 6, shrink: 1.2, targetCap: 7, aimFraction: 0 }
};
const data = {
  theme: 'Standard', difficulty: 'Medium', showTargetRing: false, best: 0, highestStreak: 0, played: 0, longest: 0,
  plain: 0, last: null, difficulties: { Easy: 0, Medium: 0, Hard: 0 }
};
const storageKey = 'cirque.v1';
try {
  const saved = JSON.parse(localStorage.getItem(storageKey)) || {};
  Object.assign(data, saved, { difficulties: { ...data.difficulties, ...saved.difficulties } });
  delete data.sizes;
} catch (error) {
  if (!(error instanceof DOMException || error instanceof SyntaxError)) throw error;
  document.querySelector('aside').hidden = false;
}
function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(data));
  } catch (error) {
    if (!(error instanceof DOMException)) throw error;
    document.querySelector('aside').hidden = false;
  }
}

function settings() {
  spiral.width = 0;
  document.documentElement.classList.toggle('neon', data.theme === 'Neon');
  const logo = $('logo'), logoSource = data.theme === 'Neon' ? 'cirque-spiral-neon-icon.svg' : 'cirque-spiral.svg';
  if (logo.getAttribute('src') !== logoSource) logo.setAttribute('src', logoSource);
  for (const key of ['theme', 'difficulty']) {
    for (const button of $(key).children) {
      button.setAttribute('aria-pressed', data[key] === button.textContent);
      button.onclick = () => {
        data[key] = button.textContent;
        settings();
        save();
      };
    }
  }
  const targetRing = $('show-target-ring');
  targetRing.textContent = data.showTargetRing ? 'On' : 'Off';
  targetRing.setAttribute('aria-pressed', data.showTargetRing);
  targetRing.onclick = () => {
    data.showTargetRing = !data.showTargetRing;
    settings();
    save();
  };
}
settings();

function duration(seconds) {
  return [Math.floor(seconds / 60), Math.floor(seconds % 60)]
    .map(n => String(n).padStart(2, '0')).join(':');
}
function showStats() {
  for (const key of ['best', 'highestStreak', 'played', 'plain']) $(key).textContent = data[key];
  $('longest').textContent = duration(data.longest);
  $('days').textContent = data.last ? Math.max(0, Math.floor((Date.now() - data.last) / 86400000)) : '—';
  $('difficulties').replaceChildren();
  for (const label of Object.keys(profiles)) {
    const item = document.createElement('div');
    const name = document.createElement('span');
    const count = document.createElement('strong');
    name.textContent = label;
    count.textContent = data.difficulties[label];
    item.append(count, name);
    $('difficulties').append(item);
  }
}

let game = null;
let activeScreen = 'home';
let angle = 0;
let cx, cy, orbit, hub, scale;
let previous = performance.now() / 1000;
const palette = ['#6640ed', '#4b62ff', '#8636ee', '#c331db', '#f03895', '#ff7050', '#f73594', '#9835f1'];
const neon = ['#22eafa', '#398aff', '#af56ff', '#ff40ea', '#ff3487', '#ff9e4b', '#ff3487', '#af56ff'];
const targetColors = () => data.theme === 'Neon' ? neon : palette;
const clamp = n => Math.max(0, Math.min(1, n));
const cos = Math.cos, sin = Math.sin;
const entranceDuration = .8;
const ringSpeed = .105;
const targetStagger = .15;
const targetEntranceDuration = 1.1;
const targetEntranceTurn = 1.8 * targetEntranceDuration;
const chargeDuration = .3;
const releaseDuration = .18;
const regrowDuration = .22;
const tipLength = 15;
const powerUpLimit = 5;
const rotateLimit = 15;
const powerUpCaps = { rotate: rotateLimit, explode: powerUpLimit };
const powerUpRechargeTime = 10;
const timePenaltyDuration = .8;
const bonusTargetPoints = 15;
const bonusTargetInterval = 8;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const homeClearance = height => height < 360 ? 6 : 8;
const homeMinimumSize = 20;
const homeSlots = [
  { side: 'left', y: .22, arms: [3, 2], size: 20 },
  { side: 'left', y: .78, arms: [2, 3], size: 32 },
  { side: 'right', y: .28, arms: [0, 1], size: 24 },
  { side: 'right', y: .82, arms: [1, 0], size: 45 },
  { side: 'center', y: .88, arms: [1, 2], size: 28 }
];
const homeSpirals = homeSlots.map((slot, index) => ({
  ...slot, index, cycle: 0, next: 0, armIndex: slot.arms[0], input: null, held: 0,
  release: null, exploding: false, shots: []
}));
let homeLayout = null, homeProtected = [], homeStarted = null;

function spiralScale(now) {
  if (reducedMotion.matches) return 1;
  if (now >= game.start + entranceDuration) return 1;
  const progress = clamp((now - game.start) / entranceDuration);
  if (progress === 0 || progress === 1) return progress;
  // Match the home icon's cubic-bezier(.22,1,.36,1) entrance.
  let low = 0, high = 1;
  for (let i = 0; i < 16; i++) {
    const t = (low + high) / 2;
    const x = 3 * (1 - t) ** 2 * t * .22 + 3 * (1 - t) * t ** 2 * .36 + t ** 3;
    if (x < progress) low = t;
    else high = t;
  }
  return 1 - (1 - (low + high) / 2) ** 3;
}

function screenFromHash() {
  const hash = location.hash.slice(1);
  if (hash === 'play' || hash === 'game') return 'game';
  return ['stats', 'tutorial', 'more'].includes(hash) ? hash : 'home';
}
function screenUrl(name) {
  return location.href.split('#')[0] + (name === 'home' ? '' : `#${name === 'game' ? 'play' : name}`);
}
function navigate(name) {
  if (name === activeScreen) return;
  history.pushState({ cirque: true, screen: name, from: activeScreen }, '', screenUrl(name));
  showScreen(name);
}
function goHome() {
  if (history.state?.cirque && history.state.from === 'home') history.back();
  else {
    if (activeScreen !== 'home') history.replaceState({ cirque: true, screen: 'home' }, '', screenUrl('home'));
    showScreen('home');
  }
}
function showScreen(name) {
  if (activeScreen === 'game' && name !== 'game') {
    if (game) finish(performance.now() / 1000, false);
    $('over').hidden = true;
    $('game-content').hidden = false;
  }
  if (activeScreen === 'tutorial' && name !== 'tutorial' && game?.tutorial) {
    $('tutorial-fire').classList.remove('charging');
    game = null;
  }
  const changed = activeScreen !== name;
  activeScreen = name;
  document.documentElement.classList.toggle('game-screen', name === 'game');
  if (name === 'home') {
    homeLayout = null;
    homeStarted = null;
  }
  for (const section of document.querySelectorAll('main > section')) {
    section.hidden = section.id !== name;
  }
  if (name === 'stats') showStats();
  if (name === 'game') {
    if (!game && $('over').hidden) start();
    else if (!game && changed) $('retry').focus();
    else resize();
  } else if (name === 'tutorial' && changed) {
    if ($('basics').hidden) selectTab($('basics-tab'));
    resetTutorial();
    resize();
    $(name).querySelector('.back-btn').focus({ preventScroll: true });
  } else if (changed) {
    if (name === 'home') $('play').focus({ preventScroll: true });
    else $(name).querySelector('.back-btn').focus({ preventScroll: true });
  }
}
for (const button of document.querySelectorAll('[data-open]')) {
  button.onclick = () => navigate(button.dataset.open);
}
for (const button of document.querySelectorAll('[data-back]')) button.onclick = goHome;
function selectTab(button) {
  for (const tab of button.parentElement.querySelectorAll('[role=tab]')) {
    const selected = tab === button;
    tab.setAttribute('aria-selected', selected);
    tab.tabIndex = selected ? 0 : -1;
    $(tab.getAttribute('aria-controls')).hidden = !selected;
  }
  if (activeScreen === 'tutorial') {
    if ($('basics').hidden && game?.tutorial && game.input !== null) release(game.input, true);
    resize();
  }
}
for (const tab of document.querySelectorAll('[role=tab]')) {
  tab.onclick = () => selectTab(tab);
  tab.onkeydown = event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const tabs = [...tab.parentElement.querySelectorAll('[role=tab]')];
    const index = tabs.indexOf(tab);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 :
      (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    selectTab(tabs[next]);
    tabs[next].focus();
  };
}
window.addEventListener('popstate', () => showScreen(screenFromHash()));
window.addEventListener('hashchange', () => {
  if (screenFromHash() !== activeScreen) showScreen(screenFromHash());
});
window.addEventListener('contextmenu', e => {
  if (activeScreen === 'game') e.preventDefault();
});

function resize() {
  spiral.width = 0;
  homeLayout = null;
  const dpr = devicePixelRatio || 1;
  canvas.width = Math.round(canvas.clientWidth * dpr);
  canvas.height = Math.round(canvas.clientHeight * dpr);
  gameCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  gameCtx.lineCap = 'round';
  const tutorial = activeScreen === 'tutorial';
  ctx = tutorial ? tutorialCtx : gameCtx;
  if (tutorial && $('basics').hidden) return;
  const rect = $(tutorial ? 'tutorial-board' : 'board').getBoundingClientRect();
  if (tutorial) {
    if (!rect.width || !rect.height) return;
    tutorialCanvas.width = Math.round(rect.width * dpr);
    tutorialCanvas.height = Math.round(rect.height * dpr);
    tutorialCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    tutorialCtx.lineCap = 'round';
  }
  cx = (tutorial ? 0 : rect.x) + rect.width / 2;
  cy = (tutorial ? 0 : rect.y) + rect.height / 2;
  const half = Math.min(rect.width, rect.height) / 2;
  orbit = Math.max(1, half - 25);
  hub = orbit * .5;
  scale = Math.min(1, orbit / 112);
  if (game?.tutorial && game.targets.length) Object.assign(game.targets[0], tutorialTargetPosition());
}
new ResizeObserver(resize).observe(document.body);
window.addEventListener('resize', resize);
resize();

function spawn(now) {
  if (game.targets.length >= game.targetCap) return;
  const free = [];
  for (let i = 0; i < 15; i++) {
    if (!game.targets.some(t => t.slot === i)) free.push(i);
  }
  if (!free.length) return;
  const slot = free[Math.floor(Math.random() * free.length)];
  const a = slot * tau / 15 + game.offset;
  let bonus = false;
  if (!game.tutorial && !game.initialSpawns && !game.targets.some(t => t.bonus)) {
    game.spawnsSinceBonus++;
    if (game.spawnsSinceBonus >= bonusTargetInterval) {
      bonus = true;
      game.spawnsSinceBonus = 0;
    }
  }
  game.targets.push({ slot, born: now, x: cos(a), y: sin(a), color: slot % 8, bonus });
  return true;
}
function resetTutorial() {
  const now = previous = performance.now() / 1000;
  angle = 0;
  game = {
    ...profiles.Medium, start: now, deadline: Infinity, direction: 1, aimFraction: 1,
    life: Infinity, score: 0, targets: [], shots: [], bursts: [], next: Infinity,
    ready: now, input: null, release: null, armIndex: 1, nextArm: null, exploding: false,
    tutorial: true, fires: 0, hit: false
  };
  $('tutorial-prompt').textContent = 'Hit Fire 5 times.';
  $('tutorial-fire').classList.remove('charging');
}
function tutorialTargetPosition() {
  const geometry = releaseGeometry(game.targetArm);
  const distance = Math.sqrt(orbit ** 2 - geometry.radius ** 2);
  const x = (geometry.radius * cos(geometry.angle) - distance * sin(geometry.angle)) / orbit;
  const y = (geometry.radius * sin(geometry.angle) + distance * cos(geometry.angle)) / orbit;
  return { x, y };
}
function tutorialTarget(now) {
  game.targetArm = upcomingArm();
  game.targets = [{ slot: 0, born: now, ...tutorialTargetPosition(), color: 0 }];
  $('tutorial-prompt').textContent = 'Fire to hit the target.';
}
function start() {
  if (activeScreen !== 'game') {
    navigate('game');
    return;
  }
  $('over').hidden = true;
  $('game-content').hidden = false;
  const now = previous = performance.now() / 1000;
  angle = 0;
  game = {
    ...profiles[data.difficulty], start: now, deadline: now + 30, direction: 1,
    usedPowerUp: false, powerUps: { rotate: rotateLimit, explode: powerUpLimit },
    recharge: { rotate: null, explode: null },
    score: 0, streak: 0, bestStreak: 0, multiplier: 1, targets: [], shots: [], bursts: [], offset: Math.random() * tau,
    ready: now, input: null, release: null, armIndex: 1, nextArm: null, exploding: false,
    next: now + entranceDuration, initialSpawns: 6, spawnsSinceBonus: 0, penaltyUntil: null, finalPenalty: null
  };
  for (const id of ['fire', 'explode']) $(id).classList.remove('charging');
  clearTimePenalty();
  $('final-time-penalty').hidden = true;
  updatePowerUps(now);
  updateStreak();
  resize();
  data.played++;
  data.difficulties[data.difficulty]++;
  data.last = Date.now();
  save();
  $('score').textContent = '0';
  $('time').textContent = '30';
  $('time').classList.remove('urgent');
  advance(now);
}
function updatePowerUps(now) {
  for (const id of Object.keys(powerUpCaps)) {
    const count = game.powerUps[id], since = game.recharge[id];
    $(`${id}-count`).textContent = String(count);
    $(id).disabled = count === 0;
    const progress = since === null ? 0 : clamp((now - since) / powerUpRechargeTime);
    $(`${id}-recharge`).style.setProperty('--progress', String(progress));
  }
}
function rechargePowerUps(now) {
  let changed = false;
  for (const [id, cap] of Object.entries(powerUpCaps)) {
    const since = game.recharge[id];
    if (since === null) continue;
    const earned = Math.floor((now - since + 1e-9) / powerUpRechargeTime);
    if (earned <= 0) continue;
    game.powerUps[id] = Math.min(cap, game.powerUps[id] + earned);
    game.recharge[id] = game.powerUps[id] === cap ? null : since + earned * powerUpRechargeTime;
    changed = true;
  }
  if (changed) updatePowerUps(now);
}
function usePowerUp(id, now) {
  game.powerUps[id]--;
  if (game.recharge[id] === null) game.recharge[id] = now;
  updatePowerUps(now);
}
function updateStreak() {
  game.multiplier = game.streak >= 6 ? 3 : game.streak >= 3 ? 2 : 1;
  $('streak').textContent = game.streak;
  $('multiplier').textContent = `${game.multiplier}×`;
  $('multiplier').classList.toggle('active', game.multiplier > 1);
}
function resetStreak() {
  if (!game.streak) return;
  game.streak = 0;
  updateStreak();
}
function clearTimePenalty() {
  $('time-penalty').classList.remove('visible');
  $('time-penalty').textContent = '';
  $('time-announcement').textContent = '';
}
function showTimePenalty(seconds, now) {
  const indicator = $('time-penalty');
  indicator.textContent = `-${seconds}s`;
  indicator.classList.remove('visible');
  void indicator.offsetWidth;
  indicator.classList.add('visible');
  $('time-announcement').textContent = `${seconds} ${seconds === 1 ? 'second' : 'seconds'} deducted.`;
  game.penaltyUntil = now + timePenaltyDuration;
}
function finish(now, timeout) {
  const elapsed = now - game.start;
  data.longest = Math.max(data.longest, elapsed);
  if (!game.usedPowerUp) data.plain++;
  data.last = Date.now();
  save();
  $('result').textContent = `${game.score} ${game.score === 1 ? 'point' : 'points'}`;
  $('summary').textContent = `${duration(elapsed)} · Best: ${data.best}`;
  $('best-streak').textContent = `Best streak: ${game.bestStreak} ${game.bestStreak === 1 ? 'hit' : 'hits'}`;
  const finalPenalty = game.finalPenalty;
  game = null;
  clearTimePenalty();
  for (const id of ['fire', 'explode']) $(id).classList.remove('charging');
  if (timeout) {
    $('time').textContent = '0';
    $('time').classList.add('urgent');
    $('final-time-penalty').hidden = !finalPenalty;
    if (finalPenalty) $('final-time-penalty').textContent = `Time: 0 · -${finalPenalty}s`;
    $('game-content').hidden = true;
    $('over').hidden = false;
    $('retry').focus({ preventScroll: true });
  } else {
    $('over').hidden = true;
  }
}
$('play').onclick = $('retry').onclick = $('try').onclick = start;
$('back').onclick = goHome;
$('exit').onclick = () => {
  goHome();
};

function targetProgress(t, now) {
  const age = now - t.born;
  return clamp(Math.min(age / targetEntranceDuration, (game.life - age) / game.shrink));
}
function radius(t, now) {
  return 20 * scale * targetProgress(t, now);
}
function targetAngle(t, now) {
  return targetProgress(t, now) * targetEntranceTurn;
}
function ringAngle(now) {
  if (game?.tutorial) return 0;
  return Math.max(0, now - (game.start + entranceDuration)) * ringSpeed;
}
function targetPosition(t, now) {
  const a = ringAngle(now), x = t.x * orbit, y = t.y * orbit;
  return { x: x * cos(a) - y * sin(a), y: x * sin(a) + y * cos(a) };
}
function points(diameter, bonus = false) {
  if (bonus) return bonusTargetPoints;
  return Math.round(10 - 9 * clamp((diameter - 5) / 15));
}
function position(shot, now) {
  const travel = Math.max(0, now - shot.launch) * shot.speed;
  return {
    x: shot.radius * cos(shot.angle) - travel * sin(shot.angle) * orbit,
    y: shot.radius * sin(shot.angle) + travel * cos(shot.angle) * orbit
  };
}
function step(now) {
  const g = game;
  if (!g.tutorial) rechargePowerUps(now);
  g.targets = g.targets.filter(t => now < t.born + g.life);
  if (!g.tutorial && now >= g.next) {
    if (spawn(now) && g.initialSpawns) g.initialSpawns--;
    g.next = now + (g.initialSpawns ? targetStagger : g.interval);
  }
  g.bursts = g.bursts.filter(b => now - b.hit < .55);
  let missed = 0;
  g.shots = g.shots.filter(shot => {
    if (now < shot.launch) return true;
    const p = position(shot, now);
    if (Math.hypot(p.x, p.y) <= orbit + 32) return true;
    missed++;
    if (g.tutorial && shot.tutorialTarget && g.targets.includes(shot.tutorialTarget)) tutorialTarget(now);
    return false;
  });
  if (missed && !g.tutorial) {
    resetStreak();
    g.deadline = Math.max(now, g.deadline - missed);
    showTimePenalty(missed, now);
  }
  g.shots = g.shots.filter(shot => {
    if (now < shot.launch) return true;
    const p = position(shot, now);
    for (const t of g.targets) {
      const r = radius(t, now);
      const target = targetPosition(t, now);
      const dx = Math.max(0, Math.abs(p.x - target.x) - 5 * scale);
      const dy = Math.max(0, Math.abs(p.y - target.y) - 5 * scale);
      if (!r || dx * dx + dy * dy > r * r) continue;
      let reward = points(2 * r, t.bonus);
      g.targets.splice(g.targets.indexOf(t), 1);
      if (g.tutorial) {
        g.hit = true;
        tutorialTarget(now);
      } else {
        g.streak++;
        g.bestStreak = Math.max(g.bestStreak, g.streak);
        updateStreak();
        reward *= g.multiplier;
        g.score += reward;
        const record = g.score > data.best || g.bestStreak > data.highestStreak;
        data.best = Math.max(data.best, g.score);
        data.highestStreak = Math.max(data.highestStreak, g.bestStreak);
        if (record) save();
        $('score').textContent = g.score;
        g.deadline += 3;
      }
      g.bursts.push({ ...t, r, hit: now, reward });
      return false;
    }
    return true;
  });
  if (now >= g.deadline) {
    if (missed && !g.tutorial) g.finalPenalty = missed;
    finish(g.deadline, true);
  }
}
function advance(now) {
  // Substep across dropped frames so a projectile cannot skip a small target.
  while (game && previous < now) {
    const next = Math.min(now, game.deadline, previous + 1 / 240);
    angle = reducedMotion.matches ? 0 : spiralScale(next) * tau;
    previous = next;
    step(next);
  }
  if (game && !game.tutorial) {
    updatePowerUps(now);
    if (game.penaltyUntil !== null && now >= game.penaltyUntil) {
      clearTimePenalty();
      game.penaltyUntil = null;
    }
    const seconds = Math.ceil(game.deadline - now);
    if ($('time').textContent !== String(seconds)) $('time').textContent = seconds;
    $('time').classList.toggle('urgent', seconds <= 5);
  }
  previous = now;
}
function reverse() {
  advance(performance.now() / 1000);
  if (!game || game.tutorial) return;
  game.direction *= -1;
  game.usedPowerUp = true;
}
function upcomingArm() {
  if (game.nextArm !== null) return game.nextArm;
  return (game.armIndex + (game.release && !game.exploding ? 1 : 0)) % spiralArms.length;
}
function rotate() {
  const now = performance.now() / 1000;
  advance(now);
  if (!game || game.tutorial || !game.powerUps.rotate) return;
  const next = (upcomingArm() + 1) % spiralArms.length;
  if (game.input !== null && !game.exploding) game.armIndex = next;
  else game.nextArm = next;
  usePowerUp('rotate', now);
  game.usedPowerUp = true;
  spiral.width = 0;
}
$('rotate').onclick = rotate;
function charge(input, exploding = false) {
  const now = performance.now() / 1000;
  advance(now);
  if (!game || game.input !== null || now < game.ready || (exploding && (game.tutorial || !game.powerUps.explode))) return;
  if (game.nextArm !== null) {
    game.armIndex = game.nextArm;
    game.nextArm = null;
  } else if (game.release && !game.exploding) {
    game.armIndex = (game.armIndex + 1) % spiralArms.length;
  }
  game.exploding = exploding;
  spiral.width = 0;
  game.input = input;
  game.held = now;
  game.release = null;
  $(exploding ? 'explode' : game.tutorial ? 'tutorial-fire' : 'fire').classList.add('charging');
}
function release(input, cancel = false) {
  if (!game || input !== game.input) return;
  const now = performance.now() / 1000;
  advance(now);
  if (!game) return;
  const progress = clamp((now - game.held) / chargeDuration);
  game.input = null;
  $(game.exploding ? 'explode' : game.tutorial ? 'tutorial-fire' : 'fire').classList.remove('charging');
  if (cancel) {
    game.exploding = false;
    spiral.width = 0;
    return;
  }
  const fillEnd = now + (1 - progress) * .12;
  const launch = fillEnd + releaseDuration;
  game.release = { start: now, progress, fillEnd, launch, regrow: launch + regrowDuration };
  for (const armIndex of game.exploding ? spiralArms.keys() : [game.armIndex]) {
    const geometry = releaseGeometry(armIndex);
    game.shots.push({
      armIndex,
      angle: angle + geometry.angle, rotation: angle, radius: geometry.radius, size: geometry.size,
      tip: geometry.tip, speed: game.direction * (2 + game.speed), launch,
      tutorialTarget: game.tutorial && game.targetArm === armIndex ? game.targets[0] : null
    });
  }
  if (game.exploding) {
    usePowerUp('explode', now);
    game.usedPowerUp = true;
  }
  game.ready = launch + regrowDuration;
  if (game.tutorial && game.fires < 5) {
    game.fires++;
    if (game.fires === 5) tutorialTarget(now);
  }
}
const fire = $('fire');
const tutorialFire = $('tutorial-fire');
for (const button of [$('rotate'), fire, $('explode'), tutorialFire]) {
  button.oncontextmenu = e => e.preventDefault();
}
for (const button of [fire, $('explode'), tutorialFire]) {
  button.onpointerdown = e => {
    if (e.button !== 0 || (button === tutorialFire ? !game?.tutorial : game?.tutorial)) return;
    button.setPointerCapture(e.pointerId);
    charge(e.pointerId, button.id === 'explode');
  };
  button.onpointerup = e => release(e.pointerId);
  button.onpointercancel = button.onlostpointercapture = e => release(e.pointerId, true);
}
tutorialFire.onclick = e => {
  if ((e?.detail ?? 0) === 0 && game?.tutorial && game.input === null) {
    charge('tutorial-click');
    release('tutorial-click');
  }
};
window.addEventListener('blur', () => {
  if (game && game.input !== null) release(game.input, true);
});
window.addEventListener('keydown', e => {
  if (!game) return;
  const fireButton = game.tutorial ? tutorialFire : fire;
  const tutorialEnter = game.tutorial && e.target === tutorialFire && e.code === 'Enter';
  const explodeKey = !game.tutorial && e.target === $('explode') && ['Space', 'Enter'].includes(e.code);
  if (game.tutorial && e.code !== 'Space' && !tutorialEnter) return;
  if (!tutorialEnter && !explodeKey && !['Space', 'KeyR'].includes(e.code)) return;
  if (e.code === 'Space' && e.target instanceof Element && e.target.closest('button') && e.target !== fireButton && !explodeKey) return;
  e.preventDefault();
  if (!e.repeat) e.code === 'KeyR' ? reverse() : charge(e.code, explodeKey);
});
window.addEventListener('keyup', e => {
  if (['Space', 'Enter'].includes(e.code)) release(e.code);
});

function circle(x, y, r, color, width = 0) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, tau);
  if (width) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  } else {
    ctx.fillStyle = color;
    ctx.fill();
  }
}
// Keep the arm geometry and gradients aligned with cirque-spiral.svg.
const spiralArms = [
  ['M281 36C199 46 132 108 121 190c-13 85 34 159 108 172 12 2 19-12 9-20-54-30-80-86-69-146 12-66 58-117 116-138 14-4 10-24-4-22Z', [258, 49, 221, 337]],
  ['M534 194C498 121 419 82 349 96c-83 15-145 85-131 162 2 14 19 15 23 1 11-59 57-105 116-116 63-12 124 14 160 63 9 11 24 2 17-12Z', [500, 184, 232, 224]],
  ['M465 516c65-53 86-135 52-209-35-81-131-142-210-92-11 7-5 25 8 22 63-11 116 17 151 68 39 58 32 141-16 196-9 10 3 24 15 15Z', [464, 485, 329, 218]],
  ['M140 525c69 48 158 40 222-15 68-58 97-155 22-224-11-10-26 0-19 13 31 54 24 113-17 163-47 56-129 73-198 44-14-5-21 11-10 19Z', [161, 492, 383, 278]],
  ['M34 245c-12 79 30 157 105 194 82 40 169 10 194-62 4-12-11-20-19-10-42 44-108 53-164 25-63-31-98-86-95-145 1-15-18-16-21-2Z', [54, 235, 310, 364]]
].map(([path, gradient]) => ({ path: new Path2D(path), gradient }));
const spiralStops = [[0, '#4c1688'], [.44, '#ed39a4'], [.76, '#ff8017'], [1, '#ffd900']];
const neonArmGradients = [
  [275, 40, 226, 351], [538, 198, 237, 238], [469, 512, 321, 232],
  [142, 516, 388, 292], [46, 238, 315, 378]
];
const neonArmStops = {
  body: [[0, '#4a12b4'], [.2, '#8a18c0'], [.42, '#e01c9c'], [.64, '#f23a4c'], [.84, '#f77a18'], [1, '#f6920e']],
  tube: [[0, '#6d22f0'], [.17, '#a424ec'], [.4, '#f026b4'], [.64, '#ff3f62'], [.82, '#ff8a1e'], [1, '#ffdc14']],
  core: [[0, '#cdb4ff'], [.2, '#ecbcff'], [.45, '#ffc4e8'], [.64, '#ffcfc4'], [.8, '#ffe3a0'], [1, '#fff88c']]
};
const releaseCurves = [
  [
    [[233.5, 351], [169.5, 329.5], [134, 264], [145, 193]],
    [[145, 193], [156.5, 119], [213.5, 61.5], [283, 47]]
  ],
  [
    [[229.5, 258.5], [228, 190.5], [282, 132.5], [353, 119.5]],
    [[353, 119.5], [419.5, 106.5], [489.5, 139], [525.5, 200]]
  ],
  [
    [[311, 226], [382, 195.5], [456.5, 234.5], [491.5, 306]],
    [[491.5, 306], [528, 372], [513.5, 454.5], [457.5, 508.5]]
  ],
  [
    [[374.5, 292.5], [427.5, 354], [409.5, 432], [355, 486]],
    [[355, 486], [299.5, 541.5], [214, 546.5], [145, 515.5]]
  ],
  [
    [[323.5, 372], [290, 430], [213.5, 441], [144.5, 415.5]],
    [[144.5, 415.5], [75.5, 381.5], [37, 315.5], [44.5, 246]]
  ]
];
const releaseTracks = releaseCurves.map(curves => {
  const track = [];
  for (const curve of curves) {
    for (let i = 0; i <= 40; i++) {
      if (i === 0 && track.length) continue;
      const t = i / 40, u = 1 - t;
      const x = u ** 3 * curve[0][0] + 3 * u * u * t * curve[1][0] + 3 * u * t * t * curve[2][0] + t ** 3 * curve[3][0];
      const y = u ** 3 * curve[0][1] + 3 * u * u * t * curve[1][1] + 3 * u * t * t * curve[2][1] + t ** 3 * curve[3][1];
      const last = track.at(-1);
      track.push({ x, y, length: last ? last.length + Math.hypot(x - last.x, y - last.y) : 0 });
    }
  }
  return track;
});

function releaseGeometry(armIndex = game.armIndex, size = hub * 2.18, tipPixels = tipLength) {
  const tip = releaseTracks[armIndex].at(-1);
  const dx = tip.x - 289, dy = tip.y - 298;
  return {
    size, angle: Math.atan2(dy, dx), radius: Math.hypot(dx, dy) * size / 568,
    tip: Math.max(0, 1 - tipPixels / (tip.length * size / 568))
  };
}
function releasePoint(fraction, armIndex) {
  const track = releaseTracks[armIndex];
  const length = track.at(-1).length * clamp(fraction);
  let index = 1;
  while (index < track.length - 1 && track[index].length < length) index++;
  const a = track[index - 1], b = track[index];
  const t = (length - a.length) / (b.length - a.length);
  const dx = b.x - a.x, dy = b.y - a.y, distance = Math.hypot(dx, dy);
  return { x: a.x + dx * t, y: a.y + dy * t, dx: dx / distance, dy: dy / distance };
}
function releaseRibbon(from, to, armIndex = game.armIndex) {
  const path = new Path2D();
  const points = [];
  for (let i = 0; i <= 40; i++) points.push(releasePoint(from + (to - from) * i / 40, armIndex));
  const half = 35;
  const start = points[0], end = points.at(-1);
  const startMargin = from === 0 ? 35 : 0, endMargin = to === 1 ? 35 : 0;
  path.moveTo(start.x - start.dx * startMargin - start.dy * half, start.y - start.dy * startMargin + start.dx * half);
  for (const p of points.slice(1)) path.lineTo(p.x - p.dy * half, p.y + p.dx * half);
  path.lineTo(end.x + end.dx * endMargin - end.dy * half, end.y + end.dy * endMargin + end.dx * half);
  path.lineTo(end.x + end.dx * endMargin + end.dy * half, end.y + end.dy * endMargin - end.dx * half);
  for (const p of points.slice().reverse().slice(1)) path.lineTo(p.x + p.dy * half, p.y - p.dx * half);
  path.lineTo(start.x - start.dx * startMargin + start.dy * half, start.y - start.dy * startMargin - start.dx * half);
  path.closePath();
  return path;
}
function armGradient(pen, arm) {
  const gradient = pen.createLinearGradient(...arm.gradient);
  for (const [offset, color] of spiralStops) gradient.addColorStop(offset, color);
  return gradient;
}
function neonArmGradient(pen, index, stops) {
  const gradient = pen.createLinearGradient(...neonArmGradients[index]);
  for (const [offset, color] of stops) gradient.addColorStop(offset, color);
  return gradient;
}
function paintArm(pen, arm, paint, ribbon) {
  pen.save();
  if (ribbon) pen.clip(ribbon);
  pen.fillStyle = pen.strokeStyle = paint;
  pen.fill(arm.path);
  pen.stroke(arm.path);
  pen.restore();
}
function paintNeonArm(pen, arm, index, ribbon, glow = true) {
  pen.save();
  if (ribbon) pen.clip(ribbon);
  pen.lineJoin = 'round';
  const tube = neonArmGradient(pen, index, neonArmStops.tube);
  const body = neonArmGradient(pen, index, neonArmStops.body);
  const core = neonArmGradient(pen, index, neonArmStops.core);
  pen.shadowColor = '#d72bca';
  pen.strokeStyle = tube;
  if (glow) {
    pen.shadowBlur = 14;
    pen.globalAlpha = .6;
    pen.lineWidth = 20;
    pen.stroke(arm.path);
  }
  pen.shadowBlur = 0;
  pen.globalAlpha = .72;
  pen.fillStyle = body;
  pen.fill(arm.path);
  if (glow) {
    pen.shadowBlur = 6;
    pen.globalAlpha = .7;
    pen.lineWidth = 19;
    pen.stroke(arm.path);
    pen.shadowBlur = 0;
  }
  pen.globalAlpha = 1;
  pen.lineWidth = 16;
  pen.stroke(arm.path);
  pen.lineWidth = 5.5;
  pen.strokeStyle = core;
  pen.stroke(arm.path);
  pen.restore();
}
function drawChargingArm(armIndex, now, chargeColor, state = game, size = hub * 2.18, tipPixels = tipLength, base = null) {
  const arm = spiralArms[armIndex];
  const paintBase = typeof base === 'function' ? base :
    ribbon => paintArm(ctx, arm, base ?? armGradient(ctx, arm), ribbon);
  const r = state.release;
  if (state.input !== null) {
    paintBase();
    const progress = clamp((now - state.held) / chargeDuration);
    if (progress) paintArm(ctx, arm, chargeColor, releaseRibbon(1 - progress, 1, armIndex));
  } else if (r && now < r.fillEnd) {
    paintBase();
    const progress = r.progress + (1 - r.progress) * clamp((now - r.start) / (r.fillEnd - r.start));
    if (progress) paintArm(ctx, arm, chargeColor, releaseRibbon(1 - progress, 1, armIndex));
  } else if (r && now < r.launch) {
    const progress = clamp((now - r.fillEnd) / releaseDuration);
    const from = releaseGeometry(armIndex, size, tipPixels).tip * (1 - (1 - progress) ** 2);
    paintArm(ctx, arm, chargeColor, releaseRibbon(from, 1, armIndex));
  } else if (r && now < r.regrow) {
    const progress = clamp((now - r.launch) / regrowDuration);
    if (progress) paintBase(releaseRibbon(0, progress, armIndex));
  } else {
    paintBase();
  }
}

function drawArmAura(arms, dark) {
  ctx.save();
  const size = hub * 2.18;
  ctx.translate(-size / 2, -size / 2);
  ctx.scale(size / 568, size / 568);
  ctx.translate(-5, -14);
  ctx.globalAlpha = dark ? .38 : .3;
  ctx.shadowColor = dark ? '#d982ff' : '#9333ea';
  ctx.shadowBlur = 14;
  ctx.strokeStyle = dark ? '#d982ff' : '#9333ea';
  ctx.lineWidth = 9;
  ctx.lineJoin = 'round';
  for (const armIndex of arms) ctx.stroke(spiralArms[armIndex].path);
  ctx.restore();
}

function drawSpiral(entrance, now, purple) {
  if (!entrance) return;
  const size = hub * 2.18;
  const neon = data.theme === 'Neon';
  const active = game.input !== null || (game.release && now < game.release.regrow);
  if (!neon && !spiral.width) {
    spiral.width = spiral.height = Math.ceil(size * Math.max(2, devicePixelRatio));
    const pen = spiral.getContext('2d');
    pen.scale(spiral.width / 568, spiral.height / 568);
    pen.translate(-5, -14);
    pen.lineWidth = 4.05;
    pen.lineJoin = 'round';
    for (const [index, arm] of spiralArms.entries()) {
      if (!game.exploding && index !== game.armIndex) {
        paintArm(pen, arm, armGradient(pen, arm));
      }
    }
  }
  ctx.save();
  ctx.shadowBlur = 0;
  ctx.scale(entrance, entrance);
  ctx.rotate(angle);
  if (!neon) ctx.drawImage(spiral, -size / 2, -size / 2, size, size);
  ctx.save();
  ctx.translate(-size / 2, -size / 2);
  ctx.scale(size / 568, size / 568);
  ctx.translate(-5, -14);
  ctx.lineWidth = 4.05;
  ctx.lineJoin = 'round';
  const armed = game.exploding ? Array.from(spiralArms.keys()) : [game.armIndex];
  if (neon) {
    for (const [index, arm] of spiralArms.entries()) {
      if (!armed.includes(index)) paintNeonArm(ctx, arm, index, null, false);
    }
  }
  for (const armIndex of armed) {
    const base = neon ? ribbon => paintNeonArm(ctx, spiralArms[armIndex], armIndex, ribbon, false) : null;
    drawChargingArm(armIndex, now, purple, game, size, tipLength, base);
  }
  ctx.restore();
  const auraArms = game.exploding && active ? Array.from(spiralArms.keys()) : [upcomingArm()];
  drawArmAura(auraArms, neon);
  ctx.restore();
}
function drawProjectile(shot, now, purple) {
  if (now < shot.launch) return;
  const p = position(shot, now);
  paintProjectile(shot, p.x, p.y, purple);
}
function paintProjectile(shot, x, y, purple) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(shot.rotation);
  ctx.scale(shot.size / 568, shot.size / 568);
  const tip = releaseTracks[shot.armIndex].at(-1);
  ctx.translate(-tip.x, -tip.y);
  ctx.lineWidth = 4.05;
  ctx.lineJoin = 'round';
  paintArm(ctx, spiralArms[shot.armIndex], purple, releaseRibbon(shot.tip, 1, shot.armIndex));
  ctx.restore();
}

function homeRect(element) {
  const rect = element.getBoundingClientRect();
  return {
    left: rect.left ?? rect.x, top: rect.top ?? rect.y,
    right: rect.right ?? rect.x + rect.width, bottom: rect.bottom ?? rect.y + rect.height
  };
}
function layoutHomeSpirals(width, height, protectedRects) {
  const rects = protectedRects.filter(rect => rect.right > rect.left && rect.bottom > rect.top);
  const left = rects.length ? Math.min(...rects.map(rect => rect.left)) : width / 2;
  const right = rects.length ? Math.max(...rects.map(rect => rect.right)) : width / 2;
  const near = Math.max(8, Math.min(width * .13, 110, left / 2, (width - right) / 2));
  const far = Math.min(width * .22, 150);
  const margin = homeClearance(height), gap = margin;
  const placed = [];
  function available(x, y, desired) {
    let size = Math.min(desired, 2 * (x - margin), 2 * (width - x - margin),
      2 * (y - margin), 2 * (height - y - margin));
    for (const rect of rects) {
      const distance = Math.max(0, rect.left - x, x - rect.right, rect.top - y, y - rect.bottom);
      size = Math.min(size, 2 * (distance - gap));
    }
    for (const other of placed) {
      const distance = Math.max(Math.abs(x - other.x), Math.abs(y - other.y));
      size = Math.min(size, 2 * (distance - gap - other.size / 2));
    }
    return size;
  }
  for (const slot of homeSlots) {
    const desired = Math.min(slot.size, width * .23, height * .22);
    const xs = slot.side === 'center' ? [width / 2] :
      slot.side === 'left' ? [near, far] : [width - near, width - far];
    const ys = slot.side === 'center' ? [height * slot.y, height * .1, height * .8, height * .2] :
      [height * slot.y, height * (slot.y < .5 ? .1 : .9), height * (slot.y < .5 ? .34 : .68)];
    const candidates = [];
    for (const x of xs) for (const y of ys) candidates.push({ x, y });
    for (const y of [.1, .25, .4, .55, .7, .85, .95]) {
      if (slot.side !== 'center') candidates.push({ x: xs[0], y: height * y });
      else candidates.push({ x: width / 2, y: height * y });
    }
    let best = { x: xs[0], y: ys[0], size: 0 };
    for (const candidate of candidates) {
      const size = available(candidate.x, candidate.y, desired);
      if (size > best.size) best = { ...candidate, size };
    }
    if (slot.side === 'center' && best.size < homeMinimumSize) {
      for (const x of [width * .15, width * .85]) {
        for (const y of [.1, .2, .8, .9, .95]) {
          const size = available(x, height * y, desired);
          if (size > best.size) best = { x, y: height * y, size };
        }
      }
    }
    placed.push(best);
  }
  return placed;
}
function updateHomeSpirals(now) {
  if (homeStarted === null) {
    homeStarted = now;
    for (const state of homeSpirals) {
      state.next = now + 1.2 + state.index * .65;
      state.cycle = 0;
      state.armIndex = state.arms[0];
      state.input = state.release = null;
      state.exploding = false;
      state.shots = [];
    }
  }
  for (const state of homeSpirals) {
    if (reducedMotion.matches) {
      state.input = state.release = null;
      state.exploding = false;
      state.shots = [];
      state.next = now + 1.2 + state.index * .65;
      continue;
    }
    if (now >= state.next) {
      state.exploding = (state.index + state.cycle) % 2 === 1;
      state.armIndex = state.arms[state.cycle % state.arms.length];
      state.input = 'ambient';
      state.held = now;
      state.release = null;
      state.next = now + 5 + (state.index % 3) * .6;
    }
    if (state.input !== null && now >= state.held + chargeDuration + .18) {
      const start = state.held + chargeDuration + .18;
      const launch = start + releaseDuration;
      state.input = null;
      state.release = { start, progress: 1, fillEnd: start, launch, regrow: launch + regrowDuration };
      const size = homeLayout?.[state.index].size || 0;
      const tipPixels = Math.min(15, size * .065);
      const arms = state.exploding ? spiralArms.keys() : [state.armIndex];
      state.shots = Array.from(arms, armIndex => {
        const geometry = releaseGeometry(armIndex, size, tipPixels);
        return { armIndex, angle: geometry.angle, rotation: 0, radius: geometry.radius, size,
          tip: geometry.tip, launch };
      });
      state.cycle++;
    }
    state.shots = state.shots.filter(shot => now < shot.launch + .75);
  }
}
function drawHomeSpirals(now) {
  if (!homeLayout) {
    homeProtected = [homeRect($('home').querySelector('.brand')), homeRect($('home').querySelector('nav'))];
    homeLayout = layoutHomeSpirals(canvas.clientWidth, canvas.clientHeight, homeProtected);
  }
  updateHomeSpirals(now);
  const colors = targetColors();
  ctx.save();
  ctx.globalAlpha = .5;
  ctx.beginPath();
  ctx.rect(0, 0, canvas.clientWidth, canvas.clientHeight);
  const gap = homeClearance(canvas.clientHeight);
  for (const rect of homeProtected) {
    if (rect.right > rect.left && rect.bottom > rect.top) {
      ctx.rect(rect.left - gap, rect.top - gap, rect.right - rect.left + gap * 2, rect.bottom - rect.top + gap * 2);
    }
  }
  ctx.clip('evenodd');
  for (const [index, position] of homeLayout.entries()) {
    if (!position.size) continue;
    const state = homeSpirals[index], size = position.size;
    const color = colors[index % colors.length], chargeColor = colors[(index + 3) % colors.length];
    const active = state.input !== null || (state.release && now < state.release.regrow);
    ctx.save();
    ctx.translate(position.x, position.y);
    ctx.translate(-size / 2, -size / 2);
    ctx.scale(size / 568, size / 568);
    ctx.translate(-5, -14);
    ctx.lineWidth = 4.05;
    ctx.lineJoin = 'round';
    for (const [armIndex, arm] of spiralArms.entries()) {
      if (active && (state.exploding || armIndex === state.armIndex)) {
        drawChargingArm(armIndex, now, chargeColor, state, size, Math.min(15, size * .065), color);
      } else {
        paintArm(ctx, arm, color);
      }
    }
    ctx.restore();
    for (const shot of state.shots) {
      if (now < shot.launch) continue;
      const travel = (now - shot.launch) * size * 1.2;
      const x = position.x + shot.radius * cos(shot.angle) - travel * sin(shot.angle);
      const y = position.y + shot.radius * sin(shot.angle) + travel * cos(shot.angle);
      ctx.save();
      ctx.globalAlpha = .5 * (1 - (now - shot.launch) / .75);
      paintProjectile(shot, x, y, chargeColor);
      ctx.restore();
    }
  }
  ctx.restore();
}
const sprites = new Map();
function targetSprite(color) {
  if (sprites.has(color)) return sprites.get(color);
  const sprite = document.createElement('canvas');
  sprite.width = sprite.height = 132;
  const pen = sprite.getContext('2d');
  pen.translate(66, 66);
  targetSpiralTransform(pen, sprite.width);
  for (const arm of spiralArms) paintArm(pen, arm, color);
  sprites.set(color, sprite);
  return sprite;
}
function bonusTargetSprite() {
  const key = `bonus-${data.theme}`;
  if (sprites.has(key)) return sprites.get(key);
  const sprite = document.createElement('canvas');
  sprite.width = sprite.height = 132;
  const pen = sprite.getContext('2d');
  pen.translate(66, 66);
  targetSpiralTransform(pen, sprite.width);
  for (const [index, arm] of spiralArms.entries()) {
    if (data.theme === 'Neon') paintNeonArm(pen, arm, index);
    else paintArm(pen, arm, armGradient(pen, arm));
  }
  sprites.set(key, sprite);
  return sprite;
}
function targetSpiralTransform(pen, size) {
  pen.translate(-size / 2, -size / 2);
  pen.scale(size / 568, size / 568);
  pen.translate(-5, -14);
  pen.lineWidth = 4.05;
  pen.lineJoin = 'round';
}
function burstTargetArms(pen, r, burst, color) {
  for (const [index, arm] of spiralArms.entries()) {
    const tip = releaseTracks[index].at(-1);
    const dx = tip.x - 284, dy = tip.y - 284;
    const distance = Math.hypot(dx, dy);
    const shift = burst * (21 + index % 3 * 7);
    pen.save();
    pen.translate(dx / distance * shift, dy / distance * shift);
    targetSpiralTransform(pen, r * 2.2);
    paintArm(pen, arm, color);
    pen.restore();
  }
}
function targetSpiral(x, y, r, a, color, burst = 0, bonus = false) {
  if (r <= 0) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a);
  ctx.globalAlpha = 1 - burst;
  if (bonus) {
    const size = r * 2.2 * (1 + burst * .45);
    ctx.drawImage(bonusTargetSprite(), -size / 2, -size / 2, size, size);
  } else if (burst) {
    burstTargetArms(ctx, r, burst, color);
  } else {
    const half = r * 1.1;
    ctx.drawImage(targetSprite(color), -half, -half, half * 2, half * 2);
  }
  ctx.restore();
}
function draw(now) {
  const dark = data.theme === 'Neon';
  const colors = targetColors();
  const purple = dark ? '#d982ff' : '#9333ea';
  const tutorial = activeScreen === 'tutorial';
  const surface = tutorial ? tutorialCanvas : canvas;
  ctx = tutorial ? tutorialCtx : gameCtx;
  ctx.clearRect(0, 0, surface.width, surface.height);
  if (tutorial && $('basics').hidden) return;
  if (!game) {
    if (activeScreen === 'home') drawHomeSpirals(now);
    return;
  }
  ctx.save();
  ctx.translate(cx, cy);
  const entrance = spiralScale(now);
  const ring = ringAngle(now);
  if (data.showTargetRing) {
    ctx.save();
    if (ring) ctx.rotate(ring);
    ctx.setLineDash([2, 6]);
    circle(0, 0, orbit, dark ? '#56407a' : '#d6c9f7', 1.4);
    ctx.restore();
  }
  ctx.setLineDash([]);
  if (dark) {
    ctx.shadowBlur = 8;
    ctx.shadowColor = '#b237ff99';
  }
  drawSpiral(entrance, now, spiralStops[0][1]);
  if (game.input !== null && game.aimFraction > 0) {
    for (const armIndex of game.exploding ? spiralArms.keys() : [game.armIndex]) {
      const geometry = releaseGeometry(armIndex);
      ctx.save();
      ctx.rotate(angle + geometry.angle);
      ctx.setLineDash([2, 7]);
      ctx.beginPath();
      ctx.moveTo(geometry.radius, 0);
      ctx.lineTo(geometry.radius, game.direction * Math.sqrt(orbit ** 2 - geometry.radius ** 2) * game.aimFraction);
      ctx.strokeStyle = purple;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }
  }
  for (const t of game.targets) {
    const target = targetPosition(t, now);
    targetSpiral(target.x, target.y, radius(t, now), targetAngle(t, now), colors[t.color], 0, t.bonus);
  }
  for (const shot of game.shots) {
    drawProjectile(shot, now, spiralStops[0][1]);
  }
  for (const b of game.bursts) {
    const age = (now - b.hit) / .55;
    const { x, y } = targetPosition(b, b.hit);
    targetSpiral(x, y, b.r, targetAngle(b, b.hit), colors[b.color], age, b.bonus);
    ctx.fillStyle = b.bonus ? (dark ? '#ffd900' : '#b63a12') : colors[b.color];
    ctx.font = `bold 18px ${fontFamily}`;
    ctx.textAlign = 'center';
    ctx.globalAlpha = 1 - age;
    ctx.fillText(`+${b.reward}`, x, y - age * 24);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}
function frame() {
  const now = performance.now() / 1000;
  advance(now);
  draw(now);
  requestAnimationFrame(frame);
}
if (!history.state?.cirque || history.state.screen !== screenFromHash()) {
  history.replaceState({ cirque: true, screen: screenFromHash() }, '', location.href);
}
showScreen(screenFromHash());
frame();
