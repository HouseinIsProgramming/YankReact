// Runs in ISOLATED world — has access to chrome.* APIs.
// Delegates fiber extraction to inject.js (MAIN world) via window.postMessage.
(() => {
  const DEFAULT_OPTIONS = {
    hotkey: "KeyR",
    hotkeyModifier: "ctrlKey",
    includeProps: true,
    includeTree: true,
    showToast: true,
  };

  let options = { ...DEFAULT_OPTIONS };
  let lastRightClickCoords = null;
  let hotkeyHeld = false;

  function loadOptions() {
    chrome.storage.sync.get(DEFAULT_OPTIONS, (stored) => {
      options = { ...DEFAULT_OPTIONS, ...stored };
    });
  }

  loadOptions();
  chrome.storage.onChanged.addListener(() => loadOptions());

  // Track coordinates of right-click for context menu (we need coords to
  // identify the element from the MAIN world via elementFromPoint)
  document.addEventListener("contextmenu", (e) => {
    lastRightClickCoords = { x: e.clientX, y: e.clientY };
  });

  // Hotkey support
  document.addEventListener("keydown", (e) => {
    if (e.code === options.hotkey && e[options.hotkeyModifier]) {
      hotkeyHeld = true;
    }
  });

  document.addEventListener("keyup", (e) => {
    if (e.code === options.hotkey) {
      hotkeyHeld = false;
    }
  });

  document.addEventListener("click", (e) => {
    if (hotkeyHeld) {
      e.preventDefault();
      e.stopPropagation();
      yankAtCoords(e.clientX, e.clientY);
    }
  }, true);

  // Listen for context menu action from background service worker
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.action === "yank-react" && lastRightClickCoords) {
      yankAtCoords(lastRightClickCoords.x, lastRightClickCoords.y);
    }
  });

  function yankAtCoords(x, y) {
    // Ask inject.js (MAIN world) to extract fiber data at these coordinates
    const handler = (event) => {
      if (event.source !== window) return;
      if (event.data?.type !== "YANKREACT_RESULT") return;

      window.removeEventListener("message", handler);
      handleResult(event.data.result);
    };

    window.addEventListener("message", handler);
    window.postMessage({ type: "YANKREACT_EXTRACT", x, y }, "*");

    // Timeout fallback — if MAIN world script isn't loaded
    setTimeout(() => {
      window.removeEventListener("message", handler);
    }, 500);
  }

  function handleResult(result) {
    if (!result) {
      showToast("YankReact: No React component found");
      return;
    }

    const parts = [result.name];

    if (options.includeProps && result.props) {
      parts.push(`props: ${result.props}`);
    }

    if (options.includeTree && result.tree) {
      parts.push(`tree: ${result.tree}`);
    }

    if (result.source) {
      parts.push(`source: ${result.source}`);
    }

    const output = parts.join(" \u2014 ");

    navigator.clipboard.writeText(output).then(() => {
      if (options.showToast) {
        showToast("YankReact: Yanked!");
      }
    }).catch(() => {
      // Clipboard API may fail without focus — use fallback
      copyFallback(output);
      if (options.showToast) {
        showToast("YankReact: Yanked!");
      }
    });
  }

  function copyFallback(text) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }

  function showToast(message) {
    const existing = document.getElementById("yankreact-toast");
    if (existing) existing.remove();

    const toast = document.createElement("div");
    toast.id = "yankreact-toast";
    toast.textContent = message;
    Object.assign(toast.style, {
      position: "fixed",
      bottom: "20px",
      right: "20px",
      background: "#1a1a2e",
      color: "#e0e0e0",
      padding: "10px 18px",
      borderRadius: "8px",
      fontSize: "13px",
      fontFamily: "system-ui, -apple-system, sans-serif",
      zIndex: "2147483647",
      boxShadow: "0 4px 12px rgba(0,0,0,0.3)",
      opacity: "0",
      transition: "opacity 0.2s ease",
      pointerEvents: "none",
    });

    document.body.appendChild(toast);

    requestAnimationFrame(() => {
      toast.style.opacity = "1";
    });

    setTimeout(() => {
      toast.style.opacity = "0";
      setTimeout(() => toast.remove(), 200);
    }, 1500);
  }
})();
