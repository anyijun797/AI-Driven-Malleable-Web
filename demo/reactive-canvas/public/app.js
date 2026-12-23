const STORAGE_KEY = "wb_reactive_demo_llm_v1";
const FUSED_STORAGE_KEY = "wb_reactive_fused_v1";
const SILENT_STORAGE_KEY = "wb_reactive_silent_v1";

const appState = {
  serverState: null,
  drawerOpen: false,
  activeTab: "model",
  busy: false,
  lastGuardReport: null,
  circuitMessage: "",
  pendingBufferedSignal: null,
  pendingSuggestSignal: null,
  simulateTypingOnSignal: false,
  drafts: {},
  codeSlotNonces: new Map(),
  pendingDrawRect: null,
  interaction: null,
  editMode: false,
  selectedBlockId: null,
  openPatchPopoverBlockId: null,
  negotiation: null,
  blockChat: {
    open: false,
    blockId: null,
    busy: false,
    lockNotice: "",
    lastSyncedBlockId: null,
  },
  blockChatDrafts: {},
  blockRuntimeErrors: new Map(),
  refineToast: null,
  signalLatest: new Map(),
  justWokeBlockId: null,
  // Local state for replicated English Test Practice Room block
  practice: {
    exam: "ALL",
    type: "ALL",
    wrongOnly: false,
    shuffle: false,
    questions: [],
    index: 0,
    draft: null,
    feedback: null,
    timerSec: 0,
    paused: false,
    resetAt: null,
    activeQuestionId: null,
    timerHandle: null,
    loaded: false,
  },
};

function getActiveMissionKey() {
  return appState.serverState?.mission?.id || "default";
}

function loadMissionMap(storageKey) {
  try {
    const raw = localStorage.getItem(storageKey);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveMissionMap(storageKey, map) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

/* --- Magnetic Fuse Persistence & Helpers (Server + localStorage dual sync) --- */
function syncSpatialMetaToServer(payload) {
  const spaceId = appState.serverState?.activeMissionId;
  if (!spaceId) return;
  apiJson(`/api/spaces/${encodeURIComponent(spaceId)}/spatial-meta`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  }).catch(() => {});
}

function getFusedGroups() {
  const serverGroups = appState.serverState?.mission?.fusedGroups;
  if (Array.isArray(serverGroups)) {
    return serverGroups
      .map((g) => (Array.isArray(g) ? g : g?.blockIds))
      .filter((g) => Array.isArray(g) && g.length >= 2);
  }
  const map = loadMissionMap(FUSED_STORAGE_KEY);
  const groups = map[getActiveMissionKey()];
  return Array.isArray(groups) ? groups.filter((g) => Array.isArray(g) && g.length >= 2) : [];
}

function saveFusedGroups(groups) {
  const clean = groups.filter((g) => Array.isArray(g) && g.length >= 2);
  const structured = clean.map((ids, idx) => ({ groupId: `fg_${idx + 1}`, blockIds: ids }));
  if (appState.serverState?.mission) {
    appState.serverState.mission.fusedGroups = structured;
  }
  const map = loadMissionMap(FUSED_STORAGE_KEY);
  map[getActiveMissionKey()] = clean;
  saveMissionMap(FUSED_STORAGE_KEY, map);
  syncSpatialMetaToServer({ fusedGroups: structured });
}

function getFusedGroupFor(blockId) {
  return getFusedGroups().find((g) => g.includes(blockId)) || null;
}

function fuseBlocks(idA, idB) {
  if (!idA || !idB || idA === idB) return;
  const groups = getFusedGroups();
  const gA = groups.find((g) => g.includes(idA));
  const gB = groups.find((g) => g.includes(idB));
  if (gA && gA === gB) return;
  const next = groups.filter((g) => g !== gA && g !== gB);
  const merged = Array.from(new Set([...(gA || [idA]), ...(gB || [idB])]));
  next.push(merged);
  saveFusedGroups(next);
}

function unfuseBlock(blockId) {
  const groups = getFusedGroups();
  let changed = false;
  const next = [];
  for (const g of groups) {
    if (g.includes(blockId)) {
      changed = true;
      const rem = g.filter((id) => id !== blockId);
      if (rem.length >= 2) next.push(rem);
    } else {
      next.push(g);
    }
  }
  if (changed) saveFusedGroups(next);
  return changed;
}

function computeFusedEdgesForBlock(blk, visibleBlocks) {
  const group = getFusedGroupFor(blk.id);
  if (!group) return [];
  const edges = new Set();
  const a = blk.rect;
  const aH = blk.collapsed ? 38 : a.h;
  for (const other of visibleBlocks) {
    if (other.id === blk.id || !group.includes(other.id)) continue;
    const b = other.rect;
    const bH = other.collapsed ? 38 : b.h;
    const vOverlap = Math.min(a.y + aH, b.y + bH) - Math.max(a.y, b.y);
    const hOverlap = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    if (vOverlap > 20) {
      if (Math.abs(a.x + a.w - b.x) <= 3) edges.add("right");
      if (Math.abs(b.x + b.w - a.x) <= 3) edges.add("left");
    }
    if (hOverlap > 20) {
      if (Math.abs(a.y + aH - b.y) <= 3) edges.add("bottom");
      if (Math.abs(b.y + bH - a.y) <= 3) edges.add("top");
    }
  }
  return Array.from(edges);
}

/* --- Silent Layer Breathing Capsules Persistence & Helpers --- */
function getSilentBlockIds() {
  const serverSilent = appState.serverState?.mission?.silentBlockIds;
  if (Array.isArray(serverSilent)) {
    return new Set(serverSilent);
  }
  const map = loadMissionMap(SILENT_STORAGE_KEY);
  const arr = map[getActiveMissionKey()];
  return new Set(Array.isArray(arr) ? arr : []);
}

function saveSilentBlockIds(idSet) {
  const arr = Array.from(idSet);
  if (appState.serverState?.mission) {
    appState.serverState.mission.silentBlockIds = arr;
  }
  const map = loadMissionMap(SILENT_STORAGE_KEY);
  map[getActiveMissionKey()] = arr;
  saveMissionMap(SILENT_STORAGE_KEY, map);
  syncSpatialMetaToServer({ silentBlockIds: arr });
}

function sinkBlockToSilent(blockId) {
  const canvas = document.getElementById("spatialCanvas");
  const card = canvas?.querySelector(`.block-card[data-block-id="${CSS.escape(blockId)}"]`);
  unfuseBlock(blockId);
  if (appState.selectedBlockId === blockId) appState.selectedBlockId = null;
  const commitSink = () => {
    const silent = getSilentBlockIds();
    silent.add(blockId);
    saveSilentBlockIds(silent);
    renderCanvas();
  };
  if (card) {
    card.classList.add("is-sinking");
    setTimeout(commitSink, 210);
  } else {
    commitSink();
  }
}

function wakeBlockFromSilent(blockId) {
  const silent = getSilentBlockIds();
  if (!silent.has(blockId)) return;
  silent.delete(blockId);
  saveSilentBlockIds(silent);
  appState.justWokeBlockId = blockId;
  renderCanvas();
}

function renderSilentDock() {
  const dock = document.getElementById("silentDock");
  if (!dock) return;
  const blocks = appState.serverState?.currentFrame?.blocks || [];
  const silentIds = getSilentBlockIds();
  const silentBlocks = blocks.filter((b) => silentIds.has(b.id));
  const importedCapsules = Array.isArray(appState.serverState?.silentCapsules)
    ? appState.serverState.silentCapsules
    : [];
  if (silentBlocks.length === 0 && importedCapsules.length === 0) {
    dock.classList.add("hidden");
    dock.innerHTML = "";
    return;
  }
  dock.classList.remove("hidden");
  const sunkHtml = silentBlocks
    .map(
      (b) => `
      <button type="button" class="silent-capsule" data-wake-block="${escapeHtml(b.id)}" data-block-kind="${escapeHtml(b.kind || "content")}" title="点击唤醒「${escapeHtml(b.title)}」">
        <span class="silent-capsule-dot"></span>
        <span class="silent-capsule-title">${escapeHtml(b.title)}</span>
      </button>`
    )
    .join("");
  const capHtml = importedCapsules
    .map(
      (c) => `
      <button type="button" class="silent-capsule is-imported" data-capsule-id="${escapeHtml(c.id)}" title="${escapeHtml(c.summary || c.title)}">
        <span class="silent-capsule-dot"></span>
        <span class="silent-capsule-title">${escapeHtml(c.title)}</span>
      </button>`
    )
    .join("");
  dock.innerHTML = `<span class="silent-dock-label">静默层</span>${sunkHtml}${capHtml}`;
  dock.querySelectorAll("[data-wake-block]").forEach((btn) => {
    btn.addEventListener("click", () => wakeBlockFromSilent(btn.dataset.wakeBlock));
  });
  dock.querySelectorAll("[data-capsule-id]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const cap = importedCapsules.find((c) => c.id === btn.dataset.capsuleId);
      if (!cap) return;
      if (cap.tabId) {
        const curBlocks = appState.serverState?.currentFrame?.blocks || [];
        const existingSlice = curBlocks.find(
          (b) => b.kind === "host_app" && b.hostAppSpec?.sliceTab === cap.tabId
        );
        if (existingSlice) {
          const silent = getSilentBlockIds();
          if (silent.has(existingSlice.id)) {
            wakeBlockFromSilent(existingSlice.id);
          } else {
            appState.selectedBlockId = existingSlice.id;
            renderCanvas();
            document
              .querySelector(`.block-card[data-block-id="${CSS.escape(existingSlice.id)}"]`)
              ?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" });
          }
          return;
        }
        const siblingHost = curBlocks.find((b) => b.kind === "host_app");
        const proxyId = cap.proxyId || siblingHost?.hostAppSpec?.proxyId || "";
        const proxyBase = cap.proxyBasePath || (proxyId ? `/proxy/${proxyId}/` : "");
        if (proxyId && proxyBase) {
          const sep = proxyBase.includes("?") ? "&" : "?";
          const sliceUrl = `${proxyBase}${sep}__wb_slice=${encodeURIComponent(cap.tabId)}&__wb_hide_chrome=1`;
          const maxZ = curBlocks.reduce((m, b) => Math.max(m, b.rect?.z || 1), 1);
          await sendUserAction({
            type: "create_block",
            block: {
              title: `${cap.title}（1:1 切片）`,
              kind: "host_app",
              rect: { x: 120, y: 80, w: 780, h: 620, z: maxZ + 1 },
              userLocked: false,
              userModified: true,
              hostAppSpec: {
                proxyId,
                sourceUrl: siblingHost?.hostAppSpec?.sourceUrl || "",
                proxyUrl: sliceUrl,
                sliceTab: cap.tabId,
                tier: "L3_host_app_wrap",
                bridgeMode: "non_invasive_l1",
                version: 1,
                tabs: siblingHost?.hostAppSpec?.tabs || [],
                exposedSignals: siblingHost?.hostAppSpec?.exposedSignals || [],
                nativeExtensions: [],
              },
            },
          });
          return;
        }
        await emitHostSignal("local:hostApp.switchTab", { tab: cap.tabId }, "silent-dock");
      } else {
        await sendUserAction({
          type: "create_block",
          block: {
            title: cap.title,
            kind: "content",
            rect: { x: 80, y: 100, w: 340, h: 170, z: 10 },
            contentSpec: { markdown: `### ${cap.title}\n\n${cap.summary || "从呼吸胶囊唤醒的辅助模块"}` },
          },
        });
      }
    });
  });
}

function loadLlmConfig() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  return {
    mode: "mock",
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-chat",
    apiKey: "",
  };
}

function saveLlmConfig(cfg) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderMarkdownSafe(md) {
  const lines = String(md ?? "").split(/\r?\n/);
  const html = [];
  let inList = false;

  const formatInline = (text) =>
    escapeHtml(text)
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      if (inList) {
        html.push("</ul>");
        inList = false;
      }
      continue;
    }
    if (line.startsWith("### ") || line.startsWith("## ") || line.startsWith("# ")) {
      if (inList) {
        html.push("</ul>");
        inList = false;
      }
      const clean = line.replace(/^#{1,4}\s+/, "");
      html.push(`<h3>${formatInline(clean)}</h3>`);
    } else if (line.startsWith("- ") || line.startsWith("* ")) {
      if (!inList) {
        html.push("<ul>");
        inList = true;
      }
      html.push(`<li>${formatInline(line.slice(2))}</li>`);
    } else {
      if (inList) {
        html.push("</ul>");
        inList = false;
      }
      html.push(`<p>${formatInline(line)}</p>`);
    }
  }
  if (inList) html.push("</ul>");
  return html.join("");
}

async function apiJson(url, options = {}) {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json();
  if (!res.ok) {
    const err = new Error(data.error || `HTTP ${res.status}`);
    err.payload = data;
    err.status = res.status;
    throw err;
  }
  return data;
}

function isUserActivelyTyping() {
  if (appState.simulateTypingOnSignal) return true;
  const active = document.activeElement;
  if (!active) return false;
  return (
    (active.classList.contains("slot-textarea") ||
      active.classList.contains("pr-inline-input") ||
      active.id === "prNumericInput") &&
    active.value.trim().length > 0
  );
}

function safeInlineJson(value) {
  return JSON.stringify(value ?? null).replace(/<\/script/gi, "<\\/script");
}

function broadcastToCodeSlots(envelope) {
  const payload = { source: "wb-host", ...envelope };
  document.querySelectorAll("iframe.code-slot-frame").forEach((iframe) => {
    try {
      iframe.contentWindow?.postMessage(payload, "*");
    } catch {
      // ignore detached iframe
    }
  });
}

function broadcastPoolSync(pool) {
  broadcastToCodeSlots({
    type: "wb-pool-sync",
    pool: pool ?? appState.serverState?.pool ?? {},
  });
}

function broadcastSignalPush(topic, payload, timestamp = new Date().toISOString()) {
  if (!topic) return;
  appState.signalLatest.set(topic, { topic, payload, timestamp });
  broadcastToCodeSlots({
    type: "wb-signal-push",
    topic,
    payload,
    timestamp,
  });
}

