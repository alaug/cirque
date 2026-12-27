const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const zlib = require('node:zlib');

const source = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');
const homeMarkup = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const styles = fs.readFileSync(path.join(__dirname, '..', 'style.css'), 'utf8');
const iconMarkup = fs.readFileSync(path.join(__dirname, '..', 'cirque-spiral.svg'), 'utf8');
const neonIconMarkup = fs.readFileSync(path.join(__dirname, '..', 'cirque-spiral-neon-icon.svg'), 'utf8');

function setup(saved = null) {
  const elements = new Map();
  const rootClasses = new Set(), windowEvents = new Map();
  function element(id) {
    if (!elements.has(id)) {
      const classes = new Set();
      const style = new Map();
      elements.set(id, {
        id, hidden: id === 'over', children: [], textContent: '', attributes: {},
        style: { setProperty(name, value) { style.set(name, value); }, getPropertyValue(name) { return style.get(name) ?? ''; } },
        classList: {
          add(name) { classes.add(name); }, remove(name) { classes.delete(name); },
          toggle(name, force) { if (force ?? !classes.has(name)) classes.add(name); else classes.delete(name); },
          contains(name) { return classes.has(name); }
        },
        setAttribute(name, value) { this.attributes[name] = value; },
        getAttribute(name) { return this.attributes[name] ?? null; }, focus() {},
        replaceChildren(...children) { this.children = children; },
        append(...children) { this.children.push(...children); },
        querySelector(selector) { return element(`${id}-${selector.slice(1)}`); },
        setPointerCapture(pointerId) { this.pointerId = pointerId; },
        getBoundingClientRect: () => ({ x: 0, y: 0, width: 400, height: 400 })
      });
    }
    return elements.get(id);
  }
  for (const [key, names] of [['difficulty', ['Easy', 'Medium', 'Hard']], ['theme', ['Standard', 'Neon']]]) {
    element(key).children = names.map(name => {
      const button = element(`${key}-${name}`);
      button.textContent = name;
      return button;
    });
  }
  element('home').querySelector = selector => element(selector === '.brand' ? 'home-brand' : 'home-nav');
  const moreTabs = [element('settings-tab'), element('about-tab'), element('games-tab')];
  for (const [index, tab] of moreTabs.entries()) {
    tab.parentElement = { querySelectorAll: () => moreTabs };
    tab.setAttribute('aria-controls', ['settings', 'about', 'games'][index]);
  }
  element('about').hidden = element('games').hidden = true;
  element('tutorial-board').getBoundingClientRect = () => ({ x: 20, y: 120, width: 360, height: 260 });
  const tutorialCanvas = element('tutorial-canvas');
  tutorialCanvas.width = tutorialCanvas.height = 0;
  element('logo').setAttribute('src', 'cirque-spiral.svg');
  element('home-brand').getBoundingClientRect = () => ({ x: 100, y: 60, width: 200, height: 60 });
  element('home-nav').getBoundingClientRect = () => ({ x: 75, y: 160, width: 250, height: 180 });
  const lines = [];
  const clips = [], alphas = [], fills = [], strokes = [], images = [], rotations = [], scales = [], gradients = [], translates = [];
  function drawingPen() {
    return {
      fills: [], strokes: [], gradients: 0,
      save() {}, restore() {}, translate() {}, scale() {},
      fill(path) { this.fills.push({ path, color: this.fillStyle }); },
      stroke(path) { this.strokes.push({ path, color: this.strokeStyle }); },
      createLinearGradient() { this.gradients++; const gradient = { stops: [], addColorStop(offset, color) { this.stops.push([offset, color]); } }; return gradient; }
    };
  }
  const pen = {
    setTransform() {}, clearRect() {}, setLineDash() {}, set shadowBlur(value) { this.blur = value; },
    save() {
      (this.stack ??= []).push(Object.fromEntries(['lineWidth', 'lineJoin', 'strokeStyle', 'fillStyle', 'shadowColor', 'blur', 'alpha'].map(key => [key, this[key]])));
    },
    restore() {
      Object.assign(this, this.stack.pop());
    },
    beginPath() {}, arc() {}, rect() {},
    translate(x, y) { translates.push({ x, y }); },
    rotate(angle) { rotations.push(angle); },
    scale(x, y) { scales.push({ x, y }); },
    fill(path) { fills.push({ path, color: this.fillStyle }); },
    stroke(path) { strokes.push({ path, color: this.strokeStyle, width: this.lineWidth, blur: this.blur, shadow: this.shadowColor, alpha: this.alpha }); },
    drawImage(image, x, y, width, height) { images.push({ image, x, y, width, height }); },
    fillText() {},
    clip(rule) { clips.push(rule); },
    createLinearGradient() { const gradient = { stops: [], addColorStop(offset, color) { this.stops.push([offset, color]); } }; gradients.push(gradient); return gradient; },
    set globalAlpha(value) { this.alpha = value; alphas.push(value); },
    moveTo(x, y) { lines.push({ x, y }); },
    lineTo(x, y) { lines.push({ x, y }); }
  };
  const canvas = {
    clientWidth: 400, clientHeight: 400,
    getContext: () => pen
  };
  const tutorialPen = Object.create(pen);
  tutorialPen.translates = [];
  tutorialPen.clears = [];
  tutorialPen.transforms = [];
  tutorialPen.translate = (x, y) => tutorialPen.translates.push({ x, y });
  tutorialPen.clearRect = (...args) => tutorialPen.clears.push(args);
  tutorialPen.setTransform = (...args) => tutorialPen.transforms.push(args);
  tutorialCanvas.getContext = () => tutorialPen;
  const clock = { now: 0 };
  const storage = {
    value: saved && JSON.stringify(saved),
    getItem() { return this.value; },
    setItem(key, value) { this.value = value; }
  };
  function createElement(tag) {
    if (tag === 'canvas') {
      const pen = drawingPen();
      return { getContext: () => pen };
    }
    return { children: [], textContent: '', append(...children) { this.children.push(...children); } };
  }
  const motion = { matches: false };
  const context = vm.createContext({
    document: {
      getElementById: element, querySelector: () => canvas, querySelectorAll: selector => selector === '[role=tab]' ? moreTabs : [],
      createElement,
      documentElement: { classList: { toggle(name, force) { if (force) rootClasses.add(name); else rootClasses.delete(name); } } }
    },
    window: { addEventListener(name, handler) { windowEvents.set(name, handler); } }, getComputedStyle: () => ({ fontFamily: 'sans-serif' }),
    localStorage: storage, DOMException, Path2D: class {
      constructor(path) { this.path = path; }
      moveTo() {} lineTo() {} closePath() {}
    },
    Element: class { closest() { return null; } },
    Image: class { constructor() { this.complete = false; this.naturalWidth = 0; } },
    ResizeObserver: class { observe() {} }, matchMedia: () => motion,
    performance: { now: () => clock.now }, requestAnimationFrame() {}, devicePixelRatio: 1,
    history: { state: null, replaceState(state) { this.state = state; }, pushState(state) { this.state = state; } },
    location: { hash: '#play', href: 'http://localhost/#play' }
  });
  vm.runInContext(source, context);
  const game = vm.runInContext('game', context);
  const orbit = vm.runInContext('orbit', context);
  if (game) game.next = Infinity;
  return {
    game, clock, element, lines, orbit, storage, motion, clips, alphas, fills, strokes, images, rotations, scales, gradients, translates, tutorialCanvas, tutorialPen,
    rootClasses,
    showScreen: name => vm.runInContext(`showScreen('${name}')`, context),
    showStats: () => vm.runInContext('showStats()', context),
    dispatchWindow(name, event) { windowEvents.get(name)?.(event); },
    advance: now => vm.runInContext(`advance(${now})`, context),
    angle: () => vm.runInContext('angle', context),
    ringAngle: now => vm.runInContext(`ringAngle(${now})`, context),
    targetPosition: (target, now) => {
      context.testTarget = target;
      return vm.runInContext(`targetPosition(testTarget, ${now})`, context);
    },
    reverse: () => vm.runInContext('reverse()', context),
    upcomingArm: () => vm.runInContext('upcomingArm()', context),
    spawn: now => vm.runInContext(`spawn(${now})`, context),
    draw: now => vm.runInContext(`draw(${now})`, context),
    targetSprite: color => vm.runInContext(`targetSprite('${color}')`, context),
    bonusTargetSprite: () => vm.runInContext('bonusTargetSprite()', context),
    drawTarget: (color, burst) => vm.runInContext(`targetSpiral(0, 0, 20, 0, '${color}', ${burst})`, context),
    drawBonusTarget: (burst = 0) => vm.runInContext(`targetSpiral(0, 0, 20, 0, '#6640ed', ${burst}, true)`, context),
    palettes: () => Array.from(vm.runInContext('[palette, neon]', context), colors => Array.from(colors)),
    drawHome: now => vm.runInContext(`drawHomeSpirals(${now})`, context),
    updateHome: now => vm.runInContext(`updateHomeSpirals(${now})`, context),
    homeSpirals: () => Array.from(vm.runInContext('homeSpirals', context)),
    setHomeLayout(width, height, rects) {
      context.testRects = rects;
      vm.runInContext(`homeLayout = layoutHomeSpirals(${width}, ${height}, testRects)`, context);
    },
    layoutHome(width, height, rects) {
      context.testRects = rects;
      return Array.from(vm.runInContext(`layoutHomeSpirals(${width}, ${height}, testRects)`, context));
    },
    start: () => vm.runInContext('start(); game', context),
    currentGame: () => vm.runInContext('game', context),
    charge: (input, exploding = false) => vm.runInContext(`charge('${input}', ${exploding})`, context),
    release: (input, cancel = false) => vm.runInContext(`release('${input}', ${cancel})`, context),
    position: (shot, now) => {
      context.testShot = shot;
      return vm.runInContext(`position(testShot, ${now})`, context);
    },
    tutorialGeometry: arm => vm.runInContext(`releaseGeometry(${arm})`, context),
    hitAt(now, age = .5) {
      game.targets.push({ slot: 0, born: now - age, x: 1, y: 0, color: 0 });
      game.shots.push({ radius: orbit, angle: vm.runInContext(`ringAngle(${now})`, context), speed: 0, launch: now });
    }
  };
}

test('the main spiral completes its entrance turn and then stays still in every difficulty', () => {
  for (const difficulty of ['Easy', 'Medium', 'Hard']) {
    const { game, advance, angle, draw, rotations, scales } = setup({ difficulty, showTargetRing: true });
    assert.equal(angle(), 0);
    draw(0);
    assert.deepEqual(scales, []);
    assert.deepEqual(rotations, []);

    advance(.4);
    const midway = angle();
    assert.ok(midway > 0 && midway < Math.PI * 2);
    draw(.4);
    assert.ok(scales.some(scale => scale.x > 0 && scale.x < 1 && scale.y === scale.x));
    assert.ok(rotations.includes(midway));

    advance(.8);
    assert.equal(angle(), Math.PI * 2);
    const settled = angle();
    for (const now of [1, 2, 5, 10]) {
      advance(now);
      assert.equal(angle(), settled);
      rotations.length = 0;
      draw(now);
      assert.equal(rotations.at(-1), settled);
      assert.ok(Math.abs(rotations[0] - (now - .8) * .105) < .00001);
    }
    assert.equal(game.direction, 1);
  }
});

