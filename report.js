/*
The contents of this file are subject to the Common Public Attribution License Version 1.0 (the “License”); you may not use this file except in compliance with the License. You may obtain a copy of the License at https://opensource.org/license/CPAL-1.0. The License is based on the Mozilla Public License Version 1.1 but Sections 14 and 15 have been added to cover use of software over a computer network and provide for limited attribution for the Original Developer. In addition, Exhibit A has been modified to be consistent with Exhibit B.
Software distributed under the License is distributed on an “AS IS” basis, WITHOUT WARRANTY OF ANY KIND, either express or implied. See the License for the specific language governing rights and limitations under the License.
The Original Code is Miai Riichi Viewer.
The Initial Developer of the Original Code is nanomena.
All portions of the code written by nanomena are Copyright (c) 2026 nanomena. All Rights Reserved.
Contributor: Hiroyuki (Miai Scouter).
Miai Scouter is derived, directly or indirectly, from Original Code provided by nanomena. It is unofficial.

EXHIBIT B. Attribution Information

Attribution Phrase (not exceeding 10 words): Miai Mahjong
Attribution URL: https://riichi.miai.moe/

Display of Attribution Information is not required in Larger Works which are defined in the CPAL as a work which combines Covered Code or portions thereof with code not governed by the terms of the CPAL.
*/
(() => {
  const {
    SCHEMA_VERSION,
    DEFAULT_SETTINGS,
    OUTCOME_LABELS,
    SITUATION_GROUPS,
    SITUATION_LABEL_MAP,
    normalizeSettings,
    hasSituationStats,
    matchesGameFilters,
    eventMatchesSituationKey,
    aggregateLossDistribution,
    aggregateSituationReport,
    buildGameSummaryRows,
    buildLossEventsCsv,
    buildSituationSummaryCsv,
    buildGameSummaryCsv,
    downloadTextFile,
    buildJumpUrl,
  } = window.MiaiLossUtils;

  // コントロール
  const formatFilterSelectEl = document.getElementById("formatFilterSelect");
  const modeFilterSelectEl = document.getElementById("modeFilterSelect");
  const scopeSelectEl = document.getElementById("scopeSelect");
  const divisorPresetEl = document.getElementById("divisorPreset");
  const customDivisorWrapEl = document.getElementById("customDivisorWrap");
  const customDivisorInputEl = document.getElementById("customDivisorInput");
  const majorThresholdSelectEl = document.getElementById("majorThresholdSelect");
  const roundingSelectEl = document.getElementById("roundingSelect");
  const excludeZeroRoundedEl = document.getElementById("excludeZeroRounded");
  const includeZeroBinsEl = document.getElementById("includeZeroBins");
  const legacyBannerEl = document.getElementById("legacyBanner");

  // KPI
  const statGamesEl = document.getElementById("statGames");
  const statV6GamesEl = document.getElementById("statV6Games");
  const statBadRateEl = document.getElementById("statBadRate");
  const statBadRateSubEl = document.getElementById("statBadRateSub");
  const statMajorRateEl = document.getElementById("statMajorRate");
  const statMajorSubEl = document.getElementById("statMajorSub");
  const statAgreementEl = document.getElementById("statAgreement");
  const statMatchRateSubEl = document.getElementById("statMatchRateSub");
  const statLossPer100El = document.getElementById("statLossPer100");
  const statLossPer100SubEl = document.getElementById("statLossPer100Sub");
  const statCountEl = document.getElementById("statCount");
  const statDistSubEl = document.getElementById("statDistSub");

  // 各タブのコンテナ
  const chartContainerEl = document.getElementById("chartContainer");
  const chartLegendEl = document.getElementById("chartLegend");
  const trendChartContainerEl = document.getElementById("trendChartContainer");
  const quickSitContainerEl = document.getElementById("quickSitContainer");
  const situationContainerEl = document.getElementById("situationContainer");

  const eventSitFilterEl = document.getElementById("eventSitFilter");
  const eventSearchInputEl = document.getElementById("eventSearchInput");
  const eventsFilterMetaEl = document.getElementById("eventsFilterMeta");
  const eventsTbodyEl = document.getElementById("eventsTbody");

  const gamesTbodyEl = document.getElementById("gamesTbody");
  const kyokuOutcomeFilterEl = document.getElementById("kyokuOutcomeFilter");
  const kyokusTbodyEl = document.getElementById("kyokusTbody");
  const reportStatusEl = document.getElementById("reportStatus");

  // ボタン
  const exportCsvBtn = document.getElementById("exportCsvBtn");
  const exportSitCsvBtn = document.getElementById("exportSitCsvBtn");
  const exportGameCsvBtn = document.getElementById("exportGameCsvBtn");
  const exportJsonBtn = document.getElementById("exportJsonBtn");
  const importJsonBtn = document.getElementById("importJsonBtn");
  const importJsonInput = document.getElementById("importJsonInput");
  const selectAllBtn = document.getElementById("selectAllBtn");
  const clearSelectionBtn = document.getElementById("clearSelectionBtn");
  const deleteSelectedBtn = document.getElementById("deleteSelectedBtn");

  const PRESETS = new Set(["10", "100", "1000", "10000"]);
  let gamesCache = {};
  let currentSettings = { ...DEFAULT_SETTINGS };
  let lastDistStats = { items: [] };
  const selectedIds = new Set();

  function setStatus(msg) {
    reportStatusEl.textContent = msg;
  }

  function formatDate(iso) {
    if (!iso) return "-";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString("ja-JP");
  }

  function svgEl(tag, attrs = {}, text = null) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, String(v));
    }
    if (text !== null) el.textContent = text;
    return el;
  }

  function makeEl(tag, className = "", text = null) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== null) el.textContent = text;
    return el;
  }

  // タブ切替
  const tabBtns = Array.from(document.querySelectorAll(".tab-btn"));
  const tabPanels = {
    overview: document.getElementById("tab-overview"),
    situation: document.getElementById("tab-situation"),
    events: document.getElementById("tab-events"),
    games: document.getElementById("tab-games"),
  };

  function activateTab(name) {
    tabBtns.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === name);
    });
    for (const [k, panel] of Object.entries(tabPanels)) {
      if (panel) panel.classList.toggle("hidden", k !== name);
    }
  }

  tabBtns.forEach((btn) => {
    btn.addEventListener("click", () => activateTab(btn.dataset.tab));
  });

  function populateEventSitFilterOptions() {
    const prev = eventSitFilterEl.value || "all";
    eventSitFilterEl.textContent = "";
    const optAll = document.createElement("option");
    optAll.value = "all";
    optAll.textContent = "状況: すべて";
    eventSitFilterEl.appendChild(optAll);

    for (const grp of SITUATION_GROUPS) {
      const og = document.createElement("optgroup");
      og.label = grp.title.replace(/（.*?）/g, "");
      for (const item of grp.items) {
        const opt = document.createElement("option");
        opt.value = item.key;
        opt.textContent = item.label;
        og.appendChild(opt);
      }
      eventSitFilterEl.appendChild(og);
    }
    if (prev && [...eventSitFilterEl.options].some((o) => o.value === prev)) {
      eventSitFilterEl.value = prev;
    } else {
      eventSitFilterEl.value = "all";
    }
  }

  function populateModeFilterOptions() {
    const modes = new Set();
    for (const id of Object.keys(gamesCache)) {
      const m = String(gamesCache[id]?.mode ?? "").trim();
      if (m) modes.add(m);
    }
    const prevVal = currentSettings.modeFilter || "all";
    modeFilterSelectEl.textContent = "";
    const optAll = document.createElement("option");
    optAll.value = "all";
    optAll.textContent = "すべて";
    modeFilterSelectEl.appendChild(optAll);

    for (const m of [...modes].sort()) {
      const opt = document.createElement("option");
      opt.value = m;
      opt.textContent = m;
      modeFilterSelectEl.appendChild(opt);
    }

    if (prevVal === "all" || modes.has(prevVal)) {
      modeFilterSelectEl.value = prevVal;
    } else {
      modeFilterSelectEl.value = "all";
      currentSettings.modeFilter = "all";
    }
  }

  function applySettingsToUi(s) {
    formatFilterSelectEl.value = s.formatFilter;
    modeFilterSelectEl.value = s.modeFilter;
    scopeSelectEl.value = s.scope;
    const divStr = String(s.rewardDivisor);
    if (PRESETS.has(divStr)) {
      divisorPresetEl.value = divStr;
      customDivisorWrapEl.classList.add("hidden");
    } else {
      divisorPresetEl.value = "custom";
      customDivisorWrapEl.classList.remove("hidden");
    }
    customDivisorInputEl.value = String(s.rewardDivisor);
    majorThresholdSelectEl.value = String(s.majorThresholdPt);
    if (majorThresholdSelectEl.value !== String(s.majorThresholdPt)) {
      majorThresholdSelectEl.value = "1";
    }
    roundingSelectEl.value = s.roundingMode;
    excludeZeroRoundedEl.checked = s.excludeZeroRounded;
    includeZeroBinsEl.checked = s.includeZeroBins;
  }

  function readSettingsFromUi() {
    const rawDiv =
      divisorPresetEl.value === "custom"
        ? Number(customDivisorInputEl.value)
        : Number(divisorPresetEl.value);
    return normalizeSettings({
      formatFilter: formatFilterSelectEl.value,
      modeFilter: modeFilterSelectEl.value,
      scope: scopeSelectEl.value,
      rewardDivisor: rawDiv,
      majorThresholdPt: Number(majorThresholdSelectEl.value),
      roundingMode: roundingSelectEl.value,
      excludeZeroRounded: excludeZeroRoundedEl.checked,
      includeZeroBins: includeZeroBinsEl.checked,
    });
  }

  async function saveSettingsAndRender() {
    if (divisorPresetEl.value === "custom") {
      customDivisorWrapEl.classList.remove("hidden");
    } else {
      customDivisorWrapEl.classList.add("hidden");
      customDivisorInputEl.value = divisorPresetEl.value;
    }
    currentSettings = readSettingsFromUi();
    // 0以下や空欄は既定値に戻るので、入力欄の表示も合わせる
    customDivisorInputEl.value = String(currentSettings.rewardDivisor);
    await chrome.storage.local.set({ settings: currentSettings });
    renderAll();
  }

  function getActiveGameIds() {
    return [...selectedIds].filter(
      (id) => gamesCache[id] && matchesGameFilters(gamesCache[id], currentSettings)
    );
  }

  function renderDistChart(bins, majorThresholdPt) {
    chartContainerEl.textContent = "";
    chartLegendEl.textContent = `赤＝${majorThresholdPt.toFixed(1)}pt以上の大悪手 / 青＝それ未満`;
    if (!bins.length) {
      chartContainerEl.appendChild(
        makeEl("div", "muted", "表示対象のデータがありません。検討ページを開いてリロードしてください。")
      );
      return;
    }

    const barWidth = Math.max(24, Math.min(48, Math.floor(860 / bins.length) - 8));
    const gap = Math.max(6, Math.min(14, Math.floor(barWidth * 0.28)));
    const padLeft = 40;
    const padRight = 18;
    const padTop = 24;
    const padBottom = 46;
    const plotH = 220;
    const plotW = Math.max(320, bins.length * (barWidth + gap) + gap);
    const totalW = padLeft + plotW + padRight;
    const totalH = padTop + plotH + padBottom;
    const maxVal = Math.max(...bins.map((b) => b.count), 1);

    const svg = svgEl("svg", {
      width: totalW,
      height: totalH,
      viewBox: `0 0 ${totalW} ${totalH}`,
      role: "img",
      "aria-label": "損失pt分布棒グラフ",
    });

    const tickStep = Math.max(1, Math.ceil(maxVal / 5));
    const yMax = tickStep * Math.ceil(maxVal / tickStep);
    for (let v = 0; v <= yMax; v += tickStep) {
      const y = padTop + plotH - (v / yMax) * plotH;
      svg.appendChild(
        svgEl("line", { x1: padLeft, y1: y, x2: padLeft + plotW, y2: y, stroke: "#e2e8f0", "stroke-width": 1 })
      );
      svg.appendChild(
        svgEl(
          "text",
          { x: padLeft - 8, y: y + 4, "text-anchor": "end", "font-size": 11, fill: "#64748b" },
          String(v)
        )
      );
    }

    bins.forEach((b, i) => {
      const x = padLeft + gap + i * (barWidth + gap);
      const h = (b.count / yMax) * plotH;
      const y = padTop + plotH - h;
      const barColor = b.lossPt >= majorThresholdPt - 1e-9 ? "#dc2626" : "#2563eb";
      svg.appendChild(
        svgEl("rect", {
          x,
          y,
          width: barWidth,
          height: h,
          rx: 3,
          fill: b.count > 0 ? barColor : "#cbd5e1",
        })
      );
      if (b.count > 0) {
        svg.appendChild(
          svgEl(
            "text",
            { x: x + barWidth / 2, y: y - 5, "text-anchor": "middle", "font-size": 11, "font-weight": 600, fill: "#0f172a" },
            String(b.count)
          )
        );
      }
      svg.appendChild(
        svgEl(
          "text",
          { x: x + barWidth / 2, y: padTop + plotH + 16, "text-anchor": "middle", "font-size": 10, fill: "#334155" },
          b.label
        )
      );
    });

    svg.appendChild(
      svgEl("line", { x1: padLeft, y1: padTop + plotH, x2: padLeft + plotW, y2: padTop + plotH, stroke: "#94a3b8", "stroke-width": 1 })
    );
    chartContainerEl.appendChild(svg);
  }

  function renderTrendChart(gameRows) {
    trendChartContainerEl.textContent = "";
    const chrono = [...gameRows].reverse().filter((r) => r.decisions > 0);
    if (chrono.length === 0) {
      trendChartContainerEl.appendChild(makeEl("div", "muted", "推移グラフを表示する対局がありません。"));
      return;
    }

    const stepW = Math.max(46, Math.min(82, Math.floor(820 / Math.max(chrono.length, 1))));
    const padLeft = 44;
    const padRight = 44;
    const padTop = 26;
    const padBottom = 42;
    const plotH = 190;
    const plotW = Math.max(320, chrono.length * stepW);
    const totalW = padLeft + plotW + padRight;
    const totalH = padTop + plotH + padBottom;

    const maxBadRate = Math.max(20, ...chrono.map((r) => r.badRatePct), 1);
    const agrVals = chrono.map((r) => r.agreementPct).filter((v) => v !== null);
    const minAgr = agrVals.length ? Math.max(0, Math.floor(Math.min(...agrVals) / 10) * 10 - 5) : 50;
    const maxAgr = 100;

    const svg = svgEl("svg", {
      width: totalW,
      height: totalH,
      viewBox: `0 0 ${totalW} ${totalH}`,
      role: "img",
      "aria-label": "対局別の悪手率と一致度の推移",
    });

    for (let i = 0; i <= 4; i++) {
      const y = padTop + plotH - (i / 4) * plotH;
      const badTick = ((maxBadRate * i) / 4).toFixed(0);
      const agrTick = (minAgr + ((maxAgr - minAgr) * i) / 4).toFixed(0);
      svg.appendChild(svgEl("line", { x1: padLeft, y1: y, x2: padLeft + plotW, y2: y, stroke: "#e2e8f0", "stroke-width": 1 }));
      svg.appendChild(svgEl("text", { x: padLeft - 6, y: y + 4, "text-anchor": "end", "font-size": 10, fill: "#dc2626" }, `${badTick}%`));
      svg.appendChild(svgEl("text", { x: padLeft + plotW + 6, y: y + 4, "text-anchor": "start", "font-size": 10, fill: "#2563eb" }, `${agrTick}%`));
    }

    const barW = Math.max(14, Math.min(34, stepW - 14));
    const agrPoints = [];

    chrono.forEach((r, i) => {
      const cx = padLeft + i * stepW + stepW / 2;
      const bh = (r.badRatePct / maxBadRate) * plotH;
      const by = padTop + plotH - bh;
      svg.appendChild(svgEl("rect", { x: cx - barW / 2, y: by, width: barW, height: bh, rx: 3, fill: "#fca5a5" }));
      svg.appendChild(
        svgEl("text", { x: cx, y: by - 4, "text-anchor": "middle", "font-size": 9, fill: "#991b1b" }, `${r.badRatePct.toFixed(1)}`)
      );
      if (r.agreementPct !== null) {
        const ay = padTop + plotH - ((r.agreementPct - minAgr) / Math.max(1, maxAgr - minAgr)) * plotH;
        agrPoints.push(`${cx},${ay}`);
        svg.appendChild(svgEl("circle", { cx, cy: ay, r: 3.5, fill: "#1d4ed8" }));
      }
      svg.appendChild(
        svgEl("text", { x: cx, y: padTop + plotH + 15, "text-anchor": "middle", "font-size": 9, fill: "#475569" }, r.gameId.slice(0, 5))
      );
      if (r.finalRank) {
        svg.appendChild(
          svgEl("text", { x: cx, y: padTop + plotH + 28, "text-anchor": "middle", "font-size": 9, fill: "#64748b" }, `${r.finalRank}位`)
        );
      }
    });

    if (agrPoints.length >= 2) {
      svg.appendChild(
        svgEl("polyline", { points: agrPoints.join(" "), fill: "none", stroke: "#1d4ed8", "stroke-width": 2 })
      );
    }

    svg.appendChild(svgEl("text", { x: padLeft, y: 14, "font-size": 10, fill: "#dc2626" }, "■ 悪手率 (左軸)"));
    svg.appendChild(svgEl("text", { x: padLeft + 100, y: 14, "font-size": 10, fill: "#1d4ed8" }, "● 一致度 (右軸)"));

    trendChartContainerEl.appendChild(svg);
  }

  function renderQuickSituation(sitRep) {
    quickSitContainerEl.textContent = "";
    if (sitRep.v6GameCount === 0) {
      quickSitContainerEl.appendChild(
        makeEl("div", "muted", "新形式で保存された対局がまだありません。riichi.miai.moe の検討ページを再読込すると状況別悪手率が表示されます。")
      );
      return;
    }

    const rowMap = {};
    for (const grp of sitRep.groups) {
      for (const r of grp.rows) {
        rowMap[r.key] = r;
      }
    }

    const highlights = [
      "dahai",
      "riichi_offer",
      "furo_offer",
      "vs_reach",
      "furo",
      "kyoku_deal_in",
    ];
    for (const k of highlights) {
      const r = rowMap[k];
      if (!r) continue;
      const box = makeEl("div", "stat-box");
      box.appendChild(makeEl("div", "stat-label", r.label));
      box.appendChild(
        makeEl("div", "stat-value", r.n > 0 ? `${r.badRatePct.toFixed(1)}%` : "-")
      );
      const sub = r.n > 0
        ? `悪手 ${r.b} / ${r.n} 手・大悪手 ${r.major} (${r.lossPer100Bad.toFixed(1)}pt/100手)`
        : "該当判断なし (0手)";
      box.appendChild(makeEl("div", "stat-sub", sub));
      quickSitContainerEl.appendChild(box);
    }
  }

  function renderSituationTab(sitRep) {
    situationContainerEl.textContent = "";
    if (sitRep.v6GameCount === 0) {
      const card = makeEl("div", "card");
      card.appendChild(
        makeEl("div", "muted", "新形式の対局が 0 戦です。保存済み対局の検討ページをリロードすると、分母付きの状況別悪手率が自動記録されます。")
      );
      situationContainerEl.appendChild(card);
      return;
    }

    for (const grp of sitRep.groups) {
      const card = makeEl("div", "card");
      card.appendChild(makeEl("h2", "", grp.title));

      const maxRate = Math.max(
        5,
        ...grp.rows.map((r) => r.badRatePct),
        ...grp.rows.map((r) => r.majorRatePct)
      );

      const tableWrap = makeEl("div", "table-scroll table-tall");
      const table = document.createElement("table");
      const thead = document.createElement("thead");
      const htr = document.createElement("tr");
      [
        "状況",
        "判断数(分母)",
        "悪手数",
        "悪手率",
        "グラフ（悪手率 / 大悪手）",
        `大悪手(${sitRep.majorThresholdPt.toFixed(1)}pt+)`,
        "不一致(率)",
        "損失pt(悪手)",
        "pt/100手",
        "平均損失",
        "絞込",
      ].forEach((label, idx) => {
        const th = document.createElement("th");
        if ([1, 2, 3, 5, 6, 7, 8, 9].includes(idx)) th.className = "num";
        th.textContent = label;
        htr.appendChild(th);
      });
      thead.appendChild(htr);
      table.appendChild(thead);

      const tbody = document.createElement("tbody");
      for (const r of grp.rows) {
        const tr = document.createElement("tr");

        const tdLabel = document.createElement("td");
        tdLabel.textContent = r.label;
        if (r.n > 0 && r.n < 20) {
          tdLabel.appendChild(document.createTextNode(" "));
          tdLabel.appendChild(makeEl("span", "pill", "少標本"));
        }

        const tdN = makeEl("td", "num", `${r.n}`);
        const tdB = makeEl("td", "num", `${r.b}`);
        const tdBR = makeEl("td", "num", r.n > 0 ? `${r.badRatePct.toFixed(2)}%` : "-");

        // 横棒グラフセル
        const tdBar = document.createElement("td");
        const barTrack = makeEl("div", "inline-bar-track");
        if (r.n > 0) {
          const badW = Math.min(100, (r.badRatePct / maxRate) * 100);
          const majW = Math.min(100, (r.majorRatePct / maxRate) * 100);
          const barBad = makeEl("div", "inline-bar-bad");
          barBad.style.width = `${badW}%`;
          const barMaj = makeEl("div", "inline-bar-major");
          barMaj.style.width = `${majW}%`;
          barTrack.append(barBad, barMaj);
        }
        tdBar.appendChild(barTrack);

        const tdMaj = makeEl(
          "td",
          "num",
          r.n > 0 ? `${r.major} (${r.majorRatePct.toFixed(2)}%)` : "-"
        );
        const tdMiss = makeEl(
          "td",
          "num",
          r.n > 0 ? `${r.miss} (${r.mismatchRatePct.toFixed(1)}%)` : "-"
        );
        const tdLoss = makeEl("td", "num", r.n > 0 ? `${r.lossPtBad.toFixed(2)}` : "-");
        const tdP100 = makeEl("td", "num", r.n > 0 ? `${r.lossPer100Bad.toFixed(2)}` : "-");
        const tdMean = makeEl("td", "num", r.b > 0 ? `${r.meanLossBad.toFixed(2)}` : "-");

        const tdJump = document.createElement("td");
        const btn = makeEl("button", "mini-btn", "局面表示");
        btn.disabled = r.n === 0;
        btn.addEventListener("click", () => {
          eventSitFilterEl.value = r.key;
          renderEventsTable(lastDistStats.items);
          activateTab("events");
        });
        tdJump.appendChild(btn);

        tr.append(tdLabel, tdN, tdB, tdBR, tdBar, tdMaj, tdMiss, tdLoss, tdP100, tdMean, tdJump);
        tbody.appendChild(tr);
      }

      table.appendChild(tbody);
      tableWrap.appendChild(table);
      card.appendChild(tableWrap);
      situationContainerEl.appendChild(card);
    }
  }

  function renderEventsTable(items) {
    eventsTbodyEl.textContent = "";
    const sitKey = eventSitFilterEl.value || "all";
    const q = String(eventSearchInputEl.value || "").trim().toLowerCase();

    const filtered = items.filter((ev) => {
      if (sitKey !== "all" && !eventMatchesSituationKey(ev, sitKey)) return false;
      if (q) {
        const hay = [
          ev.gameId,
          ev.round,
          window.MiaiLossUtils.jaTiles(ev.actualTile),
          window.MiaiLossUtils.jaTiles(ev.bestTile),
          SITUATION_LABEL_MAP[ev.category] || "",
          SITUATION_LABEL_MAP[ev.oppThreat] || "",
          OUTCOME_LABELS[ev.kyokuOutcome] || "",
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const top = filtered.slice(0, 200);
    eventsFilterMetaEl.textContent = `一致 ${filtered.length} 件（上位 ${top.length} 件表示）` +
      (sitKey !== "all" ? " ※状況フィルタ中は 新形式対局の局面のみヒットします" : "");

    if (top.length === 0) {
      const tr = document.createElement("tr");
      const td = makeEl("td", "muted", "条件に合う局面はありません。");
      td.colSpan = 10;
      td.style.padding = "14px 10px";
      tr.appendChild(td);
      eventsTbodyEl.appendChild(tr);
      return;
    }

    for (const ev of top) {
      const tr = document.createElement("tr");

      const tdRound = makeEl("td", "", `${ev.round || "-"}${ev.honba > 0 ? ` ${ev.honba}本場` : ""}`);
      const tdTurn = makeEl("td", "num", ev.turn > 0 ? `${ev.turn}` : "-");
      const tdActual = makeEl("td", "", `${window.MiaiLossUtils.jaTiles(ev.actualTile) || "-"}${ev.tsumogiri ? "(切)" : ""}`);
      const tdBest = makeEl("td", "", window.MiaiLossUtils.jaTiles(ev.bestTile) || "-");
      const tdLoss = makeEl(
        "td",
        "num",
        `${(ev.computedLossTenths / 10).toFixed(1)}pt (${ev.computedRawLoss.toFixed(2)})`
      );
      if (ev.isMajor) tdLoss.classList.add("text-danger");

      const tdDiff = makeEl(
        "td",
        "num",
        ev.rawRewardDiff !== null && ev.rawRewardDiff !== undefined ? String(ev.rawRewardDiff) : "-"
      );

      const pAct = Number.isFinite(ev.playedP) ? `${(ev.playedP * 100).toFixed(1)}%` : "-";
      const pBest = Number.isFinite(ev.bestP) ? `${(ev.bestP * 100).toFixed(1)}%` : "-";
      const tdProb = makeEl("td", "num", `${pAct} / ${pBest}`);

      const tdTags = document.createElement("td");
      const tagTexts = [];
      if (ev.category) tagTexts.push(SITUATION_LABEL_MAP[ev.category] || ev.category);
      if (ev.oppThreat === "vs_1_reach" || ev.oppThreat === "vs_2plus_reach") {
        tagTexts.push(SITUATION_LABEL_MAP[ev.oppThreat]);
      }
      if (ev.kyokuOutcome === "deal_in") tagTexts.push("放銃局");
      else if (ev.isAllLast) tagTexts.push("オーラス");
      tagTexts.forEach((txt, idx) => {
        if (idx > 0) tdTags.appendChild(document.createTextNode(" "));
        const cls = txt === "放銃局" || txt.startsWith("対") ? "pill pill-bad" : "pill";
        tdTags.appendChild(makeEl("span", cls, txt));
      });
      if (tagTexts.length === 0) tdTags.textContent = "-";

      const tdFlag = document.createElement("td");
      if (ev.bad) {
        tdFlag.appendChild(makeEl("span", "pill pill-bad", ev.isMajor ? "大悪手" : "悪手"));
      } else if (!ev.matched) {
        tdFlag.appendChild(makeEl("span", "pill pill-miss", "不一致"));
      } else {
        tdFlag.textContent = "一致";
      }

      const tdLink = document.createElement("td");
      if (ev.jumpUrl) {
        const a = document.createElement("a");
        a.className = "jump-link";
        a.href = ev.jumpUrl;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.textContent = "開く";
        tdLink.appendChild(a);
      } else {
        tdLink.textContent = "-";
      }

      tr.append(tdRound, tdTurn, tdActual, tdBest, tdLoss, tdDiff, tdProb, tdTags, tdFlag, tdLink);
      eventsTbodyEl.appendChild(tr);
    }
  }

  function renderGamesTable() {
    gamesTbodyEl.textContent = "";
    const allIds = Object.keys(gamesCache).filter((id) =>
      matchesGameFilters(gamesCache[id], currentSettings)
    );
    const rows = buildGameSummaryRows(gamesCache, allIds, currentSettings);

    if (rows.length === 0) {
      const tr = document.createElement("tr");
      const td = makeEl("td", "muted", "条件に一致する保存済み対局はありません。");
      td.colSpan = 12;
      td.style.padding = "14px 10px";
      tr.appendChild(td);
      gamesTbodyEl.appendChild(tr);
      return;
    }

    for (const r of rows) {
      const tr = document.createElement("tr");

      const tdCheck = document.createElement("td");
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = selectedIds.has(r.gameId);
      cb.addEventListener("change", () => {
        if (cb.checked) selectedIds.add(r.gameId);
        else selectedIds.delete(r.gameId);
        renderAllExceptGamesTable();
      });
      tdCheck.appendChild(cb);

      const tdId = document.createElement("td");
      const idLink = document.createElement("a");
      idLink.className = "jump-link";
      idLink.href = `https://riichi.miai.moe/r/${encodeURIComponent(r.gameId)}`;
      idLink.target = "_blank";
      idLink.rel = "noopener noreferrer";
      idLink.textContent = r.gameId;
      tdId.appendChild(idLink);

      const tdMode = makeEl("td", "", [r.formatLabel, r.mode].filter(Boolean).join(" / "));
      const tdPlayer = makeEl("td", "", r.playerName);
      const tdRank = makeEl(
        "td",
        "num",
        r.finalRank ? `${r.finalRank}位 (${r.finalScore ?? "-"})` : "-"
      );
      const tdDate = makeEl("td", "", formatDate(r.fetchedAt));
      const tdDec = makeEl("td", "num", String(r.decisions || "-"));
      const tdBad = makeEl(
        "td",
        "num",
        r.decisions > 0 ? `${r.bad} (${r.badRatePct.toFixed(1)}%)` : String(r.bad)
      );
      const tdMaj = makeEl("td", "num", `${r.major}`);
      const tdAgr = makeEl("td", "num", r.agreementPct !== null ? `${r.agreementPct.toFixed(1)}%` : "-");
      const tdP100 = makeEl("td", "num", r.decisions > 0 ? `${r.lossPer100Bad.toFixed(2)}` : "-");

      const tdStatus = document.createElement("td");
      if (r.isV6) {
        tdStatus.appendChild(makeEl("span", "pill pill-ok", "対応済"));
      } else {
        tdStatus.appendChild(makeEl("span", "pill pill-miss", "要再読込"));
      }

      tr.append(tdCheck, tdId, tdMode, tdPlayer, tdRank, tdDate, tdDec, tdBad, tdMaj, tdAgr, tdP100, tdStatus);
      gamesTbodyEl.appendChild(tr);
    }
  }

  function renderKyokusTable(activeIds) {
    kyokusTbodyEl.textContent = "";
    const outFilter = kyokuOutcomeFilterEl.value || "all";
    const rows = [];
    for (const id of activeIds) {
      const g = gamesCache[id];
      if (!Array.isArray(g?.kyokuSummaries)) continue;
      for (const k of g.kyokuSummaries) {
        if (outFilter !== "all" && k.outcome !== outFilter) continue;
        rows.push({ gameId: id, ...k });
      }
    }

    if (rows.length === 0) {
      const tr = document.createElement("tr");
      const td = makeEl("td", "muted", "該当する局ログがありません（新形式対局で記録されます）。");
      td.colSpan = 11;
      td.style.padding = "14px 10px";
      tr.appendChild(td);
      kyokusTbodyEl.appendChild(tr);
      return;
    }

    for (const k of rows.slice(0, 300)) {
      const tr = document.createElement("tr");
      if (k.outcome === "deal_in") tr.classList.add("row-warn");

      const tdGame = makeEl("td", "", k.gameId.slice(0, 8));
      const tdRound = makeEl("td", "", `${k.round}${k.honba > 0 ? ` ${k.honba}本場` : ""}`);
      const tdRole = makeEl("td", "", k.isOya ? "親" : "子");
      const tdOut = document.createElement("td");
      const outCls = k.outcome === "deal_in"
        ? "pill pill-bad"
        : (k.outcome === "tsumo_win" || k.outcome === "ron_win")
          ? "pill pill-ok"
          : "pill";
      tdOut.appendChild(makeEl("span", outCls, OUTCOME_LABELS[k.outcome] || k.outcome));

      const tdDelta = makeEl("td", "num", k.delta > 0 ? `+${k.delta}` : String(k.delta ?? 0));
      const tdRank = makeEl("td", "num", k.myRank ? `${k.myRank}位` : "-");
      const tdDec = makeEl("td", "num", String(k.decisions ?? 0));
      const rate = k.decisions > 0 ? `${((k.bad / k.decisions) * 100).toFixed(1)}%` : "-";
      const tdBad = makeEl("td", "num", `${k.bad ?? 0} (${rate})`);
      const lossPt = Number((Number(k.sumRawDiffBad || 0) / currentSettings.rewardDivisor).toFixed(2));
      const tdLoss = makeEl("td", "num", `${lossPt.toFixed(2)}`);

      const flags = [];
      if (k.selfReached) flags.push("自リーチ");
      if (k.selfFuro) flags.push("自副露");
      if (k.oppReachCount > 0) flags.push(`他リーチ${k.oppReachCount}`);
      const tdFlags = makeEl("td", "", flags.join(" / ") || "-");

      const tdLink = document.createElement("td");
      if (Number.isInteger(k.startStep)) {
        const a = document.createElement("a");
        a.className = "jump-link";
        a.href = buildJumpUrl(k.gameId, k.startStep);
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.textContent = "局頭";
        tdLink.appendChild(a);
      } else {
        tdLink.textContent = "-";
      }

      tr.append(tdGame, tdRound, tdRole, tdOut, tdDelta, tdRank, tdDec, tdBad, tdLoss, tdFlags, tdLink);
      kyokusTbodyEl.appendChild(tr);
    }
  }

  function renderAllExceptGamesTable() {
    const activeIds = getActiveGameIds();
    const dist = aggregateLossDistribution(gamesCache, activeIds, currentSettings);
    const sitRep = aggregateSituationReport(gamesCache, activeIds, currentSettings);
    const gameRows = buildGameSummaryRows(gamesCache, activeIds, currentSettings);
    lastDistStats = dist;

    statGamesEl.textContent = `${activeIds.length} 戦`;
    statV6GamesEl.textContent = `状況分析対応: ${sitRep.v6GameCount} 戦`;

    if (sitRep.v6GameCount > 0) {
      statBadRateEl.textContent = `${sitRep.badRatePct.toFixed(2)}%`;
      statBadRateSubEl.textContent = `悪手 ${sitRep.totalBad} / ${sitRep.totalDecisions} 手`;
      statMajorRateEl.textContent = `${sitRep.majorRatePct.toFixed(2)}%`;
      statMajorSubEl.textContent = `大悪手 ${sitRep.totalMajorBad} 手（悪手損失の ${sitRep.majorShareBadPct.toFixed(1)}%）`;
      statLossPer100El.textContent = `${sitRep.lossPer100Bad.toFixed(2)} pt`;
      statLossPer100SubEl.textContent = `悪手合計 ${sitRep.totalLossPtBad.toFixed(2)} pt / ${sitRep.totalDecisions} 手`;
      statMatchRateSubEl.textContent = `1位一致率 ${sitRep.matchRatePct.toFixed(2)}% (${sitRep.totalMatched}/${sitRep.totalDecisions})`;
    } else {
      statBadRateEl.textContent = "-";
      statBadRateSubEl.textContent = "新形式対局なし";
      statMajorRateEl.textContent = "-";
      statMajorSubEl.textContent = `${dist.majorBlunderCount} 手 / 損失構成 ${dist.majorSharePct.toFixed(1)}%`;
      statLossPer100El.textContent = "-";
      statLossPer100SubEl.textContent = `悪手合計(現表示): ${dist.totalLossPt.toFixed(1)} pt`;
      statMatchRateSubEl.textContent = "再読込で分母集計に対応";
    }

    // 他の KPI と母集団を揃える（対応対局があればその対局だけ）
    const agreement =
      sitRep.v6GameCount > 0 ? sitRep.weightedAgreementV6Pct : sitRep.weightedAgreementPct;
    statAgreementEl.textContent = agreement !== null ? `${agreement.toFixed(2)}%` : "-";

    statCountEl.textContent = `${dist.count} 手`;
    statDistSubEl.textContent =
      `計 ${dist.totalLossPt.toFixed(1)}pt / 平均 ${dist.meanPt.toFixed(2)} / 中央値 ${dist.medianPt.toFixed(1)}` +
      (dist.zeroExcludedCount > 0 ? `（0.0除外 ${dist.zeroExcludedCount}）` : "");

    if (sitRep.legacyGameCount > 0) {
      legacyBannerEl.textContent =
        `選択中の ${activeIds.length} 戦のうち ${sitRep.legacyGameCount} 戦は旧バージョンで保存されたため状況別集計の対象外です。「対局・局ログ」タブのリンクから対象ページを開き直すと自動で更新されます。`;
      legacyBannerEl.classList.remove("hidden");
    } else {
      legacyBannerEl.classList.add("hidden");
    }

    renderDistChart(dist.bins, currentSettings.majorThresholdPt);
    renderTrendChart(gameRows);
    renderQuickSituation(sitRep);
    renderSituationTab(sitRep);
    renderEventsTable(dist.items);
    renderKyokusTable(activeIds);
  }

  function renderAll() {
    renderGamesTable();
    renderAllExceptGamesTable();
  }

  async function initAndLoad({ selectAll = true } = {}) {
    const { games = {}, settings = DEFAULT_SETTINGS } =
      await chrome.storage.local.get(["games", "settings"]);
    currentSettings = normalizeSettings(settings);
    gamesCache = games;
    populateModeFilterOptions();
    populateEventSitFilterOptions();
    applySettingsToUi(currentSettings);

    if (selectAll) {
      selectedIds.clear();
      for (const id of Object.keys(gamesCache)) selectedIds.add(id);
    } else {
      for (const id of [...selectedIds]) {
        if (!gamesCache[id]) selectedIds.delete(id);
      }
    }
    renderAll();
  }

  // イベント登録
  [
    formatFilterSelectEl,
    modeFilterSelectEl,
    scopeSelectEl,
    divisorPresetEl,
    customDivisorInputEl,
    majorThresholdSelectEl,
    roundingSelectEl,
    excludeZeroRoundedEl,
    includeZeroBinsEl,
  ].forEach((el) => el.addEventListener("change", saveSettingsAndRender));

  eventSitFilterEl.addEventListener("change", () => renderEventsTable(lastDistStats.items));
  eventSearchInputEl.addEventListener("input", () => renderEventsTable(lastDistStats.items));
  kyokuOutcomeFilterEl.addEventListener("change", () => renderKyokusTable(getActiveGameIds()));

  selectAllBtn.addEventListener("click", () => {
    for (const id of Object.keys(gamesCache)) selectedIds.add(id);
    renderAll();
  });

  clearSelectionBtn.addEventListener("click", () => {
    selectedIds.clear();
    renderAll();
  });

  deleteSelectedBtn.addEventListener("click", async () => {
    const ids = [...selectedIds].filter((id) => gamesCache[id]);
    if (ids.length === 0) return;
    const ok = confirm(`選択した ${ids.length} 件の対局データを削除しますか？`);
    if (!ok) return;

    const { games = {}, lastCapturedGameId = "" } =
      await chrome.storage.local.get(["games", "lastCapturedGameId"]);
    for (const id of ids) {
      delete games[id];
      selectedIds.delete(id);
    }
    await chrome.storage.local.set({
      games,
      lastCapturedGameId: ids.includes(lastCapturedGameId) ? "" : lastCapturedGameId,
    });
    await initAndLoad({ selectAll: false });
    setStatus(`${ids.length} 件削除しました。`);
  });

  exportCsvBtn.addEventListener("click", () => {
    const ids = getActiveGameIds();
    const csv = buildLossEventsCsv(gamesCache, ids, currentSettings);
    const rowCount = csv.split("\r\n").length - 1;
    if (rowCount <= 0) {
      setStatus("出力対象のイベントがありません。");
      return;
    }
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(`miai-loss-events-${stamp}.csv`, csv, "text/csv;charset=utf-8");
    setStatus(`局面CSV ${rowCount} 件を出力しました（係数 ÷${currentSettings.rewardDivisor}）。`);
  });

  exportSitCsvBtn.addEventListener("click", () => {
    const ids = getActiveGameIds();
    const rep = aggregateSituationReport(gamesCache, ids, currentSettings);
    if (rep.v6GameCount === 0) {
      setStatus("新形式対局が選択されていません。");
      return;
    }
    const csv = buildSituationSummaryCsv(gamesCache, ids, currentSettings);
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(`miai-situation-summary-${stamp}.csv`, csv, "text/csv;charset=utf-8");
    setStatus(`状況別CSVを出力しました（対応 ${rep.v6GameCount} 戦）。`);
  });

  exportGameCsvBtn.addEventListener("click", () => {
    const ids = getActiveGameIds();
    if (ids.length === 0) {
      setStatus("出力対象の対局がありません。");
      return;
    }
    const csv = buildGameSummaryCsv(gamesCache, ids, currentSettings);
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(`miai-game-summary-${stamp}.csv`, csv, "text/csv;charset=utf-8");
    setStatus(`対局別CSV ${ids.length} 件を出力しました。`);
  });

  exportJsonBtn.addEventListener("click", () => {
    const stamp = new Date().toISOString().slice(0, 10);
    const payload = JSON.stringify(
      { schemaVersion: SCHEMA_VERSION, settings: currentSettings, games: gamesCache },
      null,
      2
    );
    downloadTextFile(
      `miai-scouter-backup-${stamp}.json`,
      payload,
      "application/json;charset=utf-8"
    );
    setStatus("JSON バックアップを出力しました。");
  });

  importJsonBtn.addEventListener("click", () => {
    importJsonInput.value = "";
    importJsonInput.click();
  });

  importJsonInput.addEventListener("change", async () => {
    const file = importJsonInput.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const incoming = parsed?.games;
      if (!incoming || typeof incoming !== "object" || Array.isArray(incoming)) {
        setStatus("JSON 形式が不正です（トップレベルに games オブジェクトが必要です）。");
        return;
      }
      const { games = {} } = await chrome.storage.local.get("games");
      // 新形式の対局を古いバックアップで上書きしない
      const merged = { ...games };
      let kept = 0;
      for (const [id, game] of Object.entries(incoming)) {
        if (!game || typeof game !== "object") continue;
        if (hasSituationStats(merged[id]) && !hasSituationStats(game)) {
          kept += 1;
          continue;
        }
        merged[id] = game;
      }
      await chrome.storage.local.set({ schemaVersion: SCHEMA_VERSION, games: merged });
      await initAndLoad({ selectAll: true });
      setStatus(
        `${Object.keys(incoming).length - kept} 件を取り込みました` +
          (kept > 0 ? `（古い形式の ${kept} 件は上書きしませんでした）。` : "。")
      );
    } catch (err) {
      setStatus(`JSON 読込エラー: ${err?.message || err}`);
    }
  });

  initAndLoad({ selectAll: true });
})();