function buildCodeSlotSrcdoc(codeSlot, nonce) {
  const html = codeSlot?.html || "";
  const css = codeSlot?.css || "";
  const js = codeSlot?.js || "";
  const initialPoolJson = safeInlineJson(appState.serverState?.pool || {});
  const latestObj = {};
  for (const [k, v] of appState.signalLatest.entries()) {
    latestObj[k] = v;
  }
  const initialSignalsJson = safeInlineJson(latestObj);

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8" />
<link rel="stylesheet" href="/theme-tokens.css" />
<style>
  * { box-sizing: border-box; }
  html { margin: 0; padding: 0; height: 100%; overflow: hidden; }
  body {
    margin: 0;
    padding: 11px 12px;
    height: 100%;
    overflow-y: auto;
    overflow-x: hidden;
    overscroll-behavior: contain;
    background: transparent;
    color: var(--wb-text-primary);
    font-family: var(--wb-font-sans);
    scrollbar-width: thin;
    scrollbar-color: transparent transparent;
  }
  body:hover { scrollbar-color: rgba(148, 163, 184, 0.38) transparent; }
  body::-webkit-scrollbar { width: 5px; height: 5px; }
  body::-webkit-scrollbar-track { background: transparent; }
  body::-webkit-scrollbar-thumb { background: transparent; border-radius: 999px; }
  body:hover::-webkit-scrollbar-thumb { background: rgba(148, 163, 184, 0.36); }
  body::-webkit-scrollbar-thumb:hover { background: rgba(100, 116, 139, 0.56); }
  ${css}
</style>
</head>
<body>
${html}
<script>
  const __WB_NONCE__ = ${safeInlineJson(nonce)};
  let __WB_INITIAL_POOL__ = ${initialPoolJson} || {};
  const __wbSignals = ${initialSignalsJson} || {};
  const __wbSignalSubs = new Map();
  const __wbPendingRpcs = new Map();
  let __wbRpcSeq = 0;

  function __wbCallRpc(type, extra) {
    return new Promise((resolve, reject) => {
      const reqId = "rpc_" + (++__wbRpcSeq) + "_" + Math.random().toString(36).slice(2, 7);
      const timer = setTimeout(() => {
        if (__wbPendingRpcs.has(reqId)) {
          __wbPendingRpcs.delete(reqId);
          reject(new Error("RPC timeout: " + type));
        }
      }, 15000);
      __wbPendingRpcs.set(reqId, { resolve, reject, timer });
      parent.postMessage({ source: "wb-code-slot", nonce: __WB_NONCE__, type, reqId, ...extra }, "*");
    });
  }

  window.addEventListener("message", (event) => {
    const msg = event.data;
    if (!msg || msg.source !== "wb-host") return;
    if (msg.type === "wb-rpc-result" && msg.reqId) {
      const entry = __wbPendingRpcs.get(msg.reqId);
      if (!entry) return;
      __wbPendingRpcs.delete(msg.reqId);
      clearTimeout(entry.timer);
      if (msg.ok) entry.resolve(msg.data);
      else entry.reject(new Error(msg.error || "RPC failed"));
      return;
    }
    if (msg.type === "wb-pool-sync") {
      __WB_INITIAL_POOL__ = msg.pool || {};
      return;
    }
    if (msg.type === "wb-signal-push" && msg.topic) {
      const entry = { topic: msg.topic, payload: msg.payload, timestamp: msg.timestamp };
      __wbSignals[msg.topic] = entry;
      const exact = __wbSignalSubs.get(msg.topic);
      if (exact) exact.forEach((fn) => { try { fn(msg.payload, entry); } catch {} });
      const wild = __wbSignalSubs.get("*");
      if (wild) wild.forEach((fn) => { try { fn(msg.payload, entry); } catch {} });
    }
  });

  window.wb = {
    reactive: {
      submitSlot(slotId, value) {
        parent.postMessage({ source: "wb-code-slot", nonce: __WB_NONCE__, type: "submitSlot", slotId, value }, "*");
        return Promise.resolve();
      },
      reportInteraction(kind, payload) {
        parent.postMessage({ source: "wb-code-slot", nonce: __WB_NONCE__, type: "reportInteraction", kind, payload }, "*");
      }
    },
    signal: {
      emit(topic, payload) {
        __wbSignals[topic] = { topic, payload, timestamp: new Date().toISOString() };
        parent.postMessage({ source: "wb-code-slot", nonce: __WB_NONCE__, type: "signalEmit", topic, payload }, "*");
      },
      subscribe(topic, handler) {
        if (typeof handler !== "function") return () => {};
        const key = String(topic || "*");
        if (!__wbSignalSubs.has(key)) __wbSignalSubs.set(key, new Set());
        __wbSignalSubs.get(key).add(handler);
        return () => __wbSignalSubs.get(key)?.delete(handler);
      },
      getLatest(topic) {
        return __wbSignals[topic] || null;
      }
    },
    pool: {
      query(table, filter, options) {
        return __wbCallRpc("poolQuery", { table, filter, options });
      },
      upsert(table, record, options) {
        return __wbCallRpc("poolUpsert", { table, record, options });
      },
      getSnapshot() {
        try {
          return JSON.parse(JSON.stringify(__WB_INITIAL_POOL__));
        } catch {
          return __WB_INITIAL_POOL__;
        }
      }
    },
    space: {
      getScopeInfo() {
        return __wbCallRpc("spaceGetScopeInfo", {});
      },
      openChild(options) {
        return __wbCallRpc("spaceOpenChild", { options });
      }
    }
  };
  window.addEventListener("error", (ev) => {
    const errText = (ev && ev.message ? ev.message : "Script error") + (ev && ev.lineno ? " (L" + ev.lineno + ")" : "");
    parent.postMessage({ source: "wb-code-slot", nonce: __WB_NONCE__, type: "runtimeError", message: errText }, "*");
  });
  window.addEventListener("unhandledrejection", (ev) => {
    const reason = ev && ev.reason ? (ev.reason.message || String(ev.reason)) : "Unhandled promise rejection";
    parent.postMessage({ source: "wb-code-slot", nonce: __WB_NONCE__, type: "runtimeError", message: reason }, "*");
  });
  try {
    ${js}
  } catch (err) {
    const errMsg = err && err.message ? err.message : String(err);
    parent.postMessage({ source: "wb-code-slot", nonce: __WB_NONCE__, type: "runtimeError", message: errMsg }, "*");
    const pre = document.createElement("pre");
    pre.style.color = "var(--wb-danger)";
    pre.textContent = "code_slot error: " + errMsg;
    document.body.appendChild(pre);
  }
<\/script>
</body>
</html>`;
}

function sendCommandToHostApps(topic, payload = {}) {
  const action = topic.startsWith("local:hostApp.") ? topic.slice("local:hostApp.".length) : topic;
  const frames = document.querySelectorAll("iframe.host-app-frame");
  frames.forEach((frame) => {
    const proxyId = frame.dataset.proxyId;
    if (!proxyId || !frame.contentWindow) return;
    try {
      frame.contentWindow.postMessage(
        { source: "wb-host-cmd", proxyId, action, payload },
        "*"
      );
    } catch {
      // ignore closed frame
    }
  });
}

async function emitHostSignal(topic, payload = {}, source = "host") {
  const topicStr = String(topic || "");
  if (topicStr.startsWith("local:hostApp.")) {
    const res = await apiJson("/api/signal/emit", {
      method: "POST",
      body: JSON.stringify({ topic: topicStr, payload, source }),
    });
    if (res.state) {
      appState.serverState = res.state;
    }
    sendCommandToHostApps(topicStr, payload);
    broadcastSignalPush(topicStr, payload, new Date().toISOString());
    renderAll();
    return res;
  }
  if (topicStr.startsWith("local:practice.")) {
    const res = await apiJson("/api/signal/emit", {
      method: "POST",
      body: JSON.stringify({ topic: topicStr, payload, source }),
    });
    if (res.state) {
      appState.serverState = res.state;
    }
    await syncPracticeFromServerState({ forceQuestionSync: true });
    broadcastPoolSync(res.pool || res.state?.pool);
    broadcastSignalPush(topicStr, payload, new Date().toISOString());
    renderAll();
    return res;
  }
  broadcastSignalPush(topicStr, payload, new Date().toISOString());
  await handleIncomingSignal(topicStr, payload, { userDriven: source === "practice-room" });
  return { handled: true, deterministic: false };
}

window.addEventListener("message", async (event) => {
  const hostMsg = event.data;
  if (hostMsg && hostMsg.source === "wb-host-app" && hostMsg.proxyId) {
    const blocks = appState.serverState?.currentFrame?.blocks || [];
    const hostBlk = blocks.find((b) => b.kind === "host_app" && b.hostAppSpec?.proxyId === hostMsg.proxyId);
    const activeSpaceId = appState.serverState?.activeMissionId;
    if (!activeSpaceId || !hostBlk) return;
    if (hostMsg.type === "stateSnapshot" || hostMsg.type === "tabChanged") {
      try {
        await apiJson(`/api/spaces/${encodeURIComponent(activeSpaceId)}/pool/upsert`, {
          method: "POST",
          body: JSON.stringify({
            table: "host_app_state",
            record: {
              ...(hostMsg.snapshot || {}),
              ...(hostMsg.tab ? { activeTab: hostMsg.tab } : {}),
              sourceProxyId: hostMsg.proxyId,
            },
            options: { asObject: true, entityKind: "domain_entity" },
          }),
        });
      } catch {
        // ignore background observation failures
      }
    } else if (hostMsg.type === "apiObserved" && hostMsg.path) {
      if (hostMsg.isMutation) {
        // Cross-slice 0-LLM live sync: notify sibling host_app slices sharing the same proxyId
        const siblingFrames = document.querySelectorAll("iframe.host-app-frame");
        siblingFrames.forEach((frame) => {
          if (frame.dataset.proxyId !== hostMsg.proxyId) return;
          if (frame.contentWindow === event.source) return;
          try {
            frame.contentWindow?.postMessage(
              { source: "wb-host-cmd", proxyId: hostMsg.proxyId, action: "refreshActiveView", payload: { path: hostMsg.path } },
              "*"
            );
          } catch {
            // ignore closed frame
          }
        });
      }
      const slug = String(hostMsg.path).replace(/^\/api\//, "").replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_|_$/g, "");
      if (slug && hostMsg.data && typeof hostMsg.data === "object" && !Array.isArray(hostMsg.data)) {
        try {
          await apiJson(`/api/spaces/${encodeURIComponent(activeSpaceId)}/pool/upsert`, {
            method: "POST",
            body: JSON.stringify({
              table: `imported_${slug}`,
              record: hostMsg.data.items ? { itemsCount: hostMsg.data.items.length } : hostMsg.data,
              options: { asObject: true, entityKind: "domain_entity" },
            }),
          });
        } catch {
          // ignore
        }
      }
    }
    return;
  }

  const msg = event.data;
  if (!msg || msg.source !== "wb-code-slot" || !msg.nonce) return;
  const meta = appState.codeSlotNonces.get(msg.nonce);
  if (!meta) return;

  const replyRpc = (ok, data, error) => {
    try {
      event.source?.postMessage(
        { source: "wb-host", type: "wb-rpc-result", reqId: msg.reqId, ok, data, error },
        "*"
      );
    } catch {
      // ignore closed source
    }
  };

  if (msg.type === "runtimeError") {
    appState.blockRuntimeErrors.set(meta.blockId, String(msg.message || "code_slot runtime error"));
    if (appState.blockChat.open && appState.blockChat.blockId === meta.blockId) {
      renderBlockChatPopover();
    }
    return;
  }

  if (msg.type === "reportInteraction") {
    await triggerTurn({
      kind: "interaction",
      interactionKind: msg.kind,
      blockId: meta.blockId,
      value: `局部 code_slot(${meta.blockId}) 交互 [${msg.kind}]: ${JSON.stringify(msg.payload)}`,
      payload: msg.payload,
    });
  } else if (msg.type === "submitSlot") {
    await triggerTurn({
      kind: "input_slot",
      slotId: msg.slotId || meta.blockId,
      value: msg.value,
    });
  } else if (msg.type === "signalEmit") {
    const t = String(msg.topic || "");
    if (t.startsWith("local:practice.") || t.startsWith("local:hostApp.")) {
      await emitHostSignal(t, msg.payload || {}, meta.blockId);
    } else {
      broadcastSignalPush(t, msg.payload);
      await handleIncomingSignal(t, msg.payload);
    }
  } else if (msg.type === "spaceGetScopeInfo") {
    const sc = appState.serverState?.spaceContext || null;
    replyRpc(true, sc);
  } else if (msg.type === "spaceOpenChild") {
    try {
      const activeId = appState.serverState?.activeMissionId;
      const res = await apiJson(`/api/spaces/${encodeURIComponent(activeId)}/children`, {
        method: "POST",
        body: JSON.stringify(msg.options || {}),
      });
      if (res.state) appState.serverState = res.state;
      renderAll();
      replyRpc(true, { spaceId: res.childSpace.id, parentSpaceId: res.childSpace.parentSpaceId });
    } catch (err) {
      replyRpc(false, null, err.message);
    }
  } else if (msg.type === "poolQuery") {
    try {
      const reqPayload = { table: msg.table, filter: msg.filter };
      if (msg.options && typeof msg.options === "object") {
        reqPayload.spaceId = appState.serverState?.activeMissionId;
        reqPayload.options = msg.options;
      }
      const res = await apiJson("/api/pool/query", {
        method: "POST",
        body: JSON.stringify(reqPayload),
      });
      replyRpc(true, res);
    } catch (err) {
      replyRpc(false, null, err.message);
    }
  } else if (msg.type === "poolUpsert") {
    try {
      const reqPayload = { table: msg.table, record: msg.record };
      if (msg.options && typeof msg.options === "object") {
        reqPayload.spaceId = appState.serverState?.activeMissionId;
        reqPayload.options = msg.options;
      }
      const res = await apiJson("/api/pool/upsert", {
        method: "POST",
        body: JSON.stringify(reqPayload),
      });
      if (res.state) {
        appState.serverState = res.state;
      }
      await syncPracticeFromServerState({ forceQuestionSync: true });
      broadcastPoolSync(res.pool || res.state?.pool);
      renderAll();
      replyRpc(true, res);
    } catch (err) {
      replyRpc(false, null, err.message);
    }
  }
});

async function refreshState() {
  appState.serverState = await apiJson("/api/state");
  if (!appState.practice.loaded) {
    await fetchPracticeQuestions({ syncActive: false });
  }
  await syncPracticeFromServerState({ forceQuestionSync: false });
  broadcastPoolSync(appState.serverState?.pool);
  renderAll();
}

async function triggerTurn(
  triggerEvent,
  { isAutoSignal = false, isUserDrivenSignal = false, forceHostileTest = false } = {}
) {
  if (appState.busy) return;
  appState.busy = true;
  appState.circuitMessage = "";
  renderFloatingBar();

  try {
    const llmConfig = loadLlmConfig();
    const res = await apiJson("/api/turn", {
      method: "POST",
      body: JSON.stringify({
        triggerEvent,
        isAutoSignal,
        isUserDrivenSignal,
        forceHostileTest,
        llmConfig,
      }),
    });

    const prevIds =
      triggerEvent?.kind === "draw_region"
        ? new Set((appState.serverState?.currentFrame?.blocks || []).map((b) => b.id))
        : null;
    appState.serverState = res.state;
    if (prevIds) {
      const added = (appState.serverState?.currentFrame?.blocks || []).find((b) => !prevIds.has(b.id));
      if (added) {
        showRefineToast(added.id, added.title);
      }
    }
    if (res.guardResult && res.guardResult.rejectedReasons?.length > 0) {
      appState.lastGuardReport = res.guardResult.rejectedReasons;
    } else if (forceHostileTest) {
      appState.lastGuardReport = [];
    } else {
      appState.lastGuardReport = null;
    }

    if (triggerEvent?.slotId) {
      delete appState.drafts[triggerEvent.slotId];
    }
    await syncPracticeFromServerState({ forceQuestionSync: false });
    broadcastPoolSync(appState.serverState?.pool);
  } catch (err) {
    if (err.payload?.circuitBroken) {
      appState.circuitMessage = err.message;
      appState.serverState = err.payload.state;
    } else {
      alert(`执行失败: ${err.message}`);
    }
  } finally {
    appState.busy = false;
    renderAll();
  }
}

async function handleIncomingSignal(topic, payload, { userDriven = false } = {}) {
  const mission = appState.serverState?.mission;
  const frame = appState.serverState?.currentFrame;
  if (!mission || !frame) return;

  // When practice room emits a pool signal but no unlocked companion exists yet, stay silent (do not spawn new windows)
  if (userDriven) {
    const hasUnlockedCompanion = (frame.blocks || []).some(
      (b) => !b.userLocked && b.kind !== "practice_room"
    );
    if (!hasUnlockedCompanion) return;
  }

  const triggerCfg = (mission.missionContract.signalTriggers || []).find((t) => t.topic === topic);
  const policy = triggerCfg?.policy || "suggest";

  if (policy === "manual") {
    await apiJson("/api/pool/add", {
      method: "POST",
      body: JSON.stringify({
        table: "notes",
        record: { signal: topic, payload, note: "manual策略仅入池不自动重排" },
      }),
    });
    await refreshState();
    return;
  }

  if (policy === "suggest") {
    appState.pendingSuggestSignal = { kind: "signal", topic, payload, userDriven };
    renderBanners();
    return;
  }

  if (isUserActivelyTyping()) {
    appState.pendingBufferedSignal = { kind: "signal", topic, payload, userDriven };
    renderBanners();
    return;
  }

  // Mark unlocked companion blocks as syncing in-place
  for (const blk of frame.blocks || []) {
    if (!blk.userLocked && blk.kind !== "practice_room") {
      document
        .querySelector(`.block-card[data-block-id="${CSS.escape(blk.id)}"]`)
        ?.classList.add("syncing");
    }
  }

  await triggerTurn(
    { kind: "signal", topic, payload },
    { isAutoSignal: true, isUserDrivenSignal: userDriven }
  );
}

async function sendUserAction(action) {
  appState.serverState = await apiJson("/api/user-action", {
    method: "POST",
    body: JSON.stringify(action),
  });
  await syncPracticeFromServerState({ forceQuestionSync: false });
  broadcastPoolSync(appState.serverState?.pool);
  renderAll();
}

/* ---------------- Replicated English Test Practice Room ---------------- */

function shuffleList(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function formatTimer(sec) {
  const safe = Math.max(0, Number(sec) || 0);
  const m = String(Math.floor(safe / 60)).padStart(2, "0");
  const s = String(safe % 60).padStart(2, "0");
  return `⏱ ${m}:${s}`;
}

function updatePracticeTimerDom() {
  const pr = appState.practice;
  const timerEl = document.getElementById("prTimerBadge");
  if (timerEl) {
    timerEl.textContent = formatTimer(pr.timerSec);
    timerEl.classList.toggle("paused", Boolean(pr.paused));
  }
  const pauseBtn = document.getElementById("prPauseBtn");
  if (pauseBtn) {
    pauseBtn.textContent = pr.paused ? "▶ 继续" : "⏸ 暂停";
  }
}

function syncTimerLoop() {
  const pr = appState.practice;
  const serverTimer = appState.serverState?.pool?.practice_timer;
  if (pr.paused || !serverTimer) {
    if (pr.timerHandle) {
      clearInterval(pr.timerHandle);
      pr.timerHandle = null;
    }
    return;
  }
  if (pr.timerHandle) return;
  pr.timerHandle = setInterval(async () => {
    if (appState.practice.paused) {
      syncTimerLoop();
      return;
    }
    if (!document.getElementById("prTimerBadge")) return;
    const sentResetAt = appState.practice.resetAt;
    try {
      const res = await apiJson("/api/practice/timer", {
        method: "POST",
        body: JSON.stringify({
          action: "tick",
          baseResetAt: sentResetAt,
        }),
      });
      if (res.ignored || appState.practice.resetAt !== sentResetAt) {
        return;
      }
      if (res.practice_timer) {
        appState.practice.timerSec = Number(res.practice_timer.elapsedSec || 0);
        appState.practice.paused = Boolean(res.practice_timer.paused);
        appState.practice.resetAt = res.practice_timer.resetAt || appState.practice.resetAt;
      }
      if (res.state) {
        appState.serverState = res.state;
        broadcastPoolSync(res.state.pool);
      }
      updatePracticeTimerDom();
      if (appState.practice.paused) {
        syncTimerLoop();
      }
    } catch {
      // ignore transient network errors on background tick
    }
  }, 1000);
}

function initPracticeDraftForCurrent() {
  const q = appState.practice.questions[appState.practice.index];
  appState.practice.feedback = null;
  appState.practice.activeQuestionId = q ? q.id : null;
  if (!q) {
    appState.practice.draft = null;
    return;
  }
  if (q.type === "multi_choice" || q.type === "build_sentence") {
    appState.practice.draft = [];
  } else if (q.type === "complete_words" || q.type === "fill_blank") {
    appState.practice.draft = (q.blanks || []).map(() => "");
  } else {
    appState.practice.draft = null;
  }
}

function getActivePracticeSpecFromState() {
  const blocks = appState.serverState?.currentFrame?.blocks || [];
  const prBlk = blocks.find((b) => b.kind === "practice_room");
  return prBlk?.practiceSpec || null;
}

function renderPracticeExtensions(container, practiceSpec) {
  const extWrap = container?.querySelector(".pr-native-extensions");
  if (!extWrap) return;
  const exts = Array.isArray(practiceSpec?.nativeExtensions) ? practiceSpec.nativeExtensions : [];
  const nextSig = JSON.stringify(exts);
  if (extWrap.dataset.extSig === nextSig) return;
  extWrap.dataset.extSig = nextSig;

  if (exts.length === 0) {
    extWrap.innerHTML = "";
    return;
  }

  extWrap.innerHTML = exts
    .map(
      (ext, idx) => `
      <button type="button" class="pr-ext-chip" data-ext-idx="${idx}" title="${escapeHtml(ext.description || ext.label || "")}">
        <span>✨ ${escapeHtml(ext.label || ext.capabilityId || "扩展能力")}</span>
      </button>`
    )
    .join("");

  extWrap.querySelectorAll(".pr-ext-chip").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const item = exts[Number(btn.dataset.extIdx)];
      if (!item) return;
      if (item.signalTopic) {
        await emitHostSignal(item.signalTopic, { capabilityId: item.capabilityId }, "practice-room");
      }
    });
  });
}

async function syncPracticeFromServerState({ forceQuestionSync = false } = {}) {
  const pr = appState.practice;
  const timer = appState.serverState?.pool?.practice_timer;
  if (timer) {
    pr.timerSec = Number(timer.elapsedSec || 0);
    pr.paused = Boolean(timer.paused);
    pr.resetAt = timer.resetAt || null;
    updatePracticeTimerDom();
    syncTimerLoop();
  }

  const activeQ = appState.serverState?.pool?.practice_context?.activeQuestion;
  if (activeQ?.id && pr.loaded) {
    if (activeQ.id !== pr.activeQuestionId) {
      let idx = pr.questions.findIndex((q) => q.id === activeQ.id);
      if (idx === -1 && forceQuestionSync) {
        pr.exam = "ALL";
        pr.type = "ALL";
        pr.wrongOnly = false;
        await fetchPracticeQuestions({ syncActive: false });
        idx = pr.questions.findIndex((q) => q.id === activeQ.id);
      }
      if (idx >= 0 && (forceQuestionSync || !isUserActivelyTyping())) {
        pr.index = idx;
        initPracticeDraftForCurrent();
        const hostEl = document.querySelector(".pr-host");
        if (hostEl) {
          renderPracticeRoomInner(hostEl, getActivePracticeSpecFromState());
        }
      }
    }
  }
}

function reconcilePracticeRoom(card, blk) {
  const hostEl = card.querySelector(".pr-host");
  if (!hostEl) return;
  const timer = appState.serverState?.pool?.practice_timer;
  if (timer) {
    appState.practice.timerSec = Number(timer.elapsedSec || 0);
    appState.practice.paused = Boolean(timer.paused);
    appState.practice.resetAt = timer.resetAt || null;
  }
  updatePracticeTimerDom();
  syncTimerLoop();
  renderPracticeExtensions(hostEl, blk?.practiceSpec || null);

  const activeQ = appState.serverState?.pool?.practice_context?.activeQuestion;
  if (activeQ?.id && appState.practice.loaded && activeQ.id !== appState.practice.activeQuestionId) {
    const idx = appState.practice.questions.findIndex((q) => q.id === activeQ.id);
    if (idx >= 0 && !isUserActivelyTyping()) {
      appState.practice.index = idx;
      initPracticeDraftForCurrent();
      renderPracticeRoomInner(hostEl, blk?.practiceSpec || null);
    }
  }
}

async function syncActivePracticeQuestion(triggerSignal = true) {
  const q = appState.practice.questions[appState.practice.index];
  if (!q) return;
  const res = await apiJson("/api/practice/active", {
    method: "POST",
    body: JSON.stringify({ questionId: q.id }),
  });
  appState.serverState = res.state;
  await syncPracticeFromServerState({ forceQuestionSync: false });
  broadcastPoolSync(res.state?.pool);
  if (triggerSignal) {
    await handleIncomingSignal("local:questionChanged", { questionId: q.id, exam: q.exam }, { userDriven: true });
  }
}

async function fetchPracticeQuestions({ syncActive = true } = {}) {
  const pr = appState.practice;
  const data = await apiJson(
    `/api/practice/questions?exam=${encodeURIComponent(pr.exam)}&type=${encodeURIComponent(pr.type)}&wrongOnly=${pr.wrongOnly}`
  );
  pr.questions = pr.shuffle ? shuffleList(data.items) : data.items;
  pr.index = 0;
  pr.loaded = true;
  const activeId = appState.serverState?.pool?.practice_context?.activeQuestion?.id;
  if (!syncActive && activeId) {
    const matched = pr.questions.findIndex((q) => q.id === activeId);
    if (matched >= 0) pr.index = matched;
  }
  initPracticeDraftForCurrent();
  if (syncActive && pr.questions[0]) {
    await syncActivePracticeQuestion(false);
  }
}

function renderPracticeRoomInner(container, practiceSpec = getActivePracticeSpecFromState()) {
  if (!container) return;
  const pr = appState.practice;
  const q = pr.questions[pr.index];

  const typeLabels = {
    ALL: "全部题型",
    single_choice: "单选题 (TC/阅读/Quant)",
    multi_choice: "多选题 (GRE六选二)",
    numeric: "数值填空 (Quant)",
    complete_words: "单词拼写 (TOEFL 2026)",
    build_sentence: "句子构建 (TOEFL 2026)",
    read_select: "真假词 (DET)",
    fill_blank: "拼写补全 (DET)",
  };

  let bodyHtml = '<div class="muted" style="padding:20px 0;">当前筛选条件下暂无题目。</div>';

  if (q) {
    let interactiveHtml = "";
    if (q.type === "single_choice" || q.type === "multi_choice") {
      const isMulti = q.type === "multi_choice";
      const selectedSet = new Set(isMulti ? pr.draft || [] : pr.draft ? [pr.draft] : []);
      interactiveHtml = `
        ${isMulti ? '<div class="muted" style="font-size:12px;">请选择 <strong>2</strong> 个等价选项：</div>' : ""}
        <div class="pr-options">
          ${(q.options || [])
            .map(
              (opt) => `
            <button type="button" class="pr-opt ${selectedSet.has(opt.key) ? "selected" : ""}" data-opt-key="${escapeHtml(opt.key)}">
              <strong>${escapeHtml(opt.key)}.</strong>
              <span>${escapeHtml(opt.text)}</span>
            </button>`
            )
            .join("")}
        </div>`;
    } else if (q.type === "numeric") {
      interactiveHtml = `<input id="prNumericInput" type="text" style="max-width:240px" placeholder="输入整数、小数或分数（如 3/4）" value="${escapeHtml(pr.draft || "")}" />`;
    } else if (q.type === "complete_words" || q.type === "fill_blank") {
      const parts = escapeHtml(q.passage || "").replace(/\[(\d+)\]/g, (_m, idxStr) => {
        const idx = Number(idxStr);
        const blank = (q.blanks || [])[idx] || { prefix: "" };
        const val = escapeHtml((pr.draft || [])[idx] || "");
        return `<span class="pr-inline-wrap" title="${escapeHtml(blank.hint || "")}"><span class="pr-inline-prefix">${escapeHtml(blank.prefix)}</span><input class="pr-inline-input" data-blank-idx="${idx}" value="${val}" autocomplete="off" spellcheck="false" placeholder="..." /></span>`;
      });
      interactiveHtml = `<div class="pr-passage">${parts}</div>`;
    } else if (q.type === "build_sentence") {
      const selectedIdxs = pr.draft || [];
      const selectedTokens = selectedIdxs.map((idx) => (q.tokens || [])[idx]);
      interactiveHtml = `
        <div class="muted" style="font-size:11.5px;">点击下方词块组句（点击上方词块退回）：</div>
        <div class="pr-dropzone">
          ${
            selectedTokens.length === 0
              ? '<span class="muted" style="font-size:12px;">点击词块填入此处...</span>'
              : selectedTokens
                  .map((txt, pos) => `<button type="button" class="pr-token" data-remove-pos="${pos}">${escapeHtml(txt)}</button>`)
                  .join("")
          }
        </div>
        <div class="pr-token-pool">
          ${(q.tokens || [])
            .map((tok, idx) => {
              const used = selectedIdxs.includes(idx);
              return `<button type="button" class="pr-token ${used ? "used" : ""}" data-add-idx="${idx}" ${used ? "disabled" : ""}>${escapeHtml(tok)}</button>`;
            })
            .join("")}
        </div>`;
    } else if (q.type === "read_select") {
      interactiveHtml = `
        <div class="pr-rs-word">${escapeHtml(q.word || "")}</div>
        <div class="row-flex" style="justify-content:center">
          <button type="button" class="btn ${pr.draft === true ? "btn-primary" : ""}" data-rs-val="true">✅ 真实单词 (Yes)</button>
          <button type="button" class="btn ${pr.draft === false ? "btn-primary" : ""}" data-rs-val="false">❌ 伪词 (No)</button>
        </div>`;
    }

    const fbHtml = pr.feedback
      ? `<div class="pr-feedback ${pr.feedback.isCorrect ? "ok" : "bad"}">
          <div><strong>${pr.feedback.isCorrect ? "✅ 回答正确" : "❌ 回答有误"}</strong> ｜ 你的作答：<code>${escapeHtml(pr.feedback.userSummary)}</code> ｜ 答案：<code>${escapeHtml(pr.feedback.correctSummary)}</code></div>
          <div style="margin-top:5px;">${escapeHtml(pr.feedback.explanation || "")}</div>
        </div>`
      : "";

    bodyHtml = `
      <div class="pr-meta">
        <div class="row-flex">
          <span class="pr-badge pr-badge-${escapeHtml(q.exam)}">${escapeHtml(q.exam)}</span>
          <span class="pr-badge pr-badge-neutral">${escapeHtml(q.section || q.type)}</span>
        </div>
        <span class="muted small" style="font-size:12px;">第 ${pr.index + 1} / ${pr.questions.length} 题</span>
      </div>
      <div class="pr-prompt">${escapeHtml(q.prompt)}</div>
      ${interactiveHtml}
      ${fbHtml}
      <div class="pr-native-extensions"></div>
      <div class="pr-footer">
        <div class="row-flex">
          <button id="prPrevBtn" class="pr-btn pr-btn-secondary pr-btn-sm" type="button" ${pr.index === 0 ? "disabled" : ""}>← 上一题</button>
          <button id="prNextBtn" class="pr-btn pr-btn-secondary pr-btn-sm" type="button" ${pr.index >= pr.questions.length - 1 ? "disabled" : ""}>下一题 →</button>
        </div>
        <div class="row-flex">
          <button id="prAddErrBtn" class="pr-btn pr-btn-secondary pr-btn-sm" type="button">加入错题</button>
          <button id="prSubmitBtn" class="pr-btn pr-btn-primary" type="button">提交判分</button>
        </div>
      </div>`;
  }

  container.innerHTML = `
    <div class="pr-wrap">
      <header class="pr-panel-header">
        <div>
          <h1>仿真习题练习室</h1>
          <p class="pr-subtitle">覆盖 GRE（TC/六选二/Quant）、TOEFL 2026（Complete the Words/Build a Sentence/阅读）与 DET（真假词/完形/互动阅读）</p>
        </div>
      </header>
      <div class="pr-toolbar">
        <div class="pr-filters">
          <label class="pr-filter-label">考试：
            <select id="prExamSel">
              ${["ALL", "GRE", "TOEFL", "DET"]
                .map((ex) => `<option value="${ex}" ${pr.exam === ex ? "selected" : ""}>${ex === "ALL" ? "全部" : ex}</option>`)
                .join("")}
            </select>
          </label>
          <label class="pr-filter-label">题型：
            <select id="prTypeSel">
              ${Object.entries(typeLabels)
                .map(([k, label]) => `<option value="${k}" ${pr.type === k ? "selected" : ""}>${label}</option>`)
                .join("")}
            </select>
          </label>
          <label class="pr-check"><input id="prWrongChk" type="checkbox" ${pr.wrongOnly ? "checked" : ""} /> 仅刷错题本关联题</label>
          <label class="pr-check"><input id="prShuffleChk" type="checkbox" ${pr.shuffle ? "checked" : ""} /> 随机打乱题序</label>
          <button id="prReshuffleBtn" class="pr-btn pr-btn-secondary pr-btn-sm" type="button">🔀 重新洗牌</button>
        </div>
        <div class="pr-timer-group">
          <label class="pr-check"><input id="prAutoLogChk" type="checkbox" ${pr.autoLog !== false ? "checked" : ""} /> 答错自动收入错题本</label>
          <span id="prTimerBadge" class="pr-timer ${pr.paused ? "paused" : ""}">${formatTimer(pr.timerSec)}</span>
          <button id="prPauseBtn" class="pr-btn pr-btn-secondary pr-btn-sm" type="button" title="暂停/继续共享计时器">${pr.paused ? "▶ 继续" : "⏸ 暂停"}</button>
          <button id="prResetTimerBtn" class="pr-btn pr-btn-secondary pr-btn-sm" type="button" title="重置共享计时器">↺ 归零</button>
        </div>
      </div>
      <div class="pr-stage-card">
        ${bodyHtml}
      </div>
    </div>
  `;

  renderPracticeExtensions(container, practiceSpec);

  container.querySelector("#prPauseBtn")?.addEventListener("click", async () => {
    await emitHostSignal("local:practice.togglePause", {}, "practice-room");
  });
  container.querySelector("#prResetTimerBtn")?.addEventListener("click", async () => {
    await emitHostSignal("local:practice.resetTimer", {}, "practice-room");
  });

  // Wire toolbar
  container.querySelector("#prExamSel")?.addEventListener("change", async (e) => {
    pr.exam = e.target.value;
    await fetchPracticeQuestions();
    renderPracticeRoomInner(container);
  });
  container.querySelector("#prTypeSel")?.addEventListener("change", async (e) => {
    pr.type = e.target.value;
    await fetchPracticeQuestions();
    renderPracticeRoomInner(container);
  });
  container.querySelector("#prWrongChk")?.addEventListener("change", async (e) => {
    pr.wrongOnly = e.target.checked;
    await fetchPracticeQuestions();
    renderPracticeRoomInner(container);
  });
  container.querySelector("#prShuffleChk")?.addEventListener("change", async (e) => {
    pr.shuffle = e.target.checked;
    await fetchPracticeQuestions();
    renderPracticeRoomInner(container);
  });
  container.querySelector("#prAutoLogChk")?.addEventListener("change", (e) => {
    pr.autoLog = e.target.checked;
  });
  container.querySelector("#prReshuffleBtn")?.addEventListener("click", async () => {
    pr.questions = shuffleList(pr.questions);
    pr.index = 0;
    initPracticeDraftForCurrent();
    await syncActivePracticeQuestion(false);
    renderPracticeRoomInner(container);
  });

  if (!q) return;

  container.querySelectorAll("[data-opt-key]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.optKey;
      if (q.type === "multi_choice") {
        const cur = pr.draft || [];
        pr.draft = cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key];
      } else {
        pr.draft = key;
      }
      renderPracticeRoomInner(container);
    });
  });

  container.querySelector("#prNumericInput")?.addEventListener("input", (e) => {
    pr.draft = e.target.value;
  });

  container.querySelectorAll("[data-blank-idx]").forEach((inp) => {
    inp.addEventListener("input", (e) => {
      const idx = Number(e.target.dataset.blankIdx);
      pr.draft[idx] = e.target.value;
    });
  });

  container.querySelectorAll("[data-add-idx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      pr.draft = [...(pr.draft || []), Number(btn.dataset.addIdx)];
      renderPracticeRoomInner(container);
    });
  });

  container.querySelectorAll("[data-remove-pos]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const pos = Number(btn.dataset.removePos);
      pr.draft = (pr.draft || []).filter((_, i) => i !== pos);
      renderPracticeRoomInner(container);
    });
  });

  container.querySelectorAll("[data-rs-val]").forEach((btn) => {
    btn.addEventListener("click", () => {
      pr.draft = btn.dataset.rsVal === "true";
      renderPracticeRoomInner(container);
    });
  });

  container.querySelector("#prPrevBtn")?.addEventListener("click", async () => {
    if (pr.index > 0) {
      await emitHostSignal(
        "local:practice.prevQuestion",
        { exam: pr.exam, type: pr.type, wrongOnly: pr.wrongOnly },
        "practice-room"
      );
      const nextQ = pr.questions[pr.index];
      if (nextQ) {
        await handleIncomingSignal("local:questionChanged", { questionId: nextQ.id, exam: nextQ.exam }, { userDriven: true });
      }
    }
  });

  container.querySelector("#prNextBtn")?.addEventListener("click", async () => {
    if (pr.index < pr.questions.length - 1) {
      await emitHostSignal(
        "local:practice.nextQuestion",
        { exam: pr.exam, type: pr.type, wrongOnly: pr.wrongOnly },
        "practice-room"
      );
      const nextQ = pr.questions[pr.index];
      if (nextQ) {
        await handleIncomingSignal("local:questionChanged", { questionId: nextQ.id, exam: nextQ.exam }, { userDriven: true });
      }
    }
  });

  container.querySelector("#prAddErrBtn")?.addEventListener("click", async () => {
    const res = await apiJson("/api/practice/error", {
      method: "POST",
      body: JSON.stringify({
        exam: q.exam,
        questionId: q.id,
        questionType: q.section || q.type,
        prompt: q.word ? `${q.prompt} (${q.word})` : q.prompt,
        userAnswer: Array.isArray(pr.draft) ? pr.draft.join(" ") : String(pr.draft ?? ""),
        correctAnswer: Array.isArray(q.answer) ? q.answer.join(", ") : String(q.answer),
        tags: q.tags && q.tags.length ? [q.tags[0]] : ["重点巩固"],
        note: q.explanation || "",
      }),
    });
    appState.serverState = res.state;
    broadcastPoolSync(res.state?.pool);
    renderDrawer();
  });

  container.querySelector("#prSubmitBtn")?.addEventListener("click", async () => {
    let userAnswer = pr.draft;
    if (q.type === "build_sentence") {
      userAnswer = (pr.draft || []).map((idx) => (q.tokens || [])[idx]).join(" ");
    }
    const res = await apiJson("/api/practice/submit", {
      method: "POST",
      body: JSON.stringify({
        questionId: q.id,
        userAnswer,
        durationSec: pr.timerSec,
        autoLogError: pr.autoLog !== false,
      }),
    });
    pr.feedback = res;
    appState.serverState = res.state;
    await syncPracticeFromServerState({ forceQuestionSync: false });
    broadcastPoolSync(res.state?.pool);
    renderPracticeRoomInner(container);
    renderDrawer();
    await handleIncomingSignal(
      "local:answerSubmitted",
      {
        questionId: q.id,
        exam: q.exam,
        isCorrect: res.isCorrect,
      },
      { userDriven: true }
    );
  });
}

/* ---------------- Inline Draw & Canvas Rendering ---------------- */

function hideInlineDraft() {
  appState.pendingDrawRect = null;
  appState.negotiation = null;
  const card = document.getElementById("inlineDraftCard");
  card.classList.add("hidden");
  card.classList.remove("negotiating");
  document.getElementById("draftComposeView")?.classList.remove("hidden");
  document.getElementById("negotiateView")?.classList.add("hidden");
  const ta = document.getElementById("inlineDraftInput");
  ta.disabled = false;
  ta.value = "";
  document.getElementById("draftSubmitBtn").disabled = false;
  document.getElementById("draftSubmitBtn").textContent = "生成 ↵";
}

function showInlineDraft(rect) {
  appState.pendingDrawRect = rect;
  appState.negotiation = null;
  const card = document.getElementById("inlineDraftCard");
  card.style.left = `${rect.x}px`;
  card.style.top = `${rect.y}px`;
  card.style.width = `${rect.w}px`;
  card.style.height = `${rect.h}px`;
  card.classList.remove("negotiating");

  document.getElementById("draftComposeView")?.classList.remove("hidden");
  document.getElementById("negotiateView")?.classList.add("hidden");

  const ta = document.getElementById("inlineDraftInput");
  ta.value = "";
  ta.disabled = false;
  document.getElementById("draftSubmitBtn").disabled = false;
  document.getElementById("draftSubmitBtn").textContent = "生成 ↵";

  card.classList.remove("hidden");
  ta.focus();
}

async function commitNegotiation(chosenTier) {
  const neg = appState.negotiation;
  if (!neg || neg.busy) return;
  neg.busy = true;
  neg.selectedTier = chosenTier;
  neg.lockNotice = "";
  renderNegotiateView();

  try {
    const res = await apiJson("/api/negotiate/commit", {
      method: "POST",
      body: JSON.stringify({
        sessionId: neg.sessionId,
        chosenTier,
        llmConfig: loadLlmConfig(),
      }),
    });
    if (res.state) {
      appState.serverState = res.state;
    }
    const createdChildId = res.childBlock?.id || null;
    const createdChildTitle = res.childBlock?.title || "";
    hideInlineDraft();
    await syncPracticeFromServerState({ forceQuestionSync: false });
    broadcastPoolSync(appState.serverState?.pool);
    renderAll();
    if (createdChildId) {
      showRefineToast(createdChildId, createdChildTitle);
    }
  } catch (err) {
    neg.busy = false;
    if (err.status === 423 || err.payload?.lockBlocked) {
      neg.targetLocked = true;
      neg.lockNotice = err.message || "主窗口处于 🔒 锁定状态，物理禁止 L3 升级，请先解锁主窗口或改选 L1/L2。";
      neg.options = (neg.options || []).map((opt) =>
        opt.tier === "L3" ? { ...opt, allowed: false, requiresUnlock: true, blockedReason: neg.lockNotice } : opt
      );
    } else {
      neg.lockNotice = err.message || "提交失败";
    }
    renderNegotiateView();
  }
}

async function sendNegotiationFollowup() {
  const neg = appState.negotiation;
  const input = document.getElementById("negotiateFollowupInput");
  if (!neg || neg.busy || !input) return;
  const message = input.value.trim();
  if (!message) return;

  neg.busy = true;
  neg.lockNotice = "";
  renderNegotiateView();

  try {
    const res = await apiJson("/api/negotiate", {
      method: "POST",
      body: JSON.stringify({
        sessionId: neg.sessionId,
        rect: neg.rect,
        message,
        llmConfig: loadLlmConfig(),
      }),
    });
    input.value = "";
    if (res.status === "ready_direct" || !res.needsNegotiation) {
      const rect = neg.rect;
      hideInlineDraft();
      await triggerTurn({ kind: "draw_region", rect, value: message });
      return;
    }
    appState.negotiation = {
      ...neg,
      ...res,
      busy: false,
      lockNotice: "",
    };
    renderNegotiateView();
  } catch (err) {
    neg.busy = false;
    neg.lockNotice = err.message || "追问失败";
    renderNegotiateView();
  }
}

function renderNegotiateView() {
  const neg = appState.negotiation;
  if (!neg) return;

  const card = document.getElementById("inlineDraftCard");
  card.classList.remove("hidden");
  card.classList.add("negotiating");
  document.getElementById("draftComposeView")?.classList.add("hidden");
  document.getElementById("negotiateView")?.classList.remove("hidden");

  const badge = document.getElementById("negTargetBadge");
  const targetLabel = neg.targetBlockId || "主窗口";
  badge.className = `pill ${neg.targetLocked ? "warn" : "ok"}`;
  badge.textContent = `${targetLabel} · ${neg.targetLocked ? "🔒 已锁定" : "🔓 已解锁"}`;

  const reasonEl = document.getElementById("negotiateReason");
  reasonEl.textContent = neg.complexityReason || "涉及跨窗口联动或能力边界，请确认实施层级：";

  const threadEl = document.getElementById("negotiateThread");
  threadEl.innerHTML = (neg.messages || [])
    .map(
      (m) =>
        `<div class="neg-msg ${m.role === "user" ? "user" : "assistant"}">${escapeHtml(m.content || "")}</div>`
    )
    .join("");
  threadEl.scrollTop = threadEl.scrollHeight;

  const warnEl = document.getElementById("negotiateLockWarn");
  if (neg.lockNotice) {
    warnEl.classList.remove("hidden");
    warnEl.innerHTML = `
      <span>${escapeHtml(neg.lockNotice)}</span>
      ${
        neg.targetLocked
          ? `<button id="negotiateUnlockBtn" class="btn btn-warn btn-xs" type="button" ${neg.busy ? "disabled" : ""}>🔓 解锁主窗口</button>`
          : ""
      }
    `;
    warnEl.querySelector("#negotiateUnlockBtn")?.addEventListener("click", async () => {
      const targetId = neg.targetBlockId || "blk_practice_room";
      neg.busy = true;
      renderNegotiateView();
      try {
        await sendUserAction({ type: "toggle_lock", blockId: targetId, locked: false });
        const latestBlk = appState.serverState?.currentFrame?.blocks?.find((b) => b.id === targetId);
        neg.targetLocked = Boolean(latestBlk?.userLocked);
        neg.lockNotice = "";
        neg.options = (neg.options || []).map((opt) =>
          opt.tier === "L3"
            ? { ...opt, allowed: !neg.targetLocked, requiresUnlock: neg.targetLocked, blockedReason: undefined }
            : opt
        );
      } catch (err) {
        neg.lockNotice = err.message;
      } finally {
        neg.busy = false;
        renderNegotiateView();
      }
    });
  } else {
    warnEl.classList.add("hidden");
    warnEl.innerHTML = "";
  }

  const optionsEl = document.getElementById("negotiateOptions");
  const options = Array.isArray(neg.options) ? neg.options : [];
  optionsEl.innerHTML = options
    .map((opt) => {
      const isL3Blocked = opt.tier === "L3" && (neg.targetLocked || opt.requiresUnlock || opt.allowed === false);
      const isRec = neg.recommendedTier === opt.tier;
      return `
        <button type="button" class="neg-opt-btn ${isRec ? "recommended" : ""} ${isL3Blocked ? "blocked" : ""}" data-tier="${escapeHtml(opt.tier)}" ${neg.busy ? "disabled" : ""}>
          <div class="neg-opt-title">
            <span>${escapeHtml(opt.tier)} · ${escapeHtml(opt.label || opt.tier)}</span>
            <span class="pill ${isL3Blocked ? "warn" : isRec ? "accent" : ""}">${
              isL3Blocked ? "🔒 需先解锁" : isRec ? "推荐" : "执行"
            }</span>
          </div>
          <div class="neg-opt-desc">${escapeHtml(opt.description || "")}</div>
        </button>`;
    })
    .join("");

  optionsEl.querySelectorAll(".neg-opt-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const tier = btn.dataset.tier;
      const opt = options.find((o) => o.tier === tier);
      if (tier === "L3" && (neg.targetLocked || opt?.requiresUnlock || opt?.allowed === false)) {
        neg.selectedTier = "L3";
        neg.lockNotice =
          opt?.blockedReason || "主窗口处于 🔒 锁定状态，L3 升级已被物理拦截。请先解锁主窗口，或改选 L1 / L2。";
        renderNegotiateView();
        return;
      }
      await commitNegotiation(tier);
    });
  });

  const followupInput = document.getElementById("negotiateFollowupInput");
  const followupBtn = document.getElementById("negotiateFollowupSendBtn");
  if (followupInput) followupInput.disabled = Boolean(neg.busy);
  if (followupBtn) {
    followupBtn.disabled = Boolean(neg.busy);
    followupBtn.textContent = neg.busy ? "处理中…" : "追问";
  }
}

function renderFloatingBar() {
  const state = appState.serverState;
  if (!state) return;

  const crumbEl = document.getElementById("spaceBreadcrumb");
  const crumbs = state.spaceContext?.breadcrumbs || [];
  if (crumbEl) {
    if (crumbs.length > 1) {
      crumbEl.classList.remove("hidden");
      crumbEl.innerHTML = crumbs
        .map((c, idx) =>
          idx < crumbs.length - 1
            ? `<button type="button" class="space-crumb-btn" data-jump-space="${escapeHtml(c.id)}" title="返回「${escapeHtml(c.name)}」">${escapeHtml(c.name)}</button><span>›</span>`
            : `<span class="space-crumb-current">${escapeHtml(c.name)}</span>`
        )
        .join("");
      crumbEl.querySelectorAll("[data-jump-space]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          appState.serverState = await apiJson(`/api/spaces/${encodeURIComponent(btn.dataset.jumpSpace)}/select`, {
            method: "POST",
          });
          await syncPracticeFromServerState({ forceQuestionSync: false });
          renderAll();
        });
      });
    } else {
      crumbEl.classList.add("hidden");
      crumbEl.innerHTML = "";
    }
  }

  const sel = document.getElementById("missionSelect");
  const spacesList = state.spacesList || state.missionsList || [];
  sel.innerHTML = spacesList
    .map((m) => {
      const prefix = m.depth > 0 ? `${"  ".repeat(Math.min(m.depth, 3))}↳ ` : "";
      const badge = m.importedSource ? "🌐 " : "";
      return `<option value="${escapeHtml(m.id)}" ${m.id === state.activeMissionId ? "selected" : ""}>${escapeHtml(prefix + badge + m.name)}</option>`;
    })
    .join("");

  const rollbackBtn = document.getElementById("quickRollbackBtn");
  rollbackBtn.disabled = state.mission.frames.length <= 1;

  const editBtn = document.getElementById("toggleEditModeBtn");
  if (editBtn) {
    editBtn.classList.toggle("active", appState.editMode);
    editBtn.textContent = appState.editMode ? "✓ 修改模式" : "✎ 修改模式";
  }
  const canvas = document.getElementById("spatialCanvas");
  if (canvas) {
    canvas.classList.toggle("edit-mode", appState.editMode);
  }

  const cfg = loadLlmConfig();
  const hasEnvKey = state.envHints?.hasEnvKey;
  const dot = document.getElementById("llmDot");
  const text = document.getElementById("llmPillText");
  if (appState.busy) {
    dot.className = "dot busy";
    text.textContent = "推演中…";
  } else if (cfg.mode === "openai" && (cfg.apiKey || hasEnvKey)) {
    dot.className = "dot ok";
    text.textContent = cfg.model || state.envHints.envModel || "OpenAI";
  } else {
    dot.className = "dot";
    text.textContent = "Mock";
  }
}

function renderBanners() {
  const host = document.getElementById("bannersHost");
  const blocks = [];

  if (appState.lastGuardReport && appState.lastGuardReport.length > 0) {
    const items = appState.lastGuardReport
      .map((r) => `<li><code>${escapeHtml(r.op)}</code> → ${escapeHtml(r.reason)}</li>`)
      .join("");
    blocks.push(`
      <div class="banner guard">
        <div>
          <strong>已拦截 ${appState.lastGuardReport.length} 条越权改动</strong>
          <ul>${items}</ul>
        </div>
        <button id="dismissGuardBtn" class="btn btn-xs" type="button">关闭</button>
      </div>
    `);
  }

  if (appState.pendingBufferedSignal) {
    const sig = appState.pendingBufferedSignal;
    blocks.push(`
      <div class="banner signal-buffer">
        <div>检测到信号 <code>${escapeHtml(sig.topic)}</code>，因你正在输入，已暂存缓冲不打断草稿。</div>
        <div class="row-flex">
          <button id="applyBufferedSignalBtn" class="btn btn-primary btn-xs" type="button">同步</button>
          <button id="dismissBufferedBtn" class="btn btn-xs" type="button">忽略</button>
        </div>
      </div>
    `);
  }

  if (appState.pendingSuggestSignal) {
    const sig = appState.pendingSuggestSignal;
    blocks.push(`
      <div class="banner signal-buffer">
        <div>底池上下文已更新（<code>${escapeHtml(sig.topic)}</code>）。</div>
        <div class="row-flex">
          <button id="applySuggestSignalBtn" class="btn btn-primary btn-xs" type="button">同步伴随区</button>
          <button id="dismissSuggestBtn" class="btn btn-xs" type="button">暂不</button>
        </div>
      </div>
    `);
  }

  if (appState.circuitMessage) {
    blocks.push(`
      <div class="banner circuit">
        <div>${escapeHtml(appState.circuitMessage)}</div>
        <button id="resetCircuitBtn" class="btn btn-danger btn-xs" type="button">重置</button>
      </div>
    `);
  }

  host.innerHTML = blocks.join("");

  document.getElementById("dismissGuardBtn")?.addEventListener("click", () => {
    appState.lastGuardReport = null;
    renderBanners();
  });
  document.getElementById("applyBufferedSignalBtn")?.addEventListener("click", async () => {
    const ev = appState.pendingBufferedSignal;
    appState.pendingBufferedSignal = null;
    appState.simulateTypingOnSignal = false;
    await triggerTurn(
      { kind: "signal", topic: ev.topic, payload: ev.payload },
      { isAutoSignal: true, isUserDrivenSignal: Boolean(ev.userDriven) }
    );
  });
  document.getElementById("dismissBufferedBtn")?.addEventListener("click", () => {
    appState.pendingBufferedSignal = null;
    renderBanners();
  });
  document.getElementById("applySuggestSignalBtn")?.addEventListener("click", async () => {
    const ev = appState.pendingSuggestSignal;
    appState.pendingSuggestSignal = null;
    await triggerTurn(
      { kind: "signal", topic: ev.topic, payload: ev.payload },
      { isAutoSignal: true, isUserDrivenSignal: Boolean(ev.userDriven) }
    );
  });
  document.getElementById("dismissSuggestBtn")?.addEventListener("click", () => {
    appState.pendingSuggestSignal = null;
    renderBanners();
  });
  document.getElementById("resetCircuitBtn")?.addEventListener("click", async () => {
    appState.circuitMessage = "";
    appState.serverState = await apiJson("/api/rounds/reset", { method: "POST" });
    renderAll();
  });
}

function renderBlockBody(blk) {
  if (blk.kind === "practice_room") {
    return `<div class="pr-host" data-pr-block="${escapeHtml(blk.id)}"></div>`;
  }

  if (blk.kind === "host_app") {
    const hs = blk.hostAppSpec || {};
    const src = hs.proxyUrl || hs.sourceUrl || "about:blank";
    return `<iframe class="host-app-frame" src="${escapeHtml(src)}" data-proxy-id="${escapeHtml(hs.proxyId || "")}" title="${escapeHtml(blk.title)}"></iframe>`;
  }

  if (blk.kind === "content") {
    return `<div class="md-body">${renderMarkdownSafe(blk.contentSpec?.markdown || "")}</div>`;
  }

  if (blk.kind === "status") {
    const items = (blk.statusSpec?.items || [])
      .map(
        (it) => `
        <div class="status-item">
          <div class="status-item-label">${escapeHtml(it.label)}</div>
          <div class="status-item-val">${escapeHtml(it.value)}</div>
        </div>`
      )
      .join("");
    return `
      <div class="status-summary">${escapeHtml(blk.statusSpec?.summary || "")}</div>
      <div class="status-grid">${items}</div>
    `;
  }

  if (blk.kind === "input_slot") {
    const spec = blk.inputSlotSpec || {};
    const slotId = spec.slotId || blk.id;
    const savedDraft = appState.drafts[slotId] || "";
    const submitLabel = escapeHtml(spec.submitLabel || "提交");

    if (spec.inputType === "choice") {
      const options = (spec.options || ["继续推进", "调整方向"])
        .map(
          (opt, idx) => `
          <label class="choice-item">
            <input type="radio" name="choice_${escapeHtml(slotId)}" value="${escapeHtml(opt)}" ${savedDraft === opt || (!savedDraft && idx === 0) ? "checked" : ""} />
            <span>${escapeHtml(opt)}</span>
          </label>`
        )
        .join("");
      return `
        <div class="slot-prompt">${escapeHtml(spec.prompt || "请选择：")}</div>
        <div class="choice-list" data-slot-choice="${escapeHtml(slotId)}">${options}</div>
        <button class="btn btn-primary btn-xs submit-slot-btn" data-slot-id="${escapeHtml(slotId)}" data-input-type="choice" type="button">${submitLabel}</button>
      `;
    }

    if (spec.inputType === "rating") {
      const min = spec.min ?? 1;
      const max = spec.max ?? 5;
      const cur = Number(savedDraft || Math.ceil((min + max) / 2));
      const btns = [];
      for (let v = min; v <= max; v++) {
        btns.push(`<button type="button" class="rating-btn ${v === cur ? "selected" : ""}" data-rating-val="${v}" data-slot-id="${escapeHtml(slotId)}">${v}</button>`);
      }
      return `
        <div class="slot-prompt">${escapeHtml(spec.prompt || "请打分：")}</div>
        <div class="rating-row">${btns.join("")}</div>
        <button class="btn btn-primary btn-xs submit-slot-btn" data-slot-id="${escapeHtml(slotId)}" data-input-type="rating" type="button">${submitLabel}</button>
      `;
    }

    return `
      <div class="slot-prompt">${escapeHtml(spec.prompt || "请输入：")}</div>
      <textarea class="slot-textarea" data-slot-text="${escapeHtml(slotId)}" placeholder="${escapeHtml(spec.placeholder || "在此输入...")}">${escapeHtml(savedDraft)}</textarea>
      <div class="row-between">
        <span></span>
        <button class="btn btn-primary btn-xs submit-slot-btn" data-slot-id="${escapeHtml(slotId)}" data-input-type="text" type="button">${submitLabel}</button>
      </div>
    `;
  }

  if (blk.kind === "code_slot") {
    const nonce = `n_${blk.id}_${Math.random().toString(36).slice(2, 9)}`;
    appState.codeSlotNonces.set(nonce, { blockId: blk.id, slotId: blk.id });
    const srcdoc = buildCodeSlotSrcdoc(blk.codeSlot, nonce);
    return `<iframe class="code-slot-frame" sandbox="allow-scripts" srcdoc="${escapeHtml(srcdoc)}"></iframe>`;
  }

  return `<div class="muted">${escapeHtml(blk.kind)}</div>`;
}

function updateCanvasExtent(blocks) {
  const canvas = document.getElementById("spatialCanvas");
  let maxRight = 1160;
  let maxBottom = 680;
  for (const b of blocks) {
    maxRight = Math.max(maxRight, b.rect.x + b.rect.w + 80);
    maxBottom = Math.max(maxBottom, b.rect.y + b.rect.h + 100);
  }
  canvas.style.minWidth = `${maxRight}px`;
  canvas.style.minHeight = `${maxBottom}px`;
}

function bindInputSlotHandlers(scopeEl) {
  scopeEl.querySelectorAll(".slot-textarea").forEach((ta) => {
    ta.addEventListener("input", () => {
      appState.drafts[ta.dataset.slotText] = ta.value;
    });
  });

  scopeEl.querySelectorAll(".rating-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const slotId = btn.dataset.slotId;
      appState.drafts[slotId] = btn.dataset.ratingVal;
      btn.parentElement.querySelectorAll(".rating-btn").forEach((b) => b.classList.remove("selected"));
      btn.classList.add("selected");
    });
  });

  scopeEl.querySelectorAll(".submit-slot-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const slotId = btn.dataset.slotId;
      const inputType = btn.dataset.inputType;
      let val = "";
      if (inputType === "choice") {
        const checked = scopeEl.querySelector(`input[name="choice_${CSS.escape(slotId)}"]:checked`);
        val = checked ? checked.value : "";
      } else if (inputType === "rating") {
        const sel = scopeEl.querySelector(`.rating-btn.selected[data-slot-id="${CSS.escape(slotId)}"]`);
        val = sel ? `评分: ${sel.dataset.ratingVal}` : "评分: 3";
      } else {
        const ta = scopeEl.querySelector(`.slot-textarea[data-slot-text="${CSS.escape(slotId)}"]`);
        val = ta ? ta.value.trim() : "";
      }
      if (!val) return;
      await triggerTurn({ kind: "input_slot", slotId, value: val });
    });
  });
}

function getBlockBodySignature(blk) {
  if (blk.kind === "practice_room") return "practice_room";
  if (blk.kind === "host_app") {
    return JSON.stringify({
      proxyId: blk.hostAppSpec?.proxyId || "",
      proxyUrl: blk.hostAppSpec?.proxyUrl || blk.hostAppSpec?.sourceUrl || "",
    });
  }
  if (blk.kind === "content") return JSON.stringify(blk.contentSpec || {});
  if (blk.kind === "status") return JSON.stringify(blk.statusSpec || {});
  if (blk.kind === "input_slot") return JSON.stringify(blk.inputSlotSpec || {});
  if (blk.kind === "code_slot") return JSON.stringify(blk.codeSlot || {});
  return blk.kind;
}

async function removeOverlayPatch(patchId) {
  const res = await apiJson("/api/overlay-patches/remove", {
    method: "POST",
    body: JSON.stringify({ patchId }),
  });
  if (res.state) {
    appState.serverState = res.state;
  }
  await syncPracticeFromServerState({ forceQuestionSync: false });
  broadcastPoolSync(appState.serverState?.pool);
  renderAll();
}

async function rollbackBlockSnapshot(blockId) {
  const res = await apiJson("/api/blocks/rollback-snapshot", {
    method: "POST",
    body: JSON.stringify({ blockId }),
  });
  if (res.state) {
    appState.serverState = res.state;
  }
  await syncPracticeFromServerState({ forceQuestionSync: false });
  broadcastPoolSync(appState.serverState?.pool);
  renderAll();
}

function renderBlockOverlayLayer(card, blk, blockPatches) {
  // Clean up previously applied CSS custom properties on this card
  if (card.dataset.appliedCssVars) {
    try {
      for (const k of JSON.parse(card.dataset.appliedCssVars)) {
        card.style.removeProperty(k);
      }
    } catch {
      // ignore
    }
  }
  const appliedKeys = [];
  for (const p of blockPatches) {
    const vars = p.overlaySpec?.cssVars;
    if (vars && typeof vars === "object") {
      for (const [k, v] of Object.entries(vars)) {
        if (String(k).startsWith("--") && v != null) {
          card.style.setProperty(k, String(v));
          appliedKeys.push(k);
        }
      }
    }
  }
  card.dataset.appliedCssVars = JSON.stringify(appliedKeys);

  const layer = card.querySelector(".block-overlay-layer");
  if (!layer) return;

  const nextSig = JSON.stringify(blockPatches);
  if (layer.dataset.overlaySig === nextSig) return;
  layer.dataset.overlaySig = nextSig;

  layer.classList.toggle("has-patches", blockPatches.length > 0);
  if (blockPatches.length === 0) {
    layer.innerHTML = "";
    return;
  }

  layer.innerHTML = blockPatches
    .map((p, idx) => {
      const spec = p.overlaySpec || {};
      const borderStyle = spec.accentColor ? `style="border-color:${escapeHtml(spec.accentColor)}"` : "";
      const badgeHtml = spec.badgeText
        ? `<span class="overlay-patch-badge" ${
            spec.accentColor ? `style="background:${escapeHtml(spec.accentColor)}"` : ""
          }>${escapeHtml(spec.badgeText)}</span>`
        : `<span class="overlay-patch-badge">🧩 ${escapeHtml(p.title || "L2 补丁")}</span>`;
      const bannerText = spec.bannerText || p.description || "";
      const actionBtn = spec.actionButton?.label
        ? `<button type="button" class="btn btn-primary btn-xs overlay-action-btn" data-patch-idx="${idx}">${escapeHtml(
            spec.actionButton.label
          )}</button>`
        : "";
      return `
        <div class="overlay-patch-strip" ${borderStyle}>
          <div class="overlay-patch-left">
            ${badgeHtml}
            ${bannerText ? `<span class="overlay-patch-banner">${escapeHtml(bannerText)}</span>` : ""}
          </div>
          <div class="overlay-patch-actions">
            ${actionBtn}
            <button type="button" class="icon-btn overlay-detach-btn" data-patch-id="${escapeHtml(p.id)}" title="摘除此无损外挂补丁">✕</button>
          </div>
        </div>`;
    })
    .join("");

  layer.querySelectorAll(".overlay-action-btn").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const patch = blockPatches[Number(btn.dataset.patchIdx)];
      const act = patch?.overlaySpec?.actionButton;
      if (act?.signalTopic) {
        await emitHostSignal(act.signalTopic, act.payload || {}, patch.ownerBlockId || "overlay-patch");
      }
    });
  });

  layer.querySelectorAll(".overlay-detach-btn").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      await removeOverlayPatch(btn.dataset.patchId);
    });
  });
}

function renderBlockPatchPopover(card, blk, blockPatches) {
  const pop = card.querySelector(".block-overlay-popover");
  if (!pop) return;
  const isOpen = appState.openPatchPopoverBlockId === blk.id && blockPatches.length > 0;
  pop.classList.toggle("hidden", !isOpen);
  if (!isOpen) {
    pop.innerHTML = "";
    return;
  }

  pop.innerHTML = `
    <div class="row-between">
      <strong>L2 无损外挂补丁 (${blockPatches.length})</strong>
      <button type="button" class="icon-btn close-patch-pop-btn" title="关闭">✕</button>
    </div>
    ${blockPatches
      .map(
        (p) => `
      <div class="overlay-popover-item">
        <div>
          <div><strong>${escapeHtml(p.title || p.patchType)}</strong></div>
          <div class="muted">归属子块: <code>${escapeHtml(p.ownerBlockId)}</code></div>
        </div>
        <button type="button" class="btn btn-xs pop-detach-btn" data-patch-id="${escapeHtml(p.id)}">摘除</button>
      </div>`
      )
      .join("")}
  `;

  pop.querySelector(".close-patch-pop-btn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    appState.openPatchPopoverBlockId = null;
    renderCanvas();
  });
  pop.querySelectorAll(".pop-detach-btn").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      await removeOverlayPatch(btn.dataset.patchId);
    });
  });
}

function renderCanvas() {
  const mission = appState.serverState?.mission;
  const frame = appState.serverState?.currentFrame;
  if (!frame) return;

  const canvas = document.getElementById("spatialCanvas");
  const hint = document.getElementById("emptyCanvasHint");

  canvas.classList.toggle("edit-mode", appState.editMode);
  canvas.querySelectorAll(".side-canvas-hint").forEach((el) => el.remove());

  hint.textContent =
    frame.blocks.length === 0
      ? "按住鼠标左键在画布上拖出选区，直接在框内输入你想要的功能或内容"
      : "";

  if (frame.blocks.length === 1 && frame.blocks[0].kind === "practice_room") {
    const sideHint = document.createElement("div");
    sideHint.className = "side-canvas-hint";
    sideHint.textContent =
      "左侧已复刻 English Test 练习室。\n你可以在右侧任意空白处按住鼠标左键拉出选区，输入需求（如“解析这道题”、“实时统计可视化”）。创建伴随窗后，每次切题或提交答案都会在原伴随窗内自动就地更新。";
    canvas.appendChild(sideHint);
  }

  const silentIds = getSilentBlockIds();
  const visibleBlocks = frame.blocks.filter((b) => !silentIds.has(b.id));
  updateCanvasExtent(visibleBlocks);

  const blockIds = new Set(frame.blocks.map((b) => b.id));
  if (appState.selectedBlockId && !blockIds.has(appState.selectedBlockId)) {
    appState.selectedBlockId = null;
  }
  if (appState.openPatchPopoverBlockId && !blockIds.has(appState.openPatchPopoverBlockId)) {
    appState.openPatchPopoverBlockId = null;
  }
  if (appState.blockChat.open && appState.blockChat.blockId && !blockIds.has(appState.blockChat.blockId)) {
    closeBlockChat();
  }

  const existingCards = new Map();
  canvas.querySelectorAll(".block-card").forEach((el) => {
    const id = el.dataset.blockId;
    if (!blockIds.has(id)) {
      el.remove();
    } else {
      existingCards.set(id, el);
    }
  });

  // Rebuild nonces cleanly only for newly rendered code_slots
  for (const [nonce, meta] of appState.codeSlotNonces.entries()) {
    if (!blockIds.has(meta.blockId)) {
      appState.codeSlotNonces.delete(nonce);
    }
  }

  const allOverlayPatches = mission?.overlayPatches || [];
  const allBlockSnapshots = mission?.blockSnapshots || [];

  for (const blk of frame.blocks) {
    const blockId = blk.id;
    const getLatestBlock = () =>
      appState.serverState?.currentFrame?.blocks?.find((b) => b.id === blockId) || blk;

    let card = existingCards.get(blockId);
    const isNew = !card;

    if (!card) {
      card = document.createElement("article");
      card.dataset.blockId = blockId;
      card.innerHTML = `
        <div class="block-edge-hotspot" title="显示窗口边界与控件">•••</div>
        <div class="block-header">
          <span class="block-title"></span>
          <div class="block-controls">
            <button class="icon-btn fuse-badge-btn hidden" data-act="unfuse" title="已磁吸拼接：点击拆分（拖拽按住 Shift 贴边拼接，按住 Alt 拉断）" type="button">⛓</button>
            <button class="icon-btn" data-act="lock" title="锁定：禁止 AI 修改、移动或删除" type="button"></button>
            <button class="icon-btn patch-badge-btn hidden" data-act="patches" title="查看/摘除 L2 无损补丁" type="button"></button>
            <button class="icon-btn snapshot-rollback-btn hidden" data-act="rollback-snapshot" title="回滚主窗口至升级前快照" type="button">⏪</button>
            <button class="icon-btn" data-act="sink" title="沉入静默层（底部呼吸胶囊）" type="button">⤓</button>
            <button class="icon-btn" data-act="spawn-child" title="从此区块派生共享父底池的子 Space" type="button">↳</button>
            <button class="icon-btn chat-badge-btn" data-act="chat" title="与 AI 多轮对话迭代此窗口" type="button">💬</button>
            <button class="icon-btn" data-act="edit" title="手动编辑文本" type="button">✏️</button>
            <button class="icon-btn" data-act="collapse" title="折叠/展开" type="button"></button>
            <button class="icon-btn" data-act="crystallize" title="固化为独立面板" type="button">📌</button>
            <button class="icon-btn" data-act="delete" title="删除" type="button">✕</button>
          </div>
        </div>
        <div class="block-overlay-popover hidden"></div>
        <div class="block-overlay-layer"></div>
        <div class="block-body"></div>
        <div class="resize-handle resize-e" data-dir="e"></div>
        <div class="resize-handle resize-s" data-dir="s"></div>
        <div class="resize-handle resize-se" data-dir="se"></div>
      `;

      card.querySelector(".block-edge-hotspot").addEventListener("click", (e) => {
        e.stopPropagation();
        appState.selectedBlockId = appState.selectedBlockId === blockId ? null : blockId;
        renderCanvas();
      });

      const header = card.querySelector(".block-header");
      header.addEventListener("mousedown", (e) => {
        if (e.button !== 0 || e.target.closest(".block-controls")) return;
        e.stopPropagation();
        hideInlineDraft();
        appState.selectedBlockId = blockId;
        const curBlk = getLatestBlock();
        const curSilent = getSilentBlockIds();
        const curBlocks = (appState.serverState?.currentFrame?.blocks || []).filter((b) => !curSilent.has(b.id));
        const maxZ = curBlocks.reduce((m, b) => Math.max(m, b.rect.z || 1), 1);
        const fusedGroup = getFusedGroupFor(curBlk.id);
        const canMoveGroup =
          !e.altKey &&
          fusedGroup &&
          fusedGroup.every((id) => {
            const member = curBlocks.find((b) => b.id === id);
            return member && (!member.userLocked || id === curBlk.id);
          });
        const movingGroupIds = canMoveGroup ? fusedGroup.filter((id) => curBlocks.some((b) => b.id === id)) : [curBlk.id];
        for (const mid of movingGroupIds) {
          const mCard = canvas.querySelector(`.block-card[data-block-id="${CSS.escape(mid)}"]`);
          if (mCard) {
            mCard.style.zIndex = String(maxZ + 1);
            mCard.classList.add("is-dragging");
          }
        }
        canvas.classList.add("canvas-interacting");
        const baseRects = new Map(curBlocks.map((b) => [b.id, { ...b.rect }]));
        const blocksById = new Map(curBlocks.map((b) => [b.id, b]));
        appState.interaction = {
          type: "move",
          block: curBlk,
          card,
          baseRects,
          blocksById,
          movingGroupIds,
          tearOff: Boolean(e.altKey && fusedGroup),
          fuseCandidate: null,
          startClientX: e.clientX,
          startClientY: e.clientY,
          origX: curBlk.rect.x,
          origY: curBlk.rect.y,
          curX: curBlk.rect.x,
          curY: curBlk.rect.y,
          moved: false,
        };
      });

      card.querySelectorAll(".resize-handle").forEach((handle) => {
        handle.addEventListener("mousedown", (e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          hideInlineDraft();
          appState.selectedBlockId = blockId;
          const curBlk = getLatestBlock();
          const curSilent = getSilentBlockIds();
          const curBlocks = (appState.serverState?.currentFrame?.blocks || []).filter((b) => !curSilent.has(b.id));
          const maxZ = curBlocks.reduce((m, b) => Math.max(m, b.rect.z || 1), 1);
          card.style.zIndex = String(maxZ + 1);
          card.classList.add("is-resizing");
          canvas.classList.add("canvas-interacting");
          const baseRects = new Map(curBlocks.map((b) => [b.id, { ...b.rect }]));
          const blocksById = new Map(curBlocks.map((b) => [b.id, b]));

          const badge = document.createElement("div");
          badge.className = "resize-badge";
          badge.textContent = `${curBlk.rect.w}×${curBlk.rect.h}`;
          card.appendChild(badge);

          appState.interaction = {
            type: "resize",
            dir: handle.dataset.dir,
            block: curBlk,
            card,
            badge,
            baseRects,
            blocksById,
            startClientX: e.clientX,
            startClientY: e.clientY,
            origW: curBlk.rect.w,
            origH: curBlk.rect.h,
            curW: curBlk.rect.w,
            curH: curBlk.rect.h,
            moved: false,
          };
        });
      });

      card.addEventListener("mousedown", (e) => {
        e.stopPropagation();
        if (appState.editMode && appState.selectedBlockId !== blockId) {
          appState.selectedBlockId = blockId;
          canvas.querySelectorAll(".block-card.selected").forEach((el) => el.classList.remove("selected"));
          card.classList.add("selected");
        }
        const curBlk = getLatestBlock();
        const curBlocks = appState.serverState?.currentFrame?.blocks || [];
        const maxZ = curBlocks.reduce((m, b) => Math.max(m, b.rect.z || 1), 1);
        if (curBlk.rect.z < maxZ) {
          card.style.zIndex = String(maxZ + 1);
        }
      });

      card.querySelector('[data-act="unfuse"]').addEventListener("click", async (e) => {
        e.stopPropagation();
        const group = getFusedGroupFor(blockId);
        if (!group) return;
        unfuseBlock(blockId);
        const curBlk = getLatestBlock();
        if (curBlk) {
          await sendUserAction({
            type: "set_rect",
            blockId,
            rect: { x: curBlk.rect.x + LAYOUT_GAP, y: curBlk.rect.y, w: curBlk.rect.w, h: curBlk.rect.h },
          });
        } else {
          renderCanvas();
        }
      });
      card.querySelector('[data-act="sink"]').addEventListener("click", (e) => {
        e.stopPropagation();
        sinkBlockToSilent(blockId);
      });
      card.querySelector('[data-act="spawn-child"]')?.addEventListener("click", async (e) => {
        e.stopPropagation();
        const curBlk = getLatestBlock();
        const parentId = appState.serverState?.activeMissionId;
        if (!parentId || !curBlk) return;
        const res = await apiJson(`/api/spaces/${encodeURIComponent(parentId)}/children`, {
          method: "POST",
          body: JSON.stringify({
            title: `${curBlk.title.slice(0, 18)} · 子空间`,
            entryContext: { sourceBlockId: curBlk.id, sourceTitle: curBlk.title, kind: curBlk.kind },
          }),
        });
        appState.serverState = res.state;
        appState.selectedBlockId = null;
        renderAll();
      });
      card.querySelector('[data-act="lock"]').addEventListener("click", () =>
        sendUserAction({ type: "toggle_lock", blockId })
      );
      card.querySelector('[data-act="patches"]').addEventListener("click", (e) => {
        e.stopPropagation();
        appState.openPatchPopoverBlockId = appState.openPatchPopoverBlockId === blockId ? null : blockId;
        renderCanvas();
      });
      card.querySelector('[data-act="rollback-snapshot"]').addEventListener("click", async (e) => {
        e.stopPropagation();
        await rollbackBlockSnapshot(blockId);
      });
      card.querySelector('[data-act="collapse"]').addEventListener("click", () =>
        sendUserAction({ type: "toggle_collapse", blockId })
      );
      card.querySelector('[data-act="delete"]').addEventListener("click", () => {
        unfuseBlock(blockId);
        const s = getSilentBlockIds();
        if (s.delete(blockId)) saveSilentBlockIds(s);
        sendUserAction({ type: "delete_block", blockId });
      });
      card.querySelector('[data-act="chat"]')?.addEventListener("click", (e) => {
        e.stopPropagation();
        if (appState.blockChat.open && appState.blockChat.blockId === blockId) {
          closeBlockChat();
        } else {
          openBlockChat(blockId);
        }
      });
      card.querySelector('[data-act="edit"]').addEventListener("click", () => openEditBlockModal(getLatestBlock()));
      card.querySelector('[data-act="crystallize"]').addEventListener("click", async () => {
        const res = await apiJson("/api/crystallize", {
          method: "POST",
          body: JSON.stringify({ blockId }),
        });
        appState.serverState = res.state;
        appState.drawerOpen = true;
        appState.activeTab = "records";
        renderAll();
      });

      canvas.appendChild(card);
    }

    const blockPatches = allOverlayPatches.filter((p) => p.targetBlockId === blockId);
    const blockSnapshots = allBlockSnapshots.filter((s) => s.blockId === blockId);
    const popoverOpen = appState.openPatchPopoverBlockId === blockId && blockPatches.length > 0;
    const isSilent = silentIds.has(blockId);
    const fusedGroup = isSilent ? null : getFusedGroupFor(blockId);
    const fusedEdges = isSilent ? [] : computeFusedEdgesForBlock(blk, visibleBlocks);
    const isFused = Boolean(fusedGroup && fusedEdges.length > 0);

    card.dataset.blockKind = blk.kind || "content";
    if (fusedEdges.length > 0) {
      card.dataset.fuseEdges = fusedEdges.join(" ");
    } else {
      delete card.dataset.fuseEdges;
    }
    card.className = [
      "block-card",
      blk.userLocked ? "locked" : "",
      blk.collapsed ? "collapsed" : "",
      appState.selectedBlockId === blockId ? "selected" : "",
      popoverOpen ? "edge-active" : "",
      isFused ? "is-fused" : "",
      isSilent ? "is-silent" : "",
    ]
      .filter(Boolean)
      .join(" ");
    if ((isNew && appState.hasRenderedCanvas) || appState.justWokeBlockId === blockId) {
      if (appState.justWokeBlockId === blockId) appState.justWokeBlockId = null;
      card.classList.add("is-entering");
      card.addEventListener("animationend", () => card.classList.remove("is-entering"), { once: true });
    }
    card.style.left = `${blk.rect.x}px`;
    card.style.top = `${blk.rect.y}px`;
    card.style.width = `${blk.rect.w}px`;
    card.style.height = `${blk.rect.h}px`;
    card.style.zIndex = String(blk.rect.z || 1);

    card.querySelector(".block-title").textContent = blk.title;
    const unfuseBtn = card.querySelector('[data-act="unfuse"]');
    if (unfuseBtn) {
      unfuseBtn.classList.toggle("hidden", !isFused);
    }
    const lockBtn = card.querySelector('[data-act="lock"]');
    lockBtn.className = `icon-btn ${blk.userLocked ? "active-lock" : ""}`;
    lockBtn.textContent = blk.userLocked ? "🔒" : "🔓";
    card.querySelector('[data-act="collapse"]').textContent = blk.collapsed ? "▼" : "▲";

    const chatBtn = card.querySelector('[data-act="chat"]');
    if (chatBtn) {
      const conv = mission?.blockConversations?.[blockId] || [];
      const rounds = Math.floor(conv.length / 2);
      const hasFollowUp = conv.length > 2;
      chatBtn.classList.toggle("has-history", hasFollowUp);
      chatBtn.textContent = hasFollowUp ? `💬 ${rounds}` : "💬";
      chatBtn.title = hasFollowUp
        ? `与 AI 多轮对话迭代（已记录 ${rounds} 轮）`
        : "与 AI 多轮对话迭代此窗口";
    }

    const patchBtn = card.querySelector('[data-act="patches"]');
    if (patchBtn) {
      patchBtn.classList.toggle("hidden", blockPatches.length === 0);
      patchBtn.textContent = `🧩 ×${blockPatches.length}`;
    }

    const snapBtn = card.querySelector('[data-act="rollback-snapshot"]');
    if (snapBtn) {
      snapBtn.classList.toggle("hidden", blockSnapshots.length === 0);
      const latestSnap = blockSnapshots[0];
      snapBtn.title = latestSnap ? `回滚至升级前快照 (${latestSnap.summary || latestSnap.snapshotId})` : "回滚快照";
    }

    renderBlockPatchPopover(card, blk, blockPatches);
    renderBlockOverlayLayer(card, blk, blockPatches);

    const bodyEl = card.querySelector(".block-body");
    const nextSig = getBlockBodySignature(blk);

    if (blk.kind === "practice_room") {
      if (isNew || bodyEl.dataset.prReady !== "1") {
        bodyEl.innerHTML = renderBlockBody(blk);
        const hostEl = bodyEl.querySelector(`[data-pr-block="${CSS.escape(blockId)}"]`);
        renderPracticeRoomInner(hostEl, blk.practiceSpec || null);
        bodyEl.dataset.prReady = "1";
      } else {
        reconcilePracticeRoom(card, blk);
      }
    } else if (isNew || card.dataset.bodySig !== nextSig) {
      if (blk.kind === "code_slot") {
        for (const [n, m] of appState.codeSlotNonces.entries()) {
          if (m.blockId === blockId) appState.codeSlotNonces.delete(n);
        }
      }
      bodyEl.innerHTML = renderBlockBody(blk);
      card.dataset.bodySig = nextSig;
      bindInputSlotHandlers(bodyEl);

      if (!isNew && !blk.userLocked) {
        card.classList.add("just-updated");
        setTimeout(() => card.classList.remove("just-updated"), 650);
      }
    }
  }
  appState.hasRenderedCanvas = true;
  renderSilentDock();
  if (appState.blockChat.open) {
    renderBlockChatPopover();
  }
}

/* ---------------- Per-Window Multi-Turn AI Refinement Popover ---------------- */

function hideRefineToast() {
  if (appState.refineToast?.timerId) {
    clearTimeout(appState.refineToast.timerId);
  }
  appState.refineToast = null;
  const el = document.getElementById("refineToast");
  if (el) {
    el.classList.add("hidden");
    el.innerHTML = "";
  }
}

function showRefineToast(blockId, title) {
  if (!blockId) return;
  hideRefineToast();
  const el = document.getElementById("refineToast");
  if (!el) return;
  const safeTitle = escapeHtml(title || "新窗口");
  el.innerHTML = `
    <span class="refine-toast-title">已生成「${safeTitle}」</span>
    <button type="button" class="btn btn-primary btn-xs" id="refineToastOpenBtn">💬 继续调整</button>
    <button type="button" class="icon-btn" id="refineToastCloseBtn" title="关闭">✕</button>
  `;
  el.classList.remove("hidden");
  el.querySelector("#refineToastOpenBtn")?.addEventListener("click", () => {
    hideRefineToast();
    openBlockChat(blockId);
  });
  el.querySelector("#refineToastCloseBtn")?.addEventListener("click", hideRefineToast);
  const timerId = setTimeout(hideRefineToast, 12000);
  appState.refineToast = { blockId, title, timerId };
}

function positionBlockChatPopover(blockId) {
  const pop = document.getElementById("blockChatPopover");
  if (!pop) return;
  const card = document.querySelector(`.block-card[data-block-id="${CSS.escape(blockId)}"]`);
  const popW = Math.min(376, window.innerWidth * 0.92);
  const popH = Math.min(520, window.innerHeight * 0.76);
  const margin = 14;
  if (!card) {
    pop.style.left = `${Math.max(margin, window.innerWidth - popW - margin)}px`;
    pop.style.top = `${Math.max(56, window.innerHeight - popH - margin)}px`;
    return;
  }
  const r = card.getBoundingClientRect();
  let left = r.right + 12;
  if (left + popW > window.innerWidth - margin) {
    left = r.left - popW - 12;
  }
  if (left < margin) {
    left = Math.max(margin, Math.min(window.innerWidth - popW - margin, r.right - popW));
  }
  let top = r.top;
  if (top + popH > window.innerHeight - margin) {
    top = window.innerHeight - popH - margin;
  }
  top = Math.max(54, top);
  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(top)}px`;
}

