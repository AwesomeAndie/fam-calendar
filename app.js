(function () {
  'use strict';

  const cfg = window.APP_CONFIG || {};
  const root = document.getElementById('app');
  if (!cfg.SUPABASE_URL || !cfg.SUPABASE_KEY || /PASTE/.test(cfg.SUPABASE_URL + cfg.SUPABASE_KEY)) {
    root.innerHTML = '<main class="card narrow"><h1>Almost there</h1><p>Open <code>config.js</code> and paste in your Supabase Project URL and publishable key, then save.</p></main>';
    return;
  }
  const db = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_KEY);

  /* ---------- helpers ---------- */
  const PALETTE = ['#F4A6A6', '#F9C58D', '#F6E27F', '#B5E48C', '#8FD9C6', '#8EC5F5', '#B9A7F0', '#F2A9D8', '#C9B79C', '#B8C0CC'];
  const W0 = 6, W1 = 23; // availability window: 6 AM to 11 PM
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = n => String(n).padStart(2, '0');
  const dstr = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const parseD = s => { const p = s.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); };
  const sod = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const som = d => new Date(d.getFullYear(), d.getMonth(), 1);
  const sameDay = (a, b) => dstr(a) === dstr(b);
  const tfmt = d => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const dfmt = (d, o) => d.toLocaleDateString([], o || { weekday: 'long', month: 'long', day: 'numeric' });
  const minfmt = m => tfmt(new Date(2000, 0, 1, 0, m));
  const ok = r => { if (r.error) throw r.error; return r.data; };
  const member = id => S.members.find(m => m.user_id === id);

  function toast(msg) {
    const t = document.createElement('div');
    t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 3200);
  }

  /* ---------- state ---------- */
  const S = {
    loading: true, session: null, me: null, family: null, members: [], events: [], tasks: [],
    tab: 'calendar', month: som(new Date()), selected: sod(new Date()), availDate: sod(new Date()),
    sel: new Set(), availView: 'day', canCreate: false, showEventForm: false, acceptingTask: null,
    mode: 'signin', notice: '', join: null, pickingColor: false, range: null, channel: null, startedFor: null
  };

  /* ---------- data ---------- */
  async function loadEvents() {
    const b = som(S.month);
    const s = new Date(b.getFullYear(), b.getMonth() - 1, 1);
    const e = new Date(b.getFullYear(), b.getMonth() + 2, 1);
    S.range = { s, e };
    S.events = ok(await db.from('family_calendar').select('*')
      .lt('starts_at', e.toISOString()).gt('ends_at', s.toISOString()).order('starts_at'));
  }
  async function loadTasks() { S.tasks = ok(await db.from('tasks').select('*').order('created_at', { ascending: false })); }
  async function loadMembers() { S.members = ok(await db.from('members').select('*').order('display_name')); }

  async function start() {
    S.loading = true; render();
    try {
      const me = ok(await db.from('members').select('*').eq('user_id', S.session.user.id).maybeSingle());
      S.me = me;
      if (me) {
        S.family = ok(await db.from('families').select('*').eq('id', me.family_id).single());
        await Promise.all([loadMembers(), loadTasks(), loadEvents()]);
        subscribe();
      } else {
        S.canCreate = !!ok(await db.rpc('can_create_family'));
      }
    } catch (err) { toast(err.message || 'Could not load your data'); }
    S.loading = false; render();
  }

  let timer;
  function refreshSoon() { clearTimeout(timer); timer = setTimeout(refresh, 400); }
  async function refresh() {
    if (!S.me) return;
    try { await Promise.all([loadMembers(), loadTasks(), loadEvents()]); } catch (e) { return; }
    const a = document.activeElement;
    const typing = a && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName);
    if (!typing && !S.showEventForm && !S.acceptingTask && !S.pickingColor) render();
  }
  function subscribe() {
    if (S.channel) return;
    S.channel = db.channel('family')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'events' }, refreshSoon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, refreshSoon)
      .subscribe();
    setInterval(refresh, 60000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  }

  /* ---------- views ---------- */
  function render() {
    let html;
    if (S.loading) html = '<p class="loading">Loading…</p>';
    else if (!S.session) html = renderLogin();
    else if (!S.me) html = renderOnboarding();
    else html = renderMain();
    root.innerHTML = html;
  }

  function renderLogin() {
    const up = S.mode === 'signup';
    return `<main class="card narrow">
      <h1>Family Calendar</h1>
      <p>Everyone’s plans and free time, in one place.</p>
      ${S.notice ? `<p class="msg">${esc(S.notice)}</p>` : ''}
      <form class="form" data-form="login">
        <label>Email<input type="email" name="email" required autocomplete="email"></label>
        <label>Password<input type="password" name="password" required minlength="6" autocomplete="${up ? 'new-password' : 'current-password'}"></label>
        <button class="btn primary">${up ? 'Create account' : 'Sign in'}</button>
      </form>
      <button class="link" data-act="togglemode">${up ? 'Already have an account? Sign in' : 'New here? Create an account'}</button>
    </main>`;
  }

  const swatches = (taken, current) => {
    const tk = (taken || []).map(x => String(x).toLowerCase());
    const free = PALETTE.filter(c => tk.indexOf(c.toLowerCase()) < 0);
    const pick = current && free.indexOf(current) >= 0 ? current : free[0];
    return `<div class="swatches" role="radiogroup" aria-label="Your calendar color">${PALETTE.map(c => {
      const t = tk.indexOf(c.toLowerCase()) >= 0;
      return `<label class="sw" style="--c:${c}" title="${t ? 'Already taken' : 'Pick this color'}"><input type="radio" name="color" value="${c}" ${c === pick ? 'checked' : ''} ${t ? 'disabled' : ''}><span></span></label>`;
    }).join('')}</div>`;
  };

  function renderOnboarding() {
    const create = S.canCreate ? `<section class="card"><h2>Start a new family</h2>
        <form class="form" data-form="create" style="background:none;border:0;padding:0">
          <label>Family name<input name="family" required maxlength="60" placeholder="The Santos family"></label>
          <label>Your name<input name="name" required maxlength="40"></label>
          <div><div class="sub" style="margin-bottom:6px">Your color</div>${swatches()}</div>
          <button class="btn primary">Create family</button>
        </form></section>` : '';
    const join = `<section class="card"><h2>Join with an invite code</h2>
        ${!S.join ? `<form class="form" data-form="joincode" style="background:none;border:0;padding:0">
          <label>Invite code<input name="code" required maxlength="20" autocapitalize="none" autocomplete="off"></label>
          <button class="btn primary">Continue</button></form>`
        : `<form class="form" data-form="join" style="background:none;border:0;padding:0">
          <input type="hidden" name="code" value="${esc(S.join.code)}">
          <p class="sub">Code accepted. Pick a color nobody else has.</p>
          <label>Your name<input name="name" required maxlength="40"></label>
          <div><div class="sub" style="margin-bottom:6px">Your color</div>${swatches(S.join.taken)}</div>
          <div class="actions"><button class="btn primary">Join family</button><button type="button" class="btn" data-act="joinback">Back</button></div></form>`}</section>`;
    return `<h1 style="margin-top:24px">${S.canCreate ? 'Welcome! Set up your family.' : 'Welcome! Join your family.'}</h1>
    ${S.canCreate ? '' : '<p class="sub">Ask whoever set up the calendar for the invite code.</p>'}
    <div class="${S.canCreate ? 'onboard' : 'onboard single'}">${create}${join}</div>
    <p style="text-align:center"><button class="link" data-act="signout">Sign out</button></p>`;
  }

  function renderMain() {
    const pending = S.tasks.filter(t => t.assigned_to === S.me.user_id && t.status === 'pending').length;
    const tabs = [['calendar', 'Calendar'], ['avail', 'Availability'], ['tasks', 'Tasks']];
    const body = S.tab === 'calendar' ? renderCalendar() : S.tab === 'avail' ? renderAvail() : renderTasks();
    return `<header class="top">
      <div><h1>${esc(S.family.name)}</h1>
        <p class="sub">Invite code: <code>${esc(S.family.invite_code)}</code>. Share it so family can join.</p></div>
      <div class="who"><span class="dot" style="--c:${esc(S.me.color)}"></span>${esc(S.me.display_name)}
        <button class="link" data-act="pickcolor">Change color</button><button class="link" data-act="signout">Sign out</button></div>
    </header>
    ${S.pickingColor ? colorPanel() : ''}
    <nav class="tabs" role="tablist">${tabs.map(t => `<button class="tab" role="tab" aria-selected="${S.tab === t[0]}" data-act="tab" data-id="${t[0]}">${t[1]}${t[0] === 'tasks' && pending ? `<span class="badge">${pending}</span>` : ''}</button>`).join('')}</nav>
    ${body}`;
  }

  function colorPanel() {
    const taken = S.members.filter(m => m.user_id !== S.me.user_id).map(m => m.color);
    return `<form class="form" data-form="color"><div class="sub">Pick your color. Faded ones belong to someone else.</div>${swatches(taken, S.me.color)}
      <div class="actions"><button class="btn primary small">Save color</button><button type="button" class="btn small" data-act="cancelcolor">Cancel</button></div></form>`;
  }

  /* --- calendar --- */
  function evsOn(day) {
    const a = sod(day), b = addDays(a, 1);
    return S.events.filter(e => new Date(e.starts_at) < b && new Date(e.ends_at) > a);
  }
  function dayEvents(day) {
    return evsOn(day).filter(e => !S.sel.size || S.sel.has(e.owner_id))
      .sort((x, y) => (y.all_day - x.all_day) || (new Date(x.starts_at) - new Date(y.starts_at)));
  }
  function filterChips() {
    const none = S.sel.size === 0;
    return `<button class="pill${none ? ' on' : ''}" data-act="everyone" aria-pressed="${none}">Everyone</button>` +
      S.members.map(m => { const on = S.sel.has(m.user_id);
        return `<button class="pill${on ? ' on' : ''}" data-act="pickperson" data-id="${m.user_id}" aria-pressed="${none || on}"><span class="dot" style="--c:${esc(m.color)}"></span>${esc(m.display_name)}</button>`; }).join('');
  }
  function visLabel(x, task) {
    if (x.visibility === 'everyone') return 'Everyone';
    if (x.visibility === 'selected') {
      const names = (x.shared_with || []).map(id => (member(id) || {}).display_name).filter(Boolean);
      return names.length ? 'Shared with ' + names.join(', ') : 'Specific people';
    }
    return task ? 'Only the people involved' : 'Just me';
  }
  function visFields(task) {
    const others = S.members.filter(m => m.user_id !== S.me.user_id);
    return `<fieldset class="vis"><legend>Who can see this ${task ? 'task' : 'event'}?</legend>
      <label class="check"><input type="radio" name="vis" value="everyone" checked> Everyone in the family</label>
      <label class="check"><input type="radio" name="vis" value="selected"> Specific people</label>
      <div class="pick-people">${others.length ? others.map(m => `<label class="check"><input type="checkbox" name="with" value="${m.user_id}"><span class="dot" style="--c:${esc(m.color)}"></span>${esc(m.display_name)}</label>`).join('') : '<span class="sub">No one else has joined yet.</span>'}</div>
      <label class="check"><input type="radio" name="vis" value="private"> ${task ? 'Only me and the person it’s assigned to' : 'Just me'}</label>
      <p class="sub">${task ? 'People who aren’t chosen won’t see this task at all.' : 'Everyone can still see that you’re busy, but only chosen people see the details.'}</p></fieldset>`;
  }

  function renderCalendar() {
    const first = som(S.month), gridStart = addDays(first, -first.getDay()), today = sod(new Date());
    const filters = filterChips();
    let cells = '';
    for (let i = 0; i < 42; i++) {
      const d = addDays(gridStart, i), evs = dayEvents(d);
      const shown = evs.slice(0, 3).map(e => `<span class="chip" style="--c:${esc((member(e.owner_id) || {}).color || '#888')}"><span class="t">${esc(e.title)}</span></span>`).join('');
      cells += `<button class="cell${d.getMonth() !== first.getMonth() ? ' other' : ''}${sameDay(d, today) ? ' today' : ''}${sameDay(d, S.selected) ? ' sel' : ''}" data-act="pickday" data-id="${dstr(d)}" aria-label="${esc(dfmt(d))}, ${evs.length} events">
        <span class="num">${d.getDate()}</span><span class="evs">${shown}${evs.length > 3 ? `<span class="more">+${evs.length - 3} more</span>` : ''}</span></button>`;
    }
    const evs = dayEvents(S.selected);
    return `<div class="chips" aria-label="Show or hide family members">${filters}</div>
    <div class="layout"><div>
      <div class="nav"><h2>${esc(dfmt(first, { month: 'long', year: 'numeric' }))}</h2>
        <button class="btn small" data-act="prevmonth" aria-label="Previous month">Back</button>
        <button class="btn small" data-act="today">Today</button>
        <button class="btn small" data-act="nextmonth" aria-label="Next month">Next</button></div>
      <div class="cal"><div class="dow">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => `<div>${d}</div>`).join('')}</div><div class="days">${cells}</div></div>
    </div>
    <aside class="day"><div class="day-head"><h2>${esc(dfmt(S.selected))}</h2><button class="btn primary small" data-act="newevent">Add event</button></div>
      ${S.showEventForm ? eventForm() : ''}
      ${evs.length ? evs.map(eventRow).join('') : '<p class="empty">Nothing planned for this day. Add an event to get started.</p>'}
    </aside></div>`;
  }

  function eventForm() {
    const d = dstr(S.selected);
    return `<form class="form" data-form="event">
      <label>Title<input name="title" required maxlength="120" placeholder="Dentist, soccer practice…"></label>
      <label class="check"><input type="checkbox" name="allday"> All day</label>
      <div class="grid2"><label>Starts<input type="date" name="sd" value="${d}" required></label><label class="timef">From<input type="time" name="st" value="09:00"></label></div>
      <div class="grid2"><label>Ends<input type="date" name="ed" value="${d}" required></label><label class="timef">To<input type="time" name="et" value="10:00"></label></div>
      <label>Location (optional)<input name="loc" maxlength="120"></label>
      ${visFields(false)}
      <div class="actions"><button class="btn primary">Save event</button><button type="button" class="btn" data-act="cancelevent">Cancel</button></div>
    </form>`;
  }

  function eventRow(e) {
    const o = member(e.owner_id) || { display_name: 'Someone', color: '#888' };
    const mine = e.owner_id === S.me.user_id;
    const s = new Date(e.starts_at), en = new Date(e.ends_at);
    const dm = { month: 'short', day: 'numeric' };
    const when = e.all_day ? 'All day' : sameDay(s, en) ? `${tfmt(s)} to ${tfmt(en)}` : `${dfmt(s, dm)} ${tfmt(s)} to ${dfmt(en, dm)} ${tfmt(en)}`;
    return `<div class="ev${e.is_masked ? ' masked' : ''}" style="--c:${esc(o.color)}">
      <div class="when">${esc(when)}</div>
      <div class="what"><strong>${esc(e.title)}</strong>${e.location ? `<span class="loc">${esc(e.location)}</span>` : ''}
        <span class="who-line">${esc(mine ? 'You' : o.display_name)}${mine ? ` (${esc(visLabel(e, false))})` : ''}</span></div>
      ${mine ? `<button class="link danger" data-act="delevent" data-id="${e.id}">Delete</button>` : '<span></span>'}</div>`;
  }

  /* --- availability --- */
  const pos = (a, b) => { const span = (W1 - W0) * 60; return `left:${(a - W0 * 60) / span * 100}%;width:${(b - a) / span * 100}%`; };
  function freeWindows(busy) {
    const m = busy.slice().sort((x, y) => x[0] - y[0]), out = []; let cur = W0 * 60;
    m.forEach(([a, b]) => { if (a - cur >= 30) out.push([cur, a]); cur = Math.max(cur, b); });
    if (W1 * 60 - cur >= 30) out.push([cur, W1 * 60]);
    return out;
  }
  function busyFor(day, uid) {
    const base = sod(day), mins = d => (d - base) / 60000;
    return evsOn(day).filter(e => !e.all_day && e.owner_id === uid)
      .map(e => [Math.max(mins(new Date(e.starts_at)), W0 * 60), Math.min(mins(new Date(e.ends_at)), W1 * 60), e]).filter(x => x[1] > x[0]);
  }
  function freeFor(day, members) {
    const all = [];
    members.forEach(m => busyFor(day, m.user_id).forEach(x => all.push([x[0], x[1]])));
    return freeWindows(all);
  }
  const freeText = f => f.length ? f.map(w => `${minfmt(w[0])} to ${minfmt(w[1])}`).join(', ') : 'No shared free time';
  const hoursText = m => (Math.round(m / 30) / 2) + 'h';
  const ticksHtml = () => `<div class="axis" aria-hidden="true">${[6, 9, 12, 15, 18, 21].map(h => `<span style="left:${(h - W0) / (W1 - W0) * 100}%">${minfmt(h * 60)}</span>`).join('')}</div>`;
  function allDayHtml(day, members) {
    const ids = new Set(members.map(m => m.user_id));
    const h = evsOn(day).filter(e => e.all_day && ids.has(e.owner_id)).map(e => {
      const o = member(e.owner_id) || {};
      return `<span class="chip" style="--c:${esc(o.color || '#888')}"><span class="t">${esc(o.display_name || '')}: ${esc(e.title)}</span></span>`;
    }).join('');
    return h ? `<div class="allday-line">${h}</div>` : '';
  }
  function trackRow(day, m, compact) {
    return `<div class="row${compact ? ' compact' : ''}"><div class="name"><span class="dot" style="--c:${esc(m.color)}"></span>${esc(m.display_name)}</div>
      <div class="track">${busyFor(day, m.user_id).map(x => `<span class="blk" style="${pos(x[0], x[1])};--c:${esc(m.color)}" title="${esc(x[2].title)}">${esc(x[2].title)}</span>`).join('')}</div></div>`;
  }
  function togetherRow(free, compact) {
    return `<div class="row together${compact ? ' compact' : ''}"><div class="name">Free together</div>
      <div class="track">${free.map(f => `<span class="blk" style="${pos(f[0], f[1])}">${!compact && f[1] - f[0] >= 90 ? 'Free' : ''}</span>`).join('')}</div></div>`;
  }

  function availDay(day, incl) {
    const free = freeFor(day, incl);
    return `${allDayHtml(day, incl)}${ticksHtml()}${incl.map(m => trackRow(day, m, false)).join('')}${togetherRow(free, false)}
      <p class="together-list">${free.length ? 'Free together: ' + esc(freeText(free)) : `No shared free time of 30 minutes or more between ${minfmt(W0 * 60)} and ${minfmt(W1 * 60)}.`}</p>`;
  }
  function availWeek(day, incl) {
    const ws = addDays(sod(day), -day.getDay()), today = sod(new Date());
    let h = ticksHtml();
    for (let i = 0; i < 7; i++) {
      const d = addDays(ws, i), free = freeFor(d, incl);
      h += `<div class="wday${sameDay(d, today) ? ' today' : ''}"><div class="wday-head">
        <button class="link" data-act="availday" data-id="${dstr(d)}"><strong>${esc(dfmt(d, { weekday: 'short', month: 'short', day: 'numeric' }))}</strong></button>
        <span class="meta">${esc(free.length ? 'Free together: ' + freeText(free) : 'No shared free time')}</span></div>
        ${allDayHtml(d, incl)}${incl.map(m => trackRow(d, m, true)).join('')}${togetherRow(free, true)}</div>`;
    }
    return h;
  }
  function availMonth(day, incl) {
    const first = som(day), gs = addDays(first, -first.getDay()), today = sod(new Date());
    let cells = '';
    for (let i = 0; i < 42; i++) {
      const d = addDays(gs, i), free = freeFor(d, incl);
      const best = free.reduce((mx, f) => Math.max(mx, f[1] - f[0]), 0);
      const cls = best >= 240 ? 'hi' : best >= 90 ? 'mid' : 'lo';
      cells += `<button class="mcell ${cls}${d.getMonth() !== first.getMonth() ? ' other' : ''}${sameDay(d, today) ? ' today' : ''}" data-act="availday" data-id="${dstr(d)}" aria-label="${esc(dfmt(d))}: ${best ? hoursText(best) + ' free together' : 'no shared free time'}">
        <span class="num">${d.getDate()}</span><small>${best ? hoursText(best) + ' free' : 'Booked'}</small></button>`;
    }
    return `<p class="sub" style="margin:0 0 10px">Each day shows the longest stretch when everyone selected is free between ${minfmt(W0 * 60)} and ${minfmt(W1 * 60)}. Select a day for details.</p>
      <div class="dow">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(x => `<div>${x}</div>`).join('')}</div><div class="mgrid">${cells}</div>`;
  }

  function renderAvail() {
    const day = S.availDate, v = S.availView;
    const incl = S.sel.size ? S.members.filter(m => S.sel.has(m.user_id)) : S.members;
    const ws = addDays(sod(day), -day.getDay());
    const title = v === 'day' ? dfmt(day) : v === 'week'
      ? `${dfmt(ws, { month: 'short', day: 'numeric' })} to ${dfmt(addDays(ws, 6), { month: 'short', day: 'numeric' })}`
      : dfmt(day, { month: 'long', year: 'numeric' });
    const label = { day: 'day', week: 'week', month: 'month' }[v];
    const seg = ['day', 'week', 'month'].map(x => `<button class="${v === x ? 'on' : ''}" data-act="availview" data-id="${x}" aria-pressed="${v === x}">${x[0].toUpperCase() + x.slice(1)}</button>`).join('');
    const body = !incl.length ? '<p class="empty">No family members yet.</p>' : v === 'day' ? availDay(day, incl) : v === 'week' ? availWeek(day, incl) : availMonth(day, incl);
    return `<div class="chips" aria-label="Whose availability to show">${filterChips()}</div>
    <section class="avail">
      <div class="nav"><h2>${esc(title)}</h2><div class="seg" role="group" aria-label="View">${seg}</div>
        <button class="btn small" data-act="availprev" aria-label="Previous ${label}">Back</button>
        <button class="btn small" data-act="availtoday">Today</button>
        <button class="btn small" data-act="availnext" aria-label="Next ${label}">Next</button></div>
      ${body}
    </section>`;
  }

  /* --- tasks --- */
  const STATUS = { pending: 'Waiting for reply', accepted: 'Accepted', declined: 'Declined', done: 'Done' };

  function taskCard(t, mine) {
    const from = member(t.created_by), to = member(t.assigned_to);
    const due = t.due_at ? ` Due ${esc(dfmt(new Date(t.due_at), { month: 'short', day: 'numeric' }))}.` : '';
    let actions = '';
    if (mine) {
      if (t.status === 'pending') actions = `<button class="btn small primary" data-act="accept" data-id="${t.id}">Accept</button>
        <button class="btn small" data-act="acceptcal" data-id="${t.id}">Accept and add to my calendar</button>
        <button class="btn small" data-act="decline" data-id="${t.id}">Decline</button>`;
      else if (t.status === 'accepted') actions = `<button class="btn small primary" data-act="done" data-id="${t.id}">Mark done</button>` +
        (t.event_id ? '<span class="meta">On your calendar</span>' : `<button class="btn small" data-act="acceptcal" data-id="${t.id}">Add to my calendar</button>`);
    } else {
      actions = `<button class="link danger" data-act="deltask" data-id="${t.id}">Delete</button>`;
    }
    const calForm = S.acceptingTask === t.id ? taskCalForm(t) : '';
    const who = mine ? `From ${esc(t.created_by === S.me.user_id ? 'you' : (from ? from.display_name : 'someone'))}.` : `For ${esc(to ? to.display_name : 'someone')}.`;
    return `<div class="task"><strong>${esc(t.title)}</strong>
      ${t.description ? `<span>${esc(t.description)}</span>` : ''}
      <span class="meta">${who}${due} <span class="status ${t.status}">${STATUS[t.status]}</span></span>
      <span class="meta">Visible to: ${esc(visLabel(t, true))}</span>
      <div class="actions">${actions}</div>${calForm}</div>`;
  }

  function taskCalForm(t) {
    const d = t.due_at ? dstr(new Date(t.due_at)) : dstr(new Date());
    return `<form class="form" data-form="taskcal"><input type="hidden" name="id" value="${t.id}">
      <label>Date<input type="date" name="d" value="${d}" required></label>
      <div class="grid2"><label>From<input type="time" name="st" value="09:00" required></label><label>To<input type="time" name="et" value="10:00" required></label></div>
      <div class="actions"><button class="btn primary small">Save to my calendar</button><button type="button" class="btn small" data-act="canceltaskcal">Cancel</button></div></form>`;
  }

  function renderTasks() {
    const me = S.me.user_id;
    const mine = S.tasks.filter(t => t.assigned_to === me);
    const open = mine.filter(t => t.status === 'pending' || t.status === 'accepted');
    const closed = mine.filter(t => t.status === 'done' || t.status === 'declined');
    const given = S.tasks.filter(t => t.created_by === me && t.assigned_to !== me);
    const others = S.tasks.filter(t => t.created_by !== me && t.assigned_to !== me);
    const opts = S.members.map(m => `<option value="${m.user_id}">${esc(m.display_name)}${m.user_id === me ? ' (me)' : ''}</option>`).join('');
    return `<div class="tasks">
      <section class="day"><h2>Assign a task</h2>
        <form class="form" data-form="task">
          <label>What needs doing?<input name="title" required maxlength="120" placeholder="Pick up groceries"></label>
          <label>Assign to<select name="to">${opts}</select></label>
          <label>Due date (optional)<input type="date" name="due"></label>
          <label>Notes (optional)<input name="notes" maxlength="300"></label>
          ${visFields(true)}
          <button class="btn primary">Assign task</button>
        </form></section>
      <div>
        <section class="group"><h2>For me</h2>${open.length ? open.map(t => taskCard(t, true)).join('') : '<p class="empty">No open tasks. Enjoy the quiet.</p>'}</section>
        <section class="group"><h2>I assigned</h2>${given.length ? given.map(t => taskCard(t, false)).join('') : '<p class="empty">Tasks you give to others show up here with their status.</p>'}</section>
        ${others.length ? `<section class="group"><h2>Shared with me</h2>${others.map(t => taskCard(t, null)).join('')}</section>` : ''}
        ${closed.length ? `<section class="group"><h3>Finished or declined</h3>${closed.map(t => taskCard(t, true)).join('')}</section>` : ''}
      </div></div>`;
  }

  /* ---------- actions ---------- */
  async function guard(fn) {
    try { await fn(); } catch (e) {
      const m = e.message || 'Something went wrong';
      toast(/duplicate key|already taken/i.test(m) ? 'That color is already taken. Pick another.' : m);
    }
  }
  const reload = async () => { await Promise.all([loadMembers(), loadTasks(), loadEvents()]); render(); };
  async function ensureAvail() { if (dstr(som(S.availDate)) !== dstr(S.month)) { S.month = som(S.availDate); await loadEvents(); } }
  function stepAvail(n) {
    const d = S.availDate;
    S.availDate = S.availView === 'day' ? addDays(d, n) : S.availView === 'week' ? addDays(d, 7 * n) : new Date(d.getFullYear(), d.getMonth() + n, 1);
  }

  root.addEventListener('click', e => {
    const t = e.target.closest('[data-act]');
    if (!t) return;
    const id = t.dataset.id;
    guard(async () => {
      switch (t.dataset.act) {
        case 'togglemode': S.mode = S.mode === 'signin' ? 'signup' : 'signin'; S.notice = ''; render(); break;
        case 'signout': await db.auth.signOut(); break;
        case 'joinback': S.join = null; render(); break;
        case 'pickcolor': S.pickingColor = true; render(); break;
        case 'cancelcolor': S.pickingColor = false; render(); break;
        case 'tab': S.tab = id; render(); break;
        case 'pickday': S.selected = parseD(id); S.showEventForm = false; render(); break;
        case 'prevmonth': S.month = new Date(S.month.getFullYear(), S.month.getMonth() - 1, 1); await loadEvents(); render(); break;
        case 'nextmonth': S.month = new Date(S.month.getFullYear(), S.month.getMonth() + 1, 1); await loadEvents(); render(); break;
        case 'today': S.month = som(new Date()); S.selected = sod(new Date()); await loadEvents(); render(); break;
        case 'pickperson':
          if (!S.sel.size) S.sel = new Set([id]); else if (S.sel.has(id)) S.sel.delete(id); else S.sel.add(id);
          render(); break;
        case 'everyone': S.sel = new Set(); render(); break;
        case 'newevent': S.showEventForm = true; render(); break;
        case 'cancelevent': S.showEventForm = false; render(); break;
        case 'delevent':
          if (!confirm('Delete this event?')) return;
          ok(await db.from('events').delete().eq('id', id)); toast('Event deleted'); await reload(); break;
        case 'availprev': stepAvail(-1); await ensureAvail(); render(); break;
        case 'availnext': stepAvail(1); await ensureAvail(); render(); break;
        case 'availtoday': S.availDate = sod(new Date()); await ensureAvail(); render(); break;
        case 'availview': S.availView = id; if (id === 'month') S.availDate = som(S.availDate); await ensureAvail(); render(); break;
        case 'availday': S.availDate = parseD(id); S.availView = 'day'; await ensureAvail(); render(); break;
        case 'accept': ok(await db.rpc('accept_task', { p_task_id: id, p_add_to_calendar: false })); toast('Task accepted'); await reload(); break;
        case 'acceptcal': S.acceptingTask = id; render(); break;
        case 'canceltaskcal': S.acceptingTask = null; render(); break;
        case 'decline': ok(await db.from('tasks').update({ status: 'declined' }).eq('id', id)); await reload(); break;
        case 'done': ok(await db.from('tasks').update({ status: 'done' }).eq('id', id)); toast('Marked done'); await reload(); break;
        case 'deltask':
          if (!confirm('Delete this task?')) return;
          ok(await db.from('tasks').delete().eq('id', id)); await reload(); break;
      }
    });
  });

  root.addEventListener('change', e => {
    if (e.target.name === 'allday') e.target.closest('form').classList.toggle('allday', e.target.checked);
    if (e.target.name === 'vis') e.target.closest('form').classList.toggle('vis-selected', e.target.value === 'selected');
  });

  root.addEventListener('submit', e => {
    e.preventDefault();
    const f = e.target, fd = new FormData(f), v = Object.fromEntries(fd), kind = f.dataset.form;
    guard(async () => {
      if (kind === 'login') {
        if (S.mode === 'signup') {
          const r = await db.auth.signUp({ email: v.email, password: v.password });
          if (r.error) throw r.error;
          if (!r.data.session) { S.notice = 'Account created. Check your email to confirm, then sign in.'; S.mode = 'signin'; render(); }
        } else {
          const r = await db.auth.signInWithPassword({ email: v.email, password: v.password });
          if (r.error) throw r.error;
        }
      } else if (kind === 'create') {
        ok(await db.rpc('create_family', { p_family_name: v.family.trim(), p_display_name: v.name.trim(), p_color: v.color }));
        S.startedFor = null; await start();
      } else if (kind === 'joincode') {
        const taken = ok(await db.rpc('family_taken_colors', { p_invite_code: v.code }));
        if (!taken) throw new Error('That invite code wasn’t found. Check it and try again.');
        S.join = { code: v.code, taken }; render();
      } else if (kind === 'join') {
        if (!v.color) throw new Error('Pick a color first.');
        ok(await db.rpc('join_family', { p_invite_code: v.code, p_display_name: v.name.trim(), p_color: v.color }));
        S.join = null; S.startedFor = null; await start();
      } else if (kind === 'color') {
        if (!v.color) throw new Error('Pick a color first.');
        ok(await db.from('members').update({ color: v.color }).eq('user_id', S.me.user_id));
        S.me.color = v.color; S.pickingColor = false; toast('Color updated'); await reload();
      } else if (kind === 'event') {
        const all = !!v.allday;
        const s = all ? new Date(v.sd + 'T00:00') : new Date(v.sd + 'T' + v.st);
        const en = all ? new Date(v.ed + 'T23:59') : new Date(v.ed + 'T' + v.et);
        if (!(en >= s)) throw new Error('The end needs to be after the start.');
        const vis = v.vis || 'everyone', withIds = fd.getAll('with');
        if (vis === 'selected' && !withIds.length) throw new Error('Pick at least one person, or choose Just me.');
        ok(await db.from('events').insert({
          family_id: S.me.family_id, owner_id: S.me.user_id, title: v.title.trim(), location: v.loc || null,
          starts_at: s.toISOString(), ends_at: en.toISOString(), all_day: all, visibility: vis, shared_with: vis === 'selected' ? withIds : []
        }));
        S.showEventForm = false; toast('Event added'); await reload();
      } else if (kind === 'task') {
        const tv = v.vis || 'everyone', tw = fd.getAll('with');
        if (tv === 'selected' && !tw.length) throw new Error('Pick at least one person, or choose the private option.');
        ok(await db.from('tasks').insert({
          family_id: S.me.family_id, created_by: S.me.user_id, assigned_to: v.to, title: v.title.trim(),
          description: v.notes || null, due_at: v.due ? new Date(v.due + 'T23:59').toISOString() : null,
          visibility: tv, shared_with: tv === 'selected' ? tw : []
        }));
        toast('Task assigned'); await reload();
      } else if (kind === 'taskcal') {
        const s = new Date(v.d + 'T' + v.st), en = new Date(v.d + 'T' + v.et);
        if (!(en > s)) throw new Error('The end needs to be after the start.');
        ok(await db.rpc('accept_task', { p_task_id: v.id, p_add_to_calendar: true, p_starts_at: s.toISOString(), p_ends_at: en.toISOString() }));
        S.acceptingTask = null; toast('Added to your calendar'); await reload();
      }
    });
  });

  /* ---------- boot ---------- */
  db.auth.onAuthStateChange((event, session) => {
    S.session = session;
    if (!session) { S.me = null; S.startedFor = null; S.loading = false; render(); return; }
    if (S.startedFor === session.user.id) return;
    S.startedFor = session.user.id;
    setTimeout(start, 0); // avoid calling Supabase inside its own auth callback
  });
})();
