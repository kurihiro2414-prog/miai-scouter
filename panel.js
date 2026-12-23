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
// 検討ページ(/r/<id>)に重ねる「この対局」パネル。局面移動はビューア自身の矢印キー操作を使う。
(() => {
  const { resolveEventLoss, normalizeSettings, agreementPercent, jaTiles } = window.MiaiLossUtils;
  const CAT = { dahai: "打牌", riichi_offer: "立直判断", furo_offer: "副露判断", kan_offer: "カン判断", hora_offer: "和了判断" };
  const PREF = "miaiScouterPanel";
  const games = new Map(); // gameId -> 直近に受け取った解析
  let filter = "bad";
  let ui = null;
  let busy = false;
  let lastInput = 0;
  let pref = { open: true, left: false };
  try { pref = { ...pref, ...JSON.parse(localStorage.getItem(PREF) || "{}") }; } catch (_) {}
  const savePref = () => { try { localStorage.setItem(PREF, JSON.stringify(pref)); } catch (_) {} };

  const pageId = () => (location.pathname.match(/^\/r\/([^/]+)\/?$/) || [])[1] || "";
  const curStep = () => {
    const at = new URLSearchParams(location.search).get("at");
    return /^\d+$/.test(at ?? "") ? Number(at) : null;
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // ビューアは移動が止まって750ms後にURLの ?at= を書き換える
  const SETTLE = 900;
  const press = (key, shiftKey = false) =>
    window.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true }));
  for (const t of ["keydown", "wheel", "mousedown"]) {
    window.addEventListener(t, (e) => { if (e.isTrusted) lastInput = Date.now(); }, true);
  }

  // 1手送り(←→)と巡目送り(↑↓)を組み合わせた最短の押し順
  function route(from, to, total, stops) {
    const prevOf = (i) => [...stops].reverse().find((s) => s < i) ?? stops[stops.length - 1];
    const nextOf = (i) => stops.find((s) => s > i) ?? stops[0];
    const came = new Map([[from, null]]);
    const queue = [from];
    for (let q = 0; q < queue.length && !came.has(to); q++) {
      const i = queue[q];
      const moves = [["ArrowRight", (i + 1) % total], ["ArrowLeft", (i - 1 + total) % total]];
      if (stops.length) moves.push(["ArrowDown", nextOf(i)], ["ArrowUp", prevOf(i)]);
      for (const [key, j] of moves) {
        if (!came.has(j)) { came.set(j, [i, key]); queue.push(j); }
      }
    }
    const keys = [];
    for (let i = to; came.get(i); i = came.get(i)[0]) keys.unshift(came.get(i)[1]);
    return keys;
  }

  async function jumpTo(target, game) {
    if (busy) return;
    busy = true;
    status("移動中…");
    const id = pageId();
    try {
      let at = curStep();
      if (at === null || Date.now() - lastInput < SETTLE) {
        // 現在地が分からないときは1手進めてURLの更新を待つ
        press("ArrowRight");
        await sleep(SETTLE);
        at = curStep();
      }
      for (let round = 0; round < 3 && at !== null && at !== target && pageId() === id; round++) {
        for (const key of route(at, target, game.total, game.stops)) {
          press(key);
          await sleep(0);
        }
        await sleep(SETTLE);
        at = curStep();
      }
      if (at === target) status("");
      else status("移動できませんでした。盤面を一度クリックしてから、もう一度押してください");
    } finally {
      busy = false;
      mark();
    }
  }

  function status(text) {
    if (ui) ui.status.textContent = text;
  }

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  };

  const CSS = `
  :host{all:initial}
  *{box-sizing:border-box;font-family:system-ui,"Hiragino Kaku Gothic ProN",Meiryo,sans-serif}
  .wrap{position:fixed;z-index:2147483000;top:56px;bottom:12px;right:8px;width:270px;display:flex;flex-direction:column;
    background:rgba(20,24,30,.95);color:#e8ecf1;border:1px solid #39424f;border-radius:10px;font-size:12px;overflow:hidden}
  .wrap.left{right:auto;left:8px}
  .wrap.closed{bottom:auto;width:auto}
  .wrap.closed .body{display:none}
  header{display:flex;gap:6px;align-items:center;padding:6px 8px;background:#2a323d}
  header b{flex:1;white-space:nowrap}
  button{cursor:pointer;white-space:nowrap;background:#39424f;color:#e8ecf1;border:0;border-radius:5px;padding:3px 8px;font-size:12px}
  button.on{background:#3b82f6}
  .body{display:flex;flex-direction:column;min-height:0}
  .kpi{display:grid;grid-template-columns:repeat(3,1fr);gap:4px;padding:8px}
  .kpi div{background:#262d37;border-radius:6px;padding:4px;text-align:center}
  .kpi small{display:block;color:#9aa5b4}
  .kpi strong{font-size:15px}
  .tools{display:flex;gap:4px;padding:0 8px 6px}
  .tools button{flex:auto;padding:3px 4px}
  .status{padding:0 8px;color:#fbbf24}
  .list{overflow-y:auto;padding:4px 8px 8px}
  .round{margin:8px 0 3px;color:#9aa5b4}
  .row{display:block;width:100%;text-align:left;margin:3px 0;padding:5px 7px;background:#262d37;border-left:4px solid #6b7280}
  .row.bad{border-left-color:#f59e0b}
  .row.major{border-left-color:#ef4444}
  .row.cur{outline:2px solid #3b82f6}
  .row span{color:#9aa5b4}
  .credit{padding:4px 8px;font-size:10px;color:#9aa5b4;text-align:center}
  .row em{float:right;font-style:normal;font-weight:700}`;

  function ensureHost() {
    if (ui?.host.isConnected) return ui;
    if (!document.body) return null;
    const host = el("div");
    host.id = "miai-scouter-panel";
    const root = host.attachShadow({ mode: "open" });
    const wrap = el("div", "wrap");
    root.append(el("style", "", CSS), wrap);
    // パネル内の操作が盤面(クリック・ホイール・キー)に伝わらないようにする
    for (const t of ["click", "wheel", "mousedown", "keydown", "contextmenu"]) {
      host.addEventListener(t, (e) => e.stopPropagation());
    }
    document.body.append(host);
    ui = { host, wrap, status: el("div", "status") };
    return ui;
  }

  async function render() {
    const id = pageId();
    const game = games.get(id);
    if (!game) { ui?.host.remove(); ui = null; return; }
    const { settings } = await chrome.storage.local.get("settings");
    if (pageId() !== id || !ensureHost()) return;
    const s = normalizeSettings(settings);
    const st = game.analysis.situationStats;
    const rows = game.analysis.lossEvents
      .map((ev) => ({ ev, loss: resolveEventLoss(ev, s) }))
      .filter(({ ev }) => Number.isInteger(ev.step))
      .sort((a, b) => a.ev.step - b.ev.step);
    const isMajor = (r) => r.ev.bad && r.loss.rawLoss >= s.majorThresholdPt;
    const bad = rows.filter((r) => r.ev.bad);
    const shown = filter === "all" ? rows : filter === "major" ? rows.filter(isMajor) : bad;
    const total = st?.totalDecisions ?? 0;
    const pct = (n) => (total ? `${((n * 100) / total).toFixed(1)}%` : "-");
    const agree = agreementPercent(game.summary);

    ui.wrap.className = `wrap${pref.left ? " left" : ""}${pref.open ? "" : " closed"}`;
    const header = el("header");
    const btn = (label, onClick, on) => {
      const b = el("button", on ? "on" : "", label);
      b.type = "button";
      b.addEventListener("click", () => { b.blur(); onClick(); });
      return b;
    };
    header.append(
      el("b", "", `Scouter 悪手 ${bad.length}`),
      btn("⇄", () => { pref.left = !pref.left; savePref(); render(); }),
      btn(pref.open ? "－" : "＋", () => { pref.open = !pref.open; savePref(); render(); })
    );

    const body = el("div", "body");
    const kpi = el("div", "kpi");
    for (const [label, value] of [
      ["一致度", agree === null || agree === undefined ? "-" : `${Number(agree).toFixed(1)}%`],
      ["悪手率", pct(bad.length)],
      ["大悪手率", pct(rows.filter(isMajor).length)],
    ]) {
      const box = el("div");
      box.append(el("small", "", label), el("strong", "", value));
      kpi.append(box);
    }
    const tools = el("div", "tools");
    for (const [key, label] of [["bad", "悪手"], ["major", "大悪手"], ["all", "不一致も"]]) {
      tools.append(btn(label, () => { filter = key; render(); }, filter === key));
    }
    const go = (dir) => {
      const at = curStep() ?? -1;
      const r = dir > 0 ? shown.find((x) => x.ev.step > at) : [...shown].reverse().find((x) => x.ev.step < at);
      if (r) jumpTo(r.ev.step, game);
    };
    tools.append(btn("▲前", () => go(-1)), btn("▼次", () => go(1)));

    const list = el("div", "list");
    let lastRound = "";
    for (const r of shown) {
      const { ev, loss } = r;
      const round = `${ev.round} ${ev.honba}本場`;
      if (round !== lastRound) { list.append(el("div", "round", round)); lastRound = round; }
      const row = btn("", () => jumpTo(ev.step, game));
      row.className = `row${isMajor(r) ? " major" : ev.bad ? " bad" : ""}`;
      row.dataset.step = ev.step;
      const tags = [CAT[ev.category] ?? ev.category];
      if (ev.oppThreat === "vs_1_reach" || ev.oppThreat === "vs_2plus_reach") tags.push("被立直");
      if (ev.selfState === "reach") tags.push("立直後");
      else if (ev.selfState === "furo") tags.push("副露中");
      row.append(
        el("em", "", `-${(loss.lossTenths / 10).toFixed(1)}pt`),
        el("div", "", `${ev.turn}巡目  ${jaTiles(ev.actualTile)} → ${jaTiles(ev.bestTile)}`),
        el("span", "", tags.join("・"))
      );
      list.append(row);
    }
    if (!shown.length) list.append(el("div", "round", "該当する打牌はありません"));

    const top = ui.wrap.querySelector(".list")?.scrollTop ?? 0;
    body.append(kpi, tools, ui.status, list, el("div", "credit", "© 2026 nanomena · Miai Mahjong · https://riichi.miai.moe/（非公式）"));
    ui.wrap.replaceChildren(header, body);
    list.scrollTop = top;
    mark();
  }

  function mark() {
    const at = curStep();
    for (const row of ui?.wrap.querySelectorAll(".row") ?? []) {
      row.classList.toggle("cur", Number(row.dataset.step) === at);
    }
  }

  let lastPath = "";
  setInterval(() => {
    if (location.pathname !== lastPath) { lastPath = location.pathname; render(); }
    else if (ui && !ui.host.isConnected) render();
    else mark();
  }, 500);

  window.MiaiPanel = {
    update(gameId, data) {
      games.set(gameId, data);
      if (gameId === pageId()) render();
    },
  };
})();