function openBlockChat(blockId) {
  hideRefineToast();
  appState.selectedBlockId = blockId;
  appState.openPatchPopoverBlockId = null;
  appState.blockChat.open = true;
  appState.blockChat.blockId = blockId;
  appState.blockChat.lockNotice = "";
  renderCanvas();
  renderBlockChatPopover();
  positionBlockChatPopover(blockId);
  const ta = document.getElementById("bcInput");
  if (ta) {
    ta.focus();
  }
}

function closeBlockChat() {
  const ta = document.getElementById("bcInput");
  if (ta && appState.blockChat.blockId) {
    appState.blockChatDrafts[appState.blockChat.blockId] = ta.value;
  }
  appState.blockChat.open = false;
  appState.blockChat.blockId = null;
  appState.blockChat.lockNotice = "";
  appState.blockChat.lastSyncedBlockId = null;
  const pop = document.getElementById("blockChatPopover");
  if (pop) pop.classList.add("hidden");
}

function renderBlockChatPopover() {
  const pop = document.getElementById("blockChatPopover");
  if (!pop) return;
  const bc = appState.blockChat;
  if (!bc.open || !bc.blockId) {
    pop.classList.add("hidden");
    return;
  }
  const mission = appState.serverState?.mission;
  const blk = appState.serverState?.currentFrame?.blocks?.find((b) => b.id === bc.blockId);
  if (!blk) {
    closeBlockChat();
    return;
  }

  pop.classList.remove("hidden");
  positionBlockChatPopover(blk.id);

  const messages = Array.isArray(mission?.blockConversations?.[blk.id])
    ? mission.blockConversations[blk.id]
    : [];
  const rounds = Math.floor(messages.length / 2);

  document.getElementById("bcTitle").textContent = blk.title || blk.id;
  document.getElementById("bcRoundBadge").textContent = `${rounds} 轮`;

  const lockBar = document.getElementById("bcLockBar");
  if (lockBar) {
    if (blk.userLocked) {
      lockBar.classList.remove("hidden");
      lockBar.innerHTML = `
        <span>${escapeHtml(bc.lockNotice || "当前窗口已 🔒 锁定，AI 迭代修改会被物理拦截。")}</span>
        <button type="button" class="btn btn-xs" id="bcUnlockNowBtn">🔓 解锁并继续</button>
      `;
      lockBar.querySelector("#bcUnlockNowBtn")?.addEventListener("click", async () => {
        await sendUserAction({ type: "toggle_lock", blockId: blk.id, locked: false });
        bc.lockNotice = "";
        renderBlockChatPopover();
      });
    } else {
      lockBar.classList.add("hidden");
      lockBar.innerHTML = "";
    }
  }

  const errBar = document.getElementById("bcErrorBar");
  const rtErr = appState.blockRuntimeErrors.get(blk.id) || "";
  if (errBar) {
    if (rtErr) {
      errBar.classList.remove("hidden");
      errBar.innerHTML = `
        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">脚本报错：${escapeHtml(rtErr.slice(0, 80))}</span>
        <button type="button" class="btn btn-xs" id="bcFixErrBtn">🛠 AI 修复</button>
      `;
      errBar.querySelector("#bcFixErrBtn")?.addEventListener("click", () => {
        sendBlockChatMessage("请帮我定位并修复当前窗口的运行时脚本报错", rtErr);
      });
    } else {
      errBar.classList.add("hidden");
      errBar.innerHTML = "";
    }
  }

  const thread = document.getElementById("bcThread");
  if (thread) {
    const availSnaps = new Set((mission?.blockSnapshots || []).map((s) => s.snapshotId));
    if (messages.length === 0) {
      thread.innerHTML = `<div class="bc-empty">尚未开始针对「${escapeHtml(blk.title)}」的对话。<br/>直接说出你想调整的功能、交互、数据联动或视觉样式，我会基于当前内容多轮增量迭代。</div>`;
    } else {
      thread.innerHTML = messages
        .map((m) => {
          const canRollback = m.role === "assistant" && m.snapshotId && availSnaps.has(m.snapshotId);
          const metaHtml =
            m.role === "assistant" && (m.appliedPatch || m.needsClarification)
              ? `<div class="bc-msg-meta">
                  <span>${m.appliedPatch ? "已应用修改" : "仅讨论未改写窗口"}</span>
                  ${canRollback ? `<button type="button" class="bc-rollback-btn" data-snap-id="${escapeHtml(m.snapshotId)}">⏪ 撤销此轮</button>` : ""}
                </div>`
              : "";
          return `<div class="bc-msg ${m.role === "user" ? "user" : "assistant"}">
            <div>${escapeHtml(m.content)}</div>
            ${metaHtml}
          </div>`;
        })
        .join("");
      thread.querySelectorAll("[data-snap-id]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const snapId = btn.dataset.snapId;
          try {
            const res = await apiJson("/api/blocks/rollback-snapshot", {
              method: "POST",
              body: JSON.stringify({ snapshotId: snapId, blockId: blk.id }),
            });
            if (res.state) appState.serverState = res.state;
            renderAll();
          } catch (err) {
            alert(`撤销失败: ${err.message}`);
          }
        });
      });
      thread.scrollTop = thread.scrollHeight;
    }
  }

  const ta = document.getElementById("bcInput");
  if (ta && bc.lastSyncedBlockId !== blk.id) {
    ta.value = appState.blockChatDrafts[blk.id] || "";
    bc.lastSyncedBlockId = blk.id;
  }

  const sendBtn = document.getElementById("bcSendBtn");
  const statusHint = document.getElementById("bcStatusHint");
  if (sendBtn) {
    sendBtn.disabled = Boolean(bc.busy);
    sendBtn.textContent = bc.busy ? "迭代中…" : "发送 ↵";
  }
  if (ta) ta.disabled = Boolean(bc.busy);
  if (statusHint) {
    statusHint.textContent = bc.busy
      ? "正在结合历史对话与当前源码进行增量修改..."
      : "每轮自动留存快照，可随时撤销";
  }
}

