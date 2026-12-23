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
    DEFAULT_SETTINGS,
    normalizeSettings,
    hasSituationStats,
    agreementPercent,
    aggregateSituationReport,
    buildLossEventsCsv,
    buildSituationSummaryCsv,
    downloadTextFile,
    buildJumpUrl,
  } = window.MiaiLossUtils;

  const gamesCountEl = document.getElementById("gamesCount");
  const v6CountEl = document.getElementById("v6Count");
  const overallBadRateEl = document.getElementById("overallBadRate");
  const badMissCountEl = document.getElementById("badMissCount");
  const lastGameIdEl = document.getElementById("lastGameId");
  const lastSummaryEl = document.getElementById("lastSummary");
  const storageUsageEl = document.getElementById("storageUsage");
  const legacyNoticeEl = document.getElementById("legacyNotice");
  const openReportBtn = document.getElementById("openReportBtn");
  const exportCsvBtn = document.getElementById("exportCsvBtn");
  const exportSitCsvBtn = document.getElementById("exportSitCsvBtn");
  const inspectBtn = document.getElementById("inspectBtn");
  const copySampleBtn = document.getElementById("copySampleBtn");
  const downloadSampleBtn = document.getElementById("downloadSampleBtn");
  const sampleOutputEl = document.getElementById("sampleOutput");
  const statusMsgEl = document.getElementById("statusMsg");

  let lastSampleText = "";

  function setStatus(msg) {
    statusMsgEl.textContent = msg;
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes)) return "-";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  async function refreshSummary() {
    const { games = {}, lastCapturedGameId = "", settings = DEFAULT_SETTINGS } =
      await chrome.storage.local.get(["games", "lastCapturedGameId", "settings"]);
    const s = normalizeSettings(settings);
    const ids = Object.keys(games);
    let totalBad = 0;
    let totalMismatch = 0;
    let v6Count = 0;

    for (const id of ids) {
      if (hasSituationStats(games[id])) v6Count += 1;
      for (const ev of games[id]?.lossEvents ?? []) {
        if (ev.bad === true) totalBad += 1;
        if (ev.matched === false || ev.isMismatch === true) totalMismatch += 1;
      }
    }

    const legacyCount = ids.length - v6Count;
    gamesCountEl.textContent = `${ids.length} 戦`;
    v6CountEl.textContent = `${v6Count} / ${ids.length} 戦`;
    badMissCountEl.textContent = `${totalBad} 手 / ${totalMismatch} 手`;

    if (v6Count > 0) {
      const rep = aggregateSituationReport(games, ids, s);
      overallBadRateEl.textContent = `${rep.badRatePct.toFixed(2)}%（大悪手 ${rep.majorRatePct.toFixed(2)}%・${rep.totalDecisions}手）`;
    } else {
      overallBadRateEl.textContent = "未集計（ページ再読込が必要）";
    }

    if (legacyCount > 0) {
      legacyNoticeEl.textContent = `${legacyCount} 戦は旧バージョンで保存されたため状況別集計の対象外です。対象の検討ページを再読込すると自動で状況別集計に追加されます。`;
      legacyNoticeEl.classList.remove("hidden");
    } else {
      legacyNoticeEl.classList.add("hidden");
    }

    try {
      if (chrome.storage.local.getBytesInUse) {
        const bytes = await chrome.storage.local.getBytesInUse(null);
        storageUsageEl.textContent = formatBytes(bytes);
      } else {
        storageUsageEl.textContent = "-";
      }
    } catch {
      storageUsageEl.textContent = "-";
    }

    const latestId =
      lastCapturedGameId && games[lastCapturedGameId]
        ? lastCapturedGameId
        : ids.sort((a, b) =>
            String(games[b]?.fetchedAt ?? "").localeCompare(
              String(games[a]?.fetchedAt ?? "")
            )
          )[0] || "";

    if (!latestId) {
      lastGameIdEl.textContent = "未取得";
      lastSummaryEl.textContent = "-";
      return;
    }

    const g = games[latestId];
    const rankStr = Number.isInteger(g.finalRank) ? `（${g.finalRank}位 ${g.finalScore ?? ""}点）` : "";
    lastGameIdEl.textContent = `${latestId}${rankStr}`;
    if (g.summary && typeof g.summary === "object") {
      const pct = agreementPercent(g.summary);
      const agr = pct !== null ? `${pct.toFixed(1)}%` : "-";
      lastSummaryEl.textContent = `悪手 ${g.summary.bad ?? "-"} / 一致 ${g.summary.matched ?? "-"} / 計 ${g.summary.decisions ?? "-"} (一致度 ${agr})`;
    } else {
      lastSummaryEl.textContent = `保存 ${g.lossEvents?.length ?? 0} 件`;
    }
  }

  openReportBtn.addEventListener("click", () => {
    chrome.runtime.openOptionsPage();
  });

  exportCsvBtn.addEventListener("click", async () => {
    const { games = {}, settings = DEFAULT_SETTINGS } =
      await chrome.storage.local.get(["games", "settings"]);
    const s = normalizeSettings(settings);
    const ids = Object.keys(games);
    const csv = buildLossEventsCsv(games, ids, s);
    const rowCount = csv.split("\r\n").length - 1;
    if (rowCount <= 0) {
      setStatus("出力対象のイベントが 0 件です。検討ページをリロードしてください。");
      return;
    }
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(
      `miai-loss-events-${stamp}.csv`,
      csv,
      "text/csv;charset=utf-8"
    );
    setStatus(`局面CSV ${rowCount} 件を出力しました（係数 ÷${s.rewardDivisor}）。`);
  });

  exportSitCsvBtn.addEventListener("click", async () => {
    const { games = {}, settings = DEFAULT_SETTINGS } =
      await chrome.storage.local.get(["games", "settings"]);
    const s = normalizeSettings(settings);
    const ids = Object.keys(games);
    const rep = aggregateSituationReport(games, ids, s);
    if (rep.v6GameCount === 0) {
      setStatus("新形式の対局がありません。検討ページを再読込してください。");
      return;
    }
    const csv = buildSituationSummaryCsv(games, ids, s);
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(
      `miai-situation-summary-${stamp}.csv`,
      csv,
      "text/csv;charset=utf-8"
    );
    setStatus(`状況別CSVを出力しました（対応 ${rep.v6GameCount} 戦）。`);
  });

  inspectBtn.addEventListener("click", async () => {
    try {
      const { games = {}, lastCapturedGameId = "", settings = DEFAULT_SETTINGS } =
        await chrome.storage.local.get(["games", "lastCapturedGameId", "settings"]);
      const s = normalizeSettings(settings);

      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      const tabUrl = String(tab?.url || "");
      const m = tabUrl.match(/\/r\/([^/?#]+)/i);
      const targetId = m ? m[1] : lastCapturedGameId;
      const game = targetId ? games[targetId] : null;

      if (!game || !Array.isArray(game.lossEvents)) {
        setStatus("保存データがありません。検討ページを開いてリロードしてください。");
        return;
      }

      const badEvents = game.lossEvents
        .filter((e) => e.bad === true)
        .sort((a, b) => (b.rawRewardDiff ?? 0) - (a.rawRewardDiff ?? 0))
        .slice(0, 5)
        .map((e) => ({
          round: e.round,
          honba: e.honba,
          turn: e.turn,
          at: e.at,
          category: e.category ?? null,
          selfState: e.selfState ?? null,
          oppThreat: e.oppThreat ?? null,
          actualTile: e.actualTile,
          bestTile: e.bestTile,
          playedReward: e.playedReward,
          bestReward: e.bestReward,
          rawRewardDiff: e.rawRewardDiff,
          assumedPt:
            e.rawRewardDiff !== null
              ? Number((e.rawRewardDiff / s.rewardDivisor).toFixed(3))
              : null,
          jumpUrl: buildJumpUrl(targetId, e.step),
        }));

      const payload = {
        gameId: targetId,
        captureVersion: game.captureVersion ?? "legacy",
        currentDivisor: s.rewardDivisor,
        finalRank: game.finalRank ?? null,
        finalScore: game.finalScore ?? null,
        finalPtEstimate: game.finalPtEstimate ?? null,
        summary: game.summary ?? null,
        situationSummary: game.situationStats
          ? {
              totalDecisions: game.situationStats.totalDecisions,
              badCount: game.situationStats.badCount,
              mismatchCount: game.situationStats.mismatchCount,
              byCategory: game.situationStats.byCategory,
              byOppThreat: game.situationStats.byOppThreat,
            }
          : null,
        savedEventCount: game.lossEvents.length,
        badTop5: badEvents,
      };

      lastSampleText = JSON.stringify(payload, null, 2);
      sampleOutputEl.value = lastSampleText;
      sampleOutputEl.classList.remove("hidden");
      copySampleBtn.disabled = false;
      downloadSampleBtn.disabled = false;
      setStatus(`悪手サンプル ${badEvents.length} 件を取得しました（保存計 ${game.lossEvents.length} 件）。`);
    } catch (err) {
      setStatus(`取得エラー: ${err?.message || err}`);
    }
  });

  copySampleBtn.addEventListener("click", async () => {
    if (!lastSampleText) return;
    try {
      await navigator.clipboard.writeText(lastSampleText);
      setStatus("クリップボードにコピーしました。");
    } catch {
      sampleOutputEl.select();
      setStatus("テキストを選択しました（Ctrl+C でコピーしてください）。");
    }
  });

  downloadSampleBtn.addEventListener("click", () => {
    if (!lastSampleText) return;
    downloadTextFile(
      "miai-bad-sample.json",
      lastSampleText,
      "application/json;charset=utf-8"
    );
    setStatus("miai-bad-sample.json を保存しました。");
  });

  refreshSummary();
})();
