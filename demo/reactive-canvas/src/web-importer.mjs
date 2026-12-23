/**
 * Hybrid External Web Importer & Non-Invasive Reverse Proxy (v1.4)
 *
 * Strictly zero hardcoded dependency on any specific application (does NOT import practice-engine.mjs).
 * Never modifies upstream disk files; injects lightweight observation/control bridge strictly in memory.
 */

import crypto from "node:crypto";
import { normalizeBlock, DEFAULT_HOST_APP_EXPOSED_SIGNALS } from "./sovereign-guard.mjs";

const SKIP_API_PATH_RE = /\/(submit|delete|remove|import|sync|review|reset|logout|login|auth|upload)\b/i;

export class WebProxyRegistry {
  constructor() {
    this.entries = new Map();
  }

  /**
   * Register an explicit upstream origin URL for non-invasive proxying (never acts as an open proxy).
   */
  register(urlStr, targetSpaceId = null) {
    let parsed;
    try {
      parsed = new URL(String(urlStr || "").trim());
    } catch {
      throw new Error(`Invalid URL: ${urlStr}`);
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error(`Unsupported URL protocol: ${parsed.protocol} (only http/https allowed)`);
    }
    parsed.hash = "";
    const proxyId = `px_${crypto.randomBytes(4).toString("hex")}`;
    const entry = {
      proxyId,
      origin: parsed.origin,
      baseUrl: parsed.href,
      targetSpaceId: targetSpaceId || null,
      proxyBasePath: `/proxy/${proxyId}/`,
      createdAt: new Date().toISOString(),
    };
    this.entries.set(proxyId, entry);
    return entry;
  }

  get(proxyId) {
    return this.entries.get(String(proxyId || "")) || null;
  }

  list() {
    return [...this.entries.values()];
  }
}

/**
 * Lightweight in-memory bridge script injected into proxied HTML responses.
 * Rewrites root-relative fetch calls through /proxy/<proxyId>/ and reports observed JSON + DOM state.
 */
