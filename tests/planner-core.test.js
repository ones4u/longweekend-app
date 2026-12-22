/* LongWeekend — unit tests. Run: node tests/planner-core.test.js  (no dependencies) */
"use strict";
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const core = require(path.join(__dirname, "..", "www", "js", "planner-core.js"));
const DATA_DIR = path.join(__dirname, "..", "www", "data", "holidays");

let passed = 0;
function test(name, fn) { fn(); passed++; console.log("  ok - " + name); }
function load(iso, year) { return JSON.parse(fs.readFileSync(path.join(DATA_DIR, iso, year + ".json"), "utf8")); }
function loadAll(iso) { return [2026, 2027, 2028].map(y => load(iso, y)); }
function mapOf(iso) { return core.indexHolidays(loadAll(iso)); }
const ISOS = ["KR", "US", "GB", "JP", "CA", "AU"];

/* ---------- 1. Holiday data files ---------- */
test("18 holiday files exist (6 countries × 3 years) and pass validation", () => {
  let count = 0;
  for (const iso of ISOS) for (const y of [2026, 2027, 2028]) {
    const f = load(iso, y);
    assert.equal(f.country, iso); assert.equal(f.year, y);
    assert.deepEqual(core.validateHolidayFile(f), [], iso + " " + y);
    assert.equal(f.checked, "2026-12-22");
    assert.ok(f.sources.length >= 1);
    count++;
  }
  assert.equal(count, 18);
});
test("status: official vs estimated per country/year", () => {
  const expect = {
    KR: { 2026: "official", 2027: "official", 2028: "estimated" },
    US: { 2026: "official", 2027: "official", 2028: "official" },
    GB: { 2026: "official", 2027: "official", 2028: "official" },
    JP: { 2026: "official", 2027: "official", 2028: "estimated" },
    CA: { 2026: "official", 2027: "estimated", 2028: "estimated" },
    AU: { 2026: "official", 2027: "official", 2028: "estimated" }
  };
  for (const iso of ISOS) for (const y of [2026, 2027, 2028]) assert.equal(load(iso, y).status, expect[iso][y], iso + " " + y);
});
test("holiday counts per country/year", () => {
  const counts = { KR: [22, 24, 18], US: [11, 12, 10], GB: [8, 8, 8], JP: [18, 17, 16], CA: [13, 15, 15], AU: [12, 13, 11] };
  ISOS.forEach((iso, i) => [2026, 2027, 2028].forEach((y, j) => assert.equal(load(iso, y).holidays.length, counts[iso][j], iso + " " + y)));
});
test("every holiday date matches its weekday (UTC calendar)", () => {
  for (const iso of ISOS) for (const y of [2026, 2027, 2028]) for (const h of load(iso, y).holidays) {
    assert.equal(h.weekday, core.weekdayLabel(h.date, "en"), iso + " " + h.date);
  }
});
test("spot checks: KR 2027 has 7 substitutes incl. 설날 2/9, 노동절 5/3, 제헌절 7/19; JP 2027 Golden Week; US 2027 includes Dec 31; GB 2027 Christmas substitute", () => {
  const kr = load("KR", 2027).holidays;
  const subs = kr.filter(h => h.substitute).map(h => h.date);
  assert.deepEqual(subs, ["2027-02-09", "2027-05-03", "2027-07-19", "2027-08-16", "2027-10-04", "2027-10-11", "2027-12-27"]);
  assert.ok(kr.some(h => h.date === "2027-05-13" && /부처님/.test(h.localName)));
  const jp = load("JP", 2027).holidays.map(h => h.date);
  for (const d of ["2027-04-29", "2027-05-03", "2027-05-04", "2027-05-05"]) assert.ok(jp.includes(d), d);
  assert.ok(load("US", 2027).holidays.some(h => h.date === "2027-12-31" && h.substitute));
  assert.ok(load("GB", 2027).holidays.some(h => h.date === "2027-12-27" && h.substitute && /Christmas/.test(h.name)));
  assert.ok(load("KR", 2026).holidays.some(h => h.date === "2026-05-01" && /Labour/.test(h.name)));
  assert.ok(load("JP", 2026).holidays.some(h => h.date === "2026-09-22" && h.type === "public"));
});

