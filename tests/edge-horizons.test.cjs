'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const H = require('../public/edge-horizons.js');

const NOW = Date.parse('2026-12-14T04:00:00Z'); // 13 December, 22:00, Mexico City.
const opts = { now: NOW };
const add = days => new Date(Date.parse('2026-12-13T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);
const event = (start, end = start, extra = {}) => ({ startsOn: start, endsOn: end, ...extra });

test('calendar boundaries use the user day, including days 30, 31, 90 and 91', () => {
  assert.equal(H.describe(event('2026-12-13'), opts).today, '2026-12-13');
  for (const [days, expected] of [[0, 'short'], [30, 'short'], [31, 'medium'], [90, 'medium'], [91, 'long'], [500, 'long']]) {
    const result = H.describe(event(add(days)), opts);
    assert.equal(result.horizon, expected);
    assert.equal(result.daysUntil, days);
    assert.deepEqual(result.horizons, [expected]);
  }
  assert.equal(H.matches(event('2026-12-12'), 'all', opts), false);
});

test('a long-term experience and a short-term purchase deadline remain independent', () => {
  const race = {
    editorial: {
      contextFeatures: { startsOn: '2027-04-25', endsOn: '2027-04-25' },
      anticipationFeatures: { kind: 'event', accessKind: 'registration', closesOn: '2026-12-31', timezone: 'America/Mexico_City' }
    }
  };
  const result = H.describe(race, opts);
  assert.equal(result.horizon, 'long');
  assert.equal(result.nextOn, '2027-04-25');
  assert.equal(result.action.state, 'deadline');
  assert.equal(result.action.horizon, 'short');
  assert.equal(result.action.decisionOn, '2026-12-31');
  assert.equal(result.action.daysUntil, 18);
  assert.equal(result.actNow, true);
  assert.equal(H.matches(race, 'long', opts), true);
  assert.equal(H.matches(race, 'short', opts), false);
  assert.equal(H.matches(race, 'act_now', opts), true);
});

test('a future stay interval is in every horizon it actually overlaps, once per filter', () => {
  const hotel = {
    id: 'hotel-window', serviceStartsOn: '2026-12-20', serviceEndsOn: '2027-03-31',
    bookingWindow: { closesOn: '2026-12-21' }
  };
  const result = H.describe(hotel, opts);
  assert.equal(result.horizon, 'short');
  assert.equal(result.spans, true);
  assert.deepEqual(result.horizons, ['short', 'medium', 'long']);
  assert.equal(result.endsOn, '2027-03-31');
  for (const horizon of result.horizons) assert.equal(H.matches(hotel, horizon, opts), true);
  const counts = H.counts([hotel, { ...hotel }], opts);
  assert.equal(counts.total, 1);
  assert.equal(counts.short, 1);
  assert.equal(counts.medium, 1);
  assert.equal(counts.long, 1);
});

test('an experience in progress remains valid through its last local calendar day', () => {
  const show = event('2026-11-18', '2027-01-06');
  const result = H.describe(show, opts);
  assert.equal(result.ongoing, true);
  assert.equal(result.nextOn, '2026-12-13');
  assert.equal(result.startsOn, '2026-11-18');
  assert.equal(result.endsOn, '2027-01-06');
  assert.equal(result.daysUntil, 0);
  assert.equal(H.matches(show, 'short', { now: '2027-01-06' }), true);
  assert.equal(H.describe(show, { now: '2027-01-07' }).horizon, 'past');
});

test('use from purchase is a labelled conditional interval, never a fabricated source start', () => {
  const pass = { serviceStartsWithPurchase: true, serviceEndsOn: '2027-12-31' };
  const result = H.describe(pass, opts);
  assert.equal(result.eligible, true);
  assert.equal(result.startsOn, '2026-12-13');
  assert.equal(result.derivedStart, true);
  assert.equal(result.startRule, 'purchase');
  assert.equal(result.ongoing, false);
  assert.deepEqual(result.horizons, ['short', 'medium', 'long']);
  assert.equal(pass.startsOn, undefined);
  assert.equal(pass.serviceStartsOn, undefined);
  assert.equal(H.describe(pass, { now: '2028-01-01' }).horizon, 'past');
  assert.equal(H.describe({ serviceEndsOn: '2027-07-31' }, opts).eligible, false);
  assert.equal(H.describe({ ...pass, serviceStartsOn: 'bad-date' }, opts).horizon, 'invalid');
});

test('discrete performances drop past dates, deduplicate repeated dates, and preserve gaps', () => {
  const tour = {
    id: 'tour', city: 'cdmx', occurrences: [
      { startsOn: '2027-04-25', id: 'last' },
      '2026-12-12', '2026-12-20', '2026-12-20',
      { startsOn: '2026-12-20', id: 'duplicate-with-another-id' }
    ]
  };
  const result = H.describe(tour, opts);
  assert.equal(result.occurrenceCount, 2);
  assert.equal(result.pastOccurrenceCount, 1);
  assert.equal(result.nextOn, '2026-12-20');
  assert.equal(result.endsOn, '2026-12-20');
  assert.equal(result.lastOn, '2027-04-25');
  assert.deepEqual(result.horizons, ['short', 'long']);
  assert.equal(H.matches(tour, 'medium', opts), false);
  assert.equal(H.counts([tour], opts).total, 1);
});

test('same-day distinct performances retain time or venue differences', () => {
  const tour = { performances: [
    { startsOn: '2026-12-20', time: '17:00', venue: 'A' },
    { startsOn: '2026-12-20', time: '21:00', venue: 'A' },
    { startsOn: '2026-12-20', time: '21:00', venue: 'B' }
  ] };
  assert.equal(H.describe(tour, opts).occurrenceCount, 3);
});

test('presale, publication and legacy expiry dates cannot impersonate service dates', () => {
  const presale = {
    date: '2026-12-10', deadlineDate: '2027-04-25',
    editorial: { anticipationFeatures: { kind: 'presale', milestoneOn: '2027-04-25', opensOn: '2026-12-14', closesOn: '2026-12-14' } }
  };
  const result = H.describe(presale, opts);
  assert.equal(result.horizon, 'undated');
  assert.equal(result.nextOn, null);
  assert.equal(result.action.state, 'upcoming');
  assert.equal(result.actNow, true);
  assert.equal(H.matches(presale, 'long', opts), false);
  assert.equal(H.describe({ deadlineDate: '2026-12-20' }, opts).action.state, 'unknown');
  const explicitlyEvent = { editorial: { anticipationFeatures: { kind: 'event', milestoneOn: '2027-04-25' } } };
  assert.equal(H.describe(explicitlyEvent, opts).horizon, 'long');
});

test('permanent and unconfirmed dates have separate filters and are not long-term guesses', () => {
  assert.equal(H.describe({ permanent: true }, opts).horizon, 'evergreen');
  assert.equal(H.describe({ dateStatus: 'permanent' }, opts).horizon, 'evergreen');
  assert.equal(H.describe({}, opts).horizon, 'undated');
  assert.equal(H.matches({ evergreen: true }, 'long', opts), false);
  assert.equal(H.matches({}, 'long', opts), false);
  assert.equal(H.matches({}, 'undated', opts), true);
});

test('invalid, impossible and reversed service dates fail closed without invented ranges', () => {
  for (const row of [event('2027-02-29'), event('2026-12-13', '2026-12-12'), { endsOn: '2027-01-01' }, event('tomorrow')]) {
    assert.equal(H.describe(row, opts).horizon, 'invalid');
    assert.equal(H.matches(row, 'all', opts), false);
  }
  assert.equal(H.date('2028-02-29'), '2028-02-29');
  assert.equal(H.date('2027-02-29'), null);
  const partiallyValid = { occurrences: ['2027-02-29', '2027-04-25'] };
  assert.equal(H.describe(partiallyValid, opts).horizon, 'long');
  assert.equal(H.describe(partiallyValid, opts).issues.length, 1);
});

test('sale timestamps use exact boundaries without assuming same-day availability', () => {
  const eventWithSale = event('2027-04-25', undefined, {
    actionWindow: { opensAt: '2026-12-14T14:00:00-06:00', closesAt: '2026-12-14T23:00:00-06:00' }
  });
  assert.equal(H.describe(eventWithSale, { now: '2026-12-14T13:59:59-06:00' }).action.state, 'upcoming');
  assert.equal(H.describe(eventWithSale, { now: '2026-12-14T14:00:00-06:00' }).action.state, 'open');
  const finished = H.describe(eventWithSale, { now: '2026-12-14T23:00:00-06:00' });
  assert.equal(finished.action.state, 'closed');
  assert.equal(finished.actNow, false);
  assert.equal(finished.horizon, 'long');
  assert.equal(finished.eligible, true);
  assert.equal(H.describe(eventWithSale, { now: '2026-12-14' }).action.state, 'check_time');
});

test('date-only closing dates include that day but old openings do not manufacture urgency', () => {
  const offer = event('2027-04-25', undefined, { actionDeadlineOn: '2026-12-13' });
  assert.equal(H.describe(offer, opts).actNow, true);
  assert.equal(H.describe(offer, { now: '2026-12-14' }).actNow, false);
  const openOnly = event('2027-04-25', undefined, { actionWindow: { opensOn: '2026-12-01' } });
  assert.equal(H.describe(openOnly, opts).action.state, 'open');
  assert.equal(H.describe(openOnly, opts).actNow, false);
});

test('a malformed sale window does not invalidate valid service dates or create urgency', () => {
  const offer = event('2027-04-25', undefined, {
    actionWindow: { opensOn: '2026-12-20', closesOn: '2026-12-13' }
  });
  const result = H.describe(offer, opts);
  assert.equal(result.horizon, 'long');
  assert.equal(result.eligible, true);
  assert.equal(result.action.state, 'invalid');
  assert.equal(result.actNow, false);
  const impossibleInstant = event('2027-04-25', undefined, { actionWindow: { closesAt: '2027-02-29T12:00:00Z' } });
  assert.equal(H.describe(impossibleInstant, opts).action.state, 'invalid');
});

test('cancelled or explicitly sold-out items are excluded; unknown inventory is not fabricated', () => {
  for (const availability of ['sold_out', 'cancelled', 'postponed']) {
    assert.equal(H.matches(event('2027-04-25', undefined, { availability }), 'all', opts), false);
  }
  assert.equal(H.matches(event('2027-04-25', undefined, { availability: 'not_verified' }), 'long', opts), true);
  const partiallyCancelled = { occurrences: [
    { startsOn: '2026-12-20', status: 'cancelled' },
    { startsOn: '2027-04-25', status: 'onsale' }
  ] };
  assert.equal(H.describe(partiallyCancelled, opts).horizon, 'long');
  assert.equal(H.describe(partiallyCancelled, opts).unavailableOccurrenceCount, 1);
});

test('invalid clock or timezone does not silently classify a record using the host timezone', () => {
  const row = event('2027-04-25');
  for (const options of [{ now: 'not-a-date' }, { now: NOW, timeZone: 'Invalid/Zone' }, { now: null }]) {
    const result = H.describe(row, options);
    assert.equal(result.eligible, false);
    assert.equal(result.horizon, 'invalid');
  }
  assert.equal(H.describe(row, { now: NOW, timeZone: 'UTC' }).today, '2026-12-14');
  assert.equal(H.describe(row, opts).today, '2026-12-13');
});

test('the same implementation runs as a browser script without CommonJS globals', () => {
  const context = vm.createContext({});
  const code = fs.readFileSync(require.resolve('../public/edge-horizons.js'), 'utf8');
  vm.runInContext(code, context);
  const result = vm.runInContext("EdgeHorizons.describe({startsOn:'2027-04-25'}, {now:'2026-12-13'}).horizon", context);
  assert.equal(result, 'long');
});
