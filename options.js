const DEFAULTS = {
  hotkey: "KeyR",
  hotkeyModifier: "ctrlKey",
  includeProps: true,
  includeTree: true,
  showToast: true,
};

const MODIFIER_LABELS = {
  ctrlKey: "Ctrl",
  altKey: "Alt",
  shiftKey: "Shift",
  metaKey: "Cmd",
};

const hotkeyDisplay = document.getElementById("hotkey-display");
const includeProps = document.getElementById("includeProps");
const includeTree = document.getElementById("includeTree");
const showToast = document.getElementById("showToast");
const savedMsg = document.getElementById("saved");

let currentHotkey = DEFAULTS.hotkey;
let currentModifier = DEFAULTS.hotkeyModifier;
let recording = false;

function formatHotkey(modifier, code) {
  const mod = MODIFIER_LABELS[modifier] || modifier;
  const key = code.replace("Key", "").replace("Digit", "");
  return `${mod} + ${key}`;
}

function loadOptions() {
  chrome.storage.sync.get(DEFAULTS, (items) => {
    currentHotkey = items.hotkey;
    currentModifier = items.hotkeyModifier;
    hotkeyDisplay.value = formatHotkey(currentModifier, currentHotkey);
    includeProps.checked = items.includeProps;
    includeTree.checked = items.includeTree;
    showToast.checked = items.showToast;
  });
}

function save() {
  chrome.storage.sync.set({
    hotkey: currentHotkey,
    hotkeyModifier: currentModifier,
    includeProps: includeProps.checked,
    includeTree: includeTree.checked,
    showToast: showToast.checked,
  }, () => {
    savedMsg.classList.add("show");
    setTimeout(() => savedMsg.classList.remove("show"), 1500);
  });
}

hotkeyDisplay.addEventListener("click", () => {
  recording = true;
  hotkeyDisplay.classList.add("recording");
  hotkeyDisplay.value = "Press a key combination...";
});

document.addEventListener("keydown", (e) => {
  if (!recording) return;
  e.preventDefault();

  // Ignore lone modifier presses
  if (["Control", "Alt", "Shift", "Meta"].includes(e.key)) return;

  let modifier = null;
  if (e.ctrlKey) modifier = "ctrlKey";
  else if (e.metaKey) modifier = "metaKey";
  else if (e.altKey) modifier = "altKey";
  else if (e.shiftKey) modifier = "shiftKey";

  if (!modifier) {
    // Require a modifier
    hotkeyDisplay.value = "Must include Ctrl, Alt, Shift, or Cmd";
    return;
  }

  currentHotkey = e.code;
  currentModifier = modifier;
  hotkeyDisplay.value = formatHotkey(currentModifier, currentHotkey);
  hotkeyDisplay.classList.remove("recording");
  recording = false;
  save();
});

// Click outside to cancel recording
document.addEventListener("click", (e) => {
  if (recording && e.target !== hotkeyDisplay) {
    recording = false;
    hotkeyDisplay.classList.remove("recording");
    hotkeyDisplay.value = formatHotkey(currentModifier, currentHotkey);
  }
});

includeProps.addEventListener("change", save);
includeTree.addEventListener("change", save);
showToast.addEventListener("change", save);

loadOptions();
