(() => {
  "use strict";

  if (window.__ytAdSkipperInjected) return;
  window.__ytAdSkipperInjected = true;

  const ENDPOINT_REGEX = /\/youtubei\/v1\/(player|next|browse|search|reel)(\?|$|\/)/;

  const PLAYER_AD_KEYS = [
    "adPlacements",
    "playerAds",
    "adSlots",
    "adBreakHeartbeatParams"
  ];

  const AD_RENDERER_KEYS = new Set([
    "adSlotRenderer",
    "promotedSparklesWebRenderer",
    "promotedSparklesTextSearchRenderer",
    "displayAdRenderer",
    "companionAdRenderer",
    "bannerPromoRenderer",
    "statementBannerRenderer",
    "inFeedAdLayoutRenderer",
    "bkaEnforcementMessageViewModel",
    "enforcementMessageViewModel"
  ]);

  function isAdSkipEnabled() {
    const attr = document.documentElement?.dataset?.ytAdSkipEnabled;
    if (attr === "0") return false;
    if (attr === "1") return true;
    try {
      return localStorage.getItem("yt_ad_skipper_enabled") !== "0";
    } catch {
      return true;
    }
  }

  function isTargetEndpoint(url) {
    return typeof url === "string" && ENDPOINT_REGEX.test(url);
  }

  function notifyFiltered(removedCount) {
    if (removedCount <= 0) return;
    window.dispatchEvent(
      new CustomEvent("yt-ad-skipper-filtered", {
        detail: { count: removedCount }
      })
    );
  }

  function hasAdRendererKey(obj) {
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return false;
    for (const key of Object.keys(obj)) {
      if (AD_RENDERER_KEYS.has(key)) return true;
    }
    return false;
  }

  function isAdWrapperItem(item) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return false;
    if (hasAdRendererKey(item)) return true;
    if (item.richItemRenderer && hasAdRendererKey(item.richItemRenderer.content)) {
      return true;
    }
    if (item.richSectionRenderer && hasAdRendererKey(item.richSectionRenderer.content)) {
      return true;
    }
    return false;
  }

  function cleanNode(node, stats, depth) {
    if (!node || typeof node !== "object" || depth > 35) return node;

    if (Array.isArray(node)) {
      let writeIdx = 0;
      for (let i = 0; i < node.length; i++) {
        const item = node[i];
        if (isAdWrapperItem(item)) {
          stats.removed += 1;
          continue;
        }
        node[writeIdx++] = cleanNode(item, stats, depth + 1);
      }
      node.length = writeIdx;
      return node;
    }

    for (const adKey of PLAYER_AD_KEYS) {
      if (Object.prototype.hasOwnProperty.call(node, adKey)) {
        const val = node[adKey];
        if (Array.isArray(val)) {
          stats.removed += val.length > 0 ? val.length : 1;
        } else if (val != null) {
          stats.removed += 1;
        }
        delete node[adKey];
      }
    }

    for (const key of Object.keys(node)) {
      if (AD_RENDERER_KEYS.has(key)) {
        delete node[key];
        stats.removed += 1;
        continue;
      }
      const child = node[key];
      if (child && typeof child === "object") {
        cleanNode(child, stats, depth + 1);
      }
    }

    return node;
  }

  function transformObject(obj) {
    if (!obj || typeof obj !== "object") return obj;
    const stats = { removed: 0 };
    cleanNode(obj, stats, 0);
    if (stats.removed > 0) {
      notifyFiltered(stats.removed);
    }
    return obj;
  }

  function transformJsonText(rawText) {
    if (!rawText || typeof rawText !== "string") return rawText;
    if (
      !rawText.includes("adPlacements") &&
      !rawText.includes("playerAds") &&
      !rawText.includes("adSlots") &&
      !rawText.includes("adSlotRenderer") &&
      !rawText.includes("promotedSparkles") &&
      !rawText.includes("EnforcementMessageViewModel")
    ) {
      return rawText;
    }

    const parsed = JSON.parse(rawText);
    const stats = { removed: 0 };
    cleanNode(parsed, stats, 0);
    if (stats.removed === 0) return rawText;

    notifyFiltered(stats.removed);
    return JSON.stringify(parsed);
  }

  function hookGlobalInitialData(propName) {
    let currentVal = window[propName];
    if (currentVal && typeof currentVal === "object" && isAdSkipEnabled()) {
      currentVal = transformObject(currentVal);
    }
    try {
      Object.defineProperty(window, propName, {
        configurable: true,
        enumerable: true,
        get() {
          return currentVal;
        },
        set(nextVal) {
          if (nextVal && typeof nextVal === "object" && isAdSkipEnabled()) {
            currentVal = transformObject(nextVal);
          } else {
            currentVal = nextVal;
          }
        }
      });
    } catch {
      // Bỏ qua nếu thuộc tính đã bị khóa cấu hình
    }
  }

  hookGlobalInitialData("ytInitialPlayerResponse");
  hookGlobalInitialData("ytInitialData");

  const origFetch = window.fetch;
  if (typeof origFetch === "function") {
    window.fetch = async function patchedFetch(input) {
      const response = await origFetch.apply(this, arguments);
      if (!isAdSkipEnabled()) return response;

      const url =
        typeof input === "string"
          ? input
          : input && typeof input.url === "string"
            ? input.url
            : "";

      if (!isTargetEndpoint(url)) return response;

      const contentType = response.headers.get("content-type") || "";
      if (!contentType.includes("application/json")) return response;

      try {
        const cloned = response.clone();
        const rawText = await cloned.text();
        const cleanedText = transformJsonText(rawText);
        if (cleanedText === rawText) return response;

        const headers = new Headers(response.headers);
        headers.delete("content-length");
        headers.delete("content-encoding");

        return new Response(cleanedText, {
          status: response.status,
          statusText: response.statusText,
          headers
        });
      } catch {
        return response;
      }
    };
  }

  const origXhrOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function patchedOpen(method, url) {
    this._ytAdSkipUrl = typeof url === "string" ? url : String(url || "");
    if (!this._ytAdSkipHooked) {
      this._ytAdSkipHooked = true;
      this.addEventListener("readystatechange", function onReadyStateChange() {
        if (this.readyState !== 4 || this.status !== 200 || !isAdSkipEnabled()) {
          return;
        }
        if (!isTargetEndpoint(this._ytAdSkipUrl)) return;
        if (
          this.responseType &&
          this.responseType !== "" &&
          this.responseType !== "text" &&
          this.responseType !== "json"
        ) {
          return;
        }

        try {
          const rawText =
            this.responseType === "json"
              ? JSON.stringify(this.response)
              : this.responseText;
          if (!rawText) return;

          const cleanedText = transformJsonText(rawText);
          if (cleanedText === rawText) return;

          const cleanedObj =
            this.responseType === "json" ? JSON.parse(cleanedText) : null;

          Object.defineProperty(this, "responseText", {
            configurable: true,
            get: () => cleanedText
          });
          Object.defineProperty(this, "response", {
            configurable: true,
            get: () => (this.responseType === "json" ? cleanedObj : cleanedText)
          });
        } catch {
          // Giữ nguyên phản hồi gốc nếu không phân tích được JSON
        }
      });
    }
    return origXhrOpen.apply(this, arguments);
  };
})();