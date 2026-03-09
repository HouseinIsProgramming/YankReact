# YankReact

Chrome extension that copies React component context from any page via right-click or keyboard shortcut.

## Install

1. Open `chrome://extensions/`
2. Enable **Developer mode** (top-right toggle)
3. Click **Load unpacked**
4. Select this directory

## Usage

- **Right-click** any element → "YankReact: Copy Component Context"
- **Ctrl+R + Click** on any element (hotkey configurable in options)

Copies a line like:

```
[YankReact] ProductFilterPanel — props: { id: "123", isOpen: true } — tree: App > Layout > Sidebar > ProductFilterPanel
```

## Options

Right-click the extension icon → Options, or go to `chrome://extensions` → YankReact → Details → Extension options.

- Custom hotkey
- Toggle props / component tree / toast notification
