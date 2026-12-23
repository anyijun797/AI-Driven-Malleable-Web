/**
 * SovereignPatchGuard & Free Spatial Canvas SceneGraph normalization.
 * Uses free 2D coordinates rect: { x, y, w, h, z } instead of fixed layout zones.
 */

import crypto from "node:crypto";

export const VALID_KINDS = new Set(["content", "input_slot", "code_slot", "status", "practice_room", "host_app"]);
export const VALID_INPUT_TYPES = new Set(["text", "choice", "rating", "sortable"]);
export const DEFAULT_PRACTICE_EXPOSED_SIGNALS = [
  "local:practice.resetTimer",
  "local:practice.togglePause",
  "local:practice.nextQuestion",
  "local:practice.prevQuestion",
  "local:practice.selectQuestion",
];
export const DEFAULT_HOST_APP_EXPOSED_SIGNALS = [
  "local:hostApp.switchTab",
  "local:hostApp.resetTimer",
  "local:hostApp.nextQuestion",
  "local:hostApp.refreshPool",
];

function clone(value) {
  return structuredClone(value);
}

/**
 * Normalize free-canvas rectangle geometry.
 * @param {Record<string, any>} [raw]
 * @param {Record<string, number>} [fallback]
 */
export function normalizeRect(raw, fallback = { x: 24, y: 24, w: 360, h: 220, z: 1 }) {
  const src = raw && typeof raw === "object" ? raw : {};
  return {
    x: Math.max(0, Math.round(Number.isFinite(Number(src.x)) ? Number(src.x) : fallback.x ?? 24)),
    y: Math.max(0, Math.round(Number.isFinite(Number(src.y)) ? Number(src.y) : fallback.y ?? 24)),
    w: Math.max(180, Math.round(Number.isFinite(Number(src.w)) ? Number(src.w) : fallback.w ?? 360)),
    h: Math.max(100, Math.round(Number.isFinite(Number(src.h)) ? Number(src.h) : fallback.h ?? 220)),
    z: Math.max(1, Math.round(Number.isFinite(Number(src.z)) ? Number(src.z) : fallback.z ?? 1)),
  };
}

/**
 * Find a non-overlapping spot on the free canvas when an AI patch omits rect.
 * @param {Array<Record<string, any>>} existingBlocks
 */
export function findFreeSpot(existingBlocks, w = 360, h = 220) {
  if (!existingBlocks || existingBlocks.length === 0) {
    return { x: 28, y: 28, w, h, z: 1 };
  }
  const maxZ = existingBlocks.reduce((m, b) => Math.max(m, b.rect?.z || 1), 1);
  const candidates = [];
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 3; col++) {
      candidates.push({ x: 28 + col * (w + 24), y: 28 + row * (h + 24) });
    }
  }
  for (const c of candidates) {
    const overlaps = existingBlocks.some((b) => {
      const r = b.rect || { x: 0, y: 0, w: 300, h: 200 };
      return !(
        c.x + w <= r.x ||
        c.x >= r.x + r.w ||
        c.y + h <= r.y ||
        c.y >= r.y + r.h
      );
    });
    if (!overlaps) {
      return { x: c.x, y: c.y, w, h, z: maxZ + 1 };
    }
  }
  const maxY = existingBlocks.reduce((m, b) => Math.max(m, (b.rect?.y || 0) + (b.rect?.h || 200)), 0);
  return { x: 28, y: maxY + 24, w, h, z: maxZ + 1 };
}

/**
 * Normalize a SceneBlock with free spatial rect.
 * @param {Record<string, any>} raw
 * @param {Record<string, number>} [fallbackRect]
 */
