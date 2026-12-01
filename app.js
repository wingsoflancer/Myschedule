'use strict';

/* ============================================================
 * Constants
 * ============================================================ */
const STORAGE_KEY = 'my-schedule-v1';          // same key since v1; data is migrated in place
const UI_KEY = 'my-schedule-ui';
const HOLIDAY_KEY = 'my-schedule-holidays-v1';
const HOLIDAY_API = 'https://date.nager.at/api/v3';
const COLORS = ['#3b6fe0', '#e0533b', '#2f9e6b', '#9b51e0', '#d98a12', '#1a9bb0', '#d6457f', '#5f6b7a'];
const HOUR_PX = 52; // keep in sync with --hour in styles.css
const DOW_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DOW_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const FALLBACK_COUNTRIES = [
  ['AU', 'Australia'], ['BR', 'Brazil'], ['CA', 'Canada'], ['DE', 'Germany'], ['ES', 'Spain'],
  ['FR', 'France'], ['GB', 'United Kingdom'], ['IE', 'Ireland'], ['IT', 'Italy'], ['JP', 'Japan'],
  ['MX', 'Mexico'], ['NL', 'Netherlands'], ['NZ', 'New Zealand'], ['SG', 'Singapore'],
  ['US', 'United States'], ['ZA', 'South Africa'],
].map(([countryCode, name]) => ({ countryCode, name }));

/** The kinds of day the app recognises. Each gets its own automatic routine. */
const DAY_TYPES = {
  weekday: { label: 'Weekdays', one: 'Weekday', desc: 'Tracked work / school days' },
  weekend: { label: 'Weekends', one: 'Weekend', desc: 'Saturdays and Sundays' },
  holiday: { label: 'Holidays', one: 'Holiday', desc: 'Public holidays, your holidays and days you turn off' },
};
const TYPE_KEYS = Object.keys(DAY_TYPES);

/* ============================================================
 * Small helpers
 * ============================================================ */
function uid() { return Math.random().toString(36).slice(2, 10); }
const pad = (n) => String(n).padStart(2, '0');
function keyOf(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function parseKey(k) { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); }
function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
function startOfWeek(d) { return addDays(d, -d.getDay()); }
function isWeekendKey(k) { const day = parseKey(k).getDay(); return day === 0 || day === 6; }

function fmtLong(k) {
  return parseKey(k).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
}
function fmtShort(k) {
  return parseKey(k).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}
