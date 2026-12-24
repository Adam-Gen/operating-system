(function () {
  "use strict";

  const BANK = window.OS_BANK;
  if (!BANK || !Array.isArray(BANK.questions) || !BANK.questions.length) {
    document.getElementById("app").innerHTML = '<div class="wrap" style="padding:80px 0"><h1>题库加载失败</h1><p>请确认 data/ch1.js 至 data/ch8.js、data/homework.js 与 index.html 位于同一目录。</p></div>';
    return;
  }

  const CHAPTERS = BANK.chapters;
  const RAW = BANK.questions.sort((a, b) => a.ch - b.ch);
  const SLIDES = RAW.filter((q) => q.slide);
  const SLIDE_LECTURES = [...new Set(SLIDES.map((q) => q.slide[0]))].sort((a, b) => a - b);
  // 复习 4（第 22 讲）仅有考试大纲。
  const REVIEW_LECTURES = [9, 14, 21];
  const isReview = (q) => q.slide && REVIEW_LECTURES.includes(q.slide[0]);
  const REVIEW_COUNT = SLIDES.filter(isReview).length;
  const HOMEWORK = RAW.filter((q) => q.suite === "homework");
  const HOMEWORK_SETS = [...new Set(HOMEWORK.map((q) => q.id.split("-")[0].slice(2)))].sort((a, b) => a - b);
  const BY_ID = new Map(RAW.map((q) => [q.id, q]));
  const BY_CH = Array.from({ length: CHAPTERS.length + 1 }, () => []);
  RAW.forEach((q) => BY_CH[q.ch].push(q));
  const CH_MAP = new Map(CHAPTERS.map((c) => [c.id, c]));
  const STORAGE_KEY = "kernel-os-v1";
  const DAY = 86400000;
  const INTERVALS = [0, 1, 3, 7, 14, 30];
  const PAGE_SIZE = 10;
  const TYPE_NAME = { single: "单选", multi: "多选", judge: "判断", fill: "填空", sort: "排序" };
  const DIFF_NAME = { 1: "基础", 2: "进阶", 3: "挑战" };
  const LETTERS = ["A", "B", "C", "D", "E", "F", "G", "H"];

  const app = document.getElementById("app");
  const siteHeader = document.getElementById("site-header");
  const mainEl = document.getElementById("main");
  const siteFooter = document.getElementById("site-footer");
  const modalRoot = document.getElementById("modal-root");
  const toastRegion = document.getElementById("toast-region");
  const mobileMenu = document.getElementById("mobile-menu");
  const menuToggle = document.getElementById("menu-toggle");
  const body = document.body;
  const pageProgressFill = document.getElementById("page-progress-fill");
  const routeCurtain = document.getElementById("route-curtain");

  const ui = {
    bank: { search: "", ch: "all", type: "all", status: "all", page: 1 },
    mistakeFilter: "all"
  };

  let route = "home";
  let modalOpen = false;
  let lastFocused = null;
  let lastModalTrigger = null;
  let pendingConfirm = null;
  let timerId = null;
  let autoFinishing = false;
  let storageWarned = false;

  /* ------------------------------------------------------------------------
     Basic helpers
     ------------------------------------------------------------------------ */
  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function icon(name, cls) {
    return '<svg class="' + (cls || "") + '" aria-hidden="true"><use href="#i-' + name + '"></use></svg>';
  }

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function clamp(n, min, max) {
    return Math.max(min, Math.min(max, n));
  }

  function scrollToTopInstant() {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }

  function dateKey(ts) {
    const d = ts == null ? new Date() : new Date(ts);
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }

  function shortDate(ts) {
    const d = new Date(ts);
    return (d.getMonth() + 1) + "月" + d.getDate() + "日";
  }

  function formatTime(totalSec) {
    const s = Math.max(0, Math.floor(Number(totalSec) || 0));
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return pad2(m) + ":" + pad2(sec);
  }

  function typeTagClass(type) {
    if (type === "multi") return "blue";
    if (type === "judge") return "green";
    if (type === "fill") return "orange";
    if (type === "sort") return "blue";
    return "";
  }

  function chartTime(sec) {
    const s = Math.max(0, Math.round(sec || 0));
    if (s < 60) return s + " 秒";
    const m = Math.floor(s / 60);
    const rest = s % 60;
    return rest ? m + " 分 " + rest + " 秒" : m + " 分钟";
  }

  function debounce(fn, wait) {
    let t = 0;
    return function () {
      const args = arguments;
      clearTimeout(t);
      t = setTimeout(() => fn.apply(null, args), wait);
    };
  }

  function hashString(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffleWith(arr, rng) {
    const out = arr.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = out[i];
      out[i] = out[j];
      out[j] = tmp;
    }
    return out;
  }

  function seededTime() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  /* ------------------------------------------------------------------------
     Question preparation & grading
     ------------------------------------------------------------------------ */
  function prepareQuestion(raw, salt) {
    const idx = raw.opts.map((_, i) => i);
    let order;
    let answer;
    if (raw.type === "fill") {
      order = idx;
      answer = [];
    } else if (raw.type === "sort") {
      order = shuffleWith(idx, mulberry32(hashString(raw.id + "|" + salt)));
      const reverse = new Map(order.map((orig, disp) => [orig, disp]));
      answer = raw.a.map((orig) => reverse.get(orig));
    } else {
      order = raw.type === "judge" ? idx : shuffleWith(idx, mulberry32(hashString(raw.id + "|" + salt)));
      const reverse = new Map(order.map((orig, disp) => [orig, disp]));
      answer = raw.a.map((orig) => reverse.get(orig)).sort((a, b) => a - b);
    }
    const opts = order.map((orig) => raw.opts[orig]);
    return Object.assign({}, raw, { order: order, opts: opts, answer: answer });
  }

  function normalizeSelection(sel, q) {
    if (q.type === "fill") {
      const incoming = Array.isArray(sel) ? sel : [];
      return Array.from({ length: q.blanks.length }, (_, i) => String(incoming[i] == null ? "" : incoming[i]).trim());
    }
    if (q.type === "sort") {
      return Array.from(new Set((sel || []).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < q.opts.length)));
    }
    const arr = Array.from(new Set((sel || []).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < q.opts.length)));
    arr.sort((a, b) => a - b);
    return q.type === "multi" ? arr : arr.slice(0, 1);
  }

  function isChoiceType(q) {
    return q.type === "single" || q.type === "multi" || q.type === "judge";
  }

  function normalizeText(value) {
    return String(value == null ? "" : value)
      .trim()
      .replace(/\s+/g, "")
      .replace(/，/g, ",")
      .replace(/。/g, ".")
      .replace(/％/g, "%")
      .toLowerCase();
  }

  function isAnswered(q, answer) {
    const sel = normalizeSelection(answer, q);
    if (q.type === "fill") return sel.some((v) => String(v).trim() !== "");
    return sel.length > 0;
  }

  function isCorrectAnswer(q, answer) {
    const sel = normalizeSelection(answer, q);
    if (q.type === "fill") {
      if (sel.length !== q.blanks.length) return false;
      return q.blanks.every((accepted, i) => accepted.some((a) => normalizeText(a) === normalizeText(sel[i])));
    }
    if (q.type === "sort") {
      return sel.length === q.answer.length && sel.every((v, i) => v === q.answer[i]);
    }
    return sel.length > 0 && sameSet(sel, q.answer);
  }

  function fillValuesText(q, values) {
    const arr = Array.isArray(values) ? values : [];
    if (!arr.some((v) => String(v || "").trim())) return "未作答";
    if (q.blanks.length === 1) return String(arr[0] || "").trim() || "未作答";
    return arr.map((v, i) => (i + 1) + "." + (String(v || "").trim() || "—")).join("；");
  }

  function answerHeading(q) {
    return q.provisional ? "参考答案（待批阅）" : "正确答案";
  }

  function correctAnswerLabel(q) {
    if (q.type === "fill") {
      const values = q.blanks.map((b) => (b && b[0]) || "");
      if (values.every((v) => v && v.length === 1)) return values.join(" ");
      return values.join("；");
    }
    if (q.type === "sort") return q.answer.map((i) => LETTERS[i] || "?").join(" → ");
    if (q.type === "judge") return q.opts[q.answer[0]] || "";
    return letterList(q.answer);
  }

  function correctAnswerText(q) {
    if (q.type === "fill") return fillValuesText(q, q.blanks.map((b) => (b && b[0]) || ""));
    return answerText(q, q.answer);
  }

  function sameSet(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  function selectedFor(s, q) {
    if (s.answers && s.answers[q.id] && (s.submitted[q.id] || !s.immediate)) return s.answers[q.id];
    return (s.selections && s.selections[q.id]) || [];
  }

  function currentQuestion(s) {
    return s.questions[clamp(s.index, 0, s.questions.length - 1)];
  }

  function letterList(indexes) {
    return (indexes || []).map((i) => LETTERS[i] || "?").join("、");
  }

  function answerText(q, indexes) {
    if (q.type === "fill") return fillValuesText(q, normalizeSelection(indexes, q));
    if (q.type === "sort") {
      const seq = normalizeSelection(indexes, q);
      return seq.length ? seq.map((i) => LETTERS[i] || "?").join(" → ") : "未作答";
    }
    const list = indexes || [];
    if (!list.length) return "未作答";
    if (q.type === "judge") return list.map((i) => q.opts[i] || "").join("、");
    return list.map((i) => (LETTERS[i] || "?") + ". " + (q.opts[i] || "")).join("；");
  }

  function rawAnswerText(raw, originalIndexes) {
    if (raw.type === "fill") return fillValuesText(raw, originalIndexes || []);
    if (raw.type === "sort") {
      const seq = originalIndexes || [];
      return seq.length ? seq.map((i) => LETTERS[i] || "?").join(" → ") : "未作答";
    }
    const list = originalIndexes || [];
    if (!list.length) return "未作答";
    if (raw.type === "judge") return list.map((i) => raw.opts[i] || "").join("、");
    return list.map((i) => (LETTERS[i] || "?") + ". " + (raw.opts[i] || "")).join("；");
  }

  function rawCorrectText(raw) {
    if (raw.type === "fill") return fillValuesText(raw, raw.blanks.map((b) => (b && b[0]) || ""));
    if (raw.type === "sort") return raw.a.map((i) => LETTERS[i] || "?").join(" → ");
    return rawAnswerText(raw, raw.a);
  }

  function contextOptionsMarkup(q) {
    if (q.type !== "sort" && !(q.type === "fill" && q.opts.length)) return "";
    return '<ul class="context-options">' + q.opts.map((opt, i) =>
      '<li><b>' + LETTERS[i] + '</b><span>' + esc(opt) + '</span></li>'
    ).join("") + '</ul>';
  }

  /* ------------------------------------------------------------------------
     State
     ------------------------------------------------------------------------ */
  function defaultState() {
    return {
      version: 1,
      theme: document.documentElement.dataset.theme === "dark" ? "dark" : "light",
      srs: {},
      attempts: [],
      sessions: [],
      daily: {},
      bookmarks: [],
      mistakes: {},
      notes: {},
      bestCombo: 0,
      current: null,
      settings: { dailyGoal: 20, sound: false },
      createdAt: Date.now()
    };
  }

  function loadState() {
    const base = defaultState();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return base;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return base;
      const merged = Object.assign(base, parsed);
      merged.settings = Object.assign({ dailyGoal: 20, sound: false }, parsed.settings || {});
      merged.srs = parsed.srs && typeof parsed.srs === "object" ? parsed.srs : {};
      merged.attempts = Array.isArray(parsed.attempts) ? parsed.attempts : [];
      merged.sessions = Array.isArray(parsed.sessions) ? parsed.sessions : [];
      merged.daily = parsed.daily && typeof parsed.daily === "object" ? parsed.daily : {};
      merged.bookmarks = Array.isArray(parsed.bookmarks) ? parsed.bookmarks.filter((id) => BY_ID.has(id)) : [];
      merged.mistakes = parsed.mistakes && typeof parsed.mistakes === "object" ? parsed.mistakes : {};
      merged.notes = parsed.notes && typeof parsed.notes === "object" ? parsed.notes : {};
      merged.bestCombo = Number(parsed.bestCombo) || 0;
      merged.theme = parsed.theme === "dark" ? "dark" : "light";
      merged.settings.sound = !!merged.settings.sound;
      if (![10, 15, 20, 30].includes(Number(merged.settings.dailyGoal))) merged.settings.dailyGoal = 20;
      if (merged.current && Array.isArray(merged.current.questions) && !merged.current.finished) {
        merged.current.activeSince = null;
        merged.current.elapsedBase = Number(merged.current.elapsedBase) || 0;
      }
      return merged;
    } catch (err) {
      return base;
    }
  }

  let state = loadState();

  function warnStorage() {
    if (storageWarned) return;
    storageWarned = true;
    toast("浏览器禁用了本地存储，本次进度只在当前页面保留。", "error");
  }

  function elapsedOf(s) {
    if (!s) return 0;
    return (Number(s.elapsedBase) || 0) + (s.activeSince ? (Date.now() - s.activeSince) / 1000 : 0);
  }

  function syncElapsed(s) {
    if (!s || s.finished) return;
    if (s.activeSince) {
      s.elapsedBase = elapsedOf(s);
      s.activeSince = Date.now();
    }
  }

  function pauseCurrent() {
    const s = state.current;
    if (!s || s.finished) return;
    if (s.activeSince) {
      s.elapsedBase = elapsedOf(s);
      s.activeSince = null;
    }
  }

  function resumeCurrent() {
    const s = state.current;
    if (!s || s.finished) return;
    if (!s.activeSince) s.activeSince = Date.now();
  }

  function saveState() {
    try {
      if (state.current && !state.current.finished) syncElapsed(state.current);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      warnStorage();
    }
  }

  function liveCurrent() {
    return state.current && !state.current.finished ? state.current : null;
  }

  function applyTheme() {
    document.documentElement.dataset.theme = state.theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", state.theme === "dark" ? "#0b0f0d" : "#f2efe7");
    const use = document.getElementById("theme-icon");
    if (use) use.setAttribute("href", state.theme === "dark" ? "#i-sun" : "#i-moon");
    const btn = document.getElementById("theme-toggle");
    if (btn) btn.setAttribute("aria-label", state.theme === "dark" ? "切换到浅色模式" : "切换到深色模式");
  }

  function revealTheme(apply, event) {
    const animate = document.startViewTransition && !reducedMotion() && event && event.detail !== 0;
    if (!animate) {
      apply();
      return;
    }
    const root = document.documentElement;
    root.style.setProperty("--theme-x", (Number.isFinite(event.clientX) ? event.clientX : window.innerWidth / 2) + "px");
    root.style.setProperty("--theme-y", (Number.isFinite(event.clientY) ? event.clientY : window.innerHeight / 2) + "px");
    try {
      document.startViewTransition(apply);
    } catch (err) {
      apply();
    }
  }

  /* ------------------------------------------------------------------------
     Learning analytics
     ------------------------------------------------------------------------ */
  function overallStats() {
    let seen = 0;
    let mastered = 0;
    let correct = 0;
    let attempts = 0;
    RAW.forEach((q) => {
      const s = state.srs[q.id];
      if (!s) return;
      seen += 1;
      if ((s.level || 0) >= 3) mastered += 1;
      correct += s.correct || 0;
      attempts += (s.correct || 0) + (s.wrong || 0);
    });
    return {
      total: RAW.length,
      seen: seen,
      unseen: RAW.length - seen,
      mastered: mastered,
      accuracy: attempts ? correct / attempts : null,
      attempts: attempts
    };
  }

  function dueQuestions() {
    const now = Date.now();
    return RAW
      .filter((q) => state.srs[q.id] && Number(state.srs[q.id].due || 0) <= now)
      .sort((a, b) => Number(state.srs[a.id].due) - Number(state.srs[b.id].due));
  }

  function chapterStats(chId) {
    const list = BY_CH[chId] || [];
    let seen = 0;
    let mastered = 0;
    let correct = 0;
    let attempts = 0;
    list.forEach((q) => {
      const s = state.srs[q.id];
      if (!s) return;
      seen += 1;
      if ((s.level || 0) >= 3) mastered += 1;
      correct += s.correct || 0;
      attempts += (s.correct || 0) + (s.wrong || 0);
    });
    return { total: list.length, seen: seen, mastered: mastered, accuracy: attempts ? correct / attempts : null, attempts: attempts };
  }

  function chapterAttemptStats() {
    const map = {};
    CHAPTERS.forEach((c) => { map[c.id] = { total: 0, correct: 0 }; });
    state.attempts.forEach((a) => {
      const q = BY_ID.get(a.qid);
      if (!q) return;
      if (!map[q.ch]) map[q.ch] = { total: 0, correct: 0 };
      map[q.ch].total += 1;
      if (a.ok) map[q.ch].correct += 1;
    });
    return map;
  }

  function weakestChapter() {
    const map = chapterAttemptStats();
    let best = null;
    CHAPTERS.forEach((c) => {
      const st = chapterStats(c.id);
      const a = map[c.id];
      const acc = a && a.total ? a.correct / a.total : null;
      const candidate = { id: c.id, name: c.name, short: c.short, accuracy: acc, remaining: st.total - st.mastered, total: st.total, seen: st.seen };
      if (!best) { best = candidate; return; }
      const aScore = acc == null ? 2 : acc;
      const bScore = best.accuracy == null ? 2 : best.accuracy;
      if (aScore < bScore || (aScore === bScore && candidate.remaining > best.remaining)) best = candidate;
    });
    return best;
  }

  function streakDays() {
    const days = new Set(Object.keys(state.daily).filter((k) => (state.daily[k] || {}).total > 0));
    let cursor = new Date();
    if (!days.has(dateKey(cursor))) cursor.setDate(cursor.getDate() - 1);
    let count = 0;
    while (days.has(dateKey(cursor))) {
      count += 1;
      cursor.setDate(cursor.getDate() - 1);
    }
    return count;
  }

  function lastNDays(n) {
    const out = [];
    const base = new Date();
    base.setHours(12, 0, 0, 0);
    for (let i = n - 1; i >= 0; i--) {
      const d = new Date(base);
      d.setDate(base.getDate() - i);
      const key = dateKey(d);
      const rec = state.daily[key] || { total: 0, correct: 0 };
      out.push({
        key: key,
        label: n > 7 ? (d.getMonth() + 1) + "/" + d.getDate() : "日一二三四五六"[d.getDay()],
        count: rec.total || 0,
        correct: rec.correct || 0,
        isToday: i === 0
      });
    }
    return out;
  }

  function topicStats() {
    const map = {};
    state.attempts.forEach((a) => {
      const q = BY_ID.get(a.qid);
      if (!q) return;
      if (!map[q.topic]) map[q.topic] = { topic: q.topic, total: 0, correct: 0, ch: q.ch };
      map[q.topic].total += 1;
      if (a.ok) map[q.topic].correct += 1;
    });
    return Object.values(map).sort((a, b) => {
      const aa = a.correct / a.total;
      const bb = b.correct / b.total;
      if (a.total >= 2 && b.total < 2) return -1;
      if (a.total < 2 && b.total >= 2) return 1;
      return aa - bb || b.total - a.total;
    });
  }

  function pickBalancedFrom(pool, count, rng) {
    if (count <= 0) return [];
    const groups = new Map();
    pool.forEach((q) => {
      if (!groups.has(q.ch)) groups.set(q.ch, []);
      groups.get(q.ch).push(q);
    });
    const keys = shuffleWith(Array.from(groups.keys()), rng);
    keys.forEach((k) => {
      groups.set(k, shuffleWith(groups.get(k), rng));
    });
    const out = [];
    let progress = true;
    while (out.length < count && progress) {
      progress = false;
      keys.forEach((k) => {
        if (out.length >= count) return;
        const g = groups.get(k);
        if (g && g.length) {
          out.push(g.shift());
          progress = true;
        }
      });
    }
    return out;
  }

  function dailyPlanIds(count) {
    const limit = count || 15;
    const rng = mulberry32(hashString(dateKey() + "|daily-plan"));
    const ids = [];
    const add = (id) => {
      if (id && BY_ID.has(id) && !ids.includes(id) && ids.length < limit) ids.push(id);
    };
    dueQuestions().forEach((q) => add(q.id));
    Object.keys(state.mistakes).sort((a, b) => (state.mistakes[b].ts || 0) - (state.mistakes[a].ts || 0)).forEach(add);
    const weak = weakestChapter();
    if (weak) {
      shuffleWith(BY_CH[weak.id], rng).forEach((q) => {
        if (!state.srs[q.id]) add(q.id);
      });
    }
    const remaining = RAW.filter((q) => !ids.includes(q.id));
    pickBalancedFrom(remaining, limit - ids.length, rng).forEach((q) => add(q.id));
    if (ids.length < limit) {
      shuffleWith(RAW, rng).forEach((q) => add(q.id));
    }
    return ids.slice(0, limit);
  }

  function pickChapterSession(chId, count) {
    const limit = count || 10;
    const rng = mulberry32(hashString(chId + "|" + (Date.now() % 1000000)));
    const now = Date.now();
    const scored = shuffleWith(BY_CH[chId], rng).map((q, i) => {
      const s = state.srs[q.id];
      let rank = 3;
      if (!s) rank = 0;
      else if (Number(s.due || 0) <= now) rank = 0;
      else if ((s.level || 0) < 3) rank = 1;
      else rank = 2;
      return { q: q, rank: rank, r: i };
    });
    scored.sort((a, b) => a.rank - b.rank || a.r - b.r);
    return scored.slice(0, limit).map((x) => x.q.id);
  }

  function randomExamIds(count) {
    const limit = count || 20;
    const rng = mulberry32(hashString("random-exam|" + Date.now()));
    return pickBalancedFrom(RAW, limit, rng).map((q) => q.id);
  }

  function filterPoolForSetup(chapters, filters) {
    const f = filters || {};
    const types = Array.isArray(f.types) && f.types.length ? f.types : null;
    const source = f.source || "all";
    const scope = f.scope || "all";
    return RAW.filter((q) => {
      if (!chapters.includes(q.ch)) return false;
      if (types && !types.includes(q.type)) return false;
      if (source === "homework" && q.suite !== "homework") return false;
      if (source === "slides" && !q.slide) return false;
      if (source === "review" && !isReview(q)) return false;
      if (source === "lecture" && q.suite === "homework") return false;
      if (scope === "mistakes" && !state.mistakes[q.id]) return false;
      if (scope === "bookmarked" && !state.bookmarks.includes(q.id)) return false;
      if (scope === "unmastered") {
        const s = state.srs[q.id];
        if (s && (s.level || 0) >= 3) return false;
      }
      return true;
    });
  }

  function customSessionIds(chapters, count, filters) {
    const limit = count || 15;
    const pool = filterPoolForSetup(chapters, filters);
    const rng = mulberry32(hashString("custom|" + Date.now() + "|" + chapters.join(",")));
    if (chapters.length === 1) {
      const qs = shuffleWith(pool, rng).slice(0, limit).map((q) => q.id);
      return qs;
    }
    return pickBalancedFrom(pool, limit, rng).map((q) => q.id);
  }

  /* ------------------------------------------------------------------------
     Recording answers & session lifecycle
     ------------------------------------------------------------------------ */
  function recordAnswer(q, selectedDisplay, meta) {
    const picked = normalizeSelection(selectedDisplay, q);
    const correct = isCorrectAnswer(q, picked);
    let original;
    if (q.type === "fill") original = picked.slice();
    else if (q.type === "sort") original = picked.map((i) => q.order[i]);
    else original = picked.map((i) => q.order[i]).sort((a, b) => a - b);
    const now = Date.now();
    const prev = state.srs[q.id] || { level: 0, seen: 0, correct: 0, wrong: 0, due: 0, last: 0 };
    const level = correct ? Math.min(5, (prev.level || 0) + 1) : 0;
    state.srs[q.id] = {
      level: level,
      due: now + INTERVALS[level] * DAY,
      last: now,
      seen: (prev.seen || 0) + 1,
      correct: (prev.correct || 0) + (correct ? 1 : 0),
      wrong: (prev.wrong || 0) + (correct ? 0 : 1)
    };
    state.attempts.push({ qid: q.id, ok: correct, ts: now, ch: q.ch, type: q.type, topic: q.topic });
    if (state.attempts.length > 6000) state.attempts.splice(0, state.attempts.length - 6000);
    const dk = dateKey(now);
    const day = state.daily[dk] || (state.daily[dk] = { total: 0, correct: 0, seconds: 0 });
    day.total += 1;
    if (correct) day.correct += 1;
    if (correct) {
      delete state.mistakes[q.id];
    } else {
      state.mistakes[q.id] = { wrong: original, ts: now, count: ((state.mistakes[q.id] || {}).count || 0) + 1 };
    }
    return correct;
  }

  function makeSession(opts) {
    const id = "s" + seededTime();
    const prepared = opts.ids.map((qid) => prepareQuestion(BY_ID.get(qid), id));
    return {
      id: id,
      mode: opts.mode || "custom",
      title: opts.title || "练习",
      exam: !!opts.exam,
      immediate: !opts.exam,
      timedSec: Number(opts.timedSec) || 0,
      questions: prepared,
      index: 0,
      selections: {},
      submitted: {},
      answers: {},
      recorded: {},
      elapsedBase: 0,
      activeSince: Date.now(),
      finished: false,
      startedAt: Date.now(),
      combo: 0,
      maxCombo: 0,
      chapters: Array.from(new Set(prepared.map((q) => q.ch))),
      returnTo: opts.returnTo || ""
    };
  }

  function beginSession(opts) {
    closeModal();
    state.current = makeSession(opts);
    autoFinishing = false;
    saveState();
    go("#/practice");
  }

  function requestSession(opts) {
    if (!opts || !opts.ids || !opts.ids.length) {
      toast("没有可用的题目。", "error");
      return;
    }
    if (liveCurrent()) {
      askConfirm({
        title: "覆盖当前练习？",
        copy: "你还有一场未完成的练习。开始新练习后，上一场的作答进度将不能恢复。",
        confirmLabel: "覆盖并开始",
        onConfirm: () => beginSession(opts)
      });
      return;
    }
    beginSession(opts);
  }

  function finishSession(auto) {
    const s = state.current;
    if (!s || s.finished) return;
    if (!s.immediate) {
      s.questions.forEach((q) => {
        const sel = s.selections[q.id];
        if (isAnswered(q, sel)) s.answers[q.id] = normalizeSelection(sel, q);
      });
    }
    s.questions.forEach((q) => {
      const ans = s.answers[q.id];
      if (isAnswered(q, ans) && !s.recorded[q.id]) {
        recordAnswer(q, ans, { mode: s.mode });
        s.recorded[q.id] = true;
      }
    });
    let correct = 0;
    let answered = 0;
    const byChapter = {};
    s.questions.forEach((q) => {
      const ans = s.answers[q.id];
      const has = isAnswered(q, ans);
      const ok = has && isCorrectAnswer(q, ans);
      if (!byChapter[q.ch]) byChapter[q.ch] = { total: 0, correct: 0, answered: 0 };
      byChapter[q.ch].total += 1;
      if (has) {
        answered += 1;
        byChapter[q.ch].answered += 1;
      }
      if (ok) {
        correct += 1;
        byChapter[q.ch].correct += 1;
      }
    });
    const elapsed = elapsedOf(s);
    s.elapsedBase = elapsed;
    s.activeSince = null;
    s.finished = true;
    const total = s.questions.length;
    const score = total ? Math.round((correct / total) * 100) : 0;
    s.result = {
      total: total,
      correct: correct,
      wrong: answered - correct,
      unanswered: total - answered,
      score: score,
      elapsedSec: Math.round(elapsed),
      byChapter: byChapter,
      finishedAt: Date.now(),
      auto: !!auto
    };
    const dk = dateKey();
    const day = state.daily[dk] || (state.daily[dk] = { total: 0, correct: 0, seconds: 0 });
    day.seconds = (day.seconds || 0) + Math.round(elapsed);
    state.sessions.unshift({
      id: s.id,
      mode: s.mode,
      title: s.title,
      score: score,
      total: total,
      correct: correct,
      elapsedSec: Math.round(elapsed),
      at: Date.now(),
      chapters: s.chapters
    });
    if (state.sessions.length > 80) state.sessions.length = 80;
    if (s.mode === "single") {
      const target = s.returnTo || "#/bank";
      const result = s.result;
      state.current = null;
      saveState();
      toast(result.correct === result.total ? "这题答对了，已记入学习记录。" : "已记入错题本，稍后可以再练一次。", result.correct === result.total ? "ok" : "error");
      go(target);
    } else {
      saveState();
      go("#/result");
    }
  }

  function submitCurrent() {
    const s = state.current;
    if (!s || s.finished || !s.immediate) return;
    const q = currentQuestion(s);
    if (s.submitted[q.id]) return;
    const sel = normalizeSelection(s.selections[q.id], q);
    if (!isAnswered(q, sel)) {
      toast(q.type === "fill" ? "先填写至少一个空，再提交。" : q.type === "sort" ? "先按顺序点击步骤，再提交。" : "先选择一个答案，再提交。");
      return;
    }
    s.answers[q.id] = sel;
    s.submitted[q.id] = true;
    s.recorded[q.id] = true;
    const ok = recordAnswer(q, sel, { mode: s.mode });
    if (ok) {
      s.combo = (s.combo || 0) + 1;
      s.maxCombo = Math.max(s.maxCombo || 0, s.combo);
      state.bestCombo = Math.max(state.bestCombo || 0, s.combo);
      if (window.KERNEL_FX && window.KERNEL_FX.sound) window.KERNEL_FX.sound.correct(s.combo);
    } else {
      s.combo = 0;
      if (window.KERNEL_FX && window.KERNEL_FX.sound) window.KERNEL_FX.sound.wrong();
    }
    updateHeader();
    saveState();
    renderPractice({ keepScroll: true, focus: "primary", verdict: ok ? "correct" : "wrong" });
  }

  function nextQuestion() {
    const s = state.current;
    if (!s || s.finished) return;
    const q = currentQuestion(s);
    if (s.immediate && !s.submitted[q.id]) {
      toast("先把这一题提交，再继续。");
      return;
    }
    if (s.index >= s.questions.length - 1) {
      if (s.immediate) finishSession(false);
      else openExamConfirm();
      return;
    }
    s.index += 1;
    saveState();
    renderPractice({ focus: "question", slideDir: "next" });
  }

  function prevQuestion() {
    const s = state.current;
    if (!s || s.finished || s.index <= 0) return;
    s.index -= 1;
    saveState();
    renderPractice({ focus: "question", slideDir: "prev" });
  }

  function gotoQuestion(index) {
    const s = state.current;
    if (!s || s.finished) return;
    const i = clamp(index, 0, s.questions.length - 1);
    if (i === s.index) return;
    s.index = i;
    saveState();
    renderPractice({ focus: "question" });
  }

  function startDaily() {
    requestSession({
      ids: dailyPlanIds(15),
      mode: "daily",
      title: "今日练习",
      exam: false
    });
  }

  function startChapter(chId) {
    const c = CH_MAP.get(Number(chId));
    if (!c) return;
    requestSession({
      ids: pickChapterSession(c.id, 10),
      mode: "chapter",
      title: `第 ${c.id} 章 · ${c.name}`,
      exam: false
    });
  }

  function startRandomExam() {
    const ids = randomExamIds(20);
    requestSession({
      ids: ids,
      mode: "exam",
      title: "随机模拟卷",
      exam: true,
      timedSec: 20 * 72
    });
  }

  function startMistakes() {
    const ids = Object.keys(state.mistakes)
      .filter((id) => BY_ID.has(id))
      .sort((a, b) => (state.mistakes[b].ts || 0) - (state.mistakes[a].ts || 0))
      .slice(0, 20);
    if (!ids.length) {
      toast("错题本还是空的，先去刷几题。");
      return;
    }
    requestSession({
      ids: ids,
      mode: "mistakes",
      title: "错题回炉",
      exam: false
    });
  }

  function startSingle(qid, returnTo) {
    if (!BY_ID.has(qid)) return;
    requestSession({
      ids: [qid],
      mode: "single",
      title: "单题精练",
      exam: false,
      returnTo: returnTo || "#/bank"
    });
  }

  /* ========================================================================
     Views — shared fragments
     ======================================================================== */
  function ringSvg(percent) {
    const p = clamp(Number(percent) || 0, 0, 100);
    return '<svg viewBox="0 0 100 100" aria-hidden="true" data-ring="' + p + '"><circle class="ring-bg" cx="50" cy="50" r="42" pathLength="100"></circle><circle class="ring-fill" cx="50" cy="50" r="42" pathLength="100"></circle></svg>';
  }

  function animateRings(root) {
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    root.querySelectorAll(".plan-ring, .result-ring").forEach((el) => {
      const target = el.style.getPropertyValue("--ring");
      if (!target) return;
      el.style.setProperty("--ring", "0");
      requestAnimationFrame(() => {
        requestAnimationFrame(() => el.style.setProperty("--ring", target.trim()));
      });
    });
  }

  function animateScoreValue(root, score) {
    if (reducedMotion()) return;
    const value = root.querySelector(".score-value");
    if (!value) return;
    const start = performance.now();
    const duration = 900;
    const tick = (now) => {
      const progress = clamp((now - start) / duration, 0, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      value.textContent = String(Math.round(score * eased));
      if (progress < 1) requestAnimationFrame(tick);
      else value.textContent = String(score);
    };
    value.textContent = "0";
    requestAnimationFrame(tick);
  }

  function celebrateResult(root, score) {
    if (score >= 90 && window.KERNEL_FX && window.KERNEL_FX.sound) window.KERNEL_FX.sound.celebrate();
    if (reducedMotion() || score < 90) return;
    const card = root.querySelector(".result-score-card");
    if (!card) return;
    const colors = ["var(--lime)", "var(--orange)", "var(--cyan)", "#f4f1e9"];
    const count = score >= 100 ? 36 : 26;
    const baseDelay = 650;
    card.classList.add("is-celebrating");
    const sparks = [];
    for (let i = 0; i < count; i++) {
      const spark = document.createElement("i");
      spark.className = "score-spark";
      spark.setAttribute("aria-hidden", "true");
      const angle = (Math.PI * 2 * i) / count + ((i % 5) - 2) * 0.045;
      const radius = 92 + (i % 4) * 34 + (score >= 100 ? 18 : 0);
      spark.style.setProperty("--x", (Math.cos(angle) * radius).toFixed(1) + "px");
      spark.style.setProperty("--y", (Math.sin(angle) * radius).toFixed(1) + "px");
      spark.style.setProperty("--r", ((i * 73) % 360 - 180) + "deg");
      spark.style.setProperty("--c", colors[i % colors.length]);
      spark.style.setProperty("--delay", baseDelay + (i % 6) * 30 + "ms");
      spark.style.setProperty("--dur", 760 + (i % 5) * 120 + "ms");
      card.appendChild(spark);
      sparks.push(spark);
    }
    setTimeout(() => {
      card.classList.remove("is-celebrating");
      sparks.forEach((spark) => spark.remove());
    }, 2600);
  }

  function weekChartHtml(days) {
    const max = Math.max(8, ...days.map((d) => d.count));
    return '<div class="week-chart">' + days.map((d) => {
      const p = d.count ? Math.max(0.08, d.count / max) : 0;
      return '<div class="week-col ' + (d.isToday ? "is-today" : "") + '">' +
        '<span class="week-count ' + (d.count ? "is-visible" : "") + '">' + d.count + '</span>' +
        '<div class="week-bar"><i style="--p:' + p.toFixed(3) + '"></i></div>' +
        '<span class="week-day">' + esc(d.label) + '</span>' +
        '</div>';
    }).join("") + '</div>';
  }

  function chapterRowsHtml() {
    return CHAPTERS.map((c) => {
      const st = chapterStats(c.id);
      const p = st.total ? st.mastered / st.total : 0;
      return '<button class="chapter-row" type="button" data-action="start-chapter" data-ch="' + c.id + '">' +
        '<span class="chapter-no">' + pad2(c.id) + '</span>' +
        '<span class="chapter-info">' +
          '<span class="chapter-info-top"><span class="chapter-name">' + esc(c.name) + '</span><span class="tag chapter-mini">' + esc(c.lectures) + '</span></span>' +
          '<span class="chapter-desc">' + esc(c.blurb) + '</span>' +
        '</span>' +
        '<span class="chapter-progress">' +
          '<span class="chapter-progress-top"><span>已掌握</span><strong>' + st.mastered + ' / ' + st.total + '</strong></span>' +
          '<span class="bar-track"><i class="bar-fill" style="--p:' + p.toFixed(3) + '"></i></span>' +
        '</span>' +
        '<span class="chapter-arrow">' + icon("arrow-up-right") + '</span>' +
      '</button>';
    }).join("");
  }

  function emptyState(opts) {
    return '<div class="empty-state">' +
      '<span class="empty-mark">' + icon(opts.icon || "book-open") + '</span>' +
      '<h2>' + esc(opts.title) + '</h2>' +
      '<p>' + esc(opts.copy) + '</p>' +
      (opts.buttons || "") +
      '</div>';
  }

  function buildHomePlan(o, due, mistakeCount, current) {
    if (current) {
      const answered = current.questions.filter((q) => {
        return isAnswered(q, current.answers[q.id] || current.selections[q.id]);
      }).length;
      return {
        title: "上次的练习，还差一点。",
        copy: "「" + current.title + "」的作答进度已经保存在本机，计时也停在离开的地方。",
        pills: [current.title, answered + " / " + current.questions.length + " 已作答", "进度已保存"],
        action: "resume-session",
        data: "",
        cta: "继续上次练习",
        foot: "进度只保存在本机，随时可以接着刷。"
      };
    }
    if (due.length || mistakeCount) {
      return {
        title: "先把到期复习清掉。",
        copy: "间隔复习把今天该回看的题排在了最前面，再混入少量新题，把记忆重新钉牢。",
        pills: [due.length + " 道到期复习", mistakeCount + " 道错题回炉", "约 15 分钟"],
        action: "start-daily",
        data: "",
        cta: "开始今日练习",
        foot: "按到期时间排序，先清旧账。"
      };
    }
    if (o.seen === 0) {
      return {
        title: "先摸底 15 题，找到你的起点。",
        copy: "从 8 章中均衡抽题，答完立刻看到解析、出处和章节掌握度，不用先做计划。",
        pills: ["8 章均衡抽题", "15 道精选题", "含解析与出处"],
        action: "start-daily",
        data: "",
        cta: "开始今日练习",
        foot: "答完自动生成正确率与章节掌握度。"
      };
    }
    const weak = weakestChapter();
    if (weak && weak.remaining > 0) {
      return {
        title: "下一块硬骨头：" + weak.short + "。",
        copy: "第 " + weak.id + " 章「" + weak.name + "」还有 " + weak.remaining + " 道题尚未掌握。集中练 10 题，比重刷整本题库更划算。",
        pills: ["第 " + weak.id + " 章 · " + weak.short, weak.remaining + " 道待掌握", "约 10 分钟"],
        action: "start-chapter",
        data: ' data-ch="' + weak.id + '"',
        cta: "开始第 " + weak.id + " 章",
        foot: "薄弱章节按历史正确率与未掌握题量计算。"
      };
    }
    return {
      title: "手感不错，保持一轮。",
      copy: "八章都已经建立掌握度。用 15 道混合题保持调度感，顺便触发到期复习。",
      pills: ["跨章节混合", "15 道题", "到期优先"],
      action: "start-daily",
      data: "",
      cta: "保持手感 15 题",
      foot: "间隔复习会自动帮你安排下一次回看。"
    };
  }

  /* ========================================================================
     Home
     ======================================================================== */
  const KINETIC_ITEMS = [
    ["进程调度", "PROCESS", "lab:cpu"],
    ["内存分配", "MEMORY", "ch:4"],
    ["缺页中断", "PAGE FAULT", "lab:page"],
    ["死锁避免", "DEADLOCK", "lab:banker"],
    ["文件系统", "FILESYSTEM", "ch:7"],
    ["磁盘寻道", "DISK I/O", "lab:disk"],
    ["虚拟存储", "VIRTUAL MEM", "lab:page"],
    ["中断处理", "INTERRUPT", "ch:6"]
  ];

  function kineticBandMarkup() {
    const group = KINETIC_ITEMS.map(([cn, en, jump]) =>
      '<button class="kinetic-item" type="button" data-action="kinetic-jump" data-jump="' + jump + '" tabindex="-1"><b>' + cn + '</b><span>' + en + '</span><i class="kinetic-dot"></i></button>'
    ).join("");
    return '<div class="kinetic-band" aria-label="快捷核心专题导航"><div class="kinetic-track">' + group + group + group + '</div></div>';
  }

  const DEMO_QUESTIONS = [
    {
      tag: "进程与线程",
      q: "某进程的时间片用完了，它会进入什么状态？",
      opts: ["阻塞态", "就绪态", "终止态", "创建态"],
      answer: 1,
      ok: "时间片用完 → 就绪态，等待下次调度。（PPT 出处：第2讲《进程的基本概念》p.12–16）",
      no: "再想想：时间片用完只是让出处理机，并没有等待某个事件。"
    },
    {
      tag: "虚拟存储器",
      q: "哪种页面置换算法可能产生 Belady 异常？",
      opts: ["LRU", "OPT", "FIFO", "Clock"],
      answer: 2,
      ok: "FIFO 可能产生 Belady 异常：帧数增加，缺页反而变多。（PPT 出处：第13讲《存储器管理4》p.8，Belady 异常为教材延伸）",
      no: "再想想：Belady 异常和页面进入内存的先后顺序有关。"
    },
    {
      tag: "死锁避免",
      q: "系统处于安全状态意味着什么？",
      opts: ["一定不会死锁", "一定已经死锁", "存在安全序列", "资源已经耗尽"],
      answer: 2,
      ok: "安全状态 = 存在安全序列，按该序列推进，所有进程都能完成。（PPT 出处：第8讲《处理机调度与死锁3》p.11–12）",
      no: "再想想：安全状态讨论的是「是否存在一种推进顺序」。"
    }
  ];

  function demoCardInner(index) {
    const demo = DEMO_QUESTIONS[index] || DEMO_QUESTIONS[0];
    const step = String(index + 1).padStart(2, "0") + " / " + String(DEMO_QUESTIONS.length).padStart(2, "0");
    return '<div class="deck-top"><span class="mono-label">今日一题 / FREE DEMO <i class="deck-count">' + step + '</i></span><span class="deck-chip">' + esc(demo.tag) + '</span></div>' +
      '<p class="deck-q">' + esc(demo.q) + '</p>' +
      '<div class="deck-options" role="group" aria-label="示例题选项">' +
      demo.opts.map((opt, i) => '<button class="deck-opt" type="button" data-demo-answer="' + demo.answer + '" data-demo-opt="' + i + '"><span class="opt-key">' + LETTERS[i] + '</span><span>' + esc(opt) + '</span></button>').join("") +
      '</div>' +
      '<div class="deck-foot" id="demo-foot" aria-live="polite"><span class="deck-foot-icon">' + icon("arrow-right") + '</span><span>点一个选项，直接看反馈</span></div>';
  }

  function renderHome() {
    const o = overallStats();
    const due = dueQuestions();
    const mistakeCount = Object.keys(state.mistakes).filter((id) => BY_ID.has(id)).length;
    const current = liveCurrent();
    const todayCount = (state.daily[dateKey()] || {}).total || 0;
    const goal = state.settings.dailyGoal || 20;
    const goalPct = clamp((todayCount / goal) * 100, 0, 100);
    const streak = streakDays();
    const plan = buildHomePlan(o, due, mistakeCount, current);
    const week = lastNDays(7);
    const weekTotal = week.reduce((sum, d) => sum + d.count, 0);
    const duePreview = due.slice(0, 3);
    const acc = o.accuracy == null ? null : Math.round(o.accuracy * 100);

    const heroPrimary = current
      ? '<button class="btn btn-primary" type="button" data-action="resume-session">继续上次练习' + icon("arrow-right") + '</button>' +
        '<button class="btn btn-outline" type="button" data-action="start-daily">开始今日练习</button>'
      : '<button class="btn btn-primary" type="button" data-action="start-daily">开始今日练习' + icon("arrow-right") + '</button>' +
        '<button class="btn btn-outline" type="button" data-action="open-setup">' + icon("layers") + '组一套随机卷</button>';

    const todayPanel = duePreview.length
      ? '<ul class="today-list">' + duePreview.map((q) => {
          const c = CH_MAP.get(q.ch);
          return '<li><span class="today-dot"></span><span class="today-text">' + esc(q.topic) + ' · ' + esc(q.q) + '</span><small>' + esc(c ? c.short : "") + '</small></li>';
        }).join("") + '</ul>' +
        '<div class="today-foot"><span>还有 ' + Math.max(0, due.length - duePreview.length) + ' 道到期复习</span><button class="text-link" type="button" data-action="start-daily">全部开始 ' + icon("arrow-right") + '</button></div>'
      : '<div class="today-empty"><span class="today-empty-mark">' + icon("target") + '</span><p>今天没有到期复习。<br>做一套题，给明天留一点复习素材。</p></div>' +
        '<button class="btn btn-soft btn-wide btn-sm" type="button" data-action="start-random-exam">' + icon("shuffle") + '随机模拟卷</button>';

    return '<div class="view home-view">' +
      kineticBandMarkup() +
      '<section class="hero">' +
        '<div class="hero-aura" aria-hidden="true"><span class="aura-blob aura-one"></span><span class="aura-blob aura-two"></span><span class="aura-grid"></span><span class="hero-glow"></span></div>' +
        '<div class="hero-copy">' +
          '<p class="eyebrow reveal" style="--d:0ms"><span class="dot"></span>2026 期末冲刺 · 操作系统刷题系统</p>' +
          '<h1 class="hero-title">' +
            '<span class="hero-line reveal" style="--d:50ms">把操作系统，</span>' +
            '<span class="hero-line reveal" style="--d:100ms">刷成<span class="mark">肌肉记忆</span></span>' +
          '</h1>' +
          '<p class="hero-lede reveal" style="--d:170ms">从 <strong>22 份课堂课件和 ' + HOMEWORK_SETS.length + ' 套学习通作业</strong>里整理出 <strong>' + RAW.length + ' 道题</strong>。每道题都有解析、出处和复习节奏，让练习不再是“做过就忘”。</p>' +
          '<div class="hero-actions reveal" style="--d:230ms">' + heroPrimary + '</div>' +
          '<div class="hero-meta reveal" style="--d:290ms">' +
            '<span><strong>' + RAW.length + '</strong>道精选题</span>' +
            '<span><strong>8</strong>章全覆盖</span>' +
            '<span><strong>' + HOMEWORK_SETS.length + '</strong>套学习通作业</span>' +
          '</div>' +
        '</div>' +
        '<div class="hero-stage">' +
          '<div class="stage-wrap">' +
            '<div class="stage-tilt">' +
              '<div class="stage-core" aria-hidden="true">' +
                '<span class="core-ring ring-a"></span>' +
                '<span class="core-ring ring-b"></span>' +
                '<span class="core-ring ring-c"></span>' +
                '<svg class="core-type" viewBox="0 0 640 640" aria-hidden="true" focusable="false">' +
                  '<defs><path id="core-type-path" d="M320,320 m-282,0 a282,282 0 1,1 564,0 a282,282 0 1,1 -564,0"></path></defs>' +
                  '<text><textPath href="#core-type-path">KERNEL/OS · PROCESS · MEMORY · SCHEDULING · DEADLOCK · FILESYSTEM · I/O · INTERRUPT · VIRTUAL MEMORY · PAGE FAULT · CACHE · SYSCALL · KERNEL/OS · PROCESS · MEMORY · SCHEDULING · DEADLOCK · FILESYSTEM · I/O · INTERRUPT · VIRTUAL MEMORY · PAGE FAULT · CACHE · SYSCALL ·</textPath></text>' +
                '</svg>' +
              '</div>' +
              '<div class="stage-slab" aria-hidden="true"></div>' +
              '<div class="stage-orbit" aria-hidden="true"></div>' +
              '<div class="stage-sticker" aria-hidden="true">2026<br>FINAL<br>SPRINT</div>' +
              '<div class="stage-note" aria-hidden="true"><i></i>' + RAW.length + ' 道题 · 100% 对齐</div>' +
              '<div class="deck-wrap" id="demo-deck" data-demo-index="0">' +
                '<div class="deck-card back-2" aria-hidden="true"></div>' +
                '<div class="deck-card back-1" aria-hidden="true"></div>' +
                '<article class="deck-card front" aria-label="今日一题示例">' + demoCardInner(0) + '</article>' +
              '</div>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<span class="hero-lens" aria-hidden="true"></span>' +
      '</section>' +

      '<section class="home-section wrap" id="dashboard">' +
        '<div class="section-head">' +
          '<div><p class="eyebrow"><span class="dot"></span>你的学习驾驶舱</p><h2>今天，<br class="mobile-break">先拿下最该拿的分。</h2></div>' +
          '<div class="section-head-aside page-head-aside"><a class="btn btn-soft btn-sm" href="#/bank?source=review">' + icon("book-open") + '复习 PPT 做题</a><button class="btn btn-outline btn-sm" type="button" data-action="open-setup">' + icon("sliders") + '自定义组卷</button></div>' +
        '</div>' +
        '<div class="dash-grid">' +
          '<article class="plan-card">' +
            '<div class="plan-top"><span class="plan-label">今日计划 / DAILY RUN</span><span class="plan-time">' + icon("clock") + '约 15 分钟</span></div>' +
            '<div class="plan-body">' +
              '<div><h3>' + esc(plan.title) + '</h3><p>' + esc(plan.copy) + '</p></div>' +
              '<div class="plan-ring" style="--ring:' + goalPct.toFixed(1) + '">' + ringSvg(goalPct) + '<div class="plan-ring-text"><strong>' + todayCount + '/' + goal + '</strong><small>今日进度</small></div></div>' +
            '</div>' +
            '<ul class="plan-checklist">' + plan.pills.map((p) => '<li>' + esc(p) + '</li>').join("") + '</ul>' +
            '<div class="plan-foot"><button class="btn btn-dark" type="button" data-action="' + plan.action + '"' + plan.data + '>' + esc(plan.cta) + icon("arrow-right") + '</button><small>' + esc(plan.foot) + '</small></div>' +
          '</article>' +
          '<div class="stat-grid">' +
            '<article class="stat-card"><div class="stat-top"><span class="mono-label">MASTERED</span><span class="stat-icon">' + icon("target") + '</span></div><div><p class="stat-value"><span data-count-to="' + o.mastered + '">' + o.mastered + '</span><small>/ ' + RAW.length + '</small></p><p class="stat-note">' + (o.seen ? o.seen + ' 题已开始 · 连续答对 3 次记为掌握' : "还没有作答记录，先刷一组") + '</p></div></article>' +
            '<article class="stat-card"><div class="stat-top"><span class="mono-label">ACCURACY</span><span class="stat-icon">' + icon("chart") + '</span></div><div><p class="stat-value">' + (acc == null ? "—" : '<span data-count-to="' + acc + '">' + acc + '</span><small>%</small>') + '</p><p class="stat-note">' + (o.attempts ? "累计作答 " + o.attempts + " 次" : "完成练习后开始统计") + '</p></div></article>' +
            '<article class="stat-card"><div class="stat-top"><span class="mono-label">STREAK</span><span class="stat-icon">' + icon("flame") + '</span></div><div><p class="stat-value"><span data-count-to="' + streak + '">' + streak + '</span><small>天</small></p><p class="stat-note">' + (streak ? "今日已完成 " + todayCount + " 题" : "完成一组练习，点亮第一天") + '</p></div></article>' +
            '<article class="stat-card"><div class="stat-top"><span class="mono-label">DUE REVIEW</span><span class="stat-icon">' + icon("rotate") + '</span></div><div><p class="stat-value"><span data-count-to="' + due.length + '">' + due.length + '</span><small>题</small></p><p class="stat-note">错题本 ' + mistakeCount + ' 题 · 到期优先回看</p></div></article>' +
          '</div>' +
        '</div>' +
        '<div class="studio-bento">' +
          '<article class="feature-bento-card is-dark">' +
            '<div>' +
              '<div class="feature-bento-top">' +
                '<div><p class="eyebrow"><span class="dot"></span>KERNEL LAB · 4 LIVE SIMULATORS</p><h3>内核可视化<em>实验室</em></h3></div>' +
                '<span class="tag accent">交互推演</span>' +
              '</div>' +
              '<p>亲手跑一遍 CPU 进程甘特图、复现 FIFO Belady 异常、逐步验证银行家安全序列与磁盘磁头寻道轨迹。</p>' +
            '</div>' +
            '<div class="mini-gantt" aria-hidden="true">' +
              '<div class="mini-gantt-head"><span>LIVE SCHEDULER · RR / SJF / HRRN</span><span>60FPS</span></div>' +
              '<div class="mini-gantt-bars"><span>P1</span><span>P2</span><span>P3</span><span>P4</span><span>P1</span></div>' +
            '</div>' +
            '<div class="feature-chip-row">' +
              '<button class="feature-jump-chip" type="button" data-action="open-lab-tool" data-tool="cpu">' + icon("cpu") + 'CPU 调度台</button>' +
              '<button class="feature-jump-chip" type="button" data-action="open-lab-tool" data-tool="page">页面置换 · Belady</button>' +
              '<button class="feature-jump-chip" type="button" data-action="open-lab-tool" data-tool="banker">银行家算法</button>' +
              '<button class="feature-jump-chip" type="button" data-action="open-lab-tool" data-tool="disk">磁盘寻道雷达</button>' +
            '</div>' +
          '</article>' +
          '<article class="feature-bento-card is-editorial">' +
            '<div>' +
              '<div class="feature-bento-top">' +
                '<div><p class="eyebrow"><span class="dot"></span>3D FLASHCARDS · SPACED RECALL</p><h3>3D 空间<em>记忆闪卡</em></h3></div>' +
                '<span class="tag">手势 + 快捷键</span>' +
              '</div>' +
              '<p>物理拖拽左右划卡、3D 透视翻面核对解析与出处，进度直接同步本机间隔复习曲线。</p>' +
            '</div>' +
            '<div class="mini-fc-preview" aria-hidden="true">' +
              '<div class="mini-fc-card c2"></div>' +
              '<div class="mini-fc-card c1"></div>' +
              '<div class="mini-fc-card c0"><span>Space 翻面 · 拖拽评级</span><span class="tag accent">SRS</span></div>' +
            '</div>' +
            '<div class="hero-actions">' +
              '<button class="btn btn-primary btn-sm" type="button" data-action="open-flashcards" data-source="smart">开始智能闪卡' + icon("arrow-right") + '</button>' +
              '<button class="btn btn-outline btn-sm" type="button" data-action="open-flashcards" data-source="mistakes">错题速刷</button>' +
            '</div>' +
          '</article>' +
        '</div>' +
        '<div class="dash-lower">' +
          '<div class="panel-card">' +
            '<div class="panel-head"><div><p class="eyebrow">CHAPTER MAP</p><h3>八章进度</h3><p>从引论到磁盘，每一章都标好了位置。</p></div><button class="text-link" type="button" data-action="open-setup">组一套专属卷 ' + icon("arrow-right") + '</button></div>' +
            '<div class="chapter-list">' + chapterRowsHtml() + '</div>' +
          '</div>' +
          '<div class="side-stack">' +
            '<div class="panel-card activity-panel">' +
              '<div class="panel-head"><div><p class="eyebrow">7-DAY PULSE</p><h3>本周节律</h3></div><span class="tag">' + streak + ' 天连续</span></div>' +
              '<p class="activity-number">' + weekTotal + '<small>题 / 近 7 天</small></p>' +
              weekChartHtml(week) +
              '<div class="activity-foot"><span>今日目标 ' + todayCount + ' / ' + goal + '</span><span class="bar-track"><i class="bar-fill lime" style="--p:' + (goalPct / 100).toFixed(3) + '"></i></span></div>' +
            '</div>' +
            '<div class="panel-card">' +
              '<div class="panel-head"><div><p class="eyebrow">UP NEXT</p><h3>' + (duePreview.length ? "待复习队列" : "接下来") + '</h3></div><span class="mono-label">' + (duePreview.length ? due.length + " DUE" : "ALL CLEAR") + '</span></div>' +
              todayPanel +
            '</div>' +
          '</div>' +
        '</div>' +
      '</section>' +

      '<section class="home-section wrap">' +
        '<div class="cta-band">' +
          '<div class="cta-band-copy"><p class="eyebrow"><span class="dot"></span>READY WHEN YOU ARE</p><h2>题库已经摊开，<br>选一种节奏开始。</h2></div>' +
          '<div class="cta-band-actions">' +
            '<button class="btn btn-lime" type="button" data-action="start-daily">今日 15 题' + icon("arrow-right") + '</button>' +
            '<button class="btn btn-band-ghost" type="button" data-action="start-random-exam">' + icon("shuffle") + '组一套随机卷</button>' +
            '<button class="btn btn-band-ghost" type="button" data-action="open-setup">' + icon("sliders") + '自定义组卷</button>' +
          '</div>' +
        '</div>' +
      '</section>' +
    '</div>';
  }

  /* ========================================================================
     Practice
     ======================================================================== */
  function timerMarkup(s) {
    const remain = s.timedSec ? Math.max(0, s.timedSec - elapsedOf(s)) : elapsedOf(s);
    const cls = s.timedSec ? (remain <= 60 ? " is-danger" : remain <= 300 ? " is-warning" : "") : "";
    return '<span class="timer-pill' + cls + '" id="timer-pill">' + icon("clock") + '<span id="timer-text">' + formatTime(remain) + '</span></span>';
  }

  function optionsMarkup(s, q, selected, submitted) {
    const correct = new Set(q.answer);
    const selectedSet = new Set(selected);
    const inputType = q.type === "multi" ? "checkbox" : "radio";
    const groupRole = q.type === "multi" ? "group" : "radiogroup";
    return '<div class="options ' + (submitted ? "is-locked" : "") + '" role="' + groupRole + '" aria-labelledby="question-title">' +
      q.opts.map((opt, i) => {
        let cls = "option";
        let result = "";
        if (submitted) {
          if (correct.has(i)) {
            cls += " is-correct";
            result = '<span class="opt-result">' + icon("check") + '</span>';
          } else if (selectedSet.has(i)) {
            cls += " is-wrong";
            result = '<span class="opt-result">' + icon("x") + '</span>';
          }
        } else if (selectedSet.has(i)) {
          cls += " is-selected";
        }
        return '<label class="' + cls + '" data-option="' + i + '">' +
          '<input type="' + inputType + '" name="answer-' + esc(q.id) + '" value="' + i + '"' +
          (selectedSet.has(i) && !submitted ? " checked" : "") +
          (submitted ? " disabled" : "") + '>' +
          '<span class="opt-key">' + LETTERS[i] + '</span>' +
          '<span class="opt-text">' + esc(opt) + '</span>' +
          result +
        '</label>';
      }).join("") +
    '</div>';
  }

  function fillMarkup(q, selected, submitted) {
    const cols = q.blanks.length >= 8 ? 4 : q.blanks.length > 1 ? 2 : 1;
    const shared = q.opts.length > 0;
    const numeric = !shared && q.blanks.every((b) => b.some((a) => /^[\d.]+$/.test(normalizeText(a))));
    const fields = q.blanks.map((accepted, i) => {
      const value = selected[i] || "";
      let cls = "fill-field";
      let result = "";
      if (submitted) {
        const ok = accepted.some((a) => normalizeText(a) === normalizeText(value));
        cls += ok ? " is-correct" : " is-wrong";
        result = '<span class="fill-result">' + icon(ok ? "check" : "x") + '</span>';
      }
      const label = q.blankLabels ? q.blankLabels[i] : (q.blanks.length > 1 ? "空缺 " + (i + 1) : "答案");
      if (shared) {
        const opts = q.opts.map((opt, j) =>
          '<option value="' + LETTERS[j] + '"' + (normalizeText(value) === normalizeText(LETTERS[j]) ? " selected" : "") + '>' + LETTERS[j] + " · " + esc(opt) + '</option>'
        ).join("");
        return '<label class="' + cls + '"><span class="fill-label">' + esc(label) + '</span><span class="fill-control">' +
          '<select class="fill-blank" data-blank="' + i + '" aria-label="' + esc(label) + '"' + (submitted ? " disabled" : "") + '><option value="">选择</option>' + opts + '</select>' + result +
          '</span></label>';
      }
      return '<label class="' + cls + '"><span class="fill-label">' + esc(label) + '</span><span class="fill-control">' +
        '<input class="fill-blank" data-blank="' + i + '" type="text" value="' + esc(value) + '"' + (numeric ? ' inputmode="decimal"' : "") +
        ' autocomplete="off" aria-label="' + esc(label) + '"' + (submitted ? " disabled" : "") + '>' + result +
        '</span></label>';
    }).join("");
    const bankHtml = shared
      ? '<div class="fill-bank" aria-label="共用备选答案">' + q.opts.map((opt, j) =>
          '<span><b>' + LETTERS[j] + '</b>' + esc(opt) + '</span>'
        ).join("") + '</div>'
      : "";
    return bankHtml +
      '<div class="fill-grid' + (q.blanks.length === 1 ? " is-single" : "") + '" style="--fill-cols:' + cols + '">' + fields + '</div>' +
      (shared ? '<p class="fill-hint">从 A–' + LETTERS[q.opts.length - 1] + ' 中选择每个空缺对应的答案。</p>' : "");
  }

  function sortMarkup(q, selected, submitted) {
    const order = normalizeSelection(selected, q);
    const buttons = q.opts.map((opt, i) => {
      const pos = order.indexOf(i);
      let cls = "sort-option";
      if (pos >= 0) cls += " is-selected";
      if (submitted && pos >= 0) cls += pos === q.answer.indexOf(i) ? " is-correct" : " is-wrong";
      return '<button class="' + cls + '" type="button" data-action="sort-pick" data-index="' + i + '" aria-pressed="' + (pos >= 0 ? "true" : "false") + '"' + (submitted ? " disabled" : "") + '>' +
        '<span class="sort-key">' + LETTERS[i] + '</span><span class="sort-text">' + esc(opt) + '</span>' +
        '<span class="sort-rank">' + (pos >= 0 ? pos + 1 : "") + '</span></button>';
    }).join("");
    const sequence = order.length ? order.map((i) => LETTERS[i]).join(" → ") : "尚未选择";
    return '<div class="sort-wrap">' +
      '<div class="sort-list" role="group" aria-label="按正确顺序依次点击步骤">' + buttons + '</div>' +
      '<div class="sort-order"><span class="mono-label">当前顺序</span><strong>' + sequence + '</strong></div>' +
      (submitted ? "" : '<p class="fill-hint">按正确顺序依次点击步骤；再次点击已选步骤可取消。</p>') +
    '</div>';
  }

  function navDotClass(s, q, i) {
    let cls = "nav-dot";
    if (i === s.index) cls += " is-current";
    if (s.immediate) {
      if (s.submitted[q.id]) cls += isCorrectAnswer(q, s.answers[q.id] || []) ? " is-correct" : " is-wrong";
    } else {
      const sel = s.selections[q.id];
      if (isAnswered(q, sel)) cls += " is-answered";
    }
    return cls;
  }

  function practicePrimary(s, q, submitted, sel) {
    const last = s.index >= s.questions.length - 1;
    if (s.immediate) {
      if (!submitted) {
        return {
          action: "submit-answer",
          label: "提交答案",
          icon: "check",
          disabled: !isAnswered(q, sel)
        };
      }
      if (last) {
        return {
          action: "next-question",
          label: s.mode === "single" ? "完成" : "查看结果",
          icon: "arrow-right",
          disabled: false
        };
      }
      return { action: "next-question", label: "下一题", icon: "arrow-right", disabled: false };
    }
    if (last) return { action: "open-exam-confirm", label: "交卷", icon: "trophy", disabled: false };
    return { action: "next-question", label: "下一题", icon: "arrow-right", disabled: false };
  }

  function practiceSideStats(s) {
    if (s.immediate) {
      const submitted = s.questions.filter((q) => s.submitted[q.id]);
      const right = submitted.filter((q) => isCorrectAnswer(q, s.answers[q.id] || [])).length;
      const wrong = submitted.length - right;
      return {
        rows: [
          ["已作答", submitted.length + " / " + s.questions.length],
          ["答对", right + " 题"],
          ["答错", wrong + " 题"],
          ["正确率", submitted.length ? Math.round((right / submitted.length) * 100) + "%" : "—"]
        ]
      };
    }
    const answered = s.questions.filter((q) => isAnswered(q, s.selections[q.id])).length;
    return {
      rows: [
        ["已作答", answered + " / " + s.questions.length],
        ["未作答", (s.questions.length - answered) + " 题"],
        ["当前题号", (s.index + 1) + " / " + s.questions.length]
      ]
    };
  }

  function renderPractice(opts) {
    opts = opts || {};
    const s = liveCurrent();
    if (!s) {
      app.innerHTML = '<div class="view practice-empty">' +
        emptyState({
          icon: "play",
          title: "还没有进行中的练习",
          copy: "先来一组 15 道混合题，或者直接开一套限时模拟卷。进度会自动保存在本机。",
          buttons: '<div class="hero-actions" style="justify-content:center"><button class="btn btn-primary" type="button" data-action="start-daily">开始今日练习' + icon("arrow-right") + '</button><button class="btn btn-outline" type="button" data-action="start-random-exam">' + icon("shuffle") + '随机模拟卷</button></div>'
        }) +
      '</div>';
      return;
    }
    resumeCurrent();
    const q = currentQuestion(s);
    const total = s.questions.length;
    const ch = CH_MAP.get(q.ch);
    const submitted = !!s.submitted[q.id];
    const selected = normalizeSelection(selectedFor(s, q), q);
    const correct = submitted && isCorrectAnswer(q, selected);
    const primary = practicePrimary(s, q, submitted, selected);
    const bookmark = state.bookmarks.includes(q.id);
    const sideStats = practiceSideStats(s);
    const last = s.index >= total - 1;
    const answerLabel = correctAnswerLabel(q);
    const questionType = TYPE_NAME[q.type] || "单选";
    const group = q.type === "multi" ? "多选（选出所有正确项）" : questionType;
    const answerArea = q.type === "fill" ? fillMarkup(q, selected, submitted) : q.type === "sort" ? sortMarkup(q, selected, submitted) : optionsMarkup(s, q, selected, submitted);
    const labMatch = window.KERNEL_LAB && window.KERNEL_LAB.matchLabTool ? window.KERNEL_LAB.matchLabTool(q) : null;
    const savedNote = (state.notes && state.notes[q.id]) || "";
    const explanation = submitted
      ? '<section class="explanation ' + (correct ? "is-correct" : "is-wrong") + '" id="explanation" aria-live="polite">' +
          '<div class="explanation-head">' +
            '<span class="verdict-icon">' + icon(correct ? "check" : "x") + '</span>' +
            '<div class="explanation-title"><span class="mono-label">' + (correct ? "CORRECT" : "NOT QUITE") + '</span><h3>' + (correct ? "回答正确，继续推进。" : "差一点，把这条补上。") + '</h3></div>' +
            '<span class="answer-key">' + answerHeading(q) + ' · ' + esc(answerLabel) + '</span>' +
          '</div>' +
          '<p class="explanation-text">' + esc(q.exp) + '</p>' +
          (q.ppt ? '<p class="explanation-ppt">' + icon("layers") + '<span><strong>PPT 知识点出处</strong> · ' + esc(q.ppt) + '</span></p>' : '') +
          '<div class="explanation-meta">' +
            '<span>' + icon("book-open") + '题目出处 · ' + esc(q.src) + '</span>' +
            '<span>' + icon("target") + '知识点 · ' + esc(q.topic) + '</span>' +
          '</div>' +
          (labMatch ? '<button class="lab-jump-btn" type="button" data-action="open-lab-tool" data-tool="' + labMatch.tool + '">' + icon("cpu") + '<span>' + labMatch.label + '</span>' + icon("arrow-right") + '</button>' : '') +
          '<div class="note-box">' +
            '<div class="note-box-head"><span class="mono-label">MY NOTE / 个人助记笔记（自动保存）</span>' + (savedNote ? '<span class="note-preview-chip">已记录</span>' : '') + '</div>' +
            '<textarea class="note-textarea" data-note-qid="' + esc(q.id) + '" placeholder="记下口诀、公式或易错陷阱，后续在题库、闪卡和错题本都会同步显示…">' + esc(savedNote) + '</textarea>' +
          '</div>' +
        '</section>'
      : "";

    const navDots = s.questions.map((qq, i) => {
      let label = "第 " + (i + 1) + " 题";
      if (s.immediate && s.submitted[qq.id]) label += isCorrectAnswer(qq, s.answers[qq.id] || []) ? "，正确" : "，错误";
      else if (!s.immediate && isAnswered(qq, s.selections[qq.id])) label += "，已作答";
      else label += "，未作答";
      if (i === s.index) label += "，当前题";
      return '<button class="' + navDotClass(s, qq, i) + '" type="button" data-action="goto-question" data-index="' + i + '"' + (i === s.index ? ' aria-current="step"' : "") + ' aria-label="' + esc(label) + '">' + (i + 1) + '</button>';
    }).join("");

    const legend = s.immediate
      ? '<div class="legend"><span><i></i>未作答</span><span><i class="lg-correct"></i>答对</span><span><i class="lg-wrong"></i>答错</span></div>'
      : '<div class="legend"><span><i></i>未作答</span><span><i class="lg-answered"></i>已作答</span></div>';

    const tip = isChoiceType(q)
      ? (s.immediate
        ? '<div class="side-tip">' + icon("keyboard") + '<div><span class="tip-k"><kbd>1</kbd>–<kbd>4</kbd> 选择</span><span class="tip-k"><kbd>Enter</kbd> 提交 / 下一题</span><span class="tip-k"><kbd>←</kbd><kbd>→</kbd> 切题</span><span class="tip-k"><kbd>B</kbd> 收藏</span></div></div>'
        : '<div class="side-tip">' + icon("info") + '<div>考试模式不会即时显示答案。交卷后统一判分，未作答按错误计入总分。</div></div>')
      : (s.immediate
        ? '<div class="side-tip">' + icon("keyboard") + '<div>' + (q.type === "fill" ? "逐空填写后提交，提交后会逐空显示对错。" : "按正确顺序依次点击步骤，再次点击可取消。") + '</div></div>'
        : '<div class="side-tip">' + icon("info") + '<div>考试模式不会即时显示答案。交卷后统一判分，未作答按错误计入总分。</div></div>');

    const keyHints = isChoiceType(q)
      ? '<span><kbd>Enter</kbd> ' + (s.immediate && submitted ? "下一题" : s.immediate ? "提交" : "下一题") + '</span><span><kbd>1</kbd>–<kbd>4</kbd> 选择</span><span><kbd>B</kbd> 收藏</span>'
      : '<span><kbd>Enter</kbd> ' + (s.immediate && submitted ? "下一题" : s.immediate ? "提交" : "下一题") + '</span><span><kbd>B</kbd> 收藏</span>';
    const answeredCount = s.immediate ? Object.keys(s.submitted).length : s.questions.filter((qq) => isAnswered(qq, s.selections[qq.id])).length;

    const comboHtml = s.immediate && (s.combo || 0) >= 2
      ? '<span class="combo-pill' + (s.combo >= 5 ? " is-fire" : "") + '" aria-live="polite">COMBO ×' + s.combo + '</span>'
      : "";
    const paneAnim = opts.verdict === "correct"
      ? " is-correct-pulse"
      : opts.slideDir === "next"
        ? " anim-next"
        : opts.slideDir === "prev"
          ? " anim-prev"
          : "";
    const isZen = body.classList.contains("is-zen");
    const scratchOpen = !!(window.KERNEL_LAB && window.KERNEL_LAB.isScratchpadOpen && window.KERNEL_LAB.isScratchpadOpen());

    app.innerHTML = '<div class="view practice-view">' +
      '<div class="practice-top">' +
        '<div class="practice-top-left">' +
          '<button class="exit-btn" type="button" data-action="exit-practice">' + icon("arrow-left") + '退出</button>' +
          '<span class="practice-title">' + esc(s.title) + '</span>' +
          '<span class="tag accent">' + (s.immediate ? "练习模式" : "考试模式") + '</span>' +
          '<span class="tag chapter-tag">' + (ch ? "第 " + ch.id + " 章 · " + esc(ch.name) : "") + '</span>' +
          comboHtml +
        '</div>' +
        '<div class="practice-top-right">' +
          '<button class="practice-tool-btn' + (scratchOpen ? " is-active" : "") + '" type="button" data-action="toggle-scratchpad" title="演算草稿与位换算器 · S">' + icon("edit") + '<span>演算纸</span></button>' +
          '<button class="practice-tool-btn' + (isZen ? " is-active" : "") + '" type="button" data-action="toggle-zen" title="专注模式 · F">' + icon("maximize") + '<span>' + (isZen ? "退出专注" : "专注") + '</span></button>' +
          timerMarkup(s) +
          (s.immediate ? "" : '<button class="btn btn-dark btn-sm" type="button" data-action="open-exam-confirm">' + icon("trophy") + '交卷</button>') +
        '</div>' +
      '</div>' +
      '<div class="practice-progress"><i style="--p:' + (total ? (s.index + 1) / total : 0).toFixed(4) + '"></i></div>' +
      '<div class="practice-grid">' +
        '<article class="question-pane' + paneAnim + '">' +
          '<div class="q-meta">' +
            '<span class="q-index"><strong>' + pad2(s.index + 1) + '</strong> / ' + pad2(total) + '</span>' +
            '<span class="tag ' + typeTagClass(q.type) + '">' + group + '</span>' +
            '<span class="tag">' + (DIFF_NAME[q.diff] || "基础") + '</span>' +
            '<span class="tag">' + esc(q.topic) + '</span>' +
            '<button class="icon-btn q-bookmark ' + (bookmark ? "is-active" : "") + '" type="button" data-action="toggle-bookmark" data-qid="' + esc(q.id) + '" aria-label="' + (bookmark ? "取消收藏这道题" : "收藏这道题") + '" aria-pressed="' + (bookmark ? "true" : "false") + '">' + icon("bookmark") + '</button>' +
          '</div>' +
          '<h1 class="q-text' + (isChoiceType(q) ? "" : " q-text-long") + '" id="question-title" tabindex="-1">' + esc(q.q) + '</h1>' +
          answerArea +
          explanation +
          '<div class="question-actions">' +
            '<div class="question-actions-left">' +
              '<button class="btn btn-ghost btn-sm" type="button" data-action="prev-question"' + (s.index === 0 ? " disabled" : "") + '>' + icon("chevron-left") + '上一题</button>' +
              '<div class="key-hints">' + keyHints + '</div>' +
            '</div>' +
            '<div class="question-actions-right">' +
              '<button class="btn btn-primary" type="button" data-action="' + primary.action + '"' + (primary.disabled ? " disabled" : "") + '>' + esc(primary.label) + icon(primary.icon) + '</button>' +
            '</div>' +
          '</div>' +
        '</article>' +
        '<aside class="practice-side">' +
          '<div class="side-card">' +
            '<div class="side-card-head"><h3>题目导航</h3><span class="mono-label" id="nav-progress-text">' + answeredCount + ' / ' + total + '</span></div>' +
            '<div class="nav-grid">' + navDots + '</div>' +
            legend +
          '</div>' +
          '<div class="side-card">' +
            '<div class="side-card-head"><h3>' + (s.immediate ? "本轮表现" : "作答进度") + '</h3><span class="mono-label">' + (s.immediate ? "PRACTICE" : "EXAM") + '</span></div>' +
            '<div class="side-stats">' + sideStats.rows.map((r, idx) => '<div class="side-stat-row"><span>' + esc(r[0]) + '</span><strong' + (!s.immediate && idx === 0 ? ' id="side-answered"' : "") + '>' + esc(r[1]) + '</strong></div>').join("") + '</div>' +
          '</div>' +
          tip +
        '</aside>' +
      '</div>' +
    '</div>';

    if (!opts.keepScroll) scrollToTopInstant();
    if (opts.focus === "primary") {
      const btn = app.querySelector(".question-actions-right .btn");
      if (btn) btn.focus({ preventScroll: true });
    } else if (opts.focus === "question") {
      const heading = app.querySelector("#question-title");
      if (heading) heading.focus({ preventScroll: true });
    }
  }

  function syncOptionUi(q) {
    const s = state.current;
    if (!s) return;
    const sel = normalizeSelection(s.selections[q.id], q);
    if (isChoiceType(q)) {
      const labels = Array.from(app.querySelectorAll(".options .option"));
      labels.forEach((label) => {
        const i = Number(label.dataset.option);
        const on = sel.includes(i);
        label.classList.toggle("is-selected", on);
        const input = label.querySelector("input");
        if (input) input.checked = on;
      });
    } else if (q.type === "sort") {
      Array.from(app.querySelectorAll(".sort-option")).forEach((btn) => {
        const i = Number(btn.dataset.index);
        const pos = sel.indexOf(i);
        btn.classList.toggle("is-selected", pos >= 0);
        btn.setAttribute("aria-pressed", pos >= 0 ? "true" : "false");
        const rank = btn.querySelector(".sort-rank");
        if (rank) rank.textContent = pos >= 0 ? String(pos + 1) : "";
      });
      const orderText = app.querySelector(".sort-order strong");
      if (orderText) orderText.textContent = sel.length ? sel.map((i) => LETTERS[i]).join(" → ") : "尚未选择";
    }
    const answered = isAnswered(q, sel);
    const submit = app.querySelector('[data-action="submit-answer"]');
    if (submit) submit.disabled = !answered;
    if (!s.immediate) {
      const nav = app.querySelector('.nav-dot[data-index="' + s.index + '"]');
      if (nav) {
        nav.classList.remove("is-current", "is-answered");
        nav.classList.add("is-current");
        if (answered) nav.classList.add("is-answered");
        nav.setAttribute("aria-label", "第 " + (s.index + 1) + " 题，" + (answered ? "已作答" : "未作答") + "，当前题");
      }
      const count = s.questions.filter((qq) => isAnswered(qq, s.selections[qq.id])).length;
      const navText = document.getElementById("nav-progress-text");
      if (navText) navText.textContent = count + " / " + s.questions.length;
      const sideAnswered = document.getElementById("side-answered");
      if (sideAnswered) sideAnswered.textContent = count + " / " + s.questions.length;
    }
  }

  function chooseOptionByNumber(index) {
    const s = liveCurrent();
    if (!s) return;
    const q = currentQuestion(s);
    if (!isChoiceType(q)) return;
    if (s.submitted[q.id] || index < 0 || index >= q.opts.length) return;
    const cur = normalizeSelection(s.selections[q.id], q);
    if (q.type === "multi") {
      const pos = cur.indexOf(index);
      if (pos >= 0) cur.splice(pos, 1);
      else cur.push(index);
    } else {
      cur.length = 0;
      cur.push(index);
    }
    s.selections[q.id] = normalizeSelection(cur, q);
    syncOptionUi(q);
    saveState();
  }

  /* ========================================================================
     Result
     ======================================================================== */
  function gradeFor(score) {
    if (score >= 90) return { label: "内核稳定", kicker: "KERNEL STEADY", title: "这套题，<em>稳了</em>。", copy: "正确率已经进入稳定区间。把错题过一遍，然后去拿下一章。" };
    if (score >= 75) return { label: "调度从容", kicker: "WELL SCHEDULED", title: "节奏很好，<em>再收一格</em>。", copy: "大部分知识点已经就位，剩下的失分点正是最值得回炉的地方。" };
    if (score >= 60) return { label: "基本就绪", kicker: "ALMOST READY", title: "框架有了，<em>细节再钉牢</em>。", copy: "不必重刷整本题库，先把这一套里的错题和相关章节练透。" };
    return { label: "回炉重造", kicker: "BACK TO THE QUEUE", title: "别急，先把<em>错题吃透</em>。", copy: "这一套暴露出的不是“不会”，而是还没形成稳定的判断。逐题看解析，再重做一次。" };
  }

  function renderResult() {
    const s = state.current;
    if (!s || !s.finished || !s.result) {
      app.innerHTML = '<div class="view result-view">' +
        emptyState({
          icon: "trophy",
          title: "还没有完成的练习",
          copy: "完成一套题后，这里会显示正确率、章节表现和逐题复盘。",
          buttons: '<button class="btn btn-primary" type="button" data-action="start-daily">开始今日练习' + icon("arrow-right") + '</button>'
        }) +
      '</div>';
      return;
    }
    const r = s.result;
    const grade = gradeFor(r.score);
    const wrongItems = s.questions.filter((q) => {
      const ans = s.answers[q.id];
      return !isAnswered(q, ans) || !isCorrectAnswer(q, ans);
    });
    if (r.score === 100) {
      grade.copy = "全对收官。这一套的知识点已经连成线，保持手感，去拿下一章。";
    }
    const chapterKeys = Object.keys(r.byChapter).map(Number).sort((a, b) => a - b);
    const chapterRows = chapterKeys.map((id) => {
      const st = r.byChapter[id];
      const c = CH_MAP.get(id);
      const p = st.total ? st.correct / st.total : 0;
      return '<div class="result-chapter">' +
        '<div class="result-chapter-top"><strong>第 ' + id + ' 章 · ' + esc(c ? c.name : "") + '</strong><span>' + st.correct + ' / ' + st.total + ' 正确</span></div>' +
        '<div class="bar-track"><i class="bar-fill ' + (p >= 0.8 ? "lime" : "") + '" style="--p:' + p.toFixed(3) + '"></i></div>' +
      '</div>';
    }).join("");
    const review = wrongItems.length
      ? wrongItems.map((q) => {
          const ans = normalizeSelection(s.answers[q.id] || [], q);
          const hasAns = isAnswered(q, ans);
          return '<article class="review-item ' + (hasAns ? "" : "is-unanswered") + '">' +
            '<div class="review-item-head">' +
              '<span class="tag">' + (CH_MAP.get(q.ch) || {}).short + '</span>' +
              '<span class="tag ' + typeTagClass(q.type) + '">' + (TYPE_NAME[q.type] || "单选") + '</span>' +
              '<span class="tag">' + esc(q.topic) + '</span>' +
              (hasAns ? "" : '<span class="tag red">未作答</span>') +
            '</div>' +
            '<h3>' + esc(q.q) + '</h3>' +
            contextOptionsMarkup(q) +
            '<div class="review-answer-row">' +
              '<span class="review-answer is-wrong">你的答案 · ' + esc(answerText(q, ans)) + '</span>' +
              '<span class="review-answer is-correct">' + answerHeading(q) + ' · ' + esc(correctAnswerText(q)) + '</span>' +
            '</div>' +
            '<p class="review-exp">' + esc(q.exp) + '</p>' +
            (q.ppt ? '<p class="review-ppt">' + icon("layers") + '<span>PPT 知识点出处 · ' + esc(q.ppt) + '</span></p>' : '') +
            '<p class="review-more mono">' + esc(q.src) + '</p>' +
          '</article>';
        }).join("")
      : '<div class="review-perfect"><span class="empty-mark">' + icon("spark") + '</span><h3>这一套没有错题。</h3><p>可以直接再来一套，或者去学情页看看章节掌握度。</p></div>';
    const retryBtn = wrongItems.length
      ? '<button class="btn btn-primary btn-wide" type="button" data-action="retry-session-wrong">' + icon("rotate") + '重做本套 ' + wrongItems.length + ' 道错题</button>'
      : "";

    app.innerHTML = '<div class="view result-view">' +
      '<div class="result-top">' +
        '<div>' +
          '<p class="eyebrow"><span class="dot"></span>' + grade.kicker + ' · SESSION COMPLETE</p>' +
          '<h1>' + grade.title + '</h1>' +
          '<p class="result-sub">' + esc(grade.copy) + ' 本场「' + esc(s.title) + '」共 ' + r.total + ' 题，用时 ' + chartTime(r.elapsedSec) + '。</p>' +
        '</div>' +
        '<div class="result-score-card">' +
          '<div class="result-ring" style="--ring:' + r.score + '">' + ringSvg(r.score) + '<div class="result-ring-text"><strong aria-label="' + r.score + '%"><span class="score-value">' + r.score + '</span><small>%</small></strong><span>SCORE</span></div></div>' +
          '<span class="result-grade ' + (r.correct / Math.max(1, r.total) >= 0.75 ? "lime" : "") + '">' + grade.label + '</span>' +
        '</div>' +
      '</div>' +
      '<div class="result-metrics">' +
        '<div class="result-metric"><span class="mono-label">CORRECT</span><strong>' + r.correct + ' / ' + r.total + '</strong><small>答对题目</small></div>' +
        '<div class="result-metric"><span class="mono-label">MISTAKES</span><strong>' + r.wrong + '</strong><small>已自动进入错题本</small></div>' +
        '<div class="result-metric"><span class="mono-label">UNANSWERED</span><strong>' + r.unanswered + '</strong><small>交卷时未作答</small></div>' +
        '<div class="result-metric"><span class="mono-label">TIME</span><strong>' + formatTime(r.elapsedSec) + '</strong><small>' + (r.auto ? "时间到自动交卷" : "本场用时") + '</small></div>' +
      '</div>' +
      '<div class="result-layout">' +
        '<div>' +
          '<div class="panel-head" style="margin:4px 2px 16px"><div><p class="eyebrow">REVIEW</p><h3>' + (wrongItems.length ? "错题复盘" : "复盘") + '</h3><p>' + (wrongItems.length ? "只列出需要再看一眼的题。看懂解析，比重刷一遍更有用。" : "做对的题不占版面，把注意力留给真正需要的地方。") + '</p></div></div>' +
          '<div class="review-list">' + review + '</div>' +
        '</div>' +
        '<aside class="result-side">' +
          '<div class="panel-card">' +
            '<div class="panel-head"><div><p class="eyebrow">ACTIONS</p><h3>下一步</h3></div></div>' +
            '<div class="result-actions">' +
              retryBtn +
              '<button class="btn btn-soft btn-wide" type="button" data-action="start-random-exam">' + icon("shuffle") + '再来一套随机卷</button>' +
              '<button class="btn btn-ghost btn-wide" type="button" data-action="go-home">返回首页</button>' +
            '</div>' +
          '</div>' +
          '<div class="panel-card">' +
            '<div class="panel-head"><div><p class="eyebrow">BY CHAPTER</p><h3>章节表现</h3></div></div>' +
            '<div class="result-chapter-list">' + chapterRows + '</div>' +
          '</div>' +
          '<div class="result-note">错题已经进入错题本，答对后会按间隔自动安排下一次复习。你也可以随时在「错题」里单独重做。</div>' +
        '</aside>' +
      '</div>' +
    '</div>';
    animateScoreValue(app, r.score);
    celebrateResult(app, r.score);
    scrollToTopInstant();
  }

  /* ========================================================================
     Question bank
     ======================================================================== */
  // Slide exercises follow the order of the PDFs, including multi-page problems.
  function slideFilter() {
    const search = ui.bank.search.trim();
    const review = /^复习\s*PPT(?:\s*([1-3]))?$/i.exec(search);
    if (review) return { review: true, lecture: review[1] ? REVIEW_LECTURES[Number(review[1]) - 1] : 0 };
    const slides = /^课件原题(?:\s*第\s*(\d+)\s*讲)?$/.exec(search);
    return slides && { review: false, lecture: Number(slides[1] || 0) };
  }

  function bankPracticeCount(total) {
    return slideFilter() ? total : Math.min(total, 30);
  }

  function filteredBank() {
    const slides = slideFilter();
    const f = ui.bank;
    const needle = f.search.trim().toLowerCase().replace(/^练习\s+(\d+)$/, "练习$1");
    const assignment = /^练习(\d+)$/.exec(needle);
    let list = RAW.filter((q) => {
      if (f.ch !== "all" && q.ch !== Number(f.ch)) return false;
      if (f.type !== "all" && q.type !== f.type) return false;
      const st = state.srs[q.id];
      if (f.status === "unseen" && st) return false;
      if (f.status === "learning" && !(st && (st.level || 0) < 3)) return false;
      if (f.status === "mastered" && !(st && (st.level || 0) >= 3)) return false;
      if (f.status === "wrong" && !state.mistakes[q.id]) return false;
      if (f.status === "bookmarked" && !state.bookmarks.includes(q.id)) return false;
      if (slides) return (slides.review ? isReview(q) : q.slide) && (!slides.lecture || q.slide[0] === slides.lecture);
      if (assignment) return q.id.startsWith("hw" + assignment[1] + "-");
      if (needle) {
        const hay = [q.id, q.q, q.exp, q.topic, q.src, q.ppt || "", q.opts.join(" "), (q.blanks || []).flat().join(" ")].join(" ").toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
    if (slides) list.sort((a, b) => a.slide[0] - b.slide[0] || a.slide[1] - b.slide[1]);
    else if (assignment) list.sort((a, b) => a.id.split("-")[1] - b.id.split("-")[1]);
    else if (f.status === "wrong") {
      list = list.slice().sort((a, b) => ((state.mistakes[b.id] || {}).ts || 0) - ((state.mistakes[a.id] || {}).ts || 0));
    }
    return list;
  }

  function bankStatus(q) {
    const st = state.srs[q.id];
    if (state.mistakes[q.id]) return { label: "错题", cls: "red" };
    if (!st) return { label: "未作答", cls: "" };
    if ((st.level || 0) >= 3) return { label: "已掌握", cls: "green" };
    return { label: "学习中", cls: "orange" };
  }

  function paginationHtml(total, page, pages) {
    if (pages <= 1) return "";
    const nums = [];
    const push = (n) => {
      if (!nums.includes(n) && n >= 1 && n <= pages) nums.push(n);
    };
    push(1);
    for (let n = page - 1; n <= page + 1; n++) push(n);
    push(pages);
    nums.sort((a, b) => a - b);
    const items = [];
    let prev = 0;
    nums.forEach((n) => {
      if (prev && n - prev > 1) items.push('<span class="page-gap">…</span>');
      items.push('<button class="page-btn ' + (n === page ? "is-current" : "") + '" type="button" data-action="bank-page" data-page="' + n + '"' + (n === page ? ' aria-current="page"' : "") + ' aria-label="第 ' + n + ' 页">' + n + '</button>');
      prev = n;
    });
    return '<nav class="pagination" aria-label="题库分页">' +
      '<button class="page-btn" type="button" data-action="bank-page" data-page="' + (page - 1) + '"' + (page <= 1 ? " disabled" : "") + ' aria-label="上一页">' + icon("chevron-left") + '</button>' +
      items.join("") +
      '<button class="page-btn" type="button" data-action="bank-page" data-page="' + (page + 1) + '"' + (page >= pages ? " disabled" : "") + ' aria-label="下一页">' + icon("chevron-right") + '</button>' +
    '</nav>';
  }

  function bankListMarkup() {
    const list = filteredBank();
    const total = list.length;
    const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    ui.bank.page = clamp(ui.bank.page, 1, pages);
    const page = ui.bank.page;
    const slice = list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    const slides = slideFilter();
    let shortcuts = /^(学习通|练习\s*\d+)$/.test(ui.bank.search.trim())
      ? '<div class="homework-sets" role="group" aria-label="选择学习通作业">' + HOMEWORK_SETS.map((n) =>
          '<button class="btn btn-sm ' + (ui.bank.search.replace(/\s/g, "") === "练习" + n ? "btn-primary" : "btn-soft") + '" type="button" data-action="bank-homework" data-set="' + esc(n) + '">练习 ' + esc(n) + '</button>'
        ).join("") + '</div>'
      : "";
    if (slides) {
      if (slides.review) {
        shortcuts = '<div class="homework-sets" role="group" aria-label="选择复习 PPT">' +
          [0, ...REVIEW_LECTURES].map((lecture, i) =>
            '<button class="btn btn-sm ' + (slides.lecture === lecture ? "btn-primary" : "btn-soft") +
            '" type="button" data-action="bank-review" data-set="' + i + '">' +
            (i ? '复习 ' + i + ' · 第 ' + lecture + ' 讲' : '全部复习题') + '</button>'
          ).join("") + '</div><p class="detail-hint">按复习 PPT 页码顺序练习，部分题目有改写。复习 4 是考试大纲，没有独立练习题。</p>';
      } else {
        shortcuts = '<div class="homework-sets" role="group" aria-label="选择课件讲次">' +
          [0, ...SLIDE_LECTURES].map((n) =>
            '<button class="btn btn-sm ' + (slides.lecture === n ? "btn-primary" : "btn-soft") +
            '" type="button" data-action="bank-slides" data-lecture="' + n + '">' +
            (n ? '第 ' + n + ' 讲' : '全部讲次') + '</button>'
          ).join("") + '</div><p class="detail-hint">按课件页码排列。部分题目调整了措辞或选项，综合题改为分步填空。</p>';
      }
    }
    const summary = shortcuts + '<div class="bank-summary"><span>匹配到 <strong>' + total + '</strong> 道题 · 第 ' + page + ' / ' + pages + ' 页</span>' +
      '<div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">' +
        (total > 0 ? '<button class="btn btn-primary btn-sm" type="button" data-action="bank-practice-filtered">' + icon("play") + '开练这 ' + bankPracticeCount(total) + ' 题</button>' : '') +
        (ui.bank.search || ui.bank.ch !== "all" || ui.bank.type !== "all" || ui.bank.status !== "all" ? '<button class="text-link" type="button" data-action="bank-reset">' + icon("rotate") + '清空筛选</button>' : '<span class="mono-label">SORTED BY CHAPTER</span>') +
      '</div>' +
    '</div>';
    if (!slice.length) {
      return summary + emptyState({
        icon: "search",
        title: "没有找到匹配的题目",
        copy: "试试更短的关键词，或者清空章节、题型和状态筛选。",
        buttons: '<button class="btn btn-primary" type="button" data-action="bank-reset">清空全部筛选</button>'
      });
    }
    const rawIndex = new Map(RAW.map((q, i) => [q.id, i + 1]));
    const items = slice.map((q) => {
      const status = bankStatus(q);
      const st = state.srs[q.id];
      const bookmarked = state.bookmarks.includes(q.id);
      const c = CH_MAP.get(q.ch);
      const statText = st ? "答对 " + (st.correct || 0) + " · 答错 " + (st.wrong || 0) : "尚未作答";
      return '<article class="bank-item">' +
        '<span class="bank-no">' + String(rawIndex.get(q.id)).padStart(3, "0") + '</span>' +
        '<div class="bank-body">' +
          '<div class="bank-meta">' +
            '<span class="tag">第 ' + q.ch + ' 章 · ' + esc(c ? c.short : "") + '</span>' +
            '<span class="tag ' + typeTagClass(q.type) + '">' + (TYPE_NAME[q.type] || "单选") + '</span>' +
            '<span class="tag ' + status.cls + '">' + status.label + '</span>' +
            (state.notes && state.notes[q.id] ? '<span class="note-preview-chip">含笔记</span>' : '') +
          '</div>' +
          '<p class="bank-q">' + esc(q.q) + '</p>' +
          '<div class="bank-foot">' +
            '<span>' + esc(q.topic) + '</span>' +
            '<span class="bank-dot is-' + (st && (st.level || 0) >= 3 ? "correct" : state.mistakes[q.id] ? "wrong" : "") + '"></span>' +
            '<span>' + esc(statText) + '</span>' +
            '<span>' + esc(q.src) + '</span>' +
          '</div>' +
        '</div>' +
        '<div class="bank-actions">' +
          '<button class="icon-btn bookmark-btn ' + (bookmarked ? "is-active" : "") + '" type="button" data-action="toggle-bookmark" data-qid="' + esc(q.id) + '" aria-label="' + (bookmarked ? "取消收藏" : "收藏") + '" aria-pressed="' + (bookmarked ? "true" : "false") + '">' + icon("bookmark") + '</button>' +
          '<button class="bank-view-btn" type="button" data-action="view-question" data-qid="' + esc(q.id) + '">查看 ' + icon("arrow-up-right") + '</button>' +
        '</div>' +
      '</article>';
    }).join("");
    return summary + '<div class="bank-list">' + items + '</div>' + paginationHtml(total, page, pages);
  }

  function updateBankList() {
    const wrap = document.getElementById("bank-list-wrap");
    if (wrap) wrap.innerHTML = bankListMarkup();
  }

  function renderBank() {
    const f = ui.bank;
    const hwCount = HOMEWORK.length;
    app.innerHTML = '<div class="view page-view bank-view">' +
      '<div class="page-head">' +
        '<div><p class="eyebrow"><span class="dot"></span>题库 / QUESTION BANK</p><h1>' + RAW.length + ' 道题，<br class="mobile-break"><em>全都有据可查</em>。</h1><p>按章节、题型或掌握状态筛选。可按复习 PPT、课件讲次或学习通作业编号练习。</p></div>' +
        '<div class="page-head-aside"><button class="btn btn-soft btn-sm" type="button" data-action="bank-review">' + icon("book-open") + '复习 PPT ' + REVIEW_COUNT + '</button><button class="btn btn-soft btn-sm" type="button" data-action="bank-slides">' + icon("book-open") + '课件原题 ' + SLIDES.length + '</button><button class="btn btn-soft btn-sm" type="button" data-action="bank-homework">' + icon("book-open") + '学习通作业 ' + hwCount + '</button><button class="btn btn-outline btn-sm" type="button" data-action="open-setup">' + icon("sliders") + '按条件组卷</button></div>' +
      '</div>' +
      '<div class="bank-tools">' +
        '<label class="search-box"><span class="sr-only">搜索题目</span>' + icon("search") + '<input id="bank-search" type="search" placeholder="搜索题号、题干、知识点、出处…" value="' + esc(f.search) + '" autocomplete="off"><kbd class="search-shortcut" aria-hidden="true">/</kbd></label>' +
        '<label class="filter-field"><span>章节 / CHAPTER</span><select id="bank-ch" aria-label="按章节筛选">' +
          '<option value="all"' + (f.ch === "all" ? " selected" : "") + '>全部 8 章</option>' +
          CHAPTERS.map((c) => '<option value="' + c.id + '"' + (String(f.ch) === String(c.id) ? " selected" : "") + '>第 ' + c.id + ' 章 · ' + esc(c.short) + '</option>').join("") +
        '</select></label>' +
        '<label class="filter-field"><span>题型 / TYPE</span><select id="bank-type" aria-label="按题型筛选">' +
          '<option value="all"' + (f.type === "all" ? " selected" : "") + '>全部题型</option>' +
          '<option value="single"' + (f.type === "single" ? " selected" : "") + '>单选</option>' +
          '<option value="multi"' + (f.type === "multi" ? " selected" : "") + '>多选</option>' +
          '<option value="judge"' + (f.type === "judge" ? " selected" : "") + '>判断</option>' +
          '<option value="fill"' + (f.type === "fill" ? " selected" : "") + '>填空</option>' +
          '<option value="sort"' + (f.type === "sort" ? " selected" : "") + '>排序</option>' +
        '</select></label>' +
        '<label class="filter-field"><span>状态 / STATUS</span><select id="bank-status" aria-label="按学习状态筛选">' +
          '<option value="all"' + (f.status === "all" ? " selected" : "") + '>全部状态</option>' +
          '<option value="unseen"' + (f.status === "unseen" ? " selected" : "") + '>未作答</option>' +
          '<option value="learning"' + (f.status === "learning" ? " selected" : "") + '>学习中</option>' +
          '<option value="mastered"' + (f.status === "mastered" ? " selected" : "") + '>已掌握</option>' +
          '<option value="wrong"' + (f.status === "wrong" ? " selected" : "") + '>错题</option>' +
          '<option value="bookmarked"' + (f.status === "bookmarked" ? " selected" : "") + '>已收藏</option>' +
        '</select></label>' +
      '</div>' +
      '<div id="bank-list-wrap">' + bankListMarkup() + '</div>' +
    '</div>';
    const search = document.getElementById("bank-search");
    if (search) {
      search.addEventListener("input", debounce(() => {
        ui.bank.search = search.value;
        ui.bank.page = 1;
        updateBankList();
      }, 120));
    }
    const chSel = document.getElementById("bank-ch");
    const typeSel = document.getElementById("bank-type");
    const statusSel = document.getElementById("bank-status");
    if (chSel) chSel.addEventListener("change", () => { ui.bank.ch = chSel.value; ui.bank.page = 1; updateBankList(); });
    if (typeSel) typeSel.addEventListener("change", () => { ui.bank.type = typeSel.value; ui.bank.page = 1; updateBankList(); });
    if (statusSel) statusSel.addEventListener("change", () => { ui.bank.status = statusSel.value; ui.bank.page = 1; updateBankList(); });
  }

  function openQuestionDetail(qid) {
    const raw = BY_ID.get(qid);
    if (!raw) return;
    const q = prepareQuestion(raw, "bank");
    const c = CH_MAP.get(q.ch);
    const st = state.srs[q.id];
    const bookmarked = state.bookmarks.includes(q.id);
    const options = q.opts.map((opt, i) => '<div class="option is-static"><span class="opt-key">' + LETTERS[i] + '</span><span class="opt-text">' + esc(opt) + '</span></div>').join("");
    const hasOptions = q.type !== "fill" || q.opts.length > 0;
    const optionsHtml = hasOptions
      ? '<div class="detail-options">' + options + '</div>'
      : '<p class="detail-hint">填空题，共 ' + q.blanks.length + ' 个空。</p>';
    const answerLabel = correctAnswerLabel(q);
    const labMatch = window.KERNEL_LAB && window.KERNEL_LAB.matchLabTool ? window.KERNEL_LAB.matchLabTool(raw) : null;
    const savedNote = (state.notes && state.notes[q.id]) || "";
    openModal(
      '<div class="modal-panel modal-wide" role="dialog" aria-modal="true" aria-labelledby="detail-title">' +
        '<div class="modal-head">' +
          '<div><p class="eyebrow"><span class="dot"></span>题库详情 / QUESTION</p><h2 id="detail-title">第 ' + q.ch + ' 章 · ' + (TYPE_NAME[q.type] || "单选") + '</h2><p>' + esc(q.topic) + ' · ' + esc(q.src) + '</p></div>' +
          '<button class="icon-btn modal-close" type="button" data-action="close-modal" aria-label="关闭详情" data-autofocus>' + icon("x") + '</button>' +
        '</div>' +
        '<p class="detail-q">' + esc(q.q) + '</p>' +
        optionsHtml +
        '<div class="detail-answer" id="detail-answer" hidden>' +
          '<h3>' + answerHeading(q) + ' · ' + esc(answerLabel) + '</h3>' +
          '<p>' + esc(q.exp) + '</p>' +
          (q.ppt ? '<p class="explanation-ppt is-compact">' + icon("layers") + '<span><strong>PPT 知识点出处</strong> · ' + esc(q.ppt) + '</span></p>' : '') +
          '<p class="mono" style="color:var(--muted);font-size:12px">' + esc(q.src) + ' · ' + (st ? "答对 " + (st.correct || 0) + " 次 · 答错 " + (st.wrong || 0) + " 次" : "尚未作答") + '</p>' +
          (labMatch ? '<button class="lab-jump-btn" type="button" data-action="open-lab-tool" data-tool="' + labMatch.tool + '">' + icon("cpu") + '<span>' + labMatch.label + '</span>' + icon("arrow-right") + '</button>' : '') +
        '</div>' +
        '<div class="note-box">' +
          '<div class="note-box-head"><span class="mono-label">MY NOTE / 个人助记笔记</span>' + (savedNote ? '<span class="note-preview-chip">已保存</span>' : '') + '</div>' +
          '<textarea class="note-textarea" data-note-qid="' + esc(q.id) + '" placeholder="记录解题思路或公式口诀…">' + esc(savedNote) + '</textarea>' +
        '</div>' +
        '<div class="modal-actions" style="justify-content:space-between;margin-top:22px">' +
          '<button class="icon-btn bookmark-btn ' + (bookmarked ? "is-active" : "") + '" type="button" data-action="toggle-bookmark" data-qid="' + esc(q.id) + '" aria-label="' + (bookmarked ? "取消收藏" : "收藏") + '" aria-pressed="' + (bookmarked ? "true" : "false") + '">' + icon("bookmark") + '</button>' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end">' +
            '<button class="btn btn-soft btn-sm" type="button" data-action="detail-reveal">' + icon("check") + '<span>查看答案与解析</span></button>' +
            '<button class="btn btn-primary btn-sm" type="button" data-action="practice-single" data-qid="' + esc(q.id) + '">' + icon("play") + '练这一题</button>' +
          '</div>' +
        '</div>' +
      '</div>'
    );
  }

  /* ========================================================================
     Mistake book
     ======================================================================== */
  function allMistakeEntries() {
    return Object.keys(state.mistakes)
      .filter((id) => BY_ID.has(id))
      .map((id) => ({ id: id, raw: BY_ID.get(id), rec: state.mistakes[id] || {} }))
      .sort((a, b) => (b.rec.ts || 0) - (a.rec.ts || 0));
  }

  function renderMistakes() {
    const all = allMistakeEntries();
    if (!all.length) {
      app.innerHTML = '<div class="view page-view mistakes-view">' +
        '<div class="page-head"><div><p class="eyebrow"><span class="dot"></span>错题 / MISTAKE BOOK</p><h1>错题不是档案，<br class="mobile-break">是<em>下一次得分</em>。</h1><p>答错的题会自动进来，重新答对后自动移出。把这里清空，比多刷十套题更有用。</p></div></div>' +
        emptyState({
          icon: "check",
          title: "错题本还是空的",
          copy: "去做一组题吧。答错的题会自动收进这里，并附上你的答案、正确答案和解析。",
          buttons: '<div class="hero-actions" style="justify-content:center"><button class="btn btn-primary" type="button" data-action="start-daily">开始今日练习' + icon("arrow-right") + '</button><button class="btn btn-outline" type="button" data-action="start-random-exam">' + icon("shuffle") + '来一套模拟卷</button></div>'
        }) +
      '</div>';
      return;
    }
    const totalCount = all.length;
    const filter = ui.mistakeFilter;
    const list = filter === "all" ? all : all.filter((e) => String(e.raw.ch) === String(filter));
    const chips = CHAPTERS.map((c) => ({ c: c, count: all.filter((e) => e.raw.ch === c.id).length })).filter((x) => x.count > 0);
    const cards = list.map((entry) => {
      const q = entry.raw;
      const rec = entry.rec;
      const c = CH_MAP.get(q.ch);
      const st = state.srs[q.id];
      return '<article class="mistake-card">' +
        '<div class="mistake-head">' +
          '<span class="tag">第 ' + q.ch + ' 章 · ' + esc(c ? c.name : "") + '</span>' +
          '<span class="tag ' + typeTagClass(q.type) + '">' + (TYPE_NAME[q.type] || "单选") + '</span>' +
          '<span class="tag red">错 ' + (rec.count || 1) + ' 次</span>' +
          (st && (st.level || 0) >= 3 ? '<span class="tag green">已重新掌握</span>' : '<span class="tag">' + esc(q.topic) + '</span>') +
          '<span class="mistake-date">' + shortDate(rec.ts || Date.now()) + '</span>' +
        '</div>' +
        '<p class="mistake-q">' + esc(q.q) + '</p>' +
        contextOptionsMarkup(q) +
        '<div class="mistake-compare">' +
          '<div class="answer-box is-wrong"><span class="mono-label">你的答案</span><strong>' + esc(rawAnswerText(q, rec.wrong || [])) + '</strong></div>' +
          '<div class="answer-box is-correct"><span class="mono-label">' + answerHeading(q) + '</span><strong>' + esc(rawCorrectText(q)) + '</strong></div>' +
        '</div>' +
        '<p class="mistake-exp">' + esc(q.exp) + '</p>' +
        (q.ppt ? '<p class="mistake-ppt">' + icon("layers") + '<span>PPT 知识点出处 · ' + esc(q.ppt) + '</span></p>' : '') +
        (state.notes && state.notes[q.id] ? '<div class="fc-note-box" style="margin-bottom:12px"><span class="mono-label">我的笔记</span><p>' + esc(state.notes[q.id]) + '</p></div>' : '') +
        '<div class="mistake-foot">' +
          '<span class="mistake-src">' + esc(q.src) + '</span>' +
          '<div class="mistake-actions">' +
            '<button class="btn btn-soft btn-sm" type="button" data-action="practice-single" data-qid="' + esc(q.id) + '" data-return="#/mistakes">' + icon("rotate") + '重做</button>' +
            '<button class="text-link" type="button" data-action="remove-mistake" data-qid="' + esc(q.id) + '">' + icon("x") + '移出</button>' +
          '</div>' +
        '</div>' +
      '</article>';
    }).join("");
    app.innerHTML = '<div class="view page-view mistakes-view">' +
      '<div class="page-head">' +
        '<div><p class="eyebrow"><span class="dot"></span>错题 / MISTAKE BOOK</p><h1>错题不是档案，<br class="mobile-break">是<em>下一次得分</em>。</h1><p>答错的题会自动进来，重新答对后自动移出。每重做一道，都是把丢掉的分数捡回来。</p></div>' +
        '<div class="page-head-aside"><button class="btn btn-primary btn-sm" type="button" data-action="start-mistakes">' + icon("rotate") + '重练全部' + (totalCount > 20 ? "（前 20 题）" : "") + '</button></div>' +
      '</div>' +
      '<div class="mistake-tools">' +
        '<div class="mistake-tools-left">' +
          '<label class="filter-field"><span>按章节筛选</span><select id="mistake-filter" aria-label="按章节筛选错题">' +
            '<option value="all"' + (filter === "all" ? " selected" : "") + '>全部章节 · ' + totalCount + ' 题</option>' +
            chips.map((x) => '<option value="' + x.c.id + '"' + (String(filter) === String(x.c.id) ? " selected" : "") + '>第 ' + x.c.id + ' 章 · ' + esc(x.c.short) + ' · ' + x.count + ' 题</option>').join("") +
          '</select></label>' +
          '<span class="mono-label">' + (filter === "all" ? "ALL MISTAKES" : "FILTERED") + ' · ' + list.length + ' ITEMS</span>' +
        '</div>' +
      '</div>' +
      (list.length ? '<div class="mistake-list">' + cards + '</div>' : emptyState({
        icon: "check",
        title: "这一章没有错题",
        copy: "切换到其他章节，或者把错题全部重练一遍。",
        buttons: '<button class="btn btn-outline" type="button" data-action="mistake-filter-all">查看全部错题</button>'
      })) +
    '</div>';
    const sel = document.getElementById("mistake-filter");
    if (sel) {
      sel.addEventListener("change", () => {
        ui.mistakeFilter = sel.value;
        renderMistakes();
      });
    }
  }

  /* ========================================================================
     Analytics
     ======================================================================== */
  function renderStats() {
    const memMapHtml = window.KERNEL_FX && window.KERNEL_FX.renderMemoryMapCard
      ? window.KERNEL_FX.renderMemoryMapCard(RAW, CHAPTERS, state)
      : "";
    if (!state.attempts.length) {
      app.innerHTML = '<div class="view page-view stats-view">' +
        '<div class="page-head"><div><p class="eyebrow"><span class="dot"></span>学情 / LEARNING ANALYTICS</p><h1>你的学习，<br class="mobile-break">正在<em>形成曲线</em>。</h1><p>完成一组练习或闪卡后，这里会自动点亮八章能力雷达与 ' + RAW.length + ' 题内核页框位图。</p></div></div>' +
        emptyState({
          icon: "chart",
          title: "还没有作答记录",
          copy: "先做一组 15 道混合题，或点下方 " + RAW.length + " 题内核位图里的任意页框直接抽查。",
          buttons: '<div class="hero-actions" style="justify-content:center"><button class="btn btn-primary" type="button" data-action="start-daily">开始今日练习' + icon("arrow-right") + '</button><button class="btn btn-outline" type="button" data-action="open-flashcards" data-source="smart">3D 记忆闪卡</button></div>'
        }) +
        '<div class="stats-grid" style="margin-top:24px">' + memMapHtml + '</div>' +
      '</div>';
      return;
    }
    const o = overallStats();
    const accPct = o.accuracy == null ? 0 : Math.round(o.accuracy * 100);
    const streak = streakDays();
    const todayCount = (state.daily[dateKey()] || {}).total || 0;
    const mistakeCount = Object.keys(state.mistakes).filter((id) => BY_ID.has(id)).length;
    const byChapter = chapterAttemptStats();
    const typeStats = ["single", "multi", "judge", "fill", "sort"].map((type) => {
      let total = 0;
      let correct = 0;
      state.attempts.forEach((a) => {
        const q = BY_ID.get(a.qid);
        if (!q || q.type !== type) return;
        total += 1;
        if (a.ok) correct += 1;
      });
      return { type: type, name: TYPE_NAME[type], total: total, correct: correct, pct: total ? correct / total : 0 };
    });
    const topics = topicStats().slice(0, 5);
    const days14 = lastNDays(14);
    const total14 = days14.reduce((sum, d) => sum + d.count, 0);
    const chapterRows = CHAPTERS.map((c) => {
      const st = chapterStats(c.id);
      const agg = byChapter[c.id] || { total: 0, correct: 0 };
      const p = st.total ? st.mastered / st.total : 0;
      const accText = agg.total ? Math.round((agg.correct / agg.total) * 100) + "%" : "—";
      return '<div class="result-chapter">' +
        '<div class="result-chapter-top"><strong>第 ' + c.id + ' 章 · ' + esc(c.name) + '</strong><span>掌握 ' + st.mastered + ' / ' + st.total + ' · 正确率 ' + accText + '</span></div>' +
        '<div class="bar-track"><i class="bar-fill ' + (p >= 0.8 ? "lime" : "") + '" style="--p:' + p.toFixed(3) + '"></i></div>' +
      '</div>';
    }).join("");
    const typeRows = typeStats.map((t) => '<div class="type-row">' +
      '<strong>' + t.name + '</strong>' +
      '<span class="bar-track"><i class="bar-fill" style="--p:' + t.pct.toFixed(3) + '"></i></span>' +
      '<span class="mono">' + (t.total ? Math.round(t.pct * 100) + "%" : "—") + '</span>' +
    '</div>').join("");
    const topicRows = topics.length
      ? '<ul class="topic-list">' + topics.map((t, i) => '<li class="topic-row">' +
          '<span class="topic-rank">' + pad2(i + 1) + '</span>' +
          '<span class="topic-name">' + esc(t.topic) + '</span>' +
          '<span class="topic-acc">' + Math.round((t.correct / t.total) * 100) + '% · ' + t.correct + '/' + t.total + '</span>' +
        '</li>').join("") + '</ul>'
      : '<div class="today-empty"><span class="today-empty-mark">' + icon("target") + '</span><p>还需要更多作答记录，才能识别薄弱专题。</p></div>';
    const sessions = state.sessions.slice(0, 7);
    const sessionRows = sessions.length
      ? '<ul class="session-list">' + sessions.map((ss) => '<li class="session-row">' +
          '<div class="session-title"><strong>' + esc(ss.title) + '</strong><span>' + shortDate(ss.at) + ' · ' + chartTime(ss.elapsedSec) + ' · ' + ss.correct + '/' + ss.total + ' 题</span></div>' +
          '<span class="session-score ' + (ss.score >= 80 ? "good" : ss.score >= 60 ? "mid" : "low") + '">' + ss.score + '%</span>' +
          '<button class="text-link" type="button" data-action="start-daily" aria-label="用今日练习继续">继续</button>' +
        '</li>').join("") + '</ul>'
      : '<div class="today-empty"><span class="today-empty-mark">' + icon("clock") + '</span><p>还没有完成过一组练习。</p></div>';
    const radarHtml = window.KERNEL_FX && window.KERNEL_FX.renderRadarCard
      ? window.KERNEL_FX.renderRadarCard(CHAPTERS, chapterStats, byChapter)
      : "";
    app.innerHTML = '<div class="view page-view stats-view">' +
      '<div class="page-head">' +
        '<div><p class="eyebrow"><span class="dot"></span>学情 / LEARNING ANALYTICS</p><h1>你的学习，<br class="mobile-break">正在<em>形成曲线</em>。</h1><p>基于本机作答记录生成。看清哪一章、哪一种题型、哪一个专题最该补，比盲目刷题更重要。</p></div>' +
        '<div class="page-head-aside"><button class="btn btn-outline btn-sm" type="button" data-action="open-settings">' + icon("sliders") + '数据与设置</button></div>' +
      '</div>' +
      '<div class="stats-overview">' +
        '<div class="stats-hero">' +
          '<div>' +
            '<p class="eyebrow"><span class="dot"></span>OVERALL</p>' +
            '<h2>把时间，<br>花在会得分的地方。</h2>' +
            '<p>已经作答 ' + o.attempts + ' 次，覆盖 ' + o.seen + ' 道题。掌握的标准是连续答对 3 次。</p>' +
            '<div class="stats-mini-row">' +
              '<div><strong>' + o.mastered + '</strong><span>已掌握题数</span></div>' +
              '<div><strong>' + o.attempts + '</strong><span>累计作答</span></div>' +
              '<div><strong>' + (state.bestCombo || 0) + '</strong><span>最高连击</span></div>' +
            '</div>' +
          '</div>' +
          '<div class="result-ring" style="--ring:' + accPct + '">' + ringSvg(accPct) + '<div class="result-ring-text"><strong>' + accPct + '<small>%</small></strong><span>ACCURACY</span></div></div>' +
        '</div>' +
        '<div class="stats-cards">' +
          '<article class="stat-card"><div class="stat-top"><span class="mono-label">MASTERED</span><span class="stat-icon">' + icon("target") + '</span></div><div><p class="stat-value"><span data-count-to="' + o.mastered + '">' + o.mastered + '</span><small>/ ' + RAW.length + '</small></p><p class="stat-note">连续答对 3 次即掌握</p></div></article>' +
          '<article class="stat-card"><div class="stat-top"><span class="mono-label">STREAK</span><span class="stat-icon">' + icon("flame") + '</span></div><div><p class="stat-value"><span data-count-to="' + streak + '">' + streak + '</span><small>天</small></p><p class="stat-note">今天已完成 ' + todayCount + ' 题</p></div></article>' +
          '<article class="stat-card"><div class="stat-top"><span class="mono-label">TODAY</span><span class="stat-icon">' + icon("check") + '</span></div><div><p class="stat-value"><span data-count-to="' + todayCount + '">' + todayCount + '</span><small>题</small></p><p class="stat-note">每日目标 ' + (state.settings.dailyGoal || 20) + ' 题</p></div></article>' +
          '<article class="stat-card"><div class="stat-top"><span class="mono-label">MISTAKES</span><span class="stat-icon">' + icon("alert") + '</span></div><div><p class="stat-value"><span data-count-to="' + mistakeCount + '">' + mistakeCount + '</span><small>题</small></p><p class="stat-note">重做答对后自动移出</p></div></article>' +
        '</div>' +
      '</div>' +
      '<div class="stats-grid">' +
        '<div class="panel-card stats-col-7">' +
          '<div class="panel-head"><div><p class="eyebrow">BY CHAPTER</p><h3>章节掌握度</h3><p>按“连续答对 3 次”统计掌握；右侧是历史正确率。</p></div></div>' +
          '<div class="result-chapter-list">' + chapterRows + '</div>' +
        '</div>' +
        radarHtml +
        '<div class="panel-card stats-col-5">' +
          '<div class="panel-head"><div><p class="eyebrow">BY TYPE</p><h3>题型正确率</h3><p>多选与判断是拉开差距的地方。</p></div></div>' +
          '<div class="type-list">' + typeRows + '</div>' +
          '<div class="type-note">' + icon("info") + '<span>多选题少选或多选均计错；判断题答错同样会进入错题本与间隔复习队列。</span></div>' +
        '</div>' +
        '<div class="panel-card stats-col-7">' +
          '<div class="panel-head"><div><p class="eyebrow">RECENT RUNS</p><h3>最近练习</h3><p>每一组练习的分数、题量和用时。</p></div><button class="text-link" type="button" data-action="start-random-exam">来一套新的 ' + icon("arrow-right") + '</button></div>' +
          sessionRows +
        '</div>' +
        '<div class="panel-card stats-col-5">' +
          '<div class="panel-head"><div><p class="eyebrow">FOCUS NEXT</p><h3>最该补的专题</h3><p>至少作答 2 次的专题优先，同组内按正确率排序。</p></div></div>' +
          topicRows +
        '</div>' +
        '<div class="panel-card stats-col-7 activity-wide">' +
          '<div class="panel-head"><div><p class="eyebrow">14-DAY PULSE</p><h3>近 14 天学习轨迹</h3></div><span class="tag">' + total14 + ' 题</span></div>' +
          weekChartHtml(days14) +
          '<p class="chart-hint-mobile">左右滑动查看完整 14 天</p>' +
        '</div>' +
        memMapHtml +
      '</div>' +
    '</div>';
  }

  /* ========================================================================
     Toast & modal infrastructure
     ======================================================================== */
  let refreshOnModalClose = false;

  function toast(message, tone) {
    const el = document.createElement("div");
    el.className = "toast" + (tone === "error" ? " is-error" : "");
    el.innerHTML = icon(tone === "error" ? "alert" : "check") + "<span>" + esc(message) + "</span>";
    toastRegion.appendChild(el);
    while (toastRegion.children.length > 3) toastRegion.firstElementChild.remove();
    requestAnimationFrame(() => el.classList.add("is-visible"));
    setTimeout(() => {
      el.classList.remove("is-visible");
      setTimeout(() => el.remove(), 230);
    }, 2600);
  }

  function setBackgroundInert(value) {
    mainEl.inert = value;
    siteHeader.inert = value;
    siteFooter.inert = value;
  }

  function openModal(html, opts) {
    opts = opts || {};
    if (!modalOpen) lastFocused = document.activeElement;
    if (!opts.keepPending) pendingConfirm = null;
    modalRoot.innerHTML = html;
    modalRoot.classList.add("is-open");
    modalRoot.setAttribute("aria-hidden", "false");
    body.classList.add("modal-open");
    setBackgroundInert(true);
    modalOpen = true;
    requestAnimationFrame(() => {
      const target = modalRoot.querySelector("[data-autofocus]") || modalRoot.querySelector('button, [href], input, select, textarea');
      if (target) target.focus({ preventScroll: true });
    });
  }

  function closeModal() {
    if (!modalOpen) return;
    modalRoot.classList.remove("is-open");
    modalRoot.setAttribute("aria-hidden", "true");
    body.classList.remove("modal-open");
    setBackgroundInert(false);
    modalOpen = false;
    pendingConfirm = null;
    const restore = lastFocused;
    lastFocused = null;
    setTimeout(() => {
      if (!modalOpen) modalRoot.innerHTML = "";
    }, 230);
    if (restore && document.contains(restore)) {
      setTimeout(() => restore.focus({ preventScroll: true }), 0);
    }
    if (refreshOnModalClose) {
      refreshOnModalClose = false;
      renderRoute({ keepScroll: true, focus: false, quiet: true });
    }
  }

  function trapFocus(e, container) {
    const focusable = Array.from(container.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'))
      .filter((el) => el.offsetParent !== null || el === document.activeElement);
    if (!focusable.length) {
      e.preventDefault();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  function askConfirm(opts) {
    const danger = !!opts.danger;
    pendingConfirm = opts.onConfirm || null;
    openModal(
      '<div class="modal-panel modal-small" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">' +
        '<div class="modal-head">' +
          '<div><p class="eyebrow"><span class="dot"></span>' + esc(opts.eyebrow || "PLEASE CONFIRM") + '</p><h2 id="confirm-title">' + esc(opts.title) + '</h2></div>' +
          '<button class="icon-btn modal-close" type="button" data-action="close-modal" aria-label="取消并关闭">' + icon("x") + '</button>' +
        '</div>' +
        '<p class="confirm-copy">' + opts.copy + '</p>' +
        '<div class="confirm-actions">' +
          '<button class="btn btn-ghost btn-sm" type="button" data-action="close-modal">' + esc(opts.cancelLabel || "取消") + '</button>' +
          '<button class="btn ' + (danger ? "btn-danger" : "btn-primary") + ' btn-sm" type="button" data-action="confirm-pending" data-autofocus>' + esc(opts.confirmLabel || "确认") + '</button>' +
        '</div>' +
      '</div>',
      { keepPending: true }
    );
  }

  function runPendingConfirm() {
    const fn = pendingConfirm;
    pendingConfirm = null;
    closeModal();
    if (typeof fn === "function") fn();
  }

  function openExamConfirm() {
    const s = liveCurrent();
    if (!s || s.immediate) return;
    const answered = s.questions.filter((q) => isAnswered(q, s.selections[q.id])).length;
    const left = s.questions.length - answered;
    askConfirm({
      eyebrow: "SUBMIT EXAM",
      title: "现在交卷？",
      copy: "已作答 <strong>" + answered + " / " + s.questions.length + "</strong> 题" + (left ? "，还有 <strong>" + left + "</strong> 题未作答，将按错误计入总分。" : "，没有漏题。") + "交卷后会立即判分并展示逐题解析。",
      confirmLabel: "确认交卷",
      onConfirm: () => finishSession(false)
    });
  }

  function exitPractice() {
    const s = liveCurrent();
    if (!s) {
      go("#/home");
      return;
    }
    if (s.mode === "single") {
      askConfirm({
        title: "放弃这道单题练习？",
        copy: "这道题还没有提交，退出后不会计入学习记录。",
        confirmLabel: "退出",
        onConfirm: () => {
          state.current = null;
          saveState();
          go(s.returnTo || "#/bank");
        }
      });
      return;
    }
    askConfirm({
      title: "先退出这场练习？",
      copy: "作答进度和计时会自动保存在本机。回到首页后，可以随时点击“继续练习”接着做。",
      confirmLabel: "退出并保留",
      onConfirm: () => {
        pauseCurrent();
        saveState();
        go("#/home");
      }
    });
  }

  function retryWrongOfCurrent() {
    const s = state.current;
    if (!s || !s.finished || !s.result) return;
    const ids = s.questions.filter((q) => {
      const ans = s.answers[q.id];
      return !isAnswered(q, ans) || !isCorrectAnswer(q, ans);
    }).map((q) => q.id);
    if (!ids.length) {
      toast("这一套没有错题。");
      return;
    }
    requestSession({
      ids: ids,
      mode: "mistakes",
      title: "本套错题重做",
      exam: false
    });
  }

  /* ========================================================================
     Setup & settings modals
     ======================================================================== */
  function updateSetupPoolCounter() {
    const form = document.getElementById("setup-form");
    const bar = document.getElementById("setup-pool-bar");
    if (!form || !bar) return;
    const fd = new FormData(form);
    const chapters = fd.getAll("chs").map(Number).filter((n) => CH_MAP.has(n));
    const types = fd.getAll("types");
    const source = fd.get("source") || "all";
    const scope = fd.get("scope") || "all";
    const pool = filterPoolForSetup(chapters, { types: types, source: source, scope: scope });
    bar.classList.toggle("is-empty", pool.length === 0);
    bar.innerHTML = '<span>当前条件匹配题池</span><strong>' + pool.length + ' 题可用</strong>';
    const submitBtn = form.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.disabled = pool.length === 0;
  }

  function openSetup() {
    closeMenu();
    pendingConfirm = null;
    const allChecked = CHAPTERS.map((c) => c.id);
    openModal(
      '<div class="modal-panel modal-wide" role="dialog" aria-modal="true" aria-labelledby="setup-title">' +
        '<div class="modal-head">' +
          '<div><p class="eyebrow"><span class="dot"></span>BUILD YOUR OWN SET</p><h2 id="setup-title">组一套，只属于你的题。</h2><p>自由组合章节、题型、来源与掌握范围，下方实时计算可用题池。</p></div>' +
          '<button class="icon-btn modal-close" type="button" data-action="close-modal" aria-label="关闭组卷">' + icon("x") + '</button>' +
        '</div>' +
        '<form class="setup-form" id="setup-form">' +
          '<fieldset class="fieldset">' +
            '<legend>01 / 选择章节</legend>' +
            '<div class="choice-grid">' +
              CHAPTERS.map((c) => '<label class="choice-chip"><input type="checkbox" name="chs" value="' + c.id + '"' + (allChecked.includes(c.id) ? " checked" : "") + (c.id === 1 ? " data-autofocus" : "") + '><span><b>' + pad2(c.id) + '</b>' + esc(c.short) + '</span></label>').join("") +
            '</div>' +
          '</fieldset>' +
          '<div class="field-row">' +
            '<fieldset class="fieldset">' +
              '<legend>02 / 题型（全不选默认全部）</legend>' +
              '<div class="choice-grid">' +
                [["single", "单选"], ["multi", "多选"], ["judge", "判断"], ["fill", "填空"], ["sort", "排序"]].map(([k, lbl]) =>
                  '<label class="choice-chip"><input type="checkbox" name="types" value="' + k + '" checked><span>' + lbl + '</span></label>'
                ).join("") +
              '</div>' +
            '</fieldset>' +
            '<fieldset class="fieldset">' +
              '<legend>03 / 来源与范围</legend>' +
              '<div class="choice-grid" style="margin-bottom:8px">' +
                [["all", "全部来源"], ["lecture", "全部课件题"], ["slides", "课件原题"], ["review", "复习 PPT"], ["homework", "学习通作业"]].map(([k, lbl]) =>
                  '<label class="choice-chip"><input type="radio" name="source" value="' + k + '"' + (k === "all" ? " checked" : "") + '><span>' + lbl + '</span></label>'
                ).join("") +
              '</div>' +
              '<div class="choice-grid">' +
                [["all", "全部状态"], ["unmastered", "未掌握优先"], ["mistakes", "仅错题"], ["bookmarked", "仅收藏"]].map(([k, lbl]) =>
                  '<label class="choice-chip"><input type="radio" name="scope" value="' + k + '"' + (k === "all" ? " checked" : "") + '><span>' + lbl + '</span></label>'
                ).join("") +
              '</div>' +
            '</fieldset>' +
          '</div>' +
          '<div class="field-row">' +
            '<fieldset class="fieldset">' +
              '<legend>04 / 题量</legend>' +
              '<div class="choice-grid">' +
                [10, 15, 20, 30].map((n) => '<label class="choice-chip"><input type="radio" name="count" value="' + n + '"' + (n === 15 ? " checked" : "") + '><span>' + n + ' 题</span></label>').join("") +
              '</div>' +
            '</fieldset>' +
            '<fieldset class="fieldset">' +
              '<legend>05 / 模式</legend>' +
              '<div class="segmented">' +
                '<label class="seg-option"><input type="radio" name="mode" value="practice" checked><span><strong>练习模式</strong><small>每题提交后立刻看解析</small></span></label>' +
                '<label class="seg-option"><input type="radio" name="mode" value="exam"><span><strong>考试模式</strong><small>限时 1.2 分钟/题，交卷后判分</small></span></label>' +
              '</div>' +
            '</fieldset>' +
          '</div>' +
          '<div class="setup-pool-bar" id="setup-pool-bar"><span>当前条件匹配题池</span><strong>' + RAW.length + ' 题可用</strong></div>' +
          '<div class="modal-actions">' +
            '<button class="btn btn-ghost btn-sm" type="button" data-action="close-modal">先不组了</button>' +
            '<button class="btn btn-primary" type="submit">' + icon("play") + '生成并开始</button>' +
          '</div>' +
        '</form>' +
      '</div>'
    );
    updateSetupPoolCounter();
  }

  function openSettings() {
    closeMenu();
    pendingConfirm = null;
    const theme = state.theme;
    const goal = state.settings.dailyGoal || 20;
    const soundOn = !!state.settings.sound;
    openModal(
      '<div class="modal-panel" role="dialog" aria-modal="true" aria-labelledby="settings-title">' +
        '<div class="modal-head">' +
        '<div><p class="eyebrow"><span class="dot"></span>PREFERENCES & DATA</p><h2 id="settings-title">设置与数据</h2><p>学习进度与个人笔记默认只保存在当前浏览器，不会上传。你可以导出备份，或导入到另一台设备。</p></div>' +
          '<button class="icon-btn modal-close" type="button" data-action="close-modal" aria-label="关闭设置" data-autofocus>' + icon("x") + '</button>' +
        '</div>' +
        '<div class="settings-list">' +
          '<div class="settings-row"><div class="settings-row-info"><strong>界面外观</strong><span>浅色适合白天与打印，深色适合夜间长时间刷题。</span></div>' +
            '<div class="settings-options">' +
              '<label class="pill-choice"><input type="radio" name="theme-choice" value="light"' + (theme === "light" ? " checked" : "") + '><span>' + icon("sun") + '浅色</span></label>' +
              '<label class="pill-choice"><input type="radio" name="theme-choice" value="dark"' + (theme === "dark" ? " checked" : "") + '><span>' + icon("moon") + '深色</span></label>' +
            '</div>' +
          '</div>' +
          '<div class="settings-row"><div class="settings-row-info"><strong>触感交互音效</strong><span>纯浏览器合成的轻触、连击升调与翻卡反馈，零外链依赖。</span></div>' +
            '<div class="settings-options">' +
              '<label class="pill-choice"><input type="radio" name="sound-choice" value="off"' + (!soundOn ? " checked" : "") + '><span>' + icon("volume-off") + '静音</span></label>' +
              '<label class="pill-choice"><input type="radio" name="sound-choice" value="on"' + (soundOn ? " checked" : "") + '><span>' + icon("volume-on") + '开启</span></label>' +
            '</div>' +
          '</div>' +
          '<div class="settings-row"><div class="settings-row-info"><strong>每日目标</strong><span>显示在首页“今日进度”的圆环中，不影响实际练习内容。</span></div>' +
            '<div class="settings-options">' +
              [10, 15, 20, 30].map((n) => '<label class="pill-choice"><input type="radio" name="goal-choice" value="' + n + '"' + (Number(goal) === n ? " checked" : "") + '><span>' + n + ' 题</span></label>').join("") +
            '</div>' +
          '</div>' +
          '<div class="settings-row"><div class="settings-row-info"><strong>学习数据</strong><span>已记录 ' + state.attempts.length + ' 次作答、' + state.sessions.length + ' 组练习、' + Object.keys(state.notes || {}).length + ' 条笔记。</span></div>' +
            '<div class="settings-data-actions">' +
              '<button class="btn btn-soft btn-sm" type="button" data-action="export-data">' + icon("download") + '导出进度</button>' +
              '<button class="btn btn-soft btn-sm" type="button" data-action="import-data">' + icon("upload") + '导入进度</button>' +
              '<input id="import-file" type="file" accept="application/json,.json" hidden>' +
            '</div>' +
          '</div>' +
          '<div class="settings-row"><div class="settings-row-info"><strong>快捷键</strong><span>支持练习、闪卡、演算纸与专注模式全键盘操作。</span></div>' +
            '<div class="shortcut-grid">' +
              '<div><kbd>1</kbd>–<kbd>4</kbd> / <kbd>A</kbd>–<kbd>D</kbd> 选择选项</div>' +
              '<div><kbd>Enter</kbd> 提交 / 下一题</div>' +
              '<div><kbd>S</kbd> 打开演算纸与位换算器</div>' +
              '<div><kbd>F</kbd> 切换练习专注模式</div>' +
              '<div><kbd>Space</kbd> 闪卡翻面 · <kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> 评级</div>' +
              '<div><kbd>Ctrl</kbd> / <kbd>⌘</kbd> + <kbd>K</kbd> 打开命令面板</div>' +
            '</div>' +
          '</div>' +
          '<div class="settings-row"><div class="settings-row-info"><strong>清空所有学习记录</strong><span>将删除作答历史、错题本、收藏、笔记、练习进度和设置。此操作不可恢复。</span></div>' +
            '<button class="danger-link" type="button" data-action="reset-data">清空全部数据</button>' +
          '</div>' +
        '</div>' +
      '</div>'
    );
  }

  function applySettingsChange(target) {
    if (!target || !target.name) return;
    if (target.name === "theme-choice") {
      state.theme = target.value === "dark" ? "dark" : "light";
      applyTheme();
      saveState();
      refreshOnModalClose = true;
    } else if (target.name === "sound-choice") {
      state.settings.sound = target.value === "on";
      if (window.KERNEL_FX && window.KERNEL_FX.sound) {
        window.KERNEL_FX.sound.setEnabled(state.settings.sound);
        if (state.settings.sound) window.KERNEL_FX.sound.tick();
      }
      saveState();
    } else if (target.name === "goal-choice") {
      state.settings.dailyGoal = Number(target.value) || 20;
      saveState();
      refreshOnModalClose = true;
    }
  }

  function exportData() {
    try {
      const snapshot = JSON.parse(JSON.stringify(state));
      if (snapshot.current && !snapshot.current.finished) snapshot.current.activeSince = null;
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "kernel-os-progress-" + dateKey() + ".json";
      body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast("学习数据已导出。");
    } catch (err) {
      toast("导出失败：浏览器没有允许下载文件。", "error");
    }
  }

  function importParsedState(parsed) {
    if (!parsed || typeof parsed !== "object") throw new Error("invalid");
    if (!parsed.srs && !parsed.attempts && !parsed.sessions) throw new Error("invalid");
    const base = defaultState();
    const merged = Object.assign(base, parsed);
    merged.settings = Object.assign({ dailyGoal: 20, sound: false }, parsed.settings || {});
    merged.srs = parsed.srs && typeof parsed.srs === "object" ? parsed.srs : {};
    merged.attempts = Array.isArray(parsed.attempts) ? parsed.attempts : [];
    merged.sessions = Array.isArray(parsed.sessions) ? parsed.sessions : [];
    merged.daily = parsed.daily && typeof parsed.daily === "object" ? parsed.daily : {};
    merged.bookmarks = Array.isArray(parsed.bookmarks) ? parsed.bookmarks.filter((id) => BY_ID.has(id)) : [];
    merged.mistakes = parsed.mistakes && typeof parsed.mistakes === "object" ? parsed.mistakes : {};
    merged.notes = parsed.notes && typeof parsed.notes === "object" ? parsed.notes : {};
    merged.bestCombo = Number(parsed.bestCombo) || 0;
    merged.theme = parsed.theme === "dark" ? "dark" : "light";
    merged.settings.sound = !!merged.settings.sound;
    if (![10, 15, 20, 30].includes(Number(merged.settings.dailyGoal))) merged.settings.dailyGoal = 20;
    if (merged.current && Array.isArray(merged.current.questions)) {
      merged.current.activeSince = null;
      merged.current.elapsedBase = Number(merged.current.elapsedBase) || 0;
      if (merged.current.finished) merged.current = null;
    } else {
      merged.current = null;
    }
    state = merged;
    applyTheme();
    saveState();
  }

  function handleImportFile(input) {
    if (!input.files || !input.files[0]) return;
    const file = input.files[0];
    if (file.size > 5 * 1024 * 1024) {
      toast("文件太大，不像是本系统的进度备份。", "error");
      input.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        importParsedState(JSON.parse(String(reader.result)));
        closeModal();
        toast("学习进度已导入。");
        go("#/home");
      } catch (err) {
        toast("导入失败：不是有效的进度备份文件。", "error");
      }
      input.value = "";
    };
    reader.onerror = () => {
      toast("读取文件失败，请重试。", "error");
      input.value = "";
    };
    reader.readAsText(file);
  }

  function resetAllData() {
    askConfirm({
      eyebrow: "DANGER ZONE",
      title: "清空全部学习记录？",
      copy: "作答历史、错题本、收藏、章节掌握度、进行中的练习和设置都会被删除，且无法恢复。",
      confirmLabel: "确认清空",
      danger: true,
      onConfirm: () => {
        try { localStorage.removeItem(STORAGE_KEY); } catch (err) {}
        const keepTheme = state.theme;
        state = defaultState();
        state.theme = keepTheme;
        state.current = null;
        applyTheme();
        saveState();
        ui.bank = { search: "", ch: "all", type: "all", status: "all", page: 1 };
        ui.mistakeFilter = "all";
        toast("所有学习记录已清空。");
        go("#/home");
      }
    });
  }

  /* ========================================================================
     Header, routing & timer
     ======================================================================== */
  const TITLES = {
    home: "内核 KERNEL/OS · 操作系统刷题系统",
    practice: "练习 · 内核 KERNEL/OS",
    result: "练习结果 · 内核 KERNEL/OS",
    flashcards: "3D 记忆闪卡 · 内核 KERNEL/OS",
    lab: "内核实验室 · 内核 KERNEL/OS",
    bank: "题库 · 内核 KERNEL/OS",
    mistakes: "错题本 · 内核 KERNEL/OS",
    stats: "学情 · 内核 KERNEL/OS"
  };
  const ROUTES = ["home", "practice", "result", "flashcards", "lab", "bank", "mistakes", "stats"];

  function parseRoute() {
    const raw = (location.hash || "#/home").replace(/^#\/?/, "").split(/[?/]/)[0] || "home";
    return ROUTES.includes(raw) ? raw : "home";
  }

  function parseHashParam(name) {
    const qIndex = (location.hash || "").indexOf("?");
    if (qIndex < 0) return "";
    const params = new URLSearchParams(location.hash.slice(qIndex + 1));
    return params.get(name) || "";
  }

  function updateHeader() {
    const active = route === "result" ? "practice" : route;
    document.querySelectorAll(".nav-link").forEach((link) => {
      const on = link.dataset.nav === active;
      link.classList.toggle("is-active", on);
      if (on) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
    document.querySelectorAll("[data-mobile-nav]").forEach((link) => {
      link.classList.toggle("is-active", link.dataset.mobileNav === active);
    });
    const count = Object.keys(state.mistakes).filter((id) => BY_ID.has(id)).length;
    const badge = document.getElementById("nav-mistake-count");
    if (badge) {
      badge.textContent = count > 99 ? "99+" : String(count);
      badge.hidden = count === 0;
    }
    const label = document.getElementById("header-start-label");
    if (label) label.textContent = liveCurrent() ? "继续练习" : "开始刷题";
    body.classList.remove("route-home", "route-practice", "route-result", "route-flashcards", "route-lab", "route-bank", "route-mistakes", "route-stats");
    body.classList.add("route-" + route);
    document.title = TITLES[route] || TITLES.home;
    if (window.KERNEL_FX && window.KERNEL_FX.syncNavPill) {
      requestAnimationFrame(() => window.KERNEL_FX.syncNavPill(false));
    }
  }

  function go(hash) {
    if (location.hash === hash) renderRoute({ focus: true });
    else location.hash = hash;
  }

  let lastRenderedRoute = null;
  let revealObserver = null;
  let routeCurtainTimer = 0;

  function reducedMotion() {
    return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  function finePointer() {
    return !!(window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches);
  }

  function updatePageProgress() {
    if (!pageProgressFill) return;
    const max = document.documentElement.scrollHeight - window.innerHeight;
    const progress = max > 0 ? clamp(window.scrollY / max, 0, 1) : 0;
    pageProgressFill.style.transform = "scaleX(" + progress.toFixed(4) + ")";
    const rail = pageProgressFill.parentElement;
    if (rail) rail.classList.toggle("is-visible", window.scrollY > 8);
  }

  function playRouteCurtain() {
    if (!routeCurtain || reducedMotion()) return;
    routeCurtain.classList.remove("is-sweeping");
    void routeCurtain.offsetWidth;
    routeCurtain.classList.add("is-sweeping");
    if (routeCurtainTimer) clearTimeout(routeCurtainTimer);
    routeCurtainTimer = setTimeout(() => routeCurtain.classList.remove("is-sweeping"), 700);
  }

  function setupHeroMotion() {
    const hero = app.querySelector(".hero");
    if (!hero || reducedMotion()) return;
    if (!finePointer()) return;

    const glow = hero.querySelector(".hero-glow");
    if (glow) {
      let glowFrame = 0;
      let glowX = 0;
      let glowY = 0;
      const moveGlow = () => {
        glowFrame = 0;
        glow.style.transform = "translate3d(" + glowX.toFixed(1) + "px," + glowY.toFixed(1) + "px,0)";
      };
      hero.addEventListener("pointerenter", () => glow.classList.add("is-active"));
      hero.addEventListener("pointermove", (e) => {
        const rect = hero.getBoundingClientRect();
        glowX = e.clientX - rect.left;
        glowY = e.clientY - rect.top;
        if (!glowFrame) glowFrame = requestAnimationFrame(moveGlow);
      });
      hero.addEventListener("pointerleave", () => glow.classList.remove("is-active"));
    }

    const lens = hero.querySelector(".hero-lens");
    if (lens) {
      let lensFrame = 0;
      let lensX = 0;
      let lensY = 0;
      const moveLens = () => {
        lensFrame = 0;
        lens.style.translate = lensX.toFixed(1) + "px " + lensY.toFixed(1) + "px";
      };
      const trackLens = (e) => {
        const rect = hero.getBoundingClientRect();
        lensX = e.clientX - rect.left;
        lensY = e.clientY - rect.top;
        hero.classList.add("has-lens");
        const hot = !!(e.target && e.target.closest && e.target.closest("button, a, .deck-card, .deck-opt, .deck-next"));
        lens.classList.toggle("is-hot", hot);
        if (!lensFrame) lensFrame = requestAnimationFrame(moveLens);
      };
      hero.addEventListener("pointerenter", trackLens);
      hero.addEventListener("pointermove", trackLens);
      hero.addEventListener("pointerleave", () => {
        hero.classList.remove("has-lens");
        lens.classList.remove("is-hot", "is-down");
      });
      hero.addEventListener("pointerdown", () => lens.classList.add("is-down"));
      hero.addEventListener("pointerup", () => lens.classList.remove("is-down"));
      hero.addEventListener("pointercancel", () => {
        lens.classList.remove("is-down");
        hero.classList.remove("has-lens");
      });
    }

    const stage = hero.querySelector(".hero-stage");
    const wrap = hero.querySelector(".stage-wrap");
    const tilt = hero.querySelector(".stage-tilt");
    if (!stage || !wrap || !tilt) return;

    let frame = 0;
    let tx = 0;
    let ty = 0;
    const apply = () => {
      frame = 0;
      tilt.style.transform = "rotateX(" + (-ty * 9).toFixed(2) + "deg) rotateY(" + (tx * 11).toFixed(2) + "deg)";
    };
    stage.addEventListener("pointerenter", () => wrap.classList.add("is-tilting"));
    stage.addEventListener("pointermove", (e) => {
      if (e.target.closest && e.target.closest("button, a, input, select, textarea")) return;
      const rect = stage.getBoundingClientRect();
      tx = clamp((e.clientX - rect.left) / rect.width - 0.5, -0.5, 0.5) * 2;
      ty = clamp((e.clientY - rect.top) / rect.height - 0.5, -0.5, 0.5) * 2;
      if (!frame) frame = requestAnimationFrame(apply);
    });
    stage.addEventListener("pointerleave", () => {
      wrap.classList.remove("is-tilting");
      if (frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
      tilt.style.transform = "";
    });
  }

  function updateHeroParallax() {
    const hero = app.querySelector(".hero");
    if (!hero) return;
    const copy = hero.querySelector(".hero-copy");
    const stage = hero.querySelector(".hero-stage");
    if (!copy || !stage) return;
    if (reducedMotion()) {
      copy.style.transform = "";
      stage.style.transform = "";
      return;
    }
    const progress = clamp(window.scrollY / Math.max(window.innerHeight, 1), 0, 1);
    if (progress <= 0.002) {
      copy.style.transform = "";
      stage.style.transform = "";
      return;
    }
    copy.style.transform = "translate3d(0," + (progress * 18).toFixed(2) + "px,0)";
    stage.style.transform = "translate3d(0," + (progress * 8).toFixed(2) + "px,0) scale(" + (1 - progress * 0.012).toFixed(4) + ")";
  }

  function setupMagneticButtons() {
    if (reducedMotion() || !finePointer()) return;
    app.querySelectorAll(".hero-actions .btn, .cta-band .btn").forEach((btn) => {
      btn.classList.add("magnetic-cta");
      let frame = 0;
      let tx = 0;
      let ty = 0;
      const apply = () => {
        frame = 0;
        btn.style.translate = tx.toFixed(2) + "px " + ty.toFixed(2) + "px";
      };
      btn.addEventListener("pointermove", (e) => {
        const rect = btn.getBoundingClientRect();
        tx = clamp((e.clientX - (rect.left + rect.width / 2)) / rect.width, -0.5, 0.5) * 12;
        ty = clamp((e.clientY - (rect.top + rect.height / 2)) / rect.height, -0.5, 0.5) * 8;
        if (!frame) frame = requestAnimationFrame(apply);
      });
      btn.addEventListener("pointerleave", () => {
        if (frame) {
          cancelAnimationFrame(frame);
          frame = 0;
        }
        btn.style.translate = "0px 0px";
      });
    });
  }

  function setupHomeReveals() {
    if (revealObserver) {
      revealObserver.disconnect();
      revealObserver = null;
    }
    if (route !== "home" || reducedMotion() || !("IntersectionObserver" in window)) return;
    const targets = Array.from(app.querySelectorAll(
      ".home-section .section-head, .dash-grid > .plan-card, .stat-grid > .stat-card, .dash-lower .panel-card, .cta-band"
    ));
    if (!targets.length) return;

    targets.forEach((el, i) => {
      el.classList.add("reveal-item");
      el.style.setProperty("--reveal-delay", (i % 4) * 70 + "ms");
    });
    revealObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("is-revealed");
        if (revealObserver) revealObserver.unobserve(entry.target);
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -6% 0px" });
    targets.forEach((el) => revealObserver.observe(el));
  }

  function setupRouteMotion() {
    if (revealObserver) {
      revealObserver.disconnect();
      revealObserver = null;
    }
    if (window.KERNEL_FX && window.KERNEL_FX.unmountHeroCanvas) {
      window.KERNEL_FX.unmountHeroCanvas();
    }
    if (route === "home") {
      setupHeroMotion();
      setupMagneticButtons();
      setupHomeReveals();
      if (window.KERNEL_FX && window.KERNEL_FX.mountHeroCanvas) {
        window.KERNEL_FX.mountHeroCanvas(app.querySelector(".hero"));
      }
    }
    if (window.KERNEL_FX && window.KERNEL_FX.setupSpotlights) {
      window.KERNEL_FX.setupSpotlights(app);
    }
    if ((route === "home" || route === "stats") && window.KERNEL_FX && window.KERNEL_FX.animateKpis) {
      window.KERNEL_FX.animateKpis(app);
    }
    updateHeroParallax();
    updatePageProgress();
  }

  function renderRoute(opts) {
    opts = opts || {};
    const previousRendered = lastRenderedRoute;
    const next = parseRoute();
    if (route === "practice" && next !== "practice") {
      body.classList.remove("is-zen");
      if (liveCurrent()) {
        pauseCurrent();
        saveState();
      }
    }
    if (route === "lab" && next !== "lab" && window.KERNEL_LAB) {
      window.KERNEL_LAB.stop();
    }
    route = next;
    if (route === "practice" && state.current && state.current.finished) {
      try { history.replaceState(null, "", "#/result"); } catch (err) { location.hash = "#/result"; }
      route = "result";
    }
    if (route === "practice" && liveCurrent()) resumeCurrent();
    updateHeader();
    if (route === "home") {
      app.innerHTML = renderHome();
    } else if (route === "practice") {
      renderPractice({ focus: false });
    } else if (route === "result") {
      renderResult();
    } else if (route === "flashcards") {
      if (window.KERNEL_CARDS) {
        const src = parseHashParam("source");
        if (src) window.KERNEL_CARDS.setSource(src);
        app.innerHTML = window.KERNEL_CARDS.render();
        window.KERNEL_CARDS.mount();
      }
    } else if (route === "lab") {
      if (window.KERNEL_LAB) {
        const tool = parseHashParam("tool") || "cpu";
        window.KERNEL_LAB.setTool(tool);
        app.innerHTML = window.KERNEL_LAB.render();
      }
    } else if (route === "bank") {
      const source = parseHashParam("source");
      if (source === "slides" || source === "review") {
        ui.bank = { search: source === "review" ? "复习 PPT" : "课件原题", ch: "all", type: "all", status: "all", page: 1 };
        history.replaceState(null, "", "#/bank");
      }
      renderBank();
    } else if (route === "mistakes") {
      renderMistakes();
    } else if (route === "stats") {
      renderStats();
    }
    const routeChanged = previousRendered && previousRendered !== route;
    if (routeChanged) {
      if (route !== "home") {
        const view = app.querySelector(".view");
        if (view) view.classList.add("route-arrive");
      }
      playRouteCurtain();
    }
    lastRenderedRoute = route;
    if (!opts.keepScroll && !opts.quiet) scrollToTopInstant();
    setupRouteMotion();
    if (route === "home" || route === "result" || route === "stats") animateRings(app);
    if (opts.focus) {
      requestAnimationFrame(() => {
        if (route === "practice" && liveCurrent()) {
          const heading = app.querySelector("#question-title");
          if (heading) heading.focus({ preventScroll: true });
        } else {
          mainEl.focus({ preventScroll: true });
        }
      });
    }
    tickTimer();
  }

  function tickTimer() {
    if (route !== "practice" || !liveCurrent()) return;
    const s = state.current;
    const pill = document.getElementById("timer-pill");
    const text = document.getElementById("timer-text");
    if (!pill || !text) return;
    const remain = s.timedSec ? Math.max(0, s.timedSec - elapsedOf(s)) : elapsedOf(s);
    text.textContent = formatTime(remain);
    pill.classList.toggle("is-warning", !!s.timedSec && remain <= 300 && remain > 60);
    pill.classList.toggle("is-danger", !!s.timedSec && remain <= 60);
    if (s.timedSec && remain <= 0 && !autoFinishing) {
      autoFinishing = true;
      if (modalOpen) closeModal();
      finishSession(true);
      toast("时间到，已自动交卷。", "error");
    }
  }

  function startTimer() {
    if (timerId) clearInterval(timerId);
    timerId = setInterval(tickTimer, 500);
  }

  /* ========================================================================
     Action handlers
     ======================================================================== */
  function updateBookmarkButtons() {
    document.querySelectorAll('[data-action="toggle-bookmark"]').forEach((btn) => {
      const on = state.bookmarks.includes(btn.dataset.qid);
      btn.classList.toggle("is-active", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      btn.setAttribute("aria-label", on ? "取消收藏这道题" : "收藏这道题");
    });
  }

  function toggleBookmark(qid) {
    if (!BY_ID.has(qid)) return;
    const idx = state.bookmarks.indexOf(qid);
    let added = false;
    if (idx >= 0) state.bookmarks.splice(idx, 1);
    else {
      state.bookmarks.push(qid);
      added = true;
    }
    saveState();
    updateHeader();
    updateBookmarkButtons();
    if (route === "bank") updateBankList();
    toast(added ? "已收藏，可在题库按“已收藏”筛选。" : "已取消收藏。");
  }

  function toggleDetailAnswer() {
    const panel = document.getElementById("detail-answer");
    const btn = document.querySelector('[data-action="detail-reveal"]');
    if (!panel) return;
    const willShow = panel.hasAttribute("hidden");
    if (willShow) panel.removeAttribute("hidden");
    else panel.setAttribute("hidden", "");
    if (btn) {
      const span = btn.querySelector("span");
      if (span) span.textContent = willShow ? "收起答案与解析" : "查看答案与解析";
      btn.setAttribute("aria-expanded", willShow ? "true" : "false");
    }
  }

  function demoAnswer(btn, event) {
    const deck = document.getElementById("demo-deck");
    if (!deck || deck.classList.contains("is-solved") || deck.classList.contains("is-swapping") || deck.classList.contains("is-entering")) return;
    const demo = DEMO_QUESTIONS[Number(deck.dataset.demoIndex) || 0] || DEMO_QUESTIONS[0];
    const index = Number(btn.dataset.demoOpt);
    const correct = index === demo.answer;
    const options = Array.from(deck.querySelectorAll(".deck-opt"));
    options.forEach((opt) => {
      opt.classList.remove("is-correct", "is-wrong");
      const n = Number(opt.dataset.demoOpt);
      if (n === index) opt.classList.add(correct ? "is-correct" : "is-wrong");
      if (correct && n === demo.answer) opt.classList.add("is-correct");
    });
    const foot = document.getElementById("demo-foot");
    if (correct) {
      deck.classList.add("is-solved");
      options.forEach((opt) => { opt.disabled = true; });
    }
    if (foot) {
      foot.classList.toggle("is-ok", correct);
      foot.classList.toggle("is-no", !correct);
      foot.innerHTML = '<span class="deck-foot-icon">' + icon(correct ? "check" : "x") + '</span><span>' +
        esc(correct ? demo.ok : demo.no) + "</span>" +
        (correct ? '<button class="deck-next" type="button" data-demo-next>下一题 ' + icon("arrow-right") + '</button>' : "");
      if (correct && event && event.detail === 0) {
        const next = foot.querySelector(".deck-next");
        if (next) next.focus({ preventScroll: true });
      }
    }
  }

  function demoNext(event) {
    const deck = document.getElementById("demo-deck");
    if (!deck || deck.classList.contains("is-swapping") || deck.classList.contains("is-entering")) return;
    const front = deck.querySelector(".deck-card.front");
    if (!front) return;
    const next = (Number(deck.dataset.demoIndex) || 0) + 1;
    const nextIndex = next >= DEMO_QUESTIONS.length ? 0 : next;
    const wasKeyboard = event && event.detail === 0;
    const animate = !reducedMotion() && !wasKeyboard;
    const swap = () => {
      deck.dataset.demoIndex = String(nextIndex);
      front.innerHTML = demoCardInner(nextIndex);
      deck.classList.remove("is-solved", "is-swapping");
      if (animate) {
        deck.classList.add("is-entering");
        window.setTimeout(() => deck.classList.remove("is-entering"), 240);
      }
      if (wasKeyboard) {
        const first = front.querySelector(".deck-opt");
        if (first) first.focus({ preventScroll: true });
      }
    };
    if (!animate) {
      swap();
      return;
    }
    deck.classList.remove("is-solved");
    deck.classList.add("is-swapping");
    window.setTimeout(swap, 140);
  }

  function submitSetup(form) {
    const fd = new FormData(form);
    const chapters = fd.getAll("chs").map(Number).filter((n) => CH_MAP.has(n));
    if (!chapters.length) {
      toast("至少选择一章，才能组卷。");
      return;
    }
    const types = fd.getAll("types");
    const source = fd.get("source") || "all";
    const scope = fd.get("scope") || "all";
    let count = Number(fd.get("count")) || 15;
    const exam = fd.get("mode") === "exam";
    const poolCount = filterPoolForSetup(chapters, { types: types, source: source, scope: scope }).length;
    count = Math.min(count, poolCount);
    const ids = customSessionIds(chapters, count, { types: types, source: source, scope: scope });
    if (!ids.length) {
      toast("当前筛选条件下没有可用题目。", "error");
      return;
    }
    const all = chapters.length === CHAPTERS.length && source === "all" && scope === "all";
    const sourceName = { homework: "学习通作业", slides: "课件原题", review: "复习 PPT" }[source];
    const title = sourceName
      ? sourceName + (exam ? "模拟卷" : "精练")
      : all
        ? (exam ? "全真模拟卷" : "八章混合练习")
        : (exam ? "定向自测卷 · " + ids.length + " 题" : "定向练习 · " + ids.length + " 题");
    closeModal();
    requestSession({
      ids: ids,
      mode: "custom",
      title: title,
      exam: exam,
      timedSec: exam ? Math.max(300, ids.length * 72) : 0
    });
  }

  function handleAction(action, el) {
    switch (action) {
      case "start-daily":
        closeMenu();
        startDaily();
        break;
      case "start-random-exam":
        closeMenu();
        startRandomExam();
        break;
      case "open-setup":
        openSetup();
        break;
      case "start-chapter":
        closeMenu();
        startChapter(el.dataset.ch);
        break;
      case "start-mistakes":
        closeMenu();
        startMistakes();
        break;
      case "resume-session":
        closeMenu();
        if (liveCurrent()) go("#/practice");
        break;
      case "header-start":
        if (liveCurrent()) go("#/practice");
        else openSetup();
        break;
      case "submit-answer":
        submitCurrent();
        break;
      case "next-question":
        nextQuestion();
        break;
      case "prev-question":
        prevQuestion();
        break;
      case "goto-question":
        gotoQuestion(Number(el.dataset.index));
        break;
      case "sort-pick": {
        const s = liveCurrent();
        if (!s) break;
        const q = currentQuestion(s);
        if (q.type !== "sort" || s.submitted[q.id]) break;
        let sel = normalizeSelection(s.selections[q.id], q);
        const index = Number(el.dataset.index);
        const at = sel.indexOf(index);
        if (at >= 0) sel.splice(at, 1);
        else sel.push(index);
        s.selections[q.id] = normalizeSelection(sel, q);
        syncOptionUi(q);
        saveState();
        break;
      }
      case "toggle-bookmark":
        toggleBookmark(el.dataset.qid);
        break;
      case "exit-practice":
        exitPractice();
        break;
      case "open-exam-confirm":
        openExamConfirm();
        break;
      case "close-modal":
        closeModal();
        break;
      case "confirm-pending":
        runPendingConfirm();
        break;
      case "view-question":
        openQuestionDetail(el.dataset.qid);
        break;
      case "detail-reveal":
        toggleDetailAnswer();
        break;
      case "practice-single": {
        const qid = el.dataset.qid;
        const from = el.dataset.return || (route === "mistakes" ? "#/mistakes" : "#/bank");
        closeModal();
        startSingle(qid, from);
        break;
      }
      case "remove-mistake": {
        const qid = el.dataset.qid;
        if (state.mistakes[qid]) {
          delete state.mistakes[qid];
          saveState();
          updateHeader();
          toast("已从错题本移出。");
          if (route === "mistakes") renderMistakes();
        }
        break;
      }
      case "retry-session-wrong":
        retryWrongOfCurrent();
        break;
      case "go-home":
        go("#/home");
        break;
      case "bank-reset":
        ui.bank = { search: "", ch: "all", type: "all", status: "all", page: 1 };
        renderBank();
        break;
      case "bank-review": {
        const set = Number(el.dataset.set);
        ui.bank = { search: "复习 PPT" + (set ? " " + set : ""), ch: "all", type: "all", status: "all", page: 1 };
        renderBank();
        scrollToTopInstant();
        break;
      }
      case "bank-slides": {
        const lecture = Number(el.dataset.lecture);
        ui.bank = { search: "课件原题" + (lecture ? " 第" + lecture + "讲" : ""), ch: "all", type: "all", status: "all", page: 1 };
        renderBank();
        scrollToTopInstant();
        break;
      }
      case "bank-homework":
        ui.bank = { search: el.dataset.set ? "练习" + el.dataset.set : "学习通", ch: "all", type: "all", status: "all", page: 1 };
        renderBank();
        scrollToTopInstant();
        break;
      case "bank-page":
        ui.bank.page = Number(el.dataset.page) || 1;
        updateBankList();
        break;
      case "mistake-filter-all":
        ui.mistakeFilter = "all";
        renderMistakes();
        break;
      case "open-settings":
        openSettings();
        break;
      case "export-data":
        exportData();
        break;
      case "import-data": {
        const fileInput = document.getElementById("import-file");
        if (fileInput) fileInput.click();
        break;
      }
      case "reset-data":
        resetAllData();
        break;
      case "open-lab-tool": {
        closeModal();
        closeMenu();
        const tool = el.dataset.tool || "cpu";
        go("#/lab?tool=" + encodeURIComponent(tool));
        break;
      }
      case "open-flashcards": {
        closeModal();
        closeMenu();
        const src = el.dataset.source || "smart";
        go("#/flashcards?source=" + encodeURIComponent(src));
        break;
      }
      case "open-scratchpad":
      case "toggle-scratchpad":
        if (window.KERNEL_LAB && window.KERNEL_LAB.toggleScratchpad) {
          window.KERNEL_LAB.toggleScratchpad();
          document.querySelectorAll('[data-action="toggle-scratchpad"]').forEach((b) => {
            b.classList.toggle("is-active", window.KERNEL_LAB.isScratchpadOpen());
          });
        }
        break;
      case "toggle-zen": {
        const nextZen = !body.classList.contains("is-zen");
        body.classList.toggle("is-zen", nextZen);
        if (window.KERNEL_FX && window.KERNEL_FX.sound) window.KERNEL_FX.sound.tick();
        if (route === "practice") renderPractice({ keepScroll: true, focus: false });
        toast(nextZen ? "已进入专注模式，按 F 或 Esc 退出。" : "已退出专注模式。");
        break;
      }
      case "kinetic-jump": {
        const jump = el.dataset.jump || "";
        if (jump.startsWith("lab:")) {
          go("#/lab?tool=" + encodeURIComponent(jump.slice(4)));
        } else if (jump.startsWith("ch:")) {
          ui.bank = { search: "", ch: jump.slice(3), type: "all", status: "all", page: 1 };
          go("#/bank");
        }
        break;
      }
      case "bank-practice-filtered": {
        const list = filteredBank();
        if (!list.length) return;
        const ids = list.slice(0, bankPracticeCount(list.length)).map((q) => q.id);
        requestSession({
          ids: ids,
          mode: "custom",
          title: (slideFilter() ? ui.bank.search.trim() : "题库筛选练习") + " · " + ids.length + " 题",
          exam: false
        });
        break;
      }
      default:
        break;
    }
  }

  function handleClick(e) {
    const demo = e.target.closest("[data-demo-answer]");
    if (demo) {
      demoAnswer(demo, e);
      return;
    }
    const demoNextButton = e.target.closest("[data-demo-next]");
    if (demoNextButton) {
      demoNext(e);
      return;
    }
    if (e.target.closest(".mobile-nav a")) closeMenu();
    const el = e.target.closest("[data-action]");
    if (!el) return;
    handleAction(el.dataset.action, el);
  }

  function handleOptionChange(input) {
    const s = liveCurrent();
    if (!s) return;
    const q = currentQuestion(s);
    if (s.submitted[q.id]) return;
    const checked = Array.from(app.querySelectorAll(".options input:checked")).map((i) => Number(i.value));
    s.selections[q.id] = normalizeSelection(checked, q);
    syncOptionUi(q);
    saveState();
  }

  function handleFillChange(input) {
    const s = liveCurrent();
    if (!s) return;
    const q = currentQuestion(s);
    if (q.type !== "fill" || s.submitted[q.id]) return;
    const values = Array.from(app.querySelectorAll(".fill-blank")).map((el) => el.value);
    s.selections[q.id] = normalizeSelection(values, q);
    syncOptionUi(q);
    saveState();
  }

  function handleInput(e) {
    const t = e.target;
    if (!t) return;
    if (t.matches && t.matches(".fill-blank")) handleFillChange(t);
    if (t.matches && t.matches(".note-textarea") && t.dataset.noteQid) {
      const qid = t.dataset.noteQid;
      const val = t.value.trim();
      if (!state.notes || typeof state.notes !== "object") state.notes = {};
      if (val) state.notes[qid] = t.value;
      else delete state.notes[qid];
      saveState();
    }
  }

  function handleChange(e) {
    const t = e.target;
    if (!t) return;
    if (t.id === "import-file") {
      handleImportFile(t);
      return;
    }
    if (t.name === "theme-choice" || t.name === "goal-choice" || t.name === "sound-choice") {
      applySettingsChange(t);
      return;
    }
    if (t.closest && t.closest("#setup-form")) {
      updateSetupPoolCounter();
      return;
    }
    if (t.matches && t.matches(".options input")) {
      handleOptionChange(t);
      return;
    }
    if (t.matches && t.matches(".fill-blank")) handleFillChange(t);
  }

  function handleSubmit(e) {
    if (e.target && e.target.id === "setup-form") {
      e.preventDefault();
      submitSetup(e.target);
    }
  }

  function handleKeydown(e) {
    const commandDialog = document.getElementById("command-dialog");
    if (commandDialog && commandDialog.open) return;
    if (modalOpen) {
      if (e.key === "Escape") {
        e.preventDefault();
        closeModal();
      } else if (e.key === "Tab") {
        const panel = modalRoot.querySelector(".modal-panel");
        if (panel) trapFocus(e, panel);
      }
      return;
    }
    if (mobileMenu.classList.contains("is-open")) {
      if (e.key === "Escape") {
        e.preventDefault();
        closeMenu();
      } else if (e.key === "Tab") {
        trapFocus(e, mobileMenu);
      }
      return;
    }
    const t = e.target;
    const editing = t && t.closest ? t.closest('input, textarea, select, [contenteditable="true"]') : null;
    if (route === "bank" && e.key === "/" && !editing && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const search = document.getElementById("bank-search");
      if (search) {
        e.preventDefault();
        search.focus();
        search.select();
      }
      return;
    }
    if (route === "practice" && e.key === "Enter" && t && t.matches && t.matches("input.fill-blank")) {
      const s = liveCurrent();
      if (s) {
        e.preventDefault();
        if (s.immediate && !s.submitted[currentQuestion(s).id]) submitCurrent();
        else nextQuestion();
      }
      return;
    }
    const hardControl = t && t.closest ? t.closest('button, a, select, textarea, input:not([type="radio"]):not([type="checkbox"]), [contenteditable="true"]') : null;
    if (e.key === "Escape") {
      if (window.KERNEL_LAB && window.KERNEL_LAB.isScratchpadOpen && window.KERNEL_LAB.isScratchpadOpen()) {
        e.preventDefault();
        window.KERNEL_LAB.toggleScratchpad(false);
        return;
      }
      if (body.classList.contains("is-zen")) {
        e.preventDefault();
        body.classList.remove("is-zen");
        if (route === "practice") renderPractice({ keepScroll: true, focus: false });
        return;
      }
    }
    if (hardControl) return;
    if (route === "flashcards" && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (window.KERNEL_CARDS && window.KERNEL_CARDS.handleKeydown(e)) return;
    }
    if (route !== "practice") return;
    const s = liveCurrent();
    if (!s) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const q = currentQuestion(s);
    if (e.key === "s" || e.key === "S") {
      e.preventDefault();
      handleAction("toggle-scratchpad");
      return;
    }
    if (e.key === "f" || e.key === "F") {
      e.preventDefault();
      handleAction("toggle-zen");
      return;
    }
    if (t && t.matches && t.matches('input[type="radio"]') && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) {
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      if (s.immediate && !s.submitted[q.id]) submitCurrent();
      else nextQuestion();
      return;
    }
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      prevQuestion();
      return;
    }
    if (e.key === "ArrowRight") {
      e.preventDefault();
      nextQuestion();
      return;
    }
    if (e.key === "b" || e.key === "B") {
      e.preventDefault();
      toggleBookmark(q.id);
      return;
    }
    let n = -1;
    if (/^[1-9]$/.test(e.key)) n = Number(e.key) - 1;
    else {
      const upper = e.key.toUpperCase();
      if (upper.length === 1 && upper >= "A" && upper <= "F") n = upper.charCodeAt(0) - 65;
    }
    if (n >= 0) {
      e.preventDefault();
      chooseOptionByNumber(n);
    }
  }

  /* ========================================================================
     Mobile menu
     ======================================================================== */
  let menuLastFocus = null;

  function openMenu() {
    if (modalOpen) return;
    menuLastFocus = document.activeElement;
    mobileMenu.classList.add("is-open");
    mobileMenu.setAttribute("aria-hidden", "false");
    menuToggle.setAttribute("aria-expanded", "true");
    menuToggle.setAttribute("aria-label", "关闭导航菜单");
    body.classList.add("menu-open");
    mainEl.inert = true;
    siteFooter.inert = true;
    setTimeout(() => {
      const close = document.getElementById("menu-close");
      if (close) close.focus({ preventScroll: true });
    }, 80);
  }

  function closeMenu() {
    if (!mobileMenu.classList.contains("is-open")) return;
    mobileMenu.classList.remove("is-open");
    mobileMenu.setAttribute("aria-hidden", "true");
    menuToggle.setAttribute("aria-expanded", "false");
    menuToggle.setAttribute("aria-label", "打开导航菜单");
    body.classList.remove("menu-open");
    mainEl.inert = false;
    siteFooter.inert = false;
    if (menuLastFocus && document.contains(menuLastFocus)) menuLastFocus.focus({ preventScroll: true });
    menuLastFocus = null;
  }

  function setupCommandPalette() {
    const dialog = document.getElementById("command-dialog");
    if (!dialog || typeof dialog.showModal !== "function") return;
    const input = document.getElementById("command-input");
    const results = document.getElementById("command-results");
    const status = document.getElementById("command-status");
    const closeButton = document.getElementById("command-close");
    const trigger = document.getElementById("command-open");
    const keyHint = document.getElementById("cmd-open-key");
    if (!input || !results || !status || !closeButton) return;
    const isMac = /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent || "");
    const keyLabel = isMac ? "⌘K" : "Ctrl K";
    if (keyHint) keyHint.textContent = keyLabel;
    if (trigger) trigger.title = "命令面板 · " + keyLabel;
    input.placeholder = "搜索命令或 " + RAW.length + " 道题…";
    input.setAttribute("aria-expanded", "false");

    let items = [];
    let activeIndex = -1;
    let pendingAction = null;

    const commandItems = () => {
      const themeLabel = state.theme === "dark" ? "切换到浅色模式" : "切换到深色模式";
      return [
        { kind: "命令", icon: "target", title: "开始今日练习", sub: "按到期复习与错题生成 15 题", keys: "daily today practice 今日 练习", run: startDaily },
        { kind: "命令", icon: "cpu", title: "打开内核实验室", sub: "CPU 调度 / 页面置换 / 银行家 / 磁盘寻道实时模拟", keys: "lab simulator cpu page banker disk 实验 模拟 甘特 belady 银行家 磁盘", run: () => go("#/lab") },
        { kind: "命令", icon: "layers", title: "开始 3D 记忆闪卡", sub: "空间翻面 + 左右拖拽手势速刷", keys: "flashcard card deck 闪卡 翻卡 记忆", run: () => go("#/flashcards") },
        { kind: "命令", icon: "edit", title: "打开演算纸与位换算器", sub: "支持幂次、KB/MB/GB 算式、进制与 OS 公式速查", keys: "scratchpad calc math bit 演算 计算器 进制 公式", run: () => { if (window.KERNEL_LAB) window.KERNEL_LAB.toggleScratchpad(true); } },
        { kind: "命令", icon: "trophy", title: "随机模拟卷", sub: "20 题 · 24 分钟 · 交卷后统一批改", keys: "random exam 模拟 考试", run: startRandomExam },
        { kind: "命令", icon: "sliders", title: "自定义组卷", sub: "选择章节、题型、来源、范围与模式", keys: "setup custom 组卷 章节", run: openSetup },
        { kind: "命令", icon: "search", title: "打开题库", sub: "搜索 / 筛选 " + RAW.length + " 道题", keys: "bank question 题库 搜索", run: () => go("#/bank") },
        { kind: "命令", icon: "alert", title: "打开错题本", sub: "集中重做做错的题", keys: "mistake wrong 错题", run: () => go("#/mistakes") },
        { kind: "命令", icon: "chart", title: "查看学情与 " + RAW.length + " 题内存位图", sub: "八章雷达图、掌握位图与 14 天轨迹", keys: "stats progress radar bitmap 学情 雷达 位图", run: () => go("#/stats") },
        { kind: "命令", icon: state.settings.sound ? "volume-on" : "volume-off", title: state.settings.sound ? "关闭交互音效" : "开启触感交互音效", sub: "Web Audio 机械轻触与连击升调反馈", keys: "sound audio mute 音效 声音 静音", run: () => { state.settings.sound = !state.settings.sound; if (window.KERNEL_FX && window.KERNEL_FX.sound) { window.KERNEL_FX.sound.setEnabled(state.settings.sound); if (state.settings.sound) window.KERNEL_FX.sound.tick(); } saveState(); toast(state.settings.sound ? "已开启触感交互音效。" : "已关闭交互音效。"); } },
        { kind: "命令", icon: state.theme === "dark" ? "sun" : "moon", title: themeLabel, sub: "当前主题：" + (state.theme === "dark" ? "深色" : "浅色"), keys: "theme dark light 主题 深色 浅色", run: () => { state.theme = state.theme === "dark" ? "light" : "dark"; applyTheme(); saveState(); toast(state.theme === "dark" ? "已切换到深色模式。" : "已切换到浅色模式。"); } },
        { kind: "命令", icon: "spark", title: "重播 Cold Boot", sub: "清除今日标记，回到首页重新开机", keys: "boot replay 重播 开机 开场", run: () => { try { localStorage.removeItem("kernel-os-boot-day"); } catch (e) {} if (location.hash && location.hash !== "#/home") location.hash = "#/home"; window.setTimeout(() => location.reload(), 90); } },
        { kind: "命令", icon: "sliders", title: "设置与数据", sub: "每日目标、导出、导入与清空", keys: "settings export import 设置 导出 导入", run: openSettings }
      ];
    };

    const questionItems = (query) => {
      if (!query) return [];
      const hits = [];
      for (const q of RAW) {
        const hay = [q.q, q.exp, q.topic, q.src, q.ppt || "", q.id, (q.opts || []).join(" "), (q.blanks || []).flat().join(" ")].join(" ").toLowerCase();
        if (!hay.includes(query)) continue;
        const chapter = CH_MAP.get(q.ch);
        hits.push({
          kind: "题目",
          icon: "bookmark",
          title: q.q,
          sub: "第 " + q.ch + " 章 · " + (TYPE_NAME[q.type] || "题目") + " · " + q.topic + (chapter ? " · " + chapter.short : ""),
          qid: q.id
        });
        if (hits.length >= 7) break;
      }
      return hits;
    };

    const buildItems = (query) => {
      const needle = query.trim().toLowerCase();
      const commands = commandItems().filter((item) => !needle || (item.title + " " + item.sub + " " + item.keys).toLowerCase().includes(needle));
      if (!needle) return commands;
      return commands.concat(questionItems(needle)).slice(0, 14);
    };

    const setActive = (index) => {
      if (!items.length) return;
      activeIndex = (index + items.length) % items.length;
      Array.from(results.children).forEach((el, i) => {
        const on = i === activeIndex;
        el.classList.toggle("is-active", on);
        el.setAttribute("aria-selected", on ? "true" : "false");
      });
      input.setAttribute("aria-activedescendant", "cmd-opt-" + activeIndex);
      const active = results.children[activeIndex];
      if (active) active.scrollIntoView({ block: "nearest" });
    };

    const render = (query) => {
      items = buildItems(query);
      activeIndex = items.length ? 0 : -1;
      results.innerHTML = items.length
        ? items.map((item, i) =>
            '<div class="cmd-item" id="cmd-opt-' + i + '" role="option" aria-selected="false" data-cmd-index="' + i + '">' +
              '<span class="cmd-item-icon">' + icon(item.icon) + '</span>' +
              '<span class="cmd-item-copy"><strong>' + esc(item.title) + '</strong><small>' + esc(item.sub) + '</small></span>' +
              '<span class="cmd-kind">' + esc(item.kind) + '</span>' +
            '</div>'
          ).join("")
        : '<div class="cmd-empty">没有匹配的命令或题目。<br>换个关键词，或先选择「打开题库」。</div>';
      status.textContent = items.length
        ? (query.trim() ? items.length + " 条结果" : "常用命令 · " + RAW.length + " 道题可搜索")
        : "没有匹配结果";
      input.setAttribute("aria-activedescendant", activeIndex >= 0 ? "cmd-opt-" + activeIndex : "");
      if (activeIndex >= 0) {
        const first = results.children[activeIndex];
        first.classList.add("is-active");
        first.setAttribute("aria-selected", "true");
      }
    };

    const execute = (item) => {
      if (!item) return;
      pendingAction = item.run || (item.qid ? () => openQuestionDetail(item.qid) : null);
      closeCommand();
    };

    const openCommand = () => {
      if (dialog.open || modalOpen) return;
      if (mobileMenu.classList.contains("is-open")) closeMenu();
      input.value = "";
      render("");
      dialog.showModal();
      body.classList.add("command-open");
      input.setAttribute("aria-expanded", "true");
      if (trigger) trigger.setAttribute("aria-expanded", "true");
      input.focus({ preventScroll: true });
    };

    const closeCommand = () => {
      if (dialog.open) dialog.close();
    };

    input.addEventListener("input", () => render(input.value));
    results.addEventListener("click", (event) => {
      const item = event.target.closest(".cmd-item");
      if (!item) return;
      execute(items[Number(item.dataset.cmdIndex)]);
    });
    results.addEventListener("pointermove", (event) => {
      const item = event.target.closest(".cmd-item");
      if (!item) return;
      const index = Number(item.dataset.cmdIndex);
      if (index !== activeIndex) setActive(index);
    });
    closeButton.addEventListener("click", closeCommand);
    if (trigger) trigger.addEventListener("click", openCommand);

    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) closeCommand();
    });
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      closeCommand();
    });
    dialog.addEventListener("close", () => {
      body.classList.remove("command-open");
      input.setAttribute("aria-expanded", "false");
      if (trigger) trigger.setAttribute("aria-expanded", "false");
      const action = pendingAction;
      pendingAction = null;
      if (action) window.setTimeout(action, 0);
    });
    dialog.addEventListener("keydown", (event) => {
      if (event.isComposing) return;
      const key = event.key;
      const inInput = event.target === input;
      if ((event.metaKey || event.ctrlKey) && key.toLowerCase() === "k") {
        event.preventDefault();
        closeCommand();
        event.stopPropagation();
        return;
      }
      if (key === "Escape") {
        event.preventDefault();
        closeCommand();
        event.stopPropagation();
        return;
      }
      if (inInput && (key === "ArrowDown" || key === "ArrowUp")) {
        event.preventDefault();
        setActive(activeIndex + (key === "ArrowDown" ? 1 : -1));
        event.stopPropagation();
        return;
      }
      if (inInput && key === "Enter") {
        event.preventDefault();
        if (items[activeIndex]) execute(items[activeIndex]);
        event.stopPropagation();
        return;
      }
      event.stopPropagation();
    });
    window.addEventListener("keydown", (event) => {
      if (event.isComposing || modalOpen) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        if (dialog.open) return;
        event.preventDefault();
        openCommand();
      }
    });
    window.addEventListener("hashchange", () => {
      if (dialog.open) closeCommand();
    });
  }

  /* ========================================================================
     Boot
     ======================================================================== */
  function init() {
    applyTheme();
    if (window.KERNEL_FX && window.KERNEL_FX.sound) {
      window.KERNEL_FX.sound.setEnabled(!!state.settings.sound);
    }
    if (window.KERNEL_CARDS && window.KERNEL_CARDS.init) {
      window.KERNEL_CARDS.init({
        getAllQuestions: () => RAW,
        getChapters: () => CHAPTERS,
        getState: () => state,
        toggleBookmark: toggleBookmark,
        recordFlashcard: (q, rating) => {
          const now = Date.now();
          const prev = state.srs[q.id] || { level: 0, seen: 0, correct: 0, wrong: 0, due: 0, last: 0 };
          const ok = rating !== "again";
          const nextLevel = rating === "known"
            ? Math.min(5, (prev.level || 0) + 1)
            : rating === "hard"
              ? Math.max(1, prev.level || 1)
              : 0;
          state.srs[q.id] = {
            level: nextLevel,
            due: now + INTERVALS[nextLevel] * DAY,
            last: now,
            seen: (prev.seen || 0) + 1,
            correct: (prev.correct || 0) + (ok ? 1 : 0),
            wrong: (prev.wrong || 0) + (ok ? 0 : 1)
          };
          state.attempts.push({ qid: q.id, ok: ok, ts: now, ch: q.ch, type: q.type, topic: q.topic });
          const dk = dateKey(now);
          const day = state.daily[dk] || (state.daily[dk] = { total: 0, correct: 0, seconds: 0 });
          day.total += 1;
          if (ok) day.correct += 1;
          if (rating === "known") delete state.mistakes[q.id];
          else if (rating === "again") {
            state.mistakes[q.id] = { wrong: [], ts: now, count: ((state.mistakes[q.id] || {}).count || 0) + 1 };
          }
          updateHeader();
          saveState();
        }
      });
    }
    updateHeader();
    tickTimer();
    startTimer();
    setupCommandPalette();

    const soundToggle = document.getElementById("sound-toggle");
    if (soundToggle) {
      soundToggle.addEventListener("click", () => {
        state.settings.sound = !state.settings.sound;
        if (window.KERNEL_FX && window.KERNEL_FX.sound) {
          window.KERNEL_FX.sound.setEnabled(state.settings.sound);
          if (state.settings.sound) window.KERNEL_FX.sound.tick();
        }
        saveState();
        toast(state.settings.sound ? "已开启触感交互音效。" : "已静音。");
      });
    }

    document.addEventListener("click", handleClick);
    document.addEventListener("change", handleChange);
    document.addEventListener("input", handleInput);
    document.addEventListener("submit", handleSubmit);
    document.addEventListener("keydown", handleKeydown);
    modalRoot.addEventListener("click", (e) => {
      if (e.target === modalRoot) closeModal();
    });

    menuToggle.addEventListener("click", openMenu);
    const menuClose = document.getElementById("menu-close");
    if (menuClose) menuClose.addEventListener("click", closeMenu);
    const mobileStart = document.getElementById("mobile-start");
    if (mobileStart) {
      mobileStart.addEventListener("click", () => {
        closeMenu();
        startDaily();
      });
    }
    const mobileSettings = document.getElementById("mobile-settings");
    if (mobileSettings) {
      mobileSettings.addEventListener("click", () => {
        closeMenu();
        openSettings();
      });
    }
    const themeToggle = document.getElementById("theme-toggle");
    if (themeToggle) {
      themeToggle.addEventListener("click", (event) => {
        const nextTheme = state.theme === "dark" ? "light" : "dark";
        revealTheme(() => {
          state.theme = nextTheme;
          applyTheme();
          saveState();
          toast(state.theme === "dark" ? "已切换到深色模式。" : "已切换到浅色模式。");
        }, event);
      });
    }
    const settingsOpen = document.getElementById("settings-open");
    if (settingsOpen) settingsOpen.addEventListener("click", openSettings);
    const footerSettings = document.getElementById("footer-settings");
    if (footerSettings) footerSettings.addEventListener("click", openSettings);
    const headerStart = document.getElementById("header-start");
    if (headerStart) {
      headerStart.addEventListener("click", () => {
        if (liveCurrent()) go("#/practice");
        else openSetup();
      });
    }

    window.addEventListener("hashchange", () => {
      if (mobileMenu.classList.contains("is-open")) closeMenu();
      renderRoute({ focus: true });
    });
    window.addEventListener("scroll", () => {
      siteHeader.classList.toggle("is-scrolled", window.scrollY > 8);
      updatePageProgress();
      updateHeroParallax();
      const lensHero = app.querySelector(".hero");
      if (lensHero && lensHero.classList.contains("has-lens")) lensHero.classList.remove("has-lens");
    }, { passive: true });
    window.addEventListener("resize", () => {
      if (window.innerWidth > 1120) closeMenu();
      updatePageProgress();
      updateHeroParallax();
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        if (route === "practice" && liveCurrent()) {
          pauseCurrent();
          saveState();
        }
      } else if (route === "practice" && liveCurrent()) {
        resumeCurrent();
        tickTimer();
      }
    });
    window.addEventListener("pagehide", () => {
      pauseCurrent();
      saveState();
    });

    renderRoute({ focus: false, quiet: true });
  }

  init();
})();