export function normalizeBlock(raw, fallbackRect) {
  const b = raw && typeof raw === "object" ? clone(raw) : {};
  const kind = VALID_KINDS.has(b.kind) ? b.kind : "content";
  const rect = normalizeRect(b.rect, fallbackRect);

  const block = {
    id: String(b.id || `blk_${crypto.randomUUID().slice(0, 8)}`),
    title: String(b.title || "未命名区块"),
    kind,
    rect,
    userLocked: Boolean(b.userLocked),
    userModified: Boolean(b.userModified),
    collapsed: Boolean(b.collapsed),
    ...(typeof b.companionIntent === "string" && b.companionIntent ? { companionIntent: b.companionIntent } : {}),
  };

  if (kind === "content") {
    const body = b.contentSpec?.markdown ?? b.contentSpec?.text ?? b.markdown ?? b.text ?? "";
    block.contentSpec = {
      markdown: String(body),
      tone: typeof b.contentSpec?.tone === "string" ? b.contentSpec.tone : "neutral",
    };
  } else if (kind === "status") {
    const items = Array.isArray(b.statusSpec?.items)
      ? b.statusSpec.items
      : Array.isArray(b.contentSpec?.items)
        ? b.contentSpec.items
        : [];
    block.statusSpec = {
      summary: String(b.statusSpec?.summary ?? b.contentSpec?.summary ?? ""),
      items: items.map((it) => ({
        label: String(it?.label ?? "指标"),
        value: String(it?.value ?? "-"),
        badge: typeof it?.badge === "string" ? it.badge : "info",
      })),
    };
  } else if (kind === "input_slot") {
    const spec = b.inputSlotSpec || {};
    const inputType = VALID_INPUT_TYPES.has(spec.inputType) ? spec.inputType : "text";
    block.inputSlotSpec = {
      slotId: String(spec.slotId || `slot_${block.id}`),
      inputType,
      prompt: String(spec.prompt || spec.placeholder || "请输入你的响应"),
      placeholder: String(spec.placeholder || "在此输入内容..."),
      submitLabel: String(spec.submitLabel || "提交并推进画布"),
      options: Array.isArray(spec.options) ? spec.options.map((o) => String(o)) : undefined,
      min: Number.isFinite(Number(spec.min)) ? Number(spec.min) : 1,
      max: Number.isFinite(Number(spec.max)) ? Number(spec.max) : 5,
    };
  } else if (kind === "code_slot") {
    const cs = b.codeSlot || b.codeSlotSpec || {};
    block.codeSlot = {
      html: String(cs.html || "<div class='wb-card'>Empty code_slot</div>"),
      css: String(cs.css || ""),
      js: String(cs.js || ""),
      captures: Array.isArray(cs.captures) ? cs.captures.map((c) => String(c)) : [],
    };
  } else if (kind === "practice_room") {
    const ps = b.practiceSpec || {};
    block.practiceSpec = {
      defaultExam: String(ps.defaultExam || "ALL"),
      version: Number.isFinite(Number(ps.version)) ? Number(ps.version) : 1,
      exposedSignals: Array.isArray(ps.exposedSignals)
        ? ps.exposedSignals.map((s) => String(s))
        : [...DEFAULT_PRACTICE_EXPOSED_SIGNALS],
      nativeExtensions: Array.isArray(ps.nativeExtensions) ? clone(ps.nativeExtensions) : [],
    };
  } else if (kind === "host_app") {
    const hs = b.hostAppSpec || {};
    block.hostAppSpec = {
      proxyId: String(hs.proxyId || ""),
      sourceUrl: String(hs.sourceUrl || ""),
      proxyUrl: String(hs.proxyUrl || hs.sourceUrl || ""),
      sliceTab: hs.sliceTab ? String(hs.sliceTab) : "",
      tier: String(hs.tier || "L3_host_app_wrap"),
      bridgeMode: String(hs.bridgeMode || "non_invasive_l1"),
      version: Number.isFinite(Number(hs.version)) ? Number(hs.version) : 1,
      tabs: Array.isArray(hs.tabs)
        ? hs.tabs.map((t) => ({ id: String(t?.id || ""), label: String(t?.label || t?.id || "") })).filter((t) => t.id)
        : [],
      exposedSignals: Array.isArray(hs.exposedSignals)
        ? hs.exposedSignals.map((s) => String(s))
        : [...DEFAULT_HOST_APP_EXPOSED_SIGNALS],
      nativeExtensions: Array.isArray(hs.nativeExtensions) ? clone(hs.nativeExtensions) : [],
    };
  }

  return block;
}

