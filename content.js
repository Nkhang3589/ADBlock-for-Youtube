(() => {
  "use strict";

  const SKIP_SELECTORS = [
    ".ytp-skip-ad-button",
    ".ytp-ad-skip-button-modern",
    ".ytp-ad-skip-button",
    "button[id^='skip-button']",
    "button[aria-label^='Skip ad']",
    "button[aria-label^='Bỏ qua quảng cáo']",
    ".ytp-ad-overlay-close-button"
  ];

  let isEnabled = true;
  let wasAdPlaying = false;
  let adStartTimestamp = 0;
  let lastSeekTimestamp = 0;
  let lastClickTimestamp = 0;
  let lastAdDuration = 0;
  let hasSeekedCurrentAd = false;
  let savedMuted = false;
  let savedPlaybackRate = 1;
  let observer = null;
  let rafScheduled = false;
  let toastTimer = null;
  let pendingFilteredCount = 0;
  let countFlushTimer = null;

  function syncStateBridge(enabled) {
    if (document.documentElement) {
      document.documentElement.dataset.ytAdSkipEnabled = enabled ? "1" : "0";
    }
    try {
      localStorage.setItem("yt_ad_skipper_enabled", enabled ? "1" : "0");
    } catch {
      // Bỏ qua nếu trình duyệt chặn localStorage
    }
  }

  function isEditableTarget(target) {
    if (!(target instanceof HTMLElement)) return false;
    if (target.isContentEditable) return true;
    const tag = target.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
  }

  function showStatusToast(enabled) {
    const container = document.body || document.documentElement;
    if (!container) return;

    let toast = document.getElementById("yt-ad-skipper-toast");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "yt-ad-skipper-toast";
      Object.assign(toast.style, {
        position: "fixed",
        right: "20px",
        bottom: "24px",
        zIndex: "2147483647",
        display: "flex",
        alignItems: "center",
        gap: "8px",
        padding: "10px 14px",
        borderRadius: "8px",
        background: "rgba(20, 20, 20, 0.94)",
        color: "#f1f1f1",
        border: "1px solid rgba(255, 255, 255, 0.14)",
        boxShadow: "0 6px 20px rgba(0, 0, 0, 0.45)",
        fontFamily: "system-ui, -apple-system, sans-serif",
        fontSize: "13px",
        fontWeight: "500",
        pointerEvents: "none",
        opacity: "0",
        transform: "translateY(6px)",
        transition: "opacity 0.18s ease, transform 0.18s ease"
      });
      container.appendChild(toast);
    }

    const dotColor = enabled ? "#4ade80" : "#f87171";
    const statusText = enabled
      ? "YouTube Ad Skipper: Đã BẬT (Alt+S)"
      : "YouTube Ad Skipper: Đã TẮT (Alt+S)";

    toast.textContent = "";
    const dot = document.createElement("span");
    Object.assign(dot.style, {
      width: "8px",
      height: "8px",
      borderRadius: "50%",
      backgroundColor: dotColor,
      flexShrink: "0"
    });
    const label = document.createElement("span");
    label.textContent = statusText;
    toast.append(dot, label);

    requestAnimationFrame(() => {
      toast.style.opacity = "1";
      toast.style.transform = "translateY(0)";
    });

    if (toastTimer) {
      clearTimeout(toastTimer);
    }
    toastTimer = setTimeout(() => {
      toast.style.opacity = "0";
      toast.style.transform = "translateY(6px)";
    }, 1800);
  }

  function queueIncrementSkippedCount(delta = 1) {
    if (!chrome?.storage?.local || delta <= 0) return;
    pendingFilteredCount += delta;
    if (countFlushTimer) return;

    countFlushTimer = setTimeout(() => {
      const batch = pendingFilteredCount;
      pendingFilteredCount = 0;
      countFlushTimer = null;

      chrome.storage.local.get({ skippedCount: 0 }, (data) => {
        const nextCount = Number(data.skippedCount || 0) + batch;
        chrome.storage.local.set({ skippedCount: nextCount });
      });
    }, 300);
  }

  function tryClickSkipButtons(now) {
    if (now - lastClickTimestamp < 500) return;

    for (const selector of SKIP_SELECTORS) {
      const buttons = document.querySelectorAll(selector);
      for (const btn of buttons) {
        if (
          btn &&
          btn.offsetParent !== null &&
          !btn.disabled &&
          btn.getAttribute("aria-disabled") !== "true"
        ) {
          lastClickTimestamp = now;
          btn.click();
          return;
        }
      }
    }
  }

  function dismissEnforcementDialog(video) {
    const enforcement = document.querySelector("ytd-enforcement-message-view-model");
    if (!enforcement) return;

    const closeBtn =
      enforcement.querySelector("#dismiss-button button") ||
      enforcement.querySelector("button[aria-label='Đóng']") ||
      enforcement.querySelector("button[aria-label='Close']") ||
      enforcement.querySelector("yt-icon-button button");

    if (closeBtn) {
      closeBtn.click();
    } else {
      const dialog = enforcement.closest("tp-yt-paper-dialog");
      if (dialog) {
        dialog.remove();
      }
      const backdrop = document.querySelector("tp-yt-iron-overlay-backdrop");
      if (backdrop) {
        backdrop.remove();
      }
    }

    if (video && video.paused) {
      video.play().catch(() => {});
    }
  }

  function resetAdTracking(now, duration) {
    adStartTimestamp = now;
    lastSeekTimestamp = 0;
    lastClickTimestamp = 0;
    lastAdDuration = Number.isFinite(duration) ? duration : 0;
    hasSeekedCurrentAd = false;
  }

  function restoreVideoState(video) {
    if (!wasAdPlaying) return;
    if (video) {
      video.muted = savedMuted;
      video.playbackRate = savedPlaybackRate > 0 ? savedPlaybackRate : 1;
    }
    wasAdPlaying = false;
    adStartTimestamp = 0;
    lastSeekTimestamp = 0;
    lastClickTimestamp = 0;
    lastAdDuration = 0;
    hasSeekedCurrentAd = false;
  }

  function handlePlayerAds() {
    const player = document.querySelector(".html5-video-player");
    const video = document.querySelector("video.html5-main-video");

    if (!isEnabled) {
      restoreVideoState(video);
      return;
    }

    dismissEnforcementDialog(video);

    if (!player || !video) return;

    const isAdActive =
      player.classList.contains("ad-showing") ||
      player.classList.contains("ad-interrupting");

    if (isAdActive) {
      const now = performance.now();
      const duration = video.duration;
      const hasValidDuration = Number.isFinite(duration) && duration > 0.5;

      if (!wasAdPlaying) {
        savedMuted = video.muted;
        savedPlaybackRate = video.playbackRate || 1;
        wasAdPlaying = true;
        resetAdTracking(now, duration);
        queueIncrementSkippedCount(1);
      } else {
        const durationChanged =
          hasValidDuration &&
          lastAdDuration > 0 &&
          Math.abs(duration - lastAdDuration) > 0.5;
        const restartedFromBeginning =
          hasSeekedCurrentAd &&
          now - lastSeekTimestamp >= 600 &&
          video.currentTime < 1.0;

        if (durationChanged || restartedFromBeginning) {
          resetAdTracking(now, duration);
          queueIncrementSkippedCount(1);
        } else if (hasValidDuration && lastAdDuration === 0) {
          lastAdDuration = duration;
        }
      }

      if (!video.muted) {
        video.muted = true;
      }

      if (video.playbackRate !== 8) {
        video.playbackRate = 8;
      }

      const elapsedMs = now - adStartTimestamp;
      const canSeek =
        elapsedMs >= 450 &&
        hasValidDuration &&
        video.readyState >= 2 &&
        !video.seeking &&
        video.currentTime < duration - 0.35 &&
        (!hasSeekedCurrentAd || now - lastSeekTimestamp >= 1000);

      if (canSeek) {
        video.currentTime = Math.max(0, duration - 0.25);
        hasSeekedCurrentAd = true;
        lastSeekTimestamp = now;
      }

      tryClickSkipButtons(now);
    } else if (wasAdPlaying) {
      restoreVideoState(video);
    }
  }

  function scheduleCheck() {
    if (rafScheduled) return;
    rafScheduled = true;
    requestAnimationFrame(() => {
      rafScheduled = false;
      handlePlayerAds();
    });
  }

  function toggleExtension() {
    isEnabled = !isEnabled;
    syncStateBridge(isEnabled);
    handlePlayerAds();
    showStatusToast(isEnabled);

    if (chrome?.storage?.local) {
      chrome.storage.local.set({ enabled: isEnabled });
    }
  }

  function handleShortcutKeydown(event) {
    if (event.repeat) return;
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.code !== "KeyS" && event.key?.toLowerCase() !== "s") return;
    if (isEditableTarget(event.target)) return;

    event.preventDefault();
    event.stopPropagation();
    toggleExtension();
  }

  function startObserver() {
    if (observer || !document.body) return;

    observer = new MutationObserver(() => {
      if (isEnabled) {
        scheduleCheck();
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class"]
    });

    scheduleCheck();
  }

  function init() {
    try {
      const cached = localStorage.getItem("yt_ad_skipper_enabled");
      if (cached === "0" || cached === "1") {
        isEnabled = cached === "1";
      }
    } catch {
      // Dùng giá trị mặc định true
    }
    syncStateBridge(isEnabled);

    window.addEventListener("keydown", handleShortcutKeydown, true);

    window.addEventListener("yt-ad-skipper-filtered", (event) => {
      const count = Number(event?.detail?.count || 0);
      if (count > 0) {
        queueIncrementSkippedCount(1);
      }
    });

    if (chrome?.storage?.local) {
      chrome.storage.local.get({ enabled: true }, (data) => {
        isEnabled = Boolean(data.enabled);
        syncStateBridge(isEnabled);
        scheduleCheck();
      });

      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName === "local" && changes.enabled) {
          isEnabled = Boolean(changes.enabled.newValue);
          syncStateBridge(isEnabled);
          scheduleCheck();
        }
      });
    }

    if (document.body) {
      startObserver();
    } else {
      document.addEventListener("DOMContentLoaded", startObserver, { once: true });
    }

    document.addEventListener("yt-navigate-finish", scheduleCheck);

    setInterval(() => {
      if (!document.hidden && isEnabled) {
        scheduleCheck();
      }
    }, 400);
  }

  init();
})();