// ==UserScript==
// @name         Reddit Profile Wipe
// @namespace    reddit-profile-wipe
// @version      4.0.0
// @author       tphira612
// @description  Mass delete or overwrite your own Reddit comments and posts, right from reddit.com. No API keys.
// @match        https://www.reddit.com/*
// @match        https://old.reddit.com/*
// @grant        none
// @run-at       document-idle
// @noframes
// @license      MIT
// @homepageURL  https://github.com/tphira612/reddit-profile-wipe
// @supportURL   https://github.com/tphira612/reddit-profile-wipe/issues
// @downloadURL  https://github.com/tphira612/reddit-profile-wipe/raw/main/reddit-profile-wipe.user.js
// @updateURL    https://github.com/tphira612/reddit-profile-wipe/raw/main/reddit-profile-wipe.user.js
// ==/UserScript==

// Adds a "Wipe" button to Reddit. It works with the account you are already logged in with and
// only ever talks to reddit.com: no passwords, no API keys, no outside servers, no tracking.
// Read the whole thing before installing; it's short.

(() => {
  'use strict';

  if (window.top !== window) return; // never inside iframes
  if (!/(^|\.)reddit\.com$/.test(location.hostname) && !window.__RW_DEMO) return;
  if (document.getElementById('rw-panel')) return;

  // Speed: go as fast as Reddit's rate limit allows, and no faster.
  // When Reddit sends rate-limit headers (requests left + seconds until reset), run at full speed
  // and pause just before the budget runs out. Without headers, start careful and speed up while
  // requests keep succeeding; back off sharply if Reddit ever says "slow down".
  const FASTEST_MS = 300;        // never closer together than this
  const SLOWEST_MS = 10000;
  const SAFETY_BUFFER = 5;       // requests kept in reserve for Reddit's own page
  let gapMs = 1000;              // current gap between requests (adapts)
  const SORTS = ['new', 'top', 'controversial', 'hot']; // Reddit lists ~1000 items per sort

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  // Greasemonkey 4 (and Firefox content scripts in general) must use the page's own fetch so
  // requests carry Reddit's origin and cookies. Tampermonkey / Violentmonkey use the normal one.
  const pageFetch = (typeof content !== 'undefined' && content && typeof content.fetch === 'function')
    ? content.fetch.bind(content)
    : window.fetch.bind(window);
  let modhash = '', me = '', lastReq = 0, stopRequested = false, running = false;

  // A running wipe is saved in this tab's storage so a page refresh picks it back up.
  // sessionStorage survives a reload of the same tab but isn't shared with other tabs,
  // so two open Reddit tabs never run the same wipe twice.
  const JOB_KEY = 'reddit-profile-wipe:job';
  const RESUME_WITHIN_MS = 30 * 60 * 1000;
  const saveJob = (opts, total) => {
    try { sessionStorage.setItem(JOB_KEY, JSON.stringify({ opts, total, user: me, at: Date.now() })); } catch { }
  };
  const loadJob = () => {
    try { return JSON.parse(sessionStorage.getItem(JOB_KEY) || 'null'); } catch { return null; }
  };
  const clearJob = () => { try { sessionStorage.removeItem(JOB_KEY); } catch { } };

  // ---------- networking with rate-limit handling ----------
  async function request(url, opts = {}) {
    for (let attempt = 1; attempt <= 6; attempt++) {
      const gap = lastReq + gapMs - Date.now();
      if (gap > 0) await sleep(gap);
      lastReq = Date.now();

      let res;
      try {
        res = await pageFetch(url, { credentials: 'include', ...opts });
      } catch (e) {
        log(`Network error, retrying in ${attempt * 5}s...`);
        await sleep(attempt * 5000);
        continue;
      }
      const remaining = parseFloat(res.headers.get('x-ratelimit-remaining'));
      const reset = parseFloat(res.headers.get('x-ratelimit-reset'));

      if (res.status === 429) {
        const s = Math.ceil(reset || 60);
        gapMs = Math.min(SLOWEST_MS, gapMs * 2);
        log(`Rate limited by Reddit, waiting ${s}s and slowing down...`);
        await sleep(s * 1000 + 1000);
        continue;
      }
      if (res.status >= 500) {
        log(`Reddit error ${res.status}, retrying in ${attempt * 5}s...`);
        await sleep(attempt * 5000);
        continue;
      }
      if (res.status === 403 && location.hostname !== 'old.reddit.com') {
        throw new Error('Reddit refused the request (403). Open https://old.reddit.com and use the Wipe button there.');
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      if (!isNaN(remaining) && !isNaN(reset)) {
        // Reddit told us the budget: full speed, then wait for the reset just before it runs out.
        gapMs = FASTEST_MS;
        if (remaining <= SAFETY_BUFFER) {
          log(`Reached Reddit's rate limit, pausing ${Math.ceil(reset)}s...`);
          await sleep(reset * 1000 + 1000);
        }
      } else {
        // No budget info: speed up a little after every success.
        gapMs = Math.max(FASTEST_MS, gapMs * 0.9);
      }
      return res.json();
    }
    throw new Error('gave up after repeated errors');
  }

  async function apiPost(path, params) {
    for (let attempt = 1; attempt <= 5; attempt++) {
      const body = new URLSearchParams({ ...params, uh: modhash, api_type: 'json' });
      const data = await request(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      });
      const errors = data?.json?.errors || [];
      if (!errors.length) return data;
      if (errors[0][0] === 'RATELIMIT') {
        // e.g. "Take a break for 5 minutes before trying again."
        const m = String(errors[0][1] || '').match(/(\d+)\s*(second|minute)/i);
        const wait = m ? Number(m[1]) * (/^m/i.test(m[2]) ? 60 : 1) + 2 : 60;
        gapMs = Math.min(SLOWEST_MS, gapMs * 2);
        log(`Reddit says "doing that too much", waiting ${wait}s...`);
        await sleep(wait * 1000);
        continue;
      }
      throw new Error(errors.map(e => e.join(': ')).join('; '));
    }
    throw new Error('still rate limited after several waits');
  }

  // ---------- reddit logic ----------
  async function login() {
    const r = await request('/api/me.json');
    modhash = r?.data?.modhash || '';
    me = r?.data?.name || '';
    if (!me || !modhash) throw new Error('Not logged in. Log in to Reddit in this browser and try again.');
  }

  async function collect(kind, sort) {
    const items = [];
    let after = null;
    do {
      let url = `/user/${me}/${kind}.json?limit=100&raw_json=1&sort=${sort}`;
      if (sort === 'top' || sort === 'controversial') url += '&t=all';
      if (after) url += `&after=${after}`;
      const page = await request(url);
      items.push(...page.data.children.map(c => c.data));
      after = page.data.after;
    } while (after && !stopRequested);
    return items;
  }

  const randomText = () =>
    Array.from(crypto.getRandomValues(new Uint8Array(24)), b => (b % 36).toString(36)).join('');

  function describe(d) {
    const date = new Date(d.created_utc * 1000).toISOString().slice(0, 10);
    const text = (d.title || d.body || '').replace(/\s+/g, ' ').slice(0, 60);
    return `${d.name.startsWith('t1_') ? 'comment' : 'post'} ${date} r/${d.subreddit}: ${text}`;
  }

  async function wipe(d, overwrite) {
    const isComment = d.name.startsWith('t1_');
    if (overwrite && (isComment || d.is_self) && (d.body || d.selftext)) {
      await apiPost('/api/editusertext', { thing_id: d.name, text: randomText() });
    }
    await apiPost('/api/del', { id: d.name });
  }

  async function run(opts, startTotal = 0) {
    const kinds = [];
    if (opts.comments) kinds.push('comments');
    if (opts.posts) kinds.push('submitted');
    const cutoff = opts.olderThan > 0 ? Date.now() / 1000 - opts.olderThan * 86400 : Infinity;
    const subs = new Set(opts.subreddits);
    const failed = new Set();
    let total = startTotal;
    setCount(total);
    if (!opts.dryRun) saveJob(opts, total);

    const matches = d =>
      d.author === me &&
      d.created_utc < cutoff &&
      (!subs.size || subs.has(d.subreddit.toLowerCase())) &&
      !failed.has(d.name);

    // Keep doing passes: deleting items lets older ones past the ~1000 cap appear.
    for (let pass = 1; !stopRequested; pass++) {
      const seen = new Set();
      let n = 0;
      for (const kind of kinds) {
        for (const sort of SORTS) {
          if (stopRequested) break;
          log(`Scanning ${kind === 'submitted' ? 'posts' : 'comments'} (${sort})...`);
          const items = await collect(kind, sort);
          for (const d of items) {
            if (stopRequested) break;
            if (seen.has(d.name) || !matches(d)) continue;
            seen.add(d.name);
            if (opts.dryRun) {
              log(`would delete  ${describe(d)}`);
              n++;
              continue;
            }
            try {
              await wipe(d, opts.overwrite);
              n++;
              total++;
              setCount(total);
              saveJob(opts, total);
              log(`deleted  ${describe(d)}`);
            } catch (e) {
              failed.add(d.name);
              log(`FAILED  ${describe(d)} (${e.message})`);
            }
          }
        }
      }
      if (opts.dryRun) { log(`Dry run: ${n} item(s) would be deleted.`); return; }
      if (n === 0) break;
      log(`Pass ${pass} deleted ${n}. Checking again for anything left...`);
    }
    log(stopRequested ? `Stopped. ${total} deleted.` : `Done. ${total} item(s) deleted.`);
  }

  // ---------- UI ----------
  // The panel lives in a shadow root so Reddit's own CSS can't break it. It is built with
  // createElement and a constructed stylesheet, so it also works on pages with a strict
  // Content-Security-Policy / Trusted Types.
  const CSS = `
    .panel{position:fixed;right:16px;bottom:16px;width:380px;z-index:2147483647;background:#1a1a1b;color:#d7dadc;
      font:13px/1.4 system-ui,sans-serif;border:1px solid #343536;border-radius:8px;box-shadow:0 4px 20px #0008;padding:12px;text-align:left}
    .head{display:flex;justify-content:space-between;align-items:center;margin:0 0 8px;font-size:15px;font-weight:700;color:#fff}
    .head small{font-weight:400;color:#818384}
    .section{margin:8px 0 2px;color:#fff;font-weight:600}
    label{display:block;margin:4px 0;cursor:pointer}
    input[type=number],input[type=text]{display:block;width:100%;box-sizing:border-box;margin-top:2px;background:#272729;
      color:#d7dadc;border:1px solid #343536;border-radius:4px;padding:4px;font:inherit}
    button{margin-top:8px;padding:6px 12px;border:0;border-radius:4px;cursor:pointer;font:inherit;font-weight:600}
    button:disabled{opacity:.5;cursor:default}
    .start{background:#d93a00;color:#fff} .stop{background:#343536;color:#d7dadc}
    .close{background:none;color:#818384;margin:0;padding:0 4px}
    .log{margin-top:8px;height:180px;overflow:auto;background:#0b0b0b;border-radius:4px;padding:6px;
      font:11px/1.35 ui-monospace,Consolas,monospace;white-space:pre-wrap}
    .ok{color:#46d160} .fail{color:#ff585b} .preview{color:#ffd635}
    .fab{position:fixed;right:16px;bottom:16px;z-index:2147483646;background:#d93a00;color:#fff;border-radius:16px;padding:6px 14px;margin:0}
  `;
  const h = (tag, props = {}, ...kids) => {
    const el = document.createElement(tag);
    Object.assign(el, props);
    el.append(...kids);
    return el;
  };
  const ui = {
    count: h('small'),
    close: h('button', { className: 'close', title: 'Close', textContent: 'x' }),
    comments: h('input', { type: 'checkbox', checked: true }),
    posts: h('input', { type: 'checkbox', checked: true }),
    modeDelete: h('input', { type: 'radio', name: 'rw-mode', checked: true }),
    modeOverwrite: h('input', { type: 'radio', name: 'rw-mode' }),
    dry: h('input', { type: 'checkbox', checked: true }),
    days: h('input', { type: 'number', value: '0', min: '0' }),
    subs: h('input', { type: 'text', placeholder: 'pics funny' }),
    start: h('button', { className: 'start', textContent: 'Start' }),
    stop: h('button', { className: 'stop', textContent: 'Stop', disabled: true }),
    log: h('div', { className: 'log' }),
  };
  const label = (input, text) => h('label', {}, input, ' ' + text);
  const panel = h('div', { className: 'panel' },
    h('div', { className: 'head' }, h('span', {}, 'Reddit Profile Wipe ', ui.count), ui.close),
    h('div', { className: 'section' }, 'Delete'),
    label(ui.comments, 'Comments'),
    label(ui.posts, 'Posts'),
    h('div', { className: 'section' }, 'Mode'),
    label(ui.modeDelete, 'Delete right away'),
    label(ui.modeOverwrite, 'Edit to gibberish first, then delete'),
    h('div', { className: 'section' }, 'Filters'),
    h('label', {}, 'Only older than (days, 0 = all)', ui.days),
    h('label', {}, 'Only these subreddits (space separated, blank = all)', ui.subs),
    label(ui.dry, 'Dry run (preview only, deletes nothing)'),
    h('div', {}, ui.start, ' ', ui.stop),
    ui.log);

  const host = h('div', { id: 'rw-panel' });
  const root = host.attachShadow({ mode: 'open' });
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS);
    root.adoptedStyleSheets = [sheet];
  } catch {
    root.append(h('style', { textContent: CSS }));
  }
  root.append(panel);

  function log(msg) {
    console.log('[reddit-profile-wipe]', msg);
    const line = h('div', { textContent: msg });
    if (msg.startsWith('deleted')) line.className = 'ok';
    else if (msg.startsWith('FAILED') || msg.startsWith('Error')) line.className = 'fail';
    else if (msg.startsWith('would delete')) line.className = 'preview';
    ui.log.append(line);
    while (ui.log.childElementCount > 500) ui.log.firstChild.remove();
    ui.log.scrollTop = ui.log.scrollHeight;
  }
  const setCount = n => { ui.count.textContent = `(${n} deleted)`; };

  ui.close.onclick = () => { panel.style.display = 'none'; }; // hides only; a running wipe keeps going
  ui.stop.onclick = () => { stopRequested = true; log('Stopping after current item...'); };
  const readUi = () => ({
    comments: ui.comments.checked,
    posts: ui.posts.checked,
    overwrite: ui.modeOverwrite.checked,
    dryRun: ui.dry.checked,
    olderThan: parseInt(ui.days.value, 10) || 0,
    subreddits: ui.subs.value.toLowerCase().split(/[\s,]+/).map(s => s.replace(/^\/?r\//, '')).filter(Boolean),
  });
  const writeUi = o => {
    ui.comments.checked = o.comments;
    ui.posts.checked = o.posts;
    ui.modeOverwrite.checked = o.overwrite;
    ui.modeDelete.checked = !o.overwrite;
    ui.dry.checked = o.dryRun;
    ui.days.value = String(o.olderThan || 0);
    ui.subs.value = (o.subreddits || []).join(' ');
  };

  async function startRun(opts, resume = null) {
    if (!opts.comments && !opts.posts) return log('Pick comments, posts, or both.');
    running = true; stopRequested = false;
    ui.start.disabled = true; ui.stop.disabled = false;
    try {
      await login();
      log(`Logged in as u/${me}`);
      if (resume && resume.user !== me) {
        log('The unfinished wipe was for a different account, so it was not resumed.');
        clearJob();
        return;
      }
      const what = [opts.comments && 'comments', opts.posts && 'posts'].filter(Boolean).join(' and ');
      const how = opts.overwrite ? 'Edit to gibberish, then delete' : 'Delete';
      if (!resume && !opts.dryRun && !confirm(`${how} ALL matching ${what} from u/${me}?\nThis cannot be undone.`)) {
        log('Cancelled.');
        return;
      }
      await run(opts, resume ? resume.total : 0);
      clearJob(); // finished or stopped on purpose
    } catch (e) {
      clearJob();
      log(`Error: ${e.message}`);
    } finally {
      running = false;
      ui.start.disabled = false; ui.stop.disabled = true;
    }
  }
  ui.start.onclick = () => startRun(readUi());

  document.body.append(host);

  // Start hidden behind a small button so it doesn't cover every page.
  if (!window.__RW_DEMO) {
    panel.style.display = 'none';
    const fab = h('button', { className: 'fab', textContent: 'Wipe' });
    fab.onclick = () => { panel.style.display = panel.style.display === 'none' ? '' : 'none'; };
    root.append(fab);
  }

  if (window.__RW_DEMO) { // used only by docs/demo.html to render the README screenshots
    window.__RW_DEMO_LOG = log;
    window.__RW_DEMO_COUNT = setCount;
    return;
  }
  const job = loadJob();
  if (job && !job.opts.dryRun && Date.now() - job.at < RESUME_WITHIN_MS) {
    writeUi(job.opts);
    panel.style.display = '';
    log(`Page reloaded. Resuming the wipe (${job.total} deleted so far)...`);
    startRun(job.opts, job);
    return;
  }
  if (job) clearJob();
  pageFetch('/api/me.json', { credentials: 'include' })
    .then(r => r.json())
    .then(r => log(r?.data?.name ? `Logged in as u/${r.data.name}.` : 'Not logged in yet: log in on this page, then click Start.'))
    .catch(() => {});
  log('Ready. Leave "Dry run" on to preview first, then untick it to delete.');
})();
