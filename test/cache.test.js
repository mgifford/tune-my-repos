const test = require('node:test');
const assert = require('node:assert/strict');

const { AnalysisCache } = require('../cache.js');

function fakeStorage() {
  const map = new Map();
  const storage = {
    get length() { return map.size; },
    key: (index) => [...map.keys()][index] ?? null,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => {
      map.set(key, String(value));
      storage[key] = String(value);
    },
    removeItem: (key) => {
      map.delete(key);
      delete storage[key];
    },
    map
  };
  return storage;
}

function withClock(clock, callback) {
  const original = Date.now;
  Date.now = () => clock.now;
  try { return callback(); } finally { Date.now = original; }
}

test('analysis cache: entries are separated by collection profile', () => {
  global.localStorage = fakeStorage();
  const cache = new AnalysisCache(60);
  const clock = { now: 1_000_000 };
  withClock(clock, () => {
    cache.set('example/project', true, [{ profile: 'basic' }], { succeeded: 1 }, 'basic');
    cache.set('example/project', true, [{ profile: 'detailed' }], { succeeded: 1 }, 'detailed');
    assert.equal(cache.get('example/project', true, 'basic').results[0].profile, 'basic');
    assert.equal(cache.get('example/project', true, 'detailed').results[0].profile, 'detailed');
    assert.notEqual(cache.generateKey('example/project', true, 'basic'), cache.generateKey('example/project', true, 'detailed'));
  });
});

test('analysis cache: expiry returns a miss but preserves previous evidence for a failed refresh', () => {
  global.localStorage = fakeStorage();
  const cache = new AnalysisCache(60);
  const clock = { now: 1_000_000 };
  withClock(clock, () => {
    cache.set('example/project', true, [{ value: 'measured' }], { succeeded: 1 }, 'basic');
    clock.now += 60 * 60 * 1000 + 1;
    assert.equal(cache.get('example/project', true, 'basic'), null);
    const previous = cache.getPrevious('example/project', true, 'basic');
    assert.deepEqual(previous.results, [{ value: 'measured' }]);
    assert.equal(previous.expired, true);
  });
});

test('analysis cache: recent stale entries survive cleanup while very old ones do not', () => {
  global.localStorage = fakeStorage();
  const cache = new AnalysisCache(60);
  const clock = { now: 1_000_000 };
  withClock(clock, () => {
    cache.set('example/project', true, [{ value: 'measured' }], null, 'basic');
    clock.now += 10 * 24 * 60 * 60 * 1000;
    cache.cleanupExpired();
    assert.ok(cache.getPrevious('example/project', true, 'basic'));
    clock.now += 31 * 24 * 60 * 60 * 1000;
    cache.cleanupExpired();
    assert.equal(cache.getPrevious('example/project', true, 'basic'), null);
  });
});
