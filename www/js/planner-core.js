/* LongWeekend — core engine (no dependencies; works in browser + Node)
 * PTO bridge optimizer + team holiday overlap analysis.
 * Holidays come from bundled data/holidays/{ISO}/{YYYY}.json (checked 2026-12-22).
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.LongWeekendCore = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var COUNTRIES = [
    { iso: "KR", name: "South Korea", nameKo: "대한민국", years: [2026, 2027, 2028] },
    { iso: "US", name: "United States", nameKo: "미국", years: [2026, 2027, 2028] },
    { iso: "GB", name: "United Kingdom", nameKo: "영국", years: [2026, 2027, 2028] },
    { iso: "JP", name: "Japan", nameKo: "일본", years: [2026, 2027, 2028] },
    { iso: "CA", name: "Canada", nameKo: "캐나다", years: [2026, 2027, 2028] },
    { iso: "AU", name: "Australia", nameKo: "호주", years: [2026, 2027, 2028] }
  ];
  var DEFAULT_YEAR = 2027;
  var WEEKDAY_KO = ["일", "월", "화", "수", "목", "금", "토"];
  var WEEKDAY_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  var WEEKEND_MAP = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

  /* ---------------- date helpers (UTC, no DST issues) ---------------- */
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function toDate(str) { var p = String(str).split("-"); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); }
  function fmt(d) { return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate()); }
  function addDays(str, n) { var d = toDate(str); d.setUTCDate(d.getUTCDate() + n); return fmt(d); }
  function diffDays(a, b) { return Math.round((toDate(b) - toDate(a)) / 86400000); }
  function weekdayIdx(str) { return toDate(str).getUTCDay(); }
  function weekdayLabel(str, lang) { var i = weekdayIdx(str); return lang === "ko" ? WEEKDAY_KO[i] : WEEKDAY_EN[i]; }
  function weekendSet(weekend) {
    var set = {};
    var arr = weekend && weekend.length ? weekend : ["Sat", "Sun"];
    for (var i = 0; i < arr.length; i++) if (arr[i] in WEEKEND_MAP) set[WEEKEND_MAP[arr[i]]] = true;
    return set;
  }

  /* ---------------- holiday index ---------------- */
  /* Accepts an array of holiday-file objects (from data/holidays/*.json or merged). Returns {date: [entries]}. */
  function indexHolidays(files) {
    var map = {};
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      if (!f || !f.holidays) continue;
      for (var j = 0; j < f.holidays.length; j++) {
        var h = f.holidays[j];
        if (h.type === "observance") continue; // not a day off
        var e = { date: h.date, name: h.name, localName: h.localName || h.name, type: h.type || "public", substitute: !!h.substitute, regional: h.regional || null, note: h.note || "", country: f.country, year: f.year, status: f.status };
        (map[h.date] = map[h.date] || []).push(e);
      }
    }
    return map;
  }
  function isHoliday(date, map) { return !!(map && map[date] && map[date].length); }
  function isRestDay(date, map, wk) {
    var idx = weekdayIdx(date);
    return !!wk[idx] || isHoliday(date, map);
  }

  /* ---------------- PTO window optimizer ---------------- */
  /* All maximal rest windows that bridge workdays with at most `budget` PTO days.
   * Range: Dec 20 of previous year .. Jan 10 of next year so year-boundary trips are found;
   * a window must include at least one day inside `year`. */
  function buildWindows(year, holidayMap, budget, weekend) {
    budget = Math.max(0, Math.min(30, parseInt(budget, 10) || 0));
    var wk = weekendSet(weekend);
    var rangeStart = (year - 1) + "-12-20";
    var rangeEnd = (year + 1) + "-01-10";
    var days = [];
    for (var d = rangeStart; d <= rangeEnd; d = addDays(d, 1)) days.push(d);
    var yearStart = year + "-01-01", yearEnd = year + "-12-31";
    var windows = [];
    var seen = {};
    for (var s = 0; s < days.length; s++) {
      if (!isRestDay(days[s], holidayMap, wk)) continue;
      var workdays = [], lastRest = -1, lastCost = -1;
      for (var e = s; e < days.length; e++) {
        var day = days[e];
        if (isRestDay(day, holidayMap, wk)) {
          lastRest = e; lastCost = workdays.length;
          if (workdays.length > budget) break;
        } else {
          workdays.push(day);
          if (workdays.length > budget) break;
        }
      }
      if (lastRest < s) continue;
      var start = days[s], end = days[lastRest];
      if (end < yearStart || start > yearEnd) continue; // must overlap the target year
      var key = start + "|" + end;
      if (seen[key]) continue;
      seen[key] = true;
      var ptoDates = [];
      for (var k = s; k <= lastRest; k++) if (!isRestDay(days[k], holidayMap, wk)) ptoDates.push(days[k]);
      var totalDays = lastRest - s + 1;
      var ptoDays = ptoDates.length;
      if (ptoDays > budget) continue;
      var holSet = {}, holList = [];
      for (var m = s; m <= lastRest; m++) {
        if (isHoliday(days[m], holidayMap) && !holSet[days[m]]) {
          holSet[days[m]] = true;
          var hs = holidayMap[days[m]];
          for (var z = 0; z < hs.length; z++) holList.push(hs[z]);
        }
      }
      if (!holList.length) continue; // plain weekends without any holiday are not plan candidates
      windows.push({
        start: start, end: end, totalDays: totalDays, ptoDays: ptoDays, ptoDates: ptoDates,
        efficiency: ptoDays > 0 ? Math.round((totalDays / ptoDays) * 100) / 100 : Infinity,
        holidays: holList, weekendDays: totalDays - ptoDays - Object.keys(holSet).length,
        crossesYear: start.slice(0, 4) !== end.slice(0, 4)
      });
    }
    // drop dominated windows (inside a longer window that costs no more PTO)
    var kept = [];
    for (var a = 0; a < windows.length; a++) {
      var w = windows[a], dominated = false;
      for (var b = 0; b < windows.length; b++) {
        if (a === b) continue;
        var o = windows[b];
        if (o.totalDays > w.totalDays && o.ptoDays <= w.ptoDays && o.start <= w.start && o.end >= w.end) { dominated = true; break; }
      }
      if (!dominated) kept.push(w);
    }
    return kept;
  }

  function sortWindows(windows, mode) {
    var arr = windows.slice();
    if (mode === "efficiency") {
      arr.sort(function (a, b) { return (b.efficiency === a.efficiency ? (b.totalDays - a.totalDays) : (b.efficiency - a.efficiency)) || (a.start < b.start ? -1 : 1); });
    } else if (mode === "date") {
      arr.sort(function (a, b) { return a.start < b.start ? -1 : (a.start > b.start ? 1 : (b.totalDays - a.totalDays)); });
    } else { // "total" (default)
      arr.sort(function (a, b) {
        if (b.totalDays !== a.totalDays) return b.totalDays - a.totalDays;
        if (b.efficiency !== a.efficiency) return b.efficiency - a.efficiency;
        return a.start < b.start ? -1 : 1;
      });
    }
    return arr;
  }
  function topWindows(windows, n) { return sortWindows(windows, "total").slice(0, n || 3); }

  /* Best combination of non-overlapping windows within the PTO budget (weighted interval DP). */
  function bestPlan(windows, budget) {
    budget = Math.max(0, Math.min(30, parseInt(budget, 10) || 0));
    var ws = windows.slice().sort(function (a, b) { return a.end < b.end ? -1 : (a.end > b.end ? 1 : (a.start < b.start ? -1 : 1)); });
    var n = ws.length;
    var prev = [];
    for (var i = 0; i < n; i++) {
      var p = -1;
      for (var j = i - 1; j >= 0; j--) { if (ws[j].end < ws[i].start) { p = j; break; } }
      prev.push(p);
    }
    var dp = []; // dp[i][b] = {days, pto, count}
    for (var a = 0; a <= n; a++) { dp.push([]); for (var b = 0; b <= budget; b++) dp[a].push({ days: 0, pto: 0, count: 0, take: false }); }
    for (var ii = 1; ii <= n; ii++) {
      var w = ws[ii - 1];
      for (var bb = 0; bb <= budget; bb++) {
        var skip = dp[ii - 1][bb];
        var best = { days: skip.days, pto: skip.pto, count: skip.count, take: false };
        if (w.ptoDays <= bb) {
          var base = dp[prev[ii - 1] + 1][bb - w.ptoDays];
          var candDays = base.days + w.totalDays;
          var candPto = base.pto + w.ptoDays;
          if (candDays > best.days || (candDays === best.days && candPto < best.pto)) {
            best = { days: candDays, pto: candPto, count: base.count + 1, take: true };
          }
        }
        dp[ii][bb] = best;
      }
    }
    var chosen = [];
    var curI = n, curB = budget;
    while (curI > 0) {
      if (dp[curI][curB].take) {
        chosen.unshift(ws[curI - 1]);
        curB -= ws[curI - 1].ptoDays;
        curI = prev[curI - 1] + 1;
      } else curI -= 1;
    }
    var totalDays = 0, ptoUsed = 0;
    for (var c = 0; c < chosen.length; c++) { totalDays += chosen[c].totalDays; ptoUsed += chosen[c].ptoDays; }
    return { windows: chosen, totalRestDays: totalDays, ptoUsed: ptoUsed, efficiency: ptoUsed > 0 ? Math.round((totalDays / ptoUsed) * 100) / 100 : null };
  }

  /* ---------------- reasons / share text ---------------- */
  function shortDate(date, lang) { var p = date.split("-"); return lang === "ko" ? (+p[1]) + "월 " + (+p[2]) + "일" : (+p[1]) + "/" + (+p[2]); }
  function dateRangeLabel(win, lang) {
    return win.start + " (" + weekdayLabel(win.start, lang) + ") ~ " + win.end + " (" + weekdayLabel(win.end, lang) + ")";
  }
  function reasonText(win, lang) {
    var names = [], seen = {};
    for (var i = 0; i < win.holidays.length; i++) {
      var h = win.holidays[i], nm = lang === "ko" ? h.localName : h.name;
      if (!seen[h.date]) { seen[h.date] = true; names.push(nm + "(" + shortDate(h.date, lang) + ")"); }
    }
    var ptoStr = win.ptoDates.map(function (d) { return shortDate(d, lang); }).join(", ");
    if (lang === "ko") {
      if (win.ptoDays === 0) return (names.length ? names.join(" · ") : "주말") + "만으로 " + win.totalDays + "일 연휴";
      return (names.length ? names.join(" · ") + " + " : "주말 + ") + "연차 " + win.ptoDays + "일(" + ptoStr + ")";
    }
    if (win.ptoDays === 0) return (names.length ? names.join(" · ") : "Weekend") + " — " + win.totalDays + " days off with no PTO";
    return (names.length ? names.join(" · ") + " + " : "Weekend + ") + win.ptoDays + " PTO day" + (win.ptoDays > 1 ? "s" : "") + " (" + ptoStr + ")";
  }
  function shareText(plan, opts) {
    // plan: window object; opts: {lang, countryName, year, ptoBudget}
    var lang = opts.lang || "en";
    if (lang === "ko") {
      return "🌴 " + opts.countryName + " " + opts.year + " 황금연휴 추천\n" +
        "📅 " + dateRangeLabel(plan, "ko") + " — 총 " + plan.totalDays + "일 휴식\n" +
        "🏖 연차 " + plan.ptoDays + "일" + (plan.ptoDays ? " · 효율 " + plan.efficiency : "") + "\n" +
        "이유: " + reasonText(plan, "ko") + "\n" +
        (opts.status === "estimated" ? "※ 추정 공휴일 기준 — 확정 시 변경될 수 있습니다.\n" : "") +
        "LongWeekend로 계산 · https://ones4u.github.io/longweekend-app/";
    }
    return "🌴 Long weekend pick: " + opts.countryName + " " + opts.year + "\n" +
      "📅 " + dateRangeLabel(plan, "en") + " — " + plan.totalDays + " days off\n" +
      "🏖 " + plan.ptoDays + " PTO day" + (plan.ptoDays === 1 ? "" : "s") + (plan.ptoDays ? " · efficiency " + plan.efficiency : "") + "\n" +
      "Why: " + reasonText(plan, "en") + "\n" +
      (opts.status === "estimated" ? "Note: estimated holiday dates — may change when officially confirmed.\n" : "") +
      "Calculated with LongWeekend · https://ones4u.github.io/longweekend-app/";
  }

  /* ---------------- team overlap analysis ---------------- */
  /* filesByCountry: {KR: [holidayFile...], US: [...]} for one year. Returns common days, gaps, monthly matrix. */
  function teamAnalysis(filesByCountry, year) {
    var isos = Object.keys(filesByCountry);
    var mapByIso = {};
    var monthCount = {};
    for (var i = 0; i < isos.length; i++) {
      var iso = isos[i];
      var files = (filesByCountry[iso] || []).filter(function (f) { return !year || f.year === year; });
      mapByIso[iso] = indexHolidays(files);
      var mc = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
      for (var k = 0; k < files.length; k++) {
        for (var j = 0; j < files[k].holidays.length; j++) {
          var h = files[k].holidays[j];
          if (h.type === "observance") continue;
          if (!year || +h.date.slice(0, 4) === year) mc[+h.date.slice(5, 7) - 1]++;
        }
      }
      monthCount[iso] = mc;
    }
    var allDates = {};
    for (var a = 0; a < isos.length; a++) {
      var m = mapByIso[isos[a]];
      for (var dt in m) if (m.hasOwnProperty(dt)) { if (!year || +dt.slice(0, 4) === year) allDates[dt] = true; }
    }
    var dates = Object.keys(allDates).sort();
    var common = [], gaps = [];
    for (var d = 0; d < dates.length; d++) {
      var off = [], working = [];
      for (var c = 0; c < isos.length; c++) {
        (isHoliday(dates[d], mapByIso[isos[c]]) ? off : working).push(isos[c]);
      }
      if (off.length === isos.length) {
        var names = {};
        for (var o = 0; o < off.length; o++) {
          var hs = mapByIso[off[o]][dates[d]];
          for (var h2 = 0; h2 < hs.length; h2++) names[off[o]] = { name: hs[h2].name, localName: hs[h2].localName, substitute: hs[h2].substitute };
        }
        common.push({ date: dates[d], weekday: weekdayIdx(dates[d]), names: names });
      } else if (off.length > 0) {
        gaps.push({ date: dates[d], off: off, working: working, weekday: weekdayIdx(dates[d]) });
      }
    }
    return { year: year, isos: isos, common: common, gaps: gaps, monthCount: monthCount };
  }

  /* ---------------- validation (tests) ---------------- */
  function validateHolidayFile(file) {
    var errors = [];
    if (!file || !file.country || !file.year) return ["missing country/year"];
    if (!file.status || ["official", "estimated", "tentative"].indexOf(file.status) === -1) errors.push("bad status");
    if (file.checked !== "2026-12-22") errors.push("checked date");
    if (!file.sources || !file.sources.length) errors.push("no sources");
    if (!file.holidays || !file.holidays.length) errors.push("no holidays");
    var seen = {};
    for (var i = 0; i < (file.holidays || []).length; i++) {
      var h = file.holidays[i];
      if (!/^\d{4}-\d{2}-\d{2}$/.test(h.date)) errors.push("bad date " + h.date);
      if (+h.date.slice(0, 4) !== file.year) errors.push("date outside year " + h.date);
      if (seen[h.date + "|" + h.name]) errors.push("duplicate " + h.date + " " + h.name);
      seen[h.date + "|" + h.name] = true;
      if (!h.name) errors.push("missing name " + h.date);
      if (["public", "substitute", "temporary", "observance"].indexOf(h.type) === -1) errors.push("bad type " + h.type);
    }
    return errors;
  }

  return {
    COUNTRIES: COUNTRIES,
    DEFAULT_YEAR: DEFAULT_YEAR,
    WEEKDAY_KO: WEEKDAY_KO,
    WEEKDAY_EN: WEEKDAY_EN,
    pad: pad, toDate: toDate, fmt: fmt, addDays: addDays, diffDays: diffDays,
    weekdayIdx: weekdayIdx, weekdayLabel: weekdayLabel, weekendSet: weekendSet,
    indexHolidays: indexHolidays, isHoliday: isHoliday, isRestDay: isRestDay,
    buildWindows: buildWindows, sortWindows: sortWindows, topWindows: topWindows, bestPlan: bestPlan,
    shortDate: shortDate, dateRangeLabel: dateRangeLabel, reasonText: reasonText, shareText: shareText,
    teamAnalysis: teamAnalysis, validateHolidayFile: validateHolidayFile
  };
});