/**
 * Normalize ScenePatch[] array from LLM output.
 * @param {any[]} rawPatches
 */
export function normalizePatches(rawPatches) {
  if (!Array.isArray(rawPatches)) return [];
  const out = [];
  for (const p of rawPatches) {
    if (!p || typeof p !== "object" || typeof p.op !== "string") continue;
    if (p.op === "add_block" && p.block) {
      const hasExplicitRect = Boolean(p.block.rect && typeof p.block.rect === "object");
      out.push({
        op: "add_block",
        hasExplicitRect,
        block: normalizeBlock(p.block),
      });
    } else if (p.op === "update_block" && typeof p.blockId === "string" && p.patch && typeof p.patch === "object") {
      out.push({ op: "update_block", blockId: p.blockId, patch: clone(p.patch) });
    } else if ((p.op === "move_block" || p.op === "resize_block") && typeof p.blockId === "string" && p.rect && typeof p.rect === "object") {
      out.push({
        op: p.op,
        blockId: p.blockId,
        rect: clone(p.rect),
      });
    } else if (p.op === "collapse_block" && typeof p.blockId === "string") {
      out.push({ op: "collapse_block", blockId: p.blockId, collapsed: Boolean(p.collapsed) });
    } else if (p.op === "remove_block" && typeof p.blockId === "string") {
      out.push({ op: "remove_block", blockId: p.blockId });
    } else if (p.op === "upgrade_block" && typeof p.blockId === "string" && p.upgradeSpec && typeof p.upgradeSpec === "object") {
      out.push({ op: "upgrade_block", blockId: p.blockId, upgradeSpec: clone(p.upgradeSpec) });
    }
  }
  return out;
}

/**
 * Apply user-initiated absolute sovereignty action directly onto current blocks & userOverrides.
 */