async function sendBlockChatMessage(overrideText = null, runtimeError = "") {
  const bc = appState.blockChat;
  if (!bc.open || !bc.blockId || bc.busy) return;
  const ta = document.getElementById("bcInput");
  const message = (overrideText !== null ? String(overrideText) : ta?.value || "").trim();
  if (!message) return;

  const blockId = bc.blockId;
  bc.busy = true;
  bc.lockNotice = "";
  renderBlockChatPopover();

  try {
    const res = await apiJson(`/api/blocks/${encodeURIComponent(blockId)}/chat`, {
      method: "POST",
      body: JSON.stringify({
        message,
        runtimeError,
        llmConfig: loadLlmConfig(),
      }),
    });
    if (res.state) {
      appState.serverState = res.state;
    }
    if (runtimeError && res.appliedPatch) {
      appState.blockRuntimeErrors.delete(blockId);
    }
    if (overrideText === null && ta) {
      ta.value = "";
      delete appState.blockChatDrafts[blockId];
    }
    bc.busy = false;
    await syncPracticeFromServerState({ forceQuestionSync: false });
    broadcastPoolSync(appState.serverState?.pool);
    renderAll();
    if (document.getElementById("bcInput")) {
      document.getElementById("bcInput").focus();
    }
  } catch (err) {
    bc.busy = false;
    if (err.status === 423 || err.payload?.lockBlocked) {
      bc.lockNotice = err.message || "当前窗口已锁定，请先解锁再继续迭代。";
    } else {
      alert(`对话迭代失败: ${err.message}`);
    }
    renderBlockChatPopover();
  }
}

