(function () {
  "use strict";

  /* ==========================================================================
     KERNEL/OS — Interactive Kernel Lab (CPU / Page / Banker / Disk)
     + OS Scratchpad, Safe Expression Calculator & Bit/Memory Unit Converter
     ========================================================================== */

  const PROC_COLORS = [
    { bg: "var(--lime)", ink: "#111512", name: "lime" },
    { bg: "var(--orange)", ink: "#15100d", name: "orange" },
    { bg: "var(--cyan)", ink: "#0b1a1d", name: "cyan" },
    { bg: "var(--blue)", ink: "#f6f8ff", name: "blue" },
    { bg: "var(--gold)", ink: "#17140a", name: "gold" },
    { bg: "var(--pink)", ink: "#241019", name: "pink" }
  ];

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

  /* --------------------------------------------------------------------------
     Safe arithmetic parser (no eval) for OS Scratchpad
     Supports + - * / ^ ( ) unary +/- and KB/MB/GB/K/M/G suffixes
     -------------------------------------------------------------------------- */
  function safeEvalMath(raw) {
    const cleaned = String(raw || "")
      .replace(/×/g, "*")
      .replace(/÷/g, "/")
      .replace(/（/g, "(")
      .replace(/）/g, ")")
      .replace(/\s+/g, "");
    if (!cleaned) return { ok: false, error: "输入算式开始计算" };

    const tokens = [];
    let i = 0;
    while (i < cleaned.length) {
      const ch = cleaned[i];
      if ((ch >= "0" && ch <= "9") || ch === ".") {
        let num = "";
        while (i < cleaned.length && ((cleaned[i] >= "0" && cleaned[i] <= "9") || cleaned[i] === ".")) {
          num += cleaned[i++];
        }
        let mult = 1;
        const rest = cleaned.slice(i).toUpperCase();
        if (rest.startsWith("GB")) { mult = 1073741824; i += 2; }
        else if (rest.startsWith("MB")) { mult = 1048576; i += 2; }
        else if (rest.startsWith("KB")) { mult = 1024; i += 2; }
        else if (rest.startsWith("B")) { mult = 1; i += 1; }
        const val = Number(num);
        if (!Number.isFinite(val)) return { ok: false, error: "数字格式有误" };
        tokens.push({ t: "n", v: val * mult });
      } else if ("+-*/^()".includes(ch)) {
        tokens.push({ t: "op", v: ch });
        i++;
      } else {
        return { ok: false, error: "不支持符号：" + ch };
      }
    }

    let pos = 0;
    const peek = () => tokens[pos];
    const consume = () => tokens[pos++];

    function parseExpr() {
      let left = parseTerm();
      while (peek() && peek().t === "op" && (peek().v === "+" || peek().v === "-")) {
        const op = consume().v;
        const right = parseTerm();
        left = op === "+" ? left + right : left - right;
      }
      return left;
    }

    function parseTerm() {
      let left = parsePower();
      while (peek() && peek().t === "op" && (peek().v === "*" || peek().v === "/")) {
        const op = consume().v;
        const right = parsePower();
        if (op === "/" && right === 0) throw new Error("除数不能为 0");
        left = op === "*" ? left * right : left / right;
      }
      return left;
    }

    function parsePower() {
      let base = parseUnary();
      if (peek() && peek().t === "op" && peek().v === "^") {
        consume();
        const exp = parsePower();
        base = Math.pow(base, exp);
      }
      return base;
    }

    function parseUnary() {
      if (peek() && peek().t === "op" && (peek().v === "+" || peek().v === "-")) {
        const op = consume().v;
        const v = parseUnary();
        return op === "-" ? -v : v;
      }
      return parsePrimary();
    }

    function parsePrimary() {
      const tok = peek();
      if (!tok) throw new Error("算式不完整");
      if (tok.t === "n") {
        consume();
        return tok.v;
      }
      if (tok.t === "op" && tok.v === "(") {
        consume();
        const v = parseExpr();
        if (!peek() || peek().v !== ")") throw new Error("缺少右括号");
        consume();
        return v;
      }
      throw new Error("语法错误");
    }

    try {
      const val = parseExpr();
      if (pos < tokens.length) throw new Error("存在多余字符");
      if (!Number.isFinite(val)) throw new Error("结果超出范围");
      return { ok: true, value: val };
    } catch (err) {
      return { ok: false, error: err.message || "无法计算" };
    }
  }

  /* --------------------------------------------------------------------------
     Lab State
     -------------------------------------------------------------------------- */
  const labState = {
    activeTool: "cpu",
    cpu: {
      algo: "RR",
      quantum: 2,
      speed: 1,
      playing: false,
      tick: 0,
      timer: null,
      processes: [
        { id: "P1", arrival: 0, burst: 5 },
        { id: "P2", arrival: 1, burst: 3 },
        { id: "P3", arrival: 2, burst: 8 },
        { id: "P4", arrival: 3, burst: 2 }
      ]
    },
    page: {
      algo: "FIFO",
      frames: 3,
      refs: [1, 2, 3, 4, 1, 2, 5, 1, 2, 3, 4, 5],
      step: 0,
      playing: false,
      timer: null,
      beladyMode: false
    },
    banker: {
      preset: "safe",
      available: [3, 3, 2],
      max: [
        [7, 5, 3],
        [3, 2, 2],
        [9, 0, 2],
        [2, 2, 2],
        [4, 3, 3]
      ],
      alloc: [
        [0, 1, 0],
        [2, 0, 0],
        [3, 0, 2],
        [2, 1, 1],
        [0, 0, 2]
      ],
      reqPid: 1,
      reqVec: [1, 0, 2],
      stepIndex: -1,
      trace: null,
      playing: false,
      timer: null,
      notice: ""
    },
    disk: {
      algo: "SCAN",
      start: 53,
      dir: 1,
      maxCyl: 199,
      queue: [98, 183, 37, 122, 14, 124, 65, 67],
      step: 0,
      playing: false,
      timer: null
    }
  };

  function stopAllTimers() {
    ["cpu", "page", "banker", "disk"].forEach((k) => {
      if (labState[k].timer) {
        clearInterval(labState[k].timer);
        labState[k].timer = null;
      }
      labState[k].playing = false;
    });
  }

  /* ==========================================================================
     1. CPU SCHEDULER ENGINE
     ========================================================================== */
  function simulateCpu(processes, algo, quantum) {
    const procs = processes.map((p, idx) => ({
      id: p.id,
      arrival: Math.max(0, Math.floor(Number(p.arrival) || 0)),
      burst: Math.max(1, Math.floor(Number(p.burst) || 1)),
      remaining: Math.max(1, Math.floor(Number(p.burst) || 1)),
      color: PROC_COLORS[idx % PROC_COLORS.length],
      start: null,
      finish: null
    }));

    const timeline = [];
    const snapshots = [];
    const totalBurst = procs.reduce((s, p) => s + p.burst, 0);
    const maxTime = Math.max(40, totalBurst + Math.max(...procs.map((p) => p.arrival)) + 10);
    let t = 0;
    let done = 0;
    let rrQueue = [];
    let current = null;
    let sliceLeft = 0;
    const queued = new Set();

    const enqueueArrivals = (time) => {
      procs.forEach((p) => {
        if (p.arrival <= time && p.remaining > 0 && !queued.has(p.id) && p !== current) {
          rrQueue.push(p);
          queued.add(p.id);
        }
      });
    };

    while (done < procs.length && t < maxTime) {
      enqueueArrivals(t);

      if (algo === "RR") {
        if (current && current.remaining === 0) {
          current.finish = t;
          done++;
          current = null;
        } else if (current && sliceLeft <= 0) {
          rrQueue.push(current);
          queued.add(current.id);
          current = null;
        }
        if (!current && rrQueue.length) {
          current = rrQueue.shift();
          queued.delete(current.id);
          sliceLeft = Math.max(1, Math.floor(Number(quantum) || 2));
        }
      } else if (algo === "SRTF") {
        const ready = procs.filter((p) => p.arrival <= t && p.remaining > 0);
        ready.sort((a, b) => a.remaining - b.remaining || a.arrival - b.arrival || a.id.localeCompare(b.id));
        current = ready[0] || null;
      } else {
        if (current && current.remaining === 0) {
          current.finish = t;
          done++;
          current = null;
        }
        if (!current) {
          const ready = procs.filter((p) => p.arrival <= t && p.remaining > 0);
          if (ready.length) {
            if (algo === "FCFS") {
              ready.sort((a, b) => a.arrival - b.arrival || a.id.localeCompare(b.id));
            } else if (algo === "SJF") {
              ready.sort((a, b) => a.burst - b.burst || a.arrival - b.arrival);
            } else if (algo === "HRRN") {
              ready.sort((a, b) => {
                const ra = (t - a.arrival + a.burst) / a.burst;
                const rb = (t - b.arrival + b.burst) / b.burst;
                return rb - ra || a.arrival - b.arrival;
              });
            }
            current = ready[0];
          }
        }
      }

      const readyNames = algo === "RR"
        ? rrQueue.map((p) => p.id)
        : procs.filter((p) => p.arrival <= t && p.remaining > 0 && p !== current).map((p) => p.id);
      const doneNames = procs.filter((p) => p.remaining === 0).map((p) => p.id);

      snapshots.push({
        t: t,
        running: current ? current.id : "IDLE",
        ready: readyNames,
        done: doneNames
      });

      if (current) {
        if (current.start == null) current.start = t;
        timeline.push({ t: t, pid: current.id, color: current.color });
        current.remaining -= 1;
        if (algo === "RR") sliceLeft -= 1;
        t += 1;
        if (algo === "SRTF" && current.remaining === 0) {
          current.finish = t;
          done++;
          current = null;
        } else if (algo !== "SRTF" && current.remaining === 0 && done + 1 === procs.length) {
          current.finish = t;
          done++;
          current = null;
        }
      } else {
        timeline.push({ t: t, pid: "IDLE", color: null });
        t += 1;
      }
    }

    procs.forEach((p) => {
      if (p.finish == null) p.finish = t;
      p.turnaround = p.finish - p.arrival;
      p.weighted = p.turnaround / p.burst;
      p.waiting = p.turnaround - p.burst;
    });

    snapshots.push({
      t: t,
      running: "DONE",
      ready: [],
      done: procs.map((p) => p.id)
    });

    const n = Math.max(1, procs.length);
    return {
      timeline: timeline,
      snapshots: snapshots,
      procs: procs,
      totalTime: timeline.length,
      avgTurnaround: procs.reduce((s, p) => s + p.turnaround, 0) / n,
      avgWeighted: procs.reduce((s, p) => s + p.weighted, 0) / n,
      avgWaiting: procs.reduce((s, p) => s + p.waiting, 0) / n
    };
  }

  /* ==========================================================================
     2. PAGE REPLACEMENT ENGINE
     ========================================================================== */
  function simulatePage(refs, frameCount, algo) {
    const cap = Math.max(2, Math.min(6, Number(frameCount) || 3));
    const slots = Array(cap).fill(null);
    const meta = Array(cap).fill(0); // FIFO order, LRU lastUsed, Clock refBit
    let fifoPtr = 0;
    let clockPtr = 0;
    let faults = 0;
    const steps = [];

    for (let i = 0; i < refs.length; i++) {
      const page = refs[i];
      const hitIdx = slots.indexOf(page);
      let hit = false;
      let replacedIdx = -1;
      let evicted = null;

      if (hitIdx >= 0) {
        hit = true;
        if (algo === "LRU") meta[hitIdx] = i;
        if (algo === "Clock") meta[hitIdx] = 1;
      } else {
        faults++;
        const emptyIdx = slots.indexOf(null);
        if (emptyIdx >= 0) {
          replacedIdx = emptyIdx;
          slots[emptyIdx] = page;
          if (algo === "LRU") meta[emptyIdx] = i;
          else if (algo === "Clock") {
            meta[emptyIdx] = 1;
            clockPtr = (emptyIdx + 1) % cap;
          }
        } else if (algo === "FIFO") {
          replacedIdx = fifoPtr;
          evicted = slots[replacedIdx];
          slots[replacedIdx] = page;
          fifoPtr = (fifoPtr + 1) % cap;
        } else if (algo === "LRU") {
          let oldest = 0;
          for (let j = 1; j < cap; j++) if (meta[j] < meta[oldest]) oldest = j;
          replacedIdx = oldest;
          evicted = slots[replacedIdx];
          slots[replacedIdx] = page;
          meta[replacedIdx] = i;
        } else if (algo === "OPT") {
          let farthest = -1;
          let pick = 0;
          for (let j = 0; j < cap; j++) {
            const nextUse = refs.indexOf(slots[j], i + 1);
            if (nextUse === -1) { pick = j; break; }
            if (nextUse > farthest) { farthest = nextUse; pick = j; }
          }
          replacedIdx = pick;
          evicted = slots[replacedIdx];
          slots[replacedIdx] = page;
        } else if (algo === "Clock") {
          let guard = 0;
          while (meta[clockPtr] === 1 && guard < cap * 2) {
            meta[clockPtr] = 0;
            clockPtr = (clockPtr + 1) % cap;
            guard++;
          }
          replacedIdx = clockPtr;
          evicted = slots[replacedIdx];
          slots[replacedIdx] = page;
          meta[replacedIdx] = 1;
          clockPtr = (clockPtr + 1) % cap;
        }
      }

      steps.push({
        index: i,
        page: page,
        hit: hit,
        hitIdx: hitIdx,
        replacedIdx: replacedIdx,
        evicted: evicted,
        slots: slots.slice(),
        refBits: algo === "Clock" ? meta.slice() : null,
        clockPtr: clockPtr,
        faultsSoFar: faults
      });
    }

    return {
      steps: steps,
      faults: faults,
      hits: refs.length - faults,
      faultRate: refs.length ? (faults / refs.length) * 100 : 0
    };
  }

  /* ==========================================================================
     3. BANKER'S ALGORITHM ENGINE
     ========================================================================== */
  function runBankerSafety(available, max, alloc) {
    const n = max.length;
    const m = available.length;
    const need = max.map((row, i) => row.map((v, j) => Math.max(0, v - alloc[i][j])));
    const work = available.slice();
    const finish = Array(n).fill(false);
    const sequence = [];
    const log = [];

    let progress = true;
    while (progress && sequence.length < n) {
      progress = false;
      for (let i = 0; i < n; i++) {
        if (finish[i]) continue;
        const canRun = need[i].every((v, j) => v <= work[j]);
        if (canRun) {
          const workBefore = work.slice();
          for (let j = 0; j < m; j++) work[j] += alloc[i][j];
          finish[i] = true;
          sequence.push(i);
          log.push({
            pid: i,
            ok: true,
            workBefore: workBefore,
            need: need[i].slice(),
            alloc: alloc[i].slice(),
            workAfter: work.slice(),
            finish: finish.slice(),
            sequence: sequence.slice()
          });
          progress = true;
        }
      }
    }

    const safe = sequence.length === n;
    if (!safe) {
      log.push({
        pid: -1,
        ok: false,
        workBefore: work.slice(),
        workAfter: work.slice(),
        finish: finish.slice(),
        sequence: sequence.slice()
      });
    }
    return { safe: safe, sequence: sequence, need: need, log: log };
  }

  /* ==========================================================================
     4. DISK SCHEDULING ENGINE
     ========================================================================== */
  function simulateDisk(start, queue, algo, dir, maxCyl) {
    const items = queue.map((n) => Math.max(0, Math.min(maxCyl, Math.round(Number(n) || 0))));
    const path = [start];

    if (algo === "FCFS") {
      items.forEach((c) => path.push(c));
    } else if (algo === "SSTF") {
      const rem = items.slice();
      let cur = start;
      while (rem.length) {
        let bestIdx = 0;
        let bestDist = Math.abs(rem[0] - cur);
        for (let i = 1; i < rem.length; i++) {
          const d = Math.abs(rem[i] - cur);
          if (d < bestDist) { bestDist = d; bestIdx = i; }
        }
        cur = rem.splice(bestIdx, 1)[0];
        path.push(cur);
      }
    } else {
      const left = items.filter((c) => c < start).sort((a, b) => b - a);
      const right = items.filter((c) => c >= start).sort((a, b) => a - b);
      if (algo === "SCAN") {
        if (dir >= 0) {
          right.forEach((c) => path.push(c));
          if (left.length) {
            if (path[path.length - 1] !== maxCyl) path.push(maxCyl);
            left.forEach((c) => path.push(c));
          }
        } else {
          left.forEach((c) => path.push(c));
          if (right.length) {
            if (path[path.length - 1] !== 0) path.push(0);
            right.forEach((c) => path.push(c));
          }
        }
      } else if (algo === "C-SCAN") {
        if (dir >= 0) {
          right.forEach((c) => path.push(c));
          if (left.length) {
            if (path[path.length - 1] !== maxCyl) path.push(maxCyl);
            path.push(0);
            left.slice().reverse().forEach((c) => path.push(c));
          }
        } else {
          left.forEach((c) => path.push(c));
          if (right.length) {
            if (path[path.length - 1] !== 0) path.push(0);
            path.push(maxCyl);
            right.slice().reverse().forEach((c) => path.push(c));
          }
        }
      } else if (algo === "LOOK") {
        if (dir >= 0) {
          right.forEach((c) => path.push(c));
          left.forEach((c) => path.push(c));
        } else {
          left.forEach((c) => path.push(c));
          right.forEach((c) => path.push(c));
        }
      }
    }

    let totalSeek = 0;
    const segments = [];
    for (let i = 1; i < path.length; i++) {
      const dist = Math.abs(path[i] - path[i - 1]);
      totalSeek += dist;
      segments.push({ from: path[i - 1], to: path[i], dist: dist, cum: totalSeek });
    }

    return {
      path: path,
      segments: segments,
      totalSeek: totalSeek,
      avgSeek: items.length ? totalSeek / items.length : 0
    };
  }

  /* ==========================================================================
     RENDERING — LAB SHELL & 4 SIMULATORS
     ========================================================================== */
  function renderCpuLab() {
    const st = labState.cpu;
    const sim = simulateCpu(st.processes, st.algo, st.quantum);
    st.tick = Math.max(0, Math.min(sim.totalTime, st.tick));
    const snap = sim.snapshots[Math.min(st.tick, sim.snapshots.length - 1)] || { t: 0, running: "IDLE", ready: [], done: [] };

    // Compare all 5 algorithms
    const algos = ["FCFS", "SJF", "SRTF", "RR", "HRRN"];
    const cmp = algos.map((a) => {
      const r = simulateCpu(st.processes, a, st.quantum);
      return { algo: a, avgTurn: r.avgTurnaround, avgWait: r.avgWaiting, avgW: r.avgWeighted };
    });
    const maxTurn = Math.max(...cmp.map((c) => c.avgTurn), 1);

    // Build Gantt segments up to st.tick (or full faded preview)
    const total = Math.max(1, sim.totalTime);
    const ganttCells = sim.timeline.map((slot, idx) => {
      const active = idx < st.tick;
      const isNow = idx === st.tick - 1;
      const style = slot.color
        ? "background:" + slot.color.bg + ";color:" + slot.color.ink
        : "";
      return '<div class="gantt-cell ' + (active ? "is-live" : "is-future") + (isNow ? " is-head" : "") + (slot.pid === "IDLE" ? " is-idle" : "") + '" style="width:' + (100 / total).toFixed(4) + '%;' + style + '" title="t=' + slot.t + '→' + (slot.t + 1) + ': ' + slot.pid + '">' +
        '<span>' + (slot.pid === "IDLE" ? "·" : slot.pid) + '</span>' +
      '</div>';
    }).join("");

    const rulerMarks = [];
    const stepTick = total > 24 ? 4 : total > 12 ? 2 : 1;
    for (let k = 0; k <= total; k += stepTick) {
      rulerMarks.push('<span style="left:' + ((k / total) * 100).toFixed(2) + '%">' + k + '</span>');
    }

    const procRows = st.processes.map((p, idx) => {
      const sp = sim.procs[idx];
      const c = PROC_COLORS[idx % PROC_COLORS.length];
      return '<tr>' +
        '<td><span class="lab-pid" style="background:' + c.bg + ';color:' + c.ink + '">' + esc(p.id) + '</span></td>' +
        '<td><input class="lab-num-in" type="number" min="0" max="20" value="' + p.arrival + '" data-lab-cpu-field="arrival" data-idx="' + idx + '" aria-label="' + esc(p.id) + ' 到达时间"></td>' +
        '<td><input class="lab-num-in" type="number" min="1" max="15" value="' + p.burst + '" data-lab-cpu-field="burst" data-idx="' + idx + '" aria-label="' + esc(p.id) + ' 服务时间"></td>' +
        '<td class="mono">' + sp.finish + '</td>' +
        '<td class="mono">' + sp.turnaround + '</td>' +
        '<td class="mono">' + sp.weighted.toFixed(2) + '</td>' +
        '<td>' + (st.processes.length > 2 ? '<button class="lab-del-btn" type="button" data-lab-act="cpu-del" data-idx="' + idx + '" aria-label="删除 ' + esc(p.id) + '">' + icon("x") + '</button>' : '') + '</td>' +
      '</tr>';
    }).join("");

    return '<div class="lab-console">' +
      '<div class="lab-bar">' +
        '<div class="lab-seg" role="tablist" aria-label="CPU 调度算法">' +
          algos.map((a) => '<button class="lab-seg-btn ' + (st.algo === a ? "is-active" : "") + '" type="button" data-lab-act="cpu-algo" data-val="' + a + '">' + a + '</button>').join("") +
        '</div>' +
        (st.algo === "RR"
          ? '<label class="lab-inline-ctrl"><span>时间片 q</span><input type="range" min="1" max="5" value="' + st.quantum + '" data-lab-act="cpu-quantum"><strong class="mono">' + st.quantum + '</strong></label>'
          : '') +
        '<div class="lab-presets">' +
          '<button class="lab-chip" type="button" data-lab-act="cpu-preset" data-val="classic">教材例题</button>' +
          '<button class="lab-chip" type="button" data-lab-act="cpu-preset" data-val="convoy">护航效应</button>' +
          '<button class="lab-chip" type="button" data-lab-act="cpu-preset" data-val="burst">高并发竞争</button>' +
        '</div>' +
      '</div>' +

      '<div class="lab-stage-dark">' +
        '<div class="cpu-status-row">' +
          '<div class="cpu-box"><span class="mono-label">READY QUEUE / 就绪队列</span><div class="cpu-queue">' +
            (snap.ready.length ? snap.ready.map((pid) => '<span class="cpu-pill">' + pid + '</span>').join("") : '<span class="cpu-empty">EMPTY</span>') +
          '</div></div>' +
          '<div class="cpu-box is-core"><span class="mono-label">CPU CORE · T=' + st.tick + '</span><div class="cpu-core-val ' + (snap.running !== "IDLE" && snap.running !== "DONE" ? "is-hot" : "") + '">' + snap.running + '</div></div>' +
          '<div class="cpu-box"><span class="mono-label">TERMINATED / 已完成</span><div class="cpu-queue">' +
            (snap.done.length ? snap.done.map((pid) => '<span class="cpu-pill is-done">' + pid + '</span>').join("") : '<span class="cpu-empty">NONE</span>') +
          '</div></div>' +
        '</div>' +

        '<div class="gantt-wrap">' +
          '<div class="gantt-head"><span class="mono-label">LIVE GANTT TIMELINE · ' + st.algo + (st.algo === "RR" ? " (q=" + st.quantum + ")" : "") + '</span><span class="mono-label">' + st.tick + ' / ' + sim.totalTime + ' TICKS</span></div>' +
          '<div class="gantt-track">' + ganttCells + '</div>' +
          '<div class="gantt-ruler">' + rulerMarks.join("") + '</div>' +
        '</div>' +

        '<div class="lab-transport">' +
          '<div class="lab-transport-btns">' +
            '<button class="btn btn-lime btn-sm" type="button" data-lab-act="cpu-play">' + icon(st.playing ? "clock" : "play") + (st.playing ? "暂停推演" : (st.tick >= sim.totalTime ? "重新播放" : "开始推演")) + '</button>' +
            '<button class="btn btn-band-ghost btn-sm" type="button" data-lab-act="cpu-step">单步 +1</button>' +
            '<button class="btn btn-band-ghost btn-sm" type="button" data-lab-act="cpu-end">跳至结束</button>' +
            '<button class="btn btn-band-ghost btn-sm" type="button" data-lab-act="cpu-reset">' + icon("rotate") + '重置</button>' +
          '</div>' +
          '<input class="lab-scrubber" type="range" min="0" max="' + sim.totalTime + '" value="' + st.tick + '" data-lab-act="cpu-scrub" aria-label="时间轴进度">' +
        '</div>' +
      '</div>' +

      '<div class="lab-split">' +
        '<div class="panel-card lab-panel">' +
          '<div class="panel-head"><div><p class="eyebrow">PROCESS TABLE</p><h3>进程参数与周转统计</h3></div>' +
            (st.processes.length < 6 ? '<button class="btn btn-soft btn-sm" type="button" data-lab-act="cpu-add">+ 添加进程</button>' : '') +
          '</div>' +
          '<div class="lab-table-wrap"><table class="lab-table"><thead><tr><th>PID</th><th>到达</th><th>服务</th><th>完成</th><th>周转</th><th>带权</th><th></th></tr></thead><tbody>' + procRows + '</tbody></table></div>' +
          '<div class="lab-kpi-strip">' +
            '<div><span>平均周转时间</span><strong class="mono">' + sim.avgTurnaround.toFixed(2) + '</strong></div>' +
            '<div><span>平均带权周转</span><strong class="mono">' + sim.avgWeighted.toFixed(2) + '</strong></div>' +
            '<div><span>平均等待时间</span><strong class="mono">' + sim.avgWaiting.toFixed(2) + '</strong></div>' +
          '</div>' +
        '</div>' +

        '<div class="panel-card lab-panel">' +
          '<div class="panel-head"><div><p class="eyebrow">BENCHMARK</p><h3>五种调度算法横向对比</h3><p>基于当前进程表，按平均周转时间对比（越短越优）。</p></div></div>' +
          '<div class="lab-cmp-list">' +
            cmp.map((c) => {
              const p = Math.min(1, c.avgTurn / maxTurn);
              const isBest = c.avgTurn === Math.min(...cmp.map((x) => x.avgTurn));
              return '<div class="lab-cmp-row ' + (c.algo === st.algo ? "is-cur" : "") + '">' +
                '<span class="mono"><strong>' + c.algo + '</strong>' + (isBest ? ' <em>最优</em>' : '') + '</span>' +
                '<span class="bar-track"><i class="bar-fill ' + (isBest ? "lime" : "") + '" style="--p:' + p.toFixed(3) + '"></i></span>' +
                '<span class="mono">' + c.avgTurn.toFixed(2) + '</span>' +
              '</div>';
            }).join("") +
          '</div>' +
          '<div class="lab-foot-action"><button class="btn btn-primary btn-sm" type="button" data-action="start-chapter" data-ch="3">去刷第 3 章调度真题' + icon("arrow-right") + '</button></div>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function renderPageLab() {
    const st = labState.page;
    const sim = simulatePage(st.refs, st.frames, st.algo);
    st.step = Math.max(0, Math.min(sim.steps.length, st.step));
    const curStep = st.step > 0 ? sim.steps[st.step - 1] : null;

    // Belady check for FIFO 3 vs 4
    const belady3 = simulatePage(st.refs, 3, "FIFO");
    const belady4 = simulatePage(st.refs, 4, "FIFO");
    const isBeladyTriggered = belady4.faults > belady3.faults;

    const algos = ["FIFO", "LRU", "OPT", "Clock"];
    const cmp = algos.map((a) => {
      const r = simulatePage(st.refs, st.frames, a);
      return { algo: a, faults: r.faults, rate: r.faultRate };
    });
    const maxFault = Math.max(...cmp.map((c) => c.faults), 1);

    const tape = st.refs.map((p, idx) => {
      const s = sim.steps[idx];
      let cls = "tape-cell";
      if (idx < st.step) cls += s.hit ? " is-hit" : " is-fault";
      if (idx === st.step - 1) cls += " is-active";
      return '<button class="' + cls + '" type="button" data-lab-act="page-jump" data-val="' + (idx + 1) + '" title="第 ' + (idx + 1) + ' 步访问页面 ' + p + '">' +
        '<span class="tape-idx">' + (idx + 1) + '</span><strong>' + p + '</strong>' +
        '<i class="tape-mark">' + (idx < st.step ? (s.hit ? "HIT" : "PF") : "·") + '</i>' +
      '</button>';
    }).join("");

    const slotsHtml = Array.from({ length: st.frames }, (_, i) => {
      const val = curStep ? curStep.slots[i] : null;
      const isHit = curStep && curStep.hit && curStep.hitIdx === i;
      const isReplaced = curStep && !curStep.hit && curStep.replacedIdx === i;
      const refBit = curStep && curStep.refBits ? curStep.refBits[i] : null;
      const isPtr = st.algo === "Clock" && curStep && curStep.clockPtr === i;
      return '<div class="frame-slot ' + (isHit ? "is-hit" : isReplaced ? "is-fault" : val != null ? "is-filled" : "") + '">' +
        '<div class="frame-slot-top"><span class="mono-label">FRAME ' + i + '</span>' +
        (refBit != null ? '<span class="frame-rbit ' + (refBit ? "is-one" : "") + '">R=' + refBit + '</span>' : '') +
        (isPtr ? '<span class="frame-ptr">PTR</span>' : '') +
        '</div>' +
        '<div class="frame-slot-val">' + (val != null ? "P" + val : "—") + '</div>' +
        '<div class="frame-slot-sub">' + (isHit ? "命中 HIT" : isReplaced ? (curStep.evicted != null ? "换出 P" + curStep.evicted : "装入内存") : val != null ? "驻留中" : "空闲页框") + '</div>' +
      '</div>';
    }).join("");

    return '<div class="lab-console">' +
      '<div class="lab-bar">' +
        '<div class="lab-seg" role="tablist" aria-label="页面置换算法">' +
          algos.map((a) => '<button class="lab-seg-btn ' + (st.algo === a ? "is-active" : "") + '" type="button" data-lab-act="page-algo" data-val="' + a + '">' + a + '</button>').join("") +
        '</div>' +
        '<label class="lab-inline-ctrl"><span>物理块数</span><input type="range" min="2" max="5" value="' + st.frames + '" data-lab-act="page-frames"><strong class="mono">' + st.frames + ' 帧</strong></label>' +
        '<div class="lab-presets">' +
          '<button class="lab-chip is-accent" type="button" data-lab-act="page-preset" data-val="belady">复现 Belady 异常</button>' +
          '<button class="lab-chip" type="button" data-lab-act="page-preset" data-val="locality">教材局部性串</button>' +
          '<button class="lab-chip" type="button" data-lab-act="page-preset" data-val="random">随机访问流</button>' +
        '</div>' +
      '</div>' +

      (isBeladyTriggered
        ? '<div class="belady-banner"><span class="belady-badge">BELADY ANOMALY DETECTED</span><p>当前访问串在 FIFO 下出现 Belady 异常：分配 <strong>3 帧仅缺页 ' + belady3.faults + ' 次</strong>，增加到 <strong>4 帧反而缺页 ' + belady4.faults + ' 次</strong>！切换帧数滑块即可亲眼验证。</p></div>'
        : '') +

      '<div class="lab-stage-dark">' +
        '<div class="gantt-head"><span class="mono-label">PAGE REFERENCE STREAM / 页面引用串（点击任意步跳转）</span><span class="mono-label">缺页 ' + (curStep ? curStep.faultsSoFar : 0) + ' / ' + st.step + ' 步</span></div>' +
        '<div class="tape-strip">' + tape + '</div>' +

        '<div class="frame-rack" style="--frames:' + st.frames + '">' + slotsHtml + '</div>' +

        '<div class="lab-transport">' +
          '<div class="lab-transport-btns">' +
            '<button class="btn btn-lime btn-sm" type="button" data-lab-act="page-play">' + icon(st.playing ? "clock" : "play") + (st.playing ? "暂停推演" : (st.step >= sim.steps.length ? "重新推演" : "开始推演")) + '</button>' +
            '<button class="btn btn-band-ghost btn-sm" type="button" data-lab-act="page-step">单步 +1</button>' +
            '<button class="btn btn-band-ghost btn-sm" type="button" data-lab-act="page-end">全部展开</button>' +
            '<button class="btn btn-band-ghost btn-sm" type="button" data-lab-act="page-reset">' + icon("rotate") + '重置</button>' +
          '</div>' +
          '<div class="lab-ref-editor">' +
            '<label class="sr-only" for="page-ref-input">自定义页面访问序列</label>' +
            '<input id="page-ref-input" class="lab-text-in" type="text" value="' + esc(st.refs.join(" ")) + '" placeholder="输入数字序列，空格分隔">' +
            '<button class="btn btn-band-ghost btn-sm" type="button" data-lab-act="page-apply-refs">应用序列</button>' +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="lab-split">' +
        '<div class="panel-card lab-panel">' +
          '<div class="panel-head"><div><p class="eyebrow">FAULT METRICS</p><h3>置换统计总览</h3></div></div>' +
          '<div class="lab-kpi-strip">' +
            '<div><span>缺页次数</span><strong class="mono">' + sim.faults + '</strong></div>' +
            '<div><span>命中次数</span><strong class="mono">' + sim.hits + '</strong></div>' +
            '<div><span>缺页率</span><strong class="mono">' + sim.faultRate.toFixed(1) + '%</strong></div>' +
          '</div>' +
          '<p class="lab-note">提示：OPT 为理论下界（不会发生 Belady 异常）；LRU 与 OPT 属于栈算法；Clock 用访问位 R 近似 LRU，每扫过 R=1 时清零给一次二次机会。</p>' +
        '</div>' +

        '<div class="panel-card lab-panel">' +
          '<div class="panel-head"><div><p class="eyebrow">ALGORITHM COMPARISON</p><h3>' + st.frames + ' 个物理块下四算法对比</h3></div></div>' +
          '<div class="lab-cmp-list">' +
            cmp.map((c) => {
              const p = Math.min(1, c.faults / maxFault);
              const isBest = c.faults === Math.min(...cmp.map((x) => x.faults));
              return '<div class="lab-cmp-row ' + (c.algo === st.algo ? "is-cur" : "") + '">' +
                '<span class="mono"><strong>' + c.algo + '</strong>' + (isBest ? ' <em>最少</em>' : '') + '</span>' +
                '<span class="bar-track"><i class="bar-fill ' + (isBest ? "lime" : "") + '" style="--p:' + p.toFixed(3) + '"></i></span>' +
                '<span class="mono">' + c.faults + ' 次 (' + c.rate.toFixed(0) + '%)</span>' +
              '</div>';
            }).join("") +
          '</div>' +
          '<div class="lab-foot-action"><button class="btn btn-primary btn-sm" type="button" data-action="start-chapter" data-ch="5">去刷第 5 章虚存真题' + icon("arrow-right") + '</button></div>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function renderBankerLab() {
    const st = labState.banker;
    if (!st.trace) st.trace = runBankerSafety(st.available, st.max, st.alloc);
    const trace = st.trace;
    const activeLog = st.stepIndex >= 0 ? trace.log[Math.min(st.stepIndex, trace.log.length - 1)] : null;
    const curWork = activeLog ? activeLog.workAfter : st.available;
    const finished = activeLog ? activeLog.finish : st.max.map(() => false);
    const seq = activeLog ? activeLog.sequence : [];

    const rows = st.max.map((maxRow, i) => {
      const needRow = trace.need[i];
      const isNow = activeLog && activeLog.pid === i;
      const isDone = finished[i];
      return '<tr class="' + (isNow ? "is-now" : isDone ? "is-done" : "") + '">' +
        '<td><span class="lab-pid" style="background:' + PROC_COLORS[i % PROC_COLORS.length].bg + ';color:' + PROC_COLORS[i % PROC_COLORS.length].ink + '">P' + i + '</span></td>' +
        '<td class="mono">' + st.max[i].join("  ") + '</td>' +
        '<td class="mono">' + st.alloc[i].join("  ") + '</td>' +
        '<td class="mono"><strong>' + needRow.join("  ") + '</strong></td>' +
        '<td><span class="tag ' + (isNow ? "accent" : isDone ? "green" : "") + '">' + (isNow ? "刚刚释放" : isDone ? "Finish = T" : "等待中") + '</span></td>' +
      '</tr>';
    }).join("");

    const seqChain = seq.length
      ? seq.map((pid, idx) => (idx ? '<span class="seq-arrow">→</span>' : '') + '<span class="seq-node">P' + pid + '</span>').join("")
      : '<span class="cpu-empty">点击「开始安全推演」逐步计算安全序列</span>';

    const verdict = st.stepIndex >= trace.log.length - 1
      ? (trace.safe
        ? '<span class="tag accent">SAFE · 存在安全序列，不会发生死锁</span>'
        : '<span class="tag red">UNSAFE · 无安全序列，存在死锁风险</span>')
      : '<span class="mono-label">STEP ' + Math.max(0, st.stepIndex + 1) + ' / ' + trace.log.length + '</span>';

    return '<div class="lab-console">' +
      '<div class="lab-bar">' +
        '<div class="lab-presets">' +
          '<button class="lab-chip ' + (st.preset === "safe" ? "is-accent" : "") + '" type="button" data-lab-act="banker-preset" data-val="safe">教材安全态 (3,3,2)</button>' +
          '<button class="lab-chip ' + (st.preset === "unsafe" ? "is-accent" : "") + '" type="button" data-lab-act="banker-preset" data-val="unsafe">死锁风险态 (1,1,0)</button>' +
          '<button class="lab-chip ' + (st.preset === "tight" ? "is-accent" : "") + '" type="button" data-lab-act="banker-preset" data-val="tight">临界紧平衡态 (2,3,0)</button>' +
        '</div>' +
        verdict +
      '</div>' +

      (st.notice ? '<div class="belady-banner"><span class="belady-badge">REQUEST CHECK</span><p>' + esc(st.notice) + '</p></div>' : '') +

      '<div class="lab-stage-dark">' +
        '<div class="banker-top">' +
          '<div class="work-vec"><span class="mono-label">WORK / AVAILABLE VECTOR (A, B, C)</span><div class="work-boxes">' +
            curWork.map((v, idx) => '<div class="work-cell"><span>' + ["A", "B", "C"][idx] + '</span><strong>' + v + '</strong></div>').join("") +
          '</div></div>' +
          '<div class="seq-track"><span class="mono-label">SAFE SEQUENCE / 安全序列</span><div class="seq-list">' + seqChain + '</div></div>' +
        '</div>' +

        '<div class="lab-table-wrap is-dark"><table class="lab-table"><thead><tr><th>进程</th><th>Max (A B C)</th><th>Allocation</th><th>Need = Max − Alloc</th><th>状态</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +

        '<div class="lab-transport">' +
          '<div class="lab-transport-btns">' +
            '<button class="btn btn-lime btn-sm" type="button" data-lab-act="banker-play">' + icon(st.playing ? "clock" : "play") + (st.playing ? "暂停" : "逐步推演安全序列") + '</button>' +
            '<button class="btn btn-band-ghost btn-sm" type="button" data-lab-act="banker-step">单步检查</button>' +
            '<button class="btn btn-band-ghost btn-sm" type="button" data-lab-act="banker-reset">' + icon("rotate") + '重置</button>' +
          '</div>' +
          '<div class="banker-req">' +
            '<span class="mono-label">试探请求</span>' +
            '<select id="banker-pid" class="lab-sel" aria-label="选择请求进程">' + [0, 1, 2, 3, 4].map((i) => '<option value="' + i + '"' + (st.reqPid === i ? " selected" : "") + '>P' + i + '</option>').join("") + '</select>' +
            '<input id="banker-a" class="lab-num-in is-dark" type="number" min="0" max="9" value="' + st.reqVec[0] + '" aria-label="请求资源 A">' +
            '<input id="banker-b" class="lab-num-in is-dark" type="number" min="0" max="9" value="' + st.reqVec[1] + '" aria-label="请求资源 B">' +
            '<input id="banker-c" class="lab-num-in is-dark" type="number" min="0" max="9" value="' + st.reqVec[2] + '" aria-label="请求资源 C">' +
            '<button class="btn btn-band-ghost btn-sm" type="button" data-lab-act="banker-try">试探分配</button>' +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="panel-card lab-panel">' +
        '<div class="panel-head"><div><p class="eyebrow">KEY RULE</p><h3>银行家算法四步检验</h3></div>' +
          '<button class="btn btn-primary btn-sm" type="button" data-action="start-chapter" data-ch="3">去刷第 3 章死锁真题' + icon("arrow-right") + '</button>' +
        '</div>' +
        '<p class="lab-note">1. 检查 Request ≤ Need；2. 检查 Request ≤ Available；3. 试探修改 Available、Allocation、Need；4. 运行安全性算法查找安全序列，仅当进入安全态才正式分配，否则回滚让进程等待。</p>' +
      '</div>' +
    '</div>';
  }

  function renderDiskLab() {
    const st = labState.disk;
    const sim = simulateDisk(st.start, st.queue, st.algo, st.dir, st.maxCyl);
    st.step = Math.max(0, Math.min(sim.segments.length, st.step));

    const algos = ["FCFS", "SSTF", "SCAN", "C-SCAN", "LOOK"];
    const cmp = algos.map((a) => {
      const r = simulateDisk(st.start, st.queue, a, st.dir, st.maxCyl);
      return { algo: a, total: r.totalSeek, avg: r.avgSeek };
    });
    const maxSeek = Math.max(...cmp.map((c) => c.total), 1);

    // Build crisp SVG trajectory chart
    const W = 760;
    const padX = 36;
    const padTop = 34;
    const rowH = 28;
    const shownCount = st.step + 1;
    const H = padTop + Math.max(6, sim.path.length) * rowH + 22;
    const xOf = (cyl) => padX + (cyl / st.maxCyl) * (W - padX * 2);
    const yOf = (idx) => padTop + idx * rowH;

    const gridTicks = [0, 50, 100, 150, 199].map((c) =>
      '<line x1="' + xOf(c).toFixed(1) + '" y1="22" x2="' + xOf(c).toFixed(1) + '" y2="' + (H - 12) + '" class="disk-grid-line"></line>' +
      '<text x="' + xOf(c).toFixed(1) + '" y="14" class="disk-axis-txt" text-anchor="middle">' + c + '</text>'
    ).join("");

    const fullPts = sim.path.map((c, idx) => xOf(c).toFixed(1) + "," + yOf(idx).toFixed(1)).join(" ");
    const livePts = sim.path.slice(0, shownCount).map((c, idx) => xOf(c).toFixed(1) + "," + yOf(idx).toFixed(1)).join(" ");

    const dots = sim.path.map((c, idx) => {
      const live = idx < shownCount;
      const isHead = idx === shownCount - 1;
      const x = xOf(c).toFixed(1);
      const y = yOf(idx).toFixed(1);
      return '<g class="disk-node ' + (live ? "is-live" : "") + (isHead ? " is-head" : "") + '">' +
        (isHead ? '<circle cx="' + x + '" cy="' + y + '" r="11" class="disk-pulse"></circle>' : '') +
        '<circle cx="' + x + '" cy="' + y + '" r="' + (idx === 0 ? 5.5 : 4.5) + '" class="disk-dot"></circle>' +
        '<text x="' + (Number(x) + 9).toFixed(1) + '" y="' + (Number(y) + 4).toFixed(1) + '" class="disk-val-txt">' + c + (idx === 0 ? " (起)" : "") + '</text>' +
      '</g>';
    }).join("");

    const curSeek = st.step > 0 ? sim.segments[st.step - 1].cum : 0;

    return '<div class="lab-console">' +
      '<div class="lab-bar">' +
        '<div class="lab-seg" role="tablist" aria-label="磁盘调度算法">' +
          algos.map((a) => '<button class="lab-seg-btn ' + (st.algo === a ? "is-active" : "") + '" type="button" data-lab-act="disk-algo" data-val="' + a + '">' + a + '</button>').join("") +
        '</div>' +
        '<label class="lab-inline-ctrl"><span>起始磁道</span><input class="lab-num-in" type="number" min="0" max="199" value="' + st.start + '" data-lab-act="disk-start"></label>' +
        '<button class="lab-chip" type="button" data-lab-act="disk-dir">方向：' + (st.dir > 0 ? "向增大 →" : "← 向减小") + '</button>' +
        '<button class="lab-chip" type="button" data-lab-act="disk-preset" data-val="classic">教材经典</button>' +
        '<button class="lab-chip" type="button" data-lab-act="disk-preset" data-val="random">随机队列</button>' +
      '</div>' +

      '<div class="lab-stage-dark">' +
        '<div class="gantt-head"><span class="mono-label">DISK ARM TRAJECTORY (CYLINDER 0–199) · ' + st.algo + '</span><span class="mono-label">已移动 ' + curSeek + ' / ' + sim.totalSeek + ' 磁道</span></div>' +
        '<div class="disk-svg-wrap">' +
          '<svg class="disk-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="磁盘寻道轨迹图">' +
            gridTicks +
            '<polyline points="' + fullPts + '" class="disk-path-ghost"></polyline>' +
            '<polyline points="' + livePts + '" class="disk-path-live"></polyline>' +
            dots +
          '</svg>' +
        '</div>' +

        '<div class="lab-transport">' +
          '<div class="lab-transport-btns">' +
            '<button class="btn btn-lime btn-sm" type="button" data-lab-act="disk-play">' + icon(st.playing ? "clock" : "play") + (st.playing ? "暂停寻道" : (st.step >= sim.segments.length ? "重播寻道" : "启动磁头")) + '</button>' +
            '<button class="btn btn-band-ghost btn-sm" type="button" data-lab-act="disk-step">下一步</button>' +
            '<button class="btn btn-band-ghost btn-sm" type="button" data-lab-act="disk-end">完整轨迹</button>' +
            '<button class="btn btn-band-ghost btn-sm" type="button" data-lab-act="disk-reset">' + icon("rotate") + '重置</button>' +
          '</div>' +
          '<div class="lab-ref-editor">' +
            '<label class="sr-only" for="disk-q-input">磁盘请求队列</label>' +
            '<input id="disk-q-input" class="lab-text-in" type="text" value="' + esc(st.queue.join(" ")) + '" placeholder="磁道号 0-199，空格分隔">' +
            '<button class="btn btn-band-ghost btn-sm" type="button" data-lab-act="disk-apply-q">更新队列</button>' +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="lab-split">' +
        '<div class="panel-card lab-panel">' +
          '<div class="panel-head"><div><p class="eyebrow">SEEK METRICS</p><h3>本次寻道指标</h3></div></div>' +
          '<div class="lab-kpi-strip">' +
            '<div><span>总寻道长度</span><strong class="mono">' + sim.totalSeek + '</strong></div>' +
            '<div><span>平均寻道长度</span><strong class="mono">' + sim.avgSeek.toFixed(1) + '</strong></div>' +
            '<div><span>请求磁道数</span><strong class="mono">' + st.queue.length + '</strong></div>' +
          '</div>' +
          '<p class="lab-note">访问顺序：' + sim.path.join(" → ") + '</p>' +
        '</div>' +

        '<div class="panel-card lab-panel">' +
          '<div class="panel-head"><div><p class="eyebrow">BENCHMARK</p><h3>五种磁盘调度算法总寻道对比</h3></div></div>' +
          '<div class="lab-cmp-list">' +
            cmp.map((c) => {
              const p = Math.min(1, c.total / maxSeek);
              const isBest = c.total === Math.min(...cmp.map((x) => x.total));
              return '<div class="lab-cmp-row ' + (c.algo === st.algo ? "is-cur" : "") + '">' +
                '<span class="mono"><strong>' + c.algo + '</strong>' + (isBest ? ' <em>最短</em>' : '') + '</span>' +
                '<span class="bar-track"><i class="bar-fill ' + (isBest ? "lime" : "") + '" style="--p:' + p.toFixed(3) + '"></i></span>' +
                '<span class="mono">' + c.total + '</span>' +
              '</div>';
            }).join("") +
          '</div>' +
          '<div class="lab-foot-action"><button class="btn btn-primary btn-sm" type="button" data-action="start-chapter" data-ch="6">去刷第 6 章 I/O 与磁盘真题' + icon("arrow-right") + '</button></div>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function renderLabView() {
    const tools = [
      { id: "cpu", code: "01", name: "CPU 进程调度台", sub: "FCFS · SJF · SRTF · RR · HRRN 实时甘特图" },
      { id: "page", code: "02", name: "页面置换与 Belady 沙盒", sub: "FIFO · LRU · OPT · Clock 物理页框追踪" },
      { id: "banker", code: "03", name: "银行家安全序列检测仪", sub: "Allocation · Need · Work 逐步死锁避免" },
      { id: "disk", code: "04", name: "磁盘寻道轨迹雷达", sub: "FCFS · SSTF · SCAN · C-SCAN · LOOK" }
    ];

    let bodyHtml = "";
    if (labState.activeTool === "cpu") bodyHtml = renderCpuLab();
    else if (labState.activeTool === "page") bodyHtml = renderPageLab();
    else if (labState.activeTool === "banker") bodyHtml = renderBankerLab();
    else bodyHtml = renderDiskLab();

    return '<div class="view page-view lab-view">' +
      '<div class="page-head">' +
        '<div>' +
          '<p class="eyebrow"><span class="dot"></span>KERNEL LAB / 内核可视化实验室</p>' +
          '<h1>把抽象算法，<br class="mobile-break">放进<em>实时调度台</em>。</h1>' +
          '<p>四大操作系统核心算法现场推演。单步观察状态变化、复现 Belady 异常、试探银行家请求，把死记硬背变成直觉。</p>' +
        '</div>' +
        '<div class="page-head-aside"><button class="btn btn-outline btn-sm" type="button" data-action="open-scratchpad">' + icon("sliders") + '打开演算与位换算器</button></div>' +
      '</div>' +

      '<div class="lab-tabs" role="tablist" aria-label="选择内核模拟器">' +
        tools.map((t) =>
          '<button class="lab-tab ' + (labState.activeTool === t.id ? "is-active" : "") + '" type="button" role="tab" aria-selected="' + (labState.activeTool === t.id ? "true" : "false") + '" data-lab-act="switch-tool" data-val="' + t.id + '">' +
            '<span class="lab-tab-code">' + t.code + '</span>' +
            '<span class="lab-tab-copy"><strong>' + t.name + '</strong><small>' + t.sub + '</small></span>' +
          '</button>'
        ).join("") +
      '</div>' +

      '<div id="lab-body">' + bodyHtml + '</div>' +
    '</div>';
  }

  function refreshLabBody() {
    const box = document.getElementById("lab-body");
    if (!box) return;
    if (labState.activeTool === "cpu") box.innerHTML = renderCpuLab();
    else if (labState.activeTool === "page") box.innerHTML = renderPageLab();
    else if (labState.activeTool === "banker") box.innerHTML = renderBankerLab();
    else box.innerHTML = renderDiskLab();
    if (window.KERNEL_FX && window.KERNEL_FX.setupSpotlights) window.KERNEL_FX.setupSpotlights(box);
  }

  function handleLabClick(el) {
    const act = el.dataset.labAct;
    const val = el.dataset.val;
    fxSound("tick");

    if (act === "switch-tool") {
      stopAllTimers();
      labState.activeTool = val;
      document.querySelectorAll(".lab-tab").forEach((b) => {
        const on = b.dataset.val === val;
        b.classList.toggle("is-active", on);
        b.setAttribute("aria-selected", on ? "true" : "false");
      });
      refreshLabBody();
      return;
    }

    /* CPU actions */
    if (act === "cpu-algo") {
      stopAllTimers();
      labState.cpu.algo = val;
      labState.cpu.tick = simulateCpu(labState.cpu.processes, val, labState.cpu.quantum).totalTime;
      refreshLabBody();
      return;
    }
    if (act === "cpu-preset") {
      stopAllTimers();
      if (val === "classic") {
        labState.cpu.processes = [
          { id: "P1", arrival: 0, burst: 5 },
          { id: "P2", arrival: 1, burst: 3 },
          { id: "P3", arrival: 2, burst: 8 },
          { id: "P4", arrival: 3, burst: 2 }
        ];
      } else if (val === "convoy") {
        labState.cpu.processes = [
          { id: "P1", arrival: 0, burst: 12 },
          { id: "P2", arrival: 1, burst: 1 },
          { id: "P3", arrival: 2, burst: 2 },
          { id: "P4", arrival: 3, burst: 1 }
        ];
      } else {
        labState.cpu.processes = [
          { id: "P1", arrival: 0, burst: 4 },
          { id: "P2", arrival: 0, burst: 6 },
          { id: "P3", arrival: 1, burst: 3 },
          { id: "P4", arrival: 2, burst: 5 },
          { id: "P5", arrival: 4, burst: 2 }
        ];
      }
      labState.cpu.tick = 0;
      refreshLabBody();
      return;
    }
    if (act === "cpu-add") {
      if (labState.cpu.processes.length >= 6) return;
      stopAllTimers();
      const nextNum = labState.cpu.processes.length + 1;
      labState.cpu.processes.push({ id: "P" + nextNum, arrival: nextNum - 1, burst: 3 });
      labState.cpu.tick = 0;
      refreshLabBody();
      return;
    }
    if (act === "cpu-del") {
      const idx = Number(el.dataset.idx);
      if (labState.cpu.processes.length <= 2) return;
      stopAllTimers();
      labState.cpu.processes.splice(idx, 1);
      labState.cpu.tick = 0;
      refreshLabBody();
      return;
    }
    if (act === "cpu-step") {
      stopAllTimers();
      const sim = simulateCpu(labState.cpu.processes, labState.cpu.algo, labState.cpu.quantum);
      labState.cpu.tick = Math.min(sim.totalTime, labState.cpu.tick + 1);
      refreshLabBody();
      return;
    }
    if (act === "cpu-end") {
      stopAllTimers();
      labState.cpu.tick = simulateCpu(labState.cpu.processes, labState.cpu.algo, labState.cpu.quantum).totalTime;
      refreshLabBody();
      return;
    }
    if (act === "cpu-reset") {
      stopAllTimers();
      labState.cpu.tick = 0;
      refreshLabBody();
      return;
    }
    if (act === "cpu-play") {
      const st = labState.cpu;
      const sim = simulateCpu(st.processes, st.algo, st.quantum);
      if (st.playing) {
        stopAllTimers();
        refreshLabBody();
        return;
      }
      if (st.tick >= sim.totalTime) st.tick = 0;
      st.playing = true;
      refreshLabBody();
      st.timer = setInterval(() => {
        if (st.tick >= sim.totalTime) {
          stopAllTimers();
          fxSound("correct", 2);
          refreshLabBody();
          return;
        }
        st.tick += 1;
        refreshLabBody();
      }, 360);
      return;
    }

    /* Page actions */
    if (act === "page-algo") {
      stopAllTimers();
      labState.page.algo = val;
      labState.page.step = labState.page.refs.length;
      refreshLabBody();
      return;
    }
    if (act === "page-preset") {
      stopAllTimers();
      if (val === "belady") {
        labState.page.algo = "FIFO";
        labState.page.frames = 3;
        labState.page.refs = [1, 2, 3, 4, 1, 2, 5, 1, 2, 3, 4, 5];
        labState.page.step = labState.page.refs.length;
      } else if (val === "locality") {
        labState.page.refs = [7, 0, 1, 2, 0, 3, 0, 4, 2, 3, 0, 3, 2, 1, 2, 0, 1, 7];
        labState.page.step = 0;
      } else {
        labState.page.refs = Array.from({ length: 14 }, () => Math.floor(Math.random() * 6) + 1);
        labState.page.step = 0;
      }
      refreshLabBody();
      return;
    }
    if (act === "page-jump") {
      stopAllTimers();
      labState.page.step = Number(val) || 0;
      refreshLabBody();
      return;
    }
    if (act === "page-step") {
      stopAllTimers();
      labState.page.step = Math.min(labState.page.refs.length, labState.page.step + 1);
      refreshLabBody();
      return;
    }
    if (act === "page-end") {
      stopAllTimers();
      labState.page.step = labState.page.refs.length;
      refreshLabBody();
      return;
    }
    if (act === "page-reset") {
      stopAllTimers();
      labState.page.step = 0;
      refreshLabBody();
      return;
    }
    if (act === "page-apply-refs") {
      const inp = document.getElementById("page-ref-input");
      if (!inp) return;
      const nums = inp.value.trim().split(/[\s,，]+/).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 99);
      if (nums.length >= 3) {
        stopAllTimers();
        labState.page.refs = nums.slice(0, 24);
        labState.page.step = 0;
        refreshLabBody();
      }
      return;
    }
    if (act === "page-play") {
      const st = labState.page;
      if (st.playing) { stopAllTimers(); refreshLabBody(); return; }
      if (st.step >= st.refs.length) st.step = 0;
      st.playing = true;
      refreshLabBody();
      st.timer = setInterval(() => {
        if (st.step >= st.refs.length) {
          stopAllTimers();
          fxSound("correct", 2);
          refreshLabBody();
          return;
        }
        st.step += 1;
        refreshLabBody();
      }, 420);
      return;
    }

    /* Banker actions */
    if (act === "banker-preset") {
      stopAllTimers();
      const b = labState.banker;
      b.preset = val;
      b.notice = "";
      b.max = [[7, 5, 3], [3, 2, 2], [9, 0, 2], [2, 2, 2], [4, 3, 3]];
      b.alloc = [[0, 1, 0], [2, 0, 0], [3, 0, 2], [2, 1, 1], [0, 0, 2]];
      if (val === "safe") b.available = [3, 3, 2];
      else if (val === "unsafe") b.available = [1, 1, 0];
      else b.available = [2, 3, 0];
      b.trace = runBankerSafety(b.available, b.max, b.alloc);
      b.stepIndex = -1;
      refreshLabBody();
      return;
    }
    if (act === "banker-step") {
      stopAllTimers();
      const b = labState.banker;
      if (!b.trace) b.trace = runBankerSafety(b.available, b.max, b.alloc);
      b.stepIndex = Math.min(b.trace.log.length - 1, b.stepIndex + 1);
      refreshLabBody();
      return;
    }
    if (act === "banker-reset") {
      stopAllTimers();
      labState.banker.stepIndex = -1;
      labState.banker.notice = "";
      refreshLabBody();
      return;
    }
    if (act === "banker-play") {
      const b = labState.banker;
      if (b.playing) { stopAllTimers(); refreshLabBody(); return; }
      if (!b.trace) b.trace = runBankerSafety(b.available, b.max, b.alloc);
      if (b.stepIndex >= b.trace.log.length - 1) b.stepIndex = -1;
      b.playing = true;
      refreshLabBody();
      b.timer = setInterval(() => {
        if (b.stepIndex >= b.trace.log.length - 1) {
          stopAllTimers();
          fxSound(b.trace.safe ? "correct" : "wrong", 3);
          refreshLabBody();
          return;
        }
        b.stepIndex += 1;
        refreshLabBody();
      }, 620);
      return;
    }
    if (act === "banker-try") {
      stopAllTimers();
      const b = labState.banker;
      const pid = Number((document.getElementById("banker-pid") || {}).value) || 0;
      const vec = [
        Math.max(0, Number((document.getElementById("banker-a") || {}).value) || 0),
        Math.max(0, Number((document.getElementById("banker-b") || {}).value) || 0),
        Math.max(0, Number((document.getElementById("banker-c") || {}).value) || 0)
      ];
      b.reqPid = pid;
      b.reqVec = vec;
      const need = b.max[pid].map((v, j) => v - b.alloc[pid][j]);
      if (vec.some((v, j) => v > need[j])) {
        b.notice = "拒绝分配：P" + pid + " 请求 (" + vec.join(", ") + ") 超过了它的剩余需求 Need (" + need.join(", ") + ")。";
        fxSound("wrong");
        refreshLabBody();
        return;
      }
      if (vec.some((v, j) => v > b.available[j])) {
        b.notice = "进程等待：系统当前可用资源 Available (" + b.available.join(", ") + ") 不足以满足 P" + pid + " 请求 (" + vec.join(", ") + ")。";
        fxSound("wrong");
        refreshLabBody();
        return;
      }
      const nextAvail = b.available.map((v, j) => v - vec[j]);
      const nextAlloc = b.alloc.map((row, i) => i === pid ? row.map((v, j) => v + vec[j]) : row.slice());
      const test = runBankerSafety(nextAvail, b.max, nextAlloc);
      if (test.safe) {
        b.available = nextAvail;
        b.alloc = nextAlloc;
        b.trace = test;
        b.stepIndex = test.log.length - 1;
        b.notice = "批准分配！P" + pid + " 获得 (" + vec.join(", ") + ") 后系统仍处于安全态，安全序列：" + test.sequence.map((p) => "P" + p).join(" → ") + "。";
        fxSound("correct", 3);
      } else {
        b.notice = "回滚拦截！若满足 P" + pid + " 请求 (" + vec.join(", ") + ")，系统将进入不安全态，已撤销试探分配。";
        fxSound("wrong");
      }
      refreshLabBody();
      return;
    }

    /* Disk actions */
    if (act === "disk-algo") {
      stopAllTimers();
      labState.disk.algo = val;
      const sim = simulateDisk(labState.disk.start, labState.disk.queue, val, labState.disk.dir, labState.disk.maxCyl);
      labState.disk.step = sim.segments.length;
      refreshLabBody();
      return;
    }
    if (act === "disk-dir") {
      stopAllTimers();
      labState.disk.dir = labState.disk.dir > 0 ? -1 : 1;
      const sim = simulateDisk(labState.disk.start, labState.disk.queue, labState.disk.algo, labState.disk.dir, labState.disk.maxCyl);
      labState.disk.step = sim.segments.length;
      refreshLabBody();
      return;
    }
    if (act === "disk-preset") {
      stopAllTimers();
      if (val === "classic") {
        labState.disk.start = 53;
        labState.disk.queue = [98, 183, 37, 122, 14, 124, 65, 67];
      } else {
        labState.disk.start = Math.floor(Math.random() * 140) + 25;
        labState.disk.queue = Array.from({ length: 8 }, () => Math.floor(Math.random() * 195) + 2);
      }
      labState.disk.step = 0;
      refreshLabBody();
      return;
    }
    if (act === "disk-step") {
      stopAllTimers();
      const sim = simulateDisk(labState.disk.start, labState.disk.queue, labState.disk.algo, labState.disk.dir, labState.disk.maxCyl);
      labState.disk.step = Math.min(sim.segments.length, labState.disk.step + 1);
      refreshLabBody();
      return;
    }
    if (act === "disk-end") {
      stopAllTimers();
      const sim = simulateDisk(labState.disk.start, labState.disk.queue, labState.disk.algo, labState.disk.dir, labState.disk.maxCyl);
      labState.disk.step = sim.segments.length;
      refreshLabBody();
      return;
    }
    if (act === "disk-reset") {
      stopAllTimers();
      labState.disk.step = 0;
      refreshLabBody();
      return;
    }
    if (act === "disk-apply-q") {
      const inp = document.getElementById("disk-q-input");
      if (!inp) return;
      const nums = inp.value.trim().split(/[\s,，]+/).map(Number).filter((n) => Number.isFinite(n) && n >= 0 && n <= 199);
      if (nums.length >= 2) {
        stopAllTimers();
        labState.disk.queue = nums.slice(0, 14).map((n) => Math.round(n));
        labState.disk.step = 0;
        refreshLabBody();
      }
      return;
    }
    if (act === "disk-play") {
      const st = labState.disk;
      const sim = simulateDisk(st.start, st.queue, st.algo, st.dir, st.maxCyl);
      if (st.playing) { stopAllTimers(); refreshLabBody(); return; }
      if (st.step >= sim.segments.length) st.step = 0;
      st.playing = true;
      refreshLabBody();
      st.timer = setInterval(() => {
        if (st.step >= sim.segments.length) {
          stopAllTimers();
          fxSound("correct", 2);
          refreshLabBody();
          return;
        }
        st.step += 1;
        refreshLabBody();
      }, 420);
    }
  }

  function handleLabInput(el) {
    if (el.dataset.labAct === "cpu-quantum") {
      stopAllTimers();
      labState.cpu.quantum = Number(el.value) || 2;
      labState.cpu.tick = simulateCpu(labState.cpu.processes, labState.cpu.algo, labState.cpu.quantum).totalTime;
      refreshLabBody();
      return;
    }
    if (el.dataset.labAct === "cpu-scrub") {
      stopAllTimers();
      labState.cpu.tick = Number(el.value) || 0;
      refreshLabBody();
      return;
    }
    if (el.dataset.labCpuField) {
      stopAllTimers();
      const idx = Number(el.dataset.idx);
      const field = el.dataset.labCpuField;
      const v = Number(el.value);
      if (labState.cpu.processes[idx] && Number.isFinite(v)) {
        labState.cpu.processes[idx][field] = field === "burst" ? Math.max(1, Math.min(15, v)) : Math.max(0, Math.min(20, v));
        labState.cpu.tick = simulateCpu(labState.cpu.processes, labState.cpu.algo, labState.cpu.quantum).totalTime;
        refreshLabBody();
      }
      return;
    }
    if (el.dataset.labAct === "page-frames") {
      stopAllTimers();
      labState.page.frames = Number(el.value) || 3;
      labState.page.step = labState.page.refs.length;
      refreshLabBody();
      return;
    }
    if (el.dataset.labAct === "disk-start") {
      stopAllTimers();
      const v = Math.max(0, Math.min(199, Math.round(Number(el.value) || 0)));
      labState.disk.start = v;
      labState.disk.step = simulateDisk(v, labState.disk.queue, labState.disk.algo, labState.disk.dir, labState.disk.maxCyl).segments.length;
      refreshLabBody();
    }
  }

  /* --------------------------------------------------------------------------
     Map Question -> Matching Lab Tool (for smart deep-links inside Practice!)
     -------------------------------------------------------------------------- */
  function matchLabTool(q) {
    if (!q) return null;
    const text = (q.topic + " " + q.q).toLowerCase();
    if (/银行家|安全序列|安全状态|死锁避免/.test(text)) return { tool: "banker", label: "在银行家算法检测仪中推演" };
    if (/belady|页面置换|fifo|lru|opt|clock|缺页|工作集/.test(text) || q.ch === 5) return { tool: "page", label: "在页面置换沙盒中推演" };
    if (/寻道|磁道|sstf|c-scan|scan|磁盘调度/.test(text)) return { tool: "disk", label: "在磁盘寻道雷达中推演" };
    if (/调度|时间片|周转时间|fcfs|sjf|hrrn|响应比|抢占/.test(text) || q.ch === 3) return { tool: "cpu", label: "在 CPU 调度台中模拟甘特图" };
    return null;
  }

  /* ==========================================================================
     OS SCRATCHPAD & BIT/UNIT CALCULATOR DRAWER
     ========================================================================== */
  let scratchpadText = "";
  let scratchpadOpen = false;

  function ensureScratchpadEl() {
    let el = document.getElementById("scratchpad-drawer");
    if (el) return el;
    el = document.createElement("aside");
    el.id = "scratchpad-drawer";
    el.className = "scratch-drawer";
    el.setAttribute("aria-label", "操作系统演算草稿与换算器");
    el.setAttribute("aria-hidden", "true");
    el.innerHTML =
      '<div class="scratch-head">' +
        '<div><span class="mono-label">OS SCRATCHPAD · 快捷键 S</span><h3>演算纸 & 位换算器</h3></div>' +
        '<button class="icon-btn" type="button" data-scratch-close aria-label="关闭演算纸">' + icon("x") + '</button>' +
      '</div>' +
      '<div class="scratch-body">' +
        '<div class="scratch-card">' +
          '<label class="mono-label" for="scratch-calc-in">算式速算器（支持 ^ 幂次与 KB / MB / GB）</label>' +
          '<input id="scratch-calc-in" class="scratch-in" type="text" placeholder="例: 0.9*(10+100)+0.1*(10+200) 或 2^32 / 4KB" autocomplete="off" spellcheck="false">' +
          '<div class="scratch-out" id="scratch-calc-out">输入算式实时计算结果</div>' +
        '</div>' +
        '<div class="scratch-card">' +
          '<label class="mono-label" for="scratch-bit-in">地址位数 / 进制 / 存储空间换算</label>' +
          '<input id="scratch-bit-in" class="scratch-in" type="text" value="4096" placeholder="输入十进制数、0x十六进制或位数(如 12b)" autocomplete="off" spellcheck="false">' +
          '<div class="scratch-bits" id="scratch-bit-out"></div>' +
        '</div>' +
        '<div class="scratch-card">' +
          '<label class="mono-label" for="scratch-pad">自由演算草稿区</label>' +
          '<textarea id="scratch-pad" class="scratch-area" rows="5" placeholder="手算周转时间、页号 = ⌊逻辑地址 / 页大小⌋、偏移 = 逻辑地址 mod 页大小…"></textarea>' +
        '</div>' +
        '<details class="scratch-formulas">' +
          '<summary>高频 OS 考试公式速查</summary>' +
          '<ul>' +
            '<li><strong>有效访问时间 EAT</strong>：<code>α(t_tlb + t_mem) + (1−α)(t_tlb + 2·t_mem)</code></li>' +
            '<li><strong>带权周转时间</strong>：<code>W = T / T_s = (完成 − 到达) / 服务时间</code></li>' +
            '<li><strong>高响应比 HRRN</strong>：<code>R = (等待时间 + 服务时间) / 服务时间</code></li>' +
            '<li><strong>分页地址</strong>：<code>页号 P = ⌊A / L⌋</code>，<code>页内偏移 d = A mod L</code></li>' +
            '<li><strong>银行家算法</strong>：<code>Need = Max − Allocation</code></li>' +
            '<li><strong>磁盘访问时间</strong>：<code>T_seek + T_rot(半圈) + T_transfer</code></li>' +
          '</ul>' +
        '</details>' +
      '</div>';
    document.body.appendChild(el);

    el.querySelector("[data-scratch-close]").addEventListener("click", () => toggleScratchpad(false));
    const calcIn = el.querySelector("#scratch-calc-in");
    const calcOut = el.querySelector("#scratch-calc-out");
    calcIn.addEventListener("input", () => {
      const res = safeEvalMath(calcIn.value);
      if (res.ok) {
        const v = res.value;
        const pretty = Number.isInteger(v) ? v.toLocaleString("en-US") : Number(v.toFixed(6)).toString();
        calcOut.className = "scratch-out is-ok";
        calcOut.textContent = "= " + pretty;
      } else {
        calcOut.className = "scratch-out";
        calcOut.textContent = res.error;
      }
    });

    const bitIn = el.querySelector("#scratch-bit-in");
    const bitOut = el.querySelector("#scratch-bit-out");
    const updateBits = () => {
      const raw = bitIn.value.trim();
      let n = NaN;
      if (/^(\d+)\s*b(it)?s?$/i.test(raw)) {
        const bits = Math.min(50, Number(raw.match(/^(\d+)/)[1]));
        n = Math.pow(2, bits);
      } else if (/^0x[0-9a-f]+$/i.test(raw)) {
        n = parseInt(raw, 16);
      } else if (/^0b[01]+$/i.test(raw)) {
        n = parseInt(raw.slice(2), 2);
      } else {
        n = Number(raw);
      }
      if (!Number.isFinite(n) || n < 0) {
        bitOut.innerHTML = '<span>请输入非负整数、0x 十六进制或如 12b 位数</span>';
        return;
      }
      const intN = Math.floor(n);
      const log2 = intN > 0 ? Math.log2(intN) : 0;
      const fmtSize = (bytes) => {
        if (bytes >= 1073741824) return (bytes / 1073741824).toFixed(2).replace(/\.00$/, "") + " GB";
        if (bytes >= 1048576) return (bytes / 1048576).toFixed(2).replace(/\.00$/, "") + " MB";
        if (bytes >= 1024) return (bytes / 1024).toFixed(2).replace(/\.00$/, "") + " KB";
        return bytes + " B";
      };
      bitOut.innerHTML =
        '<div><small>HEX</small><strong>0x' + intN.toString(16).toUpperCase() + '</strong></div>' +
        '<div><small>BIN</small><strong>' + (intN <= 65535 ? intN.toString(2) : intN.toString(2).slice(0, 16) + "…") + '</strong></div>' +
        '<div><small>LOG₂</small><strong>' + (Number.isInteger(log2) ? "2^" + log2 : "≈ " + log2.toFixed(2) + " bit") + '</strong></div>' +
        '<div><small>SIZE</small><strong>' + fmtSize(intN) + '</strong></div>';
    };
    bitIn.addEventListener("input", updateBits);
    updateBits();

    const pad = el.querySelector("#scratch-pad");
    pad.value = scratchpadText;
    pad.addEventListener("input", () => { scratchpadText = pad.value; });
    return el;
  }

  function toggleScratchpad(force) {
    const el = ensureScratchpadEl();
    scratchpadOpen = typeof force === "boolean" ? force : !scratchpadOpen;
    el.classList.toggle("is-open", scratchpadOpen);
    el.setAttribute("aria-hidden", scratchpadOpen ? "false" : "true");
    fxSound("flip");
    if (scratchpadOpen) {
      const inp = el.querySelector("#scratch-calc-in");
      if (inp) setTimeout(() => inp.focus({ preventScroll: true }), 120);
    }
  }

  /* --------------------------------------------------------------------------
     Global delegation for Lab controls
     -------------------------------------------------------------------------- */
  document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-lab-act]");
    if (!btn) return;
    handleLabClick(btn);
  });

  document.addEventListener("input", (e) => {
    const el = e.target;
    if (!el) return;
    if (el.dataset.labAct === "cpu-quantum" || el.dataset.labAct === "cpu-scrub" || el.dataset.labAct === "page-frames") {
      handleLabInput(el);
    }
  });

  document.addEventListener("change", (e) => {
    const el = e.target;
    if (!el) return;
    if (el.dataset.labCpuField || el.dataset.labAct === "disk-start") {
      handleLabInput(el);
    }
  });

  window.KERNEL_LAB = {
    render: renderLabView,
    setTool: function (tool) {
      if (["cpu", "page", "banker", "disk"].includes(tool)) {
        stopAllTimers();
        labState.activeTool = tool;
        if (tool === "cpu") labState.cpu.tick = simulateCpu(labState.cpu.processes, labState.cpu.algo, labState.cpu.quantum).totalTime;
        if (tool === "page") labState.page.step = labState.page.refs.length;
        if (tool === "disk") labState.disk.step = simulateDisk(labState.disk.start, labState.disk.queue, labState.disk.algo, labState.disk.dir, labState.disk.maxCyl).segments.length;
      }
    },
    stop: stopAllTimers,
    matchLabTool: matchLabTool,
    toggleScratchpad: toggleScratchpad,
    isScratchpadOpen: function () { return scratchpadOpen; }
  };
})();
