import crypto from "node:crypto";
import { extractJsonPayload } from "./director.mjs";

function nowIso() {
  return new Date().toISOString();
}

const CROSS_WINDOW_RE =
  /练习室|左侧|主窗口|宿主页|原窗口|跨窗口|另一个窗口|控制面板|计时器|暂停|重置|归零|切题|下一题|上一题|醒目提醒|外挂|补丁|无损|升级|改造|重构|改源码|解锁|锁定|inject|patch|upgrade|overlay|timer|control|把.+改|给.+加/i;

const EXPOSED_SIGNAL_INTENT_RE = /计时|暂停|重置|归零|切题|下一题|上一题|控制面板|题目|timer|pause|reset|next|prev/i;
const VISUAL_OVERLAY_INTENT_RE = /醒目|提醒|横幅|徽标|角标|颜色|样式|皮肤|外挂|补丁|挂载|overlay|badge|banner/i;
const NATIVE_UPGRADE_INTENT_RE = /源码|原生|永久|重构|升级主|修改主|native|upgrade/i;

function resolveTargetBlock(blocks = [], message = "") {
  if (!Array.isArray(blocks) || blocks.length === 0) return null;
  const msg = String(message || "");
  const explicitMatch = blocks.find(
    (b) => (b.id && msg.includes(b.id)) || (b.title && msg.includes(b.title))
  );
  if (explicitMatch) return explicitMatch;

  const practiceRoom = blocks.find((b) => b.kind === "practice_room");
  if (practiceRoom && /练习室|左侧|主窗口|计时|切题|下一题|上一题|暂停|重置|提醒|控制/i.test(msg)) {
    return practiceRoom;
  }

  return practiceRoom || blocks.find((b) => b.userLocked) || blocks[0];
}

function buildOptions({ targetBlock, targetLocked, worldManifest }) {
  const hostInfo = worldManifest?.hostWindows?.find((w) => w.blockId === targetBlock?.id);
  const exposedTopics = (hostInfo?.exposedSignals || []).map((s) => s.topic);
  const signalText = exposedTopics.length
    ? `已暴露信号：${exposedTopics.slice(0, 4).join("、")}`
    : "通过共享底池读写";

  return [
    {
      tier: "L1",
      label: "L1 · 共享底池与暴露信号（0 延迟 / 0 Token）",
      description: `在选区生成伴随面板，直接通过 window.wb.signal.emit(...) 与 wb.pool 联动（${signalText}），完全不改动主窗口。`,
      allowed: true,
      requiresUnlock: false,
    },
    {
      tier: "L2",
      label: "L2 · 锁下无损外挂补丁（随子窗口生灭）",
      description: targetLocked
        ? "目标主窗口处于 🔒 锁定状态，但 L2 允许挂载随子窗口生命周期绑定的无损外挂补丁（原件字节不动，删除子窗口即自动摘除复原）。"
        : "向目标主窗口挂载随子窗口生命周期绑定的无损外挂补丁，不修改原件源码，删除子窗口即自动复原。",
      allowed: true,
      requiresUnlock: false,
    },
    {
      tier: "L3",
      label: "L3 · 显式解锁并升级主窗口源码",
      description: targetLocked
        ? "直接升级目标主窗口规格并追加原生扩展；当前主窗口处于 🔒 锁定状态，内核物理禁止 L3，需先由用户手动解锁（升级前自动保留快照可回滚）。"
        : "目标主窗口已解锁，可直接升级其原生能力并自动保存不可变快照（支持一键回滚）。",
      allowed: !targetLocked,
      requiresUnlock: targetLocked,
      ...(targetLocked
        ? {
            blockedReason: `目标区块「${targetBlock?.title || targetBlock?.id || "主窗口"}」处于 🔒 锁定状态，L3 升级已被内核物理拦截，需先手动解锁。`,
          }
        : {}),
    },
  ];
}