export function buildNonInvasiveBridgeScript(proxyId, { initialSliceTab = "" } = {}) {
  const safeProxyId = JSON.stringify(String(proxyId));
  const safeSliceTab = JSON.stringify(String(initialSliceTab || ""));
  return `(function(){
  if (window.__WB_HOST_APP_BRIDGE__) return;
  window.__WB_HOST_APP_BRIDGE__ = true;
  var PROXY_ID = ${safeProxyId};
  var INITIAL_SLICE_TAB = ${safeSliceTab};
  var PREFIX = "/proxy/" + PROXY_ID;

  function rewritePath(rawUrl) {
    if (typeof rawUrl !== "string") return rawUrl;
    if (rawUrl.startsWith(PREFIX + "/") || rawUrl === PREFIX) return rawUrl;
    if (rawUrl.startsWith("/") && !rawUrl.startsWith("//")) return PREFIX + rawUrl;
    try {
      var u = new URL(rawUrl, location.href);
      if (u.origin === location.origin && !u.pathname.startsWith(PREFIX + "/")) {
        return PREFIX + u.pathname + u.search + u.hash;
      }
    } catch (_e) {}
    return rawUrl;
  }

  function postToHost(payload) {
    try {
      window.parent.postMessage(Object.assign({ source: "wb-host-app", proxyId: PROXY_ID }, payload), "*");
    } catch (_e) {}
  }

  var origFetch = window.fetch;
  if (typeof origFetch === "function") {
    window.fetch = function(input, init) {
      var method = (init && init.method) || (input && typeof input === "object" && input.method) || "GET";
      var origPath = "";
      var nextInput = input;
      if (typeof input === "string") {
        origPath = input;
        nextInput = rewritePath(input);
      } else if (input && typeof input === "object" && input.url) {
        origPath = input.url;
        var rewritten = rewritePath(input.url);
        if (rewritten !== input.url && typeof Request === "function") {
          nextInput = new Request(rewritten, input);
        }
      }
      return origFetch.call(this, nextInput, init).then(function(res) {
        try {
          var ct = (res.headers && res.headers.get && res.headers.get("content-type")) || "";
          if (ct.indexOf("application/json") !== -1 && res.clone) {
            res.clone().json().then(function(data) {
              var upperMethod = String(method || "GET").toUpperCase();
              postToHost({
                type: "apiObserved",
                method: upperMethod,
                isMutation: upperMethod !== "GET" && upperMethod !== "HEAD",
                path: String(origPath || "").replace(PREFIX, ""),
                status: res.status,
                data: data
              });
            }).catch(function(){});
          }
        } catch (_e) {}
        return res;
      });
    };
  }

  function readStateSnapshot() {
    var activeTabBtn = document.querySelector("[data-tab].active, [role='tab'][aria-selected='true']");
    var activeTab = activeTabBtn ? (activeTabBtn.getAttribute("data-tab") || activeTabBtn.textContent.trim()) : "";
    var hEl = document.querySelector(".tab-panel.active h1, main h1, h1, h2");
    var heading = hEl ? hEl.textContent.trim() : "";
    var timerEl = document.querySelector("#practice-timer, .timer-badge, [id*='timer'], [class*='timer']");
    var timerText = timerEl ? timerEl.textContent.trim() : "";
    return {
      title: document.title || "",
      activeTab: activeTab,
      heading: heading,
      timerText: timerText
    };
  }

  var snapTimer = null;
  function scheduleSnapshot() {
    if (snapTimer) clearTimeout(snapTimer);
    snapTimer = setTimeout(function() {
      postToHost({ type: "stateSnapshot", snapshot: readStateSnapshot() });
    }, 320);
  }

  window.addEventListener("message", function(ev) {
    var msg = ev && ev.data;
    if (!msg || msg.source !== "wb-host-cmd" || msg.proxyId !== PROXY_ID) return;
    var action = msg.action;
    var payload = msg.payload || {};
    if (action === "ping") {
      postToHost({ type: "stateSnapshot", snapshot: readStateSnapshot() });
      return;
    }
    if (action === "switchTab" && payload.tab) {
      var tabEl = document.querySelector('[data-tab="' + String(payload.tab).replace(/"/g, "") + '"]');
      if (tabEl) {
        tabEl.click();
        postToHost({ type: "tabChanged", tab: String(payload.tab), handled: true });
        scheduleSnapshot();
      } else {
        postToHost({ type: "tabChanged", tab: String(payload.tab), handled: false });
      }
      return;
    }
    if (action === "clickSelector" && payload.selector) {
      var el = document.querySelector(String(payload.selector));
      if (el) el.click();
      postToHost({ type: "actionAck", action: action, handled: Boolean(el) });
      scheduleSnapshot();
      return;
    }
    if (action === "resetTimer") {
      var btn = Array.prototype.find.call(document.querySelectorAll("button"), function(b) {
        return /重置|清零|洗牌|重新开始|reset/i.test(b.textContent || b.id || "");
      });
      if (btn) btn.click();
      window.dispatchEvent(new CustomEvent("wb:resetTimer", { detail: payload }));
      postToHost({ type: "actionAck", action: action, handled: Boolean(btn) });
      scheduleSnapshot();
      return;
    }
    if (action === "nextQuestion" || action === "prevQuestion") {
      var re = action === "nextQuestion" ? /下一题|next/i : /上一题|prev/i;
      var navBtn = Array.prototype.find.call(document.querySelectorAll("button"), function(b) {
        return re.test(b.textContent || b.id || "");
      });
      if (navBtn) navBtn.click();
      window.dispatchEvent(new CustomEvent("wb:" + action, { detail: payload }));
      postToHost({ type: "actionAck", action: action, handled: Boolean(navBtn) });
      scheduleSnapshot();
      return;
    }
    if (action === "refreshPool") {
      var curSnap = readStateSnapshot();
      postToHost({ type: "stateSnapshot", snapshot: curSnap });
      return;
    }
    if (action === "refreshActiveView") {
      var activeBtn = document.querySelector("[data-tab].active");
      if (activeBtn && typeof activeBtn.click === "function") {
        activeBtn.click();
      } else {
        window.dispatchEvent(new CustomEvent("wb:refreshActiveView", { detail: payload }));
      }
      scheduleSnapshot();
      return;
    }
  });

  function activateInitialSlice() {
    if (!INITIAL_SLICE_TAB) return;
    var tabBtn = document.querySelector('[data-tab="' + INITIAL_SLICE_TAB.replace(/"/g, "") + '"]');
    if (tabBtn && typeof tabBtn.click === "function") {
      tabBtn.click();
      scheduleSnapshot();
    }
  }

  function startObserver() {
    if (INITIAL_SLICE_TAB) {
      activateInitialSlice();
      setTimeout(activateInitialSlice, 180);
    }
    scheduleSnapshot();
    if (typeof MutationObserver === "function" && document.body) {
      var obs = new MutationObserver(scheduleSnapshot);
      obs.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["class", "aria-selected"] });
    }
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startObserver);
  } else {
    startObserver();
  }
})();`;
}

