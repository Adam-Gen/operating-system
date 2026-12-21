(function () {
  "use strict";

  /* ==========================================================================
     KERNEL/OS — Motion, Signal Bus Canvas, Fluid Nav Pill, Tactile Web Audio,
     Interactive 8-Axis Radar Chart & Kernel Memory Bitmap
     ========================================================================== */

  function esc(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function reducedMotion() {
    return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  function finePointer() {
    return !!(window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches);
  }

  /* --------------------------------------------------------------------------
     1. Procedural Web Audio Tactile Sound Engine (strictly opt-in)
     -------------------------------------------------------------------------- */
  let audioCtx = null;
  let soundEnabled = false;

  function ensureAudio() {
    if (!soundEnabled) return null;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtx) {
      try { audioCtx = new Ctx(); } catch (err) { return null; }
    }
    if (audioCtx.state === "suspended") {
      try { audioCtx.resume(); } catch (err) {}
    }
    return audioCtx;
  }

  const sound = {
    isEnabled: function () { return soundEnabled; },
    setEnabled: function (on) {
      soundEnabled = !!on;
      const btn = document.getElementById("sound-toggle");
      if (btn) {
        btn.classList.toggle("is-active", soundEnabled);
        btn.setAttribute("aria-pressed", soundEnabled ? "true" : "false");
        btn.setAttribute("aria-label", soundEnabled ? "关闭交互音效" : "开启交互音效");
        const use = document.getElementById("sound-icon");
        if (use) use.setAttribute("href", soundEnabled ? "#i-volume-on" : "#i-volume-off");
      }
    },
    tick: function () {
      const ctx = ensureAudio();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(190, now + 0.022);
      gain.gain.setValueAtTime(0.045, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.026);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.03);
    },
    flip: function () {
      const ctx = ensureAudio();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(280, now);
      osc.frequency.exponentialRampToValueAtTime(640, now + 0.065);
      gain.gain.setValueAtTime(0.035, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.08);
    },
    correct: function (combo) {
      const ctx = ensureAudio();
      if (!ctx) return;
      const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
      const step = Math.max(0, Math.min(scale.length - 1, (Number(combo) || 1) - 1));
      const f1 = scale[step];
      const f2 = f1 * 1.25;
      const now = ctx.currentTime;
      [f1, f2].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        const t0 = now + idx * 0.055;
        osc.frequency.setValueAtTime(freq, t0);
        gain.gain.setValueAtTime(0.001, t0);
        gain.gain.linearRampToValueAtTime(0.065, t0 + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.24);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + 0.26);
      });
    },
    wrong: function () {
      const ctx = ensureAudio();
      if (!ctx) return;
      const now = ctx.currentTime;
      [195, 155].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "triangle";
        const t0 = now + idx * 0.07;
        osc.frequency.setValueAtTime(freq, t0);
        gain.gain.setValueAtTime(0.055, t0);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.14);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + 0.15);
      });
    },
    celebrate: function () {
      const ctx = ensureAudio();
      if (!ctx) return;
      const now = ctx.currentTime;
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        const t0 = now + idx * 0.07;
        osc.frequency.setValueAtTime(freq, t0);
        gain.gain.setValueAtTime(0.001, t0);
        gain.gain.linearRampToValueAtTime(0.06, t0 + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.42);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + 0.45);
      });
    }
  };

  /* --------------------------------------------------------------------------
     2. Fluid Sliding Navigation Pill
     -------------------------------------------------------------------------- */
  let navResizeObserver = null;

  function syncNavPill(instant) {
    const nav = document.querySelector(".site-nav");
    if (!nav) return;
    let pill = nav.querySelector(".nav-pill");
    if (!pill) {
      pill = document.createElement("span");
      pill.className = "nav-pill";
      pill.setAttribute("aria-hidden", "true");
      nav.prepend(pill);
      if (typeof ResizeObserver !== "undefined" && !navResizeObserver) {
        navResizeObserver = new ResizeObserver(() => syncNavPill(true));
        navResizeObserver.observe(nav);
      }
    }
    const active = nav.querySelector(".nav-link.is-active");
    if (!active || active.offsetWidth === 0) {
      pill.style.opacity = "0";
      return;
    }
    if (instant || reducedMotion()) {
      pill.style.transition = "none";
    } else {
      pill.style.transition = "";
    }
    pill.style.opacity = "1";
    pill.style.width = active.offsetWidth + "px";
    pill.style.transform = "translate3d(" + active.offsetLeft + "px, 0, 0)";
    if (instant) {
      void pill.offsetWidth;
      pill.style.transition = "";
    }
  }

  /* --------------------------------------------------------------------------
     3. Interactive Hero Kernel Bus Signal Canvas (offscreen-paused, GPU-light)
     -------------------------------------------------------------------------- */
  let canvasCleanup = null;

  function mountHeroCanvas(hero) {
    if (canvasCleanup) {
      canvasCleanup();
      canvasCleanup = null;
    }
    if (!hero || reducedMotion()) return;
    const aura = hero.querySelector(".hero-aura");
    if (!aura) return;

    const canvas = document.createElement("canvas");
    canvas.className = "hero-bus-canvas";
    canvas.setAttribute("aria-hidden", "true");
    aura.prepend(canvas);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const PITCH = 48;
    let w = 0;
    let h = 0;
    let dpr = 1;
    let rafId = 0;
    let visible = true;
    let pointer = { x: -9999, y: -9999, active: false };
    let pulses = [];

    function spawnPulse() {
      const cols = Math.max(4, Math.floor(w / PITCH));
      const rows = Math.max(4, Math.floor(h / PITCH));
      const horiz = Math.random() > 0.42;
      const dir = Math.random() > 0.5 ? 1 : -1;
      const col = Math.floor(Math.random() * cols);
      const row = Math.floor(Math.random() * rows);
      return {
        x: col * PITCH,
        y: row * PITCH,
        vx: horiz ? dir * (1.2 + Math.random() * 1.1) : 0,
        vy: horiz ? 0 : dir * (1.2 + Math.random() * 1.1),
        life: 0,
        maxLife: 110 + Math.random() * 140,
        tone: Math.random() > 0.34 ? "lime" : "orange",
        trail: []
      };
    }

    function resize() {
      const rect = aura.getBoundingClientRect();
      w = Math.max(300, rect.width);
      h = Math.max(300, rect.height);
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = w + "px";
      canvas.style.height = h + "px";
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (!pulses.length) {
        for (let i = 0; i < 12; i++) pulses.push(spawnPulse());
      }
    }

    function draw() {
      rafId = 0;
      if (!visible || document.hidden) return;
      ctx.clearRect(0, 0, w, h);

      const dark = document.documentElement.dataset.theme === "dark";
      const lime = dark ? "rgba(201, 245, 63," : "rgba(130, 178, 12,";
      const orange = dark ? "rgba(255, 123, 85," : "rgba(255, 90, 47,";
      const gridDot = dark ? "rgba(241, 243, 236, 0.08)" : "rgba(17, 21, 18, 0.065)";

      // Subtle architectural crosshairs near pointer
      if (pointer.active) {
        const startC = Math.max(0, Math.floor((pointer.x - 190) / PITCH));
        const endC = Math.min(Math.ceil(w / PITCH), Math.ceil((pointer.x + 190) / PITCH));
        const startR = Math.max(0, Math.floor((pointer.y - 190) / PITCH));
        const endR = Math.min(Math.ceil(h / PITCH), Math.ceil((pointer.y + 190) / PITCH));
        for (let c = startC; c <= endC; c++) {
          for (let r = startR; r <= endR; r++) {
            const gx = c * PITCH;
            const gy = r * PITCH;
            const dist = Math.hypot(gx - pointer.x, gy - pointer.y);
            if (dist < 180) {
              const a = (1 - dist / 180) * (dark ? 0.55 : 0.42);
              ctx.strokeStyle = lime + a.toFixed(3) + ")";
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.moveTo(gx - 4, gy);
              ctx.lineTo(gx + 4, gy);
              ctx.moveTo(gx, gy - 4);
              ctx.lineTo(gx, gy + 4);
              ctx.stroke();
            }
          }
        }
      }

      // Update & draw Manhattan signal bus packets
      for (let i = 0; i < pulses.length; i++) {
        const p = pulses[i];
        p.x += p.vx;
        p.y += p.vy;
        p.life++;
        p.trail.push({ x: p.x, y: p.y });
        if (p.trail.length > 26) p.trail.shift();

        // Occasional clean 90-degree bus turn on grid intersections
        if (Math.abs(p.x % PITCH) < 1.4 && Math.abs(p.y % PITCH) < 1.4 && Math.random() < 0.08) {
          const speed = Math.hypot(p.vx, p.vy) || 1.5;
          const dir = Math.random() > 0.5 ? 1 : -1;
          if (p.vx !== 0) { p.vx = 0; p.vy = dir * speed; p.x = Math.round(p.x / PITCH) * PITCH; }
          else { p.vy = 0; p.vx = dir * speed; p.y = Math.round(p.y / PITCH) * PITCH; }
        }

        const fadeIn = Math.min(1, p.life / 24);
        const fadeOut = Math.min(1, (p.maxLife - p.life) / 28);
        const alpha = Math.max(0, Math.min(fadeIn, fadeOut)) * (dark ? 0.42 : 0.3);
        const col = p.tone === "lime" ? lime : orange;

        if (p.trail.length > 1) {
          ctx.beginPath();
          ctx.moveTo(p.trail[0].x, p.trail[0].y);
          for (let j = 1; j < p.trail.length; j++) ctx.lineTo(p.trail[j].x, p.trail[j].y);
          ctx.strokeStyle = col + (alpha * 0.85).toFixed(3) + ")";
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }

        // Signal packet head
        ctx.fillStyle = col + Math.min(0.85, alpha * 2.1).toFixed(3) + ")";
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2.3, 0, Math.PI * 2);
        ctx.fill();

        if (p.life >= p.maxLife || p.x < -40 || p.x > w + 40 || p.y < -40 || p.y > h + 40) {
          pulses[i] = spawnPulse();
        }
      }

      // Faint register nodes along top-right corner
      ctx.fillStyle = gridDot;
      for (let c = 1; c < w / PITCH; c += 3) {
        for (let r = 1; r < h / PITCH; r += 3) {
          ctx.fillRect(c * PITCH - 1, r * PITCH - 1, 2, 2);
        }
      }

      rafId = requestAnimationFrame(draw);
    }

    const startLoop = () => {
      if (!rafId && visible && !document.hidden) rafId = requestAnimationFrame(draw);
    };
    const stopLoop = () => {
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    };

    const onMove = (e) => {
      const rect = aura.getBoundingClientRect();
      pointer.x = e.clientX - rect.left;
      pointer.y = e.clientY - rect.top;
      pointer.active = true;
    };
    const onLeave = () => { pointer.active = false; };
    const onVis = () => { if (document.hidden) stopLoop(); else startLoop(); };

    let io = null;
    if ("IntersectionObserver" in window) {
      io = new IntersectionObserver((entries) => {
        visible = entries[0] ? entries[0].isIntersecting : true;
        if (visible) startLoop();
        else stopLoop();
      }, { threshold: 0.02 });
      io.observe(hero);
    }

    resize();
    window.addEventListener("resize", resize);
    hero.addEventListener("pointermove", onMove, { passive: true });
    hero.addEventListener("pointerleave", onLeave);
    document.addEventListener("visibilitychange", onVis);
    startLoop();

    canvasCleanup = () => {
      stopLoop();
      if (io) io.disconnect();
      window.removeEventListener("resize", resize);
      hero.removeEventListener("pointermove", onMove);
      hero.removeEventListener("pointerleave", onLeave);
      document.removeEventListener("visibilitychange", onVis);
      canvas.remove();
    };
  }

  /* --------------------------------------------------------------------------
     4. Specular Bento Card Spotlight (--mx, --my)
     -------------------------------------------------------------------------- */
  function setupSpotlights(root) {
    if (reducedMotion() || !finePointer()) return;
    const scope = root || document;
    const cards = scope.querySelectorAll(".stat-card, .panel-card, .feature-bento-card, .mistake-card, .lab-panel");
    cards.forEach((card) => {
      if (card.dataset.spotBound) return;
      card.dataset.spotBound = "1";
      card.classList.add("has-spot");
      let raf = 0;
      let x = 0;
      let y = 0;
      const paint = () => {
        raf = 0;
        card.style.setProperty("--mx", x.toFixed(1) + "px");
        card.style.setProperty("--my", y.toFixed(1) + "px");
      };
      card.addEventListener("pointermove", (e) => {
        const r = card.getBoundingClientRect();
        x = e.clientX - r.left;
        y = e.clientY - r.top;
        if (!raf) raf = requestAnimationFrame(paint);
      }, { passive: true });
    });
  }

  /* --------------------------------------------------------------------------
     5. Interactive 8-Axis SVG Kernel Radar Chart (for Stats)
     -------------------------------------------------------------------------- */
  function renderRadarCard(chapters, getChapterStats, byChapterAttempts) {
    const cx = 190;
    const cy = 175;
    const R = 114;
    const n = chapters.length;

    const pt = (idx, ratio) => {
      const ang = -Math.PI / 2 + (Math.PI * 2 * idx) / n;
      return [cx + Math.cos(ang) * R * ratio, cy + Math.sin(ang) * R * ratio];
    };

    // Concentric octagons
    const rings = [0.25, 0.5, 0.75, 1].map((r) => {
      const pts = chapters.map((_, i) => pt(i, r).map((v) => v.toFixed(1)).join(",")).join(" ");
      return '<polygon points="' + pts + '" class="radar-grid"></polygon>';
    }).join("");

    // Spokes
    const spokes = chapters.map((_, i) => {
      const [x, y] = pt(i, 1);
      return '<line x1="' + cx + '" y1="' + cy + '" x2="' + x.toFixed(1) + '" y2="' + y.toFixed(1) + '" class="radar-spoke"></line>';
    }).join("");

    const data = chapters.map((c) => {
      const st = getChapterStats(c.id);
      const agg = byChapterAttempts[c.id] || { total: 0, correct: 0 };
      const masterRatio = st.total ? st.mastered / st.total : 0;
      const accRatio = agg.total ? agg.correct / agg.total : 0;
      return {
        c: c,
        st: st,
        agg: agg,
        masterRatio: masterRatio,
        accRatio: accRatio,
        masterPct: Math.round(masterRatio * 100),
        accPct: agg.total ? Math.round(accRatio * 100) : null
      };
    });

    const masterPoly = data.map((d, i) => pt(i, Math.max(0.06, d.masterRatio)).map((v) => v.toFixed(1)).join(",")).join(" ");
    const accPoly = data.map((d, i) => pt(i, Math.max(0.06, d.accRatio)).map((v) => v.toFixed(1)).join(",")).join(" ");

    const nodes = data.map((d, i) => {
      const [mx, my] = pt(i, Math.max(0.06, d.masterRatio));
      const [lx, ly] = pt(i, 1.24);
      const anchor = Math.abs(lx - cx) < 12 ? "middle" : lx > cx ? "start" : "end";
      return '<g class="radar-node" data-radar-ch="' + d.c.id + '" data-radar-info="第 ' + d.c.id + ' 章 · ' + esc(d.c.name) + ' ｜ 已掌握 ' + d.st.mastered + '/' + d.st.total + ' (' + d.masterPct + '%) ｜ 正确率 ' + (d.accPct == null ? "暂无" : d.accPct + "%") + '">' +
        '<circle cx="' + mx.toFixed(1) + '" cy="' + my.toFixed(1) + '" r="5" class="radar-dot"></circle>' +
        '<text x="' + lx.toFixed(1) + '" y="' + (ly + 4).toFixed(1) + '" text-anchor="' + anchor + '" class="radar-label" data-action="start-chapter" data-ch="' + d.c.id + '">' + esc(d.c.short) + '</text>' +
      '</g>';
    }).join("");

    return '<div class="panel-card stats-col-5 radar-panel">' +
      '<div class="panel-head"><div><p class="eyebrow">KERNEL RADAR</p><h3>八章能力蛛网图</h3><p>点击任意章节顶点，直接开练薄弱章。</p></div></div>' +
      '<div class="radar-wrap">' +
        '<svg class="radar-svg" viewBox="0 0 380 350" role="img" aria-label="八章掌握度与正确率雷达图">' +
          rings + spokes +
          '<polygon points="' + accPoly + '" class="radar-poly-acc"></polygon>' +
          '<polygon points="' + masterPoly + '" class="radar-poly-master"></polygon>' +
          nodes +
        '</svg>' +
      '</div>' +
      '<div class="radar-legend">' +
        '<span><i class="rl-lime"></i>掌握度 %</span>' +
        '<span><i class="rl-orange"></i>历史正确率 %</span>' +
      '</div>' +
      '<div class="radar-hud" id="radar-hud">悬停顶点查看详情，点击章节名称直达精练。</div>' +
    '</div>';
  }

  /* --------------------------------------------------------------------------
     6. Kernel Memory Allocation Bitmap (for Stats)
     -------------------------------------------------------------------------- */
  function renderMemoryMapCard(allQuestions, chapters, state) {
    const byCh = new Map();
    chapters.forEach((c) => byCh.set(c.id, []));
    allQuestions.forEach((q) => {
      if (byCh.has(q.ch)) byCh.get(q.ch).push(q);
    });

    let globalAddr = 0;
    const blocks = chapters.map((c) => {
      const qs = byCh.get(c.id) || [];
      const cells = qs.map((q) => {
        const addr = "0x" + (globalAddr++).toString(16).toUpperCase().padStart(3, "0");
        const s = state.srs[q.id];
        let cls = "mem-cell";
        let stLabel = "未分配";
        if (state.mistakes[q.id]) { cls += " is-wrong"; stLabel = "错题告警"; }
        else if (s && (s.level || 0) >= 3) { cls += " is-mastered"; stLabel = "已掌握"; }
        else if (s) { cls += " is-learning"; stLabel = "学习中"; }
        const tip = addr + " · 第" + q.ch + "章 · " + q.topic + " [" + stLabel + "] " + q.q.slice(0, 38) + (q.q.length > 38 ? "…" : "");
        return '<button class="' + cls + '" type="button" data-action="view-question" data-qid="' + esc(q.id) + '" data-mem-tip="' + esc(tip) + '" aria-label="' + esc(tip) + '"></button>';
      }).join("");
      return '<div class="mem-group">' +
        '<div class="mem-group-head"><span class="mono-label">CH0' + c.id + ' · ' + esc(c.short) + '</span><span class="mono-label">' + qs.length + 'P</span></div>' +
        '<div class="mem-grid">' + cells + '</div>' +
      '</div>';
    }).join("");

    return '<div class="panel-card stats-col-12 mem-panel">' +
      '<div class="panel-head">' +
        '<div><p class="eyebrow">MEMORY BITMAP · 0x000 — 0x' + (globalAddr - 1).toString(16).toUpperCase().padStart(3, "0") + '</p><h3>' + globalAddr + ' 题内核页框掌握位图</h3><p>每格对应 1 道真题。点击任意色块直接查看题干、解析与笔记。</p></div>' +
        '<div class="mem-legend">' +
          '<span><i class="ml-unseen"></i>未作答</span>' +
          '<span><i class="ml-learn"></i>学习中</span>' +
          '<span><i class="ml-master"></i>已掌握</span>' +
          '<span><i class="ml-wrong"></i>错题</span>' +
        '</div>' +
      '</div>' +
      '<div class="mem-hud mono" id="mem-hud">0x000 · 移动指针预览任意题目，点击直接打开详情</div>' +
      '<div class="mem-chapters">' + blocks + '</div>' +
    '</div>';
  }

  /* --------------------------------------------------------------------------
     7. Animated KPI Number Rollers
     -------------------------------------------------------------------------- */
  function animateKpis(root) {
    if (reducedMotion()) return;
    const scope = root || document;
    scope.querySelectorAll("[data-count-to]").forEach((el) => {
      const target = Number(el.dataset.countTo);
      if (!Number.isFinite(target) || target <= 0) return;
      const suffix = el.dataset.countSuffix || "";
      const start = performance.now();
      const dur = 680;
      const step = (now) => {
        const p = Math.min(1, (now - start) / dur);
        const eased = 1 - Math.pow(1 - p, 3);
        el.textContent = Math.round(target * eased) + suffix;
        if (p < 1) requestAnimationFrame(step);
        else el.textContent = target + suffix;
      };
      requestAnimationFrame(step);
    });
  }

  /* --------------------------------------------------------------------------
     Delegated hover/focus listeners for Radar & Memory Bitmap HUD
     -------------------------------------------------------------------------- */
  document.addEventListener("pointerover", (e) => {
    const cell = e.target.closest("[data-mem-tip]");
    if (cell) {
      const hud = document.getElementById("mem-hud");
      if (hud) hud.textContent = cell.dataset.memTip;
      return;
    }
    const rNode = e.target.closest("[data-radar-info]");
    if (rNode) {
      const hud = document.getElementById("radar-hud");
      if (hud) hud.textContent = rNode.dataset.radarInfo;
    }
  });

  document.addEventListener("focusin", (e) => {
    const cell = e.target.closest && e.target.closest("[data-mem-tip]");
    if (cell) {
      const hud = document.getElementById("mem-hud");
      if (hud) hud.textContent = cell.dataset.memTip;
    }
  });

  window.KERNEL_FX = {
    sound: sound,
    syncNavPill: syncNavPill,
    mountHeroCanvas: mountHeroCanvas,
    unmountHeroCanvas: function () {
      if (canvasCleanup) { canvasCleanup(); canvasCleanup = null; }
    },
    setupSpotlights: setupSpotlights,
    renderRadarCard: renderRadarCard,
    renderMemoryMapCard: renderMemoryMapCard,
    animateKpis: animateKpis
  };
})();
