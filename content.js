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
  let savedMuted = false;
  let savedPlaybackRate = 1;
  let observer = null;
  let toastTimer = null;

  function applyRootFlag(enabled) {
    if (document.documentElement) {
      document.documentElement.dataset.ytAdSkipEnabled = enabled ? "1" : "0";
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

  function incrementSkippedCount() {
    if (!chrome?.storage?.local) return;
    chrome.storage.local.get({ skippedCount: 0 }, (data) => {
      const nextCount = Number(data.skippedCount || 0) + 1;
      chrome.storage.local.set({ skippedCount: nextCount });
    });
  }

  function simulateClick(element) {
    if (!element) return;
    const events = ["pointerdown", "mousedown", "pointerup", "mouseup", "click"];
    for (const type of events) {
      element.dispatchEvent(
        new MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          view: window
        })
      );
    }
    element.click();
  }

  function tryClickSkipButtons() {
    for (const selector of SKIP_SELECTORS) {
      const buttons = document.querySelectorAll(selector);
      for (const btn of buttons) {
        if (btn && btn.offsetParent !== null) {
          simulateClick(btn);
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
      simulateClick(closeBtn);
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

  function restoreVideoState(video) {
    if (!wasAdPlaying) return;
    if (video) {
      video.muted = savedMuted;
      video.playbackRate = savedPlaybackRate > 0 ? savedPlaybackRate : 1;
    }
    wasAdPlaying = false;
    adStartTimestamp = 0;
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
      if (!wasAdPlaying) {
        savedMuted = video.muted;
        savedPlaybackRate = video.playbackRate || 1;
        wasAdPlaying = true;
        adStartTimestamp = performance.now();
        incrementSkippedCount();
      }

      if (!video.muted) {
        video.muted = true;
      }

      if (video.playbackRate !== 8) {
        video.playbackRate = 8;
      }

      const elapsedMs = performance.now() - adStartTimestamp;
      if (
        elapsedMs >= 400 &&
        Number.isFinite(video.duration) &&
        video.duration > 0.5 &&
        video.currentTime < video.duration - 0.3
      ) {
        video.currentTime = video.duration - 0.25;
      }

      tryClickSkipButtons();
    } else if (wasAdPlaying) {
      restoreVideoState(video);
    }
  }

  function toggleExtension() {
    isEnabled = !isEnabled;
    applyRootFlag(isEnabled);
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
      handlePlayerAds();
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class"]
    });

    handlePlayerAds();
  }

  function init() {
    applyRootFlag(isEnabled);

    window.addEventListener("keydown", handleShortcutKeydown, true);

    if (chrome?.storage?.local) {
      chrome.storage.local.get({ enabled: true }, (data) => {
        isEnabled = Boolean(data.enabled);
        applyRootFlag(isEnabled);
        handlePlayerAds();
      });

      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName === "local" && changes.enabled) {
          isEnabled = Boolean(changes.enabled.newValue);
          applyRootFlag(isEnabled);
          handlePlayerAds();
        }
      });
    }

    if (document.body) {
      startObserver();
    } else {
      document.addEventListener("DOMContentLoaded", startObserver, { once: true });
    }

    document.addEventListener("yt-navigate-finish", handlePlayerAds);

    setInterval(() => {
      if (!document.hidden && isEnabled) {
        handlePlayerAds();
      }
    }, 300);
  }

  init();
})();