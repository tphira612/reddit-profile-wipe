// ==UserScript==
// @name         Reddit Profile Wipe
// @namespace    reddit-profile-wipe
// @version      4.5.1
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
// @downloadURL  https://github.com/tphira612/reddit-profile-wipe/releases/latest/download/reddit-profile-wipe.user.js
// @updateURL    https://github.com/tphira612/reddit-profile-wipe/releases/latest/download/reddit-profile-wipe.user.js
// ==/UserScript==

// Adds a "Wipe" button to Reddit. It works with the account you are already logged in with and
// only ever talks to reddit.com: no passwords, no API keys, no outside servers, no tracking.
// Read the whole thing before installing; it's short.

(() => {
  'use strict';

  if (window.top !== window) return; // never inside iframes
  if (!/(^|\.)reddit\.com$/.test(location.hostname) && !window.__RW_DEMO) return;
  if (document.getElementById('rw-panel')) return;

  // Speed: as fast as Reddit allows *over time*, never in bursts.
  // Reddit gives each account a budget of requests per window (it reports "remaining" and "reset").
  // Spending it all at once trips a stricter anti-burst limit that blocks the whole site for a while,
  // so requests are spread evenly: gap = time left in the window / requests left. That is the
  // fastest steady pace that never runs out. Without budget info it starts slow and creeps faster.
  const MIN_GAP_MS = 1000;       // never more than 1 request per second
  const MAX_GAP_MS = 30000;
  const SAFETY_BUFFER = 10;      // requests left over for Reddit's own page and your browsing
  let gapMs = 2000;              // current gap between requests (adapts)
  let budgetShown = false;
  let strikes = 0;               // consecutive "too many requests" answers
  let quickStart = 4;            // the first few requests go at 1/sec so results show up right away
  const SORTS = ['new', 'top', 'controversial', 'hot']; // Reddit lists ~1000 items per sort

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  // Long waits end early if Stop is clicked.
  const waitFor = async ms => {
    const end = Date.now() + ms;
    while (Date.now() < end && !stopRequested) await sleep(Math.min(1000, end - Date.now()));
  };
  const mins = s => (s >= 90 ? `${Math.round(s / 60)} min` : `${Math.ceil(s)}s`);
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  // Greasemonkey 4 (and Firefox content scripts in general) must use the page's own fetch so
  // requests carry Reddit's origin and cookies. Tampermonkey / Violentmonkey use the normal one.
  const pageFetch = (typeof content !== 'undefined' && content && typeof content.fetch === 'function')
    ? content.fetch.bind(content)
    : window.fetch.bind(window);
  let modhash = '', me = '', lastReq = 0, stopRequested = false, running = false;

  // When Reddit says "too many requests", the end of the wait is stored in localStorage, so every
  // tab and every refresh respects it instead of hitting Reddit again (which extends the block).
  const COOLDOWN_KEY = 'reddit-profile-wipe:cooldown-until';
  const cooldownLeft = () => {
    try { return Math.max(0, Number(localStorage.getItem(COOLDOWN_KEY) || 0) - Date.now()); } catch { return 0; }
  };
  const setCooldown = ms => { try { localStorage.setItem(COOLDOWN_KEY, String(Date.now() + ms)); } catch { } };

  // A running wipe is saved in this tab's storage so a page refresh picks it back up.
  // sessionStorage survives a reload of the same tab but isn't shared with other tabs,
  // so two open Reddit tabs never run the same wipe twice.
  const JOB_KEY = 'reddit-profile-wipe:job';
  const RESUME_WITHIN_MS = 30 * 60 * 1000;
  const saveJob = (opts, total, user = me) => {
    try { sessionStorage.setItem(JOB_KEY, JSON.stringify({ opts, total, user, at: Date.now() })); } catch { }
  };
  const loadJob = () => {
    try { return JSON.parse(sessionStorage.getItem(JOB_KEY) || 'null'); } catch { return null; }
  };
  const clearJob = () => { try { sessionStorage.removeItem(JOB_KEY); } catch { } };

  // ---------- networking with rate-limit handling ----------
  async function waitOutCooldown() {
    const left = cooldownLeft();
    if (!left) return;
    log(`Reddit asked to slow down. Waiting ${mins(left / 1000)}, then continuing automatically. Keep this tab open, and avoid refreshing Reddit meanwhile.`);
    await waitFor(left + 500);
  }

  async function request(url, opts = {}) {
    // Rate-limit waits don't count as failed attempts: it just waits as long as Reddit asks.
    for (let attempt = 1; attempt <= 6; ) {
      if (stopRequested) throw new Error('stopped');
      await waitOutCooldown();
      if (stopRequested) throw new Error('stopped');
      const gap = lastReq + (quickStart > 0 ? MIN_GAP_MS : gapMs) - Date.now();
      if (quickStart > 0) quickStart--;
      if (gap > 0) await waitFor(gap);
      lastReq = Date.now();

      let res;
      try {
        res = await pageFetch(url, { credentials: 'include', ...opts });
      } catch (e) {
        log(`Network error, retrying in ${attempt * 5}s...`);
        await waitFor(attempt * 5000);
        attempt++;
        continue;
      }
      const remaining = parseFloat(res.headers.get('x-ratelimit-remaining'));
      const reset = parseFloat(res.headers.get('x-ratelimit-reset'));

      if (res.status === 429) {
        // Wait what Reddit says, or 1, 2, 4, 8... minutes (max 15) if it doesn't say.
        strikes++;
        const retryAfter = parseFloat(res.headers.get('retry-after'));
        const s = reset || retryAfter || Math.min(15 * 60, 60 * 2 ** (strikes - 1));
        setCooldown(s * 1000 + 2000);
        gapMs = clamp(gapMs * 2, MIN_GAP_MS, MAX_GAP_MS);
        continue; // waitOutCooldown() at the top of the loop explains and waits
      }
      if (res.status >= 500) {
        log(`Reddit error ${res.status}, retrying in ${attempt * 5}s...`);
        await waitFor(attempt * 5000);
        attempt++;
        continue;
      }
      if (res.status === 403 && location.hostname !== 'old.reddit.com') {
        throw new Error('Reddit refused the request (403). Open https://old.reddit.com and use the Wipe button there.');
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      strikes = 0;

      if (!isNaN(remaining) && !isNaN(reset)) {
        if (!budgetShown) {
          budgetShown = true;
          const used = parseFloat(res.headers.get('x-ratelimit-used'));
          const limit = Math.round(remaining + (isNaN(used) ? 0 : used));
          log(`Reddit's budget for this account: about ${limit} requests per window. Pacing evenly to stay under it.`);
        }
        const usable = remaining - SAFETY_BUFFER;
        if (usable <= 0) {
          setCooldown(reset * 1000 + 2000); // budget spent: wait for the refill
        } else {
          gapMs = clamp((reset * 1000) / usable, MIN_GAP_MS, MAX_GAP_MS);
        }
      } else {
        // No budget info: speed up a little after every success.
        gapMs = clamp(gapMs * 0.95, MIN_GAP_MS, MAX_GAP_MS);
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
        gapMs = clamp(gapMs * 2, MIN_GAP_MS, MAX_GAP_MS);
        setCooldown(wait * 1000);
        continue; // the next request waits out the cooldown and explains why
      }
      throw new Error(errors.map(e => e.join(': ')).join('; '));
    }
    throw new Error('still rate limited after several waits');
  }

  // ---------- reddit logic ----------
  async function login() {
    if (me && modhash) return; // already checked when the page loaded
    const r = await request('/api/me.json');
    modhash = r?.data?.modhash || '';
    me = r?.data?.name || '';
    if (!me || !modhash) throw new Error('Not logged in. Log in to Reddit in this browser and try again.');
  }

  // Reads one page (up to 100 items) of one of your profile lists.
  async function fetchPage(kind, sort, after) {
    let url = `/user/${me}/${kind}.json?limit=100&raw_json=1&sort=${sort}`;
    if (sort === 'top' || sort === 'controversial') url += '&t=all';
    if (after) url += `&after=${after}`;
    const page = await request(url);
    return { items: page.data.children.map(c => c.data), after: page.data.after };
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
    // Lists to read. "overview" (posts and comments together) comes first: for some accounts Reddit
    // returns an empty Comments list while Overview still has everything. Duplicates are skipped.
    const kinds = ['overview'];
    if (opts.comments) kinds.push('comments');
    if (opts.posts) kinds.push('submitted');
    const LABEL = { overview: 'your Overview', comments: 'comments', submitted: 'posts' };
    const cutoff = opts.olderThan > 0 ? Date.now() / 1000 - opts.olderThan * 86400 : Infinity;
    const subs = new Set(opts.subreddits);
    const failed = new Set();
    const removed = new Set(); // deleted this run (Reddit's list can show them for a moment)
    let total = startTotal;
    let listedAny = false;
    const EMPTY_HINT = 'Reddit returned empty lists for your profile, even though you are logged in. ' +
      'If your profile hides content from others (a "Showing all content" bar on your profile), set it to show everything ' +
      'in Settings > Profile, run the wipe, then switch it back. Otherwise please open an issue on GitHub.';
    setCount(total);
    if (!opts.dryRun) saveJob(opts, total);

    const matches = d =>
      (d.name.startsWith('t1_') ? opts.comments : opts.posts) &&
      d.author === me &&
      d.created_utc < cutoff &&
      (!subs.size || subs.has(d.subreddit.toLowerCase())) &&
      !failed.has(d.name) &&
      !removed.has(d.name);

    // Keep doing passes: deleting items lets older ones past the ~1000 cap appear.
    for (let pass = 1; !stopRequested; pass++) {
      const seen = new Set();
      let n = 0;
      let allListed = true;
      for (const kind of kinds) {
        for (const sort of SORTS) {
          if (stopRequested) break;
          // Page by page: each page is handled as soon as it arrives, so deleting starts within
          // seconds instead of after reading your whole history. Deleted items drop out of the
          // list, so the next read starts after the last item that is still there.
          let cursor = null, pageNo = 1, listed = 0, comments = 0;
          while (!stopRequested) {
            log(`Reading ${LABEL[kind]}${sort === 'new' ? '' : ` (${sort})`}, page ${pageNo}...`);
            const page = await fetchPage(kind, sort, cursor);
            const fresh = page.items.filter(d => !seen.has(d.name));
            listed += fresh.length;
            comments += fresh.filter(d => d.name.startsWith('t1_')).length;
            if (fresh.length) listedAny = true;
            let lastKept = null;
            for (const d of page.items) {
              if (stopRequested) break;
              if (seen.has(d.name)) { if (!removed.has(d.name)) lastKept = d.name; continue; }
              seen.add(d.name);
              if (!matches(d)) { lastKept = d.name; continue; }
              if (opts.dryRun) {
                log(`would delete  ${describe(d)}`);
                n++;
                lastKept = d.name;
                continue;
              }
              try {
                await wipe(d, opts.overwrite);
                removed.add(d.name);
                n++;
                total++;
                setCount(total);
                saveJob(opts, total);
                log(`deleted  ${describe(d)}`);
              } catch (e) {
                if (stopRequested) break;
                failed.add(d.name);
                lastKept = d.name;
                log(`FAILED  ${describe(d)} (${e.message})`);
              }
            }
            if (!page.after) break;                     // that was the last page
            if (!fresh.length) cursor = page.after;     // nothing new (Reddit's list can lag a moment): move on
            else if (lastKept) cursor = lastKept;       // continue after the last item still listed
            // else everything on the page was deleted: read the same spot again
            pageNo++;
          }
          if (sort === 'new' && pass === 1) {
            log(`Read ${listed} item(s) from ${LABEL[kind]} (${comments} comments, ${listed - comments} posts).`);
          }
          // Reddit lists at most ~1000 items per sort. If "new" had fewer, it covered everything,
          // so the other sort orders would only repeat it and waste requests.
          if (sort === 'new' && listed < 990) break;
          allListed = false; // needed the extra sort orders, so more may be hiding past the cap
        }
      }
      if (pass === 1 && !listedAny && startTotal === 0) log(`Note: ${EMPTY_HINT}`);
      if (opts.dryRun) { log(`Dry run: ${n} item(s) would be deleted.`); return; }
      if (n === 0 || allListed) break;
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
    if (!resume && !opts.dryRun) {
      // Ask before anything is saved, so a refresh can never skip this question.
      const what = [opts.comments && 'comments', opts.posts && 'posts'].filter(Boolean).join(' and ');
      const how = opts.overwrite ? 'Edit to gibberish, then delete' : 'Delete';
      if (!confirm(`${how} ALL matching ${what} from ${me ? 'u/' + me : 'your account'}?\nThis cannot be undone.`)) {
        log('Cancelled.');
        return;
      }
    }
    running = true; stopRequested = false;
    ui.start.disabled = true; ui.stop.disabled = false;
    // Saved right away, so a refresh even during the first rate-limit wait resumes the run.
    saveJob(opts, resume ? resume.total : 0, resume ? resume.user : me);
    try {
      await login();
      if (resume && resume.user && resume.user !== me) {
        log('The unfinished wipe was for a different account, so it was not resumed.');
        clearJob();
        return;
      }
      await run(opts, resume ? resume.total : 0);
      clearJob(); // finished or stopped on purpose
    } catch (e) {
      clearJob();
      log(stopRequested ? 'Stopped.' : `Error: ${e.message}`);
    } finally {
      running = false;
      ui.start.disabled = false; ui.stop.disabled = true;
      updateVisibility();
    }
  }
  ui.start.onclick = () => startRun(readUi());

  // ---------- show only on your own profile; remember the panel across refreshes ----------
  const OPEN_KEY = 'reddit-profile-wipe:open';
  const OPTS_KEY = 'reddit-profile-wipe:opts';
  const ME_KEY = 'reddit-profile-wipe:me';
  const store = {
    get: k => { try { return JSON.parse(sessionStorage.getItem(k) || 'null'); } catch { return null; } },
    set: (k, v) => { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch { } },
  };
  const fab = h('button', { className: 'fab', textContent: 'Wipe' });
  const onOwnProfile = () => {
    let saved = null; try { saved = localStorage.getItem(ME_KEY); } catch { }
    const name = me || store.get(ME_KEY) || saved;
    const m = location.pathname.match(/^\/(?:user|u)\/([^/]+)/i);
    return !!(name && m && m[1].toLowerCase() === name.toLowerCase());
  };
  const setOpen = open => { panel.style.display = open ? '' : 'none'; store.set(OPEN_KEY, open); };
  function updateVisibility() {
    if (window.__RW_DEMO) return;
    const show = running || onOwnProfile();
    fab.style.display = show ? '' : 'none';
    if (!show) panel.style.display = 'none';
    else if (store.get(OPEN_KEY)) panel.style.display = '';
  }
  fab.onclick = () => setOpen(panel.style.display === 'none');
  ui.close.onclick = () => setOpen(false); // hides only; a running wipe keeps going
  // Remember the chosen options so a refresh doesn't reset them.
  panel.addEventListener('change', () => store.set(OPTS_KEY, readUi()));
  panel.addEventListener('input', () => store.set(OPTS_KEY, readUi()));

  document.body.append(host);

  if (window.__RW_DEMO) { // used only by docs/demo.html to render the README screenshots
    window.__RW_DEMO_LOG = log;
    window.__RW_DEMO_COUNT = setCount;
    window.__RW_DEMO_FAB = () => { panel.style.display = 'none'; root.append(fab); };
    return;
  }
  root.append(fab);
  panel.style.display = 'none';
  fab.style.display = 'none';
  const savedOpts = store.get(OPTS_KEY);
  if (savedOpts) writeUi(savedOpts);
  // Reddit's new site changes pages without reloading, so keep checking where we are.
  setInterval(updateVisibility, 700);

  // Checks who is logged in. Respects any cooldown, and never retries quickly while Reddit is
  // saying "too many requests".
  const lookUpMe = async () => {
    const left = cooldownLeft();
    if (left) {
      log(`Reddit asked to slow down. Waiting ${mins(left / 1000)} before checking your login...`);
      return setTimeout(lookUpMe, left + 1000);
    }
    try {
      const res = await pageFetch('/api/me.json', { credentials: 'include' });
      if (res.status === 429) {
        const s = parseFloat(res.headers.get('x-ratelimit-reset')) || parseFloat(res.headers.get('retry-after')) || 120;
        setCooldown(s * 1000 + 2000);
        return lookUpMe();
      }
      const r = await res.json();
      if (r?.data?.name && r.data.modhash) {
        me = r.data.name; modhash = r.data.modhash; store.set(ME_KEY, me);
        try { localStorage.setItem(ME_KEY, me); } catch { }
        log(`Logged in as u/${me}.`);
      } else {
        log('Not logged in yet: log in, go to your profile, then click Start.');
      }
      updateVisibility();
    } catch {
      setTimeout(lookUpMe, 60000);
    }
  };

  const job = loadJob();
  if (job && Date.now() - job.at < RESUME_WITHIN_MS) {
    writeUi(job.opts);
    store.set(OPEN_KEY, true);
    panel.style.display = '';
    log(job.opts.dryRun
      ? 'Page reloaded. Restarting the dry run...'
      : `Page reloaded. Resuming the wipe (${job.total} deleted so far)...`);
    startRun(job.opts, job);
    updateVisibility();
    return;
  }
  if (job) clearJob();
  lookUpMe();
  log('Ready. Leave "Dry run" on to preview first, then untick it to delete.');
})();
