'use strict';

const $ = id => document.getElementById(id);
const canvas = document.querySelector('canvas');
const ctx = canvas.getContext('2d');
const spiral = document.createElement('canvas');
const fontFamily = getComputedStyle(document.documentElement).fontFamily;
const tau = Math.PI * 2;
const profiles = {
  Easy:   { speed: .66, interval: .84, life: 12, shrink: 3, targetCap: 15, aimFraction: 1 },
  Medium: { speed: .95, interval: .78, life: 9, shrink: 2, targetCap: 11, aimFraction: .5 },
  Hard:   { speed: 1.33, interval: .69, life: 6, shrink: 1.2, targetCap: 7, aimFraction: 0 }
};
const data = {
  theme: 'Standard', difficulty: 'Medium', best: 0, played: 0, longest: 0,
  plain: 0, last: null, sizes: { Small: 0, Medium: 0, Large: 0 }
};
const storageKey = 'cirque.v1';
try {
  Object.assign(data, JSON.parse(localStorage.getItem(storageKey)));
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
}
settings();

function duration(seconds) {
  return [Math.floor(seconds / 60), Math.floor(seconds % 60)]
    .map(n => String(n).padStart(2, '0')).join(':');
}
function showStats() {
  for (const key of ['best', 'played', 'plain']) $(key).textContent = data[key];
  $('longest').textContent = duration(data.longest);
  $('days').textContent = data.last ? Math.max(0, Math.floor((Date.now() - data.last) / 86400000)) : '—';
  $('sizes').replaceChildren();
  for (const [label, games] of Object.entries(data.sizes)) {
    const item = document.createElement('div');
    const name = document.createElement('span');
    const count = document.createElement('strong');
    name.textContent = label;
    count.textContent = games;
    item.append(count, name);
    $('sizes').append(item);
  }
}

let game = null;
let activeScreen = 'home';
let angle = 0;
let cx, cy, orbit, hub, scale;
let previous = performance.now() / 1000;
const palette = ['#6640ed', '#4b62ff', '#8636ee', '#c331db', '#f03895', '#ff7050', '#f73594', '#9835f1'];
const neon = ['#22eafa', '#398aff', '#af56ff', '#ff40ea', '#ff3487', '#ff9e4b', '#ff3487', '#af56ff'];
const clamp = n => Math.max(0, Math.min(1, n));
const cos = Math.cos, sin = Math.sin;
const entranceDuration = .8;
const targetStagger = .15;
const chargeDuration = .3;
const releaseDuration = .18;
const regrowDuration = .22;
const tipLength = 15;
const powerUpLimit = 5;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