test('reversing changes shot direction without rotating the spiral during or after entrance', () => {
  const { game, advance, angle, clock, reverse, charge, release } = setup();
  advance(.4);
  const beforeReverse = angle();
  clock.now = 400;
  reverse();
  assert.equal(angle(), beforeReverse);
  assert.equal(game.direction, -1);
  advance(.8);
  assert.equal(angle(), Math.PI * 2);

  clock.now = 1000;
  charge('fire');
  release('fire');
  assert.equal(game.shots[0].speed, -(2 + game.speed));
  assert.equal(game.shots[0].rotation, Math.PI * 2);
  advance(2);
  clock.now = 2000;
  reverse();
  assert.equal(game.direction, 1);
  assert.equal(angle(), Math.PI * 2);
  charge('fire');
  release('fire');
  assert.equal(game.shots.at(-1).speed, 2 + game.speed);
  assert.equal(game.shots.at(-1).rotation, Math.PI * 2);
  assert.equal(game.usedPowerUp, true);
});

test('reduced motion and retries keep the main spiral still after it appears', () => {
  const { motion, clock, start, advance, angle, draw, rotations, scales } = setup();
  motion.matches = true;
  clock.now = 1000;
  start();
  assert.equal(angle(), 0);
  advance(1.5);
  assert.equal(angle(), 0);
  draw(1.5);
  assert.ok(scales.some(scale => scale.x === 1 && scale.y === 1));
  assert.equal(rotations.at(-1), 0);

  motion.matches = false;
  clock.now = 2000;
  start();
  assert.equal(angle(), 0);
  advance(2.4);
  assert.ok(angle() > 0 && angle() < Math.PI * 2);
  advance(2.8);
  assert.equal(angle(), Math.PI * 2);
  advance(3);
  assert.equal(angle(), Math.PI * 2);
});

test('the main Neon spiral uses flat gradient arms at rest and preserves charging and theme switching', () => {
  const { game, clock, element, draw, charge, release, images, fills, gradients } = setup({ theme: 'Neon' });
  assert.equal(element('logo').getAttribute('src'), 'cirque-spiral-neon-icon.svg');
  draw(.8);
  assert.ok(gradients.some(gradient => gradient.stops.some(([, color]) => color === '#6d22f0')));
  assert.equal(images.length, 0);

  charge('fire');
  images.length = fills.length = gradients.length = 0;
  draw(.8);
  assert.equal(images.length, 0);
  assert.ok(gradients.some(gradient => gradient.stops.some(([, color]) => color === '#cdb4ff')));
  assert.ok(fills.some(entry => entry.color === '#4c1688'));
  clock.now = 1000;
  release('fire');
  images.length = fills.length = 0;
  draw(1.3);
  assert.equal(images.length, 0);
  assert.ok(fills.some(entry => entry.color === '#4c1688'));
  draw(1.6);
  assert.equal(images.length, 0);

  element('theme-Standard').onclick();
  images.length = gradients.length = 0;
  draw(1.6);
  assert.ok(gradients.some(gradient => gradient.stops.some(([, color]) => color === '#ffd900')));
  assert.equal(game.shots.length, 1);
});

test('the main Neon spiral has no glow at rest, while Fire charges, releases, or regenerates', () => {
  const paths = Array.from(iconMarkup.matchAll(/<path[^>]* d="([^"]+)"/g), match => match[1]);
  const { clock, draw, charge, release, strokes } = setup({ theme: 'Neon' });
  const glow = () => strokes.filter(entry => entry.path && entry.blur > 0 && entry.shadow === '#d72bca');
  const arms = () => strokes.filter(entry => paths.includes(entry.path?.path) && entry.width === 16);
  for (const [now, phase] of [[.8, 'rest'], [.9, 'charge'], [1, 'release'], [1.15, 'contract'], [1.35, 'regrow'], [1.6, 'rest']]) {
    clock.now = now * 1000;
    if (phase === 'charge') charge('fire');
    if (phase === 'release') release('fire');
    strokes.length = 0;
    draw(now);
    assert.deepEqual(glow(), [], phase);
    assert.ok(arms().length >= 4, phase);
    assert.ok(arms().every(entry => entry.blur === 0 && entry.color.stops.some(([, color]) => color === '#6d22f0')), phase);
  }
});

test('the outer guide starts rotating clockwise after entrance and resets for each game', () => {
  const { clock, start, advance, draw, ringAngle, rotations } = setup({ showTargetRing: true });
  for (const now of [0, .4, .8]) {
    rotations.length = 0;
    advance(now);
    draw(now);
    assert.equal(ringAngle(now), 0);
    assert.equal(rotations.length, now === 0 ? 0 : 1);
  }
  advance(1.8);
  rotations.length = 0;
  draw(1.8);
  assert.ok(Math.abs(ringAngle(1.8) - .105) < .00001);
  assert.ok(Math.abs(rotations[0] - .105) < .00001);
  assert.ok(Math.abs(ringAngle(2.8) - .21) < .00001);
  assert.ok(Math.abs(ringAngle(10.8) - .15 * 10 * .7) < .00001);

  clock.now = 5000;
  start();
  assert.equal(ringAngle(5), 0);
  assert.equal(ringAngle(5.8), 0);
  assert.ok(Math.abs(ringAngle(6.8) - .105) < .00001);
});

test('the target ring toggle defaults off, persists, and applies immediately without hiding targets or aiming', () => {
  assert.match(homeMarkup, /<h3>Show target ring<\/h3>\s*<div class="options"><button id="show-target-ring" aria-label="Show target ring" aria-pressed="false">Off<\/button>/);
  const { game, element, storage, draw, strokes, images, targetSprite, palettes, showScreen } = setup();
  const button = element('show-target-ring');
  const ring = () => strokes.filter(entry => !entry.path && entry.width === 1.4);
  assert.equal(button.textContent, 'Off');
  assert.equal(button.getAttribute('aria-pressed'), false);
  draw(.8);
  assert.equal(ring().length, 0);
  game.targets.push({ slot: 0, born: 0, x: 1, y: 0, color: 0 });
  game.input = 'Space';
  game.held = 0;
  strokes.length = 0;
  draw(.8);
  assert.equal(ring().length, 0);
  assert.ok(strokes.some(entry => !entry.path && entry.width === 2));
  assert.ok(images.some(entry => entry.image === targetSprite(palettes()[0][0])));

  button.onclick();
  assert.equal(button.textContent, 'On');
  assert.equal(button.getAttribute('aria-pressed'), true);
  assert.equal(JSON.parse(storage.value).showTargetRing, true);
  strokes.length = 0;
  draw(.8);
  assert.equal(ring().length, 1);
  assert.ok(strokes.some(entry => !entry.path && entry.width === 2));

  const restored = setup(JSON.parse(storage.value));
  assert.equal(restored.element('show-target-ring').getAttribute('aria-pressed'), true);
  restored.element('show-target-ring').onclick();
  assert.equal(JSON.parse(restored.storage.value).showTargetRing, false);
  assert.equal(restored.element('show-target-ring').textContent, 'Off');
  strokes.length = 0;
  showScreen('tutorial');
  draw(.8);
  assert.equal(ring().length, 1);
  button.onclick();
  strokes.length = 0;
  draw(.8);
  assert.equal(ring().length, 0);
});

test('a subtle aura marks the upcoming arm at rest, while firing, and in both themes', () => {
  const paths = Array.from(iconMarkup.matchAll(/<path[^>]* d="([^"]+)"/g), match => match[1]);
  for (const theme of ['Standard', 'Neon']) {
    const { clock, element, draw, strokes, charge, release, upcomingArm } = setup({ theme });
    const aura = () => strokes.filter(entry => entry.width === 9 && entry.blur === 14);
    const assertAura = (arm, now) => {
      strokes.length = 0;
      draw(now);
      assert.deepEqual(aura().map(entry => entry.path.path), [paths[arm]]);
      assert.equal(aura()[0].shadow, theme === 'Neon' ? '#d982ff' : '#9333ea');
    };
    assert.equal(upcomingArm(), 1);
    assertAura(1, .8);
    charge('fire');
    assertAura(1, .8);
    clock.now = 1000;
    release('fire');
    assert.equal(upcomingArm(), 2);
    assertAura(2, 1);
    assertAura(2, 2);
    element('rotate').onclick();
    assert.equal(upcomingArm(), 3);
    assertAura(3, 2);
    clock.now = 3000;
    charge('fire');
    assertAura(3, 3);
    release('fire');
    assert.equal(upcomingArm(), 4);
    assertAura(4, 3);
  }
});

test('Rotate changes the single-arm charge, skips the next shot after a release, and wraps', () => {
  const { game, clock, element, charge, release, upcomingArm } = setup();
  charge('fire');
  element('rotate').onclick();
  assert.equal(game.armIndex, 2);
  assert.equal(upcomingArm(), 2);
  release('fire');
  assert.equal(game.shots.at(-1).armIndex, 2);
  assert.equal(upcomingArm(), 3);
  for (let i = 0; i < 3; i++) element('rotate').onclick();
  assert.equal(upcomingArm(), 1);
  clock.now = 1000;
  charge('fire');
  release('fire');
  assert.equal(game.shots.at(-1).armIndex, 1);
  assert.equal(upcomingArm(), 2);
  assert.equal(game.powerUps.rotate, 11);
  assert.equal(game.usedPowerUp, true);
});

test('Rotate preserves an Explode in progress and changes only its next single-arm shot', () => {
  const { game, clock, element, charge, release, upcomingArm } = setup();
  charge('explode', true);
  element('rotate').onclick();
  assert.equal(upcomingArm(), 2);
  release('explode');
  assert.deepEqual(Array.from(game.shots, shot => shot.armIndex), [0, 1, 2, 3, 4]);
  assert.equal(game.powerUps.explode, 4);
  assert.equal(upcomingArm(), 2);
  clock.now = 1000;
  charge('fire');
  release('fire');
  assert.equal(game.shots.at(-1).armIndex, 2);
  assert.equal(upcomingArm(), 3);
});

test('targets move together around the outer guide without spinning their artwork at full size', () => {
  const { game, orbit, advance, draw, targetPosition, rotations, translates } = setup();
  const targets = [
    { slot: 0, born: 0, x: 1, y: 0, color: 0 },
    { slot: 1, born: 0, x: 0, y: 1, color: 1 }
  ];
  game.targets.push(...targets);
  advance(.8);
  assert.deepEqual({ ...targetPosition(targets[0], .8) }, { x: orbit, y: 0 });
  assert.deepEqual({ ...targetPosition(targets[1], .8) }, { x: 0, y: orbit });
  for (const now of [1.8, 2.8]) {
    const a = (now - .8) * .105;
    const expected = [
      { x: orbit * Math.cos(a), y: orbit * Math.sin(a) },
      { x: -orbit * Math.sin(a), y: orbit * Math.cos(a) }
    ];
    rotations.length = translates.length = 0;
    draw(now);
    for (const [index, target] of targets.entries()) {
      const position = targetPosition(target, now);
      assert.ok(Math.abs(position.x - expected[index].x) < .00001);
      assert.ok(Math.abs(position.y - expected[index].y) < .00001);
      assert.ok(translates.some(p => Math.abs(p.x - position.x) < .00001 && Math.abs(p.y - position.y) < .00001));
    }
    assert.ok(rotations.slice(-2).every(rotation => Math.abs(rotation - 1.98) < .00001));
  }
});

