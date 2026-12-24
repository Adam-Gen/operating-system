// Run from the project root: node tools/validate-bank.js
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.resolve(__dirname, "..");
const ctx = { window: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(root, "data", "chapters.js"), "utf8"), ctx);
for (let i = 1; i <= 8; i++) {
  vm.runInContext("var OS_BANK = window.OS_BANK;\n" + fs.readFileSync(path.join(root, "data", "ch" + i + ".js"), "utf8"), ctx);
}
vm.runInContext("var OS_BANK = window.OS_BANK;\n" + fs.readFileSync(path.join(root, "data", "homework.js"), "utf8"), ctx);

const bank = ctx.window.OS_BANK;
const questions = bank.questions;
const errors = [];
const ids = new Set();
const PPT_DECKS = {
  1: ["操作系统引论", 51],
  2: ["进程的基本概念", 31],
  3: ["进程同步", 30],
  4: ["经典进程同步问题", 21],
  5: ["进程通信线程", 29],
  6: ["处理机调度与死锁1", 31],
  7: ["处理机调度与死锁2", 27],
  8: ["处理机调度与死锁3", 29],
  9: ["复习1", 27],
  10: ["存储器管理1", 30],
  11: ["存储器管理2", 31],
  12: ["存储器管理3", 30],
  13: ["存储器管理4", 28],
  14: ["复习2", 21],
  15: ["输入输出系统1", 31],
  16: ["输入输出系统2", 30],
  17: ["文件管理1", 29],
  18: ["文件管理2", 31],
  19: ["文件管理3", 31],
  20: ["文件管理4", 31],
  21: ["复习3", 27],
  22: ["复习4", 12]
};

for (const q of questions) {
  if (ids.has(q.id)) errors.push("duplicate id: " + q.id);
  ids.add(q.id);
  for (const key of ["id", "ch", "topic", "type", "diff", "q", "exp", "src", "ppt"]) {
    if (q[key] === undefined) errors.push(q.id + ": missing " + key);
  }
  if (typeof q.ppt !== "string" || !q.ppt.trim()) {
    errors.push(q.id + ": empty ppt");
  } else {
    const pptRefs = [...q.ppt.matchAll(/第(\d+)讲《([^》]+)》p\.([0-9–、-]+)/g)];
    if (!pptRefs.length) errors.push(q.id + ": ppt missing lecture/page ref");
    for (const [, lecStr, title, pageBlob] of pptRefs) {
      const meta = PPT_DECKS[Number(lecStr)];
      if (!meta) errors.push(q.id + ": ppt unknown lecture " + lecStr);
      else {
        if (meta[0] !== title) errors.push(q.id + ": ppt title mismatch " + title);
        for (const pm of pageBlob.matchAll(/\d+/g)) {
          const p = Number(pm[0]);
          if (p < 1 || p > meta[1]) errors.push(q.id + ": ppt page out of range " + lecStr + ":" + p);
        }
      }
    }
    for (const [, lecStr, pageBlob] of q.ppt.matchAll(/第(\d+)讲\s+p\.([0-9–、-]+)/g)) {
      const meta = PPT_DECKS[Number(lecStr)];
      if (!meta) errors.push(q.id + ": ppt unknown bare lecture " + lecStr);
      else {
        for (const pm of pageBlob.matchAll(/\d+/g)) {
          const p = Number(pm[0]);
          if (p < 1 || p > meta[1]) errors.push(q.id + ": ppt bare page out of range " + lecStr + ":" + p);
        }
      }
    }
  }
  if (!["single", "multi", "judge", "fill", "sort"].includes(q.type)) errors.push(q.id + ": unknown type");
  if (q.ch < 1 || q.ch > 8) errors.push(q.id + ": bad chapter");
  if (q.diff < 1 || q.diff > 3) errors.push(q.id + ": bad difficulty");
  if (!Array.isArray(q.opts)) errors.push(q.id + ": opts");
  if (q.type === "fill") {
    if (!Array.isArray(q.blanks) || !q.blanks.length) errors.push(q.id + ": blanks");
    if (q.blankLabels && (q.blankLabels.length !== q.blanks.length || q.blankLabels.some((label) => !label.trim()))) {
      errors.push(q.id + ": invalid blank labels");
    }
    for (const accepted of q.blanks || []) {
      if (!Array.isArray(accepted) || !accepted.length || accepted.some((x) => !String(x).trim())) errors.push(q.id + ": bad blank answer");
    }
  } else if (q.type === "sort") {
    if (!Array.isArray(q.opts) || q.opts.length < 2) errors.push(q.id + ": opts");
    if (!Array.isArray(q.a) || q.a.length !== q.opts.length) errors.push(q.id + ": sort answer length");
    if (new Set(q.a || []).size !== (q.a || []).length) errors.push(q.id + ": sort answer duplicates");
    for (const answer of q.a || []) {
      if (answer < 0 || answer >= q.opts.length) errors.push(q.id + ": answer out of range");
    }
  } else {
    if (!Array.isArray(q.opts) || q.opts.length < 2) errors.push(q.id + ": opts");
    if (!Array.isArray(q.a) || !q.a.length) errors.push(q.id + ": a");
    for (const answer of q.a || []) {
      if (answer < 0 || answer >= q.opts.length) errors.push(q.id + ": answer out of range");
    }
    if (q.type === "single" && q.a.length !== 1) errors.push(q.id + ": single must have one answer");
    if (q.type === "multi" && q.a.length < 2) errors.push(q.id + ": multi must have at least two answers");
    if (q.type === "judge" && (q.opts.length !== 2 || q.a.length !== 1)) errors.push(q.id + ": judge format");
  }
}