function spiralScale(now) {
  if (reducedMotion.matches) return 1;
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
  const changed = activeScreen !== name;
  activeScreen = name;
  for (const section of document.querySelectorAll('main > section')) {
    section.hidden = section.id !== name;
  }
  if (name === 'stats') showStats();
  if (name === 'game') {
    if (!game && $('over').hidden) start();
    else if (!game && changed) $('retry').focus();
    else resize();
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

function resize() {
  spiral.width = 0;
  const dpr = devicePixelRatio || 1;
  canvas.width = Math.round(canvas.clientWidth * dpr);
  canvas.height = Math.round(canvas.clientHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.lineCap = 'round';
  const rect = $('board').getBoundingClientRect();
  cx = rect.x + rect.width / 2;
  cy = rect.y + rect.height / 2;
  const half = Math.min(rect.width, rect.height) / 2;
  orbit = Math.max(1, half - 25);
  hub = orbit * .5;
  scale = Math.min(1, orbit / 112);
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
  game.targets.push({ slot, born: now, x: cos(a), y: sin(a), color: slot % 8 });
  return true;
}
function start() {
  if (activeScreen !== 'game') {
    navigate('game');
    return;
  }
  $('over').hidden = true;
  $('game-content').hidden = false;
  const now = previous = performance.now() / 1000;
  game = {
    ...profiles[data.difficulty], start: now, deadline: now + 30, direction: 1,
    usedPowerUp: false, powerUps: { addTime: powerUpLimit, explode: powerUpLimit },
    score: 0, targets: [], shots: [], bursts: [], offset: Math.random() * tau,
    ready: now, input: null, release: null, armIndex: 1, exploding: false,
    next: now + entranceDuration, initialSpawns: 6
  };
  for (const id of ['fire', 'explode']) $(id).classList.remove('charging');
  updatePowerUps();
  resize();
  data.played++;
  data.sizes[orbit < 160 ? 'Small' : orbit < 230 ? 'Medium' : 'Large']++;
  data.last = Date.now();
  save();
  $('score').textContent = '0';
  $('time').textContent = '30';
  $('time').classList.remove('urgent');
  advance(now);
}
function updatePowerUps() {
  for (const [id, count] of [['add-time', game.powerUps.addTime], ['explode', game.powerUps.explode]]) {
    $(`${id}-count`).textContent = String(count);
    $(id).disabled = count === 0;
  }
}
function finish(now, timeout) {
  const elapsed = now - game.start;
  data.longest = Math.max(data.longest, elapsed);
  if (!game.usedPowerUp) data.plain++;
  data.last = Date.now();
  save();
  $('result').textContent = `${game.score} ${game.score === 1 ? 'point' : 'points'}`;
  $('summary').textContent = `${duration(elapsed)} · Best: ${data.best}`;
  game = null;
  for (const id of ['fire', 'explode']) $(id).classList.remove('charging');
  if (timeout) {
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

function radius(t, now) {
  const age = now - t.born;
  return 20 * scale * clamp(Math.min(age / 1.1, (game.life - age) / game.shrink));
}
function points(diameter) {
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
  g.targets = g.targets.filter(t => now < t.born + g.life);
  if (now >= g.next) {
    if (spawn(now) && g.initialSpawns) g.initialSpawns--;
    g.next = now + (g.initialSpawns ? targetStagger : g.interval);
  }
  g.bursts = g.bursts.filter(b => now - b.hit < .55);
  g.shots = g.shots.filter(shot => {
    if (now < shot.launch) return true;
    const p = position(shot, now);
    if (Math.hypot(p.x, p.y) > orbit + 32) return false;
    for (const t of g.targets) {
      const r = radius(t, now);
      const dx = Math.max(0, Math.abs(p.x - t.x * orbit) - 5 * scale);
      const dy = Math.max(0, Math.abs(p.y - t.y * orbit) - 5 * scale);
      if (!r || dx * dx + dy * dy > r * r) continue;
      const reward = points(2 * r);
      g.score += reward;
      if (g.score > data.best) {
        data.best = g.score;
        save();
      }
      $('score').textContent = g.score;
      g.deadline += 3;
      g.bursts.push({ ...t, r, hit: now, reward });
      g.targets.splice(g.targets.indexOf(t), 1);
      return false;
    }
    return true;
  });
  if (now >= g.deadline) finish(g.deadline, true);
}
function advance(now) {
  // Substep across dropped frames so a projectile cannot skip a small target.
  while (game && previous < now) {
    const next = Math.min(now, game.deadline, previous + 1 / 240);
    angle += (next - previous) * game.speed * game.direction;
    angle += (spiralScale(next) - spiralScale(previous)) * tau;
    previous = next;
    step(next);
  }
  if (game) {
    const seconds = Math.ceil(game.deadline - now);
    if ($('time').textContent !== String(seconds)) $('time').textContent = seconds;
    $('time').classList.toggle('urgent', seconds <= 5);
  }
  previous = now;
}
function reverse() {
  advance(performance.now() / 1000);
  if (!game) return;
  game.direction *= -1;
  game.usedPowerUp = true;
}
$('add-time').onclick = () => {
  const now = performance.now() / 1000;
  advance(now);
  if (!game || !game.powerUps.addTime) return;
  game.powerUps.addTime--;
  game.deadline += 10;
  game.usedPowerUp = true;
  updatePowerUps();
  advance(now);
};
function charge(input, exploding = false) {
  const now = performance.now() / 1000;
  advance(now);
  if (!game || game.input !== null || now < game.ready || (exploding && !game.powerUps.explode)) return;
  if (game.release && !game.exploding) {
    game.armIndex = (game.armIndex + 1) % spiralArms.length;
  }
  game.exploding = exploding;
  spiral.width = 0;
  game.input = input;
  game.held = now;
  game.release = null;
  $(exploding ? 'explode' : 'fire').classList.add('charging');
}
function release(input, cancel = false) {
  if (!game || input !== game.input) return;
  const now = performance.now() / 1000;
  advance(now);
  if (!game) return;
  const progress = clamp((now - game.held) / chargeDuration);
  game.input = null;
  $(game.exploding ? 'explode' : 'fire').classList.remove('charging');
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
      tip: geometry.tip, speed: game.direction * (2 + game.speed), launch
    });
  }
  if (game.exploding) {
    game.powerUps.explode--;
    game.usedPowerUp = true;
    updatePowerUps();
  }
  game.ready = launch + regrowDuration;
}
const fire = $('fire');
for (const button of [fire, $('explode')]) {
  button.onpointerdown = e => {
    if (e.button !== 0) return;
    button.setPointerCapture(e.pointerId);
    charge(e.pointerId, button.id === 'explode');
  };
  button.onpointerup = e => release(e.pointerId);
  button.onpointercancel = button.onlostpointercapture = e => release(e.pointerId, true);
  button.oncontextmenu = e => e.preventDefault();
}
window.addEventListener('blur', () => {
  if (game && game.input !== null) release(game.input, true);
});
window.addEventListener('keydown', e => {
  if (!game) return;
  const explodeKey = e.target === $('explode') && ['Space', 'Enter'].includes(e.code);
  if (!explodeKey && !['Space', 'KeyR'].includes(e.code)) return;
  if (e.code === 'Space' && e.target instanceof Element && e.target.closest('button') && e.target !== fire && !explodeKey) return;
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

function releaseGeometry(armIndex = game.armIndex) {
  const size = hub * 2.18;
  const tip = releaseTracks[armIndex].at(-1);
  const dx = tip.x - 289, dy = tip.y - 298;
  return {
    size, angle: Math.atan2(dy, dx), radius: Math.hypot(dx, dy) * size / 568,
    tip: Math.max(0, 1 - tipLength / (tip.length * size / 568))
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
function paintArm(pen, arm, paint, ribbon) {
  pen.save();
  if (ribbon) pen.clip(ribbon);
  pen.fillStyle = pen.strokeStyle = paint;
  pen.fill(arm.path);
  pen.stroke(arm.path);
  pen.restore();
}
function drawChargingArm(armIndex, now, purple) {
  const arm = spiralArms[armIndex], gradient = armGradient(ctx, arm);
  const r = game.release;
  if (game.input !== null) {
    paintArm(ctx, arm, gradient);
    const progress = clamp((now - game.held) / chargeDuration);
    if (progress) paintArm(ctx, arm, purple, releaseRibbon(1 - progress, 1, armIndex));
  } else if (r && now < r.fillEnd) {
    paintArm(ctx, arm, gradient);
    const progress = r.progress + (1 - r.progress) * clamp((now - r.start) / (r.fillEnd - r.start));
    if (progress) paintArm(ctx, arm, purple, releaseRibbon(1 - progress, 1, armIndex));
  } else if (r && now < r.launch) {
    const progress = clamp((now - r.fillEnd) / releaseDuration);
    const from = releaseGeometry(armIndex).tip * (1 - (1 - progress) ** 2);
    paintArm(ctx, arm, purple, releaseRibbon(from, 1, armIndex));
  } else if (r && now < r.regrow) {
    const progress = clamp((now - r.launch) / regrowDuration);
    if (progress) paintArm(ctx, arm, gradient, releaseRibbon(0, progress, armIndex));
  } else {
    paintArm(ctx, arm, gradient);
  }
}

function drawSpiral(entrance, now, purple) {
  if (!entrance) return;
  const size = hub * 2.18;
  if (!spiral.width) {
    spiral.width = spiral.height = Math.ceil(size * Math.max(2, devicePixelRatio));
    const pen = spiral.getContext('2d');
    pen.scale(spiral.width / 568, spiral.height / 568);
    pen.translate(-5, -14);
    pen.lineWidth = 4.05;
    pen.lineJoin = 'round';
    for (const [index, arm] of spiralArms.entries()) {
      if (!game.exploding && index !== game.armIndex) paintArm(pen, arm, armGradient(pen, arm));
    }
  }
  ctx.save();
  ctx.scale(entrance, entrance);
  ctx.rotate(angle);
  ctx.drawImage(spiral, -size / 2, -size / 2, size, size);
  ctx.translate(-size / 2, -size / 2);
  ctx.scale(size / 568, size / 568);
  ctx.translate(-5, -14);
  ctx.lineWidth = 4.05;
  ctx.lineJoin = 'round';
  for (const armIndex of game.exploding ? spiralArms.keys() : [game.armIndex]) {
    drawChargingArm(armIndex, now, purple);
  }
  ctx.restore();
}
function drawProjectile(shot, now, purple) {
  if (now < shot.launch) return;
  const p = position(shot, now);
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(shot.rotation);
  ctx.scale(shot.size / 568, shot.size / 568);
  const tip = releaseTracks[shot.armIndex].at(-1);
  ctx.translate(-tip.x, -tip.y);
  ctx.lineWidth = 4.05;
  ctx.lineJoin = 'round';
  paintArm(ctx, spiralArms[shot.armIndex], purple, releaseRibbon(shot.tip, 1, shot.armIndex));
  ctx.restore();
}
const sprites = new Map();
function targetSprite(color) {
  if (sprites.has(color)) return sprites.get(color);
  const sprite = document.createElement('canvas');
  sprite.width = sprite.height = 132;
  const pen = sprite.getContext('2d');
  pen.translate(66, 66);
  pen.scale(3, 3);
  pen.fillStyle = color + '21';
  pen.strokeStyle = color;
  pen.lineWidth = 1.8;
  pen.beginPath();
  pen.arc(0, 0, 20, 0, tau);
  pen.fill();
  pen.stroke();
  spokes(pen, 20, 0);
  sprites.set(color, sprite);
  return sprite;
}
function spokes(pen, r, burst) {
  pen.lineWidth = Math.min(1.3, r / 8);
  pen.lineCap = 'round';
  pen.beginPath();
  for (let i = 0; i < 16; i++) {
    const shift = burst * (21 + i % 3 * 7);
    pen.moveTo(shift, -r * .13);
    pen.quadraticCurveTo(shift + r * .33, -r * .5, shift + r * .91, 0);
    pen.rotate(tau / 16);
  }
  pen.stroke();
}
function rosette(x, y, r, a, color, burst = 0) {
  if (r <= 0) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a);
  ctx.globalAlpha = 1 - burst;
  if (burst) {
    ctx.strokeStyle = color;
    spokes(ctx, r, burst);
  } else {
    const half = r * 1.1;
    ctx.drawImage(targetSprite(color), -half, -half, half * 2, half * 2);
  }
  ctx.restore();
}
function draw(now) {
  const dark = data.theme === 'Neon';
  const colors = dark ? neon : palette;
  const purple = dark ? '#d982ff' : '#9333ea';
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!game) return;
  ctx.save();
  ctx.translate(cx, cy);
  const entrance = spiralScale(now);
  ctx.setLineDash([2, 6]);
  circle(0, 0, orbit, dark ? '#56407a' : '#d6c9f7', 1.4);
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
    rosette(t.x * orbit, t.y * orbit, radius(t, now), (now - t.born) * 1.8, colors[t.color]);
  }
  for (const shot of game.shots) {
    drawProjectile(shot, now, spiralStops[0][1]);
  }
  for (const b of game.bursts) {
    const age = (now - b.hit) / .55;
    const x = b.x * orbit, y = b.y * orbit;
    rosette(x, y, b.r, (b.hit - b.born) * 1.8, colors[b.color], age);
    ctx.fillStyle = colors[b.color];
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
