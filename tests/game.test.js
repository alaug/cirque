const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');

function setup(saved = null) {
  const elements = new Map();
  function element(id) {
    if (!elements.has(id)) {
      elements.set(id, {
        id, hidden: id === 'over', children: [], textContent: '', attributes: {},
        classList: { add() {}, remove() {}, toggle() {} },
        setAttribute(name, value) { this.attributes[name] = value; }, focus() {},
        getBoundingClientRect: () => ({ x: 0, y: 0, width: 400, height: 400 })
      });
    }
    return elements.get(id);
  }
  element('difficulty').children = ['Easy', 'Medium', 'Hard'].map(name => {
    const button = element(`difficulty-${name}`);
    button.textContent = name;
    return button;
  });
  const lines = [];
  const pen = {
    setTransform() {}, clearRect() {}, save() {}, translate() {}, setLineDash() {},
    beginPath() {}, arc() {}, stroke() {}, restore() {}, rotate() {},
    moveTo(x, y) { lines.push({ x, y }); },
    lineTo(x, y) { lines.push({ x, y }); }
  };
  const canvas = {
    clientWidth: 400, clientHeight: 400,
    getContext: () => pen
  };
  const clock = { now: 0 };
  const storage = {
    value: saved && JSON.stringify(saved),
    getItem() { return this.value; },
    setItem(key, value) { this.value = value; }
  };
  const context = vm.createContext({
    document: {
      getElementById: element, querySelector: () => canvas, querySelectorAll: () => [],
      createElement: () => ({}), documentElement: { classList: { toggle() {} } }
    },
    window: { addEventListener() {} }, getComputedStyle: () => ({ fontFamily: 'sans-serif' }),
    localStorage: storage, DOMException, Path2D: class {},
    ResizeObserver: class { observe() {} }, matchMedia: () => ({ matches: false }),
    performance: { now: () => clock.now }, requestAnimationFrame() {}, devicePixelRatio: 1,
    history: { state: null, replaceState(state) { this.state = state; } },
    location: { hash: '#play', href: 'http://localhost/#play' }
  });
  vm.runInContext(source, context);
  const game = vm.runInContext('game', context);
  const orbit = vm.runInContext('orbit', context);
  game.next = Infinity;
  return {
    game, clock, element, lines, orbit, storage,
    advance: now => vm.runInContext(`advance(${now})`, context),
    spawn: now => vm.runInContext(`spawn(${now})`, context),
    draw: now => vm.runInContext(`draw(${now})`, context),
    start: () => vm.runInContext('start(); game', context),
    currentGame: () => vm.runInContext('game', context),
    charge: (input, exploding = false) => vm.runInContext(`charge('${input}', ${exploding})`, context),
    release: (input, cancel = false) => vm.runInContext(`release('${input}', ${cancel})`, context),
    hitAt(now) {
      game.targets.push({ slot: 0, born: now - .5, x: 1, y: 0, color: 0 });
      game.shots.push({ radius: orbit, angle: 0, speed: 0, launch: now });
    }
  };
}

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

test('a hit preserves time added by the power-up and can exceed 30 seconds', () => {
  const { game, clock, element, advance, hitAt } = setup();
  clock.now = 5000;
  element('add-time').onclick();
  assert.equal(game.deadline, 40);

  hitAt(6);
  advance(6);
  assert.equal(game.deadline, 43);
  assert.equal(element('time').textContent, 37);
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

test('+Time has five independent uses and disables at zero without changing the deadline afterward', () => {
  const { game, element } = setup();
  const button = element('add-time');
  assert.equal(element('add-time-count').textContent, '5');
  assert.equal(button.disabled, false);
  assert.equal(element('explode-count').textContent, '5');
  assert.equal(element('explode').disabled, false);

  for (let remaining = 4; remaining >= 0; remaining--) {
    button.onclick();
    assert.equal(game.powerUps.addTime, remaining);
    assert.equal(element('add-time-count').textContent, String(remaining));
    assert.equal(button.disabled, remaining === 0);
    assert.equal(game.deadline, 30 + (5 - remaining) * 10);
  }
  button.onclick();
  assert.equal(game.powerUps.addTime, 0);
  assert.equal(game.deadline, 80);
  assert.equal(game.powerUps.explode, 5);
  assert.equal(element('explode').disabled, false);
  assert.equal(game.usedPowerUp, true);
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
  }
  assert.equal(game.usedPowerUp, true);
  assert.equal(game.powerUps.addTime, 5);
  assert.equal(element('add-time').disabled, false);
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
  for (let i = 0; i < 5; i++) element('add-time').onclick();
  for (let i = 0; i < 5; i++) {
    clock.now = i * 1000;
    charge('explode', true);
    release('explode');
  }
  assert.equal(element('add-time').disabled, true);
  assert.equal(element('explode').disabled, true);

  clock.now = game.deadline * 1000;
  advance(game.deadline);
  assert.equal(element('over').hidden, false);
  element('retry').onclick();
  assert.equal(currentGame().powerUps.addTime, 5);
  assert.equal(currentGame().powerUps.explode, 5);
  assert.equal(element('add-time-count').textContent, '5');
  assert.equal(element('explode-count').textContent, '5');
  assert.equal(element('add-time').disabled, false);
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