export function applyUserBlockAction(currentBlocks, userOverrides, action) {
  const blocks = currentBlocks.map((b) => normalizeBlock(b));
  const overrides = clone(userOverrides || {});

  if (action.type === "create_block") {
    const maxZ = blocks.reduce((m, b) => Math.max(m, b.rect.z || 1), 1);
    const created = normalizeBlock({
      ...(action.block || {}),
      rect: normalizeRect(action.block?.rect, { x: 40, y: 40, w: 360, h: 220, z: maxZ + 1 }),
      userModified: true,
    });
    created.rect.z = maxZ + 1;
    blocks.push(created);
    overrides[created.id] = {
      x: created.rect.x,
      y: created.rect.y,
      w: created.rect.w,
      h: created.rect.h,
    };
    return { blocks, userOverrides: overrides };
  }

  if (action.type === "set_rects" && Array.isArray(action.updates)) {
    const maxZ = blocks.reduce((m, b) => Math.max(m, b.rect.z || 1), 1);
    for (const item of action.updates) {
      if (!item || typeof item.blockId !== "string" || !item.rect) continue;
      const target = blocks.find((b) => b.id === item.blockId);
      if (!target) continue;
      if (target.userLocked && item.blockId !== action.primaryBlockId) continue;
      const nextRect = normalizeRect({ ...target.rect, ...item.rect }, target.rect);
      if (item.blockId === action.primaryBlockId) {
        nextRect.z = Math.max(nextRect.z, maxZ + 1);
      }
      target.rect = nextRect;
      target.userModified = true;
      overrides[target.id] = {
        ...(overrides[target.id] || {}),
        x: nextRect.x,
        y: nextRect.y,
        w: nextRect.w,
        h: nextRect.h,
      };
    }
    return { blocks, userOverrides: overrides };
  }

  const idx = blocks.findIndex((b) => b.id === action.blockId);
  if (idx === -1) {
    throw new Error(`Block not found: ${action.blockId}`);
  }

  const blk = blocks[idx];

  if (action.type === "toggle_lock") {
    blk.userLocked = typeof action.locked === "boolean" ? action.locked : !blk.userLocked;
  } else if (action.type === "bring_to_front") {
    const maxZ = blocks.reduce((m, b) => Math.max(m, b.rect.z || 1), 1);
    if (blk.rect.z < maxZ || maxZ === 1) {
      blk.rect.z = maxZ + 1;
    }
  } else if (action.type === "toggle_collapse") {
    blk.collapsed = typeof action.collapsed === "boolean" ? action.collapsed : !blk.collapsed;
    blk.userModified = true;
    overrides[blk.id] = {
      ...(overrides[blk.id] || { x: blk.rect.x, y: blk.rect.y, w: blk.rect.w, h: blk.rect.h }),
      collapsed: blk.collapsed,
    };
  } else if (action.type === "set_rect" || action.type === "move_block") {
    const nextRect = normalizeRect({ ...blk.rect, ...(action.rect || {}) }, blk.rect);
    const maxZ = blocks.reduce((m, b) => Math.max(m, b.rect.z || 1), 1);
    nextRect.z = Math.max(nextRect.z, maxZ + 1);
    blk.rect = nextRect;
    blk.userModified = true;
    overrides[blk.id] = {
      ...(overrides[blk.id] || {}),
      x: nextRect.x,
      y: nextRect.y,
      w: nextRect.w,
      h: nextRect.h,
    };
  } else if (action.type === "edit_content") {
    if (typeof action.title === "string") {
      blk.title = action.title;
    }
    if (blk.kind === "content" && typeof action.markdown === "string") {
      blk.contentSpec = {
        ...(blk.contentSpec || {}),
        markdown: action.markdown,
      };
    } else if (blk.kind === "status" && typeof action.summary === "string") {
      blk.statusSpec = {
        ...(blk.statusSpec || { items: [] }),
        summary: action.summary,
      };
    } else if (blk.kind === "input_slot" && typeof action.prompt === "string") {
      blk.inputSlotSpec = {
        ...(blk.inputSlotSpec || { slotId: `slot_${blk.id}`, inputType: "text" }),
        prompt: action.prompt,
      };
    }
    blk.userModified = true;
  } else if (action.type === "delete_block") {
    blocks.splice(idx, 1);
    delete overrides[blk.id];
    return { blocks, userOverrides: overrides };
  } else {
    throw new Error(`Unsupported user action: ${action.type}`);
  }

  return { blocks, userOverrides: overrides };
}

/**
 * SovereignPatchGuard (development_doc.md §10.2) for Free Spatial Canvas.
 * Enforces physical interception of AI patches targeting locked blocks or violating user spatial geometry.
 */
