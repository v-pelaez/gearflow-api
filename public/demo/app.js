'use strict';

// Fixtures from src/modules/demo/demo-seed.ts (deterministic ids, public demo credentials from the README).
const API = '/api/v1';
const CLIENT_ID = '00000000-0000-7000-8000-000000000202';
const MODEL_ID = '00000000-0000-7000-8000-000000000305';
const EMAIL = 'manager@gearflow.demo';
const PASSWORD = 'GearFlowDemo2026!';
// Same value as the seeded model's maintenanceDays; only used to draw the buffer cell.
const BUFFER_DAYS = 1;
const TIMELINE_DAYS = 30;
const RACE_START_OFFSET = 10;
const RACE_END_OFFSET = 13;
const MIN_N = 2;
const MAX_N = 10;
const COOLDOWN_SECONDS = 60;
const DAY_MS = 86_400_000;
const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

const ICONS = {
  check:
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M5 12l5 5L20 7"/></svg>',
  x: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  clock:
    '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  bolt: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/></svg>',
};

class RateLimitError extends Error {}

const $ = (id) => document.getElementById(id);
const els = {
  session: $('session'),
  dec: $('dec'),
  inc: $('inc'),
  value: $('n-value'),
  dates: $('dates'),
  fire: $('fire'),
  cost: $('cost'),
  results: $('results'),
  resSub: $('res-sub'),
  timeline: $('timeline'),
  legendLast: $('legend-last'),
};

const state = {
  n: 5,
  running: false,
  token: null,
  limitedUntil: 0,
  wonIndex: null,
  // Orders a failed run could not cancel (e.g. a 429 mid-run); the next run cancels them first
  // so a leftover confirmed order does not make every later run show 0 winners.
  orphans: [],
  openBodies: new Set(),
  view: null,
};

// The server computes "today" in UTC, so the page does too; otherwise the dates could be a day off.
function utcToday() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}
const addDays = (d, n) => new Date(d.getTime() + n * DAY_MS);
const iso = (d) => d.toISOString().slice(0, 10);
const fmt = (d) =>
  d.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

function h(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// Static, trusted markup only (icons); never fed with API data.
function withIcon(node, icon, text) {
  node.insertAdjacentHTML('beforeend', icon);
  node.append(` ${text}`);
  return node;
}

async function api(method, path, body, retried = false) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  const res = await fetch(API + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 401 && !retried && path !== '/auth/login') {
    await login();
    return api(method, path, body, true);
  }
  if (res.status === 429) throw new RateLimitError('rate limited');
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { message: text };
  }
  return { status: res.status, body: json };
}

async function login() {
  const res = await api('POST', '/auth/login', { email: EMAIL, password: PASSWORD });
  if (res.status !== 200 && res.status !== 201) throw new Error(`Login failed (${res.status})`);
  state.token = res.body.accessToken;
}

// ---- Analytics ----

// Umami is only there where the server injects it, and it may be blocked or broken: measuring must
// never get in the way of the page, so nothing is awaited and every failure is ignored.
function track(name) {
  try {
    Promise.resolve(window.umami?.track(name)).catch(() => {});
  } catch {
    // Ignored for the same reason.
  }
}

// ---- Timeline ----

function dayClasses(bookings, today) {
  const classes = new Array(TIMELINE_DAYS).fill('');
  const mark = (start, end, cls) => {
    for (let t = start; t <= end; t++) {
      const i = Math.round((t - today.getTime()) / DAY_MS);
      if (i >= 0 && i < TIMELINE_DAYS) classes[i] = cls;
    }
  };
  for (const b of bookings) {
    const end = Date.parse(b.endDate);
    mark(Date.parse(b.startDate), end, 'booked');
    mark(end + DAY_MS, end + BUFFER_DAYS * DAY_MS, 'buffer');
  }
  return classes;
}

async function loadBookings(today) {
  const from = iso(today);
  const to = iso(addDays(today, TIMELINE_DAYS - 1));
  const res = await api(
    'GET',
    `/rentals?clientId=${CLIENT_ID}&status=CONFIRMED&from=${from}&to=${to}&limit=100`,
  );
  if (res.status !== 200) throw new Error(`Bookings request failed (${res.status})`);
  return res.body.data;
}

function drawTimeline(bookings) {
  const today = utcToday();
  const classes = dayClasses(bookings, today);
  const won = state.wonIndex !== null;
  for (let i = RACE_START_OFFSET; i <= RACE_END_OFFSET; i++) {
    if (!classes[i]) classes[i] = won ? 'won' : 'target';
  }
  const days = h('div', 'tl-days');
  const lane = h('div', 'tl-lane');
  classes.forEach((cls, i) => {
    const d = addDays(today, i);
    const day = h('div', i === 0 ? 'tl-day today' : 'tl-day', WEEKDAYS[d.getUTCDay()]);
    day.append(h('b', '', String(d.getUTCDate())));
    days.append(day);
    const cell = h('div', `tl-cell ${cls}`.trim());
    cell.title = fmt(d);
    lane.append(cell);
  });
  els.timeline.replaceChildren(days, lane);

  const key = els.legendLast;
  key.replaceChildren(h('i', won ? 'swatch won' : 'swatch target'));
  key.append(
    won
      ? `Won by request #${state.wonIndex} (cancelled after the run)`
      : 'Dates every request asks for',
  );
}