function buildDeterministicAssistantReply({
  isFollowUp,
  message,
  targetBlock,
  targetLocked,
  recommendedTier,
  worldManifest,
}) {
  const targetTitle = targetBlock?.title || targetBlock?.id || "主窗口";
  const hostWin = worldManifest?.hostWindows?.find((w) => w.blockId === targetBlock?.id);
  const exposedCount = hostWin?.exposedSignals?.length || 0;

  if (!isFollowUp) {
    const lockNote = targetLocked
      ? `检测到「${targetTitle}」当前处于 **🔒 锁定** 状态`
      : `检测到「${targetTitle}」当前处于 **🔓 已解锁** 状态`;
    const recText =
      recommendedTier === "L2"
        ? "建议采用 **L2（锁下无损外挂补丁）** 挂载醒目提醒，或同时配合 **L1（底池控制面板）**。"
        : recommendedTier === "L3"
          ? "当前已解锁，可选择 **L3（显式升级主窗口并留存快照）**，也可保留原件走 **L1/L2**。"
          : "建议优先采用 **L1（共享底池与已暴露信号直连）**，点击按钮 0 延迟、0 Token 直达宿主；若需在主窗口上叠加视觉提醒，可选择 **L2 无损外挂补丁**。";
    return `${lockNote}（已声明 ${exposedCount} 个暴露控制信号）。该需求涉及跨窗口控制或主窗口外观扩展，请确认实施层级：${recText}`;
  }

  if (/解锁|l3|升级|源码|改原/i.test(message)) {
    return targetLocked
      ? `「${targetTitle}」仍处于 **🔒 锁定** 状态，L3 源码升级会被服务端物理拦截（HTTP 423）。请先点击主窗口边缘的解锁按钮后再选 L3，或直接拍板 **L2 无损外挂补丁**（锁下可直接挂载，且随子窗口删除自动摘除）。`
      : `「${targetTitle}」已处于 **🔓 解锁** 状态！你现在可以直接拍板 **L3 升级主窗口**（系统会自动保存不可变快照以支持一键回滚），或继续选择 L1/L2。`;
  }

  if (/补丁|外挂|l2|删除|复原|还原/i.test(message)) {
    return `采用 **L2 无损外挂补丁** 时，宿主页原件源码与规格字节级不动，仅在外部叠加视觉提醒/快捷条；一旦你删除或回退该伴随子窗口，外挂补丁会自动摘除并 100% 复原。请直接点击下方按钮拍板提交。`;
  }

  return `已记录你的补充要求（「${String(message).slice(0, 60)}」）。当前「${targetTitle}」状态为 **${targetLocked ? "🔒 锁定" : "🔓 未锁定"}**，你可以继续追问，或直接点击下方 **L1 / L2 / L3** 按钮拍板落地。`;
}

async function maybeRefineWithLlm({ llmConfig, deterministicReply, message, targetBlock, targetLocked, options }) {
  const baseUrl = llmConfig?.baseUrl || process.env.OPENAI_BASE_URL || "";
  const apiKey = llmConfig?.apiKey || process.env.OPENAI_API_KEY || "";
  const model = llmConfig?.model || process.env.OPENAI_MODEL || "";
  if (!llmConfig || llmConfig.mode === "mock" || !baseUrl || !apiKey || !model) {
    return deterministicReply;
  }
  const endpoint = `${String(baseUrl).replace(/\/+$/, "")}/chat/completions`;
  if (!endpoint.startsWith("http")) return deterministicReply;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.3,
        max_tokens: 240,
        messages: [
          {
            role: "system",
            content:
              "你是 Malleable Fractal Workbench 的框内轻量预协商助手。请用 2-3 句简洁中文向用户解释当前跨窗口操控的 L1/L2/L3 取舍与锁边界：优先引导通过共享底池（window.wb.pool）与暴露信号（window.wb.signal）实现零侵入 L1 伴随窗（保持纯白极简一体化视觉风格、无嵌套边框与双滚动条），并在必要时说明 L2 无损外挂或解锁后 L3 升级的边界。返回 JSON: {\"reply\": \"...\"}。",
          },
          {
            role: "user",
            content: JSON.stringify({
              userMessage: message,
              targetTitle: targetBlock?.title || targetBlock?.id || "主窗口",
              targetLocked,
              options: options.map((o) => ({ tier: o.tier, allowed: o.allowed })),
              draftReply: deterministicReply,
            }),
          },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) return deterministicReply;
    const json = await res.json();
    const content = json?.choices?.[0]?.message?.content;
    if (!content) return deterministicReply;
    const parsed = extractJsonPayload(content);
    if (typeof parsed?.reply === "string" && parsed.reply.trim()) {
      return parsed.reply.trim();
    }
    return deterministicReply;
  } catch {
    return deterministicReply;
  } finally {
    clearTimeout(timer);
  }
}

