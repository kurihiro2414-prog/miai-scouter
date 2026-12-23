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
  const MSG_TYPE = "MIAI_SCOUTER_RAW_JSON";
  const {
    SCHEMA_VERSION,
    CAPTURE_VERSION,
    DEFAULT_SETTINGS,
    extractReviewAnalysis,
    buildStepMap,
  } = window.MiaiLossUtils;

  // chrome.storage.local への同時書き込み競合を避けるための直列キュー
  let writeQueue = Promise.resolve();

  function enqueueWrite(task) {
    writeQueue = writeQueue.then(task).catch((err) => {
      console.error("[Miai Scouter] storage write error:", err);
    });
    return writeQueue;
  }

  function extractIdFromUrl(url) {
    const m =
      String(url || "").match(/\/api\/reviews\/([^/?#]+)/i) ||
      String(url || "").match(/\/([^/?#]+)(?:\.json)?(?:[?#]|$)/);
    return m ? m[1] : "";
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    if (event.origin !== window.location.origin) return;
    if (event.data?.type !== MSG_TYPE) return;

    const { url, payload } = event.data;
    if (!payload || typeof payload !== "object") return;

    const gameId = String(payload.id ?? extractIdFromUrl(url));
    if (!gameId) return;

    const review =
      payload.review && typeof payload.review === "object" && !Array.isArray(payload.review)
        ? payload.review
        : null;

    if (!review) {
      return;
    }

    enqueueWrite(async () => {
      const { games = {}, settings = DEFAULT_SETTINGS } =
        await chrome.storage.local.get(["games", "settings"]);
      const rewardDivisor =
        Number.isFinite(Number(settings?.rewardDivisor)) && Number(settings.rewardDivisor) > 0
          ? Number(settings.rewardDivisor)
          : DEFAULT_SETTINGS.rewardDivisor;

      const analysis = extractReviewAnalysis(payload, rewardDivisor);
      const {
        lossEvents,
        situationStats,
        kyokuSummaries,
        finalScores,
        finalScore,
        finalRank,
        finalPtEstimate,
      } = analysis;

      const badCount = lossEvents.filter((e) => e.bad).length;
      const mismatchCount = lossEvents.filter((e) => e.isMismatch).length;
      const seat = Number.isInteger(review.seat) ? review.seat : null;
      const playerName =
        seat !== null && Array.isArray(review.names) ? String(review.names[seat] ?? "") : "";
      const summary =
        review.summary && typeof review.summary === "object" ? review.summary : null;

      const prev = games[gameId] ?? {};
      const next = {
        ...prev,
        gameId,
        sourceUrl: window.location.href,
        apiUrl: String(url || ""),
        fetchedAt: new Date().toISOString(),
        firstFetchedAt: prev.firstFetchedAt ?? prev.fetchedAt ?? new Date().toISOString(),
        source: "json-hook",
        captureVersion: CAPTURE_VERSION,
        status: payload.status ?? prev.status ?? null,
        reviewer: payload.reviewer ?? prev.reviewer ?? null,
        reviewFormat: review.format ?? prev.reviewFormat ?? null,
        botName: review.bot_name ?? prev.botName ?? null,
        mode: review.mode ?? prev.mode ?? null,
        east: typeof review.east === "boolean" ? review.east : (prev.east ?? null),
        seat: seat ?? prev.seat ?? null,
        playerName: playerName || prev.playerName || "",
        pointsPerPt: review.points_per_pt ?? prev.pointsPerPt ?? null,
        placePoints: Array.isArray(review.place_points)
          ? review.place_points
          : (prev.placePoints ?? null),
        summary: summary ?? prev.summary ?? null,
        finalScores: finalScores ?? prev.finalScores ?? null,
        finalScore: finalScore ?? prev.finalScore ?? null,
        finalRank: finalRank ?? prev.finalRank ?? null,
        finalPtEstimate: finalPtEstimate ?? prev.finalPtEstimate ?? null,
        sourceArrayKey: Array.isArray(review.decisions) ? "review.decisions" : "",
        itemsCount: Array.isArray(review.decisions) ? review.decisions.length : 0,
        multiOptionCount: situationStats?.totalDecisions ?? prev.multiOptionCount ?? null,
        recordedBadCount: badCount,
        recordedMismatchCount: mismatchCount,
      };

      const hasDecisions = Array.isArray(review.decisions) && review.decisions.length > 0;
      if (hasDecisions || !Array.isArray(prev.lossEvents)) {
        next.lossEvents = lossEvents;
      }
      if (situationStats && (hasDecisions || !prev.situationStats)) {
        next.situationStats = situationStats;
      }
      if (Array.isArray(kyokuSummaries) && kyokuSummaries.length > 0) {
        next.kyokuSummaries = kyokuSummaries;
      }

      const events = Array.isArray(review.events) ? review.events : [];
      if (hasDecisions && events.length) {
        const stepAt = buildStepMap(events);
        const stops = new Set();
        for (const d of review.decisions) stops.add(stepAt[d.at]);
        events.forEach((e, i) => { if (e.type === "hora" || e.type === "ryukyoku") stops.add(stepAt[i]); });
        window.MiaiPanel?.update(gameId, {
          analysis,
          summary,
          stops: [...stops].filter(Number.isInteger).sort((a, b) => a - b),
          total: Math.max(...stepAt.filter(Number.isInteger)) + 1,
        });
      }

      games[gameId] = next;
      await chrome.storage.local.set({
        schemaVersion: SCHEMA_VERSION,
        games,
        lastCapturedGameId: gameId,
      });

      console.log("[Miai Scouter] Review saved (v0.8.0)", {
        gameId,
        rawDecisions: next.itemsCount,
        multiOptionDecisions: next.multiOptionCount,
        savedEvents: next.lossEvents.length,
        badCount,
        mismatchCount,
        finalRank: next.finalRank,
        finalScore: next.finalScore,
        rewardDivisor,
      });
    });
  });
})();