test('collisions follow moving targets and bursts stay at the impact position', () => {
  const { game, orbit, advance, draw, ringAngle, targetPosition, translates } = setup();
  const target = { slot: 0, born: 0, x: 1, y: 0, color: 0 };
  game.targets.push(target);
  game.shots.push({ radius: orbit, angle: 0, speed: 0, launch: 2.5, armIndex: 0, rotation: 0, size: 100, tip: .9 });
  advance(2.5);
  assert.equal(game.score, 0);
  assert.equal(game.targets.length, 1);

  game.shots.push({ radius: orbit, angle: ringAngle(3), speed: 0, launch: 3 });
  advance(3);
  assert.ok(game.score > 0);
  assert.equal(game.targets.length, 0);
  assert.equal(game.bursts.length, 1);
  const impact = targetPosition(target, 3);
  for (const now of [3.1, 3.3]) {
    translates.length = 0;
    draw(now);
    assert.ok(translates.some(p => Math.abs(p.x - impact.x) < .00001 && Math.abs(p.y - impact.y) < .00001));
  }
});

test('home menu uses the reference Stats and Tutorial icons and shares the brand width', () => {
  const stats = homeMarkup.match(/<button data-open="stats">([\s\S]*?)<\/button>/)[1];
  const tutorial = homeMarkup.match(/<button data-open="tutorial">([\s\S]*?)<\/button>/)[1];
  assert.deepEqual(Array.from(stats.matchAll(/<rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)" rx="([^"]+)"\/>/g),
    match => match.slice(1)), [['2', '12', '5', '10', '1.5'], ['9.5', '7', '5', '15', '1.5'], ['17', '2', '5', '20', '1.5']]);
  assert.match(stats, /fill:currentColor;stroke:none/);
  assert.match(tutorial, /m12 1 9 3\.5L12 8 3 4\.5Z/);
  assert.match(tutorial, /transform="translate\(0 -2\)" fill="none" stroke="currentColor"/);
  assert.match(styles, /#home\s*\{[^}]*width: max-content; max-width: 100%/);
  assert.match(styles, /nav\s*\{[^}]*width: 100%/);
  assert.match(styles, /#home button\s*\{[^}]*width: 100%/);
});

test('More Games uses Hexa-sized tiles with wrapping and accessible app links', () => {
  const games = homeMarkup.match(/<div class="games-grid">([\s\S]*?)<\/div>\s*<\/div>/)[1];
  const links = Array.from(games.matchAll(/<a class="game-tile" href="(https:\/\/(squared|hexa)\.alaug\.com)" target="_blank" rel="noopener">([\s\S]*?)<\/a>/g));
  assert.deepEqual(links.map(link => link[2]), ['squared', 'hexa']);
  for (const [, url, app, tile] of links) {
    assert.ok(tile.includes(`src="${url}/apple-touch-icon.png" alt="" width="72" height="72"`));
    assert.ok(tile.includes(`<span class="game-tile-name">${app[0].toUpperCase() + app.slice(1)}</span>`));
    assert.match(tile, /<span class="game-tile-icon-wrap"><img class="game-tile-icon"[^>]+><\/span>/);
  }
  assert.match(styles, /#more, #more \.screen-content\s*\{ min-width: 0; \}/);
  assert.match(styles, /\.games-grid\s*\{[^}]*display: flex; flex-wrap: wrap; gap: 24px; padding: 12px 0;/);
  assert.match(styles, /\.game-tile\s*\{[^}]*flex-direction: column; align-items: center; gap: 8px; width: 80px;[^}]*color: var\(--ink\);/);
  assert.match(styles, /\.game-tile-icon-wrap\s*\{[^}]*width: 72px; height: 72px; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 12px #00000024;/);
  assert.match(styles, /\.game-tile-icon\s*\{[^}]*width: 100%; height: 100%/);
  assert.match(styles, /\.game-tile-name\s*\{[^}]*font-size: 14px; text-align: center;/);
  assert.match(styles, /\.game-tile:hover\s*\{ transform: translateY\(-2px\); \}/);
  assert.match(styles, /\.game-tile:focus-visible\s*\{[^}]*outline: 2px solid var\(--accent\); outline-offset: 6px;/);
  assert.match(styles, /@media \(max-width: 320px\)\s*\{\s*#more \.tabs\s*\{[^}]*gap: clamp\(4px,2vw,20px\);/);
});

test('the Apple touch icon is linked and published as an opaque 180x180 PNG', () => {
  const link = homeMarkup.match(/<link rel="apple-touch-icon" sizes="180x180" href="([^"]+)">/);
  assert.ok(link);
  const icon = fs.readFileSync(path.join(__dirname, '..', link[1]));
  assert.equal(icon.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(icon.readUInt32BE(16), 180);
  assert.equal(icon.readUInt32BE(20), 180);
  assert.equal(icon[25], 2);

  const chunks = [];
  for (let offset = 8; offset < icon.length;) {
    const length = icon.readUInt32BE(offset);
    if (icon.toString('ascii', offset + 4, offset + 8) === 'IDAT') chunks.push(icon.subarray(offset + 8, offset + 8 + length));
    offset += length + 12;
  }
  const data = zlib.inflateSync(Buffer.concat(chunks)), stride = 180 * 3;
  let previous = Buffer.alloc(stride), minX = 180, minY = 180, maxX = 0, maxY = 0;
  for (let y = 0; y < 180; y++) {
    const start = y * (stride + 1), filter = data[start], row = Buffer.alloc(stride);
    assert.ok(filter <= 4);
    for (let x = 0; x < stride; x++) {
      const left = x >= 3 ? row[x - 3] : 0, up = previous[x], corner = x >= 3 ? previous[x - 3] : 0;
      let prediction = 0;
      if (filter === 1) prediction = left;
      if (filter === 2) prediction = up;
      if (filter === 3) prediction = Math.floor((left + up) / 2);
      if (filter === 4) {
        const p = left + up - corner, a = Math.abs(p - left), b = Math.abs(p - up), c = Math.abs(p - corner);
        prediction = a <= b && a <= c ? left : b <= c ? up : corner;
      }
      row[x] = (data[start + 1 + x] + prediction) & 255;
    }
    for (let x = 0; x < 180; x++) {
      const colors = row.subarray(x * 3, x * 3 + 3);
      if (Math.max(...colors) > 100 && Math.max(...colors) - Math.min(...colors) > 60) {
        minX = Math.min(minX, x); minY = Math.min(minY, y);
        maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
      }
    }
    if (y === 5) assert.deepEqual([...row.subarray(15, 18)], [11, 15, 24]);
    previous = row;
  }
  // Colored-pixel bounds of the previous artwork at the same canvas size.
  const originalArtwork = { width: 90, height: 93 };
  assert.ok(Math.abs(maxX - minX + 1 - originalArtwork.width * 1.2) <= 1);
  assert.ok(Math.abs(maxY - minY + 1 - originalArtwork.height * 1.2) <= 1);
});

test('the neon SVG keeps the central spiral and its glow without the tile or surrounding background', () => {
  assert.match(neonIconMarkup, /width="768" height="768" viewBox="0 0 768 768"/);
  assert.match(neonIconMarkup, /<title id="title">Cirque neon spiral<\/title>/);
  assert.doesNotMatch(neonIconMarkup, /id="(?:background|room|tile|rim|ambient|shadow)"/);
  assert.doesNotMatch(neonIconMarkup, /<rect\b|<ellipse\b/);
  assert.match(neonIconMarkup, /<g id="spiral" transform="translate\(178 151\) scale\(\.725\)">/);
  assert.match(neonIconMarkup, /<use href="#tubes" stroke-width="20" opacity="\.6" filter="url\(#aura\)"/);
  assert.match(neonIconMarkup, /<circle cx="289" cy="299" r="92" fill="url\(#hub\)"/);
  assert.match(neonIconMarkup, /<use href="#cores" stroke-width="5\.5" filter="url\(#soften\)"/);
  const paths = Array.from(neonIconMarkup.matchAll(/<path id="arm-\d" d="([^"]+)"/g), match => match[1]);
  const iconPaths = Array.from(iconMarkup.matchAll(/<path[^>]* d="([^"]+)"/g), match => match[1]);
  assert.equal(paths.length, 5);
  assert.deepEqual(paths, iconPaths);
});

test('home brand and menu spacing include the extra 20 pixels', () => {
  assert.match(styles, /#home\s*\{[^}]*top: 20px;[^}]*gap: calc\(clamp\(28px,7dvh,60px\) \+ 20px\)/);
  assert.match(styles, /@media \(max-height: 510px\)\s*\{\s*#home\s*\{ top: 30px;[^}]*gap: calc\(4dvh \+ 20px\)/);
  assert.match(styles, /@media \(max-height: 360px\)\s*\{\s*#home\s*\{ top: 20px; gap: calc\(4dvh \+ 12px\); \}/);
});

test('the home logo follows the selected and saved theme while keeping its visual size', () => {
  assert.match(homeMarkup, /<div class="brand-icon"><img id="logo" src="cirque-spiral\.svg" alt=""><\/div>/);
  assert.match(styles, /\.brand-icon\s*\{[^}]*flex: none; width: 60px; height: 60px/);
  assert.match(styles, /:root\.neon #logo\s*\{ width: 180%; height: 180%; \}/);
  assert.match(styles, /@media \(max-height: 510px\)\s*\{\s*#home\s*\{[^}]*\}\s*\.brand-icon\s*\{ width: 48px; height: 48px; \}/);
  const { element, storage } = setup();
  assert.equal(element('logo').getAttribute('src'), 'cirque-spiral.svg');
  element('theme-Neon').onclick();
  assert.equal(element('logo').getAttribute('src'), 'cirque-spiral-neon-icon.svg');
  assert.equal(JSON.parse(storage.value).theme, 'Neon');
  assert.equal(setup(JSON.parse(storage.value)).element('logo').getAttribute('src'), 'cirque-spiral-neon-icon.svg');
  element('theme-Standard').onclick();
  assert.equal(element('logo').getAttribute('src'), 'cirque-spiral.svg');
  assert.equal(JSON.parse(storage.value).theme, 'Standard');
});

test('Fire is visually primary at rest and reverses its colors only while charging', () => {
  assert.match(styles, /#fire\s*\{[^}]*color: white; background: #9333ea;[^}]*border-radius: 12px/);
  assert.match(styles, /#fire\.charging\s*\{ color: var\(--fire-accent\); background: var\(--bg\)/);
  assert.match(styles, /#fire:focus-visible\s*\{ outline: 2px solid var\(--fire-accent\)/);
  assert.match(styles, /#explode\.charging\s*\{ color: white; background: #9333ea/);
  const { element, charge, release } = setup();
  assert.equal(element('fire').classList.contains('charging'), false);
  charge('fire');
  assert.equal(element('fire').classList.contains('charging'), true);
  assert.equal(element('explode').classList.contains('charging'), false);
  release('fire', true);
  assert.equal(element('fire').classList.contains('charging'), false);
});

test('all game footer buttons and their labels suppress text selection and touch callouts', () => {
  assert.match(homeMarkup, /<footer>[\s\S]*?<button id="rotate"[\s\S]*?<button id="fire">Fire<\/button>[\s\S]*?<button id="explode"[\s\S]*?<\/footer>/);
  assert.match(styles, /footer button\s*\{[^}]*touch-action: none;/);
  assert.match(styles, /footer button, footer button \*\s*\{[^}]*-webkit-user-select: none; user-select: none; -webkit-touch-callout: none;/);
});

test('the game view blocks copy and context menus without affecting other screens', () => {
  assert.match(styles, /\.game-screen, \.game-screen \*\s*\{[^}]*-webkit-user-select: none; user-select: none; -webkit-touch-callout: none;/);
  const { rootClasses, showScreen, dispatchWindow } = setup();
  assert.equal(rootClasses.has('game-screen'), true);
  let prevented = false;
  dispatchWindow('contextmenu', { preventDefault() { prevented = true; } });
  assert.equal(prevented, true);

  showScreen('home');
  assert.equal(rootClasses.has('game-screen'), false);
  prevented = false;
  dispatchWindow('contextmenu', { preventDefault() { prevented = true; } });
  assert.equal(prevented, false);
});

test('holding game controls suppresses context menus without changing their button behavior', () => {
  const { game, clock, element } = setup();
  for (const id of ['rotate', 'fire', 'explode']) {
    const button = element(id);
    let prevented = false;
    button.oncontextmenu({ preventDefault() { prevented = true; } });
    assert.equal(prevented, true, id);
  }

  const rotate = element('rotate');
  assert.equal(rotate.onpointerdown, undefined);
  rotate.onclick();
  assert.equal(game.powerUps.rotate, 14);
  assert.equal(game.armIndex, 1);
  assert.equal(game.nextArm, 2);
  assert.equal(game.deadline, 30);

  for (const [id, exploding] of [['fire', false], ['explode', true]]) {
    const button = element(id);
    clock.now += 1000;
    button.onpointerdown({ button: 0, pointerId: 1 });
    assert.equal(button.pointerId, 1);
    assert.equal(game.input, 1);
    assert.equal(game.exploding, exploding);
    button.onpointercancel({ pointerId: 1 });
    assert.equal(game.input, null);
    assert.equal(game.powerUps.explode, 5);
    assert.equal(game.shots.length, 0);
  }

  clock.now += 1000;
  element('explode').onpointerdown({ button: 0, pointerId: 2 });
  element('explode').onpointerup({ pointerId: 2 });
  assert.equal(game.powerUps.explode, 4);
  assert.equal(game.shots.length, 5);
});

test('targets reuse all five icon arms as solid-colored cached spirals', () => {
  const { targetSprite, drawTarget, palettes, images } = setup();
  const iconArms = Array.from(iconMarkup.matchAll(/<path[^>]* d="([^"]+)"/g), match => match[1]);
  assert.equal(iconArms.length, 5);
  for (const color of [palettes()[0][0], palettes()[1][0]]) {
    const sprite = targetSprite(color);
    assert.equal(targetSprite(color), sprite);
    assert.equal(sprite.width, 132);
    const pen = sprite.getContext('2d');
    assert.deepEqual(pen.fills.map(entry => entry.path.path), iconArms);
    assert.deepEqual(pen.strokes.map(entry => entry.path.path), iconArms);
    assert.ok(pen.fills.every(entry => entry.color === color));
    assert.ok(pen.strokes.every(entry => entry.color === color));
    assert.equal(pen.gradients, 0);
    drawTarget(color, 0);
    assert.equal(images.at(-1).image, sprite);
    assert.equal(images.at(-1).width, 44);
  }
});

test('targets spin clockwise in, stay still at full size, and spin counterclockwise out in every difficulty', () => {
  for (const difficulty of ['Easy', 'Medium', 'Hard']) {
    const { game, advance, draw, rotations, images, targetSprite, palettes } = setup({ difficulty });
    const born = 1;
    const sprite = targetSprite(palettes()[0][0]);
    game.targets.push({ slot: 0, born, x: 1, y: 0, color: 0 });
    advance(born);
    function frame(age) {
      rotations.length = images.length = 0;
      draw(born + age);
      return { angle: rotations.at(-1), size: images.find(image => image.image === sprite)?.width };
    }
    function close(actual, expected) {
      assert.ok(Math.abs(actual - expected) < .00001, `${difficulty}: ${actual} != ${expected}`);
    }

    assert.equal(frame(0).size, undefined);
    const early = frame(.55);
    close(early.angle, .99);
    close(early.size, 22);
    const full = frame(1.1);
    close(full.angle, 1.98);
    close(full.size, 44);
    for (const age of [2, game.life - game.shrink]) {
      const held = frame(age);
      close(held.angle, full.angle);
      close(held.size, full.size);
    }
    const shrinking = frame(game.life - game.shrink / 2);
    close(shrinking.angle, .99);
    close(shrinking.size, 22);
    const late = frame(game.life - game.shrink / 4);
    close(late.angle, .495);
    close(late.size, 11);
    assert.equal(frame(game.life).size, undefined);
    advance(born + game.life);
    assert.equal(game.targets.length, 0);
  }
});

test('hit target bursts retain the orientation at impact during entrance, full size, and exit', () => {
  for (const [age, expected] of [[.5, .9], [2, 1.98], [8, .99]]) {
    const { game, advance, draw, rotations, hitAt } = setup();
    const hit = 1 + age;
    hitAt(hit);
    game.targets[0].born = 1;
    advance(hit);
    assert.equal(game.bursts.length, 1);
    for (const elapsed of [.1, .2, .3]) {
      rotations.length = 0;
      draw(hit + elapsed);
      assert.ok(Math.abs(rotations.at(-1) - expected) < .00001);
    }
  }
});

test('a target burst separates the same five solid arms and retains its color', () => {
  const { drawTarget, fills, strokes } = setup();
  const color = '#4b62ff';
  const iconArms = Array.from(iconMarkup.matchAll(/<path[^>]* d="([^"]+)"/g), match => match[1]);
  strokes.length = 0;
  drawTarget(color, .5);
  assert.deepEqual(fills.map(entry => entry.path.path), iconArms);
  assert.deepEqual(strokes.map(entry => entry.path.path), iconArms);
  assert.ok(fills.every(entry => entry.color === color));
  assert.ok(strokes.every(entry => entry.color === color));
});

test('target colors keep cycling by slot in both themes', () => {
  const { game, spawn, palettes } = setup({ difficulty: 'Easy' });
  for (let i = 0; i < 15; i++) spawn(0);
  assert.deepEqual(palettes(), [
    ['#6640ed', '#4b62ff', '#8636ee', '#c331db', '#f03895', '#ff7050', '#f73594', '#9835f1'],
    ['#22eafa', '#398aff', '#af56ff', '#ff40ea', '#ff3487', '#ff9e4b', '#ff3487', '#af56ff']
  ]);
  for (const target of game.targets) assert.equal(target.color, target.slot % 8);
});

test('after the opening targets, every eighth spawn introduces one full spiral icon target', () => {
  const { game, spawn } = setup({ difficulty: 'Easy' });
  assert.equal(game.spawnsSinceBonus, 0);
  for (let i = 0; i < 6; i++) {
    assert.equal(spawn(0), true);
    assert.equal(game.targets.at(-1).bonus, false);
    game.initialSpawns--;
  }
  for (let i = 1; i <= 7; i++) {
    spawn(0);
    assert.equal(game.targets.at(-1).bonus, false);
  }
  spawn(0);
  assert.equal(game.targets.at(-1).bonus, true);
  assert.equal(game.spawnsSinceBonus, 0);
  assert.equal(game.targets.filter(target => target.bonus).length, 1);
  game.targets.shift();
  spawn(0);
  assert.equal(game.targets.at(-1).bonus, false);
  assert.equal(game.targets.filter(target => target.bonus).length, 1);
  assert.equal(game.spawnsSinceBonus, 0);
  game.targets = [];
  for (let i = 1; i <= 8; i++) spawn(0);
  assert.equal(game.targets.filter(target => target.bonus).length, 1);
});

test('bonus targets reuse all five main spiral arms and their Neon treatment, including in bursts', () => {
  const { game, element, drawBonusTarget, bonusTargetSprite, images, palettes } = setup();
  const standard = bonusTargetSprite();
  assert.equal(bonusTargetSprite(), standard);
  assert.equal(standard.width, 132);
  const armPaths = Array.from(iconMarkup.matchAll(/<path[^>]* d="([^"]+)"/g), match => match[1]);
  assert.equal(armPaths.length, 5);
  const pen = standard.getContext('2d');
  assert.deepEqual(pen.fills.map(entry => entry.path.path), armPaths);
  assert.deepEqual(pen.strokes.map(entry => entry.path.path), armPaths);
  assert.equal(new Set(pen.fills.map(entry => entry.color)).size, 5);
  for (const [index, entry] of pen.fills.entries()) {
    assert.equal(entry.color, pen.strokes[index].color);
    assert.deepEqual(entry.color.stops, [[0, '#4c1688'], [.44, '#ed39a4'], [.76, '#ff8017'], [1, '#ffd900']]);
  }
  drawBonusTarget();
  assert.equal(images.at(-1).image, standard);
  assert.equal(images.at(-1).width, 44);
  drawBonusTarget(.5);
  assert.equal(images.at(-1).image, standard);
  assert.ok(images.at(-1).width > 44);

  element('theme-Neon').onclick();
  const neon = bonusTargetSprite();
  assert.notEqual(neon, standard);
  assert.equal(bonusTargetSprite(), neon);
  const neonPen = neon.getContext('2d');
  assert.deepEqual(neonPen.fills.map(entry => entry.path.path), armPaths);
  assert.deepEqual(neonPen.strokes.map(entry => entry.path.path), armPaths.flatMap(path => [path, path, path, path]));
  assert.notEqual(neonPen.fills[0].color, palettes()[1][0]);
  drawBonusTarget();
  assert.equal(images.at(-1).image, neon);
  assert.equal(game.targets.length, 0);
});

test('bonus targets award 15 base points at any size and use the current streak multiplier', () => {
  const { game, element, advance, hitAt, storage } = setup();
  for (const [now, age, multiplier] of [[1, .5, 1], [2, 2, 1], [3, 8.5, 2]]) {
    hitAt(now, age);
    game.targets.at(-1).bonus = true;
    advance(now);
    assert.equal(game.bursts.at(-1).reward, 15 * multiplier);
    assert.equal(game.bursts.at(-1).bonus, true);
  }
  assert.equal(game.score, 60);
  assert.equal(game.streak, 3);
  assert.equal(element('score').textContent, 60);
  assert.equal(JSON.parse(storage.value).best, 60);
  assert.equal(game.deadline, 39);
});

test('each hit adds three seconds to the current deadline', () => {
  const { game, element, advance, hitAt } = setup();
  assert.equal(game.deadline, 30);
  assert.equal(element('time').textContent, '30');

  hitAt(5);
  advance(5);
  assert.equal(game.deadline, 33);
  assert.equal(game.score > 0, true);
  assert.equal(element('time').textContent, 28);

  hitAt(10);
  advance(10);
  assert.equal(game.deadline, 36);
  assert.equal(element('time').textContent, 26);
  assert.equal(game.targets.length, 0);
  assert.equal(game.shots.length, 0);
});

test('each missed shot deducts one second and shows feedback beside Time', () => {
  assert.match(homeMarkup, /<div class="timer">Time<strong id="time">30<\/strong><span id="time-penalty" aria-hidden="true"><\/span><span class="sr-only" id="time-announcement" role="status"><\/span><\/div>/);
  assert.match(styles, /#time-penalty\s*\{[^}]*position: absolute;[^}]*left: calc\(100% \+ 6px\)/);
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\)\s*\{\s*#time-penalty\.visible\s*\{\s*animation: none; opacity: 1;/);
  const { game, orbit, element, advance } = setup();
  const indicator = element('time-penalty');
  assert.equal(indicator.textContent, '');
  game.shots.push({ radius: orbit + 33, angle: 0, speed: 0, launch: 2 });
  advance(2);
  assert.equal(game.deadline, 29);
  assert.equal(element('time').textContent, 27);
  assert.equal(indicator.textContent, '-1s');
  assert.equal(indicator.classList.contains('visible'), true);
  assert.equal(element('time-announcement').textContent, '1 second deducted.');
  advance(2.7);
  assert.equal(indicator.classList.contains('visible'), true);
  advance(2.8);
  assert.equal(indicator.classList.contains('visible'), false);
  assert.equal(indicator.textContent, '');
  assert.equal(element('time-announcement').textContent, '');

  game.shots.push({ radius: orbit + 33, angle: 0, speed: 0, launch: 3 });
  advance(3);
  assert.equal(game.deadline, 28);
  assert.equal(indicator.textContent, '-1s');
  assert.equal(indicator.classList.contains('visible'), true);
});

test('simultaneous misses each deduct a second and resolve before same-frame hits', () => {
  const { game, orbit, element, advance, hitAt } = setup();
  hitAt(2, 2);
  for (let i = 0; i < 3; i++) game.shots.push({ radius: orbit + 33, angle: 0, speed: 0, launch: 2 });
  advance(2);
  assert.equal(game.deadline, 30);
  assert.equal(game.streak, 1);
  assert.equal(element('time-penalty').textContent, '-3s');
  assert.equal(element('time-announcement').textContent, '3 seconds deducted.');
});

test('a final miss ends the game at zero and shows the deduction without rewinding elapsed time', () => {
  const { game, orbit, clock, element, advance, currentGame } = setup();
  game.deadline = 2.5;
  advance(2);
  game.shots.push({ radius: orbit + 33, angle: 0, speed: 0, launch: 2.2 });
  clock.now = 2200;
  advance(2.2);
  assert.equal(game.deadline, 2.2);
  assert.equal(currentGame(), null);
  assert.equal(element('time').textContent, '0');
  assert.equal(element('over').hidden, false);
  assert.equal(element('final-time-penalty').hidden, false);
  assert.equal(element('final-time-penalty').textContent, 'Time: 0 · -1s');
  assert.equal(element('summary').textContent, '00:02 · Best: 0');
  element('retry').onclick();
  assert.equal(element('final-time-penalty').hidden, true);
  assert.equal(element('time-penalty').textContent, '');
});

test('expired targets and tutorial misses do not deduct time or show a penalty', () => {
  const { game, orbit, element, advance, showScreen, currentGame } = setup();
  game.targets.push({ slot: 0, born: 0, x: 1, y: 0, color: 0 });
  advance(game.life);
  assert.equal(game.deadline, 30);
  assert.equal(element('time-penalty').textContent, '');
  showScreen('tutorial');
  const tutorial = currentGame();
  tutorial.shots.push({ radius: orbit + 33, angle: 0, speed: 0, launch: 10 });
  advance(10);
  assert.equal(tutorial.deadline, Infinity);
  assert.equal(element('time-penalty').textContent, '');
});

test('hits can exceed 30 seconds and Rotate does not change the deadline', () => {
  const { game, clock, element, advance, hitAt } = setup();
  for (let now = 1; now <= 4; now++) {
    hitAt(now);
    advance(now);
  }
  assert.equal(game.deadline, 42);
  clock.now = 4000;
  element('rotate').onclick();
  assert.equal(game.deadline, 42);
  assert.equal(element('time').textContent, 38);
});

test('three and six consecutive hits apply 2x and 3x to the hit and HUD, with a 3x cap', () => {
  assert.match(homeMarkup, /<strong id="score">0<\/strong><span class="streak" aria-live="polite">Streak <span id="streak">0<\/span> · <span id="multiplier">1×<\/span>/);
  assert.match(homeMarkup, /<p id="best-streak"><\/p>/);
  const { game, element, advance, hitAt, storage } = setup();
  assert.equal(game.streak, 0);
  assert.equal(game.bestStreak, 0);
  assert.equal(game.multiplier, 1);
  assert.equal(element('streak').textContent, 0);
  assert.equal(element('multiplier').textContent, '1×');
  assert.equal(element('multiplier').classList.contains('active'), false);
  for (const [index, [multiplier, total]] of [[1, 1], [1, 2], [2, 4], [2, 6], [2, 8], [3, 11], [3, 14]].entries()) {
    hitAt(index + 1, 2);
    advance(index + 1);
    assert.equal(game.streak, index + 1);
    assert.equal(game.bestStreak, index + 1);
    assert.equal(game.multiplier, multiplier);
    assert.equal(game.score, total);
    assert.equal(element('score').textContent, total);
    assert.equal(element('streak').textContent, index + 1);
    assert.equal(element('multiplier').textContent, `${multiplier}×`);
    assert.equal(element('multiplier').classList.contains('active'), multiplier > 1);
    assert.equal(game.bursts.at(-1).reward, multiplier);
  }
  assert.equal(JSON.parse(storage.value).best, 14);
});

test('a missed projectile resets the current streak, but expired targets and canceled charges do not', () => {
  const { game, clock, element, orbit, advance, hitAt, charge, release } = setup();
  hitAt(1, 2);
  advance(1);
  hitAt(2, 2);
  advance(2);
  game.targets.push({ slot: 1, born: 0, x: 0, y: 1, color: 0 });
  advance(game.life);
  assert.equal(game.streak, 2);
  assert.equal(game.targets.length, 0);
  clock.now = 9000;
  charge('cancel');
  release('cancel', true);
  assert.equal(game.streak, 2);

  game.shots.push({ radius: orbit + 33, angle: 0, speed: 0, launch: 10 });
  advance(10);
  assert.equal(game.streak, 0);
  assert.equal(game.bestStreak, 2);
  assert.equal(game.multiplier, 1);
  assert.equal(element('streak').textContent, 0);
  assert.equal(element('multiplier').textContent, '1×');
  assert.equal(element('multiplier').classList.contains('active'), false);
  assert.equal(game.score, 2);

  hitAt(11, 2);
  advance(11);
  assert.equal(game.streak, 1);
  assert.equal(game.bestStreak, 2);
  assert.equal(game.score, 3);
});

test('Explode resolves missed projectiles before same-frame hits, and keeps a hit streak from the prior frame', () => {
  const { game, orbit, advance, hitAt } = setup();
  hitAt(1, 2);
  advance(1);
  hitAt(2, 2);
  advance(2);
  hitAt(3, 2);
  game.shots.push({ radius: orbit + 33, angle: 0, speed: 0, launch: 3 });
  advance(3);
  assert.equal(game.streak, 1);
  assert.equal(game.bestStreak, 2);
  assert.equal(game.score, 3);
  hitAt(4, 2);
  advance(4);
  assert.equal(game.streak, 2);
});

test('game over shows the best streak for the run and retry resets it', () => {
  const { game, clock, element, advance, hitAt, currentGame } = setup();
  for (let now = 1; now <= 3; now++) {
    hitAt(now, 2);
    advance(now);
  }
  game.shots.push({ radius: 1000, angle: 0, speed: 0, launch: 4 });
  advance(4);
  assert.equal(game.streak, 0);
  assert.equal(game.bestStreak, 3);
  clock.now = game.deadline * 1000;
  advance(game.deadline);
  assert.equal(element('over').hidden, false);
  assert.equal(element('best-streak').textContent, 'Best streak: 3 hits');

  element('retry').onclick();
  assert.equal(currentGame().streak, 0);
  assert.equal(currentGame().bestStreak, 0);
  assert.equal(currentGame().multiplier, 1);
  assert.equal(element('streak').textContent, 0);
  assert.equal(element('multiplier').textContent, '1×');
});

test('without a hit the clock still expires at 30 seconds', () => {
  const { game, element, advance } = setup();
  advance(29);
  assert.equal(game.deadline, 30);
  assert.equal(element('time').textContent, 1);
  advance(30);
  assert.equal(game.deadline, 30);
  assert.equal(game.score, 0);
  assert.equal(element('over').hidden, false);
  assert.equal(element('game-content').hidden, true);
  assert.equal(element('best-streak').textContent, 'Best streak: 0 hits');
});

test('Medium is the default, while saved and newly selected difficulties are honored', () => {
  const defaultGame = setup();
  assert.equal(defaultGame.game.targetCap, 11);
  assert.equal(defaultGame.game.aimFraction, .5);
  assert.equal(defaultGame.element('difficulty-Medium').attributes['aria-pressed'], true);
  assert.equal(defaultGame.element('difficulty-Easy').attributes['aria-pressed'], false);

  const savedGame = setup({ difficulty: 'Hard' });
  assert.equal(savedGame.game.targetCap, 7);
  assert.equal(savedGame.element('difficulty-Hard').attributes['aria-pressed'], true);
  savedGame.element('difficulty-Easy').onclick();
  assert.equal(savedGame.game.targetCap, 7);
  assert.equal(JSON.parse(savedGame.storage.value).difficulty, 'Easy');
  const nextGame = savedGame.start();
  assert.equal(nextGame.targetCap, 15);
  assert.equal(nextGame.aimFraction, 1);
  assert.equal(savedGame.element('difficulty-Easy').attributes['aria-pressed'], true);
});

test('Stats shows and persists the number of games started at each difficulty, not board size', () => {
  assert.match(homeMarkup, /id="difficulties"><\/div>\s*<span>Games by difficulty<\/span>/);
  const { element, storage, showStats, start } = setup();
  const breakdown = () => element('difficulties').children.map(item =>
    item.children.map(child => child.textContent));
  showStats();
  assert.deepEqual(breakdown(), [[0, 'Easy'], [1, 'Medium'], [0, 'Hard']]);
  assert.equal(element('played').textContent, 1);

  element('difficulty-Hard').onclick();
  assert.deepEqual(JSON.parse(storage.value).difficulties, { Easy: 0, Medium: 1, Hard: 0 });
  start();
  element('difficulty-Easy').onclick();
  start();
  start();
  showStats();
  assert.deepEqual(breakdown(), [[2, 'Easy'], [1, 'Medium'], [1, 'Hard']]);
  assert.equal(element('played').textContent, 4);
  assert.equal(JSON.parse(storage.value).played, 4);
  assert.deepEqual(JSON.parse(storage.value).difficulties, { Easy: 2, Medium: 1, Hard: 1 });
  assert.equal(JSON.parse(storage.value).sizes, undefined);

  const restored = setup(JSON.parse(storage.value));
  restored.showStats();
  assert.deepEqual(restored.element('difficulties').children.map(item =>
    item.children.map(child => child.textContent)), [[3, 'Easy'], [1, 'Medium'], [1, 'Hard']]);
  assert.equal(restored.element('played').textContent, 5);
});

test('Stats starts difficulty counts at zero for legacy board-size data while retaining other stats', () => {
  const { element, storage, showStats } = setup({
    difficulty: 'Hard', played: 8, best: 42, longest: 75, plain: 3, last: 123,
    sizes: { Small: 2, Medium: 4, Large: 2 }
  });
  showStats();
  assert.deepEqual(element('difficulties').children.map(item =>
    item.children.map(child => child.textContent)), [[0, 'Easy'], [0, 'Medium'], [1, 'Hard']]);
  assert.equal(element('played').textContent, 9);
  assert.equal(element('best').textContent, 42);
  assert.equal(element('highestStreak').textContent, 0);
  assert.equal(element('longest').textContent, '01:15');
  assert.equal(element('plain').textContent, 3);
  assert.deepEqual(JSON.parse(storage.value).difficulties, { Easy: 0, Medium: 0, Hard: 1 });
  assert.equal(JSON.parse(storage.value).sizes, undefined);

  const partial = setup({ difficulties: { Hard: 4 } });
  partial.showStats();
  assert.deepEqual(partial.element('difficulties').children.map(item =>
    item.children.map(child => child.textContent)), [[0, 'Easy'], [1, 'Medium'], [4, 'Hard']]);
});

test('Stats shows and persists the highest streak immediately, independently of high score and retries', () => {
  assert.match(homeMarkup, /<strong id="highestStreak"><\/strong><span>Highest streak<\/span>/);
  const { game, element, orbit, advance, hitAt, start, storage, showStats } = setup({ highestStreak: 4, best: 100 });
  showStats();
  assert.equal(element('highestStreak').textContent, 4);
  for (let now = 1; now <= 5; now++) {
    hitAt(now, 2);
    advance(now);
    assert.equal(JSON.parse(storage.value).highestStreak, Math.max(4, now));
  }
  assert.equal(game.bestStreak, 5);
  assert.equal(JSON.parse(storage.value).best, 100);
  showStats();
  assert.equal(element('highestStreak').textContent, 5);

  game.shots.push({ radius: orbit + 33, angle: 0, speed: 0, launch: 6 });
  advance(6);
  assert.equal(game.streak, 0);
  showStats();
  assert.equal(element('highestStreak').textContent, 5);
  assert.equal(JSON.parse(storage.value).highestStreak, 5);

  assert.equal(start().bestStreak, 0);
  assert.equal(JSON.parse(storage.value).highestStreak, 5);
  const restored = setup(JSON.parse(storage.value));
  restored.showStats();
  assert.equal(restored.element('highestStreak').textContent, 5);
});

test('all screens prevent scrolling and compact their content on shorter viewports', () => {
  assert.match(styles, /html, body\s*\{[^}]*height: 100%; overflow: hidden; overflow: clip; overscroll-behavior: none;/);
  assert.match(styles, /body\s*\{[^}]*touch-action: none;/);
  assert.match(styles, /main\s*\{[^}]*overflow: hidden; overflow: clip;/);
  assert.match(styles, /\.screen-content\s*\{[^}]*overflow: hidden; overflow: clip; touch-action: none; flex: 1; min-height: 0;/);
  assert.match(styles, /#tutorial \.screen-content\s*\{ display: flex; flex-direction: column; min-width: 0; \}/);
  assert.match(styles, /#basics\s*\{ display: flex; flex-direction: column; min-height: 0; \}/);
  assert.match(styles, /#basics > p, #tips\s*\{ flex: none; \}/);
  assert.match(styles, /@media \(max-height: 700px\)\s*\{[\s\S]*?\.stat-card\s*\{ padding: 12px 10px; \}/);
  assert.match(styles, /@media \(max-height: 450px\)\s*\{[^}]*\.stats-container\s*\{ grid-template-columns: repeat\(3,minmax\(0,1fr\)\);/);
  assert.match(styles, /@media \(max-height: 450px\) and \(min-width: 560px\)\s*\{[^}]*#tutorial \.screen-content\s*\{ display: grid;/);
});

test('the tutorial shows the game spiral and Fire, then introduces a target for the next arm after five fires', () => {
  assert.match(homeMarkup, /<p id="tutorial-prompt" aria-live="polite">Hit Fire 5 times\.<\/p>\s*<div id="tutorial-board" aria-hidden="true"><canvas id="tutorial-canvas"><\/canvas><\/div>\s*<button id="tutorial-fire">Fire<\/button>/);
  const tutorialMarkup = homeMarkup.match(/<section id="tutorial"[\s\S]*?<\/section>/)[0];
  assert.doesNotMatch(tutorialMarkup, /<button\b[^>]*>\s*Play\s*<\/button>/);
  assert.doesNotMatch(tutorialMarkup, /id="try"/);
  assert.doesNotMatch(tutorialMarkup, /role="tablist"|role="tab"|id="(?:basics|tips)-tab"/);
  assert.match(tutorialMarkup, /Arms of the spiral fire in sequence\.[\s\S]*?Smaller targets earn more points\.[\s\S]*?<div class="tutorial-content" id="tips">\s*<h3 id="tips-title">Tips<\/h3>/);
  assert.match(tutorialMarkup, /Rotate skips to the next arm to fire\.[\s\S]*?Explode fires all five arms together\.[\s\S]*?The occasional full spiral icon target is worth more\.[\s\S]*?Each hit adds 3 seconds to the clock; (?:[Ee]ach )?[Mm]issed shots? takes? 1 second away\./);
  assert.match(homeMarkup, /<div class="tabs" role="tablist" aria-label="More sections">/);
  assert.match(styles, /#tutorial\s*\{\s*max-width: 90%; \}/);
  assert.match(styles, /#tutorial \.screen-header, #tutorial \.screen-content\s*\{ padding-inline: clamp\(12px,3vw,20px\); \}/);
  assert.match(styles, /#tutorial \.screen-content\s*\{ display: flex; flex-direction: column; min-width: 0; \}/);
  assert.match(styles, /#tutorial-board\s*\{[^}]*position: relative;[^}]*width: 100%;[^}]*overflow: hidden;/);
  assert.match(styles, /#tutorial-board canvas\s*\{ position: absolute; \}/);
  assert.match(styles, /#tutorial-fire\s*\{ width: min\(100%,150px\);/);
  assert.match(styles, /#tutorial-fire\.charging\s*\{[^}]*color: var\(--fire-accent\)/);
  const { clock, element, showScreen, currentGame, storage, advance, draw, images, palettes, targetSprite,
    targetPosition, position, tutorialGeometry, ringAngle } = setup();
  showScreen('tutorial');
  let game = currentGame();
  assert.equal(game.tutorial, true);
  assert.equal(game.targets.length, 0);
  assert.equal(element('tutorial-prompt').textContent, 'Hit Fire 5 times.');
  assert.equal(element('tutorial-fire').classList.contains('charging'), false);
  const saved = storage.value;
  const button = element('tutorial-fire');
  for (let i = 1; i <= 5; i++) {
    clock.now = i * 1000;
    button.onpointerdown({ button: 0, pointerId: i });
    assert.equal(game.input, i);
    assert.equal(button.classList.contains('charging'), true);
    button.onpointerup({ pointerId: i });
    assert.equal(button.classList.contains('charging'), false);
    assert.equal(game.fires, i);
    assert.equal(game.targets.length, i === 5 ? 1 : 0);
    assert.equal(game.shots.at(-1).armIndex, i % 5);
  }
  assert.equal(element('tutorial-prompt').textContent, 'Fire to hit the target.');
  assert.equal(game.hit, false);
  assert.equal(game.armIndex, 0);
  const target = game.targets[0];
  const nextArm = 1, geometry = tutorialGeometry(nextArm);
  const distance = Math.sqrt(105 ** 2 - geometry.radius ** 2);
  assert.equal(game.next, Infinity);
  assert.equal(ringAngle(5), 0);
  assert.equal(ringAngle(6), 0);
  assert.deepEqual(targetPosition(target, 5), targetPosition(target, 6));
  assert.ok(Math.abs(Math.hypot(target.x, target.y) - 1) < .00001);
  const targetPoint = targetPosition(target, 5);
  draw(5.5);
  assert.ok(images.some(image => image.image === targetSprite(palettes()[0][0])));

  clock.now = 6000;
  button.onpointerdown({ button: 0, pointerId: 6 });
  button.onpointerup({ pointerId: 6 });
  assert.equal(game.armIndex, nextArm);
  const shot = game.shots.at(-1);
  assert.equal(shot.armIndex, nextArm);
  const impact = position(shot, shot.launch + distance / (105 * shot.speed));
  assert.ok(Math.abs(impact.x - targetPoint.x) < .00001);
  assert.ok(Math.abs(impact.y - targetPoint.y) < .00001);
  advance(7);
  assert.equal(game.hit, true);
  assert.equal(game.targets.length, 1);
  assert.notEqual(game.targets[0], target);
  assert.equal(game.targetArm, 2);
  assert.equal(game.bursts.length, 1);
  assert.equal(game.fires, 5);
  assert.equal(element('tutorial-prompt').textContent, 'Fire to hit the target.');
  assert.equal(storage.value, saved);
  assert.equal(JSON.parse(storage.value).highestStreak, 0);

  showScreen('home');
  element('play').onclick();
  game = currentGame();
  assert.equal(game.tutorial, undefined);
  assert.equal(game.targets.length, 0);
  assert.equal(JSON.parse(storage.value).played, 2);
});

test('tutorial target practice continues with a new hittable target for each next arm', () => {
  const { clock, element, showScreen, currentGame, advance, storage, targetPosition, position, tutorialGeometry } = setup();
  showScreen('tutorial');
  const button = element('tutorial-fire'), game = currentGame(), saved = storage.value;
  for (let i = 1; i <= 5; i++) {
    clock.now = i * 1000;
    button.onclick({ detail: 0 });
    assert.equal(game.fires, i);
    assert.equal(game.hit, false);
    assert.equal(game.targets.length, i === 5 ? 1 : 0);
    assert.equal(element('tutorial-prompt').textContent, i === 5 ? 'Fire to hit the target.' : 'Hit Fire 5 times.');
  }
  let previousTarget = game.targets[0], previousBurst = null;
  for (let round = 0; round < 6; round++) {
    const base = 6 + round * 2;
    const target = game.targets[0];
    const arm = (round + 1) % 5;
    assert.equal(game.targetArm, arm);
    assert.equal(game.targets.length, 1);
    if (round) assert.notEqual(target, previousTarget);
    const geometry = tutorialGeometry(arm);
    const point = targetPosition(target, base);
    assert.ok(Math.abs(point.x - (geometry.radius * Math.cos(geometry.angle) - Math.sqrt(105 ** 2 - geometry.radius ** 2) * Math.sin(geometry.angle))) < .00001);
    assert.ok(Math.abs(point.y - (geometry.radius * Math.sin(geometry.angle) + Math.sqrt(105 ** 2 - geometry.radius ** 2) * Math.cos(geometry.angle))) < .00001);
    clock.now = base * 1000;
    button.onclick({ detail: 0 });
    const shot = game.shots.at(-1);
    assert.equal(shot.armIndex, arm);
    assert.equal(shot.tutorialTarget, target);
    const impact = position(shot, shot.launch + Math.sqrt(105 ** 2 - geometry.radius ** 2) / (105 * shot.speed));
    assert.ok(Math.abs(impact.x - point.x) < .00001);
    assert.ok(Math.abs(impact.y - point.y) < .00001);
    advance(base + .3);
    assert.equal(game.targets[0], target);
    assert.equal(element('tutorial-prompt').textContent, 'Fire to hit the target.');
    assert.equal(game.fires, 5);
    advance(base + 1);
    assert.equal(game.hit, true);
    assert.equal(game.fires, 5);
    assert.equal(game.targetArm, (arm + 1) % 5);
    assert.equal(game.targets.length, 1);
    assert.notEqual(game.targets[0], target);
    assert.equal(game.bursts.length, 1);
    assert.notEqual(game.bursts[0], previousBurst);
    assert.equal(game.bursts[0].slot, target.slot);
    assert.ok(game.bursts[0].hit > base);
    assert.equal(element('tutorial-prompt').textContent, 'Fire to hit the target.');
    assert.equal(currentGame(), game);
    assert.equal(storage.value, saved);
    previousTarget = target;
    previousBurst = game.bursts[0];
  }
});

test('a missed tutorial target is replaced for the next arm without restarting practice', () => {
  const { clock, element, showScreen, currentGame, advance } = setup();
  showScreen('tutorial');
  const button = element('tutorial-fire'), game = currentGame();
  for (let i = 1; i <= 5; i++) {
    clock.now = i * 1000;
    button.onclick({ detail: 0 });
  }
  const target = game.targets[0];
  clock.now = 6000;
  button.onclick({ detail: 0 });
  const shot = game.shots.at(-1);
  assert.equal(shot.tutorialTarget, target);
  shot.angle += Math.PI / 2;
  advance(7);
  assert.notEqual(game.targets[0], target);
  assert.equal(game.targetArm, 2);
  assert.equal(game.targets.length, 1);
  assert.equal(game.fires, 5);
  assert.equal(game.hit, false);
  assert.equal(game.bursts.length, 0);
  assert.equal(element('tutorial-prompt').textContent, 'Fire to hit the target.');
  clock.now = 8000;
  button.onclick({ detail: 0 });
  assert.equal(game.shots.at(-1).armIndex, 2);
  assert.equal(game.shots.at(-1).tutorialTarget, game.targets[0]);
  advance(9);
  assert.equal(game.hit, true);
  assert.equal(game.targetArm, 3);
});

test('the tutorial draws on its own scrolling canvas in local coordinates at every board position', () => {
  const { element, showScreen, draw, dispatchWindow, tutorialCanvas, tutorialPen } = setup();
  showScreen('tutorial');
  assert.equal(tutorialCanvas.width, 360);
  assert.equal(tutorialCanvas.height, 260);
  draw(1);
  assert.deepEqual(tutorialPen.translates[0], { x: 180, y: 130 });
  assert.deepEqual(tutorialPen.clears.at(-1), [0, 0, 360, 260]);
  assert.deepEqual(tutorialPen.transforms.at(-1), [1, 0, 0, 1, 0, 0]);

  element('tutorial-board').getBoundingClientRect = () => ({ x: 50, y: -180, width: 300, height: 200 });
  dispatchWindow('resize');
  tutorialPen.translates.length = 0;
  draw(2);
  assert.equal(tutorialCanvas.width, 300);
  assert.equal(tutorialCanvas.height, 200);
  assert.deepEqual(tutorialPen.translates[0], { x: 150, y: 100 });
  assert.deepEqual(tutorialPen.clears.at(-1), [0, 0, 300, 200]);

  element('tutorial-board').getBoundingClientRect = () => ({ x: 20, y: 120, width: 600, height: 260 });
  dispatchWindow('resize');
  tutorialPen.translates.length = 0;
  draw(2.5);
  assert.equal(tutorialCanvas.width, 600);
  assert.equal(tutorialCanvas.height, 260);
  assert.deepEqual(tutorialPen.translates[0], { x: 300, y: 130 });
  assert.deepEqual(tutorialPen.clears.at(-1), [0, 0, 600, 260]);

  assert.equal(element('basics').hidden, false);
  assert.equal(element('tips').hidden, false);
  dispatchWindow('resize');
  const cleared = tutorialPen.clears.length;
  draw(3);
  assert.equal(tutorialPen.clears.length, cleared + 1);
  assert.equal(tutorialPen.translates[0].x, 300);
});

test('More keeps its tabs while the tutorial shows basics and tips together', () => {
  const { element, showScreen } = setup();
  showScreen('more');
  const settings = element('settings-tab'), games = element('games-tab');
  games.onclick();
  assert.equal(element('settings').hidden, true);
  assert.equal(element('games').hidden, false);
  assert.equal(games.getAttribute('aria-selected'), true);
  assert.equal(settings.tabIndex, -1);
  games.onkeydown({ key: 'Home', preventDefault() {} });
  assert.equal(element('settings').hidden, false);
  assert.equal(element('games').hidden, true);
  assert.equal(settings.tabIndex, 0);

  showScreen('tutorial');
  assert.equal(element('basics').hidden, false);
  assert.equal(element('tips').hidden, false);
  assert.equal(element('basics-tab').onclick, undefined);
  assert.equal(element('tips-tab').onclick, undefined);
});

test('tutorial Fire supports cancellation and keyboard or click input, and resets when reopened', () => {
  const { clock, element, showScreen, currentGame, dispatchWindow } = setup();
  showScreen('tutorial');
  const button = element('tutorial-fire');
  const game = currentGame();
  button.onpointerdown({ button: 2, pointerId: 1 });
  assert.equal(game.input, null);
  button.onpointerdown({ button: 0, pointerId: 1 });
  button.onpointercancel({ pointerId: 1 });
  assert.equal(game.fires, 0);
  assert.equal(game.shots.length, 0);

  clock.now = 1000;
  dispatchWindow('keydown', { code: 'Space', target: button, preventDefault() {} });
  assert.equal(game.input, 'Space');
  dispatchWindow('keyup', { code: 'Space' });
  assert.equal(game.fires, 1);

  clock.now = 2000;
  dispatchWindow('keydown', { code: 'Enter', target: button, preventDefault() {} });
  assert.equal(game.input, 'Enter');
  dispatchWindow('keyup', { code: 'Enter' });
  assert.equal(game.fires, 2);

  clock.now = 3000;
  button.onclick({ detail: 0 });
  assert.equal(game.fires, 3);
  clock.now = 4000;
  button.onclick({ detail: 1 });
  assert.equal(game.fires, 3);

  showScreen('home');
  assert.equal(currentGame(), null);
  showScreen('tutorial');
  assert.notEqual(currentGame(), game);
  assert.equal(currentGame().fires, 0);
  assert.equal(element('tutorial-prompt').textContent, 'Hit Fire 5 times.');
});

test('the tutorial target stays aligned with the next arm when the board resizes', () => {
  const { clock, element, showScreen, currentGame, dispatchWindow, tutorialGeometry } = setup();
  showScreen('tutorial');
  const button = element('tutorial-fire');
  for (let i = 1; i <= 5; i++) {
    clock.now = i * 1000;
    button.onclick({ detail: 0 });
  }
  const game = currentGame();
  const target = game.targets[0];
  assert.equal(game.targetArm, 1);
  element('tutorial-board').getBoundingClientRect = () => ({ x: 20, y: 120, width: 300, height: 200 });
  dispatchWindow('resize');
  const geometry = tutorialGeometry(game.targetArm);
  const distance = Math.sqrt(75 ** 2 - geometry.radius ** 2);
  assert.ok(Math.abs(target.x * 75 - (geometry.radius * Math.cos(geometry.angle) - distance * Math.sin(geometry.angle))) < .00001);
  assert.ok(Math.abs(target.y * 75 - (geometry.radius * Math.sin(geometry.angle) + distance * Math.cos(geometry.angle))) < .00001);
});

for (const [difficulty, cap] of [['Easy', 15], ['Medium', 11], ['Hard', 7]]) {
  test(`${difficulty} limits active targets to ${cap} and can spawn again after a slot opens`, () => {
    const { game, spawn } = setup({ difficulty });
    for (let i = 0; i < cap; i++) assert.equal(spawn(0), true);
    assert.equal(game.targets.length, cap);
    assert.equal(new Set(game.targets.map(target => target.slot)).size, cap);
    assert.equal(spawn(0), undefined);
    assert.equal(game.targets.length, cap);

    game.targets.shift();
    assert.equal(spawn(0), true);
    assert.equal(game.targets.length, cap);
    assert.equal(new Set(game.targets.map(target => target.slot)).size, cap);
  });
}

test('Rotate has 15 independent uses and disables at zero without changing the deadline', () => {
  const { game, element } = setup();
  const button = element('rotate');
  assert.match(homeMarkup, /<button id="rotate" aria-label="Rotate" aria-describedby="rotate-remaining">Rotate<span class="power-count" id="rotate-remaining"><span id="rotate-count">15<\/span><span class="sr-only"> remaining<\/span>/);
  assert.equal(element('rotate-count').textContent, '15');
  assert.equal(button.disabled, false);
  assert.equal(element('explode-count').textContent, '5');
  assert.equal(element('explode').disabled, false);

  for (let remaining = 14; remaining >= 0; remaining--) {
    button.onclick();
    assert.equal(game.powerUps.rotate, remaining);
    assert.equal(element('rotate-count').textContent, String(remaining));
    assert.equal(button.disabled, remaining === 0);
    assert.equal(game.deadline, 30);
  }
  button.onclick();
  assert.equal(game.powerUps.rotate, 0);
  assert.equal(game.nextArm, 1);
  assert.equal(game.deadline, 30);
  assert.equal(game.powerUps.explode, 5);
  assert.equal(element('explode').disabled, false);
  assert.equal(game.usedPowerUp, true);
});

test('each power-up has its own ten-second recharge and a left-to-right progress indicator', () => {
  assert.match(homeMarkup, /<span class="power-recharge" id="rotate-recharge" aria-hidden="true"><span class="power-recharge-fill"><\/span><\/span>/);
  assert.match(homeMarkup, /<span class="power-recharge" id="explode-recharge" aria-hidden="true"><span class="power-recharge-fill"><\/span><\/span>/);
  assert.match(styles, /\.power-recharge-fill\s*\{[^}]*transform: scaleX\(var\(--progress, 0\)\); transform-origin: left;/);
  const { game, clock, element, advance, charge, release } = setup();
  const progress = id => Number(element(`${id}-recharge`).style.getPropertyValue('--progress'));
  assert.equal(progress('rotate'), 0);
  assert.equal(progress('explode'), 0);
  advance(2);
  assert.equal(progress('rotate'), 0);
  clock.now = 2000;
  element('rotate').onclick();
  assert.equal(progress('rotate'), 0);
  clock.now = 3000;
  charge('explode', true);
  release('explode');
  game.shots = [];
  assert.equal(progress('explode'), 0);
  advance(7);
  assert.equal(progress('rotate'), .5);
  assert.equal(progress('explode'), .4);
  advance(11.999);
  assert.equal(game.powerUps.rotate, 14);
  assert.equal(game.powerUps.explode, 4);
  advance(12);
  assert.equal(game.powerUps.rotate, 15);
  assert.equal(element('rotate-count').textContent, '15');
  assert.equal(progress('rotate'), 0);
  assert.equal(game.powerUps.explode, 4);
  assert.equal(progress('explode'), .9);
  advance(13);
  assert.equal(game.powerUps.explode, 5);
  assert.equal(element('explode-count').textContent, '5');
  assert.equal(progress('explode'), 0);
  advance(23);
  assert.equal(game.powerUps.rotate, 15);
  assert.equal(game.powerUps.explode, 5);
  assert.equal(progress('rotate'), 0);
  assert.equal(progress('explode'), 0);
});

test('recharge continues across further uses, grants one use per ten seconds, and re-enables empty power-ups', () => {
  const { game, clock, element, advance } = setup();
  for (let i = 0; i < 15; i++) element('rotate').onclick();
  assert.equal(game.powerUps.rotate, 0);
  assert.equal(element('rotate').disabled, true);
  clock.now = 5000;
  advance(5);
  assert.equal(game.powerUps.rotate, 0);
  assert.equal(Number(element('rotate-recharge').style.getPropertyValue('--progress')), .5);
  advance(10);
  assert.equal(game.powerUps.rotate, 1);
  assert.equal(element('rotate').disabled, false);
  assert.equal(Number(element('rotate-recharge').style.getPropertyValue('--progress')), 0);
  clock.now = 10000;
  element('rotate').onclick();
  assert.equal(game.powerUps.rotate, 0);
  advance(15);
  assert.equal(game.powerUps.rotate, 0);
  assert.equal(Number(element('rotate-recharge').style.getPropertyValue('--progress')), .5);
  advance(20);
  assert.equal(game.powerUps.rotate, 1);
  advance(29);
  assert.equal(game.powerUps.rotate, 1);
  assert.equal(game.deadline, 30);
});

test('recharge stops at each cap, discards surplus progress, and resets on retry', () => {
  const { game, clock, element, advance, start } = setup();
  game.deadline = 100;
  for (let i = 0; i < 3; i++) element('rotate').onclick();
  advance(25);
  assert.equal(game.powerUps.rotate, 14);
  assert.equal(Number(element('rotate-recharge').style.getPropertyValue('--progress')), .5);
  advance(30);
  assert.equal(game.powerUps.rotate, 15);
  assert.equal(Number(element('rotate-recharge').style.getPropertyValue('--progress')), 0);
  assert.equal(game.recharge.rotate, null);
  advance(35);
  assert.equal(game.powerUps.rotate, 15);
  assert.equal(Number(element('rotate-recharge').style.getPropertyValue('--progress')), 0);
  clock.now = 35000;
  element('rotate').onclick();
  assert.equal(Number(element('rotate-recharge').style.getPropertyValue('--progress')), 0);
  const next = start();
  assert.equal(next.recharge.rotate, null);
  assert.equal(Number(element('rotate-recharge').style.getPropertyValue('--progress')), 0);
});

test('Explode consumes a use only when released, fires five arms, and cannot charge at zero', () => {
  const { game, clock, element, advance, charge, release } = setup();
  const button = element('explode');
  assert.equal(element('explode-count').textContent, '5');
  assert.equal(button.disabled, false);

  charge('cancel', true);
  assert.equal(game.powerUps.explode, 5);
  assert.equal(element('explode-count').textContent, '5');
  release('cancel', true);
  assert.equal(game.powerUps.explode, 5);
  assert.equal(game.shots.length, 0);
  assert.equal(game.usedPowerUp, false);

  for (let i = 0; i < 5; i++) {
    clock.now = i * 1000;
    charge('explode', true);
    assert.equal(game.powerUps.explode, 5 - i);
    assert.equal(button.disabled, false);
    release('explode');
    assert.equal(game.powerUps.explode, 4 - i);
    assert.equal(element('explode-count').textContent, String(4 - i));
    assert.equal(button.disabled, i === 4);
    assert.equal(game.shots.slice(-5).length, 5);
    assert.deepEqual(Array.from(game.shots.slice(-5), shot => shot.armIndex), [0, 1, 2, 3, 4]);
    game.shots = [];
  }
  assert.equal(game.usedPowerUp, true);
  assert.equal(game.powerUps.rotate, 15);
  assert.equal(element('rotate').disabled, false);
  clock.now = 5000;
  advance(5);
  const shots = game.shots.length;
  charge('blocked', true);
  assert.equal(game.input, null);
  release('blocked');
  assert.equal(game.powerUps.explode, 0);
  assert.equal(game.shots.length, shots);
  charge('fire');
  assert.equal(game.input, 'fire');
  release('fire');
  assert.equal(game.shots.at(-1).armIndex, 1);
  assert.equal(game.powerUps.explode, 0);
});

test('both power-up counts and buttons reset when retry starts a new game', () => {
  const { game, clock, element, advance, charge, release, currentGame } = setup();
  for (let i = 0; i < 15; i++) element('rotate').onclick();
  for (let i = 0; i < 5; i++) {
    clock.now = i * 1000;
    charge('explode', true);
    release('explode');
  }
  assert.equal(element('rotate').disabled, true);
  assert.equal(element('explode').disabled, true);

  clock.now = game.deadline * 1000;
  advance(game.deadline);
  assert.equal(element('over').hidden, false);
  element('retry').onclick();
  assert.equal(currentGame().powerUps.rotate, 15);
  assert.equal(currentGame().powerUps.explode, 5);
  assert.equal(element('rotate-count').textContent, '15');
  assert.equal(element('explode-count').textContent, '5');
  assert.equal(element('rotate').disabled, false);
  assert.equal(element('explode').disabled, false);
  assert.equal(currentGame().usedPowerUp, false);
});

for (const [difficulty, fraction] of [['Easy', 1], ['Medium', .5], ['Hard', 0]]) {
  test(`${difficulty} shows the expected trajectory when charging Fire or Explode`, () => {
    const { game, lines, orbit, draw } = setup({ difficulty });
    game.input = 'Space';
    game.held = 0;
    for (const exploding of [false, true]) {
      game.exploding = exploding;
      for (const direction of [1, -1]) {
        game.direction = direction;
        lines.length = 0;
        draw(0);
        const arms = exploding ? 5 : 1;
        if (fraction === 0) {
          assert.deepEqual(lines, []);
          continue;
        }
        assert.equal(lines.length, arms * 2);
        for (let i = 0; i < lines.length; i += 2) {
          const [from, to] = lines.slice(i, i + 2);
          assert.equal(from.y, 0);
          assert.equal(to.x, from.x);
          assert.equal(to.y, direction * Math.sqrt(orbit ** 2 - from.x ** 2) * fraction);
        }
      }
    }
    game.input = null;
    lines.length = 0;
    draw(0);
    assert.deepEqual(lines, []);
  });
}

function homeRects(width, height) {
  const short = height <= 510;
  const brandWidth = short ? 190 : 210, brandHeight = short ? 48 : 60;
  const gap = short ? height * .04 + (height <= 360 ? 12 : 20) : Math.min(60, Math.max(28, height * .07)) + 20;
  const menuWidth = Math.min(250, width - 80);
  const menuHeight = short ? (height <= 360 ? 188 : 200) : 4 * Math.min(60, Math.max(48, height * .072)) +
    3 * Math.min(20, Math.max(12, height * .024));
  const top = short ? (height - (brandHeight + gap + menuHeight + 20)) / 2 + 10 + (height <= 360 ? 20 : 30) :
    Math.min(width * .35, height * .16) + 20;
  return [
    { left: (width - brandWidth) / 2, top, right: (width + brandWidth) / 2, bottom: top + brandHeight },
    { left: (width - menuWidth) / 2, top: top + brandHeight + gap, right: (width + menuWidth) / 2,
      bottom: top + brandHeight + gap + menuHeight }
  ];
}

test('five home spirals fit without overlapping the brand or menu at mobile and desktop sizes', () => {
  const { layoutHome } = setup();
  for (const [width, height] of [[320, 320], [320, 400], [320, 568], [375, 667], [390, 844], [667, 375], [768, 1024], [1440, 900]]) {
    const rects = homeRects(width, height);
    const positions = layoutHome(width, height, rects);
    const gap = height < 360 ? 6 : 8;
    assert.equal(positions.length, 5);
    for (const [index, position] of positions.entries()) {
      assert.ok(position.size >= 20 && position.size <= 45, `${width}x${height}: spiral ${index} is ${position.size}px`);
      const left = position.x - position.size / 2, right = position.x + position.size / 2;
      const top = position.y - position.size / 2, bottom = position.y + position.size / 2;
      assert.ok(left >= gap && top >= gap && right <= width - gap && bottom <= height - gap);
      for (const rect of rects) {
        assert.ok(right <= rect.left - gap || left >= rect.right + gap ||
          bottom <= rect.top - gap || top >= rect.bottom + gap, `${width}x${height}: spiral ${index} overlaps UI`);
      }
      for (const other of positions.slice(index + 1)) {
        assert.ok(Math.max(Math.abs(position.x - other.x), Math.abs(position.y - other.y)) >=
          (position.size + other.size) / 2 + gap - .001);
      }
    }
  }
});

test('home spirals use distinct sizes across the 20–45 pixel range', () => {
  const { layoutHome } = setup();
  const desktop = layoutHome(1440, 900, homeRects(1440, 900));
  assert.deepEqual(Array.from(desktop, position => position.size), [20, 32, 24, 45, 28]);
  const mobile = layoutHome(375, 667, homeRects(375, 667));
  assert.ok(new Set(mobile.map(position => position.size)).size >= 3);
});

test('home spirals alternate single-arm fire and explode on staggered recurring cycles', () => {
  const { setHomeLayout, updateHome, homeSpirals } = setup();
  setHomeLayout(400, 400, homeRects(400, 400));
  updateHome(0);
  const states = homeSpirals();
  assert.equal(states.length, 5);
  assert.equal(new Set(states.map(state => state.next)).size, 5);
  assert.ok(states.every(state => state.input === null && state.shots.length === 0));

  updateHome(1.2);
  assert.equal(states[0].input, 'ambient');
  assert.equal(states[0].exploding, false);
  assert.equal(states[1].input, null);
  updateHome(1.68);
  assert.equal(states[0].shots.length, 1);
  assert.equal(states[0].shots[0].armIndex, 3);
  updateHome(1.85);
  assert.equal(states[1].exploding, true);
  updateHome(2.33);
  assert.equal(states[1].shots.length, 5);
  assert.deepEqual(Array.from(states[1].shots, shot => shot.armIndex), [0, 1, 2, 3, 4]);
  updateHome(2.7);
  assert.equal(states[0].shots.length, 0);
  updateHome(6.2);
  assert.equal(states[0].exploding, true);
  updateHome(6.68);
  assert.equal(states[0].shots.length, 5);
});

test('each home spiral uses a solid target color from the active theme without gradients', () => {
  const { setHomeLayout, drawHome, element, palettes, fills, strokes, gradients } = setup();
  setHomeLayout(400, 400, homeRects(400, 400));
  const [standard, neon] = palettes();
  for (const [theme, colors] of [['Standard', standard], ['Neon', neon]]) {
    element(`theme-${theme}`).onclick();
    fills.length = strokes.length = gradients.length = 0;
    drawHome(0);
    assert.deepEqual(fills.map(entry => entry.color), colors.slice(0, 5).flatMap(color => Array(5).fill(color)));
    assert.deepEqual(strokes.map(entry => entry.color), fills.map(entry => entry.color));
    assert.equal(gradients.length, 0);
  }
});

test('home charging, firing and regrowing use target colors while the main game spiral keeps its gradient', () => {
  const { setHomeLayout, drawHome, draw, palettes, fills, strokes, gradients } = setup();
  setHomeLayout(400, 400, homeRects(400, 400));
  const colors = palettes()[0];
  drawHome(0);
  for (const now of [1.2, 1.35, 1.7, 1.9, 2, 2.1, 2.5, 3.5, 6.2, 6.68, 6.9]) {
    fills.length = strokes.length = gradients.length = 0;
    drawHome(now);
    assert.ok(fills.length >= 25);
    assert.ok(fills.every(entry => colors.includes(entry.color)), `unexpected home color at ${now}`);
    assert.deepEqual(strokes.map(entry => entry.color), fills.map(entry => entry.color));
    assert.equal(gradients.length, 0);
    if (now === 1.35) assert.equal(fills[4].color, colors[3]);
    if (now === 1.9) assert.equal(fills[5].color, colors[3]);
  }
  gradients.length = 0;
  draw(.8);
  assert.ok(gradients.length > 0);
});

test('home rendering uses half opacity and clips the protected UI; reduced motion leaves spirals still', () => {
  const { drawHome, updateHome, homeSpirals, motion, clips, alphas } = setup();
  drawHome(0);
  assert.ok(alphas.includes(.5));
  assert.ok(clips.includes('evenodd'));
  updateHome(1.2);
  motion.matches = true;
  updateHome(1.3);
  assert.ok(homeSpirals().every(state => state.input === null && state.release === null && state.shots.length === 0));
  assert.equal(homeSpirals().length, 5);
  drawHome(2);
  assert.ok(alphas.includes(.5));
});
