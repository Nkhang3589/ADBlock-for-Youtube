(() => {
  "use strict";

  const toggleEnabled = document.getElementById("toggleEnabled");
  const skippedCountEl = document.getElementById("skippedCount");
  const resetBtn = document.getElementById("resetBtn");

  chrome.storage.local.get({ enabled: true, skippedCount: 0 }, (data) => {
    toggleEnabled.checked = Boolean(data.enabled);
    skippedCountEl.textContent = String(data.skippedCount || 0);
  });

  toggleEnabled.addEventListener("change", () => {
    chrome.storage.local.set({ enabled: toggleEnabled.checked });
  });

  resetBtn.addEventListener("click", () => {
    chrome.storage.local.set({ skippedCount: 0 }, () => {
      skippedCountEl.textContent = "0";
    });
  });

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local") return;
    if (changes.skippedCount) {
      skippedCountEl.textContent = String(changes.skippedCount.newValue || 0);
    }
    if (changes.enabled) {
      toggleEnabled.checked = Boolean(changes.enabled.newValue);
    }
  });
})();