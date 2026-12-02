// Quick notes: works out a date, a time and a kind from a line of text, offline.
// "周五前交报名表" -> Friday, due. "12/8 下午3点组会" -> Dec 8, 15:00, event. "买牛奶" -> no date.
// The AI tidies every note up on its next run; this only decides where it shows until then.
(function (root) {
  const DAY = 864e5;
  const CN = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
  const WDZH = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 0, 天: 0, 末: 6 };
  const WDEN = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
  const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

  const iso = t => { const d = new Date(t); return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0'); };
  const num = s => /^\d+$/.test(s) ? +s : s === '十' ? 10 : s.length === 2 && s[0] === '十' ? 10 + CN[s[1]] : s.length === 2 && s[1] === '十' ? CN[s[0]] * 10 : s.length === 3 && s[1] === '十' ? CN[s[0]] * 10 + CN[s[2]] : CN[s] || NaN;
  const monday = t => t - ((new Date(t).getUTCDay() + 6) % 7) * DAY;

  // today: a UTC midnight timestamp for the board's "today"
  function findDate(s, today) {
    const y = new Date(today).getUTCFullYear(), w0 = monday(today);
    let m;
    const ahead = (mo, d) => { let t = Date.UTC(y, mo - 1, d); if (t < today - 7 * DAY) t = Date.UTC(y + 1, mo - 1, d); return t; };
    // explicit dates
    if ((m = /(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/.exec(s))) return Date.UTC(+m[1], +m[2] - 1, +m[3]);
    if ((m = /(\d{1,2}|[一二三四五六七八九十]{1,3})月(\d{1,2}|[一二三四五六七八九十]{1,3})[日号]?/.exec(s))) return ahead(num(m[1]), num(m[2]));
    if ((m = /(?:^|[^\w.:/])(\d{1,2})[/.](\d{1,2})(?![\w:/.%]|\s*(?:小时|个|元|块|分|倍|折|岁|公斤|公里|km|斤|米|万|千|版))/.exec(s)) && +m[1] >= 1 && +m[1] <= 12 && +m[2] >= 1 && +m[2] <= 31) return ahead(+m[1], +m[2]);
    if ((m = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})\b/i.exec(s))) return ahead(MON[m[1].toLowerCase()], +m[2]);
    if ((m = /\b(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i.exec(s))) return ahead(MON[m[2].toLowerCase()], +m[1]);
    // relative days
    if (/大后天/.test(s)) return today + 3 * DAY;
    if (/后天|day after tomorrow/i.test(s)) return today + 2 * DAY;
    if (/明天|明早|明晚|tomorrow|tmr/i.test(s)) return today + DAY;
    if (/今天|今晚|今早|tonight|today/i.test(s)) return today;
    if ((m = /(\d+|[一二两三四五六七八九十]{1,2})\s*天(?:后|之后|以后)/.exec(s))) return today + num(m[1]) * DAY;
    if ((m = /\bin\s+(\d+)\s+days?\b/i.exec(s))) return today + +m[1] * DAY;
    // weekdays
    if ((m = /(下下|下|这|本)?\s*(?:个)?(?:周|星期|礼拜)([一二三四五六日天末])/.exec(s))) {
      const wd = WDZH[m[2]], idx = (wd + 6) % 7;
      if (m[1] === '下下') return w0 + 14 * DAY + idx * DAY;
      if (m[1] === '下') return w0 + 7 * DAY + idx * DAY;
      const t = w0 + idx * DAY;
      return m[1] ? t : (t >= today ? t : t + 7 * DAY);
    }
    if ((m = /\b(next\s+|this\s+)?(sun|mon|tue|wed|thu|fri|sat)[a-z]*\b/i.exec(s))) {
      const idx = (WDEN[m[2].toLowerCase()] + 6) % 7, t = w0 + idx * DAY;
      if (m[1] && /next/i.test(m[1])) return w0 + 7 * DAY + idx * DAY;
      return t >= today ? t : t + 7 * DAY;
    }
    if (/下周|next week/i.test(s)) return w0 + 7 * DAY;
    if (/月底|end of (the )?month/i.test(s)) { const d = new Date(today); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0); }
    return null;
  }

  function findTime(s) {
    let m;
    if ((m = /(\d{1,2}):(\d{2})\s*(am|pm)?/i.exec(s))) {
      let h = +m[1]; if (m[3]) { h %= 12; if (/pm/i.test(m[3])) h += 12; }
      if (!m[3] && /下午|傍晚|晚/.test(s) && h < 12) h += 12;
      return h < 24 ? String(h).padStart(2, '0') + ':' + m[2] : '';
    }
    if ((m = /(\d{1,2})\s*(am|pm)\b/i.exec(s))) { let h = +m[1] % 12; if (/pm/i.test(m[2])) h += 12; return String(h).padStart(2, '0') + ':00'; }
    if ((m = /(早上|上午|中午|下午|傍晚|晚上)?\s*(\d{1,2}|[一二两三四五六七八九十]{1,3})\s*点\s*(半|(\d{1,2})分?)?/.exec(s))) {
      let h = num(m[2]); if (isNaN(h) || h > 24) return '';
      if ((m[1] ? /下午|傍晚|晚上/.test(m[1]) : /下午|傍晚|晚/.test(s)) && h < 12) h += 12;
      if (m[1] === '中午' && h < 6) h += 12;
      const mm = m[3] === '半' ? 30 : m[4] ? +m[4] : 0;
      return String(h % 24).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
    }
    return '';
  }

  function findKind(s, hasDate, hasTime) {
    if (/截止|ddl|deadline|due\b|之前|以前|前交|提交|交(?![流通朋际])|报名|缴|付款|续费|到期|submit|apply|pay\b|before|by\s/i.test(s)) return hasDate ? 'due' : 'todo';
    if (/会|面试|课|约|见面|聚餐|吃饭|饭局|电话|看病|医生|医院|牙医|体检|预约|meeting|interview|class|call|lunch|dinner|appointment|dentist|doctor|sync/i.test(s)) return 'event';
    return hasDate && hasTime ? 'event' : 'todo'; // something at a set time is an appointment
  }

  // -> { text, date: 'YYYY-MM-DD' | '', time: 'HH:MM' | '', kind }
  function parseNote(text, today) {
    const s = String(text || '').trim();
    const t = findDate(s, today);
    const time = findTime(s);
    return { text: s, date: t == null ? '' : iso(t), time, kind: findKind(s, t != null, !!time) };
  }

  // Turns unfiled notes into board items (dated) and a list of loose notes (undated).
  function notesToItems(notesFile, filed) {
    const done = new Set(filed || []);
    const list = ((notesFile && notesFile.notes) || []).filter(n => n && n.id && n.text && !done.has(n.id));
    const items = [], loose = [];
    list.forEach(n => {
      if (n.date) items.push({ id: 'qn-' + n.id, noteId: n.id, date: n.date, time: n.time || '', kind: n.kind || 'todo', title: '✎ ' + n.text, quick: true });
      else loose.push(n);
    });
    return { items, loose, all: list };
  }

  const api = { parseNote, notesToItems };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.QuickNote = api;
})(typeof window !== 'undefined' ? window : globalThis);
