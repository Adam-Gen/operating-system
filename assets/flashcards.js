(function () {
  "use strict";

  /* ==========================================================================
     KERNEL/OS — 3D Perspective-Flip & Physical Swipe Flashcards (#/flashcards)
     ========================================================================== */

  const LETTERS = ["A", "B", "C", "D", "E", "F", "G", "H"];
  const TYPE_NAME = { single: "单选", multi: "多选", judge: "判断", fill: "填空", sort: "排序" };
  const DIFF_NAME = { 1: "基础", 2: "进阶", 3: "挑战" };

  let hostApi = null;
  const deck = {
    source: "smart", // smart | mistakes | bookmarks | homework | ch:1..8
    cards: [],
    index: 0,
    flipped: false,
    known: 0,
    again: 0,
    done: false
  };

  function esc(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function icon(name, cls) {
    return '<svg class="' + (cls || "") + '" aria-hidden="true"><use href="#i-' + name + '"></use></svg>';
  }

  function fxSound(fn, arg) {
    if (window.KERNEL_FX && window.KERNEL_FX.sound && typeof window.KERNEL_FX.sound[fn] === "function") {
      window.KERNEL_FX.sound[fn](arg);
    }
  }

  function reducedMotion() {
    return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  function answerSummary(q) {
    if (q.type === "fill") {
      return q.blanks.map((b, i) => (q.blanks.length > 1 ? (i + 1) + ". " : "") + (b[0] || "")).join("；");
    }
    if (q.type === "sort") {
      return q.a.map((idx, pos) => (pos + 1) + ") " + (q.opts[idx] || "")).join(" → ");
    }
    if (q.type === "judge") {
      return q.opts[q.a[0]] || "";
    }
    return q.a.map((idx) => LETTERS[idx] + ". " + (q.opts[idx] || "")).join("；");
  }

  function buildDeck(source) {
    if (!hostApi) return;
    deck.source = source || deck.source || "smart";
    const all = hostApi.getAllQuestions();
    const st = hostApi.getState();
    const now = Date.now();
    let pool = [];

    if (deck.source === "mistakes") {
      pool = all.filter((q) => st.mistakes && st.mistakes[q.id]);
    } else if (deck.source === "bookmarks") {
      pool = all.filter((q) => (st.bookmarks || []).includes(q.id));
    } else if (deck.source === "homework") {
      pool = all.filter((q) => q.suite === "homework");
    } else if (deck.source.startsWith("ch:")) {
      const chId = Number(deck.source.slice(3));
      pool = all.filter((q) => q.ch === chId);
    } else {
      // Smart priority: mistakes -> due -> unseen -> learning -> random
      const due = [];
      const wrong = [];
      const fresh = [];
      const rest = [];
      all.forEach((q) => {
        const s = st.srs[q.id];
        if (st.mistakes[q.id]) wrong.push(q);
        else if (s && Number(s.due || 0) <= now) due.push(q);
        else if (!s) fresh.push(q);
        else rest.push(q);
      });
      pool = wrong.concat(due, fresh, rest);
    }

    // Light deterministic-ish shuffle inside slices except strict mistake priority
    if (deck.source !== "smart") {
      pool = pool.slice().sort(() => Math.random() - 0.5);
    } else {
      const head = pool.slice(0, 12);
      const tail = pool.slice(12, 40).sort(() => Math.random() - 0.5);
      pool = head.concat(tail);
    }

    deck.cards = pool.slice(0, 20);
    deck.index = 0;
    deck.flipped = false;
    deck.known = 0;
    deck.again = 0;
    deck.done = deck.cards.length === 0;
  }

  function renderView() {
    if (!hostApi) return "";
    if (!deck.cards.length && !deck.done) buildDeck(deck.source);
    const chapters = hostApi.getChapters();
    const st = hostApi.getState();
    const mistakeN = Object.keys(st.mistakes || {}).length;
    const bookN = (st.bookmarks || []).length;

    const filterBtns = [
      { id: "smart", label: "智能复习" },
      { id: "mistakes", label: "错题 " + mistakeN },
      { id: "bookmarks", label: "收藏 " + bookN },
      { id: "homework", label: "学习通作业" }
    ];

    const chapterOptions = chapters.map((c) =>
      '<option value="ch:' + c.id + '"' + (deck.source === "ch:" + c.id ? " selected" : "") + '>第 ' + c.id + ' 章 · ' + esc(c.short) + '</option>'
    ).join("");

    let stageHtml = "";
    if (!deck.cards.length) {
      stageHtml = '<div class="empty-state">' +
        '<span class="empty-mark">' + icon("layers") + '</span>' +
        '<h2>当前卡组没有题目</h2>' +
        '<p>切换到「智能复习」或任意章节，即可立刻开始 3D 闪卡记忆。</p>' +
        '<button class="btn btn-primary" type="button" data-fc-act="source" data-val="smart">切换智能复习卡组' + icon("arrow-right") + '</button>' +
      '</div>';
    } else if (deck.done) {
      const total = Math.max(1, deck.known + deck.again);
      const rate = Math.round((deck.known / total) * 100);
      stageHtml = '<div class="fc-complete">' +
        '<span class="empty-mark">' + icon("spark") + '</span>' +
        '<p class="eyebrow"><span class="dot"></span>DECK COMPLETE</p>' +
        '<h2>本组闪卡记忆完成。</h2>' +
        '<p>共复习 <strong>' + (deck.known + deck.again) + '</strong> 次，牢记 <strong>' + deck.known + '</strong> 张，重看 <strong>' + deck.again + '</strong> 张，掌握率 <strong>' + rate + '%</strong>。所有进度已同步到间隔复习队列。</p>' +
        '<div class="hero-actions" style="justify-content:center">' +
          '<button class="btn btn-primary" type="button" data-fc-act="rebuild">再来一组新闪卡' + icon("rotate") + '</button>' +
          '<button class="btn btn-outline" type="button" data-action="start-daily">转入正式刷题</button>' +
        '</div>' +
      '</div>';
    } else {
      const q = deck.cards[deck.index];
      const ch = chapters.find((c) => c.id === q.ch);
      const bookmarked = (st.bookmarks || []).includes(q.id);
      const note = (st.notes && st.notes[q.id]) || "";
      const labMatch = window.KERNEL_LAB && window.KERNEL_LAB.matchLabTool ? window.KERNEL_LAB.matchLabTool(q) : null;
      const pct = deck.cards.length ? ((deck.index) / deck.cards.length) * 100 : 0;

      const peekOpts = (q.type === "single" || q.type === "multi" || q.type === "judge")
        ? '<ul class="fc-peek-opts">' + q.opts.map((o, i) => '<li><b>' + LETTERS[i] + '</b><span>' + esc(o) + '</span></li>').join("") + '</ul>'
        : (q.type === "sort"
          ? '<ul class="fc-peek-opts">' + q.opts.map((o, i) => '<li><b>' + (i + 1) + '</b><span>' + esc(o) + '</span></li>').join("") + '</ul>'
          : '<p class="fc-fill-hint">填空题 · 共 ' + (q.blanks || []).length + ' 空，先在脑中作答后翻面核对。</p>');

      stageHtml =
        '<div class="fc-progress-row">' +
          '<span class="mono-label">CARD ' + String(deck.index + 1).padStart(2, "0") + ' / ' + String(deck.cards.length).padStart(2, "0") + '</span>' +
          '<div class="fc-bar"><i style="--p:' + (pct / 100).toFixed(4) + '"></i></div>' +
          '<span class="mono-label">牢记 ' + deck.known + ' · 重看 ' + deck.again + '</span>' +
        '</div>' +

        '<div class="fc-stage">' +
          '<div class="fc-stack-ghost g2" aria-hidden="true"></div>' +
          '<div class="fc-stack-ghost g1" aria-hidden="true"></div>' +
          '<div class="fc-card-shell ' + (deck.flipped ? "is-flipped" : "") + '" id="fc-card" tabindex="0" role="button" aria-label="点击或按空格翻转闪卡" aria-pressed="' + (deck.flipped ? "true" : "false") + '">' +
            '<span class="fc-stamp is-known" aria-hidden="true">牢记 · KNOWN</span>' +
            '<span class="fc-stamp is-again" aria-hidden="true">重看 · AGAIN</span>' +
            '<div class="fc-inner">' +
              '<section class="fc-face fc-front">' +
                '<div class="fc-face-top">' +
                  '<div class="fc-tags">' +
                    '<span class="tag accent">第 ' + q.ch + ' 章 · ' + esc(ch ? ch.short : "") + '</span>' +
                    '<span class="tag">' + (TYPE_NAME[q.type] || "单选") + '</span>' +
                    '<span class="tag">' + (DIFF_NAME[q.diff] || "基础") + '</span>' +
                    '<span class="tag">' + esc(q.topic) + '</span>' +
                  '</div>' +
                  '<button class="icon-btn bookmark-btn ' + (bookmarked ? "is-active" : "") + '" type="button" data-action="toggle-bookmark" data-qid="' + esc(q.id) + '" aria-label="收藏这道题">' + icon("bookmark") + '</button>' +
                '</div>' +
                '<div class="fc-front-body">' +
                  '<h2 class="fc-question">' + esc(q.q) + '</h2>' +
                  peekOpts +
                '</div>' +
                '<div class="fc-face-foot">' +
                  '<span>点击卡片或按 <kbd>Space</kbd> 翻转看答案</span>' +
                  '<span class="mono-label">向右拖牢记 / 向左拖重看</span>' +
                '</div>' +
              '</section>' +

              '<section class="fc-face fc-back">' +
                '<div class="fc-face-top">' +
                  '<span class="tag accent">参考答案与解析</span>' +
                  '<span class="mono-label">' + esc(q.src) + '</span>' +
                '</div>' +
                '<div class="fc-back-body">' +
                  '<div class="fc-ans-banner"><strong>' + esc(answerSummary(q)) + '</strong></div>' +
                  '<p class="fc-exp">' + esc(q.exp) + '</p>' +
                  (q.ppt ? '<p class="fc-ppt">' + icon("layers") + '<span>PPT 知识点出处 · ' + esc(q.ppt) + '</span></p>' : '') +
                  (note ? '<div class="fc-note-box"><span class="mono-label">我的笔记</span><p>' + esc(note) + '</p></div>' : '') +
                  (labMatch ? '<button class="fc-lab-link" type="button" data-action="open-lab-tool" data-tool="' + labMatch.tool + '">' + icon("spark") + '<span>' + labMatch.label + '</span>' + icon("arrow-right") + '</button>' : '') +
                '</div>' +
                '<div class="fc-face-foot">' +
                  '<span>按 <kbd>1</kbd> 忘了 · <kbd>2</kbd> 模糊 · <kbd>3</kbd> 牢记</span>' +
                  '<button class="text-link" type="button" data-action="view-question" data-qid="' + esc(q.id) + '">完整详情 ' + icon("arrow-up-right") + '</button>' +
                '</div>' +
              '</section>' +
            '</div>' +
          '</div>' +
        '</div>' +

        '<div class="fc-controls">' +
          '<button class="fc-rate-btn is-again" type="button" data-fc-act="rate" data-val="again">' +
            '<kbd>1</kbd><div><strong>忘了 / 重看</strong><small>本轮稍后再次出现</small></div>' +
          '</button>' +
          '<button class="fc-rate-btn is-flip" type="button" data-fc-act="flip">' +
            '<kbd>Space</kbd><div><strong>' + (deck.flipped ? "翻回题面" : "翻转看答案") + '</strong><small>3D 空间翻面</small></div>' +
          '</button>' +
          '<button class="fc-rate-btn is-hard" type="button" data-fc-act="rate" data-val="hard">' +
            '<kbd>2</kbd><div><strong>有点模糊</strong><small>1 天后安排复习</small></div>' +
          '</button>' +
          '<button class="fc-rate-btn is-known" type="button" data-fc-act="rate" data-val="known">' +
            '<kbd>3</kbd><div><strong>彻底牢记</strong><small>升级掌握并推进队列</small></div>' +
          '</button>' +
        '</div>';
    }

    return '<div class="view page-view fc-view">' +
      '<div class="page-head">' +
        '<div>' +
          '<p class="eyebrow"><span class="dot"></span>3D FLASHCARDS / 空间记忆闪卡</p>' +
          '<h1>翻转、拖拽，<br class="mobile-break">把考点<em>钉进脑海</em>。</h1>' +
          '<p>直接同步本机间隔复习进度。空格翻面，左右拖拽卡片或按 1 / 2 / 3 极速评级，适合考前高频速刷。</p>' +
        '</div>' +
        '<div class="page-head-aside"><button class="btn btn-soft btn-sm" type="button" data-fc-act="rebuild">' + icon("shuffle") + '换一批卡</button></div>' +
      '</div>' +

      '<div class="fc-toolbar">' +
        '<div class="fc-source-pills">' +
          filterBtns.map((b) => '<button class="lab-chip ' + (deck.source === b.id ? "is-accent" : "") + '" type="button" data-fc-act="source" data-val="' + b.id + '">' + b.label + '</button>').join("") +
        '</div>' +
        '<select id="fc-ch-select" class="fc-ch-select" aria-label="按章节选择闪卡">' +
          '<option value="">按章节专攻…</option>' + chapterOptions +
        '</select>' +
      '</div>' +

      '<div id="fc-root">' + stageHtml + '</div>' +
    '</div>';
  }

  function refreshView() {
    const app = document.getElementById("app");
    if (!app || !app.querySelector(".fc-view")) return;
    app.innerHTML = renderView();
    bindStageInteractions();
  }

  function toggleFlip() {
    if (deck.done || !deck.cards.length) return;
    deck.flipped = !deck.flipped;
    fxSound("flip");
    const card = document.getElementById("fc-card");
    if (card) {
      card.classList.toggle("is-flipped", deck.flipped);
      card.setAttribute("aria-pressed", deck.flipped ? "true" : "false");
    }
    const flipBtn = document.querySelector('[data-fc-act="flip"] strong');
    if (flipBtn) flipBtn.textContent = deck.flipped ? "翻回题面" : "翻转看答案";
  }

  function rateCard(kind, swipeDir) {
    if (deck.done || !deck.cards.length || !hostApi) return;
    const q = deck.cards[deck.index];
    if (!q) return;

    const commit = () => {
      if (kind === "again") {
        deck.again += 1;
        hostApi.recordFlashcard(q, "again");
        // Reinsert 3 cards later so user reinforces it immediately
        const insertAt = Math.min(deck.cards.length, deck.index + 4);
        deck.cards.splice(insertAt, 0, q);
        fxSound("wrong");
      } else if (kind === "hard") {
        deck.known += 1;
        hostApi.recordFlashcard(q, "hard");
        fxSound("tick");
      } else {
        deck.known += 1;
        hostApi.recordFlashcard(q, "known");
        fxSound("correct", Math.min(8, deck.known));
      }

      deck.index += 1;
      deck.flipped = false;
      if (deck.index >= deck.cards.length) {
        deck.done = true;
        fxSound("celebrate");
      }
      refreshView();
    };

    const card = document.getElementById("fc-card");
    if (card && !reducedMotion()) {
      const dir = swipeDir || (kind === "again" ? -1 : 1);
      card.style.transition = "transform 280ms cubic-bezier(0.22, 1, 0.36, 1), opacity 240ms ease";
      card.style.transform = "translate3d(" + (dir * 420) + "px, -24px, 0) rotate(" + (dir * 16) + "deg)";
      card.style.opacity = "0";
      setTimeout(commit, 220);
    } else {
      commit();
    }
  }

  function bindStageInteractions() {
    const sel = document.getElementById("fc-ch-select");
    if (sel) {
      sel.addEventListener("change", () => {
        if (sel.value) {
          buildDeck(sel.value);
          refreshView();
        }
      });
    }

    const card = document.getElementById("fc-card");
    if (!card) return;

    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let dx = 0;

    const stampKnown = card.querySelector(".fc-stamp.is-known");
    const stampAgain = card.querySelector(".fc-stamp.is-again");

    card.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button, a")) return;
      dragging = true;
      moved = false;
      startX = e.clientX;
      startY = e.clientY;
      dx = 0;
      card.style.transition = "none";
      if (card.setPointerCapture) {
        try { card.setPointerCapture(e.pointerId); } catch (err) {}
      }
    });

    card.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (Math.abs(dx) > 8 || Math.abs(dy) > 8) moved = true;
      if (!moved || reducedMotion()) return;
      const rot = dx * 0.045;
      card.style.transform = "translate3d(" + dx.toFixed(1) + "px, " + (dy * 0.16).toFixed(1) + "px, 0) rotate(" + rot.toFixed(2) + "deg)";
      const ratio = Math.min(1, Math.abs(dx) / 115);
      if (stampKnown) stampKnown.style.opacity = dx > 18 ? ratio.toFixed(2) : "0";
      if (stampAgain) stampAgain.style.opacity = dx < -18 ? ratio.toFixed(2) : "0";
    });

    const endDrag = () => {
      if (!dragging) return;
      dragging = false;
      if (stampKnown) stampKnown.style.opacity = "0";
      if (stampAgain) stampAgain.style.opacity = "0";
      if (!moved) {
        card.style.transform = "";
        card.style.transition = "";
        toggleFlip();
        return;
      }
      if (dx > 105) {
        rateCard("known", 1);
      } else if (dx < -105) {
        rateCard("again", -1);
      } else {
        card.style.transition = "transform 340ms cubic-bezier(0.22, 1, 0.36, 1)";
        card.style.transform = "";
      }
    };

    card.addEventListener("pointerup", endDrag);
    card.addEventListener("pointercancel", endDrag);
  }

  document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-fc-act]");
    if (!btn) return;
    const act = btn.dataset.fcAct;
    const val = btn.dataset.val;
    if (act === "flip") toggleFlip();
    else if (act === "rate") rateCard(val);
    else if (act === "source") {
      fxSound("tick");
      buildDeck(val);
      refreshView();
    } else if (act === "rebuild") {
      fxSound("flip");
      buildDeck(deck.source);
      refreshView();
    }
  });

  function handleKeydown(e) {
    if (!document.querySelector(".fc-view")) return false;
    if (deck.done || !deck.cards.length) return false;
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      toggleFlip();
      return true;
    }
    if (e.key === "1" || e.key === "ArrowLeft") {
      e.preventDefault();
      rateCard("again", -1);
      return true;
    }
    if (e.key === "2") {
      e.preventDefault();
      rateCard("hard", 1);
      return true;
    }
    if (e.key === "3" || e.key === "ArrowRight") {
      e.preventDefault();
      rateCard("known", 1);
      return true;
    }
    if (e.key === "b" || e.key === "B") {
      const q = deck.cards[deck.index];
      if (q && hostApi) {
        e.preventDefault();
        hostApi.toggleBookmark(q.id);
        return true;
      }
    }
    return false;
  }

  window.KERNEL_CARDS = {
    init: function (api) { hostApi = api; },
    render: function () {
      if (!deck.cards.length && !deck.done) buildDeck(deck.source);
      return renderView();
    },
    mount: bindStageInteractions,
    setSource: function (src) { buildDeck(src); },
    handleKeydown: handleKeydown
  };
})();