/* ---------- 2. Date helpers ---------- */
test("date helpers: addDays, diffDays, weekday, weekendSet", () => {
  assert.equal(core.addDays("2027-12-31", 1), "2028-01-01");
  assert.equal(core.addDays("2028-02-28", 1), "2028-02-29"); // leap year
  assert.equal(core.diffDays("2027-05-01", "2027-05-09"), 8);
  assert.equal(core.weekdayIdx("2027-01-01"), 5); // Friday
  assert.equal(core.weekdayLabel("2027-01-01", "ko"), "금");
  const wk = core.weekendSet(["Sat", "Sun"]);
  assert.equal(wk[6], true); assert.equal(wk[0], true); assert.equal(wk[5], undefined);
});

/* ---------- 3. Synthetic optimizer cases ---------- */
const hol = (date, name) => ({ date, name: name || "Holiday", localName: name || "Holiday", type: "public", weekday: core.weekdayLabel(date, "en") });
function mapFrom(entries) { return core.indexHolidays([{ country: "XX", year: 2027, status: "official", holidays: entries }]); }

test("synthetic: single Wednesday holiday (2027-06-16) — budget 2 gives 5-day windows on both sides; budget 4 gives 9 days", () => {
  const m = mapFrom([hol("2027-06-16", "Wed Holiday")]);
  const w0 = core.topWindows(core.buildWindows(2027, m, 0), 3);
  assert.equal(w0[0].totalDays, 1); assert.equal(w0[0].ptoDays, 0);
  const w2 = core.topWindows(core.buildWindows(2027, m, 2), 3);
  assert.equal(w2[0].totalDays, 5); assert.equal(w2[0].ptoDays, 2);
  assert.deepEqual(w2.map(w => w.totalDays + "/" + w.ptoDays).slice(0, 2).sort(), ["5/2", "5/2"]);
  const starts = w2.filter(w => w.totalDays === 5 && w.ptoDays === 2).map(w => w.start).sort();
  assert.deepEqual(starts, ["2027-06-12", "2027-06-16"]);
  const w4 = core.topWindows(core.buildWindows(2027, m, 4), 3);
  assert.equal(w4[0].totalDays, 9); assert.equal(w4[0].start, "2027-06-12"); assert.equal(w4[0].end, "2027-06-20");
  assert.equal(w4[0].ptoDays, 4); assert.equal(w4[0].efficiency, 2.25);
});
test("synthetic: budget 1 cannot bridge Mon–Tue (2 workdays) — stays at 1-day holiday or adjacent weekend", () => {
  const m = mapFrom([hol("2027-06-16", "Wed Holiday")]);
  const w1 = core.topWindows(core.buildWindows(2027, m, 1), 5);
  assert.ok(w1.every(w => w.ptoDays <= 1));
  assert.ok(w1.every(w => w.totalDays <= 3));
});
test("synthetic: two holidays bridge into one window; overlapping windows never double-count in bestPlan", () => {
  // Holidays on Tue 2027-06-15 and Thu 2027-06-17 → Sat 12 – Sun 20 is 9 days with 3 workdays (Mon 14, Wed 16, Fri 18)
  const m = mapFrom([hol("2027-06-15", "Tue"), hol("2027-06-17", "Thu")]);
  const ws = core.buildWindows(2027, m, 3);
  const best = ws.filter(w => w.totalDays === 9 && w.ptoDays === 3);
  assert.equal(best.length, 1);
  assert.equal(best[0].start, "2027-06-12"); assert.equal(best[0].end, "2027-06-20");
  assert.deepEqual(best[0].ptoDates, ["2027-06-14", "2027-06-16", "2027-06-18"]);
  const plan = core.bestPlan(ws, 3);
  assert.equal(plan.totalRestDays, 9); assert.equal(plan.ptoUsed, 3);
  // invariant for every budget: chosen windows do not overlap and respect budget
  for (const b of [0, 1, 2, 3, 5, 10]) {
    const pl = core.bestPlan(ws, b);
    assert.ok(pl.ptoUsed <= b);
    for (let i = 1; i < pl.windows.length; i++) assert.ok(pl.windows[i - 1].end < pl.windows[i].start, "overlap at b=" + b);
  }
});
test("synthetic: window invariants — totalDays = ptoDays + weekendDays + distinct holiday dates; ptoDates count matches", () => {
  for (const iso of ISOS) {
    const m = mapOf(iso);
    for (const b of [0, 1, 3, 5, 15]) {
      for (const w of core.buildWindows(2027, m, b)) {
        assert.equal(w.ptoDates.length, w.ptoDays);
        const holDates = new Set(w.holidays.map(h => h.date));
        assert.equal(w.totalDays, w.ptoDays + w.weekendDays + holDates.size, iso + " " + w.start + " b=" + b);
        assert.equal(w.totalDays, core.diffDays(w.start, w.end) + 1);
        assert.ok(w.totalDays >= 1 && w.ptoDays <= b);
      }
    }
  }
});
test("year boundary: US 2027 Dec 31 (New Year 2028 observed) creates a cross-year window Dec 31 – Jan 2", () => {
  const ws = core.buildWindows(2027, mapOf("US"), 0);
  const w = ws.find(x => x.start === "2027-12-31");
  assert.ok(w, "Dec 31 window");
  assert.equal(w.end, "2028-01-02"); assert.equal(w.totalDays, 3); assert.equal(w.crossesYear, true);
});
test("no holiday-like windows without a holiday (plain weekends excluded)", () => {
  const ws = core.buildWindows(2027, mapOf("KR"), 3);
  for (const w of ws) assert.ok(w.holidays.length > 0, w.start + "~" + w.end);
});

