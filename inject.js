// Runs in MAIN world — has access to React fiber properties on DOM nodes.
// Communicates with content.js (ISOLATED world) via window.postMessage.
(() => {
  function getFiberFromElement(element) {
    const keys = Object.keys(element);
    const fiberKey = keys.find((k) => k.startsWith("__reactFiber$"));
    if (fiberKey) return element[fiberKey];

    const internalKey = keys.find((k) => k.startsWith("__reactInternalInstance$"));
    if (internalKey) return element[internalKey];

    return null;
  }

  // Patterns that indicate framework/library internals, not user components
  const NOISE_PATTERNS = [
    /^(Error|Redirect|HTTPAccess|HTTPAccessFallback)Boundary$/,
    /^(Error|Redirect|HTTPAccessFallback)ErrorBoundary$/,
    /Boundary$/,
    /BoundaryHandler$/,
    /Context$/,
    /Provider$/,
    /Handler$/,
    /^(Inner|Outer)LayoutRouter$/,
    /^(Inner)?ScrollAndFocusHandler$/,
    /^RenderFromTemplateContext$/,
    /^SegmentStateProvider$/,
    /^SegmentViewNode$/,
    /^TemplateContext$/,
    /^NavigationPromisesContext$/,
    /^PathParamsContext$/,
    /^PathnameContext$/,
    /^SearchParamsContext$/,
    /^GlobalLayoutRouterContext$/,
    /^LayoutRouterContext$/,
    /^AppRouterContext$/,
    /^HotReload$/,
    /^AppDevOverlay/,
    /^DevRoot/,
    /^ServerRoot$/,
    /^Root$/,
    /^HeadManagerContext$/,
    /^__next_/,
    // Single-letter minified component names are rarely useful
    /^[A-Z]$/,
  ];

  function isNoiseComponent(name) {
    return NOISE_PATTERNS.some((p) => p.test(name));
  }

  function getComponentName(fiber) {
    if (!fiber || !fiber.type) return null;
    if (typeof fiber.type === "string") return null;
    return fiber.type.displayName || fiber.type.name || null;
  }

  function isUserComponent(name) {
    if (!name) return false;
    if (isNoiseComponent(name)) return false;
    return true;
  }

  // Source map cache: chunkUrl -> decoded mappings
  const sourceMapCache = new Map();

  async function getDebugSource(fiber) {
    // React <19: _debugSource object with fileName/lineNumber
    if (fiber._debugSource) {
      const s = fiber._debugSource;
      const file = s.fileName || s.file;
      if (file) {
        const short = shortenPath(file);
        return s.lineNumber ? `${short}:${s.lineNumber}` : short;
      }
    }

    // React 19+: _debugStack is an Error — resolve via source map
    if (fiber._debugStack) {
      const source = await resolveFromStack(fiber._debugStack);
      if (source) return source;
    }

    // Fallback: walk _debugOwner chain
    let owner = fiber._debugOwner;
    while (owner) {
      if (owner._debugSource) {
        const s = owner._debugSource;
        const file = s.fileName || s.file;
        if (file) return shortenPath(file) + (s.lineNumber ? `:${s.lineNumber}` : "");
      }
      if (owner._debugStack) {
        const source = await resolveFromStack(owner._debugStack);
        if (source) return source;
      }
      owner = owner._debugOwner;
    }

    return null;
  }

  // Parse a stack frame and resolve it through the chunk's source map
  async function resolveFromStack(err) {
    if (!err) return null;
    const stack = typeof err === "string" ? err : (err.stack || "");
    const lines = stack.split("\n");

    for (const line of lines) {
      if (/react[-_]|react-dom|react-stack|react-server/.test(line)) continue;
      if (/node_modules/.test(line)) continue;

      const frameMatch = line.match(/at\s+(\w+)\s+\((.+):(\d+):(\d+)\)/);
      if (!frameMatch) continue;
      const [, fnName, url, lineStr, colStr] = frameMatch;
      if (fnName === "Object" || fnName === "exports") continue;

      const resolved = await resolveSourceMap(url, parseInt(lineStr), parseInt(colStr));
      if (resolved) return resolved;

      // Fallback: Turbopack path from chunk filename
      const turboMatch = url.match(/chunks\/[a-f0-9]+_(.+?)_[a-f0-9]+\._\.js$/);
      if (turboMatch) {
        return turboMatch[1].replace(/^workspaces_[^_]+_/, "").replace(/_/g, "/");
      }

      return null;
    }
    return null;
  }

  async function resolveSourceMap(chunkUrl, genLine, genCol) {
    try {
      if (sourceMapCache.has(chunkUrl)) {
        const cached = sourceMapCache.get(chunkUrl);
        if (!cached) return null;
        return lookupMapping(cached, genLine, genCol);
      }

      const mapUrl = chunkUrl + ".map";
      const res = await fetch(mapUrl);
      if (!res.ok) {
        sourceMapCache.set(chunkUrl, null);
        return null;
      }

      const map = await res.json();
      const decoded = decodeFullSourceMap(map);
      sourceMapCache.set(chunkUrl, decoded);
      return lookupMapping(decoded, genLine, genCol);
    } catch {
      sourceMapCache.set(chunkUrl, null);
      return null;
    }
  }

  // Minimal VLQ source map decoder — no dependencies needed
  // Handle both flat and index (sectioned) source maps
  function decodeFullSourceMap(map) {
    // Index source map: { sections: [{ offset: {line, column}, map: {...} }] }
    if (map.sections && Array.isArray(map.sections)) {
      const all = [];
      for (const section of map.sections) {
        const offsetLine = section.offset?.line || 0;
        const offsetCol = section.offset?.column || 0;
        const sectionMappings = decodeSourceMap(section.map);
        for (const m of sectionMappings) {
          all.push({
            ...m,
            genLine: m.genLine + offsetLine,
            genCol: m.genCol + offsetCol,
          });
        }
      }
      return all;
    }
    // Flat source map
    return decodeSourceMap(map);
  }

  function decodeSourceMap(map) {
    const sources = map.sources || [];
    const mappings = map.mappings || "";
    const decoded = [];
    let genLine = 0;

    let srcFileIdx = 0;
    let srcLine = 0;
    let srcCol = 0;

    for (const lineStr of mappings.split(";")) {
      genLine++;
      if (!lineStr) continue;

      let genCol = 0;
      for (const seg of lineStr.split(",")) {
        const fields = decodeVLQ(seg);
        if (fields.length < 4) continue;

        genCol += fields[0];
        srcFileIdx += fields[1];
        srcLine += fields[2];
        srcCol += fields[3];

        decoded.push({
          genLine,
          genCol: genCol + 1, // 1-indexed
          srcFile: sources[srcFileIdx] || null,
          srcLine: srcLine + 1, // 1-indexed
          srcCol: srcCol + 1,
        });
      }
    }
    return decoded;
  }

  function lookupMapping(decoded, targetLine, targetCol) {
    // Find the closest mapping for the given generated line/col
    let best = null;
    for (const m of decoded) {
      if (m.genLine === targetLine) {
        if (!best || Math.abs(m.genCol - targetCol) < Math.abs(best.genCol - targetCol)) {
          best = m;
        }
      }
    }
    if (best && best.srcFile) {
      return `${shortenPath(best.srcFile)}:${best.srcLine}`;
    }
    return null;
  }

  const VLQ_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  function decodeVLQ(str) {
    const result = [];
    let shift = 0;
    let value = 0;
    for (const ch of str) {
      const digit = VLQ_CHARS.indexOf(ch);
      if (digit === -1) break;
      value += (digit & 31) << shift;
      shift += 5;
      if ((digit & 32) === 0) {
        result.push(value & 1 ? -(value >> 1) : value >> 1);
        value = 0;
        shift = 0;
      }
    }
    return result;
  }

  function shortenPath(filepath) {
    // Trim to relative path starting from src/ or app/
    return filepath
      .replace(/^.*?\/src\//, "src/")
      .replace(/^.*?\/app\//, "app/")
      .replace(/^.*?\/components\//, "components/");
  }

  function isUsefulProp(key, value) {
    if (["children", "key", "ref"].includes(key)) return false;
    if (key.startsWith("__")) return false;
    if (typeof value === "function") return false;
    if (typeof value === "symbol") return false;
    if (value && typeof value === "object" && "$$typeof" in value) return false;
    if (typeof value === "string" && value.length > 80) return false;
    if (typeof value === "object" && value !== null) return false;
    return true;
  }

  function formatProps(props) {
    if (!props) return null;
    const entries = Object.entries(props)
      .filter(([k, v]) => isUsefulProp(k, v))
      .map(([k, v]) => {
        if (typeof v === "string") return `${k}: "${v}"`;
        return `${k}: ${String(v)}`;
      });
    if (entries.length === 0) return null;
    return `{ ${entries.join(", ")} }`;
  }

  async function extractReactContext(element) {
    const fiber = getFiberFromElement(element);
    if (!fiber) return null;

    let current = fiber;
    let componentFiber = null;
    while (current) {
      if (getComponentName(current)) {
        componentFiber = current;
        break;
      }
      current = current.return;
    }

    if (!componentFiber) return null;

    const name = getComponentName(componentFiber);
    const props = formatProps(componentFiber.memoizedProps);

    // Extract source file (dev builds only) — async due to source map fetch
    const source = await getDebugSource(componentFiber);

    // Build tree with only user-land components, deduped
    const tree = [];
    let walker = componentFiber;
    while (walker) {
      const n = getComponentName(walker);
      if (isUserComponent(n) && tree[0] !== n) {
        tree.unshift(n);
      }
      walker = walker.return;
    }

    return { name, props, tree: tree.join(" > "), source };
  }

  // When content.js asks us to extract fiber data at given coordinates
  window.addEventListener("message", async (event) => {
    if (event.source !== window) return;

    if (event.data?.type === "YANKREACT_EXTRACT") {
      const { x, y } = event.data;
      const element = document.elementFromPoint(x, y);
      if (!element) {
        window.postMessage({ type: "YANKREACT_RESULT", result: null }, "*");
        return;
      }
      const result = await extractReactContext(element);
      window.postMessage({ type: "YANKREACT_RESULT", result }, "*");
    }
  });
})();