async function clearBlockChat() {
  const bc = appState.blockChat;
  if (!bc.open || !bc.blockId) return;
  const res = await apiJson(`/api/blocks/${encodeURIComponent(bc.blockId)}/chat`, {
    method: "DELETE",
  });
  if (res.state) {
    appState.serverState = res.state;
  }
  renderAll();
}

function renderDrawer() {
  const drawer = document.getElementById("sideDrawer");
  drawer.classList.toggle("hidden", !appState.drawerOpen);
  if (!appState.drawerOpen) return;

  const state = appState.serverState;
  if (!state) return;
  const mission = state.mission;
  const mc = mission.missionContract;
  const container = document.getElementById("drawerContent");

  document.querySelectorAll(".drawer-tabs .tab-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === appState.activeTab);
  });

  if (appState.activeTab === "model") {
    const cfg = loadLlmConfig();
    container.innerHTML = `
      <div class="section-card">
        <div class="section-title"><span>模型接口配置 (OpenAI 兼容)</span></div>
        <div class="field-group">
          <label>运行模式</label>
          <select id="llmModeSelect">
            <option value="mock" ${cfg.mode === "mock" ? "selected" : ""}>内置 Mock 导演（免 Key 体验）</option>
            <option value="openai" ${cfg.mode === "openai" ? "selected" : ""}>OpenAI 兼容接口（DeepSeek / 通义千问等）</option>
          </select>
        </div>
        <div class="row-flex">
          <button class="btn btn-xs preset-btn" data-url="https://api.deepseek.com/v1" data-model="deepseek-chat" type="button">DeepSeek</button>
          <button class="btn btn-xs preset-btn" data-url="https://dashscope.aliyuncs.com/compatible-mode/v1" data-model="qwen-plus" type="button">通义千问</button>
          <button class="btn btn-xs preset-btn" data-url="https://api.openai.com/v1" data-model="gpt-4o-mini" type="button">OpenAI</button>
        </div>
        <div class="field-group">
          <label>Base URL</label>
          <input id="llmBaseUrlInput" type="text" value="${escapeHtml(cfg.baseUrl || state.envHints?.envBaseUrl || "")}" />
        </div>
        <div class="field-group">
          <label>Model</label>
          <input id="llmModelInput" type="text" value="${escapeHtml(cfg.model || state.envHints?.envModel || "")}" />
        </div>
        <div class="field-group">
          <label>API Key（仅存本机浏览器 localStorage）</label>
          <input id="llmApiKeyInput" type="password" value="${escapeHtml(cfg.apiKey || "")}" placeholder="${state.envHints?.hasEnvKey ? "已检测到环境变量 Key" : "sk-..."}" />
        </div>
        <div id="llmTestResult" class="muted"></div>
        <div class="row-between">
          <button id="testLlmBtn" class="btn btn-xs" type="button">测试连接</button>
          <button id="saveLlmBtn" class="btn btn-primary btn-xs" type="button">保存</button>
        </div>
      </div>

      <div class="section-card">
        <div class="section-title"><span>话语权守卫对抗验证</span></div>
        <div class="muted">练习室主窗口默认硬锁 🔒；也可拉框新增或拖动其他区块后点击下方按钮，验证守卫物理拦截 AI 越权修改。</div>
        <button id="drawerHostileBtn" class="btn btn-warn btn-xs" type="button">⚡ 发起一次越权对抗测试</button>
      </div>
    `;

    container.querySelectorAll(".preset-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.getElementById("llmModeSelect").value = "openai";
        document.getElementById("llmBaseUrlInput").value = btn.dataset.url;
        document.getElementById("llmModelInput").value = btn.dataset.model;
      });
    });

    document.getElementById("testLlmBtn").addEventListener("click", async () => {
      const out = document.getElementById("llmTestResult");
      out.textContent = "测试中...";
      try {
        const res = await apiJson("/api/llm/test", {
          method: "POST",
          body: JSON.stringify({
            llmConfig: {
              mode: "openai",
              baseUrl: document.getElementById("llmBaseUrlInput").value.trim(),
              model: document.getElementById("llmModelInput").value.trim(),
              apiKey: document.getElementById("llmApiKeyInput").value.trim(),
            },
          }),
        });
        out.textContent = `✅ 连接成功 (${res.model})`;
      } catch (err) {
        out.textContent = `❌ 失败: ${err.message}`;
      }
    });

    document.getElementById("saveLlmBtn").addEventListener("click", () => {
      saveLlmConfig({
        mode: document.getElementById("llmModeSelect").value,
        baseUrl: document.getElementById("llmBaseUrlInput").value.trim(),
        model: document.getElementById("llmModelInput").value.trim(),
        apiKey: document.getElementById("llmApiKeyInput").value.trim(),
      });
      renderFloatingBar();
      document.getElementById("llmTestResult").textContent = "已保存";
    });

    document.getElementById("drawerHostileBtn").addEventListener("click", () =>
      triggerTurn({ kind: "hostile_test", value: "SovereignPatchGuard 对抗测试" }, { forceHostileTest: true })
    );
    return;
  }

  if (appState.activeTab === "mission") {
    const prefsHtml = (mc.orchestrationPreferences || [])
      .map(
        (p, idx) => `
        <div class="pref-item row-between">
          <span>${escapeHtml(p)}</span>
          <button class="icon-btn remove-pref-btn" data-idx="${idx}" type="button">✕</button>
        </div>`
      )
      .join("");

    const triggersHtml = (mc.signalTriggers || [])
      .map(
        (t, idx) => `
        <div class="pref-item row-between">
          <code>${escapeHtml(t.topic)}</code>
          <select class="trigger-policy-sel" data-idx="${idx}">
            <option value="auto" ${t.policy === "auto" ? "selected" : ""}>auto</option>
            <option value="suggest" ${t.policy === "suggest" ? "selected" : ""}>suggest</option>
            <option value="manual" ${t.policy === "manual" ? "selected" : ""}>manual</option>
          </select>
        </div>`
      )
      .join("");

    container.innerHTML = `
      <div class="section-card">
        <div class="section-title"><span>使命契约 (MissionContract)</span></div>
        <textarea id="goalPromptInput" rows="4">${escapeHtml(mc.goalPrompt)}</textarea>
        <div class="row-between">
          <span class="muted">自动轮次 ${mission.autoRoundsUsed}/${mc.maxAutoRounds}</span>
          <button id="saveGoalBtn" class="btn btn-primary btn-xs" type="button">保存</button>
        </div>
      </div>

      <div class="section-card">
        <div class="section-title"><span>编排偏好</span></div>
        ${prefsHtml || '<div class="muted">暂无</div>'}
        <div class="row-flex">
          <input id="newPrefInput" type="text" style="flex:1" placeholder="添加编排偏好..." />
          <button id="addPrefBtn" class="btn btn-xs" type="button">添加</button>
        </div>
      </div>

      <div class="section-card">
        <div class="section-title"><span>信号触发策略</span></div>
        ${triggersHtml}
        <div class="row-between">
          <label class="muted">熔断上限</label>
          <input id="maxRoundsInput" type="number" min="1" max="10" value="${mc.maxAutoRounds}" style="width:68px" />
        </div>
      </div>
    `;

    document.getElementById("saveGoalBtn").addEventListener("click", async () => {
      appState.serverState = await apiJson("/api/missions/config", {
        method: "PATCH",
        body: JSON.stringify({
          missionId: mission.id,
          goalPrompt: document.getElementById("goalPromptInput").value,
          maxAutoRounds: Number(document.getElementById("maxRoundsInput").value),
        }),
      });
      renderAll();
    });

    document.getElementById("addPrefBtn").addEventListener("click", async () => {
      const val = document.getElementById("newPrefInput").value.trim();
      if (!val) return;
      const next = [...(mc.orchestrationPreferences || []), val];
      appState.serverState = await apiJson("/api/missions/config", {
        method: "PATCH",
        body: JSON.stringify({ missionId: mission.id, orchestrationPreferences: next }),
      });
      renderAll();
    });

    container.querySelectorAll(".remove-pref-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const idx = Number(btn.dataset.idx);
        const next = mc.orchestrationPreferences.filter((_, i) => i !== idx);
        appState.serverState = await apiJson("/api/missions/config", {
          method: "PATCH",
          body: JSON.stringify({ missionId: mission.id, orchestrationPreferences: next }),
        });
        renderAll();
      });
    });

    container.querySelectorAll(".trigger-policy-sel").forEach((sel) => {
      sel.addEventListener("change", async () => {
        const idx = Number(sel.dataset.idx);
        const nextTriggers = structuredClone(mc.signalTriggers);
        nextTriggers[idx].policy = sel.value;
        appState.serverState = await apiJson("/api/missions/config", {
          method: "PATCH",
          body: JSON.stringify({ missionId: mission.id, signalTriggers: nextTriggers }),
        });
        renderAll();
      });
    });
    return;
  }

  if (appState.activeTab === "signals") {
    const poolTablesHtml = Object.entries(state.pool || {})
      .map(([tbl, val]) => {
        const preview = Array.isArray(val) ? val.slice(-4) : val;
        const countStr = Array.isArray(val) ? `${val.length} 条` : "对象";
        return `
        <div class="pref-item">
          <div class="row-between"><strong>${escapeHtml(tbl)}</strong><span class="muted">${countStr}</span></div>
          <pre class="json-view">${escapeHtml(JSON.stringify(preview, null, 2))}</pre>
        </div>`;
      })
      .join("");

    container.innerHTML = `
      <div class="section-card">
        <div class="section-title"><span>跨面板信号模拟</span></div>
        <div class="row-flex" style="flex-wrap:wrap">
          <button id="simItemAlphaBtn" class="btn btn-xs" type="button">item_alpha</button>
          <button id="simItemBetaBtn" class="btn btn-xs" type="button">item_beta</button>
          <button id="simGlobalCtxBtn" class="btn btn-xs" type="button">global:contextChanged</button>
        </div>
        <label class="row-flex muted" style="cursor:pointer">
          <input id="simTypingChk" type="checkbox" ${appState.simulateTypingOnSignal ? "checked" : ""} />
          <span>模拟“正在打字”测试防打扰缓冲</span>
        </label>
      </div>
      <div class="section-card">
        <div class="section-title"><span>共享底池实时数据</span></div>
        ${poolTablesHtml}
      </div>
    `;

    document.getElementById("simTypingChk").addEventListener("change", (e) => {
      appState.simulateTypingOnSignal = e.target.checked;
    });
    document.getElementById("simItemAlphaBtn").addEventListener("click", () =>
      handleIncomingSignal("local:itemSelected", state.pool.workspace_items?.[0] || { id: "item_alpha" })
    );
    document.getElementById("simItemBetaBtn").addEventListener("click", () =>
      handleIncomingSignal("local:itemSelected", state.pool.workspace_items?.[1] || { id: "item_beta" })
    );
    document.getElementById("simGlobalCtxBtn").addEventListener("click", () =>
      handleIncomingSignal("global:contextChanged", { context: "外部上下文切换", ts: Date.now() })
    );
    return;
  }

  if (appState.activeTab === "records") {
    const framesHtml = [...mission.frames]
      .reverse()
      .map((f, idx) => {
        const isActive = f.frameId === mission.activeFrameId;
        const labelIdx = mission.frames.length - idx;
        return `
          <div class="timeline-item ${isActive ? "active" : ""}">
            <div class="row-between">
              <strong>#${labelIdx} · ${escapeHtml(f.triggerSummary)}</strong>
              ${
                isActive
                  ? '<span class="pill accent">当前</span>'
                  : `<button class="btn btn-xs rollback-btn" data-frame-id="${escapeHtml(f.frameId)}" type="button">回溯</button>`
              }
            </div>
          </div>`;
      })
      .join("");

    const crysHtml = (state.crystallizedSurfaces || [])
      .map(
        (s) => `
        <div class="pref-item row-between">
          <span><strong>${escapeHtml(s.title)}</strong> <span class="pill ok">${escapeHtml(s.track)}</span></span>
          <button class="icon-btn del-crys-btn" data-id="${escapeHtml(s.id)}" type="button">✕</button>
        </div>`
      )
      .join("");

    const auditsHtml = (mission.audits || [])
      .slice(0, 4)
      .map(
        (a) => `
        <div class="pref-item">
          <div class="row-between">
            <span>${escapeHtml(a.triggerSummary)}</span>
            <span class="pill ${a.rejectedReasons?.length ? "warn" : "ok"}">${a.appliedCount} / 拦${a.rejectedReasons?.length || 0}</span>
          </div>
          <pre class="json-view">${escapeHtml(JSON.stringify({ patches: a.patches, rejectedReasons: a.rejectedReasons }, null, 2))}</pre>
        </div>`
      )
      .join("");

    container.innerHTML = `
      <div class="section-card">
        <div class="section-title"><span>场景帧时间轴</span></div>
        ${framesHtml}
      </div>
      <div class="section-card">
        <div class="section-title"><span>已固化面板</span></div>
        ${crysHtml || '<div class="muted">暂无，悬停画布区块点击 📌 可提取固化</div>'}
      </div>
      <div class="section-card">
        <div class="section-title"><span>协议审计</span></div>
        ${auditsHtml || '<div class="muted">尚无记录</div>'}
      </div>
    `;

    container.querySelectorAll(".rollback-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        appState.serverState = await apiJson("/api/rollback", {
          method: "POST",
          body: JSON.stringify({ frameId: btn.dataset.frameId }),
        });
        appState.lastGuardReport = null;
        await syncPracticeFromServerState({ forceQuestionSync: false });
        broadcastPoolSync(appState.serverState?.pool);
        renderAll();
      });
    });

    container.querySelectorAll(".del-crys-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        appState.serverState = await apiJson(`/api/crystallize/${encodeURIComponent(btn.dataset.id)}`, {
          method: "DELETE",
        });
        renderAll();
      });
    });
  }
}