/* ---------- 4. Real data: known results ---------- */
test("KR 2027 budget 0 → 설날 4-day (Feb 6–9) is the longest free break", () => {
  const top = core.topWindows(core.buildWindows(2027, mapOf("KR"), 0), 3);
  assert.equal(top[0].start, "2027-02-06"); assert.equal(top[0].end, "2027-02-09");
  assert.equal(top[0].totalDays, 4); assert.equal(top[0].ptoDays, 0);
});
test("KR 2027 budget 3 → Top 3 are 9-day breaks: Sep 11–19 (2 PTO, 4.5), Feb 6–14 (3), May 1–9 (3)", () => {
  const top = core.topWindows(core.buildWindows(2027, mapOf("KR"), 3), 3);
  assert.equal(top.length, 3);
  assert.ok(top.every(w => w.totalDays === 9));
  const sep = top.find(w => w.start === "2027-09-11");
  assert.ok(sep); assert.equal(sep.end, "2027-09-19"); assert.equal(sep.ptoDays, 2); assert.equal(sep.efficiency, 4.5);
  assert.deepEqual(sep.ptoDates, ["2027-09-13", "2027-09-17"]);
  const feb = top.find(w => w.start === "2027-02-06"); assert.ok(feb); assert.equal(feb.end, "2027-02-14"); assert.equal(feb.ptoDays, 3);
  const may = top.find(w => w.start === "2027-05-01"); assert.ok(may); assert.equal(may.end, "2027-05-09"); assert.equal(may.ptoDays, 3);
});
test("JP 2027 budget 3 → Apr 29 – May 9 (11 days, 3 PTO)", () => {
  const top = core.topWindows(core.buildWindows(2027, mapOf("JP"), 3), 3);
  assert.equal(top[0].start, "2027-04-29"); assert.equal(top[0].end, "2027-05-09");
  assert.equal(top[0].totalDays, 11); assert.equal(top[0].ptoDays, 3);
  assert.ok(top[0].holidays.some(h => /昭和/.test(h.localName)));
});
test("GB 2027 budget 3 → Christmas–New Year 10-day windows on both ends", () => {
  const top = core.topWindows(core.buildWindows(2027, mapOf("GB"), 3), 3);
  const days = top.filter(w => w.totalDays === 10 && w.ptoDays === 3).map(w => w.start + "~" + w.end);
  assert.ok(days.includes("2026-12-25~2027-01-03"));
  assert.ok(days.includes("2027-12-25~2028-01-03"));
});
test("US 2027 budget 5 → 10-day options around Christmas and New Year (4 PTO)", () => {
  const top = core.topWindows(core.buildWindows(2027, mapOf("US"), 5), 3);
  assert.equal(top[0].totalDays, 10); assert.equal(top[0].ptoDays, 4);
  const starts = top.filter(w => w.totalDays === 10).map(w => w.start);
  assert.ok(starts.includes("2026-12-25")); assert.ok(starts.includes("2027-12-24"));
});
test("budget 0..15 works for every country/year without errors and bestPlan ≥ best single window", () => {
  for (const iso of ISOS) for (const y of [2026, 2027, 2028]) {
    const m = core.indexHolidays(loadAll(iso));
    for (const b of [0, 1, 2, 3, 5, 10, 15]) {
      const ws = core.buildWindows(y, m, b);
      assert.ok(ws.length > 0, iso + " " + y + " b=" + b);
      const plan = core.bestPlan(ws, b);
      const top1 = core.topWindows(ws, 1)[0];
      assert.ok(plan.totalRestDays >= top1.totalDays, iso + " " + y + " b=" + b);
      assert.ok(plan.ptoUsed <= b);
    }
  }
});
test("sorting modes: total (default), efficiency, date", () => {
  const ws = core.buildWindows(2027, mapOf("KR"), 5);
  const byDate = core.sortWindows(ws, "date");
  for (let i = 1; i < byDate.length; i++) assert.ok(byDate[i - 1].start <= byDate[i].start);
  const byEff = core.sortWindows(ws, "efficiency");
  for (let i = 1; i < byEff.length; i++) assert.ok(byEff[i - 1].efficiency >= byEff[i].efficiency);
  const byTotal = core.sortWindows(ws, "total");
  for (let i = 1; i < byTotal.length; i++) assert.ok(byTotal[i - 1].totalDays >= byTotal[i].totalDays);
});
test("bestPlan KR 2027 budget 3 uses at most 3 PTO and chooses non-overlapping windows", () => {
  const ws = core.buildWindows(2027, mapOf("KR"), 3);
  const plan = core.bestPlan(ws, 3);
  assert.ok(plan.ptoUsed <= 3);
  assert.ok(plan.windows.length >= 1);
  for (let i = 1; i < plan.windows.length; i++) assert.ok(plan.windows[i - 1].end < plan.windows[i].start);
  const ptoWindows = plan.windows.filter(w => w.ptoDays > 0);
  assert.ok(ptoWindows.some(w => w.start === "2027-09-11" && w.ptoDays === 2));
});

