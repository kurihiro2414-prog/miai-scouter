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
  const SCHEMA_VERSION = 4;
  const CAPTURE_VERSION = "0.8.0";
  // situationStats の集計ロジック版。上げると旧データは「要再読込」になる
  const STATS_SCHEMA = 2;

  const DEFAULT_SETTINGS = Object.freeze({
    scope: "bad",              // "bad" | "mismatch" | "positive"
    rewardDivisor: 100,        // rawRewardDiff -> pt への割り算係数（初期値100）
    roundingMode: "round",     // "round" | "floor" | "ceil"
    excludeZeroRounded: true,  // 0.0pt に丸まる微差を除外するか
    includeZeroBins: false,    // 棒グラフで 0件の階級も等間隔表示するか
    majorThresholdPt: 1.0,     // 大悪手の閾値（pt換算・初期値1.0pt）
    formatFilter: "all",       // "all" | "east" | "hanchan"
    modeFilter: "all",         // "all" | "avoid_fourth" | ...
  });

  const WIND_LABELS = {
    E: "東",
    S: "南",
    W: "西",
    N: "北",
  };

  const OUTCOME_LABELS = {
    tsumo_win: "ツモ和了",
    ron_win: "ロン和了",
    deal_in: "放銃",
    tsumo_lost: "被ツモ",
    yoko: "横移動",
    ryukyoku: "流局",
    unknown: "不明",
  };

  // 状況分類定義（UIラベル・集計順序・CSV出力を単一ソース化）
  const SITUATION_GROUPS = [
    {
      key: "byCategory",
      field: "category",
      title: "判断カテゴリ（排他・合計＝総判断数）",
      items: [
        { key: "dahai", label: "通常打牌" },
        { key: "riichi_offer", label: "立直判断" },
        { key: "furo_offer", label: "副露判断（鳴き/スルー）" },
        { key: "kan_offer", label: "カン・北抜き判断" },
        { key: "hora_offer", label: "和了判断" },
      ],
    },
    {
      key: "byOppThreat",
      field: "oppThreat",
      title: "相手脅威・押し引き（排他）",
      items: [
        { key: "none", label: "相手立直・副露なし" },
        { key: "opp_furo", label: "相手副露あり（立直なし）" },
        { key: "vs_1_reach", label: "対1軒立直" },
        { key: "vs_2plus_reach", label: "対2軒以上立直" },
      ],
    },
    {
      key: "bySelfState",
      field: "selfState",
      title: "自手状態（排他）",
      items: [
        { key: "menzen", label: "面前（非立直）" },
        { key: "furo", label: "副露済み" },
        { key: "reach", label: "立直中（宣言牌含む）" },
      ],
    },
    {
      key: "byTurnBand",
      field: "turnBand",
      title: "巡目帯（排他）",
      items: [
        { key: "early", label: "序盤（1〜6巡）" },
        { key: "mid", label: "中盤（7〜12巡）" },
        { key: "late", label: "終盤（13巡〜）" },
      ],
    },
    {
      key: "byRole",
      field: "role",
      title: "親子（排他）",
      items: [
        { key: "oya", label: "親番" },
        { key: "ko", label: "子番" },
      ],
    },
    {
      key: "byTag",
      field: "tags",
      isTagList: true,
      title: "横断タグ・局結果・順位（重複あり）",
      items: [
        { key: "vs_reach", label: "対立直全体（押し引き）" },
        { key: "all_last", label: "オーラス" },
        { key: "kyoku_deal_in", label: "放銃した局" },
        { key: "kyoku_win", label: "自分が和了した局" },
        { key: "kyoku_yoko", label: "横移動・被ツモ局" },
        { key: "kyoku_draw", label: "流布局" },
        { key: "rank_1", label: "局開始時 1位" },
        { key: "rank_2", label: "局開始時 2位" },
        { key: "rank_3", label: "局開始時 3位" },
        { key: "rank_4", label: "局開始時 4位" },
      ],
    },
  ];

  const SITUATION_LABEL_MAP = {};
  for (const grp of SITUATION_GROUPS) {
    for (const item of grp.items) {
      SITUATION_LABEL_MAP[item.key] = item.label;
    }
  }

  function normalizeSettings(raw) {
    const src = raw && typeof raw === "object" ? raw : {};
    const scope = ["bad", "mismatch", "positive"].includes(src.scope)
      ? src.scope
      : DEFAULT_SETTINGS.scope;
    const divNum = Number(src.rewardDivisor);
    const rewardDivisor =
      Number.isFinite(divNum) && divNum > 0
        ? divNum
        : DEFAULT_SETTINGS.rewardDivisor;
    const roundingMode = ["round", "floor", "ceil"].includes(src.roundingMode)
      ? src.roundingMode
      : DEFAULT_SETTINGS.roundingMode;
    const excludeZeroRounded =
      typeof src.excludeZeroRounded === "boolean"
        ? src.excludeZeroRounded
        : DEFAULT_SETTINGS.excludeZeroRounded;
    const includeZeroBins =
      typeof src.includeZeroBins === "boolean"
        ? src.includeZeroBins
        : DEFAULT_SETTINGS.includeZeroBins;
    const majNum = Number(src.majorThresholdPt);
    const majorThresholdPt =
      Number.isFinite(majNum) && majNum > 0
        ? majNum
        : DEFAULT_SETTINGS.majorThresholdPt;
    const formatFilter = ["all", "east", "hanchan"].includes(src.formatFilter)
      ? src.formatFilter
      : DEFAULT_SETTINGS.formatFilter;
    const modeFilter =
      typeof src.modeFilter === "string" && src.modeFilter.length > 0
        ? src.modeFilter
        : DEFAULT_SETTINGS.modeFilter;

    return {
      scope,
      rewardDivisor,
      roundingMode,
      excludeZeroRounded,
      includeZeroBins,
      majorThresholdPt,
      formatFilter,
      modeFilter,
    };
  }

  function roundTenths(scaled, mode = "round") {
    const eps = 1e-9;
    if (mode === "floor") return Math.floor(scaled + eps);
    if (mode === "ceil") return Math.ceil(scaled - eps);
    return Math.round(scaled);
  }

  // 字牌の表記(E S W N P F C)を漢字にする。保存済みの旧データも表示時に変換できる
  const HONORS = { E: "東", S: "南", W: "西", N: "北", P: "白", F: "發", C: "中" };
  function jaTiles(text) {
    return String(text ?? "").replace(/(?<![A-Za-z])[ESWNPFC](?![A-Za-z])/g, (c) => HONORS[c]);
  }

  function formatOptionEvent(ev) {
    if (!ev || typeof ev !== "object") return "";
    const t = ev.type;
    if (t === "dahai") {
      return ev.pai ? String(ev.pai) : "打牌";
    }
    if (t === "chi") {
      return `チー${ev.pai ?? ""}`;
    }
    if (t === "pon") {
      return `ポン${ev.pai ?? ""}`;
    }
    if (t === "kakan" || t === "ankan" || t === "daiminkan") {
      return `カン${ev.pai ?? ""}`;
    }
    if (t === "kita") {
      return "北抜き";
    }
    if (t === "reach") {
      return "リーチ";
    }
    if (t === "hora") {
      return "和了";
    }
    if (t === "ryukyoku") {
      return "流局";
    }
    if (t === "none") {
      return "スルー";
    }
    return ev.pai ? `${t ?? ""}:${ev.pai}` : String(t ?? "?");
  }

  function buildJumpUrl(gameId, step) {
    if (!gameId) return "";
    const base = `https://riichi.miai.moe/r/${encodeURIComponent(gameId)}`;
    // 旧データは step を持たないため、対局の先頭を開く
    return Number.isInteger(step) && step >= 0 ? `${base}?at=${step}` : base;
  }

  /**
   * イベント番号 -> Miai 画面の表示ステップ番号（URL の ?at= に使う値）。
   * 配牌・ドラ・立直成立・局終了にはステップが無く、和了や流局は専用ステップが増える。
   */
  function buildStepMap(events) {
    let steps = 0;
    let started = false;
    return (Array.isArray(events) ? events : []).map((e, i) => {
      switch (e?.type) {
        case "start_kyoku":
          started = true;
          break;
        case "tsumo":
        case "reach":
        case "dahai":
        case "chi":
        case "pon":
        case "daiminkan":
        case "ankan":
        case "kakan":
        case "kita":
          steps += 1;
          break;
        case "hora":
          // ダブロンの宣言ステップは1回だけ
          steps += events[i - 1]?.type === "hora" ? 1 : 2;
          break;
        case "ryukyoku":
          steps += e.reason === "nagashi" && e.deltas?.some((n) => n > 0) ? 2 : 1;
          break;
        case "end_game":
          if (started) steps += e.scores ? 2 : 1;
          break;
        default:
          break;
      }
      return steps - 1;
    });
  }

  function computeRank(scores, seat, players = 4) {
    if (!Array.isArray(scores) || scores.length < players || !Number.isInteger(seat)) {
      return null;
    }
    const myScore = Number(scores[seat]);
    if (!Number.isFinite(myScore)) return null;
    // 同点は起家順（seat index が小さい方）を上位とする（雀魂準拠）
    let rank = 1;
    for (let i = 0; i < players; i++) {
      if (i === seat) continue;
      const s = Number(scores[i]);
      if (!Number.isFinite(s)) continue;
      if (s > myScore || (s === myScore && i < seat)) {
        rank += 1;
      }
    }
    return rank;
  }

  function getTurnBand(turn) {
    if (turn <= 6) return "early";
    if (turn <= 12) return "mid";
    return "late";
  }

  function isAllLastKyoku(east, bakaze, kyoku, players = 4) {
    if (typeof east === "boolean") {
      if (east) {
        return (bakaze === "E" && kyoku >= players) || (bakaze !== "" && bakaze !== "E");
      }
      return (bakaze === "S" && kyoku >= players) || bakaze === "W" || bakaze === "N";
    }
    return false;
  }

  function classifyDecisionCategory(dec, eventAt) {
    const opts = Array.isArray(dec?.options) ? dec.options : [];
    const types = new Set();
    for (const o of opts) {
      const t = o?.event?.type;
      if (typeof t === "string") types.add(t);
    }
    if (types.has("hora")) return "hora_offer";
    if (types.has("reach")) return "riichi_offer";
    if (types.has("chi") || types.has("pon") || types.has("daiminkan")) {
      return "furo_offer";
    }
    if (types.has("kakan") || types.has("ankan") || types.has("kita")) return "kan_offer";
    // 万一 eventAt が他家打牌で none を含んでいた場合
    if (eventAt?.eventType === "dahai" && types.has("none")) {
      return "furo_offer";
    }
    return "dahai";
  }

  function outcomeToTagKey(outcome) {
    if (outcome === "tsumo_win" || outcome === "ron_win") return "kyoku_win";
    if (outcome === "deal_in") return "kyoku_deal_in";
    if (outcome === "tsumo_lost" || outcome === "yoko") return "kyoku_yoko";
    if (outcome === "ryukyoku") return "kyoku_draw";
    return "";
  }

  /** summary.agreement は「判断ごとの近さ(0〜1)の合計」なので、判断数で割って % にする */
  function agreementPercent(summary) {
    const a = Number(summary?.agreement);
    const n = Number(summary?.decisions);
    return Number.isFinite(a) && n > 0 ? (a / n) * 100 : null;
  }

  function hasSituationStats(game) {
    return Boolean(
      game &&
        game.situationStats?.schema >= STATS_SCHEMA &&
        game.situationStats &&
        typeof game.situationStats === "object" &&
        Number.isFinite(game.situationStats.totalDecisions) &&
        game.situationStats.totalDecisions >= 0
    );
  }

  /**
   * テキスト表記の損失pt（互換用）
   */
  function parseLossPt(text) {
    if (!text) return null;
    const normalized = String(text).replace(/−/g, "-").replace(/\s+/g, " ");
    const match = normalized.match(/[+\-]?\d+(?:\.\d+)?(?=\s*pt\b)/i);
    if (!match) return null;

    const rawLoss = Math.abs(parseFloat(match[0]));
    if (!Number.isFinite(rawLoss) || rawLoss === 0) return null;

    const lossTenths = Math.round(rawLoss * 10);
    if (lossTenths === 0) return null;

    return { rawLoss, lossTenths };
  }

  /**
   * 1パス目で各局の最終結果（和了/放銃/横移動/流局・yaku・deltas）を確定し、
   * 2パス目で各 events[i] 時点の完全な状況メタデータを構築する
   */
  function buildEventMetaIndex(events, seat, options = {}) {
    const evList = Array.isArray(events) ? events : [];
    const meta = new Array(evList.length);
    const kyokuList = [];
    const east = typeof options.east === "boolean" ? options.east : null;
    const hasSeat = Number.isInteger(seat);
    const players = options.players === 3 ? 3 : 4;
    const stepAt = buildStepMap(evList);
    let stepCount = 0;

    // 1パス目: 局ごとの範囲と最終結果を収集
    let activeKyoku = null;
    let finalScores = null;

    for (let i = 0; i < evList.length; i++) {
      const ev = evList[i];
      if (!ev || typeof ev !== "object") continue;
      const t = ev.type;

      if (t === "start_kyoku") {
        const bakaze = String(ev.bakaze ?? "");
        const kyoku = Number(ev.kyoku ?? 0);
        const w = WIND_LABELS[bakaze] ?? bakaze;
        const round = kyoku > 0 ? `${w}${kyoku}局` : w;
        const honba = Number(ev.honba ?? 0);
        const kyotaku = Number(ev.kyotaku ?? 0);
        const oya = Number.isInteger(ev.oya) ? ev.oya : null;
        const startScores = Array.isArray(ev.scores) ? ev.scores.slice(0, players) : null;
        const startScore =
          hasSeat && startScores && Number.isFinite(Number(startScores[seat]))
            ? Number(startScores[seat])
            : null;
        const startRank = startScores ? computeRank(startScores, seat, players) : null;

        activeKyoku = {
          kyokuIndex: kyokuList.length,
          startIdx: i,
          endIdx: evList.length - 1,
          bakaze,
          kyoku,
          round,
          honba,
          kyotaku,
          oya,
          isOya: hasSeat && oya === seat,
          isAllLast: isAllLastKyoku(east, bakaze, kyoku, players),
          startStep: (i > 0 ? stepAt[i - 1] : -1) + 1,
          startScores,
          startScore,
          startRank,
          delta: 0,
          outcome: "unknown",
          yakuSummary: "",
          selfReached: false,
          selfFuro: false,
          oppReachSet: new Set(),
          oppFuroSet: new Set(),
          hasHora: false,
          hasRyukyoku: false,
          hasSelfWin: false,
          hasSelfTsumo: false,
          hasDealIn: false,
          hasOppTsumo: false,
          firstAt: null,
          lastAt: null,
          decisions: 0,
          matched: 0,
          bad: 0,
          mismatch: 0,
          sumRawDiffBad: 0,
          sumRawDiffAll: 0,
        };
        kyokuList.push(activeKyoku);
      } else if (t === "end_game") {
        if (Array.isArray(ev.scores)) {
          finalScores = ev.scores.slice(0, players);
        }
      } else if (activeKyoku) {
        if (t === "hora") {
          activeKyoku.hasHora = true;
          if (Array.isArray(ev.deltas) && hasSeat) {
            activeKyoku.delta += Number(ev.deltas[seat] ?? 0);
          }
          if (Array.isArray(ev.scores)) {
            finalScores = ev.scores.slice(0, players);
          }
          if (hasSeat) {
            if (ev.actor === seat) {
              activeKyoku.hasSelfWin = true;
              if (ev.target === seat) activeKyoku.hasSelfTsumo = true;
            } else if (ev.target === seat) {
              activeKyoku.hasDealIn = true;
            } else if (ev.actor === ev.target) {
              activeKyoku.hasOppTsumo = true;
            }
          }
          if (!activeKyoku.yakuSummary && ev.points) {
            const yakuNames = Array.isArray(ev.yaku)
              ? ev.yaku.map((y) => (Array.isArray(y) ? y[0] : String(y))).slice(0, 3).join("/")
              : "";
            activeKyoku.yakuSummary = yakuNames
              ? `${ev.points}(${yakuNames})`
              : String(ev.points);
          }
        } else if (t === "ryukyoku") {
          activeKyoku.hasRyukyoku = true;
          if (Array.isArray(ev.deltas) && hasSeat) {
            activeKyoku.delta += Number(ev.deltas[seat] ?? 0);
          }
          if (Array.isArray(ev.scores)) {
            finalScores = ev.scores.slice(0, players);
          }
        } else if (t === "reach_accepted") {
          if (hasSeat && ev.actor === seat) {
            activeKyoku.delta -= 1000;
          }
          if (Array.isArray(ev.scores)) {
            finalScores = ev.scores.slice(0, players);
          }
        } else if (t === "end_kyoku") {
          activeKyoku.endIdx = i;
          activeKyoku = null;
        }
      }
    }

    for (const k of kyokuList) {
      if (k.hasHora) {
        if (k.hasDealIn) k.outcome = "deal_in";
        else if (k.hasSelfTsumo) k.outcome = "tsumo_win";
        else if (k.hasSelfWin) k.outcome = "ron_win";
        else if (k.hasOppTsumo) k.outcome = "tsumo_lost";
        else k.outcome = "yoko";
      } else if (k.hasRyukyoku) {
        k.outcome = "ryukyoku";
      }
    }

    // 2パス目: 各 events[i] 時点の動的状態を構築
    let bakaze = "";
    let kyoku = 0;
    let round = "";
    let honba = 0;
    let kyotaku = 0;
    let kyokuIndex = -1;
    let isOya = false;
    let isAllLast = false;
    let myDahaiCount = 0;
    let selfReach = false;
    let selfFuro = false;
    let oppReachSet = new Set();
    let oppFuroSet = new Set();
    let curScores = null;
    let curOutcome = "unknown";
    let startRank = null;

    for (let i = 0; i < evList.length; i++) {
      const ev = evList[i];
      if (!ev || typeof ev !== "object") {
        meta[i] = {
          kyokuIndex,
          bakaze,
          kyoku,
          round,
          honba,
          kyotaku,
          turn: myDahaiCount + 1,
          isOya,
          isAllLast,
          selfReach,
          selfFuro,
          oppReachCount: oppReachSet.size,
          oppFuroCount: oppFuroSet.size,
          myScore: hasSeat && curScores ? Number(curScores[seat] ?? 0) : null,
          myRank: startRank,
          step: stepAt[i],
          kyokuOutcome: curOutcome,
          eventType: "",
          actor: null,
        };
        continue;
      }

      if (ev.type === "start_kyoku") {
        kyokuIndex += 1;
        const kInfo = kyokuList[kyokuIndex];
        bakaze = kInfo?.bakaze ?? String(ev.bakaze ?? "");
        kyoku = kInfo?.kyoku ?? Number(ev.kyoku ?? 0);
        round = kInfo?.round ?? "";
        honba = kInfo?.honba ?? Number(ev.honba ?? 0);
        kyotaku = kInfo?.kyotaku ?? Number(ev.kyotaku ?? 0);
        isOya = kInfo?.isOya ?? false;
        isAllLast = kInfo?.isAllLast ?? false;
        curOutcome = kInfo?.outcome ?? "unknown";
        startRank = kInfo?.startRank ?? null;
        curScores = Array.isArray(ev.scores) ? ev.scores.slice(0, players) : null;
        myDahaiCount = 0;
        selfReach = false;
        selfFuro = false;
        oppReachSet = new Set();
        oppFuroSet = new Set();
      }

      // ev[i] 実行後の状態更新
      if (ev.type === "dahai" && hasSeat && ev.actor === seat) {
        myDahaiCount += 1;
      } else if (ev.type === "reach" && Number.isInteger(ev.actor)) {
        if (hasSeat && ev.actor === seat) {
          selfReach = true;
          if (kyokuList[kyokuIndex]) kyokuList[kyokuIndex].selfReached = true;
        } else {
          oppReachSet.add(ev.actor);
          if (kyokuList[kyokuIndex]) kyokuList[kyokuIndex].oppReachSet.add(ev.actor);
        }
      } else if (ev.type === "reach_accepted") {
        if (Number.isInteger(ev.actor)) {
          if (hasSeat && ev.actor === seat) {
            selfReach = true;
          } else {
            oppReachSet.add(ev.actor);
          }
        }
        if (Array.isArray(ev.scores)) {
          curScores = ev.scores.slice(0, players);
        }
      } else if (
        (ev.type === "pon" || ev.type === "chi" || ev.type === "daiminkan") &&
        Number.isInteger(ev.actor)
      ) {
        if (hasSeat && ev.actor === seat) {
          selfFuro = true;
          if (kyokuList[kyokuIndex]) kyokuList[kyokuIndex].selfFuro = true;
        } else {
          oppFuroSet.add(ev.actor);
          if (kyokuList[kyokuIndex]) kyokuList[kyokuIndex].oppFuroSet.add(ev.actor);
        }
      } else if ((ev.type === "hora" || ev.type === "ryukyoku") && Array.isArray(ev.scores)) {
        curScores = ev.scores.slice(0, players);
      }

      // decisions[].at は「その判断の直前に起きたイベント」なので、ev[i] 適用後の状態を記録
      meta[i] = {
        kyokuIndex,
        bakaze,
        kyoku,
        round,
        honba,
        kyotaku,
        turn: myDahaiCount + 1,
        isOya,
        isAllLast,
        selfReach,
        selfFuro,
        oppReachCount: oppReachSet.size,
        oppFuroCount: oppFuroSet.size,
        myScore: hasSeat && curScores ? Number(curScores[seat] ?? 0) : null,
        myRank: startRank,
        step: stepAt[i],
        kyokuOutcome: curOutcome,
        eventType: typeof ev.type === "string" ? ev.type : "",
        actor: Number.isInteger(ev.actor) ? ev.actor : null,
      };
    }

    const compactKyokus = kyokuList.map((k) => ({
      kyokuIndex: k.kyokuIndex,
      bakaze: k.bakaze,
      kyoku: k.kyoku,
      round: k.round,
      honba: k.honba,
      kyotaku: k.kyotaku,
      isOya: k.isOya,
      isAllLast: k.isAllLast,
      startScore: k.startScore,
      myRank: k.startRank,
      startStep: k.startStep,
      delta: k.delta,
      outcome: k.outcome,
      yakuSummary: k.yakuSummary,
      selfReached: k.selfReached,
      selfFuro: k.selfFuro,
      oppReachCount: k.oppReachSet.size,
      oppFuroCount: k.oppFuroSet.size,
      decisions: 0,
      matched: 0,
      bad: 0,
      mismatch: 0,
      sumRawDiffBad: 0,
      sumRawDiffAll: 0,
      firstAt: null,
      lastAt: null,
    }));

    return {
      meta,
      kyokus: compactKyokus,
      finalScores,
    };
  }

  function deriveDecisionContext(dec, ctx) {
    const turn = ctx?.turn ?? 0;
    const category = classifyDecisionCategory(dec, ctx);
    const turnBand = getTurnBand(turn);
    const role = ctx?.isOya ? "oya" : "ko";
    const selfState = ctx?.selfReach
      ? "reach"
      : ctx?.selfFuro
        ? "furo"
        : "menzen";

    const oppR = ctx?.oppReachCount ?? 0;
    const oppF = ctx?.oppFuroCount ?? 0;
    const oppThreat =
      oppR >= 2
        ? "vs_2plus_reach"
        : oppR === 1
          ? "vs_1_reach"
          : oppF > 0
            ? "opp_furo"
            : "none";

    const kyokuOutcome = ctx?.kyokuOutcome ?? "unknown";
    const myRank = ctx?.myRank ?? null;
    const myScore = ctx?.myScore ?? null;
    const isAllLast = ctx?.isAllLast === true;

    const tags = [];
    if (oppR >= 1) tags.push("vs_reach");
    if (isAllLast) tags.push("all_last");
    const outTag = outcomeToTagKey(kyokuOutcome);
    if (outTag) tags.push(outTag);
    if (myRank >= 1 && myRank <= 4) tags.push(`rank_${myRank}`);

    return {
      category,
      turnBand,
      role,
      selfState,
      oppThreat,
      kyokuOutcome,
      myRank,
      myScore,
      isAllLast,
      tags,
    };
  }

  function incBucket(map, key, isMatched, isBad, isMismatch, rawDiff) {
    if (!key) return;
    let b = map[key];
    if (!b) {
      b = { n: 0, m: 0, b: 0, miss: 0, sumB: 0, sumM: 0, sumP: 0 };
      map[key] = b;
    }
    b.n += 1;
    if (isMatched) b.m += 1;
    if (isBad) {
      b.b += 1;
      b.sumB += rawDiff;
    }
    if (isMismatch) {
      b.miss += 1;
      b.sumM += rawDiff;
    }
    if (rawDiff > 0) {
      b.sumP += rawDiff;
    }
  }

  function evaluateDecisionMetrics(dec) {
    if (!dec || typeof dec !== "object" || dec.matched === null) return null;
    const options = Array.isArray(dec.options) ? dec.options : [];
    const playedIdx = dec.played;
    if (
      options.length === 0 ||
      !Number.isInteger(playedIdx) ||
      playedIdx < 0 ||
      playedIdx >= options.length
    ) {
      return null;
    }

    const playedOpt = options[playedIdx];
    const topPOpt = options[0];
    if (!playedOpt || typeof playedOpt !== "object") return null;

    let bestOpt = null;
    for (const opt of options) {
      if (!opt || typeof opt !== "object") continue;
      if (!Number.isFinite(opt.reward)) continue;
      if (!bestOpt) {
        bestOpt = opt;
        continue;
      }
      if (
        opt.reward > bestOpt.reward ||
        (opt.reward === bestOpt.reward && (Number(opt.p) || 0) > (Number(bestOpt.p) || 0))
      ) {
        bestOpt = opt;
      }
    }

    const playedReward = Number.isFinite(playedOpt.reward) ? playedOpt.reward : null;
    const bestReward = bestOpt && Number.isFinite(bestOpt.reward) ? bestOpt.reward : null;
    const topPReward = topPOpt && Number.isFinite(topPOpt.reward) ? topPOpt.reward : null;

    const rawRewardDiff =
      bestReward !== null && playedReward !== null
        ? Math.max(0, bestReward - playedReward)
        : null;
    const diffVsTopP =
      topPReward !== null && playedReward !== null
        ? topPReward - playedReward
        : null;

    return {
      optionsCount: options.length,
      playedIdx,
      playedOpt,
      topPOpt,
      bestOpt,
      playedReward,
      bestReward,
      topPReward,
      rawRewardDiff,
      diffVsTopP,
      bad: dec.bad === true,
      matched: dec.matched === true,
    };
  }

  /**
   * 1件の review.decisions 要素を保存用 lossEvent オブジェクトに変換
   */
  function mapDecisionToLossEvent(
    dec,
    metaIndex,
    rewardDivisor = DEFAULT_SETTINGS.rewardDivisor,
    precomputed = null
  ) {
    const m = precomputed || evaluateDecisionMetrics(dec);
    if (!m) return null;

    const { bad, matched, rawRewardDiff } = m;
    // 保存対象: 悪手・不一致・reward差が正の候補（完全一致で差0の打牌は除外して軽量化）
    if (!bad && matched && !(rawRewardDiff > 0)) {
      return null;
    }

    const at = Number.isInteger(dec.at) ? dec.at : null;
    const metaArr = Array.isArray(metaIndex) ? metaIndex : (metaIndex?.meta ?? []);
    const ctx = at !== null && metaArr[at] ? metaArr[at] : null;
    const sit = deriveDecisionContext(dec, ctx);

    const bakaze = ctx?.bakaze ?? "";
    const kyoku = ctx?.kyoku ?? 0;
    const honba = ctx?.honba ?? 0;
    const round = ctx?.round ?? "";
    const turn = ctx?.turn ?? 0;

    const divisor = Number.isFinite(rewardDivisor) && rewardDivisor > 0 ? rewardDivisor : 100;
    const rawLoss = rawRewardDiff !== null ? rawRewardDiff / divisor : 0;
    const lossTenths = rawRewardDiff !== null ? roundTenths((rawRewardDiff * 10) / divisor, "round") : 0;

    const eventKey = `${bakaze}${kyoku}-${honba}-at${at ?? "x"}`;
    const actualTile = formatOptionEvent(m.playedOpt.event);
    const bestTile = formatOptionEvent(m.bestOpt?.event ?? m.topPOpt?.event);
    const topPTile = formatOptionEvent(m.topPOpt?.event);

    const specs = Array.isArray(dec.speculative_discards) ? dec.speculative_discards : [];
    const hasSpeculative = specs.length > 0;
    const specTop = hasSpeculative ? specs[0] : null;

    return {
      eventKey,
      at,
      step: ctx?.step ?? null,
      kyokuIndex: ctx?.kyokuIndex ?? -1,
      round,
      honba,
      turn,
      playedIdx: m.playedIdx,
      actionType: typeof m.playedOpt.event?.type === "string" ? m.playedOpt.event.type : "",
      bestActionType: typeof m.bestOpt?.event?.type === "string" ? m.bestOpt.event.type : "",
      topPActionType: typeof m.topPOpt?.event?.type === "string" ? m.topPOpt.event.type : "",
      tsumogiri: m.playedOpt.event?.tsumogiri === true,
      actualTile,
      bestTile,
      topPTile,
      playedP: Number.isFinite(m.playedOpt.p) ? m.playedOpt.p : null,
      bestP: m.bestOpt && Number.isFinite(m.bestOpt.p) ? m.bestOpt.p : null,
      topPP: m.topPOpt && Number.isFinite(m.topPOpt.p) ? m.topPOpt.p : null,
      playedReward: m.playedReward,
      bestReward: m.bestReward,
      topPReward: m.topPReward,
      rawRewardDiff,
      diffVsTopP: m.diffVsTopP,
      rawLoss,
      lossTenths,
      matched,
      bad,
      isMismatch: !matched,
      // v0.6.0 状況属性
      category: sit.category,
      turnBand: sit.turnBand,
      role: sit.role,
      selfState: sit.selfState,
      oppThreat: sit.oppThreat,
      kyokuOutcome: sit.kyokuOutcome,
      myRank: sit.myRank,
      myScore: sit.myScore,
      isAllLast: sit.isAllLast,
      tags: sit.tags,
      hasSpeculative,
      specBestTile: specTop ? formatOptionEvent(specTop.event) : "",
      specBestReward: specTop && Number.isFinite(specTop.reward) ? specTop.reward : null,
    };
  }

  /**
   * 1戦分の review ペイロードから lossEvents / situationStats / kyokuSummaries / 最終順位を抽出
   */
  function extractReviewAnalysis(payload, rewardDivisor = DEFAULT_SETTINGS.rewardDivisor) {
    const review =
      payload?.review && typeof payload.review === "object" && !Array.isArray(payload.review)
        ? payload.review
        : null;
    if (!review || !Array.isArray(review.decisions)) {
      return {
        lossEvents: [],
        situationStats: null,
        kyokuSummaries: [],
        finalScores: null,
        finalScore: null,
        finalRank: null,
        finalPtEstimate: null,
      };
    }

    const seat = Number.isInteger(review.seat) ? review.seat : null;
    const east = typeof review.east === "boolean" ? review.east : null;
    const players = Array.isArray(review.names) && review.names.length === 3 ? 3 : 4;
    const { meta, kyokus, finalScores } = buildEventMetaIndex(review.events, seat, { east, players });

    const seenKeys = new Set();
    const lossEvents = [];

    const stats = {
      schema: STATS_SCHEMA,
      totalDecisions: 0,
      rawDecisionsCount: review.decisions.length,
      singleOptionCount: 0,
      matchedCount: 0,
      badCount: 0,
      mismatchCount: 0,
      sumRawDiffBad: 0,
      sumRawDiffMiss: 0,
      sumRawDiffAll: 0,
      byCategory: {},
      byTurnBand: {},
      byRole: {},
      bySelfState: {},
      byOppThreat: {},
      byTag: {},
      byRound: {},
    };

    for (let i = 0; i < review.decisions.length; i++) {
      const dec = review.decisions[i];
      const m = evaluateDecisionMetrics(dec);
      if (!m) continue;

      const at = Number.isInteger(dec.at) ? dec.at : null;
      const ctx = at !== null && meta[at] ? meta[at] : null;
      const kIdx = ctx?.kyokuIndex ?? -1;
      const kSum = kIdx >= 0 && kyokus[kIdx] ? kyokus[kIdx] : null;

      if (m.optionsCount <= 1) {
        stats.singleOptionCount += 1;
      } else {
        const sit = deriveDecisionContext(dec, ctx);
        const isMatched = m.matched;
        const isBad = m.bad;
        const isMismatch = !m.matched;
        const rawDiff = Number.isFinite(m.rawRewardDiff) ? m.rawRewardDiff : 0;

        stats.totalDecisions += 1;
        if (isMatched) stats.matchedCount += 1;
        if (isBad) {
          stats.badCount += 1;
          stats.sumRawDiffBad += rawDiff;
        }
        if (isMismatch) {
          stats.mismatchCount += 1;
          stats.sumRawDiffMiss += rawDiff;
        }
        if (rawDiff > 0) {
          stats.sumRawDiffAll += rawDiff;
        }

        incBucket(stats.byCategory, sit.category, isMatched, isBad, isMismatch, rawDiff);
        incBucket(stats.byTurnBand, sit.turnBand, isMatched, isBad, isMismatch, rawDiff);
        incBucket(stats.byRole, sit.role, isMatched, isBad, isMismatch, rawDiff);
        incBucket(stats.bySelfState, sit.selfState, isMatched, isBad, isMismatch, rawDiff);
        incBucket(stats.byOppThreat, sit.oppThreat, isMatched, isBad, isMismatch, rawDiff);
        if (ctx?.bakaze && ctx?.kyoku > 0) {
          incBucket(stats.byRound, `${ctx.bakaze}${ctx.kyoku}`, isMatched, isBad, isMismatch, rawDiff);
        }
        for (const tk of sit.tags) {
          incBucket(stats.byTag, tk, isMatched, isBad, isMismatch, rawDiff);
        }

        if (kSum) {
          kSum.decisions += 1;
          if (isMatched) kSum.matched += 1;
          if (isBad) {
            kSum.bad += 1;
            kSum.sumRawDiffBad += rawDiff;
          }
          if (isMismatch) kSum.mismatch += 1;
          if (rawDiff > 0) kSum.sumRawDiffAll += rawDiff;
          if (at !== null) {
            if (kSum.firstAt === null || at < kSum.firstAt) kSum.firstAt = at;
            if (kSum.lastAt === null || at > kSum.lastAt) kSum.lastAt = at;
          }
        }
      }

      // lossEvents 抽出（重複キー除外）
      const ev = mapDecisionToLossEvent(dec, meta, rewardDivisor, m);
      if (ev && ev.eventKey && !seenKeys.has(ev.eventKey)) {
        seenKeys.add(ev.eventKey);
        lossEvents.push(ev);
      }
    }

    const finalScore =
      finalScores && seat !== null && Number.isFinite(Number(finalScores[seat]))
        ? Number(finalScores[seat])
        : null;
    const finalRank = finalScores ? computeRank(finalScores, seat, players) : null;

    // 参考pt: Miai 公式と同じ式 (順位点 + 素点 - 開始点) / points_per_pt
    let finalPtEstimate = null;
    const ppp = Number(review.points_per_pt);
    const pp = Array.isArray(review.place_points) ? review.place_points : null;
    if (
      finalScore !== null &&
      finalRank !== null &&
      pp &&
      pp.length >= players &&
      Number.isFinite(ppp) &&
      ppp > 0
    ) {
      const startSum =
        Array.isArray(review.events)
          ? review.events.find((e) => e?.type === "start_kyoku")?.scores?.reduce((a, b) => a + Number(b || 0), 0)
          : null;
      const startScore =
        Number.isFinite(startSum) && startSum > 0 ? startSum / players : players === 3 ? 35000 : 25000;
      finalPtEstimate = Number(
        ((Number(pp[finalRank - 1]) + finalScore - startScore) / ppp).toFixed(2)
      );
    }

    return {
      lossEvents,
      situationStats: stats,
      kyokuSummaries: kyokus,
      finalScores,
      finalScore,
      finalRank,
      finalPtEstimate,
    };
  }

  // 後方互換ラッパー
  function extractReviewLossEvents(payload, rewardDivisor = DEFAULT_SETTINGS.rewardDivisor) {
    return extractReviewAnalysis(payload, rewardDivisor).lossEvents;
  }

  /**
   * 保存済み lossEvent を現在の換算設定で評価
   */
  function resolveEventLoss(ev, settingsInput) {
    const s = normalizeSettings(settingsInput);
    const hasRawDiff = Number.isFinite(ev?.rawRewardDiff);
    let rawLoss = 0;
    let lossTenths = 0;

    if (hasRawDiff) {
      const diff = Math.max(0, ev.rawRewardDiff);
      rawLoss = diff / s.rewardDivisor;
      lossTenths = roundTenths((diff * 10) / s.rewardDivisor, s.roundingMode);
    } else if (Number.isFinite(ev?.rawLoss)) {
      rawLoss = Math.abs(ev.rawLoss);
      lossTenths = roundTenths(rawLoss * 10, s.roundingMode);
    } else if (Number.isInteger(ev?.lossTenths)) {
      lossTenths = Math.max(0, ev.lossTenths);
      rawLoss = lossTenths / 10;
    }

    return { rawLoss, lossTenths, hasRawDiff };
  }

  function matchesScope(ev, scope, rawLoss) {
    if (scope === "bad") return ev?.bad === true;
    if (scope === "mismatch") return ev?.matched === false || ev?.isMismatch === true;
    if (scope === "positive") return rawLoss > 0;
    return ev?.bad === true;
  }

  function matchesGameFilters(g, settingsInput) {
    if (!g) return false;
    const s = normalizeSettings(settingsInput);
    if (s.formatFilter === "east" && g.east !== true) return false;
    if (s.formatFilter === "hanchan" && g.east !== false) return false;
    if (s.modeFilter !== "all" && String(g.mode ?? "") !== s.modeFilter) return false;
    return true;
  }

  function eventMatchesSituationKey(ev, key) {
    if (!key || key === "all") return true;
    if (ev.category === key) return true;
    if (ev.turnBand === key) return true;
    if (ev.role === key) return true;
    if (ev.selfState === key) return true;
    if (ev.oppThreat === key) return true;
    if (Array.isArray(ev.tags) && ev.tags.includes(key)) return true;
    if (ev.kyokuOutcome === key) return true;
    return false;
  }

  /**
   * 複数ゲームの lossEvents を現在の設定で絞り込み・0.1pt 刻み集計
   */
  function aggregateLossDistribution(gamesObj, gameIds, settingsInput) {
    const s = normalizeSettings(settingsInput);
    const majorTenths = Math.max(1, Math.round(s.majorThresholdPt * 10));
    const items = [];
    let zeroExcludedCount = 0;
    let rawSum = 0;

    for (const id of gameIds) {
      const g = gamesObj?.[id];
      const list = Array.isArray(g?.lossEvents) ? g.lossEvents : [];
      for (const ev of list) {
        const { rawLoss, lossTenths, hasRawDiff } = resolveEventLoss(ev, s);
        if (!matchesScope(ev, s.scope, rawLoss)) continue;

        if (s.excludeZeroRounded && lossTenths <= 0) {
          zeroExcludedCount += 1;
          continue;
        }
        if (!Number.isFinite(lossTenths) || lossTenths < 0) continue;

        rawSum += rawLoss;
        items.push({
          gameId: id,
          ...ev,
          computedRawLoss: rawLoss,
          computedLossTenths: lossTenths,
          hasRawDiff,
          isMajor: lossTenths >= majorTenths,
          jumpUrl: buildJumpUrl(id, ev.step),
        });
      }
    }

    if (items.length === 0) {
      return {
        count: 0,
        zeroExcludedCount,
        totalLossPt: 0,
        rawTotalLossPt: 0,
        meanPt: 0,
        medianPt: 0,
        majorThresholdPt: s.majorThresholdPt,
        majorTenths,
        majorBlunderCount: 0,
        majorBlunderLossPt: 0,
        majorSharePct: 0,
        bins: [],
        items: [],
      };
    }

    const bucketMap = new Map();
    let totalTenths = 0;
    let maxTenths = 0;

    for (const it of items) {
      const t = it.computedLossTenths;
      bucketMap.set(t, (bucketMap.get(t) ?? 0) + 1);
      totalTenths += t;
      if (t > maxTenths) maxTenths = t;
    }

    const sorted = items
      .map((it) => it.computedLossTenths)
      .sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    const medianTenths =
      sorted.length % 2 === 1
        ? sorted[mid]
        : (sorted[mid - 1] + sorted[mid]) / 2;

    const bins = [];
    if (s.includeZeroBins) {
      const startBin = s.excludeZeroRounded ? 1 : 0;
      for (let t = startBin; t <= maxTenths; t++) {
        bins.push({
          label: `${(t / 10).toFixed(1)}pt`,
          lossPt: t / 10,
          count: bucketMap.get(t) ?? 0,
        });
      }
    } else {
      const keys = [...bucketMap.keys()].sort((a, b) => a - b);
      for (const t of keys) {
        bins.push({
          label: `${(t / 10).toFixed(1)}pt`,
          lossPt: t / 10,
          count: bucketMap.get(t),
        });
      }
    }

    const majorItems = sorted.filter((t) => t >= majorTenths);
    const majorLossTenths = majorItems.reduce((sum, t) => sum + t, 0);
    const majorSharePct =
      totalTenths > 0 ? Number(((majorLossTenths / totalTenths) * 100).toFixed(1)) : 0;

    const sortedItems = [...items].sort((a, b) => {
      const d = (b.rawRewardDiff ?? -1) - (a.rawRewardDiff ?? -1);
      if (d !== 0) return d;
      return b.computedLossTenths - a.computedLossTenths;
    });

    return {
      count: items.length,
      zeroExcludedCount,
      totalLossPt: Number((totalTenths / 10).toFixed(1)),
      rawTotalLossPt: Number(rawSum.toFixed(2)),
      meanPt: Number((totalTenths / 10 / items.length).toFixed(2)),
      medianPt: Number((medianTenths / 10).toFixed(1)),
      majorThresholdPt: s.majorThresholdPt,
      majorTenths,
      majorBlunderCount: majorItems.length,
      majorBlunderLossPt: Number((majorLossTenths / 10).toFixed(1)),
      majorSharePct,
      bins,
      items: sortedItems,
    };
  }

  /**
   * 分母付き・状況別統計を動的集計（v0.6.0対応対局のみ分母合算）
   */
  function aggregateSituationReport(gamesObj, gameIds, settingsInput) {
    const s = normalizeSettings(settingsInput);
    const majorTenths = Math.max(1, Math.round(s.majorThresholdPt * 10));

    const v6Ids = [];
    const legacyIds = [];
    let totalDecisions = 0;
    let totalMatched = 0;
    let totalBad = 0;
    let totalMismatch = 0;
    let totalMajorBad = 0;
    let totalRawBadLoss = 0;
    let totalRawMajorBadLoss = 0;
    let totalRawMissLoss = 0;
    let weightedAgrSum = 0;
    let weightedAgrDenom = 0;
    let agrSumV6 = 0;
    let agrDenomV6 = 0;

    // 各グループの合算カウンタ { n, m, b, miss, major, sumDiffB, sumDiffM, sumLossPtB, sumLossPtM, sumLossPtScope }
    const groupsData = {};
    for (const grp of SITUATION_GROUPS) {
      groupsData[grp.key] = {};
      for (const item of grp.items) {
        groupsData[grp.key][item.key] = {
          key: item.key,
          label: item.label,
          n: 0,
          m: 0,
          b: 0,
          miss: 0,
          major: 0,
          sumDiffB: 0,
          sumDiffM: 0,
          sumDiffScope: 0,
          sumLossPtB: 0,
          sumLossPtScope: 0,
          scopeCount: 0,
        };
      }
    }

    for (const id of gameIds) {
      const g = gamesObj?.[id];
      if (!g) continue;
      const hasAgreement = agreementPercent(g.summary) !== null;
      if (hasAgreement) {
        weightedAgrSum += Number(g.summary.agreement);
        weightedAgrDenom += Number(g.summary.decisions);
      }

      if (!hasSituationStats(g)) {
        legacyIds.push(id);
        continue;
      }

      v6Ids.push(id);
      if (hasAgreement) {
        agrSumV6 += Number(g.summary.agreement);
        agrDenomV6 += Number(g.summary.decisions);
      }
      const ss = g.situationStats;
      totalDecisions += Number(ss.totalDecisions || 0);
      totalMatched += Number(ss.matchedCount || 0);
      totalBad += Number(ss.badCount || 0);
      totalMismatch += Number(ss.mismatchCount || 0);

      for (const grp of SITUATION_GROUPS) {
        const srcMap = ss[grp.key] || {};
        for (const item of grp.items) {
          const src = srcMap[item.key];
          if (!src) continue;
          const dst = groupsData[grp.key][item.key];
          dst.n += Number(src.n || 0);
          dst.m += Number(src.m || 0);
          dst.b += Number(src.b || 0);
          dst.miss += Number(src.miss || 0);
          dst.sumDiffB += Number(src.sumB || 0);
          dst.sumDiffM += Number(src.sumM || 0);
        }
      }

      // 分子の大悪手数・損失ptは現在の設定（換算係数・大悪手閾値・scope）で lossEvents から精密再計算
      const events = Array.isArray(g.lossEvents) ? g.lossEvents : [];
      for (const ev of events) {
        const { rawLoss, lossTenths } = resolveEventLoss(ev, s);
        const isMajor = lossTenths >= majorTenths;
        const rawDiff = Number.isFinite(ev.rawRewardDiff) ? Math.max(0, ev.rawRewardDiff) : 0;

        if (ev.bad === true) {
          totalRawBadLoss += rawLoss;
          if (isMajor) {
            totalMajorBad += 1;
            totalRawMajorBadLoss += rawLoss;
          }
        }
        if (ev.matched === false || ev.isMismatch === true) {
          totalRawMissLoss += rawLoss;
        }

        const inScope =
          matchesScope(ev, s.scope, rawLoss) &&
          (!s.excludeZeroRounded || lossTenths > 0);

        for (const grp of SITUATION_GROUPS) {
          const keys = grp.isTagList
            ? (Array.isArray(ev.tags) ? ev.tags : [])
            : (ev[grp.field] ? [ev[grp.field]] : []);
          for (const k of keys) {
            const dst = groupsData[grp.key][k];
            if (!dst) continue;
            if (ev.bad === true) {
              if (isMajor) dst.major += 1;
              dst.sumLossPtB += rawLoss;
            }
            if (inScope) {
              dst.scopeCount += 1;
              dst.sumLossPtScope += rawLoss;
              dst.sumDiffScope += rawDiff;
            }
          }
        }
      }
    }

    const fmtRow = (r) => {
      const n = r.n;
      return {
        ...r,
        badRatePct: n > 0 ? Number(((r.b / n) * 100).toFixed(2)) : 0,
        majorRatePct: n > 0 ? Number(((r.major / n) * 100).toFixed(2)) : 0,
        mismatchRatePct: n > 0 ? Number(((r.miss / n) * 100).toFixed(2)) : 0,
        matchRatePct: n > 0 ? Number(((r.m / n) * 100).toFixed(2)) : 0,
        lossPtBad: Number(r.sumLossPtB.toFixed(2)),
        lossPtScope: Number(r.sumLossPtScope.toFixed(2)),
        lossPer100Bad: n > 0 ? Number(((r.sumLossPtB / n) * 100).toFixed(2)) : 0,
        lossPer100Scope: n > 0 ? Number(((r.sumLossPtScope / n) * 100).toFixed(2)) : 0,
        meanLossBad: r.b > 0 ? Number((r.sumLossPtB / r.b).toFixed(2)) : 0,
        meanLossScope: r.scopeCount > 0 ? Number((r.sumLossPtScope / r.scopeCount).toFixed(2)) : 0,
      };
    };

    const groups = SITUATION_GROUPS.map((grp) => ({
      key: grp.key,
      title: grp.title,
      isTagList: Boolean(grp.isTagList),
      rows: grp.items.map((item) => fmtRow(groupsData[grp.key][item.key])),
    }));

    return {
      v6GameCount: v6Ids.length,
      legacyGameCount: legacyIds.length,
      legacyIds,
      totalDecisions,
      totalMatched,
      totalBad,
      totalMismatch,
      totalMajorBad,
      weightedAgreementPct:
        weightedAgrDenom > 0 ? Number(((weightedAgrSum / weightedAgrDenom) * 100).toFixed(2)) : null,
      weightedAgreementV6Pct:
        agrDenomV6 > 0 ? Number(((agrSumV6 / agrDenomV6) * 100).toFixed(2)) : null,
      matchRatePct:
        totalDecisions > 0 ? Number(((totalMatched / totalDecisions) * 100).toFixed(2)) : 0,
      badRatePct:
        totalDecisions > 0 ? Number(((totalBad / totalDecisions) * 100).toFixed(2)) : 0,
      majorRatePct:
        totalDecisions > 0 ? Number(((totalMajorBad / totalDecisions) * 100).toFixed(2)) : 0,
      mismatchRatePct:
        totalDecisions > 0 ? Number(((totalMismatch / totalDecisions) * 100).toFixed(2)) : 0,
      totalLossPtBad: Number(totalRawBadLoss.toFixed(2)),
      totalLossPtMajorBad: Number(totalRawMajorBadLoss.toFixed(2)),
      majorShareBadPct:
        totalRawBadLoss > 0 ? Number(((totalRawMajorBadLoss / totalRawBadLoss) * 100).toFixed(1)) : 0,
      totalLossPtMiss: Number(totalRawMissLoss.toFixed(2)),
      lossPer100Bad:
        totalDecisions > 0 ? Number(((totalRawBadLoss / totalDecisions) * 100).toFixed(2)) : 0,
      majorThresholdPt: s.majorThresholdPt,
      groups,
    };
  }

  function buildGameSummaryRows(gamesObj, gameIds, settingsInput) {
    const s = normalizeSettings(settingsInput);
    const majorTenths = Math.max(1, Math.round(s.majorThresholdPt * 10));
    const rows = [];

    for (const id of gameIds) {
      const g = gamesObj?.[id];
      if (!g) continue;
      const isV6 = hasSituationStats(g);
      const events = Array.isArray(g.lossEvents) ? g.lossEvents : [];
      const decisions = isV6
        ? Number(g.situationStats.totalDecisions || 0)
        : Number(g.summary?.decisions ?? g.itemsCount ?? 0);
      const badCnt = isV6
        ? Number(g.situationStats.badCount || 0)
        : events.filter((e) => e.bad === true).length;
      const missCnt = isV6
        ? Number(g.situationStats.mismatchCount || 0)
        : events.filter((e) => e.matched === false || e.isMismatch === true).length;
      const matchCnt = isV6
        ? Number(g.situationStats.matchedCount || 0)
        : Number(g.summary?.matched ?? Math.max(0, decisions - missCnt));

      let majorCnt = 0;
      let lossPtBad = 0;
      for (const ev of events) {
        if (ev.bad === true) {
          const { rawLoss, lossTenths } = resolveEventLoss(ev, s);
          lossPtBad += rawLoss;
          if (lossTenths >= majorTenths) majorCnt += 1;
        }
      }

      rows.push({
        gameId: id,
        isV6,
        fetchedAt: g.firstFetchedAt || g.fetchedAt || "",
        playerName: g.playerName || (Number.isInteger(g.seat) ? `seat ${g.seat}` : "-"),
        east: g.east,
        formatLabel: g.east === true ? "東風" : g.east === false ? "半荘" : "-",
        botName: g.botName || "",
        mode: g.mode || "",
        finalRank: g.finalRank ?? null,
        finalScore: g.finalScore ?? null,
        finalPtEstimate: g.finalPtEstimate ?? null,
        decisions,
        matched: matchCnt,
        bad: badCnt,
        major: majorCnt,
        mismatch: missCnt,
        agreementPct:
          agreementPercent(g.summary) === null ? null : Number(agreementPercent(g.summary).toFixed(2)),
        matchRatePct: decisions > 0 ? Number(((matchCnt / decisions) * 100).toFixed(2)) : 0,
        badRatePct: decisions > 0 ? Number(((badCnt / decisions) * 100).toFixed(2)) : 0,
        majorRatePct: decisions > 0 ? Number(((majorCnt / decisions) * 100).toFixed(2)) : 0,
        lossPtBad: Number(lossPtBad.toFixed(2)),
        lossPer100Bad: decisions > 0 ? Number(((lossPtBad / decisions) * 100).toFixed(2)) : 0,
      });
    }

    return rows.sort((a, b) => String(b.fetchedAt).localeCompare(String(a.fetchedAt)));
  }

  function escCsv(v) {
    let text = String(v ?? "");
    if (/^[=+\-@\t\r]/.test(text) && Number.isNaN(Number(text))) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  }

  /**
   * 1手1行のイベント CSV（既存20列互換維持＋末尾に状況列を追加）
   */
  function buildLossEventsCsv(gamesObj, gameIds, settingsInput) {
    const s = normalizeSettings(settingsInput);
    const stats = aggregateLossDistribution(gamesObj, gameIds, s);
    const header = [
      // 既存 v0.5.2 の20列（順序完全維持）
      "gameId",
      "round",
      "honba",
      "turn",
      "at",
      "bad",
      "matched",
      "lossPt",
      "rawLoss",
      "rawRewardDiff",
      "playedReward",
      "bestReward",
      "diffVsTopP",
      "actualTile",
      "bestTile",
      "topPTile",
      "playedP",
      "bestP",
      "jumpUrl",
      "eventKey",
      // v0.6.0 追加列
      "category",
      "turnBand",
      "role",
      "selfState",
      "oppThreat",
      "kyokuOutcome",
      "myRank",
      "myScore",
      "isAllLast",
      "tags",
      "actionType",
      "bestActionType",
      "tsumogiri",
      "topPP",
    ];
    const rows = [header.join(",")];

    for (const e of stats.items) {
      rows.push(
        [
          e.gameId,
          e.round,
          e.honba,
          e.turn,
          e.at,
          e.bad ? 1 : 0,
          e.matched ? 1 : 0,
          (e.computedLossTenths / 10).toFixed(1),
          Number(e.computedRawLoss).toFixed(4),
          e.rawRewardDiff ?? "",
          e.playedReward ?? "",
          e.bestReward ?? "",
          e.diffVsTopP ?? "",
          jaTiles(e.actualTile),
          jaTiles(e.bestTile),
          jaTiles(e.topPTile ?? ""),
          e.playedP ?? "",
          e.bestP ?? "",
          e.jumpUrl,
          e.eventKey,
          e.category ?? "",
          e.turnBand ?? "",
          e.role ?? "",
          e.selfState ?? "",
          e.oppThreat ?? "",
          e.kyokuOutcome ?? "",
          e.myRank ?? "",
          e.myScore ?? "",
          e.isAllLast === true ? 1 : e.isAllLast === false ? 0 : "",
          Array.isArray(e.tags) ? e.tags.join("|") : "",
          e.actionType ?? "",
          e.bestActionType ?? "",
          e.tsumogiri ? 1 : 0,
          e.topPP ?? "",
        ]
          .map(escCsv)
          .join(",")
      );
    }
    return "\uFEFF" + rows.join("\r\n");
  }

  /**
   * 状況別集計サマリー CSV（分母付き）
   */
  function buildSituationSummaryCsv(gamesObj, gameIds, settingsInput) {
    const s = normalizeSettings(settingsInput);
    const rep = aggregateSituationReport(gamesObj, gameIds, s);
    const header = [
      "group",
      "situationKey",
      "situationLabel",
      "decisions",
      "badCount",
      "badRatePct",
      "majorThresholdPt",
      "majorCount",
      "majorRatePct",
      "mismatchCount",
      "mismatchRatePct",
      "matchRatePct",
      "lossPtBad",
      "lossPer100Bad",
      "meanLossBad",
      "rawDiffSumBad",
      "rawDiffSumMiss",
      "v6GamesIncluded",
    ];
    const rows = [header.join(",")];

    for (const grp of rep.groups) {
      for (const r of grp.rows) {
        rows.push(
          [
            grp.title,
            r.key,
            r.label,
            r.n,
            r.b,
            r.badRatePct.toFixed(2),
            rep.majorThresholdPt.toFixed(1),
            r.major,
            r.majorRatePct.toFixed(2),
            r.miss,
            r.mismatchRatePct.toFixed(2),
            r.matchRatePct.toFixed(2),
            r.lossPtBad.toFixed(2),
            r.lossPer100Bad.toFixed(2),
            r.meanLossBad.toFixed(2),
            r.sumDiffB,
            r.sumDiffM,
            rep.v6GameCount,
          ]
            .map(escCsv)
            .join(",")
        );
      }
    }
    return "\uFEFF" + rows.join("\r\n");
  }

  /**
   * 対局別サマリー CSV
   */
  function buildGameSummaryCsv(gamesObj, gameIds, settingsInput) {
    const rowsData = buildGameSummaryRows(gamesObj, gameIds, settingsInput);
    const header = [
      "gameId",
      "fetchedAt",
      "playerName",
      "format",
      "mode",
      "botName",
      "finalRank",
      "finalScore",
      "finalPtEstimate",
      "decisions",
      "matched",
      "matchRatePct",
      "agreementPct",
      "bad",
      "badRatePct",
      "major",
      "majorRatePct",
      "mismatch",
      "lossPtBad",
      "lossPer100Bad",
      "v6SituationReady",
    ];
    const rows = [header.join(",")];

    for (const r of rowsData) {
      rows.push(
        [
          r.gameId,
          r.fetchedAt,
          r.playerName,
          r.formatLabel,
          r.mode,
          r.botName,
          r.finalRank ?? "",
          r.finalScore ?? "",
          r.finalPtEstimate ?? "",
          r.decisions,
          r.matched,
          r.matchRatePct.toFixed(2),
          r.agreementPct !== null ? r.agreementPct.toFixed(2) : "",
          r.bad,
          r.badRatePct.toFixed(2),
          r.major,
          r.majorRatePct.toFixed(2),
          r.mismatch,
          r.lossPtBad.toFixed(2),
          r.lossPer100Bad.toFixed(2),
          r.isV6 ? 1 : 0,
        ]
          .map(escCsv)
          .join(",")
      );
    }
    return "\uFEFF" + rows.join("\r\n");
  }

  function downloadTextFile(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  window.MiaiLossUtils = {
    SCHEMA_VERSION,
    CAPTURE_VERSION,
    DEFAULT_SETTINGS,
    OUTCOME_LABELS,
    SITUATION_GROUPS,
    SITUATION_LABEL_MAP,
    normalizeSettings,
    formatOptionEvent,
    buildJumpUrl,
    buildStepMap,
    agreementPercent,
    jaTiles,
    hasSituationStats,
    matchesGameFilters,
    eventMatchesSituationKey,
    parseLossPt,
    buildEventMetaIndex,
    mapDecisionToLossEvent,
    extractReviewAnalysis,
    extractReviewLossEvents,
    resolveEventLoss,
    aggregateLossDistribution,
    aggregateSituationReport,
    buildGameSummaryRows,
    buildLossEventsCsv,
    buildSituationSummaryCsv,
    buildGameSummaryCsv,
    downloadTextFile,
  };
})();