function renderAll() {
  renderFloatingBar();
  renderBanners();
  renderCanvas();
  renderDrawer();
}

function openEditBlockModal(blk) {
  document.getElementById("editBlockId").value = blk.id;
  document.getElementById("editBlockTitle").value = blk.title;
  const label = document.getElementById("editBlockBodyLabel");
  const body = document.getElementById("editBlockBody");
  if (blk.kind === "content") {
    label.textContent = "Markdown 内容";
    body.value = blk.contentSpec?.markdown || "";
    body.disabled = false;
  } else if (blk.kind === "status") {
    label.textContent = "状态摘要";
    body.value = blk.statusSpec?.summary || "";
    body.disabled = false;
  } else if (blk.kind === "input_slot") {
    label.textContent = "提示语";
    body.value = blk.inputSlotSpec?.prompt || "";
    body.disabled = false;
  } else {
    label.textContent = "仅可修改标题";
    body.value = "";
    body.disabled = true;
  }
  document.getElementById("editBlockModal").classList.remove("hidden");
}

const LAYOUT_GAP = 16;
const LAYOUT_MARGIN_X = 20;
const LAYOUT_MARGIN_Y = 56;
const SNAP_THRESHOLD = 8;

function getEffectiveBlockHeight(blk, rect) {
  return blk?.collapsed ? 38 : rect.h;
}