export function buildSliceCss(hideChrome) {
  if (!hideChrome) return "";
  return `<style id="__wb-slice-style__">
  .sidebar, aside.sidebar, nav[aria-label="主导航"], .sidebar-footer { display: none !important; }
  .app-shell { display: block !important; grid-template-columns: 1fr !important; min-height: 100% !important; }
  .main-content { max-width: 100% !important; padding: 18px 22px !important; margin: 0 !important; }
</style>`;
}

/**
 * Forward an incoming HTTP request for /proxy/<proxyId>/<subPath> to its registered upstream origin.
 */
export async function handleProxyRequest(req, res, registry, proxyId, subPath = "/", queryString = "") {
  const entry = registry.get(proxyId);
  if (!entry) {
    res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ error: `Unknown proxyId: ${proxyId}` }));
    return;
  }

  // Extract internal __wb_* slice instructions and strip them before forwarding upstream
  const inParams = new URLSearchParams(String(queryString || "").replace(/^\?/, ""));
  const initialSliceTab = inParams.get("__wb_slice") || "";
  const hideChrome = inParams.get("__wb_hide_chrome") === "1";
  for (const key of [...inParams.keys()]) {
    if (key.startsWith("__wb_")) inParams.delete(key);
  }
  const cleanSearch = inParams.toString() ? `?${inParams.toString()}` : "";

  const normalizedPath = subPath.startsWith("/") ? subPath : `/${subPath}`;
  let upstreamUrl;
  try {
    upstreamUrl = new URL(`${normalizedPath}${cleanSearch}`, entry.origin);
  } catch {
    res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ error: "Invalid proxied path" }));
    return;
  }
  if (upstreamUrl.origin !== entry.origin) {
    res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ error: "Cross-origin escape blocked" }));
    return;
  }

  const fwdHeaders = {};
  for (const [k, v] of Object.entries(req.headers || {})) {
    const lower = k.toLowerCase();
    if (["host", "accept-encoding", "content-length", "connection", "origin", "referer"].includes(lower)) continue;
    if (v !== undefined) fwdHeaders[lower] = Array.isArray(v) ? v.join(", ") : String(v);
  }

  const method = (req.method || "GET").toUpperCase();
  let body;
  if (method !== "GET" && method !== "HEAD") {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    if (chunks.length > 0) body = Buffer.concat(chunks);
  }

  const upstreamRes = await fetch(upstreamUrl.href, {
    method,
    headers: fwdHeaders,
    body,
    redirect: "manual",
    signal: AbortSignal.timeout(8000),
  });

  const outHeaders = {};
  upstreamRes.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (
      [
        "content-encoding",
        "content-length",
        "transfer-encoding",
        "x-frame-options",
        "content-security-policy",
        "content-security-policy-report-only",
      ].includes(lower)
    ) {
      return;
    }
    if (lower === "location") {
      try {
        const loc = new URL(value, upstreamUrl.href);
        if (loc.origin === entry.origin) {
          outHeaders[key] = `/proxy/${entry.proxyId}${loc.pathname}${loc.search}${loc.hash}`;
          return;
        }
      } catch {
        // leave as-is
      }
    }
    outHeaders[key] = value;
  });
  outHeaders["cache-control"] = "no-store";

  const contentType = String(upstreamRes.headers.get("content-type") || "");
  if (contentType.toLowerCase().includes("text/html")) {
    let html = await upstreamRes.text();
    const sliceCss = buildSliceCss(hideChrome);
    const injection = [
      `<base href="/proxy/${entry.proxyId}/" />`,
      sliceCss,
      `<script>${buildNonInvasiveBridgeScript(entry.proxyId, { initialSliceTab })}</script>`,
    ]
      .filter(Boolean)
      .join("\n");
    if (/<head[^>]*>/i.test(html)) {
      html = html.replace(/<head[^>]*>/i, (m) => `${m}\n${injection}\n`);
    } else {
      html = `${injection}\n${html}`;
    }
    res.writeHead(upstreamRes.status, outHeaders);
    res.end(html);
    return;
  }

  const buf = Buffer.from(await upstreamRes.arrayBuffer());
  res.writeHead(upstreamRes.status, outHeaders);
  res.end(buf);
}