export async function startOrContinueNegotiation({
  sessionId,
  rect = null,
  message = "",
  currentFrame,
  worldManifest,
  llmConfig,
  existingSession = null,
}) {
  const cleanMessage = String(message || "").trim();
  const blocks = currentFrame?.blocks || [];
  const resolvedSessionId =
    existingSession?.sessionId ||
    (typeof sessionId === "string" && sessionId.trim()
      ? sessionId.trim()
      : `neg_${crypto.randomUUID().replace(/-/g, "").slice(0, 8)}`);

  const effectiveRect = rect && typeof rect === "object" ? rect : existingSession?.rect || null;
  const messages = Array.isArray(existingSession?.messages) ? [...existingSession.messages] : [];
  messages.push({
    role: "user",
    content: cleanMessage,
    timestamp: nowIso(),
  });

  const combinedText = messages.filter((m) => m.role === "user").map((m) => m.content).join(" ");
  const targetBlock =
    (existingSession?.targetBlockId && blocks.find((b) => b.id === existingSession.targetBlockId)) ||
    resolveTargetBlock(blocks, combinedText);
  const targetBlockId = targetBlock?.id || null;
  const targetLocked = Boolean(targetBlock?.userLocked);

  const isFollowUp = Boolean(existingSession);
  const isComplex = isFollowUp || CROSS_WINDOW_RE.test(cleanMessage);

  if (!isComplex) {
    const directReply = "该需求可在当前选区内独立完成，无需跨窗口改写或预协商，正在一轮直接生成。";
    messages.push({
      role: "assistant",
      content: directReply,
      timestamp: nowIso(),
    });
    const options = buildOptions({ targetBlock, targetLocked, worldManifest });
    return {
      sessionId: resolvedSessionId,
      rect: effectiveRect,
      status: "ready_direct",
      needsNegotiation: false,
      complexityReason: "单区域独立辅助需求，可直接一轮生成",
      targetBlockId,
      targetLocked,
      messages,
      recommendedTier: "L1",
      options,
    };
  }

  const wantsVisual = VISUAL_OVERLAY_INTENT_RE.test(combinedText);
  const wantsNative = NATIVE_UPGRADE_INTENT_RE.test(combinedText);
  const wantsSignal = EXPOSED_SIGNAL_INTENT_RE.test(combinedText);

  let recommendedTier = "L1";
  if (wantsNative && !targetLocked) {
    recommendedTier = "L3";
  } else if (wantsVisual) {
    recommendedTier = "L2";
  } else if (wantsSignal) {
    recommendedTier = "L1";
  }

  const options = buildOptions({ targetBlock, targetLocked, worldManifest });
  const draftReply = buildDeterministicAssistantReply({
    isFollowUp,
    message: cleanMessage,
    targetBlock,
    targetLocked,
    recommendedTier,
    worldManifest,
  });
  const assistantReply = await maybeRefineWithLlm({
    llmConfig,
    deterministicReply: draftReply,
    message: cleanMessage,
    targetBlock,
    targetLocked,
    options,
  });

  messages.push({
    role: "assistant",
    content: assistantReply,
    timestamp: nowIso(),
  });

  return {
    sessionId: resolvedSessionId,
    rect: effectiveRect,
    status: "negotiating",
    needsNegotiation: true,
    complexityReason: targetLocked
      ? "涉及跨窗口操控或锁定主窗口改造取舍（L1 底池信号 / L2 锁下无损外挂 / L3 解锁升级）"
      : "涉及跨窗口联动或主窗口能力扩展取舍（L1 / L2 / L3）",
    targetBlockId,
    targetLocked,
    messages,
    recommendedTier,
    options,
  };
}
