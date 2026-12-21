'use strict';

const $ = id => document.getElementById(id);
const canvas = document.querySelector('canvas');
const ctx = canvas.getContext('2d');
const spiral = document.createElement('canvas');
const fontFamily = getComputedStyle(document.documentElement).fontFamily;
const tau = Math.PI * 2;
const profiles = {
  Easy:   { speed: .66, interval: .84, life: 12, shrink: 3 },
  Medium: { speed: .95, interval: .78, life: 9, shrink: 2 },
  Hard:   { speed: 1.33, interval: .69, life: 6, shrink: 1.2 }
};
const data = {
  theme: 'Standard', difficulty: 'Easy', best: 0, played: 0, longest: 0,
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
  const free = [];
  for (let i = 0; i < 15; i++) {
    if (!game.targets.some(t => t.slot === i)) free.push(i);
  }
  if (!free.length) return;
  const slot = free[Math.floor(Math.random() * free.length)];
  const a = slot * tau / 15 + game.offset;
  game.targets.push({ slot, born: now, x: cos(a), y: sin(a), color: slot % 8 });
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
    reversed: false, score: 0, targets: [], shots: [], bursts: [], offset: Math.random() * tau,
    ready: now, input: null, next: now
  };
  resize();
  for (let i = 0; i < 6; i++) spawn(now - i * game.interval);
  data.played++;
  data.sizes[orbit < 160 ? 'Small' : orbit < 230 ? 'Medium' : 'Large']++;
  data.last = Date.now();
  save();
  $('score').textContent = '0';
  $('time').textContent = '30';
  $('time').classList.remove('urgent');
  advance(now);
}
function finish(now, timeout) {
  const elapsed = now - game.start;
  data.longest = Math.max(data.longest, elapsed);
  if (!game.reversed) data.plain++;
  data.last = Date.now();
  save();
  $('result').textContent = `${game.score} ${game.score === 1 ? 'point' : 'points'}`;
  $('summary').textContent = `${duration(elapsed)} · Best: ${data.best}`;
  game = null;
  $('fire').classList.remove('charging');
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
    x: hub * cos(shot.angle) - travel * sin(shot.angle) * orbit,
    y: hub * sin(shot.angle) + travel * cos(shot.angle) * orbit
  };
}
function step(now) {
  const g = game;
  g.targets = g.targets.filter(t => now < t.born + g.life);
  if (now >= g.next) {
    spawn(now);
    g.next = now + g.interval;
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
      g.deadline = now + 30;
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
  game.reversed = true;
}
$('reverse').onclick = reverse;
function charge(input) {
  const now = performance.now() / 1000;
  advance(now);
  if (!game || game.input !== null || now < game.ready) return;
  game.input = input;
  game.held = now;
  $('fire').classList.add('charging');
}
function release(input, cancel = false) {
  if (!game || input !== game.input) return;
  const now = performance.now() / 1000;
  advance(now);
  if (!game) return;
  game.input = null;
  $('fire').classList.remove('charging');
  if (cancel) return;
  game.shots.push({ angle, speed: game.direction * (2 + game.speed), launch: now + .11 });
  game.ready = now + .31;
}
const fire = $('fire');
fire.onpointerdown = e => {
  if (e.button !== 0) return;
  fire.setPointerCapture(e.pointerId);
  charge(e.pointerId);
};
fire.onpointerup = e => release(e.pointerId);
fire.onpointercancel = fire.onlostpointercapture = e => release(e.pointerId, true);
fire.oncontextmenu = e => e.preventDefault();
window.addEventListener('blur', () => {
  if (game && game.input !== null) release(game.input, true);
});
window.addEventListener('keydown', e => {
  if (!game || !['Space', 'KeyR'].includes(e.code)) return;
  if (e.code === 'Space' && e.target instanceof Element && e.target.closest('button') && e.target !== fire) return;
  e.preventDefault();
  if (!e.repeat) e.code === 'Space' ? charge('space') : reverse();
});
window.addEventListener('keyup', e => {
  if (e.code === 'Space') release('space');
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
function string(a, color, width, from = 0, to = 1, pen = ctx) {
  pen.strokeStyle = color;
  pen.lineWidth = width;
  pen.beginPath();
  for (let i = 0; i <= 32; i++) {
    const t = from + (to - from) * i / 32;
    const r = hub * (.12 + .88 * t);
    const theta = a - 2.25 * (1 - t);
    pen.lineTo(r * cos(theta), r * sin(theta));
  }
  pen.stroke();
}
// Only the release string changes shape. Rotate the rest as one layer.
function drawSpiral(colors) {
  const size = hub * 2 + 6;
  if (!spiral.width) {
    spiral.width = spiral.height = Math.ceil(size * Math.max(2, devicePixelRatio));
    const pen = spiral.getContext('2d');
    pen.translate(spiral.width / 2, spiral.height / 2);
    pen.scale(spiral.width / size, spiral.height / size);
    pen.lineCap = 'round';
    const count = 48;
    for (let i = 1; i < count; i++) {
      const f = i * colors.length / count;
      const a = colors[Math.floor(f)], b = colors[Math.ceil(f) % colors.length];
      const color = `color-mix(in srgb, ${a}, ${b} ${(f % 1) * 100}%)`;
      string(tau * i / count, color, hub * .025, 0, 1, pen);
    }
  }
  ctx.save();
  ctx.rotate(angle);
  ctx.drawImage(spiral, -size / 2, -size / 2, size, size);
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
  ctx.setLineDash([2, 6]);
  circle(0, 0, orbit, dark ? '#56407a' : '#d6c9f7', 1.4);
  ctx.setLineDash([]);
  if (dark) {
    ctx.shadowBlur = 8;
    ctx.shadowColor = '#b237ff99';
  }
  drawSpiral(colors);
  const width = Math.max(4, hub * .055);
  const ink = dark ? '#ffffff' : '#28164f';
  const progress = clamp(1 + (now - game.ready) / .2);
  if (progress) string(angle, ink, width, 0, progress);
  if (game.input !== null) {
    string(angle, purple, width + 1, 1 - clamp((now - game.held) * 6));
    ctx.save();
    ctx.rotate(angle);
    ctx.setLineDash([2, 7]);
    ctx.beginPath();
    ctx.moveTo(hub, 0);
    ctx.lineTo(hub, game.direction * Math.sqrt(orbit ** 2 - hub ** 2));
    ctx.strokeStyle = purple;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }
  if (progress === 1) circle(hub * cos(angle), hub * sin(angle), 5 * scale, game.input === null ? ink : purple);
  for (const t of game.targets) {
    rosette(t.x * orbit, t.y * orbit, radius(t, now), (now - t.born) * 1.8, colors[t.color]);
  }
  for (const shot of game.shots) {
    const p = position(shot, now);
    if (now < shot.launch) string(shot.angle, purple, width, 1 - (shot.launch - now) / .11);
    circle(p.x, p.y, 5 * scale, purple);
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