async function refreshTimeline() {
  drawTimeline(await loadBookings(utcToday()));
}

// ---- Controls ----

function renderControls() {
  const limited = Date.now() < state.limitedUntil;
  els.value.textContent = String(state.n);
  els.dec.disabled = state.running || state.n <= MIN_N;
  els.inc.disabled = state.running || state.n >= MAX_N;
  els.fire.disabled = state.running || limited || !state.token;
  els.fire.replaceChildren();
  if (state.running) {
    els.fire.append(h('span', 'spin'), ' Running\u2026');
  } else if (limited) {
    els.fire.append(`Wait ${Math.ceil((state.limitedUntil - Date.now()) / 1000)} s`);
  } else {
    withIcon(els.fire, ICONS.bolt, `Fire ${state.n} parallel confirms`);
  }
  els.cost.textContent =
    `Each run creates ${state.n} draft orders for the same unit and dates, then confirms them all at once. ` +
    'Afterwards it cancels every order it made.';
}

function startCooldown() {
  state.limitedUntil = Date.now() + COOLDOWN_SECONDS * 1000;
  const tick = () => {
    renderControls();
    if (Date.now() < state.limitedUntil) setTimeout(tick, 1000);
  };
  tick();
}

// ---- Results ----

function showEmpty() {
  els.resSub.textContent = '';
  els.results.replaceChildren(
    h('div', 'empty', 'No run yet. Fire the requests to see which one wins.'),
  );
}

function showRateLimit() {
  els.resSub.textContent = '';
  const alert = h('div', 'alert');
  alert.setAttribute('role', 'alert');
  alert.insertAdjacentHTML('beforeend', ICONS.clock);
  const text = h('div');
  text.append(
    h('b', '', 'Rate limit reached'),
    h(
      'span',
      '',
      `The API allows 60 requests per minute from one address, and each run uses about ${3 * state.n + 3}. Wait a minute and try again.`,
    ),
  );
  alert.append(text);
  els.results.replaceChildren(alert);
}

function showError(message) {
  els.resSub.textContent = '';
  const alert = h('div', 'alert');
  alert.setAttribute('role', 'alert');
  alert.append(h('b', '', message));
  els.results.replaceChildren(alert);
}

function chip(cls, icon, text) {
  const node = h('span', `chip ${cls}`);
  if (icon) return withIcon(node, icon, text);
  node.textContent = text;
  return node;
}

function renderRun(run) {
  const done = run.rows.filter((r) => r.status !== null);
  const ok = done.filter((r) => r.status === 200).length;
  const conflicts = done.filter((r) => r.status === 409).length;
  const errors = done.length - ok - conflicts;

  const summary = h('div', 'summary');
  if (done.length < run.rows.length) {
    const pending = h('span', 'chip');
    pending.append(h('span', 'spin'), ` ${run.rows.length - done.length} requests in flight`);
    summary.append(pending);
  } else {
    summary.append(
      chip('ok', ICONS.check, `${ok} confirmed`),
      chip('conflict', ICONS.x, `${conflicts} rejected with 409`),
      chip(errors > 0 ? 'error' : '', null, `${errors} errors`),
    );
  }

  const list = h('div', 'rows');
  for (const r of run.rows) {
    const kind =
      r.status === null
        ? 'pending'
        : r.status === 200
          ? 'ok'
          : r.status === 409
            ? 'conflict'
            : 'error';
    const row = h('div', `row ${kind}`);
    row.append(h('span', 'idx', `#${r.index}`));
    const status = h('span', 'status');
    if (r.status === null) status.append(h('span', 'spin'));
    else status.textContent = String(r.status);
    const msg = h('span', 'msg');
    if (r.status === null) msg.textContent = r.phase;
    else if (kind === 'ok') withIcon(msg, ICONS.check, 'Confirmed: the unit is reserved');
    else msg.textContent = r.message;
    if (r.body !== undefined) {
      const shown = state.openBodies.has(r.index);
      msg.append(h('br'));
      const toggle = h('button', 'toggle', shown ? 'Hide body' : 'Show body');
      toggle.type = 'button';
      toggle.setAttribute('aria-expanded', String(shown));
      toggle.addEventListener('click', () => {
        if (shown) state.openBodies.delete(r.index);
        else state.openBodies.add(r.index);
        renderRun(run);
      });
      msg.append(toggle);
    }
    row.append(status, msg, h('span', 'time', r.ms === null ? '' : `${r.ms} ms`));
    if (r.body !== undefined && state.openBodies.has(r.index)) {
      row.append(h('pre', 'body mono', JSON.stringify(r.body, null, 2)));
    }
    list.append(row);
  }

  const nodes = [summary, list];
  if (run.cleanup) {
    const p = h('p', 'cleanup');
    withIcon(p, ICONS.check, run.cleanup);
    nodes.push(p);
  } else if (run.cleaning) {
    const p = h('p', 'cleanup');
    p.append(h('span', 'spin'), ' Cleaning up the orders this run created\u2026');
    nodes.push(p);
  }
  els.resSub.textContent = run.cleanup
    ? 'Exactly one request can win; the database rejects the rest.'
    : '';
  els.results.replaceChildren(...nodes);
}