function renderAlignGuides(guides) {
  const layer = document.getElementById("alignGuidesLayer");
  if (!layer) return;
  if (!guides || guides.length === 0) {
    layer.innerHTML = "";
    return;
  }
  layer.innerHTML = guides
    .map((g) => {
      if (g.axis === "x") {
        return `<div class="align-guide-line vertical" style="left:${Math.round(g.pos)}px;top:${Math.round(g.start)}px;height:${Math.max(16, Math.round(g.end - g.start))}px;"></div>`;
      }
      return `<div class="align-guide-line horizontal" style="top:${Math.round(g.pos)}px;left:${Math.round(g.start)}px;width:${Math.max(16, Math.round(g.end - g.start))}px;"></div>`;
    })
    .join("");
}

function clearAlignGuides() {
  renderAlignGuides([]);
}

function computeAlignedRect(activeId, candidate, baseRects, blocksById, mode = "move", resizeDir = "se") {
  const rect = { ...candidate };
  const activeBlk = blocksById.get(activeId);
  const activeH = getEffectiveBlockHeight(activeBlk, rect);
  const guides = [];

  if (mode === "move") {
    rect.x = Math.max(LAYOUT_MARGIN_X, rect.x);
    rect.y = Math.max(LAYOUT_MARGIN_Y, rect.y);

    let bestDx = null;
    let bestXGuide = null;
    let bestDy = null;
    let bestYGuide = null;

    const considerX = (delta, guide) => {
      if (Math.abs(delta) <= SNAP_THRESHOLD && (bestDx === null || Math.abs(delta) < Math.abs(bestDx))) {
        bestDx = delta;
        bestXGuide = guide;
      }
    };
    const considerY = (delta, guide) => {
      if (Math.abs(delta) <= SNAP_THRESHOLD && (bestDy === null || Math.abs(delta) < Math.abs(bestDy))) {
        bestDy = delta;
        bestYGuide = guide;
      }
    };

    // Snap to canvas safe margins
    considerX(LAYOUT_MARGIN_X - rect.x, { axis: "x", pos: LAYOUT_MARGIN_X, start: Math.max(0, rect.y - 16), end: rect.y + activeH + 16 });
    considerY(LAYOUT_MARGIN_Y - rect.y, { axis: "y", pos: LAYOUT_MARGIN_Y, start: Math.max(0, rect.x - 16), end: rect.x + rect.w + 16 });

    const cLeft = rect.x;
    const cRight = rect.x + rect.w;
    const cCenterX = rect.x + rect.w / 2;
    const cTop = rect.y;
    const cBottom = rect.y + activeH;
    const cCenterY = rect.y + activeH / 2;

    for (const [id, o] of baseRects.entries()) {
      if (id === activeId) continue;
      const ob = blocksById.get(id);
      const oh = getEffectiveBlockHeight(ob, o);
      const oLeft = o.x;
      const oRight = o.x + o.w;
      const oCenterX = o.x + o.w / 2;
      const oTop = o.y;
      const oBottom = o.y + oh;
      const oCenterY = o.y + oh / 2;

      const spanYStart = Math.min(cTop, oTop) - 10;
      const spanYEnd = Math.max(cBottom, oBottom) + 10;
      const spanXStart = Math.min(cLeft, oLeft) - 10;
      const spanXEnd = Math.max(cRight, oRight) + 10;

      // Vertical alignment (X axis): edges, centers, and clean LAYOUT_GAP spacing
      considerX(oLeft - cLeft, { axis: "x", pos: oLeft, start: spanYStart, end: spanYEnd });
      considerX(oRight - cRight, { axis: "x", pos: oRight, start: spanYStart, end: spanYEnd });
      considerX(oCenterX - cCenterX, { axis: "x", pos: oCenterX, start: spanYStart, end: spanYEnd });
      considerX(oRight + LAYOUT_GAP - cLeft, { axis: "x", pos: oRight + LAYOUT_GAP, start: spanYStart, end: spanYEnd });
      considerX(oLeft - LAYOUT_GAP - cRight, { axis: "x", pos: oLeft - LAYOUT_GAP, start: spanYStart, end: spanYEnd });

      // Horizontal alignment (Y axis): edges, centers, and clean LAYOUT_GAP spacing
      considerY(oTop - cTop, { axis: "y", pos: oTop, start: spanXStart, end: spanXEnd });
      considerY(oBottom - cBottom, { axis: "y", pos: oBottom, start: spanXStart, end: spanXEnd });
      considerY(oCenterY - cCenterY, { axis: "y", pos: oCenterY, start: spanXStart, end: spanXEnd });
      considerY(oBottom + LAYOUT_GAP - cTop, { axis: "y", pos: oBottom + LAYOUT_GAP, start: spanXStart, end: spanXEnd });
      considerY(oTop - LAYOUT_GAP - cBottom, { axis: "y", pos: oTop - LAYOUT_GAP, start: spanXStart, end: spanXEnd });
    }

    if (bestDx !== null) {
      rect.x = Math.max(LAYOUT_MARGIN_X, Math.round(rect.x + bestDx));
      if (bestXGuide) guides.push(bestXGuide);
    }
    if (bestDy !== null) {
      rect.y = Math.max(LAYOUT_MARGIN_Y, Math.round(rect.y + bestDy));
      if (bestYGuide) guides.push(bestYGuide);
    }
    return { rect, guides };
  }

  // Resize alignment
  let bestDw = null;
  let bestWGuide = null;
  let bestDh = null;
  let bestHGuide = null;

  const cLeft = rect.x;
  const cRight = rect.x + rect.w;
  const cTop = rect.y;
  const cBottom = rect.y + rect.h;

  for (const [id, o] of baseRects.entries()) {
    if (id === activeId) continue;
    const ob = blocksById.get(id);
    const oh = getEffectiveBlockHeight(ob, o);
    const spanYStart = Math.min(cTop, o.y) - 10;
    const spanYEnd = Math.max(cBottom, o.y + oh) + 10;
    const spanXStart = Math.min(cLeft, o.x) - 10;
    const spanXEnd = Math.max(cRight, o.x + o.w) + 10;

    if (resizeDir.includes("e")) {
      for (const targetRight of [o.x + o.w, o.x - LAYOUT_GAP]) {
        const dw = targetRight - cRight;
        if (Math.abs(dw) <= SNAP_THRESHOLD && rect.w + dw >= 180 && (bestDw === null || Math.abs(dw) < Math.abs(bestDw))) {
          bestDw = dw;
          bestWGuide = { axis: "x", pos: targetRight, start: spanYStart, end: spanYEnd };
        }
      }
    }
    if (resizeDir.includes("s")) {
      for (const targetBottom of [o.y + oh, o.y - LAYOUT_GAP]) {
        const dh = targetBottom - cBottom;
        if (Math.abs(dh) <= SNAP_THRESHOLD && rect.h + dh >= 100 && (bestDh === null || Math.abs(dh) < Math.abs(bestDh))) {
          bestDh = dh;
          bestHGuide = { axis: "y", pos: targetBottom, start: spanXStart, end: spanXEnd };
        }
      }
    }
  }

  if (bestDw !== null) {
    rect.w = Math.max(180, Math.round(rect.w + bestDw));
    if (bestWGuide) guides.push(bestWGuide);
  }
  if (bestDh !== null) {
    rect.h = Math.max(100, Math.round(rect.h + bestDh));
    if (bestHGuide) guides.push(bestHGuide);
  }
  return { rect, guides };
}

function resolveSpatialCollisions(activeId, activeRect, baseRects, blocksById, { pushActiveOffLocked = true } = {}) {
  const rects = new Map();
  for (const [id, r] of baseRects.entries()) {
    rects.set(id, { ...r });
  }
  rects.set(activeId, { ...activeRect });

  const ids = Array.from(rects.keys());
  const orderedIds = [activeId, ...ids.filter((id) => id !== activeId)];

  const overlaps = (a, b, hA, hB) =>
    a.x < b.x + b.w + LAYOUT_GAP &&
    a.x + a.w + LAYOUT_GAP > b.x &&
    a.y < b.y + hB + LAYOUT_GAP &&
    a.y + hA + LAYOUT_GAP > b.y;

  const pushMoverClearOfAnchor = (moverRect, moverH, anchorRect, anchorH) => {
    const candidates = [
      { axis: "x", delta: anchorRect.x + anchorRect.w + LAYOUT_GAP - moverRect.x, valid: true },
      {
        axis: "x",
        delta: anchorRect.x - LAYOUT_GAP - moverRect.w - moverRect.x,
        valid: anchorRect.x - LAYOUT_GAP - moverRect.w >= LAYOUT_MARGIN_X,
      },
      { axis: "y", delta: anchorRect.y + anchorH + LAYOUT_GAP - moverRect.y, valid: true },
      {
        axis: "y",
        delta: anchorRect.y - LAYOUT_GAP - moverH - moverRect.y,
        valid: anchorRect.y - LAYOUT_GAP - moverH >= LAYOUT_MARGIN_Y,
      },
    ];
    const valid = candidates.filter((c) => c.valid);
    valid.sort((a, b) => Math.abs(a.delta) - Math.abs(b.delta));
    const best = valid[0] || candidates[0];
    if (best.axis === "x") {
      moverRect.x = Math.max(LAYOUT_MARGIN_X, Math.round(moverRect.x + best.delta));
    } else {
      moverRect.y = Math.max(LAYOUT_MARGIN_Y, Math.round(moverRect.y + best.delta));
    }
  };

  for (let pass = 0; pass < 16; pass++) {
    let changed = false;
    for (let i = 0; i < orderedIds.length; i++) {
      const idA = orderedIds[i];
      for (let j = i + 1; j < orderedIds.length; j++) {
        const idB = orderedIds[j];
        const rA = rects.get(idA);
        const rB = rects.get(idB);
        const bA = blocksById.get(idA);
        const bB = blocksById.get(idB);
        const hA = getEffectiveBlockHeight(bA, rA);
        const hB = getEffectiveBlockHeight(bB, rB);
        if (!overlaps(rA, rB, hA, hB)) continue;

        const lockedA = Boolean(bA?.userLocked);
        const lockedB = Boolean(bB?.userLocked);

        let moverId = null;
        let anchorId = null;

        if (idA === activeId) {
          if (lockedB) {
            if (!pushActiveOffLocked) continue;
            moverId = idA;
            anchorId = idB;
          } else {
            moverId = idB;
            anchorId = idA;
          }
        } else if (idB === activeId) {
          if (lockedA) {
            if (!pushActiveOffLocked) continue;
            moverId = idB;
            anchorId = idA;
          } else {
            moverId = idA;
            anchorId = idB;
          }
        } else {
          if (lockedA && lockedB) continue;
          if (lockedA) {
            moverId = idB;
            anchorId = idA;
          } else if (lockedB) {
            moverId = idA;
            anchorId = idB;
          } else {
            moverId = idB;
            anchorId = idA;
          }
        }

        const mRect = rects.get(moverId);
        const aRect = rects.get(anchorId);
        const mH = getEffectiveBlockHeight(blocksById.get(moverId), mRect);
        const aH = getEffectiveBlockHeight(blocksById.get(anchorId), aRect);
        const prevX = mRect.x;
        const prevY = mRect.y;
        pushMoverClearOfAnchor(mRect, mH, aRect, aH);
        if (mRect.x !== prevX || mRect.y !== prevY) {
          changed = true;
        }
      }
    }
    if (!changed) break;
  }

  const displaced = new Map();
  for (const [id, r] of rects.entries()) {
    const orig = baseRects.get(id);
    if (!orig) continue;
    if (r.x !== orig.x || r.y !== orig.y || r.w !== orig.w || r.h !== orig.h) {
      displaced.set(id, r);
    }
  }
  return { activeRect: rects.get(activeId), rects, displaced };
}

function applyPreviewRectsToDom(canvas, activeId, rects, baseRects, excludeIds = null) {
  for (const [id, r] of rects.entries()) {
    if (id === activeId || (excludeIds && excludeIds.has(id))) continue;
    const el = canvas.querySelector(`.block-card[data-block-id="${CSS.escape(id)}"]`);
    if (!el) continue;
    el.style.left = `${r.x}px`;
    el.style.top = `${r.y}px`;
    const orig = baseRects.get(id);
    const isPushed = Boolean(orig && (r.x !== orig.x || r.y !== orig.y));
    el.classList.toggle("is-pushed", isPushed);
  }
}

const FUSE_SNAP_THRESHOLD = 28;

function findFuseSnapCandidate(activeId, rawRect, baseRects, blocksById) {
  const activeBlk = blocksById.get(activeId);
  const aH = getEffectiveBlockHeight(activeBlk, rawRect);
  let best = null;

  for (const [otherId, o] of baseRects.entries()) {
    if (otherId === activeId) continue;
    const ob = blocksById.get(otherId);
    const oH = getEffectiveBlockHeight(ob, o);

    const vOverlap = Math.min(rawRect.y + aH, o.y + oH) - Math.max(rawRect.y, o.y);
    const hOverlap = Math.min(rawRect.x + rawRect.w, o.x + o.w) - Math.max(rawRect.x, o.x);

    if (vOverlap >= 40) {
      // Snap active left edge to other's right edge
      const distR = Math.abs(rawRect.x - (o.x + o.w));
      if (distR <= FUSE_SNAP_THRESHOLD && (!best || distR < best.dist)) {
        const snappedY = Math.abs(rawRect.y - o.y) <= 14 ? o.y : rawRect.y;
        const seamStart = Math.max(snappedY, o.y);
        const seamEnd = Math.min(snappedY + aH, o.y + oH);
        best = {
          dist: distR,
          targetId: otherId,
          side: "right",
          rect: { ...rawRect, x: o.x + o.w, y: Math.max(LAYOUT_MARGIN_Y, snappedY) },
          seam: { orientation: "vertical", x: o.x + o.w - 2, y: seamStart + 4, len: Math.max(24, seamEnd - seamStart - 8) },
        };
      }
      // Snap active right edge to other's left edge
      const distL = Math.abs(rawRect.x + rawRect.w - o.x);
      if (distL <= FUSE_SNAP_THRESHOLD && o.x - rawRect.w >= LAYOUT_MARGIN_X && (!best || distL < best.dist)) {
        const snappedY = Math.abs(rawRect.y - o.y) <= 14 ? o.y : rawRect.y;
        const seamStart = Math.max(snappedY, o.y);
        const seamEnd = Math.min(snappedY + aH, o.y + oH);
        best = {
          dist: distL,
          targetId: otherId,
          side: "left",
          rect: { ...rawRect, x: o.x - rawRect.w, y: Math.max(LAYOUT_MARGIN_Y, snappedY) },
          seam: { orientation: "vertical", x: o.x - 2, y: seamStart + 4, len: Math.max(24, seamEnd - seamStart - 8) },
        };
      }
    }

    if (hOverlap >= 40) {
      // Snap active top edge to other's bottom edge
      const distB = Math.abs(rawRect.y - (o.y + oH));
      if (distB <= FUSE_SNAP_THRESHOLD && (!best || distB < best.dist)) {
        const snappedX = Math.abs(rawRect.x - o.x) <= 14 ? o.x : rawRect.x;
        const seamStart = Math.max(snappedX, o.x);
        const seamEnd = Math.min(snappedX + rawRect.w, o.x + o.w);
        best = {
          dist: distB,
          targetId: otherId,
          side: "bottom",
          rect: { ...rawRect, x: Math.max(LAYOUT_MARGIN_X, snappedX), y: o.y + oH },
          seam: { orientation: "horizontal", x: seamStart + 4, y: o.y + oH - 2, len: Math.max(24, seamEnd - seamStart - 8) },
        };
      }
      // Snap active bottom edge to other's top edge
      const distT = Math.abs(rawRect.y + aH - o.y);
      if (distT <= FUSE_SNAP_THRESHOLD && o.y - aH >= LAYOUT_MARGIN_Y && (!best || distT < best.dist)) {
        const snappedX = Math.abs(rawRect.x - o.x) <= 14 ? o.x : rawRect.x;
        const seamStart = Math.max(snappedX, o.x);
        const seamEnd = Math.min(snappedX + rawRect.w, o.x + o.w);
        best = {
          dist: distT,
          targetId: otherId,
          side: "top",
          rect: { ...rawRect, x: Math.max(LAYOUT_MARGIN_X, snappedX), y: o.y - aH },
          seam: { orientation: "horizontal", x: seamStart + 4, y: o.y - 2, len: Math.max(24, seamEnd - seamStart - 8) },
        };
      }
    }
  }

  return best;
}

function renderFusePreviewSeam(seam) {
  const layer = document.getElementById("alignGuidesLayer");
  if (!layer) return;
  layer.querySelectorAll(".fuse-preview-seam").forEach((el) => el.remove());
  if (!seam) return;
  const el = document.createElement("div");
  el.className = `fuse-preview-seam ${seam.orientation}`;
  if (seam.orientation === "vertical") {
    el.style.left = `${Math.round(seam.x)}px`;
    el.style.top = `${Math.round(seam.y)}px`;
    el.style.width = "4px";
    el.style.height = `${Math.round(seam.len)}px`;
  } else {
    el.style.left = `${Math.round(seam.x)}px`;
    el.style.top = `${Math.round(seam.y)}px`;
    el.style.width = `${Math.round(seam.len)}px`;
    el.style.height = "4px";
  }
  layer.appendChild(el);
}

function clearFusePreviewSeam() {
  renderFusePreviewSeam(null);
}

