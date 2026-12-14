'use strict';

// Calendar horizons describe when a service happens. Purchase and access windows
// are deliberately independent; an April experience can need a decision today.
const EdgeHorizons = (function horizonsFactory() {
  const DAY = 86400000;
  const DEFAULT_ZONE = 'America/Mexico_City';
  const ORDER = ['short', 'medium', 'long'];
  const LABELS = {
    short: 'Corto plazo', medium: 'Medio plazo', long: 'Largo plazo',
    evergreen: 'Permanente', undated: 'Sin fecha confirmada',
    past: 'Finalizado', invalid: 'Fechas por revisar'
  };
  const RANGES = {
    short: 'Hoy–30 días', medium: '31–90 días', long: '91 días o más',
    evergreen: 'Sin un periodo fechado', undated: 'Consulta la fecha en la fuente',
    past: 'Todas las fechas han pasado', invalid: 'No se puede clasificar todavía'
  };
  const UNAVAILABLE = new Set(['canceled', 'cancelled', 'postponed', 'rescheduled', 'sold_out', 'soldout', 'offsale', 'off_sale']);

  function date(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const ms = Date.parse(value + 'T00:00:00.000Z');
    return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value ? value : null;
  }
  const dayNumber = value => Date.parse(value + 'T00:00:00.000Z') / DAY;
  const present = value => value !== undefined && value !== null && value !== '';
  const object = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const status = value => String(value || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  const unavailable = value => UNAVAILABLE.has(status(value.status)) || UNAVAILABLE.has(status(value.availability));

  function localDate(now, timeZone) {
    try {
      const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
        timeZone, year: 'numeric', month: '2-digit', day: '2-digit'
      }).formatToParts(now).map(part => [part.type, part.value]));
      return date(parts.year + '-' + parts.month + '-' + parts.day);
    } catch { return null; }
  }

  function instant(value) {
    if (typeof value !== 'string') return null;
    const m = value.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(Z|[+-](\d{2}):(\d{2}))$/);
    if (!m || !date(m[1]) || +m[2] > 23 || +m[3] > 59 || +(m[4] || 0) > 59 || +(m[6] || 0) > 23 || +(m[7] || 0) > 59) return null;
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : null;
  }

  function clock(now, timeZone) {
    // A date-only "now" explicitly selects a calendar day for an archived preview.
    // It never implies knowledge of which hours of a sale have already elapsed.
    if (date(now)) {
      if (!localDate(Date.parse(now + 'T12:00:00Z'), timeZone)) return null;
      return { today: now, day: dayNumber(now), ms: null };
    }
    const ms = now instanceof Date ? now.getTime() : typeof now === 'number' ? now : instant(now);
    if (!Number.isFinite(ms)) return null;
    const today = localDate(ms, timeZone);
    return today ? { today, day: dayNumber(today), ms } : null;
  }

  function bucket(days) { return days <= 30 ? 'short' : days <= 90 ? 'medium' : 'long'; }

  function intervalHorizons(firstDay, lastDay) {
    const horizons = [];
    if (firstDay <= 30 && lastDay >= 0) horizons.push('short');
    if (firstDay <= 90 && lastDay >= 31) horizons.push('medium');
    if (lastDay >= 91) horizons.push('long');
    return horizons;
  }

  function rangeInput(row, fallback) {
    const c = object(object(row.editorial).contextFeatures);
    const pairs = [
      [row.serviceStartsOn, row.serviceEndsOn],
      [c.serviceStartsOn, c.serviceEndsOn],
      [c.startsOn, c.endsOn],
      [row.startsOn, row.endsOn],
      [row.eventDate, undefined]
    ];
    for (const [start, end] of pairs) {
      if (present(start) || present(end)) return { start, end };
    }
    // milestoneOn is used only when explicitly typed as an event. In particular,
    // a presale milestone, publication date or editorial deadline is not a trip.
    const a = object(object(row.editorial).anticipationFeatures);
    if (a.kind === 'event' && present(a.milestoneOn)) return { start: a.milestoneOn, end: undefined };
    return fallback || null;
  }

  function occurrencesFor(item, context) {
    const schedule = [item.occurrences, item.performances, item.eventDates]
      .find(value => Array.isArray(value) && value.length);
    const entries = schedule || [item];
    const seen = new Set(), active = [], issues = [];
    let known = 0, past = 0, unavailableCount = 0;
    for (const [index, entry] of entries.entries()) {
      const row = typeof entry === 'string' ? { startsOn: entry } : object(entry);
      const c = object(object(row.editorial).contextFeatures);
      const explicitStart = [row.serviceStartsOn, c.serviceStartsOn, c.startsOn, row.startsOn, row.eventDate].some(present);
      const purchaseStart = row.serviceStartsWithPurchase === true && !explicitStart && present(row.serviceEndsOn);
      const conditionalEnd = purchaseStart ? date(row.serviceEndsOn) : null;
      // "Valid from purchase" is a source-backed rule, not a published start
      // date. Compute an if-you-buy-today interval for filtering and expose the
      // assumption so the UI can label it without inventing an announcement.
      const raw = purchaseStart ? {
        start: conditionalEnd && conditionalEnd < context.today ? conditionalEnd : context.today,
        end: row.serviceEndsOn, derivedStart: true
      } : rangeInput(row);
      if (!raw) {
        if (schedule) issues.push('missing_occurrence_date:' + index);
        continue;
      }
      const start = date(raw.start), end = present(raw.end) ? date(raw.end) : start;
      if (!start || !end || end < start) {
        issues.push('invalid_service_dates:' + index);
        continue;
      }
      const time = typeof row.time === 'string' ? row.time : '';
      const city = row.city || item.city || '';
      const venue = row.venue || item.venue || '';
      const key = [start, end, time, city, venue].join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      known += 1;
      const lastDay = dayNumber(end) - context.day;
      if (lastDay < 0) { past += 1; continue; }
      if (unavailable(row)) { unavailableCount += 1; continue; }
      const daysUntil = Math.max(0, dayNumber(start) - context.day);
      const horizons = intervalHorizons(daysUntil, lastDay);
      active.push({
        id: row.id || null, startsOn: start, endsOn: end,
        nextOn: start < context.today ? context.today : start,
        daysUntil, ongoing: !raw.derivedStart && start <= context.today && end >= context.today,
        derivedStart: Boolean(raw.derivedStart), startRule: raw.derivedStart ? 'purchase' : 'fixed',
        horizon: bucket(daysUntil), horizons, spans: horizons.length > 1,
        city: city || null, venue: venue || null, time: time || null,
        url: typeof row.url === 'string' ? row.url : typeof item.url === 'string' ? item.url : null
      });
    }
    active.sort((a, b) => a.nextOn.localeCompare(b.nextOn) || a.startsOn.localeCompare(b.startsOn) || (a.time || '').localeCompare(b.time || '') || a.endsOn.localeCompare(b.endsOn));
    return { active, known, past, unavailableCount, issues };
  }

  function actionInput(item) {
    if (item.actionWindow && typeof item.actionWindow === 'object' && !Array.isArray(item.actionWindow)) return item.actionWindow;
    if (item.bookingWindow && typeof item.bookingWindow === 'object' && !Array.isArray(item.bookingWindow)) return item.bookingWindow;
    const a = object(object(item.editorial).anticipationFeatures);
    if ([a.opensOn, a.closesOn, a.opensAt, a.closesAt].some(present)) return a;
    if (present(item.actionDeadlineOn)) return { closesOn: item.actionDeadlineOn, kind: 'deadline' };
    return {};
  }

  function actionFor(item, context, timeZone) {
    const raw = actionInput(item);
    const result = {
      state: 'unknown', kind: raw.kind || raw.accessKind || null,
      opensOn: null, closesOn: null, opensAt: null, closesAt: null,
      decisionOn: null, daysUntil: null, horizon: null, actNow: false,
      label: 'Sin plazo de compra confirmado'
    };
    const hasOpenAt = present(raw.opensAt), hasCloseAt = present(raw.closesAt);
    const openAt = hasOpenAt ? instant(raw.opensAt) : null;
    const closeAt = hasCloseAt ? instant(raw.closesAt) : null;
    const openDay = hasOpenAt && openAt !== null ? localDate(openAt, timeZone) : null;
    const closeDay = hasCloseAt && closeAt !== null ? localDate(closeAt, timeZone) : null;
    const open = present(raw.opensOn) ? date(raw.opensOn) : openDay;
    const close = present(raw.closesOn) ? date(raw.closesOn) : closeDay;
    if ((hasOpenAt && openAt === null) || (hasCloseAt && closeAt === null) ||
        (present(raw.opensOn) && !open) || (present(raw.closesOn) && !close) ||
        (open && openDay && open !== openDay) || (close && closeDay && close !== closeDay) ||
        (open && close && close < open) || (openAt !== null && closeAt !== null && closeAt < openAt)) {
      return { ...result, state: 'invalid', label: 'Plazo de compra por revisar' };
    }
    Object.assign(result, { opensOn: open, closesOn: close, opensAt: hasOpenAt ? raw.opensAt : null, closesAt: hasCloseAt ? raw.closesAt : null });
    if (!open && !close) return result;
    const closed = close && (closeAt !== null && context.ms !== null ? closeAt <= context.ms : close < context.today);
    const beforeOpen = open && (openAt !== null && context.ms !== null ? openAt > context.ms : open > context.today);
    if (closed) return { ...result, state: 'closed', label: 'Plazo de compra finalizado' };
    const sameDayTimeUnknown = context.ms === null && ((openAt !== null && open === context.today) || (closeAt !== null && close === context.today));
    if (sameDayTimeUnknown) {
      result.state = 'check_time';
      result.label = 'Consulta el horario de hoy';
      result.decisionOn = context.today;
    } else if (beforeOpen) {
      result.state = 'upcoming';
      result.label = 'Acceso desde ' + open;
      result.decisionOn = open;
    } else if (close) {
      result.state = open ? 'open' : 'deadline';
      result.label = 'Decide antes del ' + close;
      result.decisionOn = close;
    } else {
      result.state = 'open';
      result.label = 'Apertura anunciada; cierre sin confirmar';
      // An old opening without a closing date is not artificial urgency.
      result.decisionOn = open === context.today ? open : null;
    }
    if (result.decisionOn) {
      result.daysUntil = Math.max(0, dayNumber(result.decisionOn) - context.day);
      result.horizon = bucket(result.daysUntil);
      result.actNow = result.daysUntil <= 30;
    }
    return result;
  }

  function describe(value, options = {}) {
    options = object(options);
    const item = object(value), a = object(object(item.editorial).anticipationFeatures);
    const timeZone = options.timeZone || a.timezone || item.timeZone || item.timezone || DEFAULT_ZONE;
    const now = options.now === undefined ? Date.now() : options.now;
    const context = clock(now, timeZone);
    const validItem = value && typeof value === 'object' && !Array.isArray(value);
    if (!context || !validItem) return {
      horizon: 'invalid', horizons: [], label: LABELS.invalid, rangeLabel: RANGES.invalid,
      today: null, timeZone, eligible: false, actNow: false, spans: false,
      nextOn: null, startsOn: null, endsOn: null, lastOn: null, daysUntil: null,
      derivedStart: false, startRule: null,
      ongoing: false, occurrences: [], occurrenceCount: 0, pastOccurrenceCount: 0,
      action: { state: 'invalid', actNow: false, label: 'Fecha de consulta por revisar' },
      issues: [validItem ? 'invalid_clock_or_timezone' : 'invalid_item']
    };
    const schedule = occurrencesFor(item, context), next = schedule.active[0];
    const permanent = item.permanent === true || item.evergreen === true || ['evergreen', 'permanent'].includes(item.dateStatus);
    let horizon = next ? next.horizon : schedule.known && schedule.past === schedule.known ? 'past' : schedule.issues.length ? 'invalid' : permanent ? 'evergreen' : 'undated';
    const horizons = next ? ORDER.filter(key => schedule.active.some(row => row.horizons.includes(key))) : ['evergreen', 'undated'].includes(horizon) ? [horizon] : [];
    const eligible = !unavailable(item) && !['past', 'invalid'].includes(horizon) && !(schedule.known && !next && schedule.unavailableCount > 0);
    const action = actionFor(item, context, timeZone);
    return {
      horizon, horizons, label: LABELS[horizon], rangeLabel: RANGES[horizon],
      today: context.today, timeZone, eligible, spans: horizons.length > 1,
      nextOn: next?.nextOn || null, startsOn: next?.startsOn || null, endsOn: next?.endsOn || null,
      lastOn: schedule.active.length ? schedule.active.reduce((end, row) => row.endsOn > end ? row.endsOn : end, schedule.active[0].endsOn) : null,
      daysUntil: next?.daysUntil ?? null, ongoing: next?.ongoing || false,
      derivedStart: next?.derivedStart || false, startRule: next?.startRule || null,
      occurrences: schedule.active, occurrenceCount: schedule.active.length,
      pastOccurrenceCount: schedule.past, unavailableOccurrenceCount: schedule.unavailableCount,
      action, actNow: eligible && action.actNow,
      issues: schedule.issues.concat(action.state === 'invalid' ? ['invalid_action_window'] : [])
    };
  }

  function matches(item, horizon = 'all', options = {}) {
    const result = describe(item, options);
    if (!result.eligible) return false;
    if (horizon === 'all') return true;
    if (horizon === 'act_now') return result.actNow;
    return result.horizons.includes(horizon);
  }

  function counts(items, options = {}) {
    const out = { total: 0, short: 0, medium: 0, long: 0, evergreen: 0, undated: 0, act_now: 0, past: 0, invalid: 0, unavailable: 0 };
    const seen = new Set();
    for (const item of Array.isArray(items) ? items : []) {
      if (!item || typeof item !== 'object') continue;
      // Multiple rows carrying the same editorial identity are one opportunity.
      // Different dates within its occurrences array never increase total.
      const identity = item.id || item.canonicalUrl || item.url;
      if (identity && seen.has(identity)) continue;
      if (identity) seen.add(identity);
      const result = describe(item, options);
      if (!result.eligible) {
        if (result.horizon === 'past') out.past += 1;
        else if (result.horizon === 'invalid') out.invalid += 1;
        else out.unavailable += 1;
        continue;
      }
      out.total += 1;
      for (const horizon of result.horizons) out[horizon] += 1;
      if (result.actNow) out.act_now += 1;
    }
    return out;
  }

  return { date, describe, matches, counts, labels: Object.freeze({ ...LABELS }), ranges: Object.freeze({ ...RANGES }) };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = EdgeHorizons;