function toMinutes(t) { if (!t) return NaN; const [h, m] = t.split(':').map(Number); return h * 60 + m; }
function fromMinutes(m) { m = Math.max(0, Math.min(m, 23 * 60 + 59)); return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`; }
function fmtTime(t) {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  return new Date(2000, 0, 1, h, m).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}
function fmtRange(a) { return a.end ? `${fmtTime(a.start)} – ${fmtTime(a.end)}` : fmtTime(a.start); }
function fmtHours(mins) {
  const h = Math.floor(mins / 60), m = Math.round(mins % 60);
  if (!h) return `${m}m`;
  return m ? `${h}h ${m}m` : `${h}h`;
}
/** Activities without an end time (e.g. "Wake up") have no duration. */
function duration(a) { if (!a.end) return 0; const d = toMinutes(a.end) - toMinutes(a.start); return d > 0 ? d : 0; }
function totalMinutes(list) { return list.reduce((s, a) => s + duration(a), 0); }
function byStart(a, b) { return (toMinutes(a.start) || 0) - (toMinutes(b.start) || 0); }

const $ = (id) => document.getElementById(id);

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k in node && typeof v !== 'string') node[k] = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

/* ============================================================
 * Routine templates
 * ============================================================ */
const act = (start, end, title) => ({ id: uid(), start, end, title });

const TEMPLATES = {
  weekday: () => ({
    name: 'Weekday routine', color: COLORS[0],
    activities: [
      act('06:30', '', 'Wake up'),
      act('06:30', '07:15', 'Morning routine'),
      act('07:15', '07:45', 'Breakfast'),
      act('09:00', '12:30', 'Work / study'),
      act('12:30', '13:15', 'Lunch'),
      act('13:15', '17:00', 'Work / study'),
      act('18:00', '19:00', 'Exercise'),
      act('19:30', '20:15', 'Dinner'),
      act('21:30', '22:30', 'Wind down'),
      act('22:30', '', 'Sleep'),
    ],
  }),
  weekend: () => ({
    name: 'Weekend routine', color: COLORS[2],
    activities: [
      act('08:00', '', 'Wake up'),
      act('08:30', '09:30', 'Breakfast'),
      act('10:00', '12:00', 'Chores & errands'),
      act('12:30', '13:30', 'Lunch'),
      act('14:00', '18:00', 'Free time'),
      act('19:00', '20:00', 'Dinner'),
      act('23:00', '', 'Sleep'),
    ],
  }),
  holiday: () => ({
    name: 'Holiday routine', color: COLORS[4],
    activities: [
      act('09:00', '', 'Wake up'),
      act('09:30', '10:30', 'Slow breakfast'),
      act('11:00', '13:00', 'Family & friends'),
      act('13:00', '14:00', 'Lunch'),
      act('14:00', '18:30', 'Relax / outing'),
      act('19:00', '20:30', 'Dinner'),
      act('23:30', '', 'Sleep'),
    ],
  }),
  blank: () => ({ name: '', color: COLORS[3], activities: [act('09:00', '10:00', '')] }),
};

function newRoutine(partial = {}) {
  return { id: uid(), name: 'Routine', color: COLORS[0], activities: [], ...partial };
}

/* ============================================================
 * State & persistence
 * ============================================================ */
function guessCountry() {
  try { return new Intl.Locale(navigator.language || 'en-US').maximize().region || 'US'; }
  catch { return 'US'; }
}

function freshState() {
  return {
    version: 4,
    routines: [],                                   // [{ id, name, color, activities: [{id,start,end,title}] }]
    assign: { weekday: '', weekend: '', holiday: '' }, // routine id per day type
    assignDow: { weekday: {}, weekend: {} },        // optional per-weekday variations: { weekday: { 1: id } }
    dayRoutine: {},      // { 'YYYY-MM-DD': routineId | '' } — routine changed by hand for one day ('' = none)
    added: {},           // { 'YYYY-MM-DD': [routineId] } — extra routines added by hand
    skips: {},           // { 'YYYY-MM-DD': [routineId | 'routineId:activityId'] }
    manual: {},          // { 'YYYY-MM-DD': [{id,start,end,title,color}] } — entries typed in by hand
    overrides: {},       // { 'YYYY-MM-DD': true|false } — manual tracked / not tracked
    customHolidays: {},  // { 'YYYY-MM-DD': 'Name' }
    removedHolidays: {}, // { 'YYYY-MM-DD': true } — built-in holidays the user turned off
    excludeWeekends: true,
    country: guessCountry(),
    region: '',
    includeOptional: false, // count "optional" holidays (e.g. India's restricted holidays) as days off
  };
}

/** Upgrade older saved data (v1 single schedule, v2 schedules+events, v3 rule-based routines). */
function migrate(data) {
  if (data.version === 4) return { ...freshState(), ...data };
  const s = { ...freshState() };
  for (const k of ['overrides', 'customHolidays', 'removedHolidays', 'excludeWeekends', 'country', 'region', 'skips', 'added']) {
    if (k in data) s[k] = data[k];
  }

  let old = []; // routine-like objects with an optional appliesTo
  if (!data.version) {
    s.country = data.autoHolidays === false ? '' : 'US';
    old = [{ id: uid(), name: 'My routine', color: COLORS[0], appliesTo: 'tracked',
      activities: (data.defaultBlocks || []).map((b) => act(b.start, b.end, b.title || 'Activity')) }];
  } else if (data.version === 2) {
    old = (data.schedules || []).map((sc) => ({
      id: sc.id, name: sc.name, color: sc.color, appliesTo: sc.onlyTracked === false ? 'any' : 'tracked',
      activities: sc.blocks.map((b) => ({ id: b.id, start: b.start, end: b.end, title: b.title || sc.name })),
    }));
  } else {
    old = data.routines || [];
  }

  s.routines = old.map((r) => ({ id: r.id, name: r.name, color: r.color, activities: r.activities }));
  const work = old.find((r) => r.appliesTo !== 'off');
  const off = old.find((r) => r.appliesTo === 'off');
  s.assign = { weekday: work?.id || '', weekend: off?.id || '', holiday: off?.id || '' };

  // Bring back day-specific entries from v2 (or kept aside by v3) as manual entries.
  const events = data.events || data.legacyEvents || {};
  for (const [k, list] of Object.entries(events)) s.manual[k] = list.map((e) => ({ ...e }));
  return s;
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return migrate(JSON.parse(raw));
  } catch (e) { console.warn('Could not load saved data', e); }
  const s = freshState();
  for (const t of TYPE_KEYS) {
    const r = newRoutine(TEMPLATES[t]());
    s.routines.push(r);
    s.assign[t] = r.id;
  }
  return s;
}

function save() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
  catch (e) { console.warn('Could not save', e); }
}

function loadUiPrefs() {
  try { return JSON.parse(localStorage.getItem(UI_KEY)) || {}; } catch { return {}; }
}
function saveUiPrefs() {
  try {
    localStorage.setItem(UI_KEY, JSON.stringify({ view: ui.view, screen: ui.screen, showWeekends: ui.showWeekends }));
  } catch { /* ignore */ }
}

let state = loadState();
const prefs = loadUiPrefs();
const ui = {
  screen: prefs.screen === 'routines' ? 'routines' : 'calendar',
  view: prefs.view === 'week' ? 'week' : 'month',
  cursor: new Date(),
  selected: keyOf(new Date()),
  highlight: null,
  mode: 'select',
  showWeekends: !!prefs.showWeekends,
  weekScroll: null,
};

function commit() { save(); render(); }

/* ============================================================
 * Holidays: fetched per country/year from the Nager.Date API,
 * cached in localStorage. US rules are built in as an offline fallback.
 * ============================================================ */
let holidayStore = (() => {
  try { const raw = localStorage.getItem(HOLIDAY_KEY); if (raw) return JSON.parse(raw); } catch { /* ignore */ }
  return { countries: null, data: {} };
})();
const holidayFetching = new Set();
const holidayFailed = new Set();
const holidayMemo = new Map();

function saveHolidayStore() {
  try { localStorage.setItem(HOLIDAY_KEY, JSON.stringify(holidayStore)); } catch { /* ignore */ }
}

async function fetchJSON(url) {
  const r = await fetch(url);
  if (r.status === 204 || r.status === 404) return [];
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

function loadCountries() {
  if (holidayStore.countries) return;
  fetchJSON(`${HOLIDAY_API}/AvailableCountries`)
    .then((list) => {
      holidayStore.countries = list.sort((a, b) => a.name.localeCompare(b.name));
      saveHolidayStore();
      renderCountrySelect();
    })
    .catch(() => { /* keep the fallback list */ });
}

function ensureHolidays(country, year) {
  const key = `${country}-${year}`;
  if (!country || holidayStore.data[key] || holidayFetching.has(key) || holidayFailed.has(key)) return;
  holidayFetching.add(key);
  fetchJSON(`${HOLIDAY_API}/PublicHolidays/${year}/${country}`)
    .then((list) => {
      holidayStore.data[key] = list.map((h) => ({
        date: h.date, name: h.name, localName: h.localName,
        global: h.global, counties: h.counties || [], types: h.types || ['Public'],
      }));
      saveHolidayStore();
      holidayMemo.clear();
    })
    .catch(() => holidayFailed.add(key))
    .finally(() => { holidayFetching.delete(key); render(); });
}

/* --- date-holidays library (vendor/), works offline for ~200 countries --- */
const HolidaysLib = (() => { const H = window.Holidays; return (H && H.default) || H || null; })();
let libCountryNames = null;
function libCountries() {
  if (libCountryNames) return libCountryNames;
  try { libCountryNames = HolidaysLib ? new HolidaysLib().getCountries('en') || {} : {}; }
  catch (e) { console.warn('Holiday library unavailable', e); libCountryNames = {}; }
  return libCountryNames;
}
const libHas = (c) => !!c && !!libCountries()[c];
/** Older saved regions look like 'GB-ENG'; the library wants just 'ENG'. */
const libRegion = (r) => (r && r.includes('-') ? r.split('-').slice(1).join('-') : r || '');

const libRawCache = new Map();
/** All of the library's holidays for a country/region/year (cached). */
function libRaw(country, region, year) {
  const key = `${country}|${region}|${year}`;
  if (libRawCache.has(key)) return libRawCache.get(key);
  let list = [];
  try {
    const hd = new HolidaysLib();
    const reg = libRegion(region);
    if (!(reg && hd.init(country, reg))) hd.init(country);
    list = hd.getHolidays(year, 'en') || [];
  } catch (e) { console.warn('Holiday library failed for', country, e); }
  libRawCache.set(key, list);
  return list;
}

function libHolidayMap(country, region, year) {
  const map = {};
  for (const h of libRaw(country, region, year)) {
    const counts = h.type === 'public' || h.type === 'bank' || (state.includeOptional && h.type === 'optional');
    if (!counts) continue;
    // Multi-day holidays (e.g. Lunar New Year) cover every day they span.
    const first = parseKey(h.date.slice(0, 10));
    const days = Math.max(1, Math.min(14, Math.round((new Date(h.end) - new Date(h.start)) / 86400000)));
    for (let i = 0; i < days; i++) {
      const k = keyOf(addDays(first, i));
      if (!k.startsWith(`${year}-`)) continue;
      if (map[k] && map[k].split(' / ').includes(h.name)) continue;
      map[k] = map[k] ? `${map[k]} / ${h.name}` : h.name;
    }
  }
  return map;
}

/** { 'YYYY-MM-DD': 'Holiday name' } for the chosen country/region. */
function holidayMap(year) {
  const { country, region } = state;
  if (!country) return {};
  const memoKey = `${country}|${region}|${state.includeOptional}|${year}`;
  if (holidayMemo.has(memoKey)) return holidayMemo.get(memoKey);

  let map;
  if (libHas(country)) {
    map = libHolidayMap(country, region, year);
  } else {
    // Not in the library: fall back to the online Nager.Date service.
    const raw = holidayStore.data[`${country}-${year}`];
    if (!raw) {
      ensureHolidays(country, year);
      return country === 'US' ? usHolidays(year) : {};
    }
    map = {};
    for (const h of raw) {
      if (!h.types.some((t) => t === 'Public' || t === 'Bank')) continue;
      if (!h.global && !(region && h.counties.includes(region))) continue;
      map[h.date] = map[h.date] ? `${map[h.date]} / ${h.name}` : h.name;
    }
  }
  holidayMemo.set(memoKey, map);
  return map;
}

const regionCache = new Map();
/** States / regions for a country: [{ code, name }]. */
function regionsFor(country) {
  if (!country) return [];
  if (libHas(country)) {
    if (!regionCache.has(country)) {
      let list = [];
      try {
        list = Object.entries(new HolidaysLib().getStates(country, 'en') || {})
          .map(([code, name]) => ({ code, name }))
          .sort((a, b) => a.name.localeCompare(b.name));
      } catch { /* no regions */ }
      regionCache.set(country, list);
    }
    return regionCache.get(country);
  }
  const set = new Set();
  for (const [key, list] of Object.entries(holidayStore.data)) {
    if (!key.startsWith(`${country}-`)) continue;
    for (const h of list) for (const c of h.counties) set.add(c);
  }
  return [...set].sort().map((c) => ({ code: c, name: c.includes('-') ? c.split('-').slice(1).join('-') : c }));
}

/** Does the chosen country have "optional" holidays this year (e.g. India's restricted holidays)? */
function hasOptionalHolidays(year) {
  return libHas(state.country) && libRaw(state.country, state.region, year).some((h) => h.type === 'optional');
}

// --- Built-in US federal holidays (observed dates) ---
function nthWeekday(year, month, weekday, n) {
  const first = new Date(year, month, 1);
  return new Date(year, month, 1 + ((weekday - first.getDay() + 7) % 7) + (n - 1) * 7);
}
function lastWeekday(year, month, weekday) {
  const last = new Date(year, month + 1, 0);
  return new Date(year, month, last.getDate() - ((last.getDay() - weekday + 7) % 7));
}
function observedDate(date) {
  const d = new Date(date);
  if (d.getDay() === 6) d.setDate(d.getDate() - 1);
  else if (d.getDay() === 0) d.setDate(d.getDate() + 1);
  return d;
}
const usCache = {};
function usHolidays(year) {
  if (usCache[year]) return usCache[year];
  const map = {};
  const add = (date, name) => { if (date.getFullYear() === year) map[keyOf(date)] = name; };
  const fixed = (y, month, day, name) => {
    const actual = new Date(y, month, day);
    const obs = observedDate(actual);
    add(obs, obs.getTime() === actual.getTime() ? name : `${name} (observed)`);
  };
  fixed(year, 0, 1, "New Year's Day");
  fixed(year + 1, 0, 1, "New Year's Day");
  add(nthWeekday(year, 0, 1, 3), 'Martin Luther King Jr. Day');
  add(nthWeekday(year, 1, 1, 3), "Presidents' Day");
  add(lastWeekday(year, 4, 1), 'Memorial Day');
  fixed(year, 5, 19, 'Juneteenth');
  fixed(year, 6, 4, 'Independence Day');
  add(nthWeekday(year, 8, 1, 1), 'Labor Day');
  add(nthWeekday(year, 9, 1, 2), 'Columbus Day');
  fixed(year, 10, 11, 'Veterans Day');
  add(nthWeekday(year, 10, 4, 4), 'Thanksgiving Day');
  fixed(year, 11, 25, 'Christmas Day');
  return (usCache[year] = map);
}

/* ============================================================
 * Day classification & which routine runs
 * ============================================================ */
/** Returns { name, kind: 'custom'|'auto' } or null. */
function holidayOf(k) {
  if (k in state.customHolidays) return { name: state.customHolidays[k] || 'Holiday', kind: 'custom' };
  const auto = holidayMap(parseKey(k).getFullYear())[k];
  if (auto && !state.removedHolidays[k]) return { name: auto, kind: 'auto' };
  return null;
}
function isWeekendOff(k) { return state.excludeWeekends && isWeekendKey(k); }
function isDefaultTracked(k) { return !isWeekendOff(k) && !holidayOf(k); }
function isTracked(k) { return k in state.overrides ? state.overrides[k] : isDefaultTracked(k); }

/** 'weekday' | 'weekend' | 'holiday' */
function dayType(k) {
  if (isTracked(k)) return 'weekday';
  if (holidayOf(k)) return 'holiday';
  if (isWeekendKey(k)) return 'weekend';
  return 'holiday'; // a weekday you turned off counts as a day off
}

/** Weekdays that belong to a type (for per-weekday variations). */
function dowsForType(t) {
  if (t === 'weekend') return [6, 0];
  if (t === 'weekday') return state.excludeWeekends ? [1, 2, 3, 4, 5] : [1, 2, 3, 4, 5, 6, 0];
  return [];
}

const routineById = (id) => state.routines.find((r) => r.id === id) || null;

/** The routine the app picks for day k on its own, and why. */
function autoRoutine(k) {
  const t = dayType(k);
  const dow = parseKey(k).getDay();
  const variant = state.assignDow[t]?.[dow];
  const id = variant || state.assign[t];
  return { id: routineById(id) ? id : '', type: t, variant: !!variant };
}

/** The main routine for day k: a by-hand choice wins over the automatic one. */
function mainRoutineId(k) {
  return k in state.dayRoutine ? state.dayRoutine[k] : autoRoutine(k).id;
}

const skipsOf = (k) => state.skips[k] || [];
const addedOf = (k) => state.added[k] || [];

/** Routines running on day k: [{ routine, how: 'auto'|'changed'|'added' }]. */
function routinesOn(k) {
  const skipped = skipsOf(k);
  const out = [];
  const mainId = mainRoutineId(k);
  const main = routineById(mainId);
  if (main && !skipped.includes(main.id)) out.push({ routine: main, how: k in state.dayRoutine ? 'changed' : 'auto' });
  for (const id of addedOf(k)) {
    const r = routineById(id);
    if (r && id !== mainId && !skipped.includes(id)) out.push({ routine: r, how: 'added' });
  }
  return out;
}

/** Everything on the calendar for day k: routine activities + manual entries. */
function itemsFor(k) {
  const skipped = skipsOf(k);
  const items = [];
  for (const { routine: r } of routinesOn(k)) {
    for (const a of r.activities) {
      if (skipped.includes(`${r.id}:${a.id}`)) continue;
      items.push({
        kind: 'routine', id: `${r.id}:${a.id}`, routineId: r.id,
        start: a.start, end: a.end, title: a.title || 'Activity', source: r.name, color: r.color,
      });
    }
  }
  for (const e of state.manual[k] || []) {
    items.push({ kind: 'manual', id: e.id, start: e.start, end: e.end, title: e.title || 'Entry', source: 'Manual entry', color: e.color });
  }
  return items.sort(byStart);
}

/** Things skipped on day k, for the "restore" list. */
function skippedOn(k) {
  const out = [];
  for (const entry of skipsOf(k)) {
    const [rid, aid] = entry.split(':');
    const r = routineById(rid);
    if (!r) continue;
    if (!aid) out.push({ entry, label: r.name });
    else {
      const a = r.activities.find((x) => x.id === aid);
      if (a) out.push({ entry, label: `${a.title} (${r.name})` });
    }
  }
  return out;
}

/** Where a routine is used automatically, e.g. ['Weekdays', 'Holidays', 'Fridays']. */
function routineUsage(id) {
  const out = [];
  for (const t of TYPE_KEYS) if (state.assign[t] === id) out.push(DAY_TYPES[t].label);
  for (const t of Object.keys(state.assignDow)) {
    for (const [dow, rid] of Object.entries(state.assignDow[t])) {
      if (rid === id) out.push(`${DOW_LONG[dow]}s`);
    }
  }
  return [...new Set(out)];
}

/* ============================================================
 * Actions
 * ============================================================ */
function toggleTracking(k) {
  const next = !isTracked(k);
  if (next === isDefaultTracked(k)) delete state.overrides[k];
  else state.overrides[k] = next;
}

function toggleHoliday(k, name) {
  const h = holidayOf(k);
  const typed = (name || '').trim();
  if (h?.kind === 'custom') delete state.customHolidays[k];
  else if (h?.kind === 'auto') state.removedHolidays[k] = true;
  else if (state.removedHolidays[k] && !typed) delete state.removedHolidays[k];
  else state.customHolidays[k] = typed || 'Holiday';
  delete state.overrides[k]; // let the holiday status decide tracking again
}

function listAdd(map, k, v) { map[k] = [...new Set([...(map[k] || []), v])]; }
function listRemove(map, k, v) {
  map[k] = (map[k] || []).filter((x) => x !== v);
  if (!map[k].length) delete map[k];
}

function setDayRoutine(k, id) {
  if (id === autoRoutine(k).id) delete state.dayRoutine[k];
  else state.dayRoutine[k] = id;
  listRemove(state.skips, k, id);
}

function removeManual(k, id) {
  state.manual[k] = (state.manual[k] || []).filter((e) => e.id !== id);
  if (!state.manual[k].length) delete state.manual[k];
}

function deleteRoutine(id) {
  state.routines = state.routines.filter((r) => r.id !== id);
  for (const t of TYPE_KEYS) if (state.assign[t] === id) state.assign[t] = '';
  for (const t of Object.keys(state.assignDow)) {
    for (const [dow, rid] of Object.entries(state.assignDow[t])) if (rid === id) delete state.assignDow[t][dow];
  }
  for (const [k, rid] of Object.entries(state.dayRoutine)) if (rid === id) delete state.dayRoutine[k];
  for (const map of [state.skips, state.added]) {
    for (const k of Object.keys(map)) {
      map[k] = map[k].filter((x) => x.split(':')[0] !== id);
      if (!map[k].length) delete map[k];
    }
  }
}

function duplicateRoutine(id) {
  const r = routineById(id);
  if (!r) return;
  state.routines.push({
    id: uid(), name: `${r.name} (copy)`, color: r.color,
    activities: r.activities.map((a) => ({ ...a, id: uid() })),
  });
}

function selectDay(k) {
  ui.selected = k;
  ui.highlight = null;
  const d = parseKey(k);
  if (ui.view === 'month' && (d.getMonth() !== ui.cursor.getMonth() || d.getFullYear() !== ui.cursor.getFullYear())) {
    ui.cursor = d;
  }
}

function onDayClick(k) {
  if (ui.mode === 'track') toggleTracking(k);
  else if (ui.mode === 'holiday') toggleHoliday(k);
  selectDay(k);
  commit();
}

function openItem(k, item) {
  if (item.kind === 'manual') { openEntryDialog(k, item.id); return; }
  selectDay(k);
  ui.highlight = item.id;
  render();
}

function showScreen(screen) {
  ui.screen = screen;
  saveUiPrefs();
  render();
  window.scrollTo(0, 0);
}

function goToDay(k) {
  ui.cursor = parseKey(k);
  selectDay(k);
  showScreen('calendar');
}

/* ============================================================
 * Rendering
 * ============================================================ */
function render() {
  $('calendarScreen').hidden = ui.screen !== 'calendar';
  $('routinesScreen').hidden = ui.screen !== 'routines';
  document.querySelectorAll('.screen-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.screen === ui.screen));

  if (ui.screen === 'calendar') {
    renderToolbar();
    renderCalendar();
    renderStats();
    renderDayPanel();
    renderAssignSummary();
    renderOffList();
    $('optWeekends').checked = state.excludeWeekends;
    $('showWeekends').checked = ui.showWeekends;
  } else {
    renderTypeCards();
    renderLibrary();
    renderUpcoming();
  }
  renderCountrySelect();
  renderHolidayStatus();
}

function visibleKeys() {
  if (ui.view === 'week') {
    const s = startOfWeek(ui.cursor);
    return Array.from({ length: 7 }, (_, i) => keyOf(addDays(s, i)));
  }
  const y = ui.cursor.getFullYear(), m = ui.cursor.getMonth();
  return Array.from({ length: new Date(y, m + 1, 0).getDate() }, (_, i) => keyOf(new Date(y, m, i + 1)));
}

function renderToolbar() {
  let label;
  if (ui.view === 'month') {
    label = ui.cursor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  } else {
    const s = startOfWeek(ui.cursor), e = addDays(s, 6);
    const sameYear = s.getFullYear() === e.getFullYear();
    const a = s.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: sameYear ? undefined : 'numeric' });
    const b = e.toLocaleDateString(undefined, { month: s.getMonth() === e.getMonth() ? undefined : 'short', day: 'numeric', year: 'numeric' });
    label = `${a} – ${b}`;
  }
  $('rangeLabel').textContent = label;
  document.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === ui.view));
}

function renderCalendar() {
  const host = $('calendarView');
  host.replaceChildren(ui.view === 'week' ? renderWeek() : renderMonth());
  if (ui.view === 'week') {
    const body = host.querySelector('.wk-body');
    if (ui.weekScroll == null) {
      // Start at the earliest activity this week (or 7 AM), with a little headroom.
      const starts = visibleKeys().flatMap((k) => itemsFor(k).map((it) => toMinutes(it.start) || 0));
      const first = starts.length ? Math.min(...starts) : 7 * 60;
      body.scrollTop = Math.max(0, (first - 30) / 60) * HOUR_PX;
    } else body.scrollTop = ui.weekScroll;
    body.addEventListener('scroll', () => { ui.weekScroll = body.scrollTop; });
  }
}

function dayTag(k) {
  const hol = holidayOf(k);
  if (hol) return hol.name;
  if (!isTracked(k) && !isWeekendOff(k)) return 'Day off';
  return '';
}

function dayClasses(k) {
  const tracked = isTracked(k);
  return [
    tracked ? 'tracked' : 'untracked',
    !tracked && isWeekendOff(k) && 'weekend',
    !tracked && holidayOf(k) && 'holiday',
    k === keyOf(new Date()) && 'today',
    k === ui.selected && 'selected',
  ].filter(Boolean);
}

// ---------- Month view ----------
function renderMonth() {
  const y = ui.cursor.getFullYear(), m = ui.cursor.getMonth();
  const first = new Date(y, m, 1);
  const start = addDays(first, -first.getDay());
  const weeks = Math.ceil((first.getDay() + new Date(y, m + 1, 0).getDate()) / 7);
  const MAX = 3;

  const cells = [];
  for (let i = 0; i < weeks * 7; i++) {
    const d = addDays(start, i);
    const k = keyOf(d);
    const tag = dayTag(k);
    const skipped = skipsOf(k);
    const chipClick = (fn) => (e) => { if (ui.mode !== 'select') return; e.stopPropagation(); fn(); };

    const chips = [
      ...routinesOn(k).map(({ routine: r, how }) => {
        const acts = r.activities.filter((a) => !skipped.includes(`${r.id}:${a.id}`));
        const first = [...acts].sort(byStart)[0];
        return el('button', {
          type: 'button', class: 'chip routine',
          title: `${r.name}${how !== 'auto' ? ' (set by hand)' : ''}${first ? ` · from ${fmtTime(first.start)}` : ''}\n`
            + `${acts.length} activities · ${fmtHours(totalMinutes(acts))}`,
          onclick: chipClick(() => { selectDay(k); render(); }),
        },
          el('i', { class: 'dot', style: `background:${r.color}` }),
          el('span', { class: 'ttl' }, how !== 'auto' ? `${r.name} ✎` : r.name),
        );
      }),
      ...(state.manual[k] || []).slice().sort(byStart).map((e) => el('button', {
        type: 'button', class: 'chip manual', title: `${fmtRange(e)} · ${e.title}\nManual entry`,
        onclick: chipClick(() => openEntryDialog(k, e.id)),
      },
        el('i', { class: 'dot', style: `background:${e.color}` }),
        el('span', { class: 't' }, fmtTime(e.start)),
        el('span', { class: 'ttl' }, e.title || 'Entry'),
      )),
    ];
    const shown = chips.length > MAX ? chips.slice(0, MAX - 1) : chips;

    cells.push(el('div', {
      class: ['mcell', ...dayClasses(k), d.getMonth() !== m && 'other'].filter(Boolean).join(' '),
      role: 'button', tabindex: '0', 'aria-label': fmtLong(k),
      onclick: () => onDayClick(k),
      onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onDayClick(k); } },
    },
      el('div', { class: 'mcell-head' },
        el('span', { class: 'num' }, d.getDate()),
        tag ? el('span', { class: 'tag', title: tag }, tag) : null,
        state.overrides[k] === true ? el('span', { class: 'tracked-flag', title: 'Tracked manually' }, '✓') : null,
      ),
      shown,
      chips.length > shown.length ? el('button', {
        type: 'button', class: 'more', onclick: chipClick(() => { selectDay(k); render(); }),
      }, `+${chips.length - shown.length} more`) : null,
    ));
  }

  return el('div', { class: 'month' },
    el('div', { class: 'month-dows' }, DOW_SHORT.map((d) => el('span', {}, d))),
    el('div', { class: 'month-grid' }, cells),
  );
}

// ---------- Week view ----------
/** Side-by-side columns for overlapping items. */
function layoutItems(items) {
  const evs = items.map((it) => {
    const s = toMinutes(it.start) || 0;
    return { it, s, e: Math.max(toMinutes(it.end), s + 20) };
  }).sort((a, b) => a.s - b.s || b.e - a.e);

  const out = [];
  let cluster = [], colEnds = [], clusterEnd = -1;
  const flush = () => { cluster.forEach((c) => { c.cols = colEnds.length; }); out.push(...cluster); cluster = []; colEnds = []; };
  for (const ev of evs) {
    if (cluster.length && ev.s >= clusterEnd) { flush(); clusterEnd = -1; }
    let col = colEnds.findIndex((end) => end <= ev.s);
    if (col === -1) { col = colEnds.length; colEnds.push(ev.e); } else colEnds[col] = ev.e;
    ev.col = col;
    cluster.push(ev);
    clusterEnd = Math.max(clusterEnd, ev.e);
  }
  flush();
  return out;
}

function onSlotClick(k, e) {
  if (ui.mode !== 'select') { onDayClick(k); return; }
  const rect = e.currentTarget.getBoundingClientRect();
  const mins = Math.floor(((e.clientY - rect.top) / HOUR_PX) * 2) * 30;
  selectDay(k);
  render();
  openEntryDialog(k, null, { start: fromMinutes(mins), end: fromMinutes(mins + 60) });
}

function renderWeek() {
  const start = startOfWeek(ui.cursor);
  const keys = Array.from({ length: 7 }, (_, i) => keyOf(addDays(start, i)));
  const todayKey = keyOf(new Date());

  const head = el('div', { class: 'wk-head' },
    el('div'),
    keys.map((k) => {
      const d = parseKey(k);
      const tag = dayTag(k) || (isWeekendOff(k) && !isTracked(k) ? 'Weekend' : '');
      return el('div', {
        class: ['wk-dayhead', ...dayClasses(k)].join(' '),
        role: 'button', tabindex: '0', title: fmtLong(k),
        onclick: () => onDayClick(k),
        onkeydown: (e) => { if (e.key === 'Enter') onDayClick(k); },
      },
        el('span', { class: 'dow' }, DOW_SHORT[d.getDay()]),
        el('span', { class: 'num' }, d.getDate()),
        el('span', { class: 'tag' }, tag),
      );
    }),
  );

  const gutter = el('div', { class: 'wk-gutter' },
    Array.from({ length: 23 }, (_, i) => el('span', { style: `top:${(i + 1) * HOUR_PX}px` }, fmtTime(`${pad(i + 1)}:00`))));

  const cols = keys.map((k) => {
    const all = itemsFor(k);
    const click = (it) => (ev) => { if (ui.mode !== 'select') return; ev.stopPropagation(); openItem(k, it); };

    const blocks = layoutItems(all.filter((it) => duration(it))).map(({ it, s, e, col, cols: n }) => el('button', {
      type: 'button',
      class: `wk-ev ${it.kind === 'manual' ? 'manual' : ''}`,
      style: `top:${(s / 60) * HOUR_PX}px;height:${((e - s) / 60) * HOUR_PX - 2}px;`
        + `left:calc(${(col / n) * 100}% + 2px);width:calc(${100 / n}% - 4px);background-color:${it.color}`,
      title: `${it.title}\n${fmtRange(it)}\n${it.source}`,
      onclick: click(it),
    },
      el('b', {}, it.title),
      el('span', {}, fmtRange(it)),
    ));

    // Moments without an end time ("Wake up") are small markers that sit on top of blocks.
    const markers = all.filter((it) => !duration(it)).map((it) => el('button', {
      type: 'button',
      class: 'wk-mark',
      style: `top:${((toMinutes(it.start) || 0) / 60) * HOUR_PX}px;--c:${it.color}`,
      title: `${it.title} · ${fmtTime(it.start)}\n${it.source}`,
      onclick: click(it),
    }, el('b', {}, it.title), ` ${fmtTime(it.start)}`));

    let nowLine = null;
    if (k === todayKey) {
      const now = new Date();
      nowLine = el('div', { class: 'now-line', style: `top:${((now.getHours() * 60 + now.getMinutes()) / 60) * HOUR_PX}px` });
    }
    const tracked = isTracked(k);
    return el('div', {
      class: ['wk-col', tracked ? 'tracked' : 'untracked', !tracked && isWeekendOff(k) && 'weekend', !tracked && holidayOf(k) && 'holiday']
        .filter(Boolean).join(' '),
      title: ui.mode === 'select' ? 'Click to add an entry' : null,
      onclick: (e) => onSlotClick(k, e),
    }, blocks, markers, nowLine);
  });

  return el('div', { class: 'week' },
    el('div', { class: 'wk-body' },
      el('div', { class: 'week-inner' }, head, el('div', { class: 'wk-grid' }, gutter, cols)),
    ),
  );
}

// ---------- Stats ----------
function renderStats() {
  const keys = visibleKeys();
  const tracked = keys.filter(isTracked);
  const mins = keys.reduce((s, k) => s + totalMinutes(itemsFor(k)), 0);
  const scope = ui.view === 'week' ? 'this week' : 'this month';
  $('stats').replaceChildren(
    el('div', { class: 'stat' }, el('b', {}, tracked.length), el('span', {}, `Tracked days ${scope}`)),
    el('div', { class: 'stat' }, el('b', {}, keys.length - tracked.length), el('span', {}, `Days off ${scope}`)),
    el('div', { class: 'stat' }, el('b', {}, fmtHours(mins)), el('span', {}, `Planned ${scope}`)),
  );
}

// ---------- Selected day ----------
function routineOptions(selectedId, { none = 'No routine', exclude = [] } = {}) {
  return [
    el('option', { value: '' }, none),
    ...state.routines.filter((r) => !exclude.includes(r.id))
      .map((r) => el('option', { value: r.id, selected: r.id === selectedId }, r.name)),
  ];
}

function renderDayPanel() {
  const k = ui.selected;
  const tracked = isTracked(k);
  const hol = holidayOf(k);
  const type = dayType(k);
  const auto = autoRoutine(k);
  const mainId = mainRoutineId(k);
  const changed = k in state.dayRoutine;
  const running = routinesOn(k);
  const added = running.filter((x) => x.how === 'added');
  const items = itemsFor(k);
  const skipped = skippedOn(k);
  const mainSkipped = mainId && skipsOf(k).includes(mainId);

  const nameInput = el('input', { type: 'text', placeholder: 'Holiday name (optional)', 'aria-label': 'Holiday name' });

  const mainSelect = el('select', {
    'aria-label': 'Routine for this day',
    onchange: (e) => { setDayRoutine(k, e.target.value); commit(); },
  }, routineOptions(mainId));
  mainSelect.value = mainId;

  const addSelect = el('select', { 'aria-label': 'Add another routine' },
    routineOptions('', { none: 'Add another routine…', exclude: [mainId, ...added.map((x) => x.routine.id)] }));

  const autoName = routineById(auto.id)?.name;
  const autoText = auto.id
    ? `Automatic for ${auto.variant ? `${DOW_LONG[parseKey(k).getDay()]}s` : DAY_TYPES[type].label.toLowerCase()}: ${autoName}`
    : `No automatic routine for ${DAY_TYPES[type].label.toLowerCase()}`;

  const activityList = items.length
    ? el('ul', { class: 'items' }, items.map((it) => el('li', { class: `item ${ui.highlight === it.id ? 'highlight' : ''}` },
      el('span', { class: 'bar', style: `background:${it.color}` }),
      el('div', { class: 'body' },
        el('div', { class: 'title' }, it.title),
        el('div', { class: 'meta' }, [fmtRange(it), duration(it) ? fmtHours(duration(it)) : null, it.source].filter(Boolean).join(' · ')),
      ),
      it.kind === 'manual'
        ? el('span', { class: 'acts', style: 'align-self:center;display:flex;gap:10px' },
          el('button', { type: 'button', class: 'link', onclick: () => openEntryDialog(k, it.id) }, 'Edit'),
          el('button', {
            type: 'button', class: 'link danger',
            onclick: () => undoable(`Deleted “${it.title}”`, () => removeManual(k, it.id)),
          }, 'Delete'))
        : el('button', {
          type: 'button', class: 'link', style: 'align-self:center',
          onclick: () => undoable(`Skipped “${it.title}” on ${fmtShort(k)}`, () => listAdd(state.skips, k, it.id)),
        }, 'Skip today'),
    )))
    : el('div', { class: 'empty' }, 'Nothing planned.');

  $('dayPanel').replaceChildren(el('div', {},
    el('h3', {}, fmtLong(k)),
    el('div', { class: 'badges' },
      el('span', { class: 'badge type' }, DAY_TYPES[type].one),
      hol && el('span', { class: 'badge hol' }, hol.name),
      !tracked && !hol && !isWeekendKey(k) && el('span', { class: 'badge off' }, 'Turned off'),
    ),
    el('div', { class: 'day-actions' },
      el('button', { class: 'btn small', onclick: () => { toggleTracking(k); commit(); } },
        tracked ? "Don't track this day" : 'Track this day'),
      hol
        ? el('button', { class: 'btn ghost small', onclick: () => { toggleHoliday(k); commit(); } }, 'Remove holiday')
        : el('button', { class: 'btn ghost small', onclick: () => { toggleHoliday(k, nameInput.value); commit(); } }, 'Mark as holiday'),
    ),
    !hol ? el('div', { class: 'inline-row' }, nameInput) : null,
    hol?.kind === 'custom' ? el('div', { class: 'inline-row' }, el('input', {
      type: 'text', value: hol.name, 'aria-label': 'Rename holiday',
      onchange: (e) => { state.customHolidays[k] = e.target.value.trim() || 'Holiday'; commit(); },
    })) : null,

    el('div', { class: 'section-label' }, 'Routine'),
    el('div', { class: 'routine-pick' },
      mainSelect,
      mainId && !mainSkipped ? el('button', { type: 'button', class: 'btn ghost small', onclick: () => openRoutineDialog(mainId) }, 'Edit') : null,
    ),
    el('p', { class: 'pick-note' },
      el('span', {}, changed ? `Changed by hand · ${autoText}` : autoText),
      changed ? el('button', { type: 'button', class: 'link', onclick: () => { delete state.dayRoutine[k]; commit(); } }, 'Use automatic') : null,
      !auto.id ? el('button', { type: 'button', class: 'link', onclick: () => showScreen('routines') }, 'Set one up') : null,
    ),
    added.length ? el('div', { class: 'routine-rows' }, added.map(({ routine: r }) => el('div', { class: 'routine-row' },
      el('i', { class: 'dot', style: `background:${r.color}` }),
      el('span', { class: 'name' }, r.name, el('span', { class: 'note' }, 'added for this day')),
      el('span', { class: 'acts' },
        el('button', { type: 'button', class: 'link', onclick: () => { listRemove(state.added, k, r.id); commit(); } }, 'Remove'),
      ),
    ))) : null,
    el('div', { class: 'add-routine' },
      addSelect,
      el('button', {
        type: 'button', class: 'btn ghost small',
        onclick: () => { if (addSelect.value) { listAdd(state.added, k, addSelect.value); listRemove(state.skips, k, addSelect.value); commit(); } },
      }, 'Add'),
    ),

    el('div', { class: 'card-head', style: 'margin-top:12px' },
      el('div', { class: 'section-label', style: 'margin:0' }, 'Plan for the day'),
      el('button', { class: 'btn ghost small', onclick: () => openEntryDialog(k, null) }, '+ Add entry'),
    ),
    activityList,
    skipped.length ? el('div', { class: 'skipped' }, 'Skipped today:',
      skipped.map((s) => el('button', {
        type: 'button', class: 'link', title: 'Restore',
        onclick: () => { listRemove(state.skips, k, s.entry); commit(); },
      }, `${s.label} ↺`))) : null,
    items.length ? el('div', { class: 'day-total' }, `Planned: ${fmtHours(totalMinutes(items))}`) : null,
  ));
}

// ---------- Calendar sidebar: automatic routines ----------
function renderAssignSummary() {
  $('assignSummary').replaceChildren(el('div', { class: 'assign-rows' },
    TYPE_KEYS.map((t) => {
      const r = routineById(state.assign[t]);
      return el('div', { class: 'assign-row' },
        el('span', { class: 'type' }, DAY_TYPES[t].label),
        r ? el('i', { class: 'dot', style: `background:${r.color}` }) : null,
        el('span', { class: 'nm' }, r ? r.name : el('em', { style: 'color:var(--muted)' }, 'None')),
      );
    }),
  ));
}

// ---------- Days off ----------
function renderOffList() {
  const y = ui.cursor.getFullYear(), m = ui.cursor.getMonth();
  $('offListTitle').textContent = ui.cursor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  const items = [];
  const n = new Date(y, m + 1, 0).getDate();
  for (let i = 1; i <= n; i++) {
    const k = keyOf(new Date(y, m, i));
    const hol = holidayOf(k);
    const weekendOff = isWeekendOff(k);
    const tracked = isTracked(k);
    const manualOff = !tracked && !hol && !weekendOff;
    if (!hol && !weekendOff && !manualOff) continue;
    if (!hol && weekendOff && !ui.showWeekends && !(k in state.overrides)) continue;

    let reason, kind;
    if (hol) { reason = hol.name; kind = hol.kind === 'auto' ? 'Public holiday' : 'Your holiday'; }
    else if (weekendOff) { reason = 'Weekend'; kind = 'Auto'; }
    else { reason = 'Day off'; kind = 'Manual'; }

    items.push(el('li', {},
      el('span', { class: 'date', onclick: () => { selectDay(k); render(); } }, fmtShort(k)),
      el('span', { class: `reason ${tracked ? 'overridden' : ''}`, title: reason }, reason),
      el('span', { class: 'kind' }, tracked ? 'Tracked anyway' : kind),
      hol && el('button', {
        class: 'btn danger', title: 'Remove holiday', 'aria-label': `Remove ${hol.name}`,
        onclick: () => { toggleHoliday(k); commit(); },
      }, '✕'),
      manualOff && el('button', {
        class: 'btn danger', title: 'Track this day again', 'aria-label': 'Track this day again',
        onclick: () => { toggleTracking(k); commit(); },
      }, '✕'),
    ));
  }
  $('offList').replaceChildren(...(items.length ? items : [el('li', { class: 'empty' }, 'No days off this month.')]));
}

/* ============================================================
 * Routines screen
 * ============================================================ */
function miniActivities(r, limit = 7) {
  const acts = [...r.activities].sort(byStart);
  const shown = acts.length > limit ? acts.slice(0, limit - 1) : acts;
  return el('ul', { class: 'mini-acts' },
    shown.map((a) => el('li', {}, el('span', { class: 't' }, fmtRange(a)), el('span', { class: 'n' }, a.title))),
    acts.length > shown.length ? el('li', { class: 'more-line' }, `+${acts.length - shown.length} more`) : null,
  );
}

function renderTypeCards() {
  $('typeCards').replaceChildren(...TYPE_KEYS.map((t) => {
    const r = routineById(state.assign[t]);
    const select = el('select', {
      'aria-label': `Routine for ${DAY_TYPES[t].label}`,
      onchange: (e) => {
        if (e.target.value === '__new') { openRoutineDialog(null, t, t); e.target.value = state.assign[t]; return; }
        state.assign[t] = e.target.value;
        commit();
      },
    }, routineOptions(state.assign[t], { none: 'No routine' }), el('option', { value: '__new' }, '+ Create a new routine…'));
    select.value = state.assign[t];

    const dows = dowsForType(t);
    const variants = state.assignDow[t] || {};
    const variantCount = Object.keys(variants).filter((d) => dows.includes(Number(d))).length;

    return el('div', { class: 'type-card', style: `--c:${r ? r.color : 'var(--border)'}` },
      el('div', {},
        el('h4', {}, DAY_TYPES[t].label),
        el('div', { class: 'desc' }, DAY_TYPES[t].desc),
      ),
      t === 'weekend' && !state.excludeWeekends
        ? el('div', { class: 'type-note' }, 'Weekends are currently tracked as weekdays (see “Days off” on the calendar).')
        : null,
      select,
      r ? [miniActivities(r), el('div', { class: 'mini-total' }, `${r.activities.length} activities · ${fmtHours(totalMinutes(r.activities))} planned`)]
        : el('div', { class: 'empty' }, `These days will be empty unless you add something by hand.`),
      r ? el('div', { class: 'lib-actions' },
        el('button', { type: 'button', class: 'link', onclick: () => openRoutineDialog(r.id) }, 'Edit routine'),
      ) : null,
      dows.length ? el('details', { open: variantCount > 0 },
        el('summary', {}, variantCount ? `Different on ${variantCount} day${variantCount > 1 ? 's' : ''}` : 'Different routine on certain days'),
        el('div', { class: 'dow-rows' }, dows.map((dow) => {
          const s = el('select', {
            'aria-label': `${DOW_LONG[dow]} routine`,
            onchange: (e) => {
              state.assignDow[t] ||= {};
              if (e.target.value) state.assignDow[t][dow] = e.target.value;
              else delete state.assignDow[t][dow];
              commit();
            },
          }, routineOptions(variants[dow] || '', { none: `Same as ${DAY_TYPES[t].label.toLowerCase()}` }));
          s.value = variants[dow] || '';
          return [el('span', {}, DOW_LONG[dow]), s];
        })),
      ) : null,
    );
  }));
}

function renderLibrary() {
  const lib = $('library');
  if (!state.routines.length) {
    lib.replaceChildren(el('div', { class: 'empty' }, 'No routines yet — create one to get started.'));
    return;
  }
  lib.replaceChildren(...state.routines.map((r) => {
    const usage = routineUsage(r.id);
    return el('div', { class: 'lib-card', style: `--c:${r.color}` },
      el('h4', {}, r.name),
      el('div', { class: 'tags' },
        usage.length ? usage.map((u) => el('span', { class: 'tag-pill' }, u)) : el('span', { class: 'tag-pill muted' }, 'Not used automatically'),
      ),
      miniActivities(r, 6),
      el('div', { class: 'mini-total' }, `${r.activities.length} activities · ${fmtHours(totalMinutes(r.activities))} planned`),
      el('div', { class: 'lib-actions' },
        el('button', { type: 'button', class: 'link', onclick: () => openRoutineDialog(r.id) }, 'Edit'),
        el('button', { type: 'button', class: 'link', onclick: () => { duplicateRoutine(r.id); commit(); } }, 'Duplicate'),
        el('button', {
          type: 'button', class: 'link danger',
          onclick: () => undoable(`Deleted “${r.name}”`, () => deleteRoutine(r.id)),
        }, 'Delete'),
      ),
    );
  }));
}

function renderUpcoming() {
  const today = new Date();
  $('upcoming').replaceChildren(...Array.from({ length: 14 }, (_, i) => {
    const k = keyOf(addDays(today, i));
    const type = dayType(k);
    const running = routinesOn(k);
    const hol = holidayOf(k);
    const manualCount = (state.manual[k] || []).length;
    const why = [
      DAY_TYPES[type].one + (hol ? ` — ${hol.name}` : ''),
      k in state.dayRoutine ? 'changed by hand' : null,
      manualCount ? `${manualCount} manual entr${manualCount > 1 ? 'ies' : 'y'}` : null,
    ].filter(Boolean).join(' · ');
    return el('li', { onclick: () => goToDay(k), title: 'Open in calendar' },
      el('span', { class: 'd' }, i === 0 ? 'Today' : fmtShort(k)),
      el('span', { class: 'r' }, running.length
        ? running.map(({ routine: r }, j) => [j ? ' + ' : null, el('i', { class: 'dot', style: `background:${r.color}` }), r.name])
        : el('em', { style: 'color:var(--muted)' }, 'No routine')),
      el('span', { class: 'why' }, why),
    );
  }));
}

// ---------- Country / region ----------
// Every ISO 3166-1 country / territory, so nobody is missing from the list.
const ALL_COUNTRY_CODES = (
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ '
  + 'CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR '
  + 'GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP '
  + 'KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT '
  + 'MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW '
  + 'SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG '
  + 'UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW'
).split(' ');

let countryOptionsCache = null;
/** [{ code, name, auto }] sorted by name; `auto` = we have holiday data for it. */
function countryOptions() {
  const nagerList = holidayStore.countries || FALLBACK_COUNTRIES;
  const sig = `${nagerList.length}`;
  if (countryOptionsCache?.sig === sig) return countryOptionsCache.list;
  let names = null;
  try { names = new Intl.DisplayNames([navigator.language || 'en', 'en'], { type: 'region' }); } catch { /* old browser */ }
  const nager = new Map(nagerList.map((c) => [c.countryCode, c.name]));
  const lib = libCountries();
  const codes = new Set([...ALL_COUNTRY_CODES, ...Object.keys(lib), ...nager.keys()]);
  const list = [...codes].filter((c) => /^[A-Z]{2}$/.test(c)).map((code) => {
    let name = null;
    try { name = names?.of(code); } catch { /* unknown code */ }
    if (!name || name === code) name = lib[code] || nager.get(code) || code;
    return { code, name, auto: !!lib[code] || nager.has(code) };
  }).sort((a, b) => a.name.localeCompare(b.name));
  countryOptionsCache = { sig, list };
  return list;
}

let countrySig = '';
function renderCountrySelect() {
  const list = countryOptions();
  const regions = regionsFor(state.country);

  // Tidy older 'GB-ENG' style region codes to match the library's 'ENG'.
  if (state.region && !regions.some((r) => r.code === state.region)) {
    const short = libRegion(state.region);
    if (regions.some((r) => r.code === short)) { state.region = short; save(); holidayMemo.clear(); }
  }

  const optional = hasOptionalHolidays(ui.cursor.getFullYear());
  const sig = `${list.length}|${state.country}|${state.region}|${regions.length}|${optional}|${state.includeOptional}`;
  if (sig === countrySig) return;
  countrySig = sig;

  const sel = $('countrySelect');
  const auto = list.filter((c) => c.auto), manual = list.filter((c) => !c.auto);
  sel.replaceChildren(
    el('option', { value: '' }, 'None — no automatic holidays'),
    el('optgroup', { label: 'Automatic holidays' }, auto.map((c) => el('option', { value: c.code }, c.name))),
    manual.length ? el('optgroup', { label: 'No holiday data — add your own' }, manual.map((c) => el('option', { value: c.code }, c.name))) : null,
  );
  sel.value = state.country;

  const rs = $('regionSelect');
  rs.hidden = !regions.length;
  rs.replaceChildren(
    el('option', { value: '' }, 'Nationwide only'),
    ...regions.map((r) => el('option', { value: r.code }, r.name)),
  );
  rs.value = regions.some((r) => r.code === state.region) ? state.region : '';

  $('optionalWrap').hidden = !optional;
  $('optOptional').checked = !!state.includeOptional;
}

function renderHolidayStatus() {
  const st = $('holidayStatus');
  st.className = 'status';
  const c = state.country;
  if (!c) { st.textContent = ''; return; }
  if (libHas(c)) {
    st.textContent = regionsFor(c).length && !state.region ? 'Pick your state / region for local holidays' : '';
    return;
  }
  const known = countryOptions().find((x) => x.code === c);
  if (known && !known.auto) {
    st.textContent = 'No automatic holidays for this country — add yours with “Add holiday”';
    st.classList.add('warn');
    return;
  }
  const key = `${c}-${ui.cursor.getFullYear()}`;
  if (holidayFetching.has(key)) { st.textContent = 'Loading holidays…'; return; }
  if (holidayFailed.has(key)) {
    st.textContent = c === 'US' ? 'Offline — using built-in US holidays' : 'Couldn’t load holidays (offline?)';
    st.classList.add('warn');
    return;
  }
  const raw = holidayStore.data[key];
  if (raw && !raw.length) { st.textContent = 'No holiday data for this country'; st.classList.add('warn'); return; }
  if (raw && !state.region && raw.some((h) => !h.global)) {
    const anyGlobal = raw.some((h) => h.global);
    st.textContent = anyGlobal ? 'Pick a region to add regional holidays' : 'Pick a region to see holidays';
    if (!anyGlobal) st.classList.add('warn');
    return;
  }
  st.textContent = '';
}

/* ============================================================
 * Pop-ups: modal shell, confirm box, toasts
 * ============================================================ */

/**
 * Fills a <dialog> with a header (title, subtitle, ✕), a scrolling body and a footer that
 * always stays visible. Esc, ✕ and clicking outside all ask before throwing away unsaved changes.
 */
function openModal(dlg, { title, subtitle, body, footer, onSubmit, isDirty = () => false }) {
  const requestClose = async () => {
    if (isDirty()) {
      const discard = await confirmDialog({
        title: 'Discard your changes?',
        message: 'You’ve made changes in this window that haven’t been saved.',
        confirmLabel: 'Discard', cancelLabel: 'Keep editing', danger: true,
      });
      if (!discard) return;
    }
    dlg.close();
  };
  dlg._requestClose = requestClose;

  dlg.replaceChildren(el('form', {
    class: 'modal', novalidate: true,
    onsubmit: (e) => { e.preventDefault(); onSubmit(); },
    onkeydown: (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); onSubmit(); } },
  },
    el('header', { class: 'modal-head' },
      el('div', {}, el('h3', {}, title), subtitle ? el('p', { class: 'modal-sub' }, subtitle) : null),
      el('button', { type: 'button', class: 'modal-x', 'aria-label': 'Close', title: 'Close (Esc)', onclick: requestClose }, '✕'),
    ),
    el('div', { class: 'modal-body' }, body),
    el('footer', { class: 'modal-foot' }, footer),
  ));
  if (!dlg.open) dlg.showModal();
}

/** In-app replacement for window.confirm(). Resolves true / false. */
function confirmDialog({ title, message, confirmLabel = 'OK', cancelLabel = 'Cancel', danger = false }) {
  return new Promise((resolve) => {
    const dlg = $('confirmDialog');
    const done = (v) => { dlg.close(); resolve(v); };
    dlg._requestClose = () => done(false);
    const ok = el('button', { type: 'button', class: `btn ${danger ? 'danger-fill' : ''}`, onclick: () => done(true) }, confirmLabel);
    dlg.replaceChildren(el('div', { class: 'modal confirm' },
      el('div', { class: 'modal-body' }, el('h3', {}, title), message ? el('p', {}, message) : null),
      el('footer', { class: 'modal-foot' },
        el('span', { class: 'spacer' }),
        el('button', { type: 'button', class: 'btn ghost', onclick: () => done(false) }, cancelLabel),
        ok,
      ),
    ));
    dlg.showModal();
    ok.focus();
  });
}

/** Small notice at the bottom of the screen, optionally with an Undo button. */
function toast(message, { undo, kind = '' } = {}) {
  const host = $('toasts');
  let timer;
  const t = el('div', { class: `toast ${kind}`, role: kind === 'error' ? 'alert' : 'status' });
  const remove = () => { clearTimeout(timer); t.classList.add('out'); setTimeout(() => t.remove(), 200); };
  t.append(
    el('span', {}, message),
    undo ? el('button', { type: 'button', class: 'toast-undo', onclick: () => { remove(); undo(); } }, 'Undo') : '',
    el('button', { type: 'button', class: 'toast-x', 'aria-label': 'Dismiss', onclick: remove }, '✕'),
  );
  while (host.children.length > 2) host.firstChild.remove();
  host.append(t);
  timer = setTimeout(remove, undo ? 7000 : 3500);
}

/** Run a change, save it, and offer to undo it. */
function undoable(message, change) {
  const snapshot = JSON.stringify(state);
  change();
  commit();
  toast(message, {
    undo: () => { state = JSON.parse(snapshot); holidayMemo.clear(); commit(); toast('Undone'); },
  });
}

// Esc and clicks outside a pop-up go through its close handler (which may ask first).
document.querySelectorAll('dialog').forEach((d) => {
  d.addEventListener('cancel', (e) => { e.preventDefault(); d._requestClose ? d._requestClose() : d.close(); });
  d.addEventListener('click', (e) => { if (e.target === d) (d._requestClose ? d._requestClose() : d.close()); });
});

/* ============================================================
 * Form pieces
 * ============================================================ */
/** A labelled field with optional hint; `node.setError(msg)` shows a message under it. */
function field(label, content, { hint } = {}) {
  const err = el('p', { class: 'field-error', hidden: true });
  const node = el('div', { class: 'field' },
    el('span', { class: 'label' }, label),
    content,
    hint ? el('p', { class: 'field-hint' }, hint) : null,
    err,
  );
  node.setError = (msg) => {
    err.textContent = msg || '';
    err.hidden = !msg;
    node.classList.toggle('has-error', !!msg);
  };
  return node;
}

function colorPicker(get, set) {
  const wrap = el('div', { class: 'colors' });
  const build = () => wrap.replaceChildren(
    ...COLORS.map((c) => el('button', {
      type: 'button', class: `swatch ${get() === c ? 'active' : ''}`, style: `background:${c}`,
      'aria-label': `Colour ${c}`, 'aria-pressed': String(get() === c),
      onclick: () => { set(c); build(); },
    })),
    el('input', { type: 'color', value: get(), title: 'Pick any colour', oninput: (e) => { set(e.target.value); } }),
  );
  build();
  return wrap;
}

/**
 * Editable list of activities; edits the given array in place.
 * Returns the element; `node.validate()` highlights problems and returns { message, focus } or null.
 */
function activityEditor(list, { onChange = () => {} } = {}) {
  const wrap = el('div', { class: 'act-editor' });
  let rows = [];

  const build = (focusIndex = -1) => {
    list.sort(byStart);
    const total = el('span');
    const updateTotal = () => { total.textContent = `Planned: ${fmtHours(totalMinutes(list))}`; };

    const addAfter = () => {
      const lastEnd = list.length ? Math.max(...list.map((a) => toMinutes(a.end || a.start) || 0)) : 9 * 60;
      const s = lastEnd < 23 * 60 ? lastEnd : 9 * 60;
      list.push(act(fromMinutes(s), fromMinutes(s + 60), ''));
      onChange();
      build(list.findIndex((a) => !a.title));
    };

    rows = list.map((a, i) => {
      const startIn = el('input', { type: 'time', value: a.start, 'aria-label': `Start time, activity ${i + 1}` });
      const endIn = el('input', { type: 'time', value: a.end, 'aria-label': `End time (optional), activity ${i + 1}` });
      const titleIn = el('input', { type: 'text', value: a.title, placeholder: 'e.g. Breakfast', 'aria-label': `Activity ${i + 1}` });
      const check = () => endIn.classList.toggle('invalid', !!a.end && !(toMinutes(a.end) > toMinutes(a.start)));

      startIn.addEventListener('input', (e) => { a.start = e.target.value; startIn.classList.remove('invalid'); check(); updateTotal(); onChange(); });
      endIn.addEventListener('input', (e) => { a.end = e.target.value; check(); updateTotal(); onChange(); });
      titleIn.addEventListener('input', (e) => { a.title = e.target.value; titleIn.classList.remove('invalid'); onChange(); });
      // Enter moves to the next activity (or adds one) instead of submitting the whole form.
      titleIn.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.ctrlKey || e.metaKey) return;
        e.preventDefault();
        if (i === list.length - 1) addAfter();
        else rows[i + 1].titleIn.focus();
      });
      check();

      const node = el('div', { class: 'block' },
        startIn,
        el('span', { class: 'dash' }, '–'),
        endIn,
        titleIn,
        el('button', {
          type: 'button', class: 'btn danger', 'aria-label': `Remove ${a.title || 'activity'}`, title: 'Remove',
          onclick: () => { list.splice(i, 1); onChange(); build(); },
        }, '✕'),
      );
      return { node, startIn, endIn, titleIn };
    });
    updateTotal();

    wrap.replaceChildren(
      rows.length ? el('div', { class: 'act-head', 'aria-hidden': 'true' },
        el('span', {}, 'Start'), el('span'), el('span', {}, 'End (optional)'), el('span', {}, 'Activity'), el('span')) : null,
      el('div', { class: 'blocks' }, rows.length ? rows.map((r) => r.node) : el('div', { class: 'empty' }, 'No activities yet — add your first one below.')),
      el('div', { class: 'block-footer' },
        total,
        el('button', { type: 'button', class: 'btn ghost small', onclick: addAfter }, '+ Add activity'),
      ),
    );
    if (focusIndex >= 0) rows[focusIndex]?.titleIn.focus();
  };

  wrap.validate = () => {
    let first = null, message = null;
    list.forEach((a, i) => {
      const r = rows[i];
      const bad = (input, msg) => { input.classList.add('invalid'); if (!first) { first = input; message = msg; } };
      if (!a.start) bad(r.startIn, 'Every activity needs a start time.');
      if (a.end && a.start && !(toMinutes(a.end) > toMinutes(a.start))) bad(r.endIn, 'An end time is before its start time — fix it or clear it.');
      if (!a.title.trim()) bad(r.titleIn, 'Give every activity a name.');
    });
    if (!list.length) message = 'Add at least one activity.';
    return message ? { message, focus: first } : null;
  };

  build();
  return wrap;
}

/* ============================================================
 * Routine pop-up
 * ============================================================ */
const TEMPLATE_INFO = {
  weekday: { label: 'Weekday', desc: 'Work or school day' },
  weekend: { label: 'Weekend', desc: 'Relaxed with chores' },
  holiday: { label: 'Holiday', desc: 'Sleep in, family time' },
  blank: { label: 'Blank', desc: 'Start from scratch' },
};

/**
 * Create / edit a routine.
 * @param id        routine to edit, or null to create
 * @param template  'weekday' | 'weekend' | 'holiday' | 'blank' (new routines only)
 * @param assignTo  day type to pre-select under "Use automatically for" (new routines only)
 */
function openRoutineDialog(id, template = 'blank', assignTo = null) {
  const existing = routineById(id);
  const draft = existing ? structuredClone(existing) : newRoutine(TEMPLATES[template]());
  if (!existing && template === 'blank') draft.color = COLORS[state.routines.length % COLORS.length];

  const useFor = {};
  for (const t of TYPE_KEYS) useFor[t] = existing ? state.assign[t] === existing.id : t === assignTo;

  const initial = JSON.stringify({ draft, useFor });
  const isDirty = () => JSON.stringify({ draft, useFor }) !== initial;
  const dlg = $('routineDialog');

  // --- Fields ---
  const nameInput = el('input', {
    type: 'text', value: draft.name, placeholder: 'e.g. Weekday routine, Gym day, Exam week',
    oninput: (e) => { draft.name = e.target.value; nameField.setError(''); },
  });
  const nameField = field('Name', nameInput);

  const useForPills = el('div', { class: 'toggle-pills' });
  const buildUseFor = () => useForPills.replaceChildren(...TYPE_KEYS.map((t) => {
    const current = routineById(state.assign[t]);
    const takesOver = useFor[t] && current && current.id !== draft.id;
    return el('button', {
      type: 'button', class: `pill-toggle ${useFor[t] ? 'on' : ''}`, 'aria-pressed': String(useFor[t]),
      title: takesOver ? `Replaces “${current.name}” for ${DAY_TYPES[t].label.toLowerCase()}` : DAY_TYPES[t].desc,
      onclick: () => { useFor[t] = !useFor[t]; buildUseFor(); },
    }, DAY_TYPES[t].label);
  }));
  buildUseFor();

  const activities = activityEditor(draft.activities, { onChange: () => activitiesField.setError('') });
  const activitiesField = field('Activities', activities, { hint: 'Leave the end time empty for moments like “Wake up”. Press Enter in a name to jump to the next one.' });

  const templatePicker = !existing ? field('Start from', el('div', { class: 'tpl-grid' },
    Object.entries(TEMPLATE_INFO).map(([key, info]) => el('button', {
      type: 'button', class: `tpl ${template === key ? 'active' : ''}`, 'aria-pressed': String(template === key),
      onclick: async () => {
        if (key === template) return;
        if (isDirty() && !(await confirmDialog({
          title: `Switch to the ${info.label} starting point?`,
          message: 'This replaces the name and activities you’ve entered so far.',
          confirmLabel: 'Switch', cancelLabel: 'Keep mine',
        }))) return;
        openRoutineDialog(null, key, assignTo);
      },
    }, el('b', {}, info.label), el('span', {}, info.desc))),
  )) : null;

  // --- Save / delete ---
  const onSubmit = () => {
    draft.name = draft.name.trim();
    draft.activities.forEach((a) => { a.title = a.title.trim(); });
    let focus = null;
    if (!draft.name) { nameField.setError('Give the routine a name.'); focus = nameInput; }
    const problem = activities.validate();
    if (problem) { activitiesField.setError(problem.message); focus ||= problem.focus; }
    if (!draft.name || problem) { (focus || nameInput).focus(); return; }

    draft.activities.sort(byStart);
    if (existing) Object.assign(existing, draft);
    else state.routines.push(draft);
    for (const t of TYPE_KEYS) {
      if (useFor[t]) state.assign[t] = draft.id;
      else if (state.assign[t] === draft.id) state.assign[t] = '';
    }
    dlg.close();
    commit();
    toast(existing ? `Saved “${draft.name}”` : `Created “${draft.name}”`);
  };

  const onDelete = () => {
    dlg.close();
    undoable(`Deleted “${existing.name}”`, () => deleteRoutine(existing.id));
  };

  const usage = existing ? routineUsage(existing.id) : [];
  openModal(dlg, {
    title: existing ? `Edit “${existing.name}”` : 'New routine',
    subtitle: existing
      ? (usage.length ? `Used automatically for ${usage.join(', ').toLowerCase()}` : 'Not used automatically yet')
      : 'Pick a starting point, then adjust the times to suit you.',
    isDirty,
    onSubmit,
    body: [
      templatePicker,
      nameField,
      field('Colour', colorPicker(() => draft.color, (c) => { draft.color = c; })),
      field('Use automatically for', useForPills, { hint: 'Every day of that type will follow this routine. You can still change single days on the calendar.' }),
      activitiesField,
    ],
    footer: [
      existing ? el('button', { type: 'button', class: 'btn danger-solid small', onclick: onDelete }, 'Delete') : null,
      el('span', { class: 'spacer' }),
      el('span', { class: 'kbd-hint' }, 'Ctrl + Enter to save'),
      el('button', { type: 'button', class: 'btn ghost', onclick: () => dlg._requestClose() }, 'Cancel'),
      el('button', { type: 'submit', class: 'btn' }, existing ? 'Save changes' : 'Create routine'),
    ],
  });
  if (!existing) requestAnimationFrame(() => { nameInput.focus(); nameInput.select(); });
}

/* ============================================================
 * Manual entry pop-up
 * ============================================================ */
function entrySuggestions() {
  const set = new Set();
  for (const list of Object.values(state.manual)) for (const e of list) if (e.title) set.add(e.title);
  for (const r of state.routines) for (const a of r.activities) if (a.title) set.add(a.title);
  return [...set].sort((a, b) => a.localeCompare(b)).slice(0, 60);
}

/** Manual entry for a single day. */
function openEntryDialog(k, entryId, preset = {}) {
  const existing = entryId ? (state.manual[k] || []).find((e) => e.id === entryId) : null;
  const draft = existing
    ? { ...existing, date: k }
    : { id: uid(), date: k, start: preset.start || '09:00', end: preset.end || '10:00', title: '', color: COLORS[1] };
  const initial = JSON.stringify(draft);
  const isDirty = () => JSON.stringify(draft) !== initial;
  const dlg = $('entryDialog');

  const describeDay = (date) => {
    if (!date) return 'Pick a date';
    const names = routinesOn(date).map((x) => x.routine.name);
    return `${fmtLong(date)} · ${DAY_TYPES[dayType(date)].one}${names.length ? ` — ${names.join(' + ')}` : ''}`;
  };

  // --- Fields ---
  const titleInput = el('input', {
    type: 'text', value: draft.title, placeholder: 'e.g. Dentist, Team meeting, Call mum', list: 'entrySuggestions',
    oninput: (e) => { draft.title = e.target.value; whatField.setError(''); },
  });
  const whatField = field('What', [titleInput, el('datalist', { id: 'entrySuggestions' }, entrySuggestions().map((s) => el('option', { value: s })))]);

  const dateInput = el('input', { type: 'date', value: draft.date });
  const startInput = el('input', { type: 'time', value: draft.start });
  const endInput = el('input', { type: 'time', value: draft.end });
  const conflict = el('p', { class: 'conflict', hidden: true });
  const dayLine = el('p', { class: 'field-hint' }, describeDay(draft.date));

  const refresh = () => {
    whenField.setError('');
    endInput.classList.toggle('invalid', !!draft.end && !(toMinutes(draft.end) > toMinutes(draft.start)));
    dayLine.textContent = describeDay(draft.date);
    // Warn (not block) when the entry overlaps something already planned.
    const s = toMinutes(draft.start), e = draft.end ? toMinutes(draft.end) : s + 1;
    const hits = draft.date && !Number.isNaN(s)
      ? itemsFor(draft.date).filter((it) => it.id !== draft.id && duration(it) && toMinutes(it.start) < e && toMinutes(it.end) > s)
      : [];
    conflict.hidden = !hits.length;
    conflict.textContent = hits.length
      ? `Overlaps with ${hits.slice(0, 2).map((h) => `${h.title} (${fmtRange(h)})`).join(', ')}${hits.length > 2 ? ` and ${hits.length - 2} more` : ''}`
      : '';
  };
  dateInput.addEventListener('input', (e) => { draft.date = e.target.value; refresh(); });
  startInput.addEventListener('input', (e) => {
    // Keep the same length when the start moves.
    const len = draft.end ? toMinutes(draft.end) - toMinutes(draft.start) : 0;
    draft.start = e.target.value;
    if (len > 0 && draft.start) { draft.end = fromMinutes(toMinutes(draft.start) + len); endInput.value = draft.end; }
    refresh();
  });
  endInput.addEventListener('input', (e) => { draft.end = e.target.value; refresh(); });

  const setLength = (mins) => {
    if (!draft.start) return;
    draft.end = mins ? fromMinutes(toMinutes(draft.start) + mins) : '';
    endInput.value = draft.end;
    refresh();
  };
  const quick = el('div', { class: 'quick', role: 'group', 'aria-label': 'Quick length' },
    [[15, '15 min'], [30, '30 min'], [60, '1 hour'], [90, '1½ hours'], [120, '2 hours'], [0, 'No end time']]
      .map(([m, label]) => el('button', { type: 'button', onclick: () => setLength(m) }, label)));

  const whenField = field('When', [
    el('div', { class: 'field-row' },
      el('label', { class: 'mini-field' }, el('span', {}, 'Date'), dateInput),
      el('label', { class: 'mini-field' }, el('span', {}, 'Starts'), startInput),
      el('label', { class: 'mini-field' }, el('span', {}, 'Ends (optional)'), endInput),
    ),
    quick,
    dayLine,
    conflict,
  ]);

  // --- Save / delete ---
  const onSubmit = () => {
    draft.title = draft.title.trim();
    let focus = null;
    if (!draft.title) { whatField.setError('What is it? Give the entry a name.'); focus = titleInput; }
    let whenErr = '';
    if (!draft.date) { whenErr = 'Pick a date.'; focus ||= dateInput; }
    else if (!draft.start) { whenErr = 'Pick a start time.'; focus ||= startInput; }
    else if (draft.end && !(toMinutes(draft.end) > toMinutes(draft.start))) { whenErr = 'The end time is before the start — fix it or choose “No end time”.'; focus ||= endInput; }
    if (whenErr) whenField.setError(whenErr);
    if (focus) { focus.focus(); return; }

    if (existing) removeManual(k, existing.id);
    const { date, ...entry } = draft;
    (state.manual[date] ||= []).push(entry);
    ui.cursor = parseKey(date);
    selectDay(date);
    dlg.close();
    commit();
    toast(existing ? `Saved “${entry.title}”` : `Added “${entry.title}” on ${fmtShort(date)}`);
  };

  const onDelete = () => {
    dlg.close();
    undoable(`Deleted “${existing.title}”`, () => removeManual(k, existing.id));
  };

  openModal(dlg, {
    title: existing ? 'Edit entry' : 'Add an entry',
    subtitle: 'A one-off entry for a single day, on top of its routine.',
    isDirty,
    onSubmit,
    body: [
      whatField,
      whenField,
      field('Colour', colorPicker(() => draft.color, (c) => { draft.color = c; })),
    ],
    footer: [
      existing ? el('button', { type: 'button', class: 'btn danger-solid small', onclick: onDelete }, 'Delete') : null,
      el('span', { class: 'spacer' }),
      el('button', { type: 'button', class: 'btn ghost', onclick: () => dlg._requestClose() }, 'Cancel'),
      el('button', { type: 'submit', class: 'btn' }, existing ? 'Save changes' : 'Add entry'),
    ],
  });
  refresh();
  if (!existing) requestAnimationFrame(() => titleInput.focus());
}


/* ============================================================
 * Wiring
 * ============================================================ */
function shift(delta) {
  const c = ui.cursor;
  ui.cursor = ui.view === 'week' ? addDays(c, delta * 7) : new Date(c.getFullYear(), c.getMonth() + delta, 1);
  render();
}

document.querySelectorAll('.screen-tabs button').forEach((b) => b.addEventListener('click', () => showScreen(b.dataset.screen)));
$('manageRoutinesBtn').addEventListener('click', () => showScreen('routines'));
$('newRoutineBtn').addEventListener('click', () => openRoutineDialog(null, 'blank'));

$('prevBtn').addEventListener('click', () => shift(-1));
$('nextBtn').addEventListener('click', () => shift(1));
$('todayBtn').addEventListener('click', () => {
  ui.cursor = new Date();
  ui.selected = keyOf(ui.cursor);
  ui.weekScroll = null;
  render();
});

document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => {
  ui.view = b.dataset.view;
  const sel = parseKey(ui.selected);
  const inMonth = sel.getMonth() === ui.cursor.getMonth() && sel.getFullYear() === ui.cursor.getFullYear();
  if (ui.view === 'week' && inMonth) ui.cursor = sel;
  saveUiPrefs();
  render();
}));

document.querySelectorAll('input[name="mode"]').forEach((r) =>
  r.addEventListener('change', (e) => { ui.mode = e.target.value; }));

$('countrySelect').addEventListener('change', (e) => {
  state.country = e.target.value;
  state.region = '';
  holidayMemo.clear();
  commit();
});
$('regionSelect').addEventListener('change', (e) => {
  state.region = e.target.value;
  holidayMemo.clear();
  commit();
});
$('optOptional').addEventListener('change', (e) => {
  state.includeOptional = e.target.checked;
  holidayMemo.clear();
  commit();
});

$('optWeekends').addEventListener('change', (e) => { state.excludeWeekends = e.target.checked; commit(); });
$('showWeekends').addEventListener('change', (e) => { ui.showWeekends = e.target.checked; saveUiPrefs(); renderOffList(); });

$('holidayForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const k = $('holidayDate').value;
  if (!k) return;
  state.customHolidays[k] = $('holidayName').value.trim() || 'Holiday';
  delete state.removedHolidays[k];
  delete state.overrides[k];
  $('holidayName').value = '';
  ui.cursor = parseKey(k);
  selectDay(k);
  commit();
});

$('exportBtn').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const a = el('a', { href: URL.createObjectURL(blob), download: `my-schedule-${keyOf(new Date())}.json` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

$('importInput').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const ok = data && typeof data === 'object'
      && (Array.isArray(data.routines) || Array.isArray(data.schedules) || Array.isArray(data.defaultBlocks));
    if (!ok) throw new Error('This isn’t a My Schedule export.');
    undoable(`Imported ${file.name}`, () => { state = migrate(data); holidayMemo.clear(); });
  } catch (err) {
    toast(`Couldn’t import that file. ${err instanceof SyntaxError ? 'It isn’t valid JSON.' : err.message}`, { kind: 'error' });
  }
  e.target.value = '';
});

// Keep the "now" line current in week view.
setInterval(() => { if (ui.screen === 'calendar' && ui.view === 'week') renderCalendar(); }, 60_000);

/* ---------- Theme: 'auto' (follow the device, default), 'light' or 'dark' ---------- */
const THEME_KEY = 'my-schedule-theme';
function getTheme() {
  try { const t = localStorage.getItem(THEME_KEY); return t === 'light' || t === 'dark' ? t : 'auto'; }
  catch { return 'auto'; }
}
function applyTheme(choice) {
  if (choice === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = choice;
  try {
    if (choice === 'auto') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, choice);
  } catch { /* ignore */ }
  document.querySelectorAll('[data-theme-choice]').forEach((b) => {
    const on = b.dataset.themeChoice === choice;
    b.classList.toggle('active', on);
    b.setAttribute('aria-checked', String(on));
  });
}
document.querySelectorAll('[data-theme-choice]').forEach((b) =>
  b.addEventListener('click', () => applyTheme(b.dataset.themeChoice)));
applyTheme(getTheme());

loadCountries();
save(); // persist any migration
render();