for (const [set, count] of [[5, 20], [6, 24]]) {
  const items = questions.filter((q) => q.id.startsWith("hw" + set + "-"));
  if (items.length !== count || items.reduce((sum, q) => sum + q.score, 0) !== 100) {
    errors.push("hw" + set + ": unexpected question count or total points");
  }
  items.forEach((q, i) => {
    if (q.suite !== "homework" || q.id !== "hw" + set + "-" + String(i + 1).padStart(2, "0") ||
        !q.src.includes("练习" + set + "-") || !q.src.includes("第 " + (i + 1) + " 题 · " + q.score + " 分")) {
      errors.push(q.id + ": inconsistent homework source");
    }
  });
}

const slideIndex = fs.readFileSync(path.join(root, "data", "slide-exercises.md"), "utf8");
const slideRows = [...slideIndex.matchAll(/^\| 第 (\d+) 讲 \| (\d+)(?:–\d+)? \| [^|]+ \| (c\d+-\d+) \|/gm)];
const pages = new Map(slideRows.map(([, lecture, page, id]) => [id, lecture + ":" + page]));
const slides = questions.filter((q) => q.slide);
if (slideRows.length !== 56 || pages.size !== 56 || new Set(pages.values()).size !== 56 || slides.length !== 56) {
  errors.push("expected 56 unique slide exercises and matching index entries");
}
for (const [lecture, count] of [[4, 1], [8, 1], [9, 19], [14, 13], [21, 22]]) {
  if (slides.filter((q) => q.slide[0] === lecture).length !== count) errors.push("unexpected exercise count for lecture " + lecture);
}
for (const q of slides) {
  if (!Array.isArray(q.slide) || q.slide.length !== 2 || !q.slide.every(Number.isInteger) ||
      pages.get(q.id) !== q.slide.join(":") || q.suite === "homework" ||
      !new RegExp("第" + q.slide[0] + "讲 p\\." + q.slide[1] + "(?!\\d)").test(q.src)) {
    errors.push(q.id + ": slide source mismatch");
  }
}

const byCh = {};
const byType = {};
for (const q of questions) {
  byCh[q.ch] = (byCh[q.ch] || 0) + 1;
  byType[q.type] = (byType[q.type] || 0) + 1;
}
console.log(JSON.stringify({ total: questions.length, pptChecked: questions.filter((q) => typeof q.ppt === "string" && q.ppt.trim()).length, byCh, byType, errors }, null, 2));
if (errors.length) process.exit(1);