// ---- Run ----

function messageOf(body, fallback) {
  const m = body && body.message;
  return Array.isArray(m) ? m.join('; ') : typeof m === 'string' ? m : fallback;
}

// Best effort: an order that is already cancelled answers 409, which is fine here.
async function cancelOrphans() {
  const pending = state.orphans.splice(0);
  await Promise.all(
    pending.map(async (id) => {
      try {
        await api('PATCH', `/rentals/${id}/cancel`);
      } catch {
        state.orphans.push(id);
      }
    }),
  );
}

async function fire() {
  if (state.running) return;
  state.running = true;
  state.wonIndex = null;
  state.openBodies.clear();
  renderControls();

  const n = state.n;
  const today = utcToday();
  const startDate = iso(addDays(today, RACE_START_OFFSET));
  const endDate = iso(addDays(today, RACE_END_OFFSET));
  const run = {
    rows: Array.from({ length: n }, (_, i) => ({
      index: i + 1,
      status: null,
      phase: 'Creating draft\u2026',
      message: '',
      ms: null,
      body: undefined,
    })),
    cleanup: '',
    cleaning: false,
  };
  const created = [];
  renderRun(run);

  try {
    await cancelOrphans();
    // Drafts first: confirming is what the database arbitrates, so all confirms must start together.
    // One at a time: a draft holds nothing, but concurrent creates skip units another transaction is allocating.
    const drafts = [];
    for (const row of run.rows) {
      const res = await api('POST', '/rentals', {
        clientId: CLIENT_ID,
        startDate,
        endDate,
        items: [{ modelId: MODEL_ID, quantity: 1 }],
      });
      if (res.status !== 201)
        throw new Error(messageOf(res.body, `Could not create draft (${res.status})`));
      created.push(res.body.id);
      row.phase = 'PATCH /api/v1/rentals/\u2026/confirm';
      drafts.push(res.body.id);
    }
    renderRun(run);

    await Promise.all(
      drafts.map(async (id, i) => {
        const row = run.rows[i];
        const t0 = performance.now();
        try {
          const res = await api('PATCH', `/rentals/${id}/confirm`);
          row.ms = Math.round(performance.now() - t0);
          row.status = res.status;
          row.body = res.body;
          row.message = messageOf(res.body, `Unexpected status ${res.status}`);
          if (res.status === 200) state.wonIndex = row.index;
        } catch (err) {
          if (err instanceof RateLimitError) throw err;
          row.ms = Math.round(performance.now() - t0);
          row.status = 0;
          row.message = 'Network error';
        }
        renderRun(run);
      }),
    );

    run.cleaning = true;
    renderRun(run);
    let cancelled = 0;
    await Promise.all(
      created.map(async (id) => {
        const res = await api('PATCH', `/rentals/${id}/cancel`);
        if (res.status === 200) cancelled++;
      }),
    );
    run.cleaning = false;
    run.cleanup = `Cleaned up: ${cancelled} orders cancelled. The unit is free again.`;
    renderRun(run);
    await refreshTimeline();
  } catch (err) {
    state.wonIndex = null;
    // Cleanup was skipped, so remember what is still open; after a 429 nothing can be sent now.
    state.orphans.push(...created);
    if (!(err instanceof RateLimitError)) await cancelOrphans();
    if (err instanceof RateLimitError) {
      showRateLimit();
      startCooldown();
    } else {
      showError(err instanceof Error ? err.message : 'Something went wrong');
    }
  } finally {
    state.running = false;
    renderControls();
  }
}

// ---- Init ----

function setN(n) {
  state.n = Math.min(MAX_N, Math.max(MIN_N, n));
  renderControls();
}

async function init() {
  const today = utcToday();
  els.dates.textContent = `${fmt(addDays(today, RACE_START_OFFSET))} \u2192 ${fmt(addDays(today, RACE_END_OFFSET))}`;
  els.dec.addEventListener('click', () => setN(state.n - 1));
  els.inc.addEventListener('click', () => setN(state.n + 1));
  els.fire.addEventListener('click', () => {
    track('demo-fire');
    fire();
  });
  // Not data-umami-event: with it, Umami cancels a same-tab click and navigates by itself.
  for (const link of document.querySelectorAll('a[href="/api/docs"]')) {
    link.addEventListener('click', () => track('api-docs-click'));
  }
  renderControls();
  showEmpty();
  try {
    await login();
    renderControls();
    await refreshTimeline();
  } catch (err) {
    if (err instanceof RateLimitError) {
      showRateLimit();
      startCooldown();
    } else {
      els.session.textContent =
        'Automatic sign-in failed. Reload the page or try again in a minute.';
      els.session.classList.add('failed');
    }
  }
}

init();
