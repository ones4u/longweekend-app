/* LongWeekend — UI controller (vanilla JS, offline PWA). */
(function () {
  "use strict";
  var core = window.LongWeekendCore;
  var HOL = {};      // HOL[iso][year] = holiday file
  var MAP = {};      // MAP[iso] = date -> [holiday entries] (all loaded years)

  /* ---------------- storage ---------------- */
  function lsGet(k, fb) { try { var v = localStorage.getItem(k); return v === null ? fb : JSON.parse(v); } catch (e) { return fb; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ } }

  function defaultCountry() {
    var nav = (navigator.language || "").toLowerCase();
    if (nav.indexOf("ko") === 0) return "KR";
    if (nav.indexOf("ja") === 0) return "JP";
    if (nav.indexOf("en-gb") === 0) return "GB";
    if (nav.indexOf("en-au") === 0) return "AU";
    if (nav.indexOf("en-ca") === 0) return "CA";
    return "US";
  }
  var savedPlan = lsGet("lw_plan", null) || {};
  var state = {
    tab: "plan",
    lang: lsGet("lw_lang", (navigator.language || "").toLowerCase().indexOf("ko") === 0 ? "ko" : "en"),
    theme: lsGet("lw_theme", "system"),
    weekStart: lsGet("lw_weekstart", "mon"),
    plan: {
      country: savedPlan.country || defaultCountry(),
      year: parseInt(savedPlan.year, 10) || core.DEFAULT_YEAR,
      pto: typeof savedPlan.pto === "number" ? savedPlan.pto : 3,
      showAll: false, sort: "total", limit: 12
    },
    calYear: parseInt(savedPlan.year, 10) || core.DEFAULT_YEAR,
    calSel: null,
    team: { countries: ["KR", "US"], year: core.DEFAULT_YEAR, showAllGaps: false },
    saved: lsGet("lw_saved", []),
    rewards: { years: [], team3: false, shareCard: false },
    pendingTeam: null,
    modal: null,
    _calc: null
  };
  if (!Array.isArray(state.saved)) state.saved = [];
  if (!Array.isArray(state.team.countries) || state.team.countries.length < 2) state.team.countries = ["KR", "US"];

  /* ---------------- helpers ---------------- */
  function L(en, ko) { return state.lang === "ko" ? ko : en; }
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]; }); }
  function meta(iso) { for (var i = 0; i < core.COUNTRIES.length; i++) if (core.COUNTRIES[i].iso === iso) return core.COUNTRIES[i]; return null; }
  function cname(iso) { var m = meta(iso); return m ? (state.lang === "ko" ? m.nameKo : m.name) : iso; }
  function toast(msg) { var el = $("toast"); if (!el) return; el.textContent = msg; el.classList.add("show"); clearTimeout(toast._t); toast._t = setTimeout(function () { el.classList.remove("show"); }, 1900); }
  function uid() { return "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function fmtEff(w) { return w.ptoDays === 0 ? L("free", "무료") : "×" + w.efficiency; }
  function yearStatus(iso, year) { return (HOL[iso] && HOL[iso][year] && HOL[iso][year].status) || "estimated"; }
  function isYearUnlocked(year) { return year === core.DEFAULT_YEAR || state.rewards.years.indexOf(year) !== -1; }

  /* ---------------- theme ---------------- */
  var mql = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  function applyTheme() {
    var effective = state.theme;
    if (state.theme === "system") effective = (mql && mql.matches) ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", effective);
    var btn = $("themeBtn");
    if (btn) btn.textContent = state.theme === "system" ? (effective === "dark" ? "◐" : "☼") : (state.theme === "dark" ? "☾" : "☀");
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute("content", effective === "dark" ? "#0d0f1e" : "#4338ca");
  }
  if (mql) { var onScheme = function () { if (state.theme === "system") applyTheme(); }; if (mql.addEventListener) mql.addEventListener("change", onScheme); else if (mql.addListener) mql.addListener(onScheme); }

  /* ---------------- shell ---------------- */
  function renderShell() {
    document.documentElement.lang = state.lang;
    $("appSubtitle").textContent = L("Public holidays · PTO optimizer", "공휴일 · 연차 최적화");
    $("langBtn").textContent = state.lang === "ko" ? "EN" : "한";
    $("adTitle").textContent = L("Banner ad placement (test)", "배너 광고 자리 (테스트)");
    $("adSub").textContent = L("Fixed at the bottom · never covers results · no real ad requests", "하단 고정 · 결과를 가리지 않음 · 실제 광고 요청 없음");
    applyTheme();
    var tabs = [["plan", "✦", L("Plan", "연차계획")], ["calendar", "▤", L("Calendar", "달력")], ["team", "◎", L("Team", "팀 비교")], ["saved", "★", L("Saved", "저장·설정")]];
    $("bottomnav").innerHTML = tabs.map(function (t) {
      return '<button type="button" data-set="tab=' + t[0] + '" ' + (state.tab === t[0] ? 'aria-current="page"' : "") + '><span class="ico" aria-hidden="true">' + t[1] + "</span>" + t[2] + "</button>";
    }).join("");
  }

  /* ---------------- calculation for plan tab ---------------- */
  function computePlan() {
    var p = state.plan, iso = p.country, year = p.year, pto = p.pto;
    var map = MAP[iso] || {};
    var windows = core.buildWindows(year, map, pto);
    var top = core.topWindows(windows, 3);
    var best = core.bestPlan(windows, pto);
    return { iso: iso, year: year, pto: pto, map: map, windows: windows, top: top, best: best, status: yearStatus(iso, year) };
  }

  /* ================================================================== *
   * PLAN TAB
   * ================================================================== */
  function countryChips(attr, current, multi) {
    return core.COUNTRIES.map(function (c) {
      var on = multi ? current.indexOf(c.iso) !== -1 : current === c.iso;
      var a = attr === "data-set" ? 'data-set="country=' + c.iso + '"' : attr + '="' + c.iso + '"';
      return '<button type="button" class="chip" ' + a + ' aria-pressed="' + on + '">' + esc(state.lang === "ko" ? c.nameKo : c.name) + "</button>";
    }).join("");
  }
  function yearChips(attr, current) {
    return [2026, 2027, 2028].map(function (y) {
      var a = attr === "data-set" ? 'data-set="year=' + y + '"' : attr + '="' + y + '"';
      return '<button type="button" class="chip" ' + a + ' aria-pressed="' + (current === y) + '">' + y + "</button>";
    }).join("");
  }
  function ptoChips() {
    return '<div class="stepper"><button type="button" data-act="pto:-" aria-label="' + esc(L("Decrease PTO days", "연차 줄이기")) + '">−</button>' +
      '<div class="val" id="ptoVal">' + state.plan.pto + '<small>' + L("PTO days", "연차 일수") + "</small></div>" +
      '<button type="button" data-act="pto:+" aria-label="' + esc(L("Increase PTO days", "연차 늘리기")) + '">＋</button>' +
      '<div class="chips" style="padding:0 0 0 4px">' + [0, 1, 2, 3, 5, 10].map(function (n) { return '<button type="button" class="chip small' + (state.plan.pto === n ? " active" : "") + '" data-act="pto:' + n + '">' + L(n + "d", n + "일") + "</button>"; }).join("") + "</div></div>";
  }
  function ptoChipList(w) {
    if (!w.ptoDates.length) return "";
    return '<div class="win-pto">' + w.ptoDates.map(function (d) { return '<span class="pto-chip">' + L("PTO", "연차") + " " + esc(d) + " (" + core.weekdayLabel(d, state.lang) + ")</span>"; }).join("") + "</div>";
  }
  function windowCard(w, rank, calc) {
    var statusNote = calc.status === "estimated" ? '<span class="badge warn">' + L("estimated dates", "추정 공휴일") + "</span>" : "";
    return '<div class="win-card' + (rank === 1 ? " top" : "") + '" data-win="' + w.start + ":" + w.end + '">' +
      (rank ? '<span class="rank-tag">TOP ' + rank + "</span>" : "") +
      '<div class="win-stats"><span class="days">' + w.totalDays + ' <small>' + L("days off", "일 휴식") + '</small></span><span class="stat">' + L("PTO", "연차") + " <b>" + w.ptoDays + '</b></span><span class="stat">' + L("Efficiency", "효율") + " <b>" + esc(fmtEff(w)) + "</b></span>" + (w.crossesYear ? '<span class="badge info">' + L("crosses year", "연도 넘김") + "</span>" : "") + "</div>" +
      '<div class="win-range">▤ ' + esc(core.dateRangeLabel(w, state.lang)) + "</div>" +
      '<div class="win-reason">' + esc(core.reasonText(w, state.lang)) + "</div>" + ptoChipList(w) +
      '<div class="win-actions">' +
      '<button type="button" class="btn small primary" data-act="share" data-start="' + w.start + '" data-end="' + w.end + '">📤 ' + L("Share", "공유") + "</button>" +
      '<button type="button" class="btn small" data-act="saveplan" data-start="' + w.start + '" data-end="' + w.end + '">★ ' + L("Save", "저장") + "</button>" +
      '<button type="button" class="btn small" data-act="sharecard" data-start="' + w.start + '" data-end="' + w.end + '">🖼 ' + L("Share card", "공유 카드") + "</button>" +
      "</div>" + (rank === 1 && statusNote ? '<p class="note">' + statusNote + " " + L("Holiday dates for this year include estimates — check the calendar before booking.", "이 해의 공휴일 날짜에는 추정치가 있습니다 — 예약 전에 달력에서 확인하세요.") + "</p>" : "") + "</div>";
  }

  function renderPlan() {
    var calc = computePlan();
    state._calc = calc;
    var p = state.plan, iso = p.country, year = p.year;
    var h = "";
    /* controls */
    h += '<section class="card"><h2>' + L("Choose country, year and PTO days", "국가·연도·연차 일수 선택") + "</h2>" +
      '<div class="chips" role="tablist">' + countryChips("data-set", iso, false) + "</div>" +
      '<div class="chips" role="tablist">' + yearChips("data-set", year) + "</div>" +
      '<div class="small muted" style="margin:0 2px 8px">' + year + " · " + (calc.status === "official" ? '<span class="badge ok">' + L("official dates", "공식 공휴일") + "</span>" : '<span class="badge warn">' + L("estimated dates", "추정 공휴일") + "</span>") + " · " + L("checked", "확인일") + " " + HOL[iso][year].checked + "</div>" +
      ptoChips() +
      '<p class="note" style="margin-top:8px">' + esc(HOL[iso][year].notes) + "</p></section>";
    if (!calc.windows.length) {
      h += '<section class="card"><p class="muted">' + L("No long-weekend candidates found for this combination.", "이 조합에서는 연휴 후보를 찾지 못했습니다.") + "</p></section>";
    } else {
      /* top 3 */
      h += '<div class="section-title">' + L("Top 3 long weekends", "추천 황금연휴 Top 3") + "</div>";
      h += calc.top.map(function (w, i) { return windowCard(w, i + 1, calc); }).join("");
      /* best combo */
      var best = calc.best;
      var comboHtml = best.windows.map(function (w) { return '<span class="badge ' + (w.ptoDays > 0 ? "gold" : "info") + '" style="margin:2px 4px 2px 0">' + w.start.slice(5) + "~" + w.end.slice(5) + " (" + L("PTO " + w.ptoDays, "연차 " + w.ptoDays) + ", " + w.totalDays + L("d", "일") + ")</span>"; }).join("");
      h += '<div class="hero-plan"><div class="big">🏆 ' + L("Best use of your " + p.pto + " PTO day" + (p.pto === 1 ? "" : "s") + ": " + best.totalRestDays + " days off in total", "연차 " + p.pto + "일 최고 조합: 총 " + best.totalRestDays + "일 휴식") + '</div><div class="sub">' + L("Non-overlapping breaks across the whole year (including holidays that need no PTO)", "연도 전체에서 겹치지 않게 고른 구간 (연차가 필요 없는 연휴 포함)") + "</div><div style='margin-top:6px'>" + comboHtml + "</div></div>";

      /* all windows */
      h += '<div class="section-title">' + L("All " + calc.windows.length + " windows", "전체 " + calc.windows.length + "개 구간") + "</div>";
      if (!isYearUnlocked(year)) {
        h += '<div class="lock-card"><div style="font-size:24px">🔒</div><strong>' + L("The full list for " + year + " is locked", year + "년 전체 목록은 잠겨 있습니다") + "</strong><p>" + L("Top 3 and the year " + core.DEFAULT_YEAR + " full list are free. Unlock every window for " + year + " by watching a short rewarded ad (test simulation).", "Top 3와 " + core.DEFAULT_YEAR + "년 전체 목록은 무료입니다. 짧은 리워드 광고(테스트 시뮬레이션)를 보면 " + year + "년 전체 구간이 열립니다.") + '</p><button type="button" class="btn primary" data-act="reward:year">▶ ' + L("Watch ad & unlock", "광고 보고 열기") + "</button></div>";
      } else {
        h += '<div class="seg">' + [["total", L("Total days", "총 휴식일")], ["efficiency", L("Efficiency", "효율")], ["date", L("Date", "날짜순")]].map(function (s) {
          return '<button type="button" data-set="sort=' + s[0] + '" aria-pressed="' + (p.sort === s[0]) + '">' + s[1] + "</button>";
        }).join("") + "</div>";
        h += '<div id="allWindows">' + allWindowRows(calc) + "</div>";
        if (p.sort === "total" && calc.windows.length > p.limit && !p.showAll) {
          h += '<button type="button" class="btn block" data-act="showall">' + L("Show all " + calc.windows.length + " windows", "전체 " + calc.windows.length + "개 구간 보기") + "</button>";
        }
      }
    }
    h += '<p class="note" style="padding:0 4px">' + L("Estimates: lunar holidays (KR/JP) and next-year dates can change when officially confirmed. Temporary holidays (e.g. election days, KR 임시공휴일) are added when announced. Holidays do not guarantee that your employer is closed.", "추정 안내: 음력 공휴일(KR/JP)과 다음 해 날짜는 공식 확정 시 바뀔 수 있습니다. 임시공휴일(선거일 등)은 발표 시 추가됩니다. 공휴일이 모든 회사의 휴무를 뜻하지 않으니 회사 정책을 확인하세요.") + "</p>";
    $("view").innerHTML = h;
  }
  function allWindowRows(calc) {
    var list = core.sortWindows(calc.windows, state.plan.sort);
    var shown = state.plan.showAll ? list : list.slice(0, state.plan.limit);
    return shown.map(function (w) { return windowCard(w, 0, calc); }).join("");
  }
  function findWindow(start, end) {
    var calc = state._calc || computePlan();
    for (var i = 0; i < calc.windows.length; i++) if (calc.windows[i].start === start && calc.windows[i].end === end) return calc.windows[i];
    return null;
  }

  /* ================================================================== *
   * CALENDAR TAB
   * ================================================================== */
  function holidayClass(entries) {
    if (!entries || !entries.length) return "";
    var types = entries.map(function (e) { return e.type; });
    if (types.indexOf("temporary") !== -1) return "temporary";
    if (types.indexOf("substitute") !== -1 && types.indexOf("public") === -1) return "substitute";
    return "holiday";
  }
  function todayStr() { var d = new Date(); return d.getFullYear() + "-" + core.pad(d.getMonth() + 1) + "-" + core.pad(d.getDate()); }
  function renderCalendar() {
    var calc = computePlan();
    state._calc = calc;
    var year = state.calYear, iso = state.plan.country;
    var map = MAP[iso] || {};
    var top1 = calc.top[0];
    var top1Dates = {};
    var ptoSet = {};
    if (top1 && top1.start.slice(0, 4) <= String(year) && top1.end.slice(0, 4) >= String(year)) {
      for (var d = top1.start; d <= top1.end; d = core.addDays(d, 1)) top1Dates[d] = true;
      for (var k = 0; k < top1.ptoDates.length; k++) ptoSet[top1.ptoDates[k]] = true;
    }
    var startDow = state.weekStart === "sun" ? 0 : 1;
    var dows = state.weekStart === "sun" ? ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] : ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    var today = todayStr();
    var h = '<section class="card"><h2>' + L("Holiday calendar", "공휴일 달력") + "</h2>" +
      '<div class="chips">' + countryChips("data-setc", iso, false) + "</div>" +
      '<div class="chips">' + yearChips("data-sety", year) + "</div>" +
      '<div class="legend"><span><i class="dot h"></i>' + L("Public holiday", "공휴일") + '</span><span><i class="dot s"></i>' + L("Substitute", "대체공휴일") + '</span><span><i class="dot t"></i>' + L("Temporary / election", "임시·선거일") + '</span><span><i class="dot p"></i>' + L("My PTO day (Top 1)", "내 연차일 (Top 1)") + '</span><span><i class="dot w"></i>' + L("Best window", "최적 구간") + "</span></div>";
    var yearFile = HOL[iso][year];
    h += '<div class="small muted" style="margin-bottom:8px">' + year + " · " + (yearFile.status === "official" ? L("official", "공식") : L("estimated", "추정")) + " · " + L("checked", "확인일") + " " + yearFile.checked + "</div>";
    /* selected day detail */
    if (state.calSel) {
      var entries = map[state.calSel] || [];
      var wd = core.weekdayLabel(state.calSel, state.lang);
      var inTop = top1 && state.calSel >= top1.start && state.calSel <= top1.end;
      h += '<div class="day-detail"><strong>' + state.calSel + " (" + wd + ")</strong> ";
      if (entries.length) {
        h += entries.map(function (e) {
          return '<div style="margin-top:6px">' + esc(state.lang === "ko" ? e.localName : e.name) + (state.lang !== "ko" && e.localName && e.localName !== e.name ? ' <span class="muted small">' + esc(e.localName) + "</span>" : "") + " " +
            '<span class="badge ' + (e.type === "substitute" ? "info" : (e.type === "temporary" ? "warn" : "ok")) + '">' + (e.type === "substitute" ? L("substitute", "대체공휴일") : (e.type === "temporary" ? L("temporary", "임시공휴일") : L("public holiday", "공휴일"))) + "</span>" +
            (e.regional ? ' <span class="badge gold">' + esc(e.regional) + "</span>" : "") +
            (e.note ? '<div class="note" style="margin-top:2px">' + esc(e.note) + "</div>" : "") + "</div>";
        }).join("");
      } else {
        h += '<div class="small muted" style="margin-top:4px">' + L("No public holiday on this date.", "이 날짜에는 공휴일이 없습니다.") + (ptoSet[state.calSel] ? " " + L("This is one of your PTO days in Top 1.", "Top 1 구간의 연차일입니다.") : "") + "</div>";
      }
      if (inTop) h += '<div class="note">' + L("Included in Top 1 window: ", "Top 1 구간에 포함: ") + top1.start + " ~ " + top1.end + "</div>";
      h += "</div>";
    }
    /* months */
    for (var m = 1; m <= 12; m++) {
      var daysInMonth = new Date(Date.UTC(year, m, 0)).getUTCDate();
      var first = year + "-" + core.pad(m) + "-01";
      var firstDow = core.weekdayIdx(first);
      var offset = (firstDow - startDow + 7) % 7;
      var cells = "";
      for (var i = 0; i < offset; i++) cells += '<div class="cal-day blank"></div>';
      for (var day = 1; day <= daysInMonth; day++) {
        var date = year + "-" + core.pad(m) + "-" + core.pad(day);
        var dow = core.weekdayIdx(date);
        var entries = map[date] || [];
        var cls = "cal-day";
        if (dow === 0 || dow === 6) cls += " weekend";
        if (entries.length) cls += " " + holidayClass(entries);
        if (top1Dates[date]) cls += " in-window";
        if (ptoSet[date]) cls += " pto-day";
        if (date === today) cls += " today";
        if (date === state.calSel) cls += " sel";
        cells += '<button type="button" class="' + cls + '" data-act="calday:' + date + '" aria-label="' + date + '"><span>' + day + '</span>' + (entries.length ? "<small>" + esc((state.lang === "ko" ? entries[0].localName : entries[0].name).slice(0, 3)) + "</small>" : "") + "</button>";
      }
      h += '<div class="month"><h3>' + m + L(" month", "월") + '</h3><div class="cal-grid">' + dows.map(function (d) { return '<div class="cal-dow">' + d + "</div>"; }).join("") + cells + "</div></div>";
    }
    h += '<p class="note">' + esc(yearFile.notes) + "</p></section>";
    $("view").innerHTML = h;
  }

  /* ================================================================== *
   * TEAM TAB
   * ================================================================== */
  function teamFiles(year) {
    var o = {};
    for (var i = 0; i < state.team.countries.length; i++) {
      var iso = state.team.countries[i];
      o[iso] = [HOL[iso][year]];
    }
    return o;
  }
  function renderTeam() {
    var t = state.team, year = t.year;
    var h = '<section class="card"><h2>' + L("Team holiday overlap", "팀 공휴일 겹침") + "</h2>" +
      '<p class="small muted" style="margin:0 0 8px">' + L("Pick 2 countries free; 3 or more is unlocked with a rewarded ad (test simulation). See days everyone is off and days only one side works — useful for remote teams.", "2개국은 무료, 3개국 이상은 리워드 광고(테스트 시뮬레이션)로 열립니다. 모두 쉬는 날과 한쪽만 일하는 날을 한눈에 — 원격팀 회의 잡을 때 유용합니다.") + "</p>" +
      '<div class="chips">' + countryChips("data-act-team", "", true) + "</div>" +
      '<div class="chips">' + yearChips("data-setteam", year) + "</div>";
    if (t.countries.length < 2) { h += '<p class="muted">' + L("Select at least 2 countries.", "국가를 2개 이상 선택하세요.") + "</p></section>"; $("view").innerHTML = h; return; }
    var ta = core.teamAnalysis(teamFiles(year), year);
    /* common */
    h += '<h3 style="margin-top:14px">🤝 ' + L("Days off together", "같이 쉬는 날") + " (" + ta.common.length + ")</h3>";
    if (!ta.common.length) h += '<p class="small muted">' + L("No common public holidays in this year for the selected countries.", "선택한 국가에 이 해에 겹치는 공휴일이 없습니다.") + "</p>";
    h += ta.common.map(function (c) {
      var names = ta.isos.map(function (iso) { return c.names[iso] ? esc(state.lang === "ko" ? c.names[iso].localName : c.names[iso].name) : ""; }).filter(Boolean).join(" · ");
      return '<div class="list-day"><span class="d">' + c.date + " (" + core.weekdayLabel(c.date, state.lang) + ')</span><span class="names">' + names + "</span></div>";
    }).join("");
    /* gaps */
    h += '<h3>⚠️ ' + L("Coverage gaps (only some countries are off)", "한쪽만 쉬는 날 (커버리지 공백)") + " (" + ta.gaps.length + ")</h3>";
    var gapList = t.showAllGaps ? ta.gaps : ta.gaps.slice(0, 12);
    h += gapList.map(function (g) {
      return '<div class="list-day"><span class="d">' + g.date + " (" + core.weekdayLabel(g.date, state.lang) + ')</span><span class="names">' + g.off.map(function (iso) { return '<span class="iso-chip">' + iso + "</span>"; }).join("") + L(" off · ", " 휴무 · ") + g.working.map(function (iso) { return '<span class="iso-chip">' + iso + "</span>"; }).join("") + L(" working", " 근무") + "</span></div>";
    }).join("");
    if (ta.gaps.length > 12 && !t.showAllGaps) h += '<button type="button" class="btn small block" data-act="teamgaps">' + L("Show all " + ta.gaps.length + " gaps", "전체 " + ta.gaps.length + "개 보기") + "</button>";
    /* heatmap */
    h += '<h3>📊 ' + L("Monthly holiday overlap", "월별 공휴일 수") + '</h3><div class="team-grid"><table class="matrix"><thead><tr><th>' + L("Country", "국가") + "</th>" + [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(function (m) { return "<th>" + m + "</th>"; }).join("") + "</tr></thead><tbody>";
    ta.isos.forEach(function (iso) {
      h += "<tr><td>" + esc(cname(iso)) + "</td>" + ta.monthCount[iso].map(function (c) { return '<td class="heat-' + Math.min(3, c) + '">' + c + "</td>"; }).join("") + "</tr>";
    });
    h += "</tbody></table></div>" +
      '<p class="note">' + L("Public holidays do not mean every employer is closed. Check company policy before planning meetings or travel.", "공휴일이 모든 기업의 휴무를 뜻하지는 않습니다. 회의·여행 계획 전에 회사 정책을 확인하세요.") + "</p>" +
      '<p class="note">' + esc(HOL[t.countries[0]][year].notes) + "</p></section>";
    $("view").innerHTML = h;
  }

  /* ================================================================== *
   * SAVED TAB
   * ================================================================== */
  function renderSaved() {
    var h = '<section class="card"><h2>' + L("Saved plans", "저장한 계획") + "</h2>";
    if (!state.saved.length) h += '<p class="small muted">' + L("Tap ★ Save on a window card to keep it here on this device.", "구간 카드의 ★ 저장을 누르면 이 기기에 보관됩니다.") + "</p>";
    h += state.saved.map(function (s) {
      return '<div class="plan-saved"><div class="meta" data-act="openplan:' + s.id + '" role="button" tabindex="0"><strong>' + esc(cname(s.country)) + " " + s.year + " · " + s.start + " ~ " + s.end + '</strong><span>' + L(s.totalDays + " days off · PTO " + s.ptoDays + " · " + fmtEff({ ptoDays: s.ptoDays, efficiency: s.efficiency }), s.totalDays + "일 휴식 · 연차 " + s.ptoDays + "일 · 효율 " + fmtEff({ ptoDays: s.ptoDays, efficiency: s.efficiency })) + "</span></div>" +
        '<button type="button" class="btn small" data-act="openplan:' + s.id + '">' + L("Open", "열기") + '</button><button type="button" class="btn small danger" data-act="delplan:' + s.id + '">' + L("Delete", "삭제") + "</button></div>";
    }).join("") + "</section>";

    h += '<section class="card"><h2>' + L("Settings", "설정") + "</h2>" +
      '<div class="field"><label>' + L("Week starts on", "한 주 시작 요일") + '</label><div class="seg">' +
      [["mon", L("Monday", "월요일")], ["sun", L("Sunday", "일요일")]].map(function (o) { return '<button type="button" data-act="weekstart:' + o[0] + '" aria-pressed="' + (state.weekStart === o[0]) + '">' + o[1] + "</button>"; }).join("") + "</div></div>" +
      '<p class="note">' + L("Theme: tap ☼/☾/◐ in the top bar (system / light / dark). Language: tap 한/EN.", "테마: 상단 ☼/☾/◐ (시스템/밝게/어둡게). 언어: 상단 한/EN.") + "</p></section>";

    h += '<section class="card"><h2>' + L("About & privacy", "정보·개인정보") + "</h2>" +
      '<p class="small">' + L("Your saved plans, settings and choices stay in this browser (localStorage). No account, no server, no analytics. This web test edition shows ad placement previews only — the Android app will use Google AdMob (banner, limited interstitial, rewarded ads) and may process a device advertising ID as described in the privacy policy.",
        "저장한 계획·설정은 이 브라우저(localStorage)에만 저장됩니다. 계정·서버·분석 도구 없음. 이 웹 테스트판은 광고 자리 미리보기만 있으며, Android 앱에서는 Google AdMob(배너·제한적 전면·리워드)을 사용하고 개인정보처리방침에 명시된 대로 기기 광고 ID를 처리할 수 있습니다.") + "</p>" +
      '<div class="link-row"><a class="link-btn" href="privacy.html">' + L("Privacy policy", "개인정보처리방침") + '</a><a class="link-btn" href="https://eurorailnotes.com/" target="_blank" rel="noopener">Euro Rail Notes</a><a class="link-btn" href="https://ukmoneycompass.com/" target="_blank" rel="noopener">UK Money Compass</a><a class="link-btn" href="https://ones4u.github.io/global-calc-pro/" target="_blank" rel="noopener">Global Calc Pro</a><a class="link-btn" href="https://ones4u.github.io/korea-practical-guide/" target="_blank" rel="noopener">Korea Guide</a><a class="link-btn" href="https://ones4u.github.io/japan-practical-guide/" target="_blank" rel="noopener">Japan Guide</a></div>' +
      '<h3>' + L("Sources", "출처") + "</h3>" + core.COUNTRIES.map(function (c) {
        var f = HOL[c.iso][2027];
        return '<p class="note" style="margin-top:4px"><strong>' + esc(state.lang === "ko" ? c.nameKo : c.name) + "</strong>: " + f.sources.map(function (s) { return '<a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.label.split("—")[0].split("(")[0].trim()) + "</a>"; }).join(" · ") + " · " + L("checked", "확인일") + " " + f.checked + ", " + L("review due", "다음 점검") + " " + f.reviewDue + "</p>";
      }).join("") +
      '<p class="note">' + L("Reference only. Public holidays, substitute holidays and temporary holidays can change — confirm with official sources before booking.", "참고용 정보입니다. 공휴일·대체공휴일·임시공휴일은 변경될 수 있으니 예약 전에 공식 출처로 확인하세요.") + "</p>" +
      '<div class="row"><button type="button" class="btn danger small" data-act="reset:all">' + L("Reset saved data", "저장 데이터 초기화") + '</button><span class="tiny muted">LongWeekend web test v1.0.0 · ' + core.COUNTRIES.length + L(" countries · 2026–2028", "개국 · 2026~2028") + "</span></div></section>";
    $("view").innerHTML = h;
  }

  /* ================================================================== *
   * MODALS: rewarded ad, share-card preview
   * ================================================================== */
  function featureLabel(f) {
    if (f === "year") return L("Full list for " + state.plan.year, state.plan.year + "년 전체 목록");
    if (f === "team3") return L("3+ country team comparison", "3개국 이상 팀 비교");
    if (f === "shareCard") return L("Share card image (PNG)", "공유 카드 이미지(PNG)");
    return f;
  }
  var rewardTimer = null, rewardLeft = 0;
  function startReward() {
    if (rewardLeft > 0) return;
    rewardLeft = 3;
    var btn = $("rewardBtn");
    if (btn) { btn.disabled = true; btn.textContent = L("Ad playing… " + rewardLeft, "광고 재생 중… " + rewardLeft); }
    rewardTimer = setInterval(function () {
      rewardLeft -= 1;
      var b = $("rewardBtn");
      if (rewardLeft > 0) { if (b) b.textContent = L("Ad playing… " + rewardLeft, "광고 재생 중… " + rewardLeft); }
      else {
        clearInterval(rewardTimer); rewardTimer = null;
        var f = state.modal && state.modal.feature;
        unlockFeature(f);
      }
    }, 1000);
  }
  function unlockFeature(f) {
    if (f === "year") { if (state.rewards.years.indexOf(state.plan.year) === -1) state.rewards.years.push(state.plan.year); toast(L("Unlocked: full list for " + state.plan.year, state.plan.year + "년 전체 목록이 열렸습니다")); }
    else if (f === "team3") {
      state.rewards.team3 = true;
      if (state.pendingTeam && state.team.countries.indexOf(state.pendingTeam) === -1 && state.team.countries.length < 5) state.team.countries.push(state.pendingTeam);
      state.pendingTeam = null;
      toast(L("Unlocked: 3+ country comparison", "3개국 이상 비교가 열렸습니다"));
    } else if (f === "shareCard") { state.rewards.shareCard = true; }
    state.modal = null;
    if (f === "shareCard" && state._cardWin) {
      var w = state._cardWin; state._cardWin = null;
      showCard(w); return;
    }
    render();
  }
  function renderModal() {
    var root = $("modalRoot");
    if (!state.modal) { root.innerHTML = ""; return; }
    var m = state.modal, h = "";
    if (m.type === "reward") {
      h = '<div class="modal-overlay" role="dialog" aria-modal="true" aria-label="' + esc(L("Rewarded ad (test placement)", "리워드 광고 (테스트 자리)")) + '"><div class="modal-card">' +
        '<span class="modal-tag">AD · ' + L("REWARDED TEST PLACEMENT", "리워드 테스트 자리") + "</span>" +
        '<h2>🎁 ' + esc(featureLabel(m.feature)) + "</h2>" +
        '<div class="modal-ad"><strong>' + L("Rewarded video would play here", "여기에 리워드 영상이 재생됩니다") + "</strong><span>" + L("Simulated: watch a short ad → unlock this extra feature. Core results (Top 3, 2027 full list, 2-country team compare) stay free.", "시뮬레이션: 짧은 광고를 보면 이 부가 기능이 열립니다. 핵심 결과(Top 3, 2027 전체 목록, 2개국 비교)는 항상 무료입니다.") + "</span><span>" + L("No real ad request is made in this web test edition. Unlock lasts for this session.", "웹 테스트판에서는 실제 광고 요청을 하지 않습니다. 잠금 해제는 이 세션 동안 유지됩니다.") + "</span></div>" +
        '<div class="row"><button type="button" class="btn primary grow" id="rewardBtn" data-act="rewardWatch">▶ ' + L("Watch ad & unlock", "광고 보고 열기") + '</button><button type="button" class="btn" data-act="modalClose">' + L("Cancel", "취소") + "</button></div></div></div>";
    } else if (m.type === "card") {
      h = '<div class="modal-overlay" role="dialog" aria-modal="true" aria-label="' + esc(L("Share card", "공유 카드")) + '"><div class="modal-card">' +
        '<span class="modal-tag">' + L("SHARE CARD", "공유 카드") + "</span>" +
        '<h2>' + esc(m.title) + "</h2>" +
        '<img class="card-preview" src="' + m.dataUrl + '" alt="' + esc(L("Share card preview", "공유 카드 미리보기")) + '">' +
        '<div class="row"><a class="btn primary grow" id="cardDownload" href="' + m.dataUrl + '" download="' + esc(m.filename) + '">⬇ ' + L("Download PNG", "PNG 저장") + '</a><button type="button" class="btn" data-act="modalClose">' + L("Close", "닫기") + "</button></div>" +
        '<p class="note">' + L("1080×1080 PNG generated on your device. On Android this opens the share sheet.", "기기에서 만든 1080×1080 PNG입니다. Android에서는 공유 시트로 연결됩니다.") + "</p></div></div>";
    }
    root.innerHTML = h;
  }

  /* ---------------- share card (canvas) ---------------- */
  function wrapText(ctx, text, x, y, maxWidth, lineHeight, maxLines) {
    var words = String(text).split(/\s+/), line = "", lines = [];
    for (var i = 0; i < words.length; i++) {
      var test = line ? line + " " + words[i] : words[i];
      if (ctx.measureText(test).width > maxWidth && line) { lines.push(line); line = words[i]; } else line = test;
    }
    if (line) lines.push(line);
    if (maxLines && lines.length > maxLines) { lines = lines.slice(0, maxLines); lines[maxLines - 1] += "…"; }
    for (var j = 0; j < lines.length; j++) ctx.fillText(lines[j], x, y + j * lineHeight);
    return lines.length;
  }
  function roundRect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  function buildCard(w) {
    var calc = state._calc || computePlan();
    var canvas = document.createElement("canvas"); canvas.width = 1080; canvas.height = 1080;
    var ctx = canvas.getContext("2d");
    var g = ctx.createLinearGradient(0, 0, 1080, 1080); g.addColorStop(0, "#4338ca"); g.addColorStop(1, "#1e1b4b");
    ctx.fillStyle = g; ctx.fillRect(0, 0, 1080, 1080);
    ctx.fillStyle = "rgba(255,255,255,.10)"; ctx.beginPath(); ctx.arc(920, 140, 220, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#ffffff"; roundRect(ctx, 64, 64, 952, 952, 48); ctx.fill();
    ctx.fillStyle = "#4338ca"; ctx.font = "800 40px system-ui, -apple-system, 'Noto Sans KR', sans-serif"; ctx.fillText("🌴 LongWeekend", 112, 150);
    ctx.fillStyle = "#5d6484"; ctx.font = "600 32px system-ui, -apple-system, 'Noto Sans KR', sans-serif";
    ctx.fillText(cname(calc.iso) + " · " + calc.year + " · " + (calc.status === "official" ? L("official dates", "공식 공휴일") : L("estimated dates", "추정 공휴일")), 112, 202);
    ctx.fillStyle = "#161a3a"; ctx.font = "800 190px system-ui, -apple-system, 'Noto Sans KR', sans-serif"; ctx.fillText(String(w.totalDays), 108, 420);
    var numW = ctx.measureText(String(w.totalDays)).width;
    ctx.font = "800 56px system-ui, -apple-system, 'Noto Sans KR', sans-serif"; ctx.fillStyle = "#4338ca"; ctx.fillText(L("days off", "일 휴식"), 130 + numW, 400);
    ctx.fillStyle = "#5d6484"; ctx.font = "700 40px system-ui, -apple-system, 'Noto Sans KR', sans-serif"; ctx.fillText("PTO " + w.ptoDays + (w.ptoDays ? " · " + L("efficiency ", "효율 ") + fmtEff(w) : ""), 112, 492);
    ctx.fillStyle = "#fef0c7"; roundRect(ctx, 112, 530, 856, 110, 24); ctx.fill();
    ctx.fillStyle = "#b45309"; ctx.font = "800 40px system-ui, -apple-system, 'Noto Sans KR', sans-serif";
    ctx.fillText("📅 " + core.dateRangeLabel(w, state.lang), 140, 598);
    ctx.fillStyle = "#161a3a"; ctx.font = "600 36px system-ui, -apple-system, 'Noto Sans KR', sans-serif";
    wrapText(ctx, core.reasonText(w, state.lang), 112, 706, 856, 48, 4);
    ctx.strokeStyle = "#d9dcef"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(112, 930); ctx.lineTo(968, 930); ctx.stroke();
    ctx.fillStyle = "#5d6484"; ctx.font = "600 28px system-ui, -apple-system, 'Noto Sans KR', sans-serif";
    ctx.fillText("LongWeekend · ones4u.github.io/longweekend-app", 112, 976);
    if (calc.status === "estimated") ctx.fillText("※ " + L("Estimated dates — confirm before booking", "추정 날짜 — 예약 전 확인"), 640, 976);
    return { dataUrl: canvas.toDataURL("image/png"), filename: "longweekend-" + calc.iso + "-" + calc.year + "-" + w.start.replace(/-/g, "") + ".png", title: L("Share card preview", "공유 카드 미리보기") };
  }
  function showCard(w) {
    try {
      var card = buildCard(w);
      state.modal = { type: "card", dataUrl: card.dataUrl, filename: card.filename, title: card.title };
      renderModal();
    } catch (e) { toast(L("Could not create the card image", "카드 이미지를 만들지 못했습니다")); }
  }

  /* ---------------- actions ---------------- */
  function doShare(w) {
    var calc = state._calc || computePlan();
    var text = core.shareText(w, { lang: state.lang, countryName: cname(calc.iso), year: calc.year, status: calc.status });
    if (navigator.share) {
      navigator.share({ title: "LongWeekend", text: text }).catch(function () { /* cancelled */ });
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast(L("Copied to clipboard", "클립보드에 복사했습니다")); }).catch(function () { fallbackCopy(text); });
    } else fallbackCopy(text);
  }
  function fallbackCopy(text) {
    try {
      var ta = document.createElement("textarea"); ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select(); document.execCommand("copy"); document.body.removeChild(ta);
      toast(L("Copied to clipboard", "클립보드에 복사했습니다"));
    } catch (e) { toast(text.slice(0, 120)); }
  }
  function savePlan(w) {
    var calc = state._calc || computePlan();
    var dup = state.saved.filter(function (s) { return s.country === calc.iso && s.year === calc.year && s.start === w.start && s.end === w.end; })[0];
    if (dup) { toast(L("Already saved", "이미 저장된 계획입니다")); return; }
    state.saved.unshift({ id: uid(), country: calc.iso, year: calc.year, pto: calc.pto, start: w.start, end: w.end, totalDays: w.totalDays, ptoDays: w.ptoDays, efficiency: w.efficiency, savedAt: new Date().toISOString().slice(0, 10) });
    lsSet("lw_saved", state.saved);
    toast(L("Plan saved on this device", "계획을 이 기기에 저장했습니다"));
  }
  function selectTab(tab) { state.tab = tab; render(); }
  function selectCountry(iso) { state.plan.country = iso; lsSet("lw_plan", state.plan); render(); }
  function selectYear(y) { state.plan.year = y; state.calYear = y; lsSet("lw_plan", state.plan); render(); }
  function setPto(n) { state.plan.pto = Math.max(0, Math.min(15, n)); lsSet("lw_plan", state.plan); render(); }

  function render() {
    renderShell();
    if (state.tab === "plan") renderPlan();
    else if (state.tab === "calendar") renderCalendar();
    else if (state.tab === "team") renderTeam();
    else renderSaved();
    renderModal();
    window.scrollTo(0, 0);
  }

  /* ---------------- events ---------------- */
  document.addEventListener("click", function (ev) {
    var el = ev.target.closest("[data-act],[data-set],[data-setc],[data-sety],[data-setteam],[data-act-team]");
    if (!el) return;
    if (el.hasAttribute("data-act-team")) {
      var iso = el.getAttribute("data-act-team");
      var idx = state.team.countries.indexOf(iso);
      if (idx !== -1) { if (state.team.countries.length > 2) state.team.countries.splice(idx, 1); else toast(L("Keep at least 2 countries", "최소 2개국은 선택하세요")); }
      else if (state.team.countries.length >= 2 && !state.rewards.team3) { state.pendingTeam = iso; state.modal = { type: "reward", feature: "team3" }; renderModal(); return; }
      else if (state.team.countries.length >= 5) toast(L("Up to 5 countries", "최대 5개국까지 비교할 수 있습니다"));
      else state.team.countries.push(iso);
      render(); return;
    }
    if (el.hasAttribute("data-setteam")) { state.team.year = parseInt(el.getAttribute("data-setteam"), 10); state.team.showAllGaps = false; render(); return; }
    if (el.hasAttribute("data-setc")) { state.plan.country = el.getAttribute("data-setc"); lsSet("lw_plan", state.plan); render(); return; }
    if (el.hasAttribute("data-sety")) { state.calYear = parseInt(el.getAttribute("data-sety"), 10); state.calSel = null; render(); return; }
    if (el.hasAttribute("data-set")) {
      var kv = el.getAttribute("data-set").split("="), key = kv[0], val = kv.slice(1).join("=");
      if (key === "tab") { state.tab = val; render(); return; }
      if (key === "sort") { state.plan.sort = val; render(); return; }
      if (key === "year") { state.plan.year = parseInt(val, 10); state.calYear = state.plan.year; state.plan.limit = 12; state.plan.showAll = false; lsSet("lw_plan", state.plan); render(); return; }
      if (key === "country") { state.plan.country = val; lsSet("lw_plan", state.plan); render(); return; }
    }
    var act = el.getAttribute("data-act"); if (!act) return;
    if (act === "pto:+") { setPto(state.plan.pto + 1); return; }
    if (act === "pto:-") { setPto(state.plan.pto - 1); return; }
    if (act.indexOf("pto:") === 0) { setPto(parseInt(act.split(":")[1], 10)); return; }
    if (act === "showall") { state.plan.showAll = true; render(); return; }
    if (act === "modalClose") { state.modal = null; if (rewardTimer) { clearInterval(rewardTimer); rewardTimer = null; rewardLeft = 0; } renderModal(); return; }
    if (act === "rewardWatch") { startReward(); return; }
    if (act.indexOf("reward:") === 0) { state.modal = { type: "reward", feature: act.split(":")[1] }; renderModal(); return; }
    if (act.indexOf("calday:") === 0) { state.calSel = act.split(":")[1]; renderCalendar(); return; }
    if (act === "teamgaps") { state.team.showAllGaps = true; renderTeam(); return; }
    if (act.indexOf("weekstart:") === 0) { state.weekStart = act.split(":")[1]; lsSet("lw_weekstart", state.weekStart); render(); return; }
    if (act === "share" || act === "saveplan" || act === "sharecard") {
      var w = findWindow(el.getAttribute("data-start"), el.getAttribute("data-end"));
      if (!w) return;
      if (act === "share") doShare(w);
      else if (act === "saveplan") { savePlan(w); render(); }
      else if (act === "sharecard") {
        if (!state.rewards.shareCard) { state._cardWin = w; state.modal = { type: "reward", feature: "shareCard" }; renderModal(); }
        else showCard(w);
      }
      return;
    }
    if (act.indexOf("openplan:") === 0) {
      var id = act.split(":")[1], s = state.saved.filter(function (x) { return x.id === id; })[0];
      if (!s) return;
      state.plan.country = s.country; state.plan.year = s.year; state.plan.pto = s.pto || 3; state.calYear = s.year;
      state.tab = "plan"; render(); return;
    }
    if (act.indexOf("delplan:") === 0) { var did = act.split(":")[1]; state.saved = state.saved.filter(function (x) { return x.id !== did; }); lsSet("lw_saved", state.saved); toast(L("Plan deleted", "계획을 삭제했습니다")); render(); return; }
    if (act === "reset:all") {
      if (window.confirm(L("Delete saved plans and settings from this device?", "이 기기에서 저장한 계획과 설정을 모두 삭제할까요?"))) {
        state.saved = []; lsSet("lw_saved", []); state.weekStart = "mon"; lsSet("lw_weekstart", "mon");
        toast(L("Saved data cleared", "저장 데이터를 지웠습니다")); render();
      }
      return;
    }
  });
  document.addEventListener("keydown", function (ev) {
    if (ev.key === "Enter" && ev.target && ev.target.getAttribute && ev.target.getAttribute("data-act") && /openplan:/.test(ev.target.getAttribute("data-act"))) { ev.preventDefault(); ev.target.click(); }
  });

  $("langBtn").addEventListener("click", function () { state.lang = state.lang === "ko" ? "en" : "ko"; lsSet("lw_lang", state.lang); render(); });
  $("themeBtn").addEventListener("click", function () {
    state.theme = state.theme === "system" ? "light" : (state.theme === "light" ? "dark" : "system");
    lsSet("lw_theme", state.theme); applyTheme(); toast(L("Theme: " + state.theme, "테마: " + ({ system: "시스템", light: "밝게", dark: "어둡게" })[state.theme]));
  });

  /* ---------------- boot ---------------- */
  function boot() {
    window.__longWeekendReady = true;
    render();
  }
  function loadData() {
    var jobs = [];
    core.COUNTRIES.forEach(function (c) {
      HOL[c.iso] = {};
      c.years.forEach(function (y) {
        jobs.push(fetch("data/holidays/" + c.iso + "/" + y + ".json").then(function (r) { return r.json(); }).then(function (f) { HOL[c.iso][y] = f; }));
      });
    });
    Promise.all(jobs).then(function () {
      core.COUNTRIES.forEach(function (c) {
        MAP[c.iso] = core.indexHolidays([HOL[c.iso][2026], HOL[c.iso][2027], HOL[c.iso][2028]]);
      });
      if (!HOL[state.plan.country]) state.plan.country = "US";
      if (HOL[state.plan.country] && [2026, 2027, 2028].indexOf(state.plan.year) === -1) state.plan.year = core.DEFAULT_YEAR;
      boot();
    }).catch(function () {
      $("view").innerHTML = '<section class="card"><h2>LongWeekend</h2><p class="muted">' + L("Could not load the bundled holiday data.", "번들 공휴일 데이터를 불러오지 못했습니다.") + "</p></section>";
    });
  }
  if ("serviceWorker" in navigator && location.protocol === "https:") {
    window.addEventListener("load", function () { navigator.serviceWorker.register("sw.js").catch(function () { /* offline cache optional */ }); });
  }
  loadData();
})();
