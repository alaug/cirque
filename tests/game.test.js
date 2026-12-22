const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');

function setup() {
  const elements = new Map();
  function element(id) {
    if (!elements.has(id)) {
      elements.set(id, {
        id, hidden: id === 'over', children: [], textContent: '',
        classList: { add() {}, remove() {}, toggle() {} },
        setAttribute() {}, focus() {},
        getBoundingClientRect: () => ({ x: 0, y: 0, width: 400, height: 400 })
      });
    }
    return elements.get(id);
  }
  const canvas = {
    clientWidth: 400, clientHeight: 400,
    getContext: () => ({
      setTransform() {}, clearRect() {}, save() {}, translate() {}, setLineDash() {},
      beginPath() {}, arc() {}, stroke() {}, restore() {}
    })
  };
  const clock = { now: 0 };
  const context = vm.createContext({
    document: {
      getElementById: element, querySelector: () => canvas, querySelectorAll: () => [],
      createElement: () => ({}), documentElement: { classList: { toggle() {} } }
    },
    window: { addEventListener() {} }, getComputedStyle: () => ({ fontFamily: 'sans-serif' }),
    localStorage: { getItem: () => null, setItem() {} }, DOMException, Path2D: class {},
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
    game, clock, element,
    advance: now => vm.runInContext(`advance(${now})`, context),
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