function wireCanvasSpatialPointerEvents() {
  const canvas = document.getElementById("spatialCanvas");
  const marqueeBox = document.getElementById("marqueeBox");
  const marqueeSizeTag = document.getElementById("marqueeSizeTag");
  const draftCard = document.getElementById("inlineDraftCard");

  draftCard.addEventListener("mousedown", (e) => e.stopPropagation());

  canvas.addEventListener("mousedown", (e) => {
    if (e.button !== 0) return;
    if (e.target.closest(".block-card") || e.target.closest(".inline-draft-card")) return;
    hideInlineDraft();

    if (appState.selectedBlockId || appState.openPatchPopoverBlockId) {
      appState.selectedBlockId = null;
      appState.openPatchPopoverBlockId = null;
      renderCanvas();
    }

    const bounds = canvas.getBoundingClientRect();
    const startX = Math.max(0, Math.round(e.clientX - bounds.left));
    const startY = Math.max(0, Math.round(e.clientY - bounds.top));

    canvas.classList.add("canvas-interacting");
    marqueeBox.style.left = `${startX}px`;
    marqueeBox.style.top = `${startY}px`;
    marqueeBox.style.width = "0px";
    marqueeBox.style.height = "0px";
    marqueeBox.style.display = "block";
    marqueeSizeTag.textContent = "0×0";

    appState.interaction = {
      type: "marquee",
      startX,
      startY,
      curX: startX,
      curY: startY,
      curW: 0,
      curH: 0,
    };
  });

  window.addEventListener("mousemove", (e) => {
    const act = appState.interaction;
    if (!act) return;

    if (act.type === "marquee") {
      const bounds = canvas.getBoundingClientRect();
      const px = Math.max(0, Math.round(e.clientX - bounds.left));
      const py = Math.max(0, Math.round(e.clientY - bounds.top));
      const x = Math.min(act.startX, px);
      const y = Math.min(act.startY, py);
      const w = Math.abs(px - act.startX);
      const h = Math.abs(py - act.startY);
      act.curX = x;
      act.curY = y;
      act.curW = w;
      act.curH = h;
      marqueeBox.style.left = `${x}px`;
      marqueeBox.style.top = `${y}px`;
      marqueeBox.style.width = `${w}px`;
      marqueeBox.style.height = `${h}px`;
      marqueeSizeTag.textContent = `${w}×${h}`;
      return;
    }

    if (act.type === "move") {
      const dx = Math.round(e.clientX - act.startClientX);
      const dy = Math.round(e.clientY - act.startClientY);
      if (Math.abs(dx) >= 3 || Math.abs(dy) >= 3) act.moved = true;

      // Linked fused-group drag: translate all members together seamlessly
      if (act.movingGroupIds && act.movingGroupIds.length > 1) {
        let minDx = dx;
        let minDy = dy;
        for (const mid of act.movingGroupIds) {
          const br = act.baseRects.get(mid);
          if (!br) continue;
          if (br.x + minDx < LAYOUT_MARGIN_X) minDx = LAYOUT_MARGIN_X - br.x;
          if (br.y + minDy < LAYOUT_MARGIN_Y) minDy = LAYOUT_MARGIN_Y - br.y;
        }
        act.groupDx = minDx;
        act.groupDy = minDy;
        act.curX = act.origX + minDx;
        act.curY = act.origY + minDy;
        const previewBlocks = [];
        for (const [id, br] of act.baseRects.entries()) {
          if (act.movingGroupIds.includes(id)) {
            const nx = br.x + minDx;
            const ny = br.y + minDy;
            const el = canvas.querySelector(`.block-card[data-block-id="${CSS.escape(id)}"]`);
            if (el) {
              el.style.left = `${nx}px`;
              el.style.top = `${ny}px`;
            }
            previewBlocks.push({ id, rect: { ...br, x: nx, y: ny } });
          } else {
            previewBlocks.push({ id, rect: br });
          }
        }
        clearAlignGuides();
        clearFusePreviewSeam();
        updateCanvasExtent(previewBlocks);
        return;
      }

      const rawRect = {
        x: Math.max(LAYOUT_MARGIN_X, act.origX + dx),
        y: Math.max(LAYOUT_MARGIN_Y, act.origY + dy),
        w: act.block.rect.w,
        h: act.block.rect.h,
      };

      // Hold Shift while dragging near a sibling edge to magnetically fuse (0px gap)
      if (e.shiftKey) {
        const candidate = findFuseSnapCandidate(act.block.id, rawRect, act.baseRects, act.blocksById);
        if (candidate) {
          act.fuseCandidate = candidate;
          act.curX = candidate.rect.x;
          act.curY = candidate.rect.y;
          act.card.style.left = `${act.curX}px`;
          act.card.style.top = `${act.curY}px`;
          clearAlignGuides();
          renderFusePreviewSeam(candidate.seam);
          applyPreviewRectsToDom(canvas, act.block.id, act.baseRects, act.baseRects);
          return;
        }
      }

      act.fuseCandidate = null;
      clearFusePreviewSeam();
      const { rect: alignedRect, guides } = computeAlignedRect(
        act.block.id,
        rawRect,
        act.baseRects,
        act.blocksById,
        "move"
      );
      act.curX = alignedRect.x;
      act.curY = alignedRect.y;
      act.card.style.left = `${act.curX}px`;
      act.card.style.top = `${act.curY}px`;
      renderAlignGuides(guides);
      const resolved = resolveSpatialCollisions(
        act.block.id,
        alignedRect,
        act.baseRects,
        act.blocksById,
        { pushActiveOffLocked: false }
      );
      applyPreviewRectsToDom(canvas, act.block.id, resolved.rects, act.baseRects);
      updateCanvasExtent(Array.from(resolved.rects.entries()).map(([id, rect]) => ({ id, rect })));
      return;
    }

    if (act.type === "resize") {
      const dx = Math.round(e.clientX - act.startClientX);
      const dy = Math.round(e.clientY - act.startClientY);
      if (Math.abs(dx) >= 2 || Math.abs(dy) >= 2) act.moved = true;
      const rawRect = {
        x: act.block.rect.x,
        y: act.block.rect.y,
        w: act.dir.includes("e") ? Math.max(180, act.origW + dx) : act.origW,
        h: act.dir.includes("s") ? Math.max(100, act.origH + dy) : act.origH,
      };
      const { rect: alignedRect, guides } = computeAlignedRect(
        act.block.id,
        rawRect,
        act.baseRects,
        act.blocksById,
        "resize",
        act.dir
      );
      act.curW = alignedRect.w;
      act.curH = alignedRect.h;
      act.card.style.width = `${act.curW}px`;
      act.card.style.height = `${act.curH}px`;
      act.badge.textContent = `${act.curW}×${act.curH}`;
      renderAlignGuides(guides);
      const resolved = resolveSpatialCollisions(
        act.block.id,
        alignedRect,
        act.baseRects,
        act.blocksById,
        { pushActiveOffLocked: false }
      );
      applyPreviewRectsToDom(canvas, act.block.id, resolved.rects, act.baseRects);
      updateCanvasExtent(Array.from(resolved.rects.entries()).map(([id, rect]) => ({ id, rect })));
    }
  });

  window.addEventListener("mouseup", async () => {
    const act = appState.interaction;
    if (!act) return;
    appState.interaction = null;
    canvas.classList.remove("canvas-interacting");
    clearAlignGuides();
    clearFusePreviewSeam();
    canvas.querySelectorAll(".block-card.is-pushed").forEach((el) => el.classList.remove("is-pushed"));

    if (act.type === "marquee") {
      marqueeBox.style.display = "none";
      if (act.curW >= 24 && act.curH >= 24) {
        showInlineDraft({
          x: act.curX,
          y: act.curY,
          w: Math.max(200, act.curW),
          h: Math.max(120, act.curH),
        });
      }
      return;
    }

    if (act.type === "move") {
      for (const mid of act.movingGroupIds || [act.block.id]) {
        const mCard = canvas.querySelector(`.block-card[data-block-id="${CSS.escape(mid)}"]`);
        mCard?.classList.remove("is-dragging");
      }
      if (act.moved) {
        if (act.tearOff) {
          unfuseBlock(act.block.id);
        }

        // Case 1: Linked fused-group move
        if (act.movingGroupIds && act.movingGroupIds.length > 1) {
          const gDx = act.groupDx || 0;
          const gDy = act.groupDy || 0;
          const updates = act.movingGroupIds
            .map((id) => {
              const br = act.baseRects.get(id);
              if (!br) return null;
              return { blockId: id, rect: { x: br.x + gDx, y: br.y + gDy, w: br.w, h: br.h } };
            })
            .filter(Boolean);
          if (updates.length > 0) {
            await sendUserAction({
              type: "set_rects",
              primaryBlockId: act.block.id,
              updates,
            });
          }
          return;
        }

        // Case 2: Shift-drag magnetic fuse commit (flush 0px seam with target)
        if (act.fuseCandidate) {
          const targetId = act.fuseCandidate.targetId;
          fuseBlocks(act.block.id, targetId);
          await sendUserAction({
            type: "set_rect",
            blockId: act.block.id,
            rect: {
              x: act.fuseCandidate.rect.x,
              y: act.fuseCandidate.rect.y,
              w: act.block.rect.w,
              h: act.block.rect.h,
            },
          });
          return;
        }

        // Case 3: Standard aligned + collision-resolved single move
        const activeRect = { x: act.curX, y: act.curY, w: act.block.rect.w, h: act.block.rect.h };
        const resolved = resolveSpatialCollisions(
          act.block.id,
          activeRect,
          act.baseRects,
          act.blocksById,
          { pushActiveOffLocked: true }
        );
        act.card.style.left = `${resolved.activeRect.x}px`;
        act.card.style.top = `${resolved.activeRect.y}px`;
        applyPreviewRectsToDom(canvas, act.block.id, resolved.rects, act.baseRects);
        canvas.querySelectorAll(".block-card.is-pushed").forEach((el) => el.classList.remove("is-pushed"));

        const updates = Array.from(resolved.displaced.entries()).map(([blockId, r]) => ({
          blockId,
          rect: { x: r.x, y: r.y, w: r.w, h: r.h },
        }));
        if (updates.length > 1) {
          await sendUserAction({
            type: "set_rects",
            primaryBlockId: act.block.id,
            updates,
          });
        } else {
          await sendUserAction({
            type: "set_rect",
            blockId: act.block.id,
            rect: { x: resolved.activeRect.x, y: resolved.activeRect.y, w: resolved.activeRect.w, h: resolved.activeRect.h },
          });
        }
      }
      return;
    }

    if (act.type === "resize") {
      act.card.classList.remove("is-resizing");
      act.badge?.remove();
      if (act.moved) {
        const activeRect = { x: act.block.rect.x, y: act.block.rect.y, w: act.curW, h: act.curH };
        const resolved = resolveSpatialCollisions(
          act.block.id,
          activeRect,
          act.baseRects,
          act.blocksById,
          { pushActiveOffLocked: true }
        );
        act.card.style.left = `${resolved.activeRect.x}px`;
        act.card.style.top = `${resolved.activeRect.y}px`;
        act.card.style.width = `${resolved.activeRect.w}px`;
        act.card.style.height = `${resolved.activeRect.h}px`;
        applyPreviewRectsToDom(canvas, act.block.id, resolved.rects, act.baseRects);
        canvas.querySelectorAll(".block-card.is-pushed").forEach((el) => el.classList.remove("is-pushed"));

        const updates = Array.from(resolved.displaced.entries()).map(([blockId, r]) => ({
          blockId,
          rect: { x: r.x, y: r.y, w: r.w, h: r.h },
        }));
        if (updates.length > 1) {
          await sendUserAction({
            type: "set_rects",
            primaryBlockId: act.block.id,
            updates,
          });
        } else {
          await sendUserAction({
            type: "set_rect",
            blockId: act.block.id,
            rect: { x: resolved.activeRect.x, y: resolved.activeRect.y, w: resolved.activeRect.w, h: resolved.activeRect.h },
          });
        }
      }
    }
  });

  const submitInlineDraft = async () => {
    if (!appState.pendingDrawRect || appState.busy) return;
    const rect = appState.pendingDrawRect;
    const ta = document.getElementById("inlineDraftInput");
    const rawVal = ta.value.trim();
    const val = rawVal || "根据当前使命在这个选区生成最合适的内容";
    ta.disabled = true;
    const btn = document.getElementById("draftSubmitBtn");
    btn.disabled = true;
    btn.textContent = "分析中…";

    try {
      const neg = await apiJson("/api/negotiate", {
        method: "POST",
        body: JSON.stringify({
          rect,
          message: val,
          llmConfig: loadLlmConfig(),
        }),
      });
      if (neg.status === "negotiating" && neg.needsNegotiation) {
        ta.disabled = false;
        btn.disabled = false;
        btn.textContent = "生成 ↵";
        appState.negotiation = {
          ...neg,
          rect,
          selectedTier: neg.recommendedTier || "L1",
          busy: false,
          lockNotice: "",
        };
        renderNegotiateView();
        return;
      }
    } catch {
      // Fallback to direct 1-shot turn if negotiate endpoint is unavailable
    }

    await triggerTurn({
      kind: "draw_region",
      rect,
      value: val,
    });
    hideInlineDraft();
  };

  document.getElementById("draftSubmitBtn").addEventListener("click", submitInlineDraft);
  document.getElementById("inlineDraftInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submitInlineDraft();
    } else if (e.key === "Escape") {
      hideInlineDraft();
    }
  });

  document.getElementById("negCloseBtn")?.addEventListener("click", hideInlineDraft);
  document.getElementById("negotiateFollowupSendBtn")?.addEventListener("click", sendNegotiationFollowup);
  document.getElementById("negotiateFollowupInput")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendNegotiationFollowup();
    } else if (e.key === "Escape") {
      hideInlineDraft();
    }
  });

  let localIdSeq = 0;
  const nextShortId = () =>
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().slice(0, 8)
      : `${Date.now().toString(36)}_${(++localIdSeq).toString(36)}`;

  document.getElementById("draftToSlotBtn").addEventListener("click", async () => {
    if (!appState.pendingDrawRect) return;
    const rect = appState.pendingDrawRect;
    const promptText = document.getElementById("inlineDraftInput").value.trim() || "在此区域输入内容：";
    hideInlineDraft();
    const id = `blk_slot_${nextShortId()}`;
    await sendUserAction({
      type: "create_block",
      block: {
        id,
        title: "自定义输入槽",
        kind: "input_slot",
        rect,
        inputSlotSpec: {
          slotId: `slot_${id}`,
          inputType: "text",
          prompt: promptText,
          placeholder: "在此输入...",
          submitLabel: "提交",
        },
      },
    });
  });

  document.getElementById("draftToNoteBtn").addEventListener("click", async () => {
    if (!appState.pendingDrawRect) return;
    const rect = appState.pendingDrawRect;
    const md = document.getElementById("inlineDraftInput").value.trim() || "空白笔记块";
    hideInlineDraft();
    const id = `blk_note_${nextShortId()}`;
    await sendUserAction({
      type: "create_block",
      block: {
        id,
        title: "笔记",
        kind: "content",
        rect,
        contentSpec: { markdown: md },
      },
    });
  });

  document.getElementById("draftCancelBtn").addEventListener("click", hideInlineDraft);
}

function wireStaticEvents() {
  document.getElementById("toggleEditModeBtn")?.addEventListener("click", () => {
    appState.editMode = !appState.editMode;
    if (!appState.editMode) {
      appState.openPatchPopoverBlockId = null;
    }
    renderFloatingBar();
    renderCanvas();
  });

  window.addEventListener("keydown", (e) => {
    if (e.altKey && (e.key === "e" || e.key === "E")) {
      e.preventDefault();
      appState.editMode = !appState.editMode;
      if (!appState.editMode) {
        appState.openPatchPopoverBlockId = null;
      }
      renderFloatingBar();
      renderCanvas();
      return;
    }
    if (e.key === "Escape") {
      if (appState.blockChat.open) {
        closeBlockChat();
        return;
      }
      const draftCard = document.getElementById("inlineDraftCard");
      if (draftCard && !draftCard.classList.contains("hidden")) {
        hideInlineDraft();
        return;
      }
      if (appState.selectedBlockId || appState.openPatchPopoverBlockId) {
        appState.selectedBlockId = null;
        appState.openPatchPopoverBlockId = null;
        renderCanvas();
      }
    }
  });

  document.getElementById("bcCloseBtn")?.addEventListener("click", closeBlockChat);
  document.getElementById("bcClearBtn")?.addEventListener("click", clearBlockChat);
  document.getElementById("bcSendBtn")?.addEventListener("click", () => sendBlockChatMessage());
  document.getElementById("bcInput")?.addEventListener("input", (e) => {
    if (appState.blockChat.blockId) {
      appState.blockChatDrafts[appState.blockChat.blockId] = e.target.value;
    }
  });
  document.getElementById("bcInput")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendBlockChatMessage();
    } else if (e.key === "Escape") {
      e.preventDefault();
      closeBlockChat();
    }
  });
  document.querySelectorAll(".bc-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      const prompt = chip.dataset.bcPrompt || "";
      if (!prompt) return;
      sendBlockChatMessage(prompt);
    });
  });

  window.addEventListener("resize", () => {
    if (appState.blockChat.open && appState.blockChat.blockId) {
      positionBlockChatPopover(appState.blockChat.blockId);
    }
  });

  document.getElementById("missionSelect").addEventListener("change", async (e) => {
    closeBlockChat();
    hideRefineToast();
    appState.lastGuardReport = null;
    appState.pendingBufferedSignal = null;
    appState.pendingSuggestSignal = null;
    appState.selectedBlockId = null;
    appState.openPatchPopoverBlockId = null;
    hideInlineDraft();
    appState.serverState = await apiJson("/api/missions/select", {
      method: "POST",
      body: JSON.stringify({ missionId: e.target.value }),
    });
    await syncPracticeFromServerState({ forceQuestionSync: false });
    broadcastPoolSync(appState.serverState?.pool);
    renderAll();
  });

  document.getElementById("quickRollbackBtn").addEventListener("click", async () => {
    const frames = appState.serverState?.mission?.frames || [];
    if (frames.length <= 1) return;
    const curId = appState.serverState.mission.activeFrameId;
    const curIdx = frames.findIndex((f) => f.frameId === curId);
    const prevIdx = curIdx > 0 ? curIdx - 1 : frames.length - 2;
    if (prevIdx < 0) return;
    appState.serverState = await apiJson("/api/rollback", {
      method: "POST",
      body: JSON.stringify({ frameId: frames[prevIdx].frameId }),
    });
    appState.lastGuardReport = null;
    await syncPracticeFromServerState({ forceQuestionSync: false });
    broadcastPoolSync(appState.serverState?.pool);
    renderAll();
  });

  document.getElementById("toggleDrawerBtn").addEventListener("click", () => {
    appState.drawerOpen = !appState.drawerOpen;
    renderDrawer();
  });
  document.getElementById("closeDrawerBtn").addEventListener("click", () => {
    appState.drawerOpen = false;
    renderDrawer();
  });
  document.getElementById("llmPillBtn").addEventListener("click", () => {
    appState.drawerOpen = true;
    appState.activeTab = "model";
    renderDrawer();
  });

  document.querySelectorAll(".drawer-tabs .tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      appState.activeTab = btn.dataset.tab;
      renderDrawer();
    });
  });

  document.getElementById("newChildSpaceBtn")?.addEventListener("click", async () => {
    const parentId = appState.serverState?.activeMissionId;
    if (!parentId) return;
    const parentName = appState.serverState?.mission?.name || "Space";
    const res = await apiJson(`/api/spaces/${encodeURIComponent(parentId)}/children`, {
      method: "POST",
      body: JSON.stringify({ title: `${parentName.slice(0, 14)} · 子空间` }),
    });
    appState.serverState = res.state;
    appState.selectedBlockId = null;
    renderAll();
  });

  const importModal = document.getElementById("importUrlModal");
  document.getElementById("importUrlBtn")?.addEventListener("click", () => {
    document.getElementById("importUrlInput").value = "http://127.0.0.1:4173";
    document.getElementById("importSpaceTitleInput").value = "";
    importModal?.classList.remove("hidden");
  });
  document.getElementById("closeImportUrlBtn")?.addEventListener("click", () => importModal?.classList.add("hidden"));
  document.getElementById("importUrlConfirmBtn")?.addEventListener("click", async () => {
    const btn = document.getElementById("importUrlConfirmBtn");
    const url = document.getElementById("importUrlInput").value.trim();
    const layoutStyle = document.getElementById("importLayoutStyleSelect")?.value || "slice_1to1";
    const preferredTier = document.getElementById("importTierSelect").value;
    const title = document.getElementById("importSpaceTitleInput").value.trim();
    if (!url) return;
    const origText = btn.textContent;
    btn.disabled = true;
    btn.textContent = "解析导入中…";
    try {
      const res = await apiJson("/api/spaces/import-url", {
        method: "POST",
        body: JSON.stringify({ url, preferredTier, layoutStyle, title }),
      });
      appState.serverState = res.state;
      appState.selectedBlockId = null;
      importModal?.classList.add("hidden");
      renderAll();
    } catch (err) {
      alert(`导入失败: ${err.message}`);
    } finally {
      btn.disabled = false;
      btn.textContent = origText;
    }
  });

  const newMissionModal = document.getElementById("newMissionModal");
  document.getElementById("newMissionBtn").addEventListener("click", () => {
    document.getElementById("newMissionName").value = "";
    document.getElementById("newMissionGoal").value = "";
    newMissionModal.classList.remove("hidden");
  });
  document.getElementById("closeNewMissionBtn").addEventListener("click", () =>
    newMissionModal.classList.add("hidden")
  );
  document.getElementById("createMissionConfirmBtn").addEventListener("click", async () => {
    const name = document.getElementById("newMissionName").value.trim() || "新自由画布";
    const goalPrompt = document.getElementById("newMissionGoal").value.trim();
    appState.serverState = await apiJson("/api/missions", {
      method: "POST",
      body: JSON.stringify({ name, goalPrompt }),
    });
    newMissionModal.classList.add("hidden");
    renderAll();
  });

  const editModal = document.getElementById("editBlockModal");
  document.getElementById("closeEditBlockBtn").addEventListener("click", () => editModal.classList.add("hidden"));
  document.getElementById("saveEditBlockBtn").addEventListener("click", async () => {
    const blockId = document.getElementById("editBlockId").value;
    const title = document.getElementById("editBlockTitle").value;
    const bodyVal = document.getElementById("editBlockBody").value;
    const blk = appState.serverState.currentFrame.blocks.find((b) => b.id === blockId);
    const payload = { type: "edit_content", blockId, title };
    if (blk?.kind === "content") payload.markdown = bodyVal;
    if (blk?.kind === "status") payload.summary = bodyVal;
    if (blk?.kind === "input_slot") payload.prompt = bodyVal;
    await sendUserAction(payload);
    editModal.classList.add("hidden");
  });
}

wireStaticEvents();
wireCanvasSpatialPointerEvents();
refreshState().catch((err) => {
  alert(`初始化失败: ${err.message}`);
});
