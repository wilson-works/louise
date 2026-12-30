// chat.js: the talk at the top of an agent's page. One part for every agent: this file and chat.css are the same in each office.
// Plain browser JavaScript; no framework, no build step.
//
// It holds no talk of its own. The page stands in a frame of the Workspace, and this file asks the Workspace around it for his
// talk with this agent: the same one as in the Messenger (Workspace, src/offices/frame/pageTalk.js, which says what may be asked).
// Nothing here knows a key, a sign-in or an address. When no Workspace answers, no box is shown: a box that nobody reads is worse
// than none.
//
//   Chat.mount(node, {
//     name, face,                 who he talks to, and the small picture beside each answer
//     who,                        only on a page with several people behind it: which of them this talk is with, as the Workspace knows him
//     words: { ask, hint, starters: [..], alone },   the agent's own lines: over the box, in the box, what to begin with, and what
//                                 stands here when the page is opened outside the Workspace ('' for nothing)
//     html(text),                 the page's own way from markdown to safe HTML; without one, plain() below
//     card(kind, id),             what a line such as [Budget warm-up](#made/<id>) shows: { title, about, href } or null while it is not known
//     fresh() })                  called when the agent said something new, so the page can read again what it made
//   -> { say(text), focus() }     puts words in the box, unsent; or only goes there
//
// What it looks like comes from chat.css, which takes its colors from the page: see the names at its top.
(function () {
  'use strict';

  const BUSY_MS = 1500;
  const REST_MS = 15000;
  const HELLO_MS = 2500;
  const MOST_MB = 20;
  const LETTERS = 20000;
  const DAY = 24 * 60 * 60 * 1000;
  const LINK = /\[([^\]\n]{1,160})\]\(#(made|order)\/([A-Za-z0-9_-]{4,120})\)/g;
  const ICON = {
    send: 'M5 12h14M13 6l6 6-6 6', clip: 'M20 11l-8.5 8.5a5 5 0 01-7-7L13 4a3.5 3.5 0 015 5l-8.5 8.5a2 2 0 01-3-3L14 7', large: 'M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5',
    small: 'M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5', gone: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', plus: 'M12 5v14M5 12h14', talks: 'M4 6h16M4 12h16M4 18h10', x: 'M6 6l12 12M18 6L6 18',
  };

  function el(tag, attrs, ...inside) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v === true ? '' : v);
    }
    n.append(...inside.flat(3).filter((x) => x !== null && x !== undefined && x !== false));
    return n;
  }
  function icon(name) {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: 20, height: 20, fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) s.setAttribute(k, v);
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', ICON[name]);
    s.append(p);
    return s;
  }
  const when = (iso) => { const d = new Date(iso); return Date.now() - d < DAY && d.getDate() === new Date().getDate() ? d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }); };
  const newKey = () => `page-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

  // ---------------------------------------------------------------- an agent's words, for a page without a reader of its own
  /** Markdown to HTML. Everything is escaped first, so nothing an agent writes can be more than the few tags made here. */
  function plain(text) {
    const esc = (t) => t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    const inline = (t) => esc(t)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*\w])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)"']+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
    const out = [];
    let kind = '';
    let held = [];
    const cells = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => inline(c.trim()));
    const flush = () => {
      if (kind === 'p') out.push(`<p>${held.map(inline).join('<br>')}</p>`);
      if (kind === 'ul' || kind === 'ol') out.push(`<${kind}>${held.map((i) => `<li>${inline(i)}</li>`).join('')}</${kind}>`);
      if (kind === 'table') {
        const [head, ...rows] = held.filter((r) => !/^\s*\|?\s*:?-{2,}/.test(r));
        if (head) out.push(`<table><tr>${cells(head).map((c) => `<th scope="col">${c}</th>`).join('')}</tr>${rows.map((r) => `<tr>${cells(r).map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>`);
      }
      kind = ''; held = [];
    };
    const take = (k, line) => { if (kind !== k) { flush(); kind = k; } held.push(line); };
    for (const line of text.split('\n')) {
      let m;
      if (!line.trim()) flush();
      else if (/^\s*\|.*\|\s*$/.test(line)) take('table', line);
      else if ((m = /^#{1,4}\s+(.+)$/.exec(line))) { flush(); out.push(`<h3>${inline(m[1])}</h3>`); }
      else if ((m = /^\s*[-*]\s+(.+)$/.exec(line))) take('ul', m[1]);
      else if ((m = /^\s*\d+[.)]\s+(.+)$/.exec(line))) take('ol', m[1]);
      else if (/^\s{2,}\S/.test(line) && (kind === 'ul' || kind === 'ol')) held[held.length - 1] += ` ${line.trim()}`;
      else take('p', line);
    }
    flush();
    return out.join('');
  }

  // ---------------------------------------------------------------- the Workspace around this page
  let n = 0;   // one count for the whole page: two talks on it never take each other's answer
  /** ask(what, more) to the page that holds this one, or null when none of the Workspace's answers. */
  async function around(who) {
    if (window.parent === window) return null;
    const waits = new Map();
    let from = null;   // the Workspace's own address, known from its first answer; nothing of his goes anywhere else
    window.addEventListener('message', (e) => {
      const d = e.data;
      if (e.source !== window.parent || !d || d.ww !== 'talk' || !waits.has(d.n) || (from && e.origin !== from)) return;
      from ||= e.origin;
      const { ok, no } = waits.get(d.n);
      waits.delete(d.n);
      if (d.ok) ok(d); else no(new Error(d.error || 'That did not work.'));
    });
    const ask = (what, more = {}, ms = 60000) => new Promise((ok, no) => {
      n += 1;
      const id = n;
      const late = setTimeout(() => { if (waits.delete(id)) no(new Error('Your Workspace did not answer. Try again.')); }, ms);
      const end = (f) => (x) => { clearTimeout(late); f(x); };
      waits.set(id, { ok: end(ok), no: end(no) });
      window.parent.postMessage({ ww: 'talk', n: id, ask: what, ...(who ? { who } : {}), ...more }, from || '*');   // only the hello, which says nothing, goes out before the address is known
    });
    try { const hello = await ask('hello', {}, HELLO_MS); return Object.assign(ask, { hello }); } catch { return null; }
  }

  // ---------------------------------------------------------------- the part
  function mount(node, o) {
    const w = { ask: '', hint: '', starters: [], alone: '', ...(o.words || {}) };
    const s = { chat: null, lines: [], busy: false, writing: '', doing: '', going: [], files: [], view: 'talk', chats: [], orders: new Map(), before: null, seen: 0, note: '', undo: null, sending: false };
    let ask = null;
    let timer = null;

    // The parts that stand
    const thread = el('ol', { class: 'ch-thread', 'aria-label': `Your talk with ${o.name}` });
    const more = el('button', { type: 'button', class: 'ch-more', hidden: true, onclick: () => older() }, 'Show what was said before');
    const scroll = el('div', { class: 'ch-scroll', tabindex: '0', role: 'region', 'aria-label': 'What was said', hidden: true }, more, thread);
    const past = el('div', { class: 'ch-past', hidden: true });
    const starters = el('ul', { class: 'ch-starters', 'aria-label': 'To begin with' });
    const said = el('p', { class: 'ch-said', role: 'status' });
    const box = el('textarea', { class: 'ch-box', rows: '3', maxlength: String(LETTERS), 'aria-label': `Write to ${o.name}`, placeholder: w.hint, enterkeyhint: 'send' });
    const files = el('ul', { class: 'ch-files', 'aria-label': 'Files to send', hidden: true });
    const picker = el('input', { type: 'file', multiple: true, hidden: true, onchange: (e) => { add(e.target.files); e.target.value = ''; } });
    const send = el('button', { type: 'submit', class: 'ch-send' }, 'Send', icon('send'));
    const form = el('form', { class: 'ch-form' }, box, files,
      el('div', { class: 'ch-row' }, el('button', { type: 'button', class: 'ch-quiet', onclick: () => picker.click() }, icon('clip'), 'Add a file'), picker, el('span', { class: 'ch-drop' }, 'or drop it here'), send));
    const bTalks = el('button', { type: 'button', class: 'ch-quiet', onclick: () => show(s.view === 'past' ? 'talk' : 'past') });
    const bNew = el('button', { type: 'button', class: 'ch-quiet', hidden: true, onclick: () => fresh() }, icon('plus'), 'New talk');
    const bLarge = el('button', { type: 'button', class: 'ch-quiet', onclick: () => (big.open ? big.close() : enlarge()) });
    const root = el('div', { class: 'chat' }, el('div', { class: 'ch-top' }, el('h2', { class: 'ch-h' }, w.ask || `Talk with ${o.name}`), bNew, bTalks, bLarge), past, scroll, form, starters, said);
    const big = el('dialog', { class: 'ch-large', 'aria-label': `Your talk with ${o.name}` });
    big.addEventListener('close', () => { node.append(root); label(); down(); bLarge.focus(); });
    document.body.append(big);

    function enlarge() { big.append(root); big.showModal(); label(); down(); box.focus(); }
    function label() {
      const on = big.open;
      bLarge.replaceChildren(icon(on ? 'small' : 'large'), on ? 'Make it small' : 'Open large');
      bTalks.replaceChildren(icon('talks'), s.view === 'past' ? 'Back to the talk' : 'Older talks');
      bNew.hidden = !(s.chat && s.lines.length);
    }
    const down = () => { scroll.scrollTop = scroll.scrollHeight; };
    const tell = (text, undo) => { s.note = text || ''; said.replaceChildren(...(text ? [text, ...(undo ? [' ', el('button', { type: 'button', class: 'ch-link', onclick: undo }, 'Undo')] : [])] : [])); };

    // ---- what was said
    /** Her words, with each made thing or order she names as a card under them. */
    function words(text) {
      const cards = [];
      const bare = text.replace(LINK, (all, title, kind, id) => { if (!cards.some((c) => c.id === id)) cards.push({ title, kind, id }); return `\u0001${title}\u0002`; })
        .split('\n').filter((l) => !/^\s*(?:[-*]\s*)?\u0001[^\u0002]*\u0002[.\s]*$/.test(l)).join('\n').replace(/[\u0001\u0002]/g, '').trim();
      const body = el('div', { class: 'ch-words' });
      if (bare) body.innerHTML = (o.html || plain)(bare.replace(/^(\s*[-*] )\[( |x)\] /gim, (all, dash, x) => `${dash}${x === ' ' ? '☐' : '☑'} `));
      for (const li of body.querySelectorAll('li')) if (/^\s*[☐☑]/.test(li.textContent)) li.className = 'ch-tick';
      return [bare && body, cards.map(card)];
    }
    function card({ title, kind, id }) {
      if (kind === 'order') return order(title, id);
      const c = o.card ? o.card(kind, id) : null;
      if (!c) return el('div', { class: 'ch-card' }, el('strong', {}, title), el('span', {}, 'It will be here in a moment.'));
      return el('a', { class: 'ch-card', href: c.href, onclick: () => { if (big.open) big.close(); } }, el('strong', {}, c.title || title), el('span', {}, c.about || ''), el('span', { class: 'ch-open' }, 'Open'));
    }
    function order(title, id) {
      const x = s.orders.get(id);
      if (!x) look(id);
      const notes = (x && x.notes) || [];
      const last = x && x.state === 'finished' ? null : notes[notes.length - 1];
      const before = last ? notes.slice(0, -1) : notes;
      return el('div', { class: 'ch-card ch-order', 'data-state': x ? x.state : 'at work' }, el('strong', {}, (x && x.title) || title), el('span', { class: 'ch-state' }, x ? x.state : 'at work'),
        last && el('p', {}, last.text),
        before.length > 0 && el('details', {}, el('summary', {}, last ? 'What was done so far' : 'What was done'), el('ol', {}, before.map((h) => el('li', {}, h.text)))),
        ask.hello.opens && el('button', { type: 'button', class: 'ch-link', onclick: () => ask('show', { order: id }).catch((e) => tell(e.message)) }, 'Open it in the Workspace'));
    }
    async function look(id) {
      try { s.orders.set(id, await ask('order', { id })); draw(); } catch (e) { console.debug('chat', 'an order was not read', e); }
    }

    let drawn = '';
    function draw() {
      const lines = s.lines.filter((l) => l.who !== 'office');
      const mark = JSON.stringify([lines.map((l) => [l.id, l.text, l.state]), s.going.map((g) => g.key), s.busy, s.writing, s.doing, [...s.orders], lines.map((l) => [...l.text.matchAll(LINK)].map(([, , k, id]) => k === 'made' && o.card && o.card(k, id)))]);
      if (mark === drawn) return;
      const stick = !drawn || scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 80;
      drawn = mark;
      let who = null;
      const line = (l, i, all) => {
        const first = l.who !== who;
        who = l.who;
        const last = !all[i + 1] || all[i + 1].who !== l.who;
        if (l.who === 'me') return el('li', { class: 'ch-me' }, el('div', { class: 'ch-bubble' }, el('p', {}, l.text), l.files && l.files.length > 0 && el('p', { class: 'ch-with' }, icon('clip'), l.files.join(', '))), last && el('span', { class: 'ch-at' }, l.sending ? 'Sending' : when(l.at)));
        return el('li', { class: 'ch-her' }, first ? el('img', { class: 'ch-face', src: o.face, alt: '', width: 36, height: 36 }) : el('span', { class: 'ch-face' }), el('div', {}, first && el('span', { class: 'vh' }, `${o.name}: `), words(l.text), last && !s.busy && el('span', { class: 'ch-at' }, when(l.at))));
      };
      const open = [...lines, ...s.going.map((g) => ({ ...g, who: 'me', sending: true, at: new Date().toISOString() }))];
      const items = open.map(line);
      if (s.busy || s.going.length) {
        items.push(el('li', { class: 'ch-her ch-now' }, who === 'agent' ? el('span', { class: 'ch-face' }) : el('img', { class: 'ch-face', src: o.face, alt: '', width: 36, height: 36 }),
          el('div', {}, s.writing && words(s.writing), el('p', { class: 'ch-work' }, `${o.name} is ${s.writing ? 'writing' : 'at work'}`, el('i', { 'aria-hidden': 'true' })), !s.writing && s.doing && el('p', { class: 'ch-doing' }, s.doing))));
      }
      thread.replaceChildren(...items);
      more.hidden = !s.before;
      paint();
      if (stick) down();
    }
    /** Which of the parts stand now. */
    function paint() {
      const has = s.lines.length > 0 || s.going.length > 0;
      past.hidden = s.view !== 'past';
      scroll.hidden = s.view === 'past' || !has;
      starters.hidden = s.view === 'past' || has || Boolean(box.value.trim());
      root.dataset.view = s.view === 'past' ? 'past' : has ? 'talk' : 'empty';
      label();
    }

    async function read() {
      if (!ask || !s.chat) return;
      const chat = s.chat;
      const r = await ask('read', { chat });
      if (chat !== s.chat) return;
      const known = new Set(r.lines.map((l) => l.id));
      const first = r.lines.length ? r.lines[0].n : Infinity;
      const early = s.lines.filter((l) => !known.has(l.id) && l.n < first);   // what he asked to see from before
      const news = r.lines.filter((l) => l.who === 'agent' && l.n > s.seen);
      s.lines = [...early, ...r.lines];
      if (!early.length) s.before = r.before;
      s.going = s.going.filter((g) => !r.lines.some((l) => l.who === 'me' && l.n > g.after));
      s.busy = r.busy;
      s.writing = r.writing;
      s.doing = r.doing || '';
      const top = Math.max(0, ...r.lines.map((l) => l.n));
      if (top > s.seen) { s.seen = top; ask('seen', { chat, n: top }).catch((e) => console.debug('chat', 'not marked as read', e)); }
      draw();
      if (news.length && o.fresh) await o.fresh();
      for (const [id, x] of s.orders) if (x.state !== 'finished' && x.state !== 'stopped') look(id);
      draw();
    }
    async function older() {
      const r = await ask('read', { chat: s.chat, before: s.before });
      const from = scroll.scrollHeight;
      s.lines = [...r.lines, ...s.lines];
      s.before = r.before;
      draw();
      scroll.scrollTop = scroll.scrollHeight - from;
    }
    function soon(ms) {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        if (!document.hidden) { try { await read(); if (s.note === 'away') tell(''); } catch (e) { console.debug('chat', 'the talk was not read', e); } }
        soon(s.busy || s.going.length ? BUSY_MS : REST_MS);
      }, ms);
    }
    document.addEventListener('visibilitychange', () => { if (!document.hidden && ask) soon(0); });

    // ---- his words
    function add(list) {
      for (const f of list) {
        if (f.size > MOST_MB * 1024 * 1024) tell(`${f.name} is too big: ${MOST_MB} MB at most.`);
        else s.files.push(f);
      }
      showFiles();
    }
    function showFiles() {
      files.hidden = !s.files.length;
      files.replaceChildren(...s.files.map((f) => el('li', {}, icon('clip'), el('span', {}, f.name), el('button', { type: 'button', class: 'ch-x', 'aria-label': `Leave out ${f.name}`, onclick: () => { s.files = s.files.filter((x) => x !== f); showFiles(); box.focus(); } }, icon('x')))));
    }
    const grow = () => { box.style.height = 'auto'; box.style.height = `${Math.min(box.scrollHeight + 2, 360)}px`; };
    const DRAFT = `chat:${o.name}`;
    const keep = (v) => { try { if (v) sessionStorage.setItem(DRAFT, v); else sessionStorage.removeItem(DRAFT); } catch { /* a browser that keeps nothing */ } };
    box.addEventListener('input', () => { grow(); keep(box.value); paint(); });
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = box.value.trim();
      if (s.sending) return;
      if (!text) { if (s.files.length) tell('Add a few words to send with it.'); box.focus(); return; }
      const mine = s.files;
      const key = newKey();
      s.sending = true;
      send.disabled = true;
      tell('');
      show('talk');
      s.going.push({ key, text, files: mine.map((f) => f.name), after: Math.max(0, ...s.lines.map((l) => l.n)) });
      box.value = ''; keep(''); grow(); s.files = []; showFiles(); draw(); down();
      try {
        const ids = [];
        for (const f of mine) ids.push((await ask('file', { file: f }, 180000)).id);
        if (!s.chat) s.chat = (await ask('start')).chat;
        s.chat = (await ask('send', { chat: s.chat, text, files: ids, key })).chat;
        s.busy = true;
        soon(300);
      } catch (err) {
        s.going = s.going.filter((g) => g.key !== key);
        if (!box.value) { box.value = text; keep(text); grow(); }
        s.files = [...mine, ...s.files]; showFiles(); draw(); paint();
        tell(`${err.message} Your words are still here.`);
      } finally { s.sending = false; send.disabled = false; }
    });
    // A file dropped anywhere on the talk is taken by it, and not opened by the browser.
    root.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); root.classList.add('over'); } });
    root.addEventListener('dragleave', (e) => { if (!root.contains(e.relatedTarget)) root.classList.remove('over'); });
    root.addEventListener('drop', (e) => { root.classList.remove('over'); if (e.dataTransfer.files.length) { e.preventDefault(); add(e.dataTransfer.files); box.focus(); } });
    box.addEventListener('paste', (e) => { if (e.clipboardData && e.clipboardData.files.length) add(e.clipboardData.files); });

    // ---- older talks
    async function show(view) {
      s.view = view;
      paint();
      if (view !== 'past') { down(); return; }
      if (!past.children.length) past.replaceChildren(el('p', { class: 'ch-none' }, 'Getting your talks'));
      try { s.chats = (await ask('chats')).chats; list(); } catch (e) { past.replaceChildren(el('p', { class: 'ch-none' }, e.message)); }
    }
    function list() {
      const rows = s.chats.map((c) => el('li', { 'aria-current': c.id === s.chat ? 'true' : undefined },
        el('button', { type: 'button', class: 'ch-pick', onclick: () => pick(c.id) }, el('strong', {}, c.title || 'A talk'), el('span', {}, c.busy ? `${o.name} is at work in it` : when(c.at))),
        el('button', { type: 'button', class: 'ch-gone', 'aria-label': `Delete: ${c.title || 'a talk'}`, title: 'Delete', onclick: () => remove(c) }, icon('gone'))));
      past.replaceChildren(rows.length ? el('ul', { 'aria-label': 'Older talks' }, rows) : el('p', { class: 'ch-none' }, 'No talks yet. What you write here is kept, and you find it here again.'));
    }
    async function pick(id) {
      Object.assign(s, { chat: id, lines: [], going: [], before: null, busy: false, writing: '', orders: new Map(), seen: 0 });
      drawn = '';
      tell('');
      await show('talk');
      try { await read(); } catch (e) { tell(e.message); }
      down();
      soon(s.busy ? BUSY_MS : REST_MS);
      box.focus();
    }
    async function remove(c) {
      try {
        const r = await ask('remove', { chats: [c.id] });
        if (!r.chats.length) { tell(`${o.name} is still at work in that talk, so it stays.`); return; }
        const was = s.chat === c.id;
        if (was) empty();
        s.chats = s.chats.filter((x) => x.id !== c.id);
        list();
        tell('Deleted.', async () => { try { await ask('back', { chats: [c.id] }); tell('It is back.'); if (was) s.chat = c.id; await show('past'); } catch (e) { tell(e.message); } });
        const at = past.querySelector('button');
        (at || box).focus();
      } catch (e) { tell(e.message); }
    }
    function empty() { Object.assign(s, { chat: null, lines: [], going: [], before: null, busy: false, writing: '', orders: new Map(), seen: 0 }); drawn = ''; thread.replaceChildren(); }
    function fresh() { empty(); tell(''); s.view = 'talk'; paint(); box.focus(); }

    const put = (text) => { s.view = 'talk'; box.value = text; keep(text); grow(); paint(); box.focus(); box.setSelectionRange(text.length, text.length); };
    starters.append(...w.starters.map((t) => el('li', {}, el('button', { type: 'button', onclick: () => put(t) }, t))));

    (async () => {
      ask = await around(o.who);
      if (!ask) {
        node.replaceChildren(...(w.alone && window.parent === window ? [el('p', { class: 'ch-alone' }, w.alone)] : []));
        node.hidden = !node.children.length;
        return;
      }
      node.replaceChildren(root);
      node.hidden = false;
      document.documentElement.dataset.talk = 'on';   // a page with an older chat of its own puts that one away while this one stands
      try { box.value = sessionStorage.getItem(DRAFT) || ''; } catch { /* a browser that keeps nothing */ }
      paint();
      grow();
      // The talk that goes on today stands here again; an older one is one press away.
      try {
        s.chats = (await ask('chats')).chats;
        const now = s.chats.find((c) => c.open) || null;
        if (now && (now.busy || Date.now() - Date.parse(now.at) < DAY / 2)) { s.chat = now.id; await read(); down(); }
      } catch (e) { tell(e.message); }
      soon(s.busy ? BUSY_MS : REST_MS);
    })();

    return { say: put, focus: () => box.focus() };
  }

  window.Chat = { mount };
})();
