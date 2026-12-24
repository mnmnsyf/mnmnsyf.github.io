(function () {
  const WD = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const WD1 = ['日', '一', '二', '三', '四', '五', '六'];
  const DAY = 864e5;
  const KIND = { due: '截止', todo: '待办', event: '安排', note: '备注' };
  const root = document.getElementById('root');
  const W = window.widget;
  let last = null;
  let selDay = null, anchor = null, lastToday = null;
  const unfold = {}; // which "已做完 N 件" lines are open

  const parse = s => { const p = String(s).split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]); };
  const iso = t => { const d = new Date(t); return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0'); };
  const md = t => { const d = new Date(t); return (d.getUTCMonth() + 1) + '/' + d.getUTCDate(); };
  const wd = t => WD[new Date(t).getUTCDay()];
  function todayLA() {
    try { return parse(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())); }
    catch (e) { return parse(iso(Date.now())); }
  }
  const monday = t => t - ((new Date(t).getUTCDay() + 6) % 7) * DAY;

  function el(tag, cls, txt) { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function linkish(tag, cls, url) {
    if (url && /^https:\/\//.test(url)) {
      const a = el('a', cls); a.addEventListener('click', e => { e.preventDefault(); W.open(url); }); a.title = '点开看详情'; return a;
    }
    return el(tag, cls);
  }
  function mins(t) {
    if (!t) return -1;
    const m = /(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?/i.exec(t); if (!m) return -1;
    let h = +m[1]; if (m[3]) { h %= 12; if (/pm/i.test(m[3])) h += 12; } return h * 60 + (+m[2] || 0);
  }
  const shortTime = t => {
    if (!t) return '';
    if (/am|pm/i.test(t)) return t.replace(/\s?(AM|PM)/i, (x, p) => p.toUpperCase() === 'AM' ? 'am' : 'pm');
    const m = mins(t); if (m < 0) return t;
    const h = Math.floor(m / 60), mm = m % 60;
    return (h % 12 || 12) + (mm ? ':' + String(mm).padStart(2, '0') : '') + (h < 12 ? 'am' : 'pm');
  };

  // ---- your ticks and notes live in the widget's own storage ----
  const store = () => (last && last.store) || {};
  // Save a value and use it straight away (the shell echoes it back a moment later).
  function put(k, v) { if (last) { const st = Object.assign({}, last.store || {}); st[k] = v; last.store = st; } W.set(k, v); }
  const ticks = () => store().ticks || {};
  const notes = () => store().notes || [];
  const isTicked = k => !!ticks()[k];
  function toggle(k) {
    const t = Object.assign({}, ticks());
    if (t[k]) delete t[k]; else t[k] = iso(todayLA());
    put('ticks', t);
  }
  function setView(k, v) { const v0 = Object.assign({}, store().view || {}); v0[k] = v; put('view', v0); }
  const view = () => store().view || {};

  // Tidy once a day: ticks older than 45 days, notes ticked before today.
  let tidied = '';
  function tidy(todayS) {
    if (tidied === todayS || !last || !last.store) return;
    tidied = todayS;
    const cut = iso(parse(todayS) - 45 * DAY);
    const t = Object.assign({}, ticks());
    const stale = n => { const v = t['i:qn-' + n.id]; return v && v < todayS; };
    const ns = notes().filter(n => !stale(n));
    notes().filter(stale).forEach(n => delete t['i:qn-' + n.id]);
    Object.keys(t).forEach(k => { if (typeof t[k] !== 'string' || t[k] < cut || (/^d:/.test(k) && k.slice(2, 12) < todayS)) delete t[k]; });
    if (ns.length !== notes().length) put('notes', ns);
    if (JSON.stringify(t) !== JSON.stringify(ticks())) put('ticks', t);
  }

  function render(s) {
    last = s;
    const zoom = s.zoom || 1;
    document.documentElement.style.zoom = zoom;
    const keepBox = document.getElementById('qn');
    const keep = keepBox ? { v: keepBox.value, f: document.activeElement === keepBox } : null;
    tipHide(); root.textContent = '';
    const D = s.data;

    if (!D) {
      const c = el('div', 'card msg');
      if (s.status === 'login') {
        c.appendChild(el('h2', null, '需要登录一次 Claude'));
        c.appendChild(el('p', null, '登录后会记住，以后不用再登。'));
        const b = el('span', 'btn', '登录'); b.onclick = () => W.login(); c.appendChild(b);
      } else if (s.status === 'error') {
        c.appendChild(el('h2', null, '暂时读不到任务板'));
        c.appendChild(el('p', null, '右键这张卡片，选「立刻刷新」再试一次。'));
      } else {
        c.appendChild(el('h2', null, '正在读取任务板…'));
        c.appendChild(el('p', null, '第一次要多等几秒。'));
      }
      root.appendChild(c); return fit();
    }

    const today = todayLA(), todayS = iso(today);
    tidy(todayS);
    const mode = view().mode === 'month' ? 'month' : 'week';

    // board items + your dated quick notes
    const items = (D.items || []).filter(i => i && i.date && i.title).map((i, k) => Object.assign({}, i, { id: i.id || 'item-' + k, kind: i.kind === 'class' ? 'event' : i.kind }));
    notes().forEach(n => { if (n.date) items.push({ id: 'qn-' + n.id, noteId: n.id, date: n.date, time: n.time || '', kind: n.kind || 'todo', title: '✎ ' + n.text }); });
    const tk = i => i.kind !== 'done' && isTicked('i:' + i.id);
    const on = t => items.filter(i => i.date === iso(t));
    const rangesOn = t => (D.ranges || []).filter(r => t >= parse(r.start) && t <= parse(r.end));
    const order = (a, b) => (a.kind === 'done' || tk(a)) - (b.kind === 'done' || tk(b)) || mins(a.time) - mins(b.time);
    const todays = on(today).slice().sort(order);
    const dues = items.filter(i => i.kind === 'due' && parse(i.date) >= today && !tk(i)).sort((a, b) => parse(a.date) - parse(b.date) || mins(a.time) - mins(b.time));

    // ---- row 1: date card + countdown card ----
    const row = el('div', 'row');
    const dc = el('div', 'card small');
    dc.appendChild(el('div', 'wd', wd(today)));
    dc.appendChild(el('div', 'big', String(new Date(today).getUTCDate())));
    dc.appendChild(el('div', 'sub', (new Date(today).getUTCMonth() + 1) + '月'));
    fxBadge(dc, D, todayS);
    const f = el('div', 'foot');
    const open = todays.filter(i => i.kind !== 'done' && !tk(i));
    const nowM = (() => { const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit', hour12: false }).formatToParts(new Date()); const g = k => +(p.find(x => x.type === k) || {}).value || 0; return (g('hour') % 24) * 60 + g('minute'); })();
    const next = open.find(i => mins(i.time) >= nowM);
    const rs = rangesOn(today);
    if (next) { f.appendChild(el('span', null, '接下来 ' + shortTime(next.time))); f.appendChild(el('b', null, next.title.replace(/（.*?）/g, ''))); }
    else if (rs.length) { f.appendChild(el('span', null, '这几天')); f.appendChild(el('b', null, rs[0].title)); }
    else f.appendChild(el('span', null, open.length ? '今天还有 ' + open.length + ' 件事' : '今天的事都做完了'));
    dc.appendChild(f);
    row.appendChild(dc);

    const d0 = dues[0];
    if (d0) {
      const cc = linkish('div', 'card small cd', d0.link);
      const days = Math.round((parse(d0.date) - today) / DAY);
      cc.appendChild(el('div', 'lab', '最近的截止'));
      const n = el('div', 'n');
      n.appendChild(el('div', 'big', days === 0 ? '今天' : String(days)));
      if (days > 0) n.appendChild(el('span', null, '天'));
      cc.appendChild(n);
      const ff = el('div', 'foot');
      ff.appendChild(el('div', 't', d0.title));
      ff.appendChild(el('span', null, wd(parse(d0.date)) + ' ' + md(parse(d0.date)) + (d0.time ? ' ' + d0.time : '')));
      cc.appendChild(ff);
      row.appendChild(cc);
    } else {
      const cc = el('div', 'card small cd clear');
      cc.appendChild(el('div', 'lab', '最近的截止'));
      cc.appendChild(el('div', 'big', '✓'));
      const ff = el('div', 'foot'); ff.appendChild(el('b', null, '眼前没有截止')); ff.appendChild(el('span', null, '慢慢推每天的事就好'));
      cc.appendChild(ff); row.appendChild(cc);
    }
    root.appendChild(row);

    // ---- today card: week / month strip on top, the picked day below ----
    if (selDay == null || lastToday !== today) { selDay = today; anchor = today; }
    lastToday = today;
    const wc = el('div', 'card cal');
    const wh = el('div', 'hd');
    let first, last7, label;
    if (mode === 'month') {
      const a = new Date(anchor), y = a.getUTCFullYear(), m = a.getUTCMonth();
      const m1 = Date.UTC(y, m, 1), mEnd = Date.UTC(y, m + 1, 0);
      first = monday(m1); last7 = monday(mEnd) + 6 * DAY;
      label = (m + 1) + '月';
      if (y !== new Date(today).getUTCFullYear()) label = y + '年' + label;
    } else {
      first = monday(anchor); last7 = first + 6 * DAY;
      label = first === monday(today) ? '本周' : first === monday(today) + 7 * DAY ? '下周' : first === monday(today) - 7 * DAY ? '上周' : md(first) + ' 这周';
    }
    const left = el('div', 'nav');
    left.appendChild(el('h2', null, label));
    const bPrev = el('span', 'arrow', '‹'), bNext = el('span', 'arrow', '›');
    bPrev.title = mode === 'month' ? '上个月' : '上一周'; bNext.title = mode === 'month' ? '下个月' : '下一周';
    bPrev.onclick = () => { anchor = shift(-1); render(last); };
    bNext.onclick = () => { anchor = shift(1); render(last); };
    left.appendChild(bPrev); left.appendChild(bNext);
    wh.appendChild(left);
    const seg = el('span', 'seg');
    [['week', '周'], ['month', '月']].forEach(([k, n]) => {
      const b = el('span', mode === k ? 'on' : '', n);
      b.onclick = () => { anchor = selDay; setView('mode', k); };
      seg.appendChild(b);
    });
    wh.appendChild(seg);
    wc.appendChild(wh);

    const grid = el('div', 'strip' + (mode === 'month' ? ' month' : ''));
    WD1.slice(1).concat(WD1[0]).forEach(n => grid.appendChild(el('span', 'w', n)));
    const inMonth = t => mode !== 'month' || new Date(t).getUTCMonth() === new Date(anchor).getUTCMonth();
    for (let t = first; t <= last7; t += DAY) {
      const d = el('div', 'd');
      if (t === today) d.classList.add('today'); else if (t < today) d.classList.add('past');
      if (t === selDay) d.classList.add('sel');
      if (!inMonth(t)) d.classList.add('out');
      if (rangesOn(t).length) d.classList.add('rg');
      d.appendChild(el('span', 'num', String(new Date(t).getUTCDate())));
      const dots = el('span', 'dots');
      on(t).slice(0, 4).forEach(i => dots.appendChild(el('i', 'k-' + (tk(i) ? 'done' : i.kind))));
      d.appendChild(dots);
      const tt = t;
      d.title = wd(t) + ' ' + md(t) + (on(t).length ? '，' + on(t).length + ' 件事' : '');
      d.onclick = () => { selDay = tt; if (!inMonth(tt)) anchor = tt; render(last); };
      grid.appendChild(d);
    }
    wc.appendChild(grid);
    if (mode === 'month') {
      const rsM = (D.ranges || []).filter(r => parse(r.end) >= first && parse(r.start) <= last7);
      if (rsM.length) {
        const k = el('div', 'legend2');
        rsM.forEach(r => k.appendChild(el('span', null, r.title + ' ' + md(parse(r.start)) + '–' + md(parse(r.end)))));
        wc.appendChild(k);
      }
    }

    // the picked day (today unless you tapped another day)
    wc.appendChild(el('div', 'sep'));
    const dayItems = on(selDay).slice().sort(order);
    const dayRs = rangesOn(selDay);
    const dd = Math.round((selDay - today) / DAY);
    const rel = dd === 0 ? '今天' : dd === 1 ? '明天' : dd === -1 ? '昨天' : '';
    const th = el('div', 'dayhd');
    th.appendChild(el('b', null, rel || wd(selDay)));
    th.appendChild(el('span', 'c', md(selDay) + (rel ? ' ' + wd(selDay) : '')));
    if (selDay !== today) { const back = el('span', 'pill', '回到今天'); back.onclick = () => { selDay = today; anchor = today; render(last); }; th.appendChild(back); }
    wc.appendChild(th);
    const list = el('div', 'list');
    dayRs.forEach(r => list.appendChild(row3({ tm: '', title: r.title, kind: 'range' })));
    const MAX = 7;
    const isDone = i => i.kind === 'done' || tk(i);
    const dayRow = i => row3({ tm: shortTime(i.time), title: i.title, kind: i.kind, link: i.link, date: i.date, time: i.time, note: i.note, key: i.kind === 'done' ? null : 'i:' + i.id });
    const openDay = dayItems.filter(i => !isDone(i)), doneDay = dayItems.filter(isDone);
    openDay.slice(0, MAX).forEach(i => list.appendChild(dayRow(i)));
    if (openDay.length > MAX) {
      const m = el('div', 'more link', '还有 ' + (openDay.length - MAX) + ' 件 · 打开完整任务板');
      m.onclick = () => W.openBoard(); list.appendChild(m);
    }
    if (!dayItems.length && !dayRs.length) list.appendChild(el('div', 'none', '这天没有排的事'));
    else if (!openDay.length && !dayRs.length) list.appendChild(el('div', 'none', dd === 0 ? '今天的事都做完了' : '这天的事都做完了'));
    wc.appendChild(list);
    foldDone(wc, 'day', doneDay.map(dayRow), false);

    // what's still coming this week, so nothing hides behind a tap
    if (mode === 'week') {
      // only deadlines; everything else shows as dots above
      const important = items.filter(i => { const t = parse(i.date); return i.kind === 'due' && t > today && t >= first && t <= last7 && !tk(i) && t !== selDay; })
        .sort((a, b) => parse(a.date) - parse(b.date) || mins(a.time) - mins(b.time)).slice(0, 3);
      if (important.length) {
        wc.appendChild(el('div', 'sub2', first === monday(today) ? '这周的截止' : '这周截止'));
        const l2 = el('div', 'list');
        important.forEach(i => l2.appendChild(row3({ tm: wd(parse(i.date)), title: i.title, kind: i.kind, link: i.link, date: i.date, time: i.time, note: i.note, key: 'i:' + i.id })));
        wc.appendChild(l2);
      }
    }
    root.appendChild(wc);

    // ---- keep-going card: every day + two-minute chores + quick notes ----
    root.appendChild(keepGoing(D, todayS, today));

    function shift(n) {
      if (mode === 'month') { const a = new Date(anchor); return Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + n, 1); }
      return anchor + n * 7 * DAY;
    }

    // ---- status line ----
    const st = el('div', 'status');
    const vname = n => 'v1.' + n + '.0';
    // "already up to date" needs no message
    const toast = s.toast && !/最新/.test(s.toast) ? String(s.toast).replace(/ ?第 ?(\d+) ?版/g, (_, n) => ' ' + vname(n)).replace('现在连不上 GitHub，先用手上这版', '暂时连不上 GitHub，稍后再试') : '';
    if (toast) st.textContent = toast;
    else if (s.status === 'login') {
      st.appendChild(document.createTextNode('登录过期了，'));
      const a = el('span', 'link', '点这里重新登录'); a.onclick = () => W.login(); st.appendChild(a);
    } else if (s.fetchedAt) {
      const t = new Date(s.fetchedAt);
      st.textContent = '更新于 ' + t.toLocaleTimeString('zh-CN', { hour: 'numeric', minute: '2-digit', hour12: true }) + ' · ' + vname(s.ui || 0) + ' · 右键可以设置';
    }
    root.appendChild(st);

    if (keep) { const b = document.getElementById('qn'); if (b) { b.value = keep.v; b.dispatchEvent(new Event('input')); if (keep.f) b.focus(); } }
    tidy();
    fit();
  }
  // A list where nothing has a time drops the empty time column, so rows start at the left edge.
  function tidy() {
    root.querySelectorAll('.list').forEach(l => {
      const tms = [...l.querySelectorAll(':scope > .it > .tm')];
      if (!tms.length || tms.some(t => t.textContent.trim())) return;
      tms.forEach(t => t.remove());
      l.classList.add('notm');
      const nx = l.nextElementSibling;
      if (nx && nx.classList.contains('more')) nx.classList.add('notm');
    });
  }

  // every day / two-minute chores / quick notes, in one card
  function keepGoing(D, todayS, today) {
    const c = el('div', 'card kg');
    const daily = D.daily || [];
    const quick = (D.quick || []).filter(q => { const t = ticks()['q:' + q.id]; return !t || t >= todayS; });
    const loose = notes().filter(n => !n.date);
    const doneDaily = daily.filter(d => isTicked('d:' + todayS + ':' + d.id)).length;

    const h = el('div', 'hd');
    h.appendChild(el('h2', null, '慢慢推'));
    if (daily.length) h.appendChild(el('span', 'c', '今天 ' + doneDaily + '/' + daily.length));
    c.appendChild(h);

    // ticked rows fold into one line at the bottom of the card
    const finished = [];
    const sect = (name, list, max, id) => {
      const rows = [];
      list.forEach(o => (isTicked(o.key) ? finished : rows).push(row3(o)));
      if (!rows.length) return;
      c.appendChild(el('div', 'sub2', name));
      const l = el('div', 'list');
      // a long list shows its first few rows; the rest folds into "还有 N 件"
      const open = !!unfold[id], cut = max && rows.length > max + 1 && !open;
      (cut ? rows.slice(0, max) : rows).forEach(r => l.appendChild(r));
      c.appendChild(l);
      if (max && rows.length > max + 1) {
        const f = el('div', 'fold compact' + (open ? ' open' : ''));
        f.appendChild(el('span', 'chev', open ? '⌄' : '›'));
        f.appendChild(el('span', null, open ? '收起' : '还有 ' + (rows.length - max) + ' 件'));
        f.onclick = () => { unfold[id] = !open; render(last); };
        c.appendChild(f);
      }
    };
    sect('每天', daily.map(d => ({ title: d.title, kind: 'todo', link: d.link, key: 'd:' + todayS + ':' + d.id, compact: true })));
    sect('两分钟小事', quick.map(q => ({ title: q.title, kind: 'note', link: q.link, key: 'q:' + q.id, compact: true })), 4, 'quick');
    sect('随手记', loose.map(n => ({ title: n.text, kind: 'note', key: 'i:qn-' + n.id, compact: true, del: () => delNote(n.id) })), 5, 'loose');
    foldDone(c, 'kg', finished, true);

    // input
    const box = el('input', 'qn'); box.id = 'qn'; box.type = 'text'; box.maxLength = 300; box.spellcheck = false;
    box.placeholder = '随手记一句，回车记下';
    const hint = el('div', 'qn-hint');
    const preview = () => {
      const v = box.value.trim();
      if (!v || !window.QuickNote) { hint.textContent = ''; hint.classList.remove('on'); fit(); return; }
      const p = window.QuickNote.parseNote(v, today);
      hint.textContent = '→ ' + (p.date ? wd(parse(p.date)) + ' ' + md(parse(p.date)) + (p.time ? ' ' + shortTime(p.time) : '') + ' · ' + KIND[p.kind] : '随手记（没写日期）');
      hint.classList.add('on'); fit();
    };
    box.addEventListener('input', preview);
    box.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.isComposing && box.value.trim()) {
        const p = window.QuickNote ? window.QuickNote.parseNote(box.value, today) : { text: box.value.trim(), date: '', time: '', kind: 'todo' };
        const n = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), text: p.text.slice(0, 300), date: p.date, time: p.time, kind: p.kind, created: new Date().toISOString() };
        box.value = ''; preview();
        put('notes', notes().concat([n]));
      } else if (e.key === 'Escape') { box.value = ''; preview(); box.blur(); }
    });
    c.appendChild(box); c.appendChild(hint);
    return c;
  }
  // "已做完 N 件": one line, tap to open the crossed-out rows
  function foldDone(card, id, rows, compact) {
    if (!rows.length) return;
    const open = !!unfold[id];
    const f = el('div', 'fold' + (compact ? ' compact' : '') + (open ? ' open' : ''));
    f.appendChild(el('span', 'chev', open ? '⌄' : '›'));
    f.appendChild(el('span', null, '已做完 ' + rows.length + ' 件'));
    f.title = open ? '收起' : '点开看看';
    f.onclick = () => { unfold[id] = !open; render(last); };
    card.appendChild(f);
    if (open) { const l = el('div', 'list'); rows.forEach(r => l.appendChild(r)); card.appendChild(l); }
  }
  function delNote(id) {
    put('notes', notes().filter(n => n.id !== id));
    const t = Object.assign({}, ticks()); delete t['i:qn-' + id]; put('ticks', t);
  }

  // one line: time · tick circle · title (click the circle to cross it out, the title to open it)
  function row3(o) {
    const done = o.kind === 'done', ticked = !done && o.key && isTicked(o.key);
    const r = el('div', 'it k-' + o.kind + (done || ticked ? ' done' : '') + (o.compact ? ' compact' : ''));
    if (!o.compact) r.appendChild(el('span', 'tm', o.tm || ''));
    if (o.key) {
      const ck = el('span', 'ck' + (ticked ? ' on' : ''));
      ck.title = ticked ? '取消划掉' : '做完了，划掉';
      ck.onclick = e => { e.stopPropagation(); e.preventDefault(); toggle(o.key); };
      r.appendChild(ck);
    } else r.appendChild(el('span', done ? 'ck fixed' : 'bar'));
    // "[Project] words": the project becomes a small colored tag so the words fit
    const m = /^\s*[\[【]([^\]】]{1,30})[\]】]\s*(.+)$/.exec(o.title || '');
    const tag = m ? m[1].trim() : '', words = m ? m[2] : (o.title || '');
    const t = linkish('span', 'tt', o.link);
    t.removeAttribute('title');
    if (tag) t.appendChild(tagEl(tag, true));
    t.appendChild(document.createTextNode(words));
    r.appendChild(t);
    tipOn(r, o, tag, words);
    if (o.del) { const x = el('span', 'x', '×'); x.title = '删掉'; x.onclick = e => { e.stopPropagation(); o.del(); }; r.appendChild(x); }
    return r;
  }

  // ---- surprise effects: what and when come from tasks.json "effects"; fx.js draws them ----
  function fxBadge(card, D, todayS) {
    if (!window.TBFX) return;
    const e = window.TBFX.forDay(D.effects, todayS);
    if (!e) return;
    const off = !!store().fxOff;
    // one touch: tap = play again. Right-click = effects off / on. No hover card.
    const b = el('span', 'fx-badge' + (off ? ' off' : ''), e.icon || '✦');
    b.onclick = ev => {
      ev.stopPropagation(); tipHide();
      b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop');
      window.TBFX.play(e); fxSay(b, e, e.duration);
    };
    // a speech bubble only when the day's entry has something to say to you
    if (e.say) {
      b.addEventListener('mouseenter', () => fxSay(b, e, 0));
      b.addEventListener('mouseleave', () => fxSayHide(400));
    }
    b.addEventListener('contextmenu', ev => {
      ev.preventDefault(); ev.stopPropagation(); tipHide();
      if (!off) window.TBFX.stop();
      put('fxOff', !off);
    });
    card.appendChild(b);
    // plays once a day by itself (unless turned off)
    const seen = todayS + ':' + e.id;
    if (!off && store().fxSeen !== seen) { put('fxSeen', seen); setTimeout(() => { window.TBFX.play(e); fxSay(b, e, e.duration); }, 700); }
  }
  const sayEl = el('div', 'fx-say'); document.body.appendChild(sayEl);
  let sayTimer = null;
  function fxSay(b, e, secs) {
    if (!e.say) return;
    // the badge may have been re-drawn since; use the one on screen now
    const badge = b.isConnected ? b : document.querySelector('.fx-badge');
    if (!badge) return;
    clearTimeout(sayTimer);
    sayEl.textContent = e.say;
    const zoom = parseFloat(document.documentElement.style.zoom) || 1;
    const r = badge.getBoundingClientRect(), vw = window.innerWidth / zoom;
    sayEl.style.left = '0px'; sayEl.style.top = '0px';
    const w = sayEl.getBoundingClientRect().width;
    const x = Math.max(8, Math.min(r.left + r.width / 2 - w + 22, vw - w - 8));
    sayEl.style.left = x + 'px'; sayEl.style.top = (r.bottom + 8) + 'px';
    sayEl.style.setProperty('--tail', Math.max(14, Math.min(w - 14, r.left + r.width / 2 - x)) + 'px');
    sayEl.classList.add('on');
    if (secs) sayTimer = setTimeout(() => fxSayHide(0), secs * 1000);
  }
  function fxSayHide(delay) { clearTimeout(sayTimer); sayTimer = setTimeout(() => sayEl.classList.remove('on'), delay); }
  // ---- project tags: same name, same color ----
  function hue(s) { let h = 0; for (const ch of s) h = (h * 31 + ch.codePointAt(0)) % 360; return h; }
  function abbr(s) {
    if (s.length <= 6) return s;
    const caps = s.match(/[A-Z0-9]/g);
    if (caps && caps.length >= 2) return caps.join('').slice(0, 4);
    return /[\u3400-\u9fff]/.test(s) ? s.slice(0, 4) : s.slice(0, 5);
  }
  function tagEl(name, short) {
    const g = el('span', 'tag', short ? abbr(name) : name);
    g.style.setProperty('--h', hue(name));
    return g;
  }

  // ---- hover card: the whole thing, readable, like an item tooltip in a game ----
  const tip = el('div', 'tip'); tip.setAttribute('role', 'tooltip'); document.body.appendChild(tip);
  let tipTimer = null, tipFor = null;
  function tipHide() { clearTimeout(tipTimer); tipFor = null; tip.classList.remove('on'); }
  function tipOn(row, o, tag, words) {
    row.addEventListener('mouseenter', () => {
      clearTimeout(tipTimer);
      tipTimer = setTimeout(() => tipShow(row, o, tag, words), tip.classList.contains('on') ? 60 : 260);
    });
    row.addEventListener('mouseleave', () => { clearTimeout(tipTimer); tipTimer = setTimeout(tipHide, 120); });
  }
  function tipShow(row, o, tag, words) {
    if (!row.isConnected) return;
    tipFor = row; tip.textContent = '';
    const head = el('div', 'tip-h');
    if (tag) head.appendChild(tagEl(tag, false));
    const kl = o.kind === 'done' ? '已做完' : o.kind === 'range' ? '时间段' : (KIND[o.kind === 'class' ? 'event' : o.kind] || '');
    if (kl) { const k = el('span', 'tip-k k-' + o.kind, kl); head.appendChild(k); }
    if (head.children.length) tip.appendChild(head);
    tip.appendChild(el('div', 'tip-t', words));
    const when = [o.date ? wd(parse(o.date)) + ' ' + md(parse(o.date)) : '', o.time || ''].filter(Boolean).join(' · ');
    if (when) tip.appendChild(el('div', 'tip-m', when));
    if (o.note) tip.appendChild(el('div', 'tip-n', o.note));
    const hints = [];
    if (o.key) hints.push('点圆圈划掉');
    if (o.link) hints.push('点文字打开');
    if (hints.length) tip.appendChild(el('div', 'tip-f', hints.join(' · ')));
    // place it under the row, or above if there is no room; never outside the window
    const zoom = parseFloat(document.documentElement.style.zoom) || 1;
    const rb = row.getBoundingClientRect();
    const vw = window.innerWidth / zoom, vh = window.innerHeight / zoom;
    tip.style.maxWidth = Math.max(180, vw - 24) + 'px';
    tip.style.left = '0px'; tip.style.top = '0px';
    const tb = tip.getBoundingClientRect();
    let x = Math.min(Math.max(8, rb.left), vw - tb.width - 8);
    let y = rb.bottom + 6;
    if (y + tb.height > vh - 6) y = Math.max(6, rb.top - tb.height - 6);
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
    tip.classList.add('on');
  }
  tip.addEventListener('mouseenter', () => clearTimeout(tipTimer));
  tip.addEventListener('mouseleave', () => { tipTimer = setTimeout(tipHide, 120); });
  window.addEventListener('scroll', tipHide, true);
  window.addEventListener('blur', tipHide);

  // The window follows the cards' height, but never runs past the bottom of the screen.
  // If the cards are taller than that, they scroll inside the window.
  function room() {
    const s = window.screen;
    const bottom = (s.availTop || 0) + (s.availHeight || s.height || 900);
    return Math.max(240, Math.min(bottom - (window.screenY || 0), s.availHeight || 900));
  }
  function clip() { document.documentElement.classList.toggle('clip', root.getBoundingClientRect().height > window.innerHeight + 2); }
  function fit() {
    requestAnimationFrame(() => { W.fit(Math.min(Math.ceil(root.getBoundingClientRect().height), room())); setTimeout(clip, 120); });
  }
  window.addEventListener('resize', clip);
  let lastY = window.screenY;
  setInterval(() => { if (window.screenY !== lastY) { lastY = window.screenY; fit(); } }, 1500);

  window.addEventListener('contextmenu', e => { if (e.target && e.target.id === 'qn') return; e.preventDefault(); W.menu(); });
  W.onState(render);
  W.ready();
  // a new UI (e.g. right after 检查更新) also fetches the latest task data, so new days and effects show at once
  setTimeout(() => W.refresh(), 1500);
  setInterval(() => { if (last) render(last); }, 60 * 1000);
})();