/* ---------- 5. Reasons / share text ---------- */
test("reasonText & shareText include holiday names, dates, PTO and URL (KO/EN)", () => {
  const w = core.topWindows(core.buildWindows(2027, mapOf("KR"), 3), 1)[0];
  const ko = core.reasonText(w, "ko");
  assert.ok(ko.includes("추석") && ko.includes("연차 2일"));
  const en = core.reasonText(w, "en");
  assert.ok(en.includes("Chuseok") && en.includes("2 PTO days"));
  const shKo = core.shareText(w, { lang: "ko", countryName: "대한민국", year: 2027, status: "official" });
  assert.ok(shKo.includes("2027-09-11") && shKo.includes("총 9일") && shKo.includes("ones4u.github.io/longweekend-app"));
  const shEn = core.shareText(w, { lang: "en", countryName: "South Korea", year: 2027, status: "estimated" });
  assert.ok(shEn.includes("9 days off") && shEn.includes("estimated"));
  assert.ok(core.dateRangeLabel(w, "ko").includes("2027-09-11 (토)"));
});

/* ---------- 6. Team analysis ---------- */
test("teamAnalysis KR+US 2027: common holidays Jan 1 & Oct 11; gaps exist; monthly matrix sums to holiday counts", () => {
  const ta = core.teamAnalysis({ KR: loadAll("KR"), US: loadAll("US") }, 2027);
  assert.deepEqual(ta.common.map(c => c.date), ["2027-01-01", "2027-10-11"]);
  assert.ok(ta.gaps.length > 10);
  const g = ta.gaps.find(x => x.date === "2027-01-18");
  assert.deepEqual(g.off, ["US"]); assert.deepEqual(g.working, ["KR"]);
  const krSum = ta.monthCount.KR.reduce((a, b) => a + b, 0);
  assert.equal(krSum, load("KR", 2027).holidays.length);
  const usSum = ta.monthCount.US.reduce((a, b) => a + b, 0);
  assert.equal(usSum, load("US", 2027).holidays.length);
});
test("teamAnalysis 3 countries (KR+JP+US): common days shrink and gaps include 2-off/1-working days", () => {
  const ta = core.teamAnalysis({ KR: loadAll("KR"), JP: loadAll("JP"), US: loadAll("US") }, 2027);
  assert.ok(ta.common.every(c => Object.keys(c.names).length === 3));
  assert.ok(ta.common.some(c => c.date === "2027-01-01"));
  assert.ok(ta.gaps.some(g => g.off.length === 2 && g.working.length === 1));
  assert.equal(ta.isos.length, 3);
});

console.log("\nLongWeekend core: " + passed + " tests passed");
