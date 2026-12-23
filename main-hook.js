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
  if (window.__MIAI_HOOK_INSTALLED__) return;
  window.__MIAI_HOOK_INSTALLED__ = true;

  const MSG_TYPE = "MIAI_SCOUTER_RAW_JSON";
  const REVIEW_API_RE = /\/api\/reviews\/[^/?#]+/i;
  const seen = (window.__MIAI_SEEN__ = []);
  const emittedSignatures = new Set();

  function recordSeen(entry) {
    if (seen.length < 40) seen.push(entry);
  }

  function hasReviewObject(data) {
    return (
      data &&
      typeof data === "object" &&
      !Array.isArray(data) &&
      data.review &&
      typeof data.review === "object" &&
      !Array.isArray(data.review)
    );
  }

  function isTargetJson(data, url) {
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      return false;
    }
    if (hasReviewObject(data)) {
      return true;
    }
    if (Array.isArray(data.events) || Array.isArray(data.decisions)) {
      return true;
    }
    if (REVIEW_API_RE.test(String(url || "")) && data.status === "done") {
      return true;
    }
    return false;
  }

  function looksLikeJson(contentType, url) {
    const ct = (contentType || "").toLowerCase();
    const u = String(url || "");
    return (
      ct.includes("application/json") ||
      ct.includes("text/json") ||
      /\.json(?:[?#]|$)/i.test(u) ||
      REVIEW_API_RE.test(u)
    );
  }

  function makeSignature(urlStr, data) {
    const id = String(data?.id ?? urlStr);
    const decLen = Array.isArray(data?.review?.decisions)
      ? data.review.decisions.length
      : -1;
    const evLen = Array.isArray(data?.review?.events)
      ? data.review.events.length
      : -1;
    const bad = data?.review?.summary?.bad ?? "";
    const status = data?.status ?? "";
    return `${id}|${status}|${decLen}|${evLen}|${bad}`;
  }

  function emit(via, url, data) {
    const urlStr = String(url || "");
    const topKeys =
      data && typeof data === "object" && !Array.isArray(data)
        ? Object.keys(data).slice(0, 15)
        : [];
    const matched = isTargetJson(data, urlStr);

    recordSeen({
      via,
      url: urlStr,
      topKeys,
      hasReview: hasReviewObject(data),
      status: data?.status ?? null,
      matched,
    });

    if (!matched) return false;

    const prevHasReview = hasReviewObject(window.__MIAI_LAST_JSON__);
    if (!prevHasReview || hasReviewObject(data)) {
      window.__MIAI_LAST_JSON__ = data;
      window.__MIAI_LAST_JSON_URL__ = urlStr;
    }

    // 同一ページのポーリングによる重複送信を抑止（review本体が来たら再送）
    if (hasReviewObject(data)) {
      const sig = makeSignature(urlStr, data);
      if (emittedSignatures.has(sig)) return false;
      emittedSignatures.add(sig);
    }

    window.postMessage(
      { type: MSG_TYPE, url: urlStr, payload: data },
      window.location.origin
    );
    return true;
  }

  // fetch フック
  const origFetch = window.fetch;
  window.fetch = function (...args) {
    const req = args[0];
    const reqUrl =
      typeof req === "string"
        ? req
        : req instanceof URL
          ? req.href
          : req?.url || "";

    return origFetch.apply(this, args).then((res) => {
      try {
        const finalUrl = res.url || reqUrl;
        if (res.ok && looksLikeJson(res.headers.get("content-type"), finalUrl)) {
          res
            .clone()
            .json()
            .then((data) => emit("fetch", finalUrl, data))
            .catch(() => {});
        }
      } catch {}
      return res;
    });
  };

  // XMLHttpRequest フック（XHR だった場合の保険）
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__miaiUrl = url;
    return origOpen.call(this, method, url, ...rest);
  };

  XMLHttpRequest.prototype.send = function (...args) {
    this.addEventListener("load", function () {
      try {
        if (this.status < 200 || this.status >= 300) return;
        const finalUrl = this.responseURL || this.__miaiUrl;
        if (!looksLikeJson(this.getResponseHeader("content-type"), finalUrl)) {
          return;
        }

        let data = null;
        if (this.responseType === "json") {
          data = this.response;
        } else if (this.responseType === "" || this.responseType === "text") {
          data = JSON.parse(this.responseText);
        }
        emit("xhr", finalUrl, data);
      } catch {}
    });
    return origSend.apply(this, args);
  };
})();
