chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: "yank-react",
    title: "YankReact: Copy Component Context",
    contexts: ["all"],
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== "yank-react") return;
  try {
    await chrome.tabs.sendMessage(tab.id, { action: "yank-react" });
  } catch {
    // Content script not loaded — inject it first, then retry
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["content.js"],
    });
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["inject.js"],
      world: "MAIN",
    });
    // Wait for content script to register its listener
    await new Promise((r) => setTimeout(r, 100));
    try {
      await chrome.tabs.sendMessage(tab.id, { action: "yank-react" });
    } catch {
      // Still failed — nothing we can do
    }
  }
});