function stripTags(html) {
  return String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractTabs(html) {
  const tabs = [];
  const seen = new Set();
  const re = /<button[^>]*\bdata-tab=["']([^"']+)["'][^>]*>([\s\S]*?)<\/button>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const id = m[1].trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const label = stripTags(m[2]) || id;
    tabs.push({ id, label });
  }
  return tabs;
}

function extractHeadings(html) {
  const headings = [];
  const re = /<(h[12])[^>]*>([\s\S]*?)<\/\1>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const text = stripTags(m[2]);
    if (text && !headings.includes(text)) headings.push(text);
  }
  return headings;
}

function extractSections(html) {
  const sections = [];
  const re = /<(section|article)[^>]*>([\s\S]*?)<\/\1>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const rawInner = m[2];
    const hMatch = /<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i.exec(rawInner);
    const title = hMatch ? stripTags(hMatch[1]) : "";
    const text = stripTags(rawInner).slice(0, 260);
    if (title || text.length > 20) {
      sections.push({
        title: title || `章节 ${sections.length + 1}`,
        text,
      });
    }
  }
  return sections;
}

function extractScriptSrcs(html, baseUrl) {
  const srcs = [];
  const re = /<script[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi;
  let m;
  const origin = new URL(baseUrl).origin;
  while ((m = re.exec(html)) !== null) {
    try {
      const resolved = new URL(m[1], baseUrl);
      if (resolved.origin === origin && !srcs.includes(resolved.href)) {
        srcs.push(resolved.href);
      }
    } catch {
      // ignore invalid script src
    }
  }
  return srcs;
}

function discoverApiEndpoints(texts) {
  const found = new Set();
  const re = /["'`](\/api\/[a-zA-Z0-9_/-]+)["'`]/g;
  for (const txt of texts) {
    let m;
    while ((m = re.exec(txt)) !== null) {
      const ep = m[1].replace(/\/+$/, "");
      if (!ep || ep === "/api" || SKIP_API_PATH_RE.test(ep)) continue;
      found.add(ep);
    }
  }
  return [...found].slice(0, 8);
}

function buildApiTableName(endpoint) {
  const slug = endpoint
    .replace(/^\/api\//, "")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
  return `imported_${slug || "data"}`;
}

function summarizeObjectMetrics(obj) {
  const items = [];
  if (!obj || typeof obj !== "object") return items;
  for (const [k, v] of Object.entries(obj)) {
    if (items.length >= 6) break;
    if (typeof v === "number" || typeof v === "string" || typeof v === "boolean") {
      items.push({ label: k, value: String(v), badge: "info" });
    } else if (v && typeof v === "object" && !Array.isArray(v)) {
      const nums = Object.entries(v).filter(([, sv]) => typeof sv === "number");
      if (nums.length > 0) {
        const summary = nums.slice(0, 2).map(([sk, sv]) => `${sk}:${sv}`).join(" · ");
        items.push({ label: k, value: summary, badge: "accent" });
      }
    } else if (Array.isArray(v)) {
      items.push({ label: k, value: `${v.length} 项`, badge: "muted" });
    }
  }
  return items;
}

function extractTableSummary(html) {
  const headerRe = /<th[^>]*>([\s\S]*?)<\/th>/gi;
  const columns = [];
  let m;
  while ((m = headerRe.exec(html)) !== null) {
    const col = stripTags(m[1]);
    if (col) columns.push(col);
  }
  const rowCount = (html.match(/<tr\b/gi) || []).length;
  return { columns: columns.slice(0, 8), rowCount };
}

/**
 * 4-Step Hybrid Import Pipeline:
 * 1. Capture (HTML + DOM semantics + optional same-origin script API discovery & safe GET sniff)
 * 2. Classify & Chunk (strictly 2-4 core blocks; secondary chrome -> silentCapsules)
 * 3. Synthesize (poolSeed + coreBlocks + silentCapsules + hostAppBridge)
 * 4. Return WebImportPlan (caller mounts into a generic Space via store.mountImportedWebPage)
 */
export async function importExternalUrl({ url, preferredTier = "auto", layoutStyle = "slice_1to1", proxyEntry }) {
  const effectiveLayoutStyle = layoutStyle === "full_1to1" ? "full_1to1" : "slice_1to1";
  const parsed = new URL(url);
  const res = await fetch(parsed.href, {
    headers: { Accept: "text/html,application/xhtml+xml,*/*;q=0.8" },
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch external URL (${res.status}): ${parsed.href}`);
  }
  const html = await res.text();

  // Step 1: Capture DOM / A11y / Scripts / Read-only APIs
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = titleMatch ? stripTags(titleMatch[1]) : parsed.hostname;
  const tabs = extractTabs(html);
  const headings = extractHeadings(html);
  const sections = extractSections(html);
  const hasTable = /<table\b/i.test(html);
  const tableSummary = hasTable ? extractTableSummary(html) : null;
  const hasFormOrInput = /<(form|input|select|textarea)\b/i.test(html);
  const hasTimerHint = /(practice-timer|timer-badge|countdown|计时|stopwatch)/i.test(html);
  const hasNavOrAside = /<(nav|aside|footer)\b/i.test(html);
  const scriptSrcs = extractScriptSrcs(html, parsed.href).slice(0, 2);

  const scriptTexts = [];
  for (const sUrl of scriptSrcs) {
    try {
      const sRes = await fetch(sUrl, { signal: AbortSignal.timeout(1500) });
      if (sRes.ok) scriptTexts.push(await sRes.text());
    } catch {
      // ignore unreachable script
    }
  }

  const discoveredEndpoints = discoverApiEndpoints([html, ...scriptTexts]);
  const sniffedApis = [];
  await Promise.all(
    discoveredEndpoints.map(async (ep) => {
      try {
        const apiUrl = new URL(ep, parsed.origin).href;
        const apiRes = await fetch(apiUrl, { signal: AbortSignal.timeout(1500) });
        if (!apiRes.ok) return;
        const ct = String(apiRes.headers.get("content-type") || "");
        if (!ct.toLowerCase().includes("application/json")) return;
        const data = await apiRes.json();
        sniffedApis.push({ endpoint: ep, data });
      } catch {
        // ignore failed sniff
      }
    })
  );

  // Step 2: Classify complexity tier
  const hasAuthOrStatefulJs =
    tabs.length >= 2 ||
    (hasFormOrInput && (hasTimerHint || scriptSrcs.length > 0)) ||
    sniffedApis.length >= 2;

  let detectedKind = "document";
  let tier = "L1_doc_split";
  if (hasAuthOrStatefulJs) {
    detectedKind = "heavy_app";
    tier = "L3_host_app_wrap";
  } else if (hasTable || sniffedApis.length > 0) {
    detectedKind = "data_form";
    tier = "L2_schema_reshape";
  }

  if (["L1_doc_split", "L2_schema_reshape", "L3_host_app_wrap"].includes(preferredTier)) {
    tier = preferredTier;
  }

  // Step 3: Synthesize poolSeed, 2-4 coreBlocks, and silentCapsules
  const poolSeed = {
    imported_page: {
      url: parsed.href,
      origin: parsed.origin,
      title,
      tier,
      detectedKind,
      tabs,
      headings: headings.slice(0, 8),
      sniffedEndpoints: sniffedApis.map((a) => a.endpoint),
      importedAt: new Date().toISOString(),
    },
  };

  const importedMetrics = [];
  for (const sniff of sniffedApis) {
    const tblName = buildApiTableName(sniff.endpoint);
    if (Array.isArray(sniff.data)) {
      poolSeed[tblName] = sniff.data.slice(0, 40);
      importedMetrics.push({ label: sniff.endpoint, value: `${sniff.data.length} 条`, badge: "info" });
    } else if (sniff.data && Array.isArray(sniff.data.items)) {
      poolSeed[tblName] = sniff.data.items.slice(0, 40);
      importedMetrics.push({ label: sniff.endpoint, value: `${sniff.data.items.length} 条`, badge: "info" });
    } else if (sniff.data && typeof sniff.data === "object") {
      poolSeed[tblName] = sniff.data;
      importedMetrics.push(...summarizeObjectMetrics(sniff.data));
    }
  }
  poolSeed.imported_metrics = importedMetrics.slice(0, 8);

  const silentCapsules = [];
  if (hasNavOrAside) {
    silentCapsules.push({
      id: `cap_nav_${crypto.randomBytes(3).toString("hex")}`,
      title: "原站侧边栏与页脚",
      summary: "已自动折叠至静默层呼吸胶囊，避免初始画面熵增",
      sourceSelector: "aside, nav, footer",
    });
  }
  if (/theme-toggle|dark-mode|切换暗色/i.test(html)) {
    silentCapsules.push({
      id: `cap_theme_${crypto.randomBytes(3).toString("hex")}`,
      title: "主题与辅助设置",
      summary: "低频辅助控件已沉入呼吸胶囊坞",
      sourceSelector: "#theme-toggle",
    });
  }

  const coreBlocks = [];
  let hostAppBridge = null;

  if (tier === "L3_host_app_wrap") {
    const exposedSignals = [...DEFAULT_HOST_APP_EXPOSED_SIGNALS];
    const proxyId = proxyEntry?.proxyId || "";
    const proxyBasePath = proxyEntry?.proxyBasePath || parsed.href;
    hostAppBridge = {
      url: parsed.href,
      proxyId: proxyId || null,
      proxyUrl: proxyBasePath,
      preserveSession: true,
      bridgeMode: "non_invasive_l1",
      layoutStyle: effectiveLayoutStyle,
      exposedSignals: exposedSignals.map((topic) => ({
        topic,
        description: `外部宿主 ${title} 确定性桥接信号`,
        payloadSchema: "Record<string, unknown>",
      })),
    };

    if (effectiveLayoutStyle === "full_1to1") {
      coreBlocks.push(
        normalizeBlock({
          id: `blk_host_${crypto.randomBytes(3).toString("hex")}`,
          title: `${title}（1:1 完整镜像）`,
          kind: "host_app",
          rect: { x: 20, y: 52, w: 1220, h: 740, z: 1 },
          userLocked: true,
          userModified: true,
          hostAppSpec: {
            proxyId,
            sourceUrl: parsed.href,
            proxyUrl: proxyBasePath,
            sliceTab: "",
            tier,
            bridgeMode: "non_invasive_l1",
            version: 1,
            tabs,
            exposedSignals,
            nativeExtensions: [],
          },
        })
      );
      for (const tab of tabs) {
        silentCapsules.push({
          id: `cap_tab_${tab.id.replace(/[^a-zA-Z0-9_-]/g, "")}`,
          title: tab.label,
          summary: `1:1 弹出「${tab.label}」独立视觉切片窗`,
          tabId: tab.id,
          proxyId,
          proxyBasePath,
        });
      }
    } else if (tabs.length >= 2) {
      // slice_1to1: split core views into real 1:1 original-CSS DOM host_app windows
      const priorityRank = (t) => {
        const id = t.id.toLowerCase();
        if (id === "practice") return 0;
        if (id === "dashboard") return 1;
        if (id === "errors") return 2;
        return 10;
      };
      const sorted = tabs
        .map((t, idx) => ({ t, rank: priorityRank(t), idx }))
        .sort((a, b) => a.rank - b.rank || a.idx - b.idx)
        .map((x) => x.t);
      const primaryTabs = sorted.slice(0, 3);
      const primaryIds = new Set(primaryTabs.map((t) => t.id));

      const sliceRects =
        primaryTabs.length === 2
          ? [
              { x: 24, y: 56, w: 780, h: 650, z: 1 },
              { x: 824, y: 56, w: 480, h: 650, z: 2 },
            ]
          : [
              { x: 24, y: 56, w: 800, h: 650, z: 1 },
              { x: 844, y: 56, w: 480, h: 360, z: 2 },
              { x: 844, y: 432, w: 480, h: 274, z: 3 },
            ];

      primaryTabs.forEach((tab, idx) => {
        const sep = proxyBasePath.includes("?") ? "&" : "?";
        const sliceUrl = `${proxyBasePath}${sep}__wb_slice=${encodeURIComponent(tab.id)}&__wb_hide_chrome=1`;
        coreBlocks.push(
          normalizeBlock({
            id: `blk_slice_${tab.id.replace(/[^a-zA-Z0-9_-]/g, "")}_${crypto.randomBytes(2).toString("hex")}`,
            title: `${tab.label}（1:1 切片）`,
            kind: "host_app",
            rect: sliceRects[idx],
            userLocked: idx === 0,
            userModified: true,
            hostAppSpec: {
              proxyId,
              sourceUrl: parsed.href,
              proxyUrl: sliceUrl,
              sliceTab: tab.id,
              tier,
              bridgeMode: "non_invasive_l1",
              version: 1,
              tabs,
              exposedSignals,
              nativeExtensions: [],
            },
          })
        );
      });

      // Remaining tabs go into breathing capsules for on-demand 1:1 pop-out
      for (const tab of tabs) {
        if (primaryIds.has(tab.id)) continue;
        silentCapsules.push({
          id: `cap_tab_${tab.id.replace(/[^a-zA-Z0-9_-]/g, "")}`,
          title: tab.label,
          summary: `点击 1:1 弹出「${tab.label}」原样式切片窗口`,
          tabId: tab.id,
          proxyId,
          proxyBasePath,
        });
      }
    } else {
      // Single-view L3 external app: full generous 1:1 viewport + compact status companion
      coreBlocks.push(
        normalizeBlock({
          id: `blk_host_${crypto.randomBytes(3).toString("hex")}`,
          title: `${title}（1:1 原壳）`,
          kind: "host_app",
          rect: { x: 24, y: 56, w: 920, h: 660, z: 1 },
          userLocked: true,
          userModified: true,
          hostAppSpec: {
            proxyId,
            sourceUrl: parsed.href,
            proxyUrl: proxyBasePath,
            sliceTab: "",
            tier,
            bridgeMode: "non_invasive_l1",
            version: 1,
            tabs,
            exposedSignals,
            nativeExtensions: [],
          },
        })
      );
      const statusItems = importedMetrics.length > 0
        ? importedMetrics.slice(0, 6)
        : [
            { label: "导入模式", value: "L3 1:1 原壳", badge: "accent" },
            { label: "嗅探接口", value: `${sniffedApis.length} 个`, badge: "muted" },
          ];
      coreBlocks.push(
        normalizeBlock({
          id: `blk_imp_status_${crypto.randomBytes(3).toString("hex")}`,
          title: "实时状态总览",
          kind: "status",
          rect: { x: 964, y: 56, w: 340, h: 220, z: 2 },
          statusSpec: {
            summary: `来自 ${parsed.origin} · 已接入共享底池`,
            items: statusItems,
          },
        })
      );
    }
  } else if (tier === "L2_schema_reshape") {
    const statusItems = importedMetrics.length > 0
      ? importedMetrics.slice(0, 6)
      : [
          { label: "导入模式", value: "L2 结构重塑", badge: "accent" },
          { label: "表格列数", value: `${tableSummary?.columns?.length || 0}`, badge: "info" },
          { label: "数据行数", value: `${tableSummary?.rowCount || 0}`, badge: "muted" },
        ];
    coreBlocks.push(
      normalizeBlock({
        id: `blk_imp_status_${crypto.randomBytes(3).toString("hex")}`,
        title: `${title} · 数据摘要`,
        kind: "status",
        rect: { x: 28, y: 60, w: 400, h: 210, z: 1 },
        statusSpec: {
          summary: `来自 ${parsed.origin} · 已抽取结构至共享底池`,
          items: statusItems,
        },
      })
    );
    const colsLine = tableSummary?.columns?.length
      ? `**检测列**：${tableSummary.columns.join(" · ")}\n\n`
      : "";
    const snippetLines = sections.slice(0, 3).map((s) => `- **${s.title}**：${s.text.slice(0, 120)}`);
    coreBlocks.push(
      normalizeBlock({
        id: `blk_imp_data_${crypto.randomBytes(3).toString("hex")}`,
        title: "重塑数据视图",
        kind: "content",
        rect: { x: 452, y: 60, w: 560, h: 360, z: 2 },
        contentSpec: {
          markdown: `${colsLine}${snippetLines.join("\n") || stripTags(html).slice(0, 400)}`,
        },
      })
    );
    coreBlocks.push(
      normalizeBlock({
        id: `blk_imp_query_${crypto.randomBytes(3).toString("hex")}`,
        title: "筛选与分析输入槽",
        kind: "input_slot",
        rect: { x: 28, y: 294, w: 400, h: 210, z: 3 },
        inputSlotSpec: {
          slotId: `slot_imp_${crypto.randomBytes(3).toString("hex")}`,
          inputType: "text",
          prompt: "对导入的结构化数据提出筛选或可视化需求：",
          placeholder: "例如：按标签汇总统计或生成对比图...",
          submitLabel: "让宿主 Agent 编排",
        },
      })
    );
    for (const s of sections.slice(3)) {
      silentCapsules.push({
        id: `cap_sec_${crypto.randomBytes(3).toString("hex")}`,
        title: s.title,
        summary: s.text.slice(0, 180),
      });
    }
  } else {
    // L1_doc_split
    coreBlocks.push(
      normalizeBlock({
        id: `blk_imp_docmeta_${crypto.randomBytes(3).toString("hex")}`,
        title: `${title} · 导览`,
        kind: "status",
        rect: { x: 28, y: 60, w: 320, h: 190, z: 1 },
        statusSpec: {
          summary: `来自 ${parsed.origin} · L1 内容拆窗`,
          items: [
            { label: "导入模式", value: "L1 内容拆窗", badge: "info" },
            { label: "章节总数", value: `${sections.length || headings.length || 1}`, badge: "accent" },
          ],
        },
      })
    );
    const chosen = sections.length > 0 ? sections.slice(0, 2) : [{ title: title, text: stripTags(html).slice(0, 480) }];
    chosen.forEach((sec, idx) => {
      coreBlocks.push(
        normalizeBlock({
          id: `blk_imp_doc_${idx + 1}_${crypto.randomBytes(3).toString("hex")}`,
          title: sec.title,
          kind: "content",
          rect: { x: idx === 0 ? 372 : 28, y: idx === 0 ? 60 : 274, w: idx === 0 ? 620 : 964, h: 260, z: idx + 2 },
          contentSpec: { markdown: sec.text || "（空章节）" },
        })
      );
    });
    for (const sec of sections.slice(2)) {
      silentCapsules.push({
        id: `cap_sec_${crypto.randomBytes(3).toString("hex")}`,
        title: sec.title,
        summary: sec.text.slice(0, 180),
      });
    }
  }

  return {
    sourceUrl: parsed.href,
    tier,
    captureSummary: {
      title,
      detectedKind,
      layoutStyle: effectiveLayoutStyle,
      regionsCount: tabs.length || sections.length || headings.length || 1,
      hasAuthOrStatefulJs,
      sniffedEndpoints: sniffedApis.map((a) => a.endpoint),
    },
    coreBlocks,
    silentCapsules,
    poolSeed,
    ...(hostAppBridge ? { hostAppBridge } : {}),
  };
}