export function applySovereignPatches(currentBlocks, userOverrides, rawPatches) {
  const blocks = currentBlocks.map((b) => normalizeBlock(b));
  const overrides = clone(userOverrides || {});
  const patches = normalizePatches(rawPatches);

  const appliedPatches = [];
  const rejectedReasons = [];

  for (const patch of patches) {
    if (patch.op === "add_block") {
      const existingIdx = blocks.findIndex((b) => b.id === patch.block.id);
      if (existingIdx !== -1) {
        const existing = blocks[existingIdx];
        if (existing.userLocked) {
          rejectedReasons.push({
            blockId: existing.id,
            op: "add_block",
            reason: `区块「${existing.title}」(${existing.id}) 已被用户硬锁，禁止通过同 ID add_block 覆盖`,
          });
          continue;
        }
        const merged = normalizeBlock(
          {
            ...patch.block,
            userLocked: false,
            userModified: existing.userModified,
          },
          existing.rect
        );
        blocks[existingIdx] = merged;
        appliedPatches.push(patch);
      } else {
        const spot = patch.hasExplicitRect ? patch.block.rect : findFreeSpot(blocks);
        const created = normalizeBlock({
          ...patch.block,
          rect: spot,
          userLocked: false,
          userModified: false,
        });
        blocks.push(created);
        appliedPatches.push(patch);
      }
      continue;
    }

    const idx = blocks.findIndex((b) => b.id === patch.blockId);
    if (idx === -1) {
      rejectedReasons.push({
        blockId: patch.blockId,
        op: patch.op,
        reason: `目标区块 ${patch.blockId} 不存在，无法执行 ${patch.op}`,
      });
      continue;
    }

    const target = blocks[idx];

    // 1. Hard Lock Protection
    if (target.userLocked) {
      rejectedReasons.push({
        blockId: target.id,
        op: patch.op,
        ...(patch.op === "upgrade_block" ? { lockBlocked: true } : {}),
        reason: `区块「${target.title}」(${target.id}) 处于用户硬锁状态 (userLocked=true)，宿主物理拦截了 ${patch.op}`,
      });
      continue;
    }

    const spatialOverride = overrides[target.id];

    // 2. Spatial Geometry Protection
    if (patch.op === "move_block" || patch.op === "resize_block") {
      if (spatialOverride) {
        rejectedReasons.push({
          blockId: target.id,
          op: patch.op,
          reason: `用户已手动框选或调整区块「${target.title}」(${target.id}) 的坐标/尺寸，AI 禁止擅自 ${patch.op === "resize_block" ? "缩放" : "移动"}`,
        });
        continue;
      }
      target.rect = normalizeRect({ ...target.rect, ...patch.rect }, target.rect);
      appliedPatches.push(patch);
      continue;
    }

    if (patch.op === "collapse_block") {
      if (spatialOverride && typeof spatialOverride.collapsed === "boolean") {
        rejectedReasons.push({
          blockId: target.id,
          op: "collapse_block",
          reason: `用户已手动控制区块「${target.title}」(${target.id}) 的折叠状态，AI 禁止覆盖`,
        });
        continue;
      }
      target.collapsed = Boolean(patch.collapsed);
      appliedPatches.push(patch);
      continue;
    }

    if (patch.op === "remove_block") {
      blocks.splice(idx, 1);
      delete overrides[target.id];
      appliedPatches.push(patch);
      continue;
    }

    if (patch.op === "upgrade_block") {
      const spec = clone(patch.upgradeSpec || {});
      if (typeof spec.title === "string" && spec.title.trim()) {
        target.title = spec.title.trim();
      }
      if (target.kind === "practice_room") {
        const ps = target.practiceSpec || {
          defaultExam: "ALL",
          version: 1,
          exposedSignals: [...DEFAULT_PRACTICE_EXPOSED_SIGNALS],
          nativeExtensions: [],
        };
        const nextVersion = (Number(ps.version) || 1) + 1;
        const exposed = new Set(Array.isArray(ps.exposedSignals) ? ps.exposedSignals : DEFAULT_PRACTICE_EXPOSED_SIGNALS);
        if (typeof spec.signalTopic === "string" && spec.signalTopic.trim()) {
          exposed.add(spec.signalTopic.trim());
        }
        if (Array.isArray(spec.exposedSignals)) {
          for (const sig of spec.exposedSignals) {
            if (typeof sig === "string" && sig.trim()) exposed.add(sig.trim());
          }
        }
        const exts = Array.isArray(ps.nativeExtensions) ? clone(ps.nativeExtensions) : [];
        if (spec.capabilityId || spec.label || spec.description || spec.signalTopic) {
          const extId = String(spec.capabilityId || `ext_v${nextVersion}`);
          const extItem = {
            capabilityId: extId,
            label: String(spec.label || spec.title || extId),
            ...(spec.signalTopic ? { signalTopic: String(spec.signalTopic) } : {}),
            ...(spec.description ? { description: String(spec.description) } : {}),
            addedAtVersion: nextVersion,
          };
          const existingExtIdx = exts.findIndex((e) => e.capabilityId === extId);
          if (existingExtIdx !== -1) {
            exts[existingExtIdx] = { ...exts[existingExtIdx], ...extItem };
          } else {
            exts.push(extItem);
          }
        }
        target.practiceSpec = {
          ...ps,
          version: nextVersion,
          exposedSignals: [...exposed],
          nativeExtensions: exts,
        };
      } else if (target.kind === "host_app") {
        const hs = target.hostAppSpec || {
          proxyId: "",
          sourceUrl: "",
          proxyUrl: "",
          tier: "L3_host_app_wrap",
          bridgeMode: "non_invasive_l1",
          version: 1,
          tabs: [],
          exposedSignals: [...DEFAULT_HOST_APP_EXPOSED_SIGNALS],
          nativeExtensions: [],
        };
        const nextVersion = (Number(hs.version) || 1) + 1;
        const exposed = new Set(Array.isArray(hs.exposedSignals) ? hs.exposedSignals : DEFAULT_HOST_APP_EXPOSED_SIGNALS);
        if (typeof spec.signalTopic === "string" && spec.signalTopic.trim()) {
          exposed.add(spec.signalTopic.trim());
        }
        if (Array.isArray(spec.exposedSignals)) {
          for (const sig of spec.exposedSignals) {
            if (typeof sig === "string" && sig.trim()) exposed.add(sig.trim());
          }
        }
        const exts = Array.isArray(hs.nativeExtensions) ? clone(hs.nativeExtensions) : [];
        if (spec.capabilityId || spec.label || spec.description || spec.signalTopic) {
          const extId = String(spec.capabilityId || `ext_v${nextVersion}`);
          const extItem = {
            capabilityId: extId,
            label: String(spec.label || spec.title || extId),
            ...(spec.signalTopic ? { signalTopic: String(spec.signalTopic) } : {}),
            ...(spec.description ? { description: String(spec.description) } : {}),
            addedAtVersion: nextVersion,
          };
          const existingExtIdx = exts.findIndex((e) => e.capabilityId === extId);
          if (existingExtIdx !== -1) {
            exts[existingExtIdx] = { ...exts[existingExtIdx], ...extItem };
          } else {
            exts.push(extItem);
          }
        }
        target.hostAppSpec = {
          ...hs,
          version: nextVersion,
          exposedSignals: [...exposed],
          nativeExtensions: exts,
        };
      } else if (spec.contentPatch && typeof spec.contentPatch === "object") {
        if (target.kind === "content") {
          target.contentSpec = { ...(target.contentSpec || {}), ...spec.contentPatch };
        } else if (target.kind === "status") {
          target.statusSpec = { ...(target.statusSpec || {}), ...spec.contentPatch };
        } else if (target.kind === "input_slot") {
          target.inputSlotSpec = { ...(target.inputSlotSpec || {}), ...spec.contentPatch };
        } else if (target.kind === "code_slot") {
          target.codeSlot = { ...(target.codeSlot || {}), ...spec.contentPatch };
        }
      }
      appliedPatches.push(patch);
      continue;
    }

    if (patch.op === "update_block") {
      const incoming = clone(patch.patch);
      delete incoming.userLocked;
      delete incoming.userModified;

      if (incoming.rect && spatialOverride) {
        rejectedReasons.push({
          blockId: target.id,
          op: "update_block.rect",
          reason: `区块「${target.title}」(${target.id}) 存在用户空间坐标覆盖，已保留用户位置尺寸并仅应用内容更新`,
        });
        delete incoming.rect;
      }

      if (typeof incoming.collapsed === "boolean" && spatialOverride && typeof spatialOverride.collapsed === "boolean") {
        delete incoming.collapsed;
      }

      const mergedRect = incoming.rect ? normalizeRect({ ...target.rect, ...incoming.rect }, target.rect) : target.rect;
      const updated = normalizeBlock({
        ...target,
        ...incoming,
        id: target.id,
        rect: mergedRect,
        userLocked: target.userLocked,
        userModified: target.userModified,
      });
      blocks[idx] = updated;
      appliedPatches.push(patch);
    }
  }

  // Always re-assert user spatial overrides
  for (const blk of blocks) {
    const ov = overrides[blk.id];
    if (ov) {
      blk.rect = normalizeRect(
        {
          ...blk.rect,
          x: ov.x,
          y: ov.y,
          w: ov.w,
          h: ov.h,
        },
        blk.rect
      );
      if (typeof ov.collapsed === "boolean") {
        blk.collapsed = ov.collapsed;
      }
    }
  }

  return {
    appliedPatches,
    rejectedReasons,
    nextBlocks: blocks,
  };
}
