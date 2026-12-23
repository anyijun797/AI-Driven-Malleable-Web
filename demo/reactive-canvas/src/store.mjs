import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import {
  DEFAULT_PRACTICE_EXPOSED_SIGNALS,
  DEFAULT_HOST_APP_EXPOSED_SIGNALS,
  normalizeBlock,
  normalizeRect,
  applyUserBlockAction,
  applySovereignPatches,
} from "./sovereign-guard.mjs";
import {
  loadSeedQuestions,
  gradeAnswer,
  filterQuestions,
} from "./practice-engine.mjs";
import {
  buildSpaceContext,
  ensureSpacePoolBuckets,
  queryScopedPoolBuckets,
  upsertScopedPoolBucket,
  listVisibleScopedTables,
  getVisibleScopedPoolSnapshot,
} from "./scoped-pool.mjs";

function nowIso() {
  return new Date().toISOString();
}

const SIGNAL_CATALOG = {
  "local:practice.resetTimer": {
    description: "重置练习室计时器为 0 并恢复运行",
    payloadSchema: "{}",
  },
  "local:practice.togglePause": {
    description: "暂停或恢复练习室计时器",
    payloadSchema: "{ paused?: boolean }",
  },
  "local:practice.nextQuestion": {
    description: "夹紧切换至下一题并重置计时器",
    payloadSchema: "{ exam?: string, type?: string, wrongOnly?: boolean }",
  },
  "local:practice.prevQuestion": {
    description: "夹紧切换至上一题并重置计时器",
    payloadSchema: "{ exam?: string, type?: string, wrongOnly?: boolean }",
  },
  "local:practice.selectQuestion": {
    description: "按 questionId 切换至指定题目并重置计时器",
    payloadSchema: "{ questionId: string }",
  },
  "local:practice.syncTimer": {
    description: "同步计时器秒数或暂停状态",
    payloadSchema: "{ elapsedSec?: number, paused?: boolean }",
  },
  "local:hostApp.switchTab": {
    description: "切换外部宿主应用 (host_app) 当前激活标签页",
    payloadSchema: "{ tab: string }",
  },
  "local:hostApp.resetTimer": {
    description: "触发外部宿主应用计时/状态重置",
    payloadSchema: "{}",
  },
  "local:hostApp.nextQuestion": {
    description: "触发外部宿主应用切换下一项/下一题",
    payloadSchema: "{}",
  },
  "local:hostApp.prevQuestion": {
    description: "触发外部宿主应用切换上一项/上一题",
    payloadSchema: "{}",
  },
  "local:hostApp.refreshPool": {
    description: "要求外部宿主应用重新同步当前观测快照至底池",
    payloadSchema: "{}",
  },
};

function ensureSpaceMetaFields(m) {
  if (!m || typeof m !== "object") return false;
  let dirty = false;
  if (m.parentSpaceId === undefined) {
    m.parentSpaceId = null;
    dirty = true;
  }
  if (!m.rootSpaceId) {
    m.rootSpaceId = m.id;
    dirty = true;
  }
  if (!m.kind) {
    m.kind = "instance";
    dirty = true;
  }
  if (!m.canvasMode) {
    m.canvasMode = "hybrid";
    dirty = true;
  }
  if (m.importedSource === undefined) {
    m.importedSource = null;
    dirty = true;
  }
  if (!Array.isArray(m.fusedGroups)) {
    m.fusedGroups = [];
    dirty = true;
  }
  if (!Array.isArray(m.silentBlockIds)) {
    m.silentBlockIds = [];
    dirty = true;
  }
  if (!Array.isArray(m.silentCapsules)) {
    m.silentCapsules = [];
    dirty = true;
  }
  if (m.entryContext === undefined) {
    m.entryContext = null;
    dirty = true;
  }
  if (!m.blockConversations || typeof m.blockConversations !== "object" || Array.isArray(m.blockConversations)) {
    m.blockConversations = {};
    dirty = true;
  }
  return dirty;
}

function createDefaultPracticeTimer(t = nowIso()) {
  return {
    elapsedSec: 0,
    paused: false,
    resetAt: t,
    updatedAt: t,
    lastAction: "init",
  };
}

function ensurePracticeSpec(rawSpec) {
  const ps = rawSpec && typeof rawSpec === "object" ? rawSpec : {};
  return {
    defaultExam: String(ps.defaultExam || "ALL"),
    version: Number.isFinite(Number(ps.version)) ? Number(ps.version) : 1,
    exposedSignals: Array.isArray(ps.exposedSignals)
      ? ps.exposedSignals.map((s) => String(s))
      : [...DEFAULT_PRACTICE_EXPOSED_SIGNALS],
    nativeExtensions: Array.isArray(ps.nativeExtensions) ? structuredClone(ps.nativeExtensions) : [],
  };
}

export function hashObject(obj) {
  return crypto.createHash("sha256").update(JSON.stringify(obj)).digest("hex").slice(0, 12);
}

function createEnglishPracticeMission(t = nowIso()) {
  const frameId = "frm_eng_001";
  const practiceBlock = normalizeBlock({
    id: "blk_practice_room",
    title: "仿真习题练习室（复刻自 English Test）",
    kind: "practice_room",
    rect: { x: 28, y: 64, w: 780, h: 650, z: 1 },
    userLocked: true,
    userModified: true,
    practiceSpec: ensurePracticeSpec({ defaultExam: "ALL" }),
  });

  return {
    id: "mission_english_practice",
    name: "标化练习室 · 复刻 English Test",
    missionContract: {
      id: "mc_english_practice",
      goalPrompt:
        "左侧是复刻自 English Test 的完整仿真习题练习室（当前正在作答题目与错题池已共享至底池）。当用户在右侧空白画布用鼠标框选区域并输入需求时，在用户指定坐标内生成伴随窗；当共享底池发生变化（如切换题目、提交判分、错题变更）时，只允许对画布上已有的未锁定伴随窗输出 update_block 原地就地更新，严禁拉起新窗口（禁止 add_block）。严禁修改或移动已锁定的练习室主窗口。",
      poolReadScopes: ["practice_context", "practice_errors", "practice_timer", "notes"],
      poolWriteTargets: ["notes", "practice_errors", "practice_timer"],
      orchestrationPreferences: [
        "伴随区默认跟随底池变化在原伴随窗内就地刷新，绝不拉起新窗口",
        "尊重用户框选出来的区域位置与大小，绝不覆盖练习室主窗口",
      ],
      signalTriggers: [
        { topic: "local:answerSubmitted", policy: "auto", debounceMs: 200 },
        { topic: "local:questionChanged", policy: "auto", debounceMs: 200 },
      ],
      maxAutoRounds: 3,
    },
    activeFrameId: frameId,
    frames: [
      {
        frameId,
        parentFrameId: null,
        createdAt: t,
        triggerSummary: "初始复刻窗口页（English Test 练习室）",
        blocks: [practiceBlock],
        userLayoutOverrides: {
          blk_practice_room: { x: 28, y: 64, w: 780, h: 650 },
        },
      },
    ],
    autoRoundsUsed: 0,
    lastInputHash: "",
    overlayPatches: [],
    blockSnapshots: [],
    audits: [],
  };
}

function createInitialMissions(seedQuestions) {
  const t = nowIso();

  const decisionFrameId = "frm_dec_001";
  const decisionBlocks = [
    normalizeBlock({
      id: "blk_dec_brief",
      title: "自由画布操作指引",
      kind: "content",
      rect: { x: 28, y: 64, w: 500, h: 190, z: 1 },
      userLocked: false,
      userModified: false,
      contentSpec: {
        markdown:
          "**你可以在画布任意空白处按住鼠标左键拖出选区**，直接在框内输入你想要的功能或内容！\n\n- 拖拽任意区块**标题栏**可自由移动位置，拖动**右侧/底边/右下角**可自由缩放尺寸\n- 点击 **🔒** 后，AI 导演绝对无法删除、改写或移动该区块",
      },
    }),
    normalizeBlock({
      id: "blk_dec_status",
      title: "当前推演态势",
      kind: "status",
      rect: { x: 556, y: 64, w: 340, h: 190, z: 2 },
      statusSpec: {
        summary: "第 1 帧 · 自由空间画布就绪",
        items: [
          { label: "画布模式", value: "自由坐标", badge: "info" },
          { label: "已沉淀结论", value: "0 条", badge: "muted" },
          { label: "交互方式", value: "框选/重排", badge: "accent" },
        ],
      },
    }),
    normalizeBlock({
      id: "blk_dec_input",
      title: "本轮交互输入槽",
      kind: "input_slot",
      rect: { x: 28, y: 278, w: 500, h: 240, z: 3 },
      inputSlotSpec: {
        slotId: "slot_dec_initial",
        inputType: "text",
        prompt: "输入推演问题或约束，或在空白处用鼠标拉框划定新区域：",
        placeholder: "例如：对比方案 A 与方案 B，或输入“可视化权重滑块”体验局部 code_slot...",
        submitLabel: "提交并让 AI 编排画布",
      },
    }),
  ];

  const blankFrameId = "frm_blk_001";

  const missionsObj = {
      mission_english_practice: createEnglishPracticeMission(t),
      mission_decision_matrix: {
        id: "mission_decision_matrix",
        name: "多维推演工作台",
        missionContract: {
          id: "mc_decision",
          goalPrompt:
            "作为自由空间画布的 AI 导演，围绕用户的问题推进思考：当用户通过鼠标划定新区域位置与大小时，必须把新区块精准放在用户框选的 rect 坐标内；常规演进时尊重用户手动摆放与缩放的区块位置。",
          poolReadScopes: ["workspace_items", "notes"],
          poolWriteTargets: ["notes", "decision_logs"],
          orchestrationPreferences: [
            "核心结论简洁清晰，避免长篇大论",
            "尊重用户手绘与拖拽出来的画布空间排版",
          ],
          signalTriggers: [
            { topic: "local:itemSelected", policy: "auto", debounceMs: 500 },
            { topic: "global:contextChanged", policy: "suggest", debounceMs: 300 },
          ],
          maxAutoRounds: 3,
        },
        activeFrameId: decisionFrameId,
        frames: [
          {
            frameId: decisionFrameId,
            parentFrameId: null,
            createdAt: t,
            triggerSummary: "初始自由画布",
            blocks: decisionBlocks,
            userLayoutOverrides: {},
          },
        ],
        autoRoundsUsed: 0,
        lastInputHash: "",
        overlayPatches: [],
        blockSnapshots: [],
        audits: [],
      },
      mission_blank_studio: {
        id: "mission_blank_studio",
        name: "自由空白画布（鼠标拉框起步）",
        missionContract: {
          id: "mc_blank",
          goalPrompt:
            "完全从空白画布起步，由用户用鼠标拉框指定每个功能/内容块的位置与大小，AI 负责在用户选定区域内实现内容并协同演进。",
          poolReadScopes: ["workspace_items", "notes"],
          poolWriteTargets: ["notes"],
          orchestrationPreferences: [],
          signalTriggers: [
            { topic: "local:itemSelected", policy: "manual", debounceMs: 400 },
          ],
          maxAutoRounds: 3,
        },
        activeFrameId: blankFrameId,
        frames: [
          {
            frameId: blankFrameId,
            parentFrameId: null,
            createdAt: t,
            triggerSummary: "空白自由画布",
            blocks: [],
            userLayoutOverrides: {},
          },
        ],
        autoRoundsUsed: 0,
        lastInputHash: "",
        overlayPatches: [],
        blockSnapshots: [],
        audits: [],
      },
  };

  const scopedPools = {};
  for (const m of Object.values(missionsObj)) {
    ensureSpaceMetaFields(m);
    ensureSpacePoolBuckets(scopedPools, m.id);
  }

  return {
    schemaVersion: 4,
    activeMissionId: "mission_english_practice",
    missions: missionsObj,
    scopedPools,
    pool: {
      practice_timer: createDefaultPracticeTimer(t),
      practice_context: {
        activeQuestion: seedQuestions[0] || null,
        lastAttempt: null,
        sessionStats: { answered: 0, correct: 0, totalDurationSec: 0 },
      },
      practice_errors: [],
      workspace_items: [
        { id: "item_alpha", title: "参考资料 A：轻量模块化方案", summary: "强调低耦合与渐进演进，适合快速试错。", tag: "方案" },
        { id: "item_beta", title: "参考资料 B：高可靠性约束清单", summary: "要求状态可回溯、操作非破坏、权限最小化。", tag: "约束" },
      ],
      notes: [],
      decision_logs: [],
    },
    signals: [],
    crystallizedSurfaces: [],
  };
}

function isLegacyRegionState(parsed) {
  const missions = Object.values(parsed?.missions || {});
  for (const m of missions) {
    for (const f of m.frames || []) {
      for (const b of f.blocks || []) {
        if (b.region && !b.rect) return true;
      }
    }
  }
  return false;
}

export class DemoStore {
  /**
   * @param {string} stateFilePath
   * @param {string} [questionsSeedPath]
   */
  constructor(stateFilePath, questionsSeedPath) {
    this.stateFilePath = stateFilePath;
    this.questions = loadSeedQuestions(questionsSeedPath);
    this.negotiationSessions = new Map();
    this.state = this.#loadOrInit();
  }

  #loadOrInit() {
    if (fs.existsSync(this.stateFilePath)) {
      try {
        const raw = fs.readFileSync(this.stateFilePath, "utf8");
        const parsed = JSON.parse(raw);
        if (parsed && parsed.missions && parsed.activeMissionId && !isLegacyRegionState(parsed)) {
          let dirty = false;
          if (!parsed.missions.mission_english_practice) {
            parsed.missions.mission_english_practice = createEnglishPracticeMission();
            parsed.activeMissionId = "mission_english_practice";
            dirty = true;
          }
          if ((parsed.schemaVersion || 1) < 2) {
            const ep = parsed.missions.mission_english_practice;
            if (ep?.missionContract) {
              ep.missionContract.signalTriggers = [
                { topic: "local:answerSubmitted", policy: "auto", debounceMs: 200 },
                { topic: "local:questionChanged", policy: "auto", debounceMs: 200 },
              ];
            }
            parsed.schemaVersion = 2;
            dirty = true;
          }
          if (!parsed.pool) {
            parsed.pool = {};
            dirty = true;
          }
          if (!parsed.pool.practice_context || typeof parsed.pool.practice_context !== "object" || Array.isArray(parsed.pool.practice_context)) {
            parsed.pool.practice_context = {
              activeQuestion: this.questions[0] || null,
              lastAttempt: null,
              sessionStats: { answered: 0, correct: 0, totalDurationSec: 0 },
            };
            dirty = true;
          }
          if (!Array.isArray(parsed.pool.practice_errors)) {
            parsed.pool.practice_errors = [];
            dirty = true;
          }
          if (
            !parsed.pool.practice_timer ||
            typeof parsed.pool.practice_timer !== "object" ||
            Array.isArray(parsed.pool.practice_timer)
          ) {
            parsed.pool.practice_timer = createDefaultPracticeTimer();
            dirty = true;
          }
          if ((parsed.schemaVersion || 1) < 3) {
            for (const m of Object.values(parsed.missions)) {
              if (!Array.isArray(m.overlayPatches)) m.overlayPatches = [];
              if (!Array.isArray(m.blockSnapshots)) m.blockSnapshots = [];
              for (const f of m.frames || []) {
                for (const b of f.blocks || []) {
                  if (b.kind === "practice_room") {
                    b.practiceSpec = ensurePracticeSpec(b.practiceSpec);
                  }
                }
              }
            }
            parsed.schemaVersion = 3;
            dirty = true;
          } else {
            for (const m of Object.values(parsed.missions)) {
              if (!Array.isArray(m.overlayPatches)) {
                m.overlayPatches = [];
                dirty = true;
              }
              if (!Array.isArray(m.blockSnapshots)) {
                m.blockSnapshots = [];
                dirty = true;
              }
            }
          }
          if (!parsed.scopedPools || typeof parsed.scopedPools !== "object" || Array.isArray(parsed.scopedPools)) {
            parsed.scopedPools = {};
            dirty = true;
          }
          if ((parsed.schemaVersion || 1) < 4) {
            for (const m of Object.values(parsed.missions)) {
              ensureSpaceMetaFields(m);
              ensureSpacePoolBuckets(parsed.scopedPools, m.id);
            }
            parsed.schemaVersion = 4;
            dirty = true;
          } else {
            for (const m of Object.values(parsed.missions)) {
              if (ensureSpaceMetaFields(m)) dirty = true;
              const hadShared = Boolean(parsed.scopedPools[`${m.id}:shared`]);
              const hadLocal = Boolean(parsed.scopedPools[`${m.id}:local`]);
              ensureSpacePoolBuckets(parsed.scopedPools, m.id);
              if (!hadShared || !hadLocal) dirty = true;
            }
          }
          if (dirty) this.#save(parsed);
          return parsed;
        }
      } catch {
        // Fallback to fresh initialization if corrupted
      }
    }
    const fresh = createInitialMissions(this.questions);
    this.#save(fresh);
    return fresh;
  }

  #save(stateObj = this.state) {
    fs.mkdirSync(path.dirname(this.stateFilePath), { recursive: true });
    fs.writeFileSync(this.stateFilePath, JSON.stringify(stateObj, null, 2), "utf8");
  }

  getActiveMission() {
    const m = this.state.missions[this.state.activeMissionId];
    if (!m) {
      const firstId = Object.keys(this.state.missions)[0];
      this.state.activeMissionId = firstId;
      return this.state.missions[firstId];
    }
    return m;
  }

  getActiveFrame(mission = this.getActiveMission()) {
    return mission.frames.find((f) => f.frameId === mission.activeFrameId) || mission.frames[mission.frames.length - 1];
  }

  getWorldManifest(mission = this.getActiveMission()) {
    const activeFrame = this.getActiveFrame(mission);
    const pool = this.state.pool || {};
    const poolTables = {};
    for (const [tbl, val] of Object.entries(pool)) {
      if (Array.isArray(val)) {
        poolTables[tbl] = {
          kind: "array",
          count: val.length,
          fields: val[0] && typeof val[0] === "object" ? Object.keys(val[0]) : [],
        };
      } else if (val && typeof val === "object") {
        let summary;
        if (tbl === "practice_timer") {
          summary = {
            elapsedSec: val.elapsedSec ?? 0,
            paused: Boolean(val.paused),
            lastAction: val.lastAction || "init",
          };
        } else if (tbl === "practice_context") {
          summary = {
            activeQuestionId: val.activeQuestion?.id || null,
            answered: val.sessionStats?.answered ?? 0,
            correct: val.sessionStats?.correct ?? 0,
          };
        }
        poolTables[tbl] = {
          kind: "object",
          fields: Object.keys(val),
          ...(summary ? { summary } : {}),
        };
      }
    }

    const overlayPatches = Array.isArray(mission?.overlayPatches) ? mission.overlayPatches : [];
    const hostWindows = [];
    const sharedSignalSet = new Set([
      "local:practice.syncTimer",
      "local:questionChanged",
      "local:answerSubmitted",
      "local:overlayPatchRemoved",
    ]);

    for (const blk of activeFrame?.blocks || []) {
      const rawSignals =
        blk.kind === "practice_room"
          ? ensurePracticeSpec(blk.practiceSpec).exposedSignals
          : blk.kind === "host_app"
            ? (Array.isArray(blk.hostAppSpec?.exposedSignals)
                ? blk.hostAppSpec.exposedSignals
                : [...DEFAULT_HOST_APP_EXPOSED_SIGNALS])
            : Array.isArray(blk.exposedSignals)
              ? blk.exposedSignals
              : [];
      const exposedSignals = rawSignals.map((topic) => {
        sharedSignalSet.add(topic);
        const meta = SIGNAL_CATALOG[topic] || {
          description: "主窗口扩展控制信号",
          payloadSchema: "Record<string, unknown>",
        };
        return {
          topic,
          description: meta.description,
          payloadSchema: meta.payloadSchema,
        };
      });
      const activeOverlayPatchIds = overlayPatches
        .filter((p) => p.targetBlockId === blk.id)
        .map((p) => p.id);

      if (
        blk.kind === "practice_room" ||
        blk.kind === "host_app" ||
        exposedSignals.length > 0 ||
        activeOverlayPatchIds.length > 0 ||
        blk.userLocked
      ) {
        hostWindows.push({
          blockId: blk.id,
          kind: blk.kind,
          title: blk.title,
          userLocked: Boolean(blk.userLocked),
          version:
            blk.kind === "practice_room"
              ? ensurePracticeSpec(blk.practiceSpec).version
              : blk.kind === "host_app"
                ? Number(blk.hostAppSpec?.version) || 1
                : Number(blk.version) || 1,
          ...(blk.kind === "host_app"
            ? {
                sourceUrl: blk.hostAppSpec?.sourceUrl || "",
                proxyUrl: blk.hostAppSpec?.proxyUrl || "",
                tabs: blk.hostAppSpec?.tabs || [],
              }
            : {}),
          exposedSignals,
          activeOverlayPatchIds,
        });
      }
    }

    const spaceCtx = this.getSpaceContext(mission.id);
    const scopedPoolTables = listVisibleScopedTables(this.state.missions, this.state.scopedPools, spaceCtx);

    return {
      poolTables,
      scopedPoolTables,
      spaceScope: {
        spaceId: spaceCtx.spaceId,
        parentSpaceId: spaceCtx.parentSpaceId,
        rootSpaceId: spaceCtx.rootSpaceId,
        localPoolId: spaceCtx.localPoolId,
        parentSharedPoolId: spaceCtx.parentSharedPoolId,
      },
      hostWindows,
      sharedSignals: [...sharedSignalSet],
    };
  }

  getSpaceContext(spaceId = this.getActiveMission().id) {
    ensureSpacePoolBuckets(this.state.scopedPools, spaceId);
    return buildSpaceContext(this.state.missions, spaceId);
  }

  getSpacesOverview() {
    const active = this.getActiveMission();
    const list = Object.values(this.state.missions).map((m) => {
      ensureSpaceMetaFields(m);
      const ctx = buildSpaceContext(this.state.missions, m.id);
      return {
        id: m.id,
        name: m.name,
        title: m.name,
        parentSpaceId: m.parentSpaceId ?? null,
        rootSpaceId: m.rootSpaceId || m.id,
        kind: m.kind || "instance",
        canvasMode: m.canvasMode || "hybrid",
        depth: Math.max(0, ctx.ancestorChain.length - 1),
        frameCount: m.frames.length,
        importedSource: m.importedSource || null,
        silentCapsulesCount: Array.isArray(m.silentCapsules) ? m.silentCapsules.length : 0,
      };
    });
    return {
      activeSpaceId: active.id,
      spaces: list,
      activeContext: this.getSpaceContext(active.id),
    };
  }

  getPublicState() {
    const mission = this.getActiveMission();
    ensureSpaceMetaFields(mission);
    const currentFrame = this.getActiveFrame(mission);
    const spaceContext = this.getSpaceContext(mission.id);
    const spacesList = Object.values(this.state.missions).map((m) => {
      ensureSpaceMetaFields(m);
      const ctx = buildSpaceContext(this.state.missions, m.id);
      return {
        id: m.id,
        name: m.name,
        parentSpaceId: m.parentSpaceId ?? null,
        rootSpaceId: m.rootSpaceId || m.id,
        kind: m.kind || "instance",
        canvasMode: m.canvasMode || "hybrid",
        depth: Math.max(0, ctx.ancestorChain.length - 1),
        frameCount: m.frames.length,
        importedSource: m.importedSource || null,
      };
    });
    return {
      activeMissionId: mission.id,
      missionsList: Object.values(this.state.missions).map((m) => ({
        id: m.id,
        name: m.name,
        frameCount: m.frames.length,
        parentSpaceId: m.parentSpaceId ?? null,
        rootSpaceId: m.rootSpaceId || m.id,
        importedSource: m.importedSource || null,
      })),
      mission,
      currentFrame,
      pool: this.state.pool,
      scopedPool: getVisibleScopedPoolSnapshot(this.state.missions, this.state.scopedPools, spaceContext),
      spaceContext,
      spacesList,
      silentCapsules: Array.isArray(mission.silentCapsules) ? mission.silentCapsules : [],
      signals: this.state.signals.slice(-30),
      crystallizedSurfaces: this.state.crystallizedSurfaces,
      worldManifest: this.getWorldManifest(mission),
      overlayPatches: mission.overlayPatches || [],
      blockSnapshots: mission.blockSnapshots || [],
      blockConversations: mission.blockConversations || {},
    };
  }

  selectMission(missionId) {
    if (!this.state.missions[missionId]) {
      throw new Error(`Mission not found: ${missionId}`);
    }
    this.state.activeMissionId = missionId;
    this.#save();
    return this.getPublicState();
  }

  createMission({ name, goalPrompt }) {
    return this.createSpace({ title: name, goalPrompt }).state;
  }

  createSpace({
    title,
    name,
    goalPrompt,
    parentSpaceId = null,
    kind = "instance",
    canvasMode = "hybrid",
    entryContext = null,
    blocks = [],
    importedSource = null,
    silentCapsules = [],
    select = true,
  } = {}) {
    let resolvedParentId = null;
    let rootSpaceId = null;
    if (parentSpaceId) {
      const parent = this.state.missions[parentSpaceId];
      if (!parent) {
        throw new Error(`Parent Space not found: ${parentSpaceId}`);
      }
      ensureSpaceMetaFields(parent);
      resolvedParentId = parent.id;
      rootSpaceId = parent.rootSpaceId || parent.id;
    }

    const id = `sp_${crypto.randomUUID().slice(0, 8)}`;
    const frameId = `frm_${crypto.randomUUID().slice(0, 8)}`;
    const normalizedBlocks = Array.isArray(blocks) ? blocks.map((b) => normalizeBlock(b)) : [];
    const overrides = {};
    for (const b of normalizedBlocks) {
      if (b.userLocked || b.userModified) {
        overrides[b.id] = { x: b.rect.x, y: b.rect.y, w: b.rect.w, h: b.rect.h };
      }
    }

    const spaceName = String(title || name || (resolvedParentId ? "子空间" : "自定义自由空间"));
    const space = {
      id,
      name: spaceName,
      parentSpaceId: resolvedParentId,
      rootSpaceId: rootSpaceId || id,
      kind: kind === "template" ? "template" : "instance",
      canvasMode: ["forge", "reactive", "hybrid"].includes(canvasMode) ? canvasMode : "hybrid",
      importedSource: importedSource || null,
      fusedGroups: [],
      silentBlockIds: [],
      silentCapsules: Array.isArray(silentCapsules) ? structuredClone(silentCapsules) : [],
      entryContext: entryContext && typeof entryContext === "object" ? structuredClone(entryContext) : null,
      missionContract: {
        id: `mc_${id}`,
        goalPrompt: String(
          goalPrompt ||
            (resolvedParentId
              ? `作为父空间「${this.state.missions[resolvedParentId]?.name || resolvedParentId}」的同构子 Space，业务实体默认写入父级共享底池，视图状态写入本子空间局部私有池。`
              : "在用户鼠标框选的区域位置与大小内生成并持续演进画布内容。")
        ),
        poolReadScopes: ["workspace_items", "notes"],
        poolWriteTargets: ["notes"],
        orchestrationPreferences: [
          "默认复用当前词法作用域共享底池作为单一事实源",
          "尊重用户框选出来的区域位置与大小",
        ],
        signalTriggers: [{ topic: "local:itemSelected", policy: "auto", debounceMs: 400 }],
        maxAutoRounds: 3,
      },
      activeFrameId: frameId,
      frames: [
        {
          frameId,
          parentFrameId: null,
          createdAt: nowIso(),
          triggerSummary: importedSource
            ? `外部网页导入 (${importedSource.tier})`
            : resolvedParentId
              ? `派生自 ${resolvedParentId}`
              : "新建空白自由空间",
          blocks: normalizedBlocks,
          userLayoutOverrides: overrides,
        },
      ],
      autoRoundsUsed: 0,
      lastInputHash: "",
      overlayPatches: [],
      blockSnapshots: [],
      blockConversations: {},
      audits: [],
    };

    this.state.missions[id] = space;
    ensureSpacePoolBuckets(this.state.scopedPools, id);
    if (select) {
      this.state.activeMissionId = id;
    }
    this.#save();
    const ctx = this.getSpaceContext(id);
    return {
      space,
      poolBinding: ctx.poolBinding,
      state: this.getPublicState(),
    };
  }

  createChildSpace(parentSpaceId, options = {}) {
    const res = this.createSpace({
      ...options,
      parentSpaceId,
      select: options.select !== undefined ? Boolean(options.select) : true,
    });
    return {
      childSpace: res.space,
      poolBinding: res.poolBinding,
      state: res.state,
    };
  }

  queryScopedPool(spaceId, table, filter = null, options = {}) {
    const ctx = this.getSpaceContext(spaceId || this.getActiveMission().id);
    return queryScopedPoolBuckets(this.state.missions, this.state.scopedPools, ctx, table, filter, options);
  }

  upsertScopedPool(spaceId, table, record = {}, options = {}) {
    const ctx = this.getSpaceContext(spaceId || this.getActiveMission().id);
    const res = upsertScopedPoolBucket(this.state.missions, this.state.scopedPools, ctx, table, record, options);
    this.#save();
    return {
      ...res,
      scopedPool: getVisibleScopedPoolSnapshot(this.state.missions, this.state.scopedPools, ctx),
      state: this.getPublicState(),
    };
  }

  updateSpaceSpatialMeta(spaceId, { fusedGroups, silentBlockIds } = {}) {
    const space = spaceId ? this.state.missions[spaceId] : this.getActiveMission();
    if (!space) throw new Error(`Space not found: ${spaceId}`);
    ensureSpaceMetaFields(space);
    if (Array.isArray(fusedGroups)) {
      space.fusedGroups = fusedGroups
        .filter((g) => g && Array.isArray(g.blockIds) && g.blockIds.length >= 2)
        .map((g, idx) => ({
          groupId: String(g.groupId || `fg_${idx + 1}`),
          blockIds: [...new Set(g.blockIds.map((id) => String(id)))],
        }));
    }
    if (Array.isArray(silentBlockIds)) {
      space.silentBlockIds = [...new Set(silentBlockIds.map((id) => String(id)))];
    }
    this.#save();
    return {
      fusedGroups: space.fusedGroups,
      silentBlockIds: space.silentBlockIds,
      state: this.getPublicState(),
    };
  }

  mountImportedWebPage({ targetSpaceId = null, title = "", importPlan, proxyEntry = null } = {}) {
    const importedSource = {
      url: importPlan.sourceUrl,
      tier: importPlan.tier,
      proxyId: proxyEntry?.proxyId || null,
      proxyUrl: proxyEntry?.proxyBasePath || null,
      importedAt: nowIso(),
    };

    let space;
    if (targetSpaceId && this.state.missions[targetSpaceId]) {
      space = this.state.missions[targetSpaceId];
      ensureSpaceMetaFields(space);
      const frameId = `frm_${crypto.randomUUID().slice(0, 8)}`;
      const blocks = (importPlan.coreBlocks || []).map((b) => normalizeBlock(b));
      const overrides = {};
      for (const b of blocks) {
        if (b.userLocked || b.userModified) {
          overrides[b.id] = { x: b.rect.x, y: b.rect.y, w: b.rect.w, h: b.rect.h };
        }
      }
      const prevFrame = this.getActiveFrame(space);
      space.frames.push({
        frameId,
        parentFrameId: prevFrame?.frameId || null,
        createdAt: nowIso(),
        triggerSummary: `导入外部网页 (${importPlan.tier})`,
        blocks,
        userLayoutOverrides: overrides,
      });
      space.activeFrameId = frameId;
      space.importedSource = importedSource;
      space.silentCapsules = Array.isArray(importPlan.silentCapsules)
        ? structuredClone(importPlan.silentCapsules)
        : [];
      this.state.activeMissionId = space.id;
    } else {
      const created = this.createSpace({
        title: title || `${importPlan.captureSummary?.title || "导入网页"}`,
        goalPrompt: `已通过 Hybrid Import Pipeline (${importPlan.tier}) 导入外部网页 ${importPlan.sourceUrl}。优先复用共享底池与暴露信号生成 L1 磁吸伴生窗，尊重原壳 host_app 的锁定保护。`,
        blocks: importPlan.coreBlocks || [],
        importedSource,
        silentCapsules: importPlan.silentCapsules || [],
        select: true,
      });
      space = created.space;
    }

    const ctx = this.getSpaceContext(space.id);
    const seed = importPlan.poolSeed && typeof importPlan.poolSeed === "object" ? importPlan.poolSeed : {};
    for (const [tbl, val] of Object.entries(seed)) {
      if (Array.isArray(val)) {
        for (const item of val) {
          if (item && typeof item === "object") {
            upsertScopedPoolBucket(this.state.missions, this.state.scopedPools, ctx, tbl, item, {
              entityKind: "domain_entity",
            });
          }
        }
      } else if (val && typeof val === "object") {
        upsertScopedPoolBucket(this.state.missions, this.state.scopedPools, ctx, tbl, val, {
          entityKind: "domain_entity",
          asObject: true,
        });
      }
    }

    this.#save();
    const activeFrame = this.getActiveFrame(space);
    return {
      space,
      poolBinding: ctx.poolBinding,
      importPlan,
      mountedBlocks: activeFrame.blocks,
      silentCapsules: space.silentCapsules,
      worldManifest: this.getWorldManifest(space),
      state: this.getPublicState(),
    };
  }

  updateMissionConfig({ missionId, goalPrompt, orchestrationPreferences, signalTriggers, maxAutoRounds }) {
    const mission = missionId ? this.state.missions[missionId] : this.getActiveMission();
    if (!mission) throw new Error("Mission not found");
    if (typeof goalPrompt === "string") {
      mission.missionContract.goalPrompt = goalPrompt;
    }
    if (Array.isArray(orchestrationPreferences)) {
      mission.missionContract.orchestrationPreferences = orchestrationPreferences.map((s) => String(s)).filter(Boolean);
    }
    if (Array.isArray(signalTriggers)) {
      mission.missionContract.signalTriggers = signalTriggers
        .map((t) => ({
          topic: String(t.topic || ""),
          policy: ["auto", "suggest", "manual"].includes(t.policy) ? t.policy : "suggest",
          debounceMs: Number.isFinite(Number(t.debounceMs)) ? Number(t.debounceMs) : 400,
        }))
        .filter((t) => t.topic);
    }
    if (Number.isFinite(Number(maxAutoRounds))) {
      mission.missionContract.maxAutoRounds = Math.max(1, Math.min(10, Number(maxAutoRounds)));
    }
    this.#save();
    return this.getPublicState();
  }

  /* ---------------- Practice Room Pool Methods ---------------- */

  getPracticeQuestions(filters = {}) {
    const errors = this.state.pool.practice_errors || [];
    const wrongIds = new Set(errors.filter((e) => !e.mastered && e.questionId).map((e) => e.questionId));
    return filterQuestions(this.questions, filters, wrongIds);
  }

  setActivePracticeQuestion(questionId) {
    const q = this.questions.find((item) => item.id === questionId);
    if (!q) return null;
    const now = nowIso();
    this.state.pool.practice_context.activeQuestion = q;
    this.state.pool.practice_timer = {
      elapsedSec: 0,
      paused: false,
      resetAt: now,
      updatedAt: now,
      lastAction: "question_change",
    };
    this.recordSignal(
      "local:questionChanged",
      { questionId: q.id, exam: q.exam, section: q.section },
      "practice-room"
    );
    this.#save();
    return q;
  }

  addPracticeError(payload) {
    const errors = this.state.pool.practice_errors;
    const now = nowIso();
    if (payload.questionId) {
      const idx = errors.findIndex((e) => e.questionId === payload.questionId);
      if (idx !== -1) {
        errors[idx] = {
          ...errors[idx],
          userAnswer: payload.userAnswer ?? errors[idx].userAnswer,
          correctAnswer: payload.correctAnswer ?? errors[idx].correctAnswer,
          note: payload.note ?? errors[idx].note,
          wrongCount: (errors[idx].wrongCount || 1) + 1,
          updatedAt: now,
        };
        this.#save();
        return errors[idx];
      }
    }
    const entry = {
      id: `err-${crypto.randomUUID().slice(0, 8)}`,
      exam: String(payload.exam || "GRE").toUpperCase(),
      questionId: payload.questionId || null,
      questionType: payload.questionType || "practice",
      prompt: payload.prompt || "",
      userAnswer: payload.userAnswer || "",
      correctAnswer: payload.correctAnswer || "",
      tags: Array.isArray(payload.tags) ? payload.tags : [],
      note: payload.note || "",
      mastered: false,
      wrongCount: 1,
      createdAt: now,
      updatedAt: now,
    };
    errors.unshift(entry);
    this.#save();
    return entry;
  }

  submitPracticeAnswer({ questionId, userAnswer, durationSec = 0, autoLogError = true }) {
    const question = this.questions.find((q) => q.id === questionId);
    if (!question) return null;

    const result = gradeAnswer(question, userAnswer);
    const stats = this.state.pool.practice_context.sessionStats;
    stats.answered += 1;
    if (result.isCorrect) stats.correct += 1;
    stats.totalDurationSec += Number(durationSec) || 0;

    let loggedError = null;
    if (!result.isCorrect && autoLogError) {
      loggedError = this.addPracticeError({
        exam: question.exam,
        questionId: question.id,
        questionType: question.section || question.type,
        prompt: question.word ? `${question.prompt} (${question.word})` : question.prompt,
        userAnswer: result.userSummary,
        correctAnswer: result.correctSummary,
        tags: question.tags && question.tags.length ? [question.tags[0]] : ["待复盘"],
        note: question.explanation || "",
      });
    }

    const attempt = {
      questionId: question.id,
      exam: question.exam,
      type: question.type,
      ...result,
      explanation: question.explanation || "",
      durationSec: Number(durationSec) || 0,
      loggedError,
      timestamp: nowIso(),
    };

    this.state.pool.practice_context.activeQuestion = question;
    this.state.pool.practice_context.lastAttempt = attempt;

    this.recordSignal(
      "local:answerSubmitted",
      {
        questionId: question.id,
        exam: question.exam,
        isCorrect: result.isCorrect,
        userSummary: result.userSummary,
      },
      "practice-room"
    );

    this.#save();
    return {
      ...attempt,
      sessionStats: stats,
      practiceErrorsCount: this.state.pool.practice_errors.length,
    };
  }

  /* ---------------- User Sovereignty & Timeline ---------------- */

  #cleanupOrphanOverlayPatches(mission, frame, reason = "owner_lifecycle_cleanup") {
    if (!mission || !Array.isArray(mission.overlayPatches) || mission.overlayPatches.length === 0) {
      return [];
    }
    const liveIds = new Set((frame?.blocks || []).map((b) => b.id));
    const kept = [];
    const removed = [];
    for (const p of mission.overlayPatches) {
      if (liveIds.has(p.ownerBlockId)) {
        kept.push(p);
      } else {
        removed.push(p);
      }
    }
    if (removed.length > 0) {
      mission.overlayPatches = kept;
      this.recordSignal(
        "local:overlayPatchRemoved",
        {
          removedIds: removed.map((p) => p.id),
          ownerBlockIds: [...new Set(removed.map((p) => p.ownerBlockId))],
          targetBlockIds: [...new Set(removed.map((p) => p.targetBlockId))],
          reason,
        },
        "host"
      );
    }
    return removed;
  }

  applyUserAction(action) {
    const mission = this.getActiveMission();
    const frame = this.getActiveFrame(mission);
    const { blocks, userOverrides } = applyUserBlockAction(frame.blocks, frame.userLayoutOverrides, action);
    frame.blocks = blocks;
    frame.userLayoutOverrides = userOverrides;
    this.#cleanupOrphanOverlayPatches(mission, frame, `user_action:${action?.type || "unknown"}`);
    this.#save();
    return this.getPublicState();
  }

  restoreSceneFrame(frameId) {
    const mission = this.getActiveMission();
    const target = mission.frames.find((f) => f.frameId === frameId);
    if (!target) {
      throw new Error(`Frame not found: ${frameId}`);
    }
    mission.activeFrameId = target.frameId;
    this.#cleanupOrphanOverlayPatches(mission, target, `restore_frame:${target.frameId}`);
    this.#save();
    return this.getPublicState();
  }

  crystallizeBlock(blockId) {
    const mission = this.getActiveMission();
    const frame = this.getActiveFrame(mission);
    const blk = frame.blocks.find((b) => b.id === blockId);
    if (!blk) throw new Error(`Block not found: ${blockId}`);

    const surface = {
      id: `sf_crys_${crypto.randomUUID().slice(0, 8)}`,
      title: blk.title,
      sourceMissionId: mission.id,
      sourceFrameId: frame.frameId,
      sourceBlockId: blk.id,
      track: blk.kind === "code_slot" ? "code" : "primitives",
      blockSnapshot: structuredClone(blk),
      createdAt: nowIso(),
    };
    this.state.crystallizedSurfaces.unshift(surface);
    this.#save();
    return { surface, state: this.getPublicState() };
  }

  deleteCrystallizedSurface(surfaceId) {
    this.state.crystallizedSurfaces = this.state.crystallizedSurfaces.filter((s) => s.id !== surfaceId);
    this.#save();
    return this.getPublicState();
  }

  addPoolRecord(table, record) {
    const tbl = String(table || "notes").replace(/[^a-zA-Z0-9_]/g, "_");
    if (!Array.isArray(this.state.pool[tbl])) {
      this.state.pool[tbl] = [];
    }
    const row = {
      id: record?.id ? String(record.id) : `row_${crypto.randomUUID().slice(0, 8)}`,
      ...record,
      createdAt: record?.createdAt || nowIso(),
    };
    this.state.pool[tbl].push(row);
    this.#save();
    return row;
  }

  queryPoolTable(table, filter = null) {
    const tbl = String(table || "notes").replace(/[^a-zA-Z0-9_]/g, "_");
    const val = this.state.pool?.[tbl];
    if (Array.isArray(val)) {
      let rows = val;
      if (filter && typeof filter === "object") {
        const entries = Object.entries(filter).filter(([, v]) => v !== undefined);
        if (entries.length > 0) {
          rows = val.filter((row) => entries.every(([k, v]) => row?.[k] === v));
        }
      }
      return { table: tbl, rows };
    }
    if (val && typeof val === "object") {
      return { table: tbl, rows: [val], value: val };
    }
    return { table: tbl, rows: [] };
  }

  upsertPoolRecord(table, record = {}) {
    const tbl = String(table || "notes").replace(/[^a-zA-Z0-9_]/g, "_");
    const rec = record && typeof record === "object" && !Array.isArray(record) ? record : {};
    const OBJECT_TABLES = new Set(["practice_timer", "practice_context"]);
    const current = this.state.pool[tbl];
    const now = nowIso();

    if (OBJECT_TABLES.has(tbl) || (current && typeof current === "object" && !Array.isArray(current))) {
      const base = current && typeof current === "object" && !Array.isArray(current) ? current : {};
      const next = {
        ...base,
        ...rec,
        updatedAt: now,
      };
      this.state.pool[tbl] = next;
      this.#save();
      return { table: tbl, row: next };
    }

    if (!Array.isArray(this.state.pool[tbl])) {
      this.state.pool[tbl] = [];
    }
    const rows = this.state.pool[tbl];
    if (rec.id !== undefined && rec.id !== null) {
      const targetId = String(rec.id);
      const idx = rows.findIndex((r) => String(r?.id) === targetId);
      if (idx !== -1) {
        rows[idx] = {
          ...rows[idx],
          ...rec,
          id: targetId,
          updatedAt: now,
        };
        this.#save();
        return { table: tbl, row: rows[idx] };
      }
    }

    const row = {
      id: rec.id ? String(rec.id) : `row_${crypto.randomUUID().slice(0, 8)}`,
      ...rec,
      createdAt: rec.createdAt || now,
      updatedAt: now,
    };
    rows.push(row);
    this.#save();
    return { table: tbl, row };
  }

  updatePracticeTimer({ action = "tick", elapsedSec, paused, baseResetAt } = {}) {
    if (
      !this.state.pool.practice_timer ||
      typeof this.state.pool.practice_timer !== "object" ||
      Array.isArray(this.state.pool.practice_timer)
    ) {
      this.state.pool.practice_timer = createDefaultPracticeTimer();
    }
    const timer = this.state.pool.practice_timer;
    const now = nowIso();

    if (action === "tick") {
      if (timer.paused === true) {
        return { ignored: true, reason: "paused", practice_timer: timer, state: this.getPublicState() };
      }
      if (typeof baseResetAt === "string" && baseResetAt && baseResetAt !== timer.resetAt) {
        return { ignored: true, reason: "stale_reset_at", practice_timer: timer, state: this.getPublicState() };
      }
      const curSec = Number.isFinite(Number(timer.elapsedSec)) ? Number(timer.elapsedSec) : 0;
      const nextSec =
        Number.isFinite(Number(elapsedSec)) && Number(elapsedSec) > curSec
          ? Math.round(Number(elapsedSec))
          : curSec + 1;
      this.state.pool.practice_timer = {
        ...timer,
        elapsedSec: nextSec,
        updatedAt: now,
        lastAction: "tick",
      };
    } else if (action === "reset") {
      this.state.pool.practice_timer = {
        elapsedSec: 0,
        paused: false,
        resetAt: now,
        updatedAt: now,
        lastAction: "reset",
      };
    } else if (action === "pause") {
      this.state.pool.practice_timer = {
        ...timer,
        paused: true,
        updatedAt: now,
        lastAction: "pause",
      };
    } else if (action === "resume") {
      this.state.pool.practice_timer = {
        ...timer,
        paused: false,
        updatedAt: now,
        lastAction: "resume",
      };
    } else if (action === "set") {
      this.state.pool.practice_timer = {
        ...timer,
        ...(Number.isFinite(Number(elapsedSec)) ? { elapsedSec: Math.max(0, Math.round(Number(elapsedSec))) } : {}),
        ...(typeof paused === "boolean" ? { paused } : {}),
        updatedAt: now,
        lastAction: "set",
      };
    }

    this.#save();
    return {
      ignored: false,
      practice_timer: this.state.pool.practice_timer,
      state: this.getPublicState(),
    };
  }

  emitHostSignal(topic, payload = {}, source = "host") {
    const t = String(topic || "");
    const p = payload && typeof payload === "object" ? payload : {};
    const now = nowIso();

    if (t === "local:practice.resetTimer") {
      this.state.pool.practice_timer = {
        elapsedSec: 0,
        paused: false,
        resetAt: now,
        updatedAt: now,
        lastAction: "reset",
      };
      this.recordSignal(t, p, source);
      return {
        handled: true,
        deterministic: true,
        llmTokensUsed: 0,
        topic: t,
        pool: this.state.pool,
        state: this.getPublicState(),
      };
    }

    if (t === "local:practice.togglePause") {
      const cur =
        this.state.pool.practice_timer && typeof this.state.pool.practice_timer === "object"
          ? this.state.pool.practice_timer
          : createDefaultPracticeTimer(now);
      const nextPaused = typeof p.paused === "boolean" ? p.paused : !Boolean(cur.paused);
      this.state.pool.practice_timer = {
        ...cur,
        paused: nextPaused,
        updatedAt: now,
        lastAction: nextPaused ? "pause" : "resume",
      };
      this.recordSignal(t, { ...p, paused: nextPaused }, source);
      return {
        handled: true,
        deterministic: true,
        llmTokensUsed: 0,
        topic: t,
        pool: this.state.pool,
        state: this.getPublicState(),
      };
    }

    if (t === "local:practice.nextQuestion" || t === "local:practice.prevQuestion") {
      const list = this.getPracticeQuestions({
        exam: p.exam || "ALL",
        type: p.type || "ALL",
        wrongOnly: Boolean(p.wrongOnly),
      });
      if (!list.length) {
        this.recordSignal(t, { ...p, empty: true }, source);
        return {
          handled: false,
          deterministic: true,
          llmTokensUsed: 0,
          topic: t,
          pool: this.state.pool,
          state: this.getPublicState(),
        };
      }
      const curId = this.state.pool.practice_context?.activeQuestion?.id;
      const curIdx = list.findIndex((q) => q.id === curId);
      const nextIdx =
        t === "local:practice.nextQuestion"
          ? curIdx === -1
            ? 0
            : Math.min(list.length - 1, curIdx + 1)
          : curIdx === -1
            ? 0
            : Math.max(0, curIdx - 1);
      const targetQ = this.setActivePracticeQuestion(list[nextIdx].id);
      this.recordSignal(t, { questionId: targetQ?.id || null, index: nextIdx, total: list.length }, source);
      return {
        handled: Boolean(targetQ),
        deterministic: true,
        llmTokensUsed: 0,
        topic: t,
        question: targetQ,
        pool: this.state.pool,
        state: this.getPublicState(),
      };
    }

    if (t === "local:practice.selectQuestion") {
      const qId = p.questionId ? String(p.questionId) : "";
      const targetQ = qId ? this.setActivePracticeQuestion(qId) : null;
      this.recordSignal(t, { questionId: qId, found: Boolean(targetQ) }, source);
      return {
        handled: Boolean(targetQ),
        deterministic: true,
        llmTokensUsed: 0,
        topic: t,
        ...(targetQ ? { question: targetQ } : {}),
        pool: this.state.pool,
        state: this.getPublicState(),
      };
    }

    if (t === "local:practice.syncTimer") {
      const cur =
        this.state.pool.practice_timer && typeof this.state.pool.practice_timer === "object"
          ? this.state.pool.practice_timer
          : createDefaultPracticeTimer(now);
      this.state.pool.practice_timer = {
        ...cur,
        ...(Number.isFinite(Number(p.elapsedSec)) ? { elapsedSec: Math.max(0, Math.round(Number(p.elapsedSec))) } : {}),
        ...(typeof p.paused === "boolean" ? { paused: p.paused } : {}),
        updatedAt: now,
        lastAction: "sync",
      };
      this.recordSignal(t, p, source);
      return {
        handled: true,
        deterministic: true,
        llmTokensUsed: 0,
        topic: t,
        pool: this.state.pool,
        state: this.getPublicState(),
      };
    }

    if (t.startsWith("local:hostApp.")) {
      const activeSpace = this.getActiveMission();
      const ctx = this.getSpaceContext(activeSpace.id);
      const action = t.slice("local:hostApp.".length);
      upsertScopedPoolBucket(
        this.state.missions,
        this.state.scopedPools,
        ctx,
        "host_app_state",
        {
          lastAction: action,
          lastPayload: p,
          ...(action === "switchTab" && p.tab ? { activeTab: String(p.tab) } : {}),
          updatedAt: now,
        },
        { entityKind: "domain_entity", asObject: true }
      );
      this.recordSignal(t, p, source);
      return {
        handled: true,
        deterministic: true,
        llmTokensUsed: 0,
        topic: t,
        pool: this.state.pool,
        scopedPool: getVisibleScopedPoolSnapshot(this.state.missions, this.state.scopedPools, ctx),
        state: this.getPublicState(),
      };
    }

    this.recordSignal(t, p, source);
    return {
      handled: false,
      deterministic: true,
      llmTokensUsed: 0,
      topic: t,
      pool: this.state.pool,
      state: this.getPublicState(),
    };
  }

  attachOverlayPatch({
    missionId,
    targetBlockId,
    ownerBlockId,
    title = "无损外挂补丁",
    description = "",
    patchType = "action_bar",
    overlaySpec = {},
  }) {
    const mission = missionId ? this.state.missions[missionId] : this.getActiveMission();
    if (!mission) throw new Error("Mission not found");
    const frame = this.getActiveFrame(mission);
    const targetBlock = frame.blocks.find((b) => b.id === targetBlockId);
    if (!targetBlock) {
      throw new Error(`Target block not found: ${targetBlockId}`);
    }
    if (!Array.isArray(mission.overlayPatches)) {
      mission.overlayPatches = [];
    }
    const validType = ["badge_overlay", "style_hook", "signal_bridge", "action_bar"].includes(patchType)
      ? patchType
      : "action_bar";
    const patch = {
      id: `ovp_${crypto.randomUUID().replace(/-/g, "").slice(0, 8)}`,
      tier: "L2",
      targetBlockId: String(targetBlockId),
      ownerBlockId: String(ownerBlockId),
      title: String(title || "无损外挂补丁"),
      description: String(description || ""),
      patchType: validType,
      overlaySpec: structuredClone(overlaySpec && typeof overlaySpec === "object" ? overlaySpec : {}),
      createdAt: nowIso(),
    };
    mission.overlayPatches.push(patch);
    this.#save();
    return patch;
  }

  removeOverlayPatches({ missionId, patchId, ownerBlockId, targetBlockId } = {}) {
    const mission = missionId ? this.state.missions[missionId] : this.getActiveMission();
    if (!mission) throw new Error("Mission not found");
    if (!Array.isArray(mission.overlayPatches)) {
      mission.overlayPatches = [];
    }
    const hasFilter = Boolean(patchId || ownerBlockId || targetBlockId);
    if (!hasFilter) {
      return { removedCount: 0, removedPatches: [], state: this.getPublicState() };
    }
    const kept = [];
    const removed = [];
    for (const p of mission.overlayPatches) {
      const match =
        (!patchId || p.id === patchId) &&
        (!ownerBlockId || p.ownerBlockId === ownerBlockId) &&
        (!targetBlockId || p.targetBlockId === targetBlockId);
      if (match) {
        removed.push(p);
      } else {
        kept.push(p);
      }
    }
    if (removed.length > 0) {
      mission.overlayPatches = kept;
      this.recordSignal(
        "local:overlayPatchRemoved",
        {
          removedIds: removed.map((p) => p.id),
          ownerBlockIds: [...new Set(removed.map((p) => p.ownerBlockId))],
          targetBlockIds: [...new Set(removed.map((p) => p.targetBlockId))],
          reason: "explicit_remove",
        },
        "host"
      );
      this.#save();
    }
    return {
      removedCount: removed.length,
      removedPatches: removed,
      state: this.getPublicState(),
    };
  }

  upgradeMainWindowBlock({ missionId, blockId, upgradeSpec = {}, childBlockSpec = null }) {
    const mission = missionId ? this.state.missions[missionId] : this.getActiveMission();
    if (!mission) throw new Error("Mission not found");
    const frame = this.getActiveFrame(mission);
    const target = frame.blocks.find((b) => b.id === blockId);
    if (!target) {
      throw new Error(`Block not found: ${blockId}`);
    }

    if (target.userLocked === true) {
      return {
        upgraded: false,
        blocked: true,
        lockBlocked: true,
        targetBlockId: target.id,
        error: `区块「${target.title}」(${target.id}) 处于 🔒 锁定状态，L3 源码升级已被内核物理拦截。请先手动解锁后再升级，或改用 L2 无损外挂补丁。`,
      };
    }

    if (!Array.isArray(mission.blockSnapshots)) {
      mission.blockSnapshots = [];
    }
    const snap = {
      snapshotId: `snap_${crypto.randomUUID().replace(/-/g, "").slice(0, 8)}`,
      blockId: target.id,
      frameId: frame.frameId,
      summary: String(upgradeSpec?.label || upgradeSpec?.title || upgradeSpec?.description || `L3 升级前快照 (${target.id})`),
      createdAt: nowIso(),
      blockSnapshot: structuredClone(target),
    };
    mission.blockSnapshots.unshift(snap);
    if (mission.blockSnapshots.length > 50) {
      mission.blockSnapshots = mission.blockSnapshots.slice(0, 50);
    }

    const rawPatches = [{ op: "upgrade_block", blockId: target.id, upgradeSpec }];
    if (childBlockSpec && typeof childBlockSpec === "object") {
      rawPatches.push({ op: "add_block", block: childBlockSpec });
    }
    const guardResult = applySovereignPatches(frame.blocks, frame.userLayoutOverrides, rawPatches);

    const nextOverrides = structuredClone(frame.userLayoutOverrides || {});
    const upgradedTarget = guardResult.nextBlocks.find((b) => b.id === target.id);
    if (upgradedTarget) {
      upgradedTarget.userModified = true;
    }
    const addedChild = childBlockSpec
      ? guardResult.nextBlocks.find((b) => b.id === childBlockSpec.id) ||
        guardResult.nextBlocks.find((b) => !frame.blocks.some((oldB) => oldB.id === b.id))
      : null;
    if (addedChild) {
      addedChild.userModified = true;
      nextOverrides[addedChild.id] = {
        x: addedChild.rect.x,
        y: addedChild.rect.y,
        w: addedChild.rect.w,
        h: addedChild.rect.h,
      };
    }

    const newFrameId = `frm_${crypto.randomUUID().slice(0, 8)}`;
    const newFrame = {
      frameId: newFrameId,
      parentFrameId: frame.frameId,
      createdAt: nowIso(),
      triggerSummary: `L3 显式升级主窗口 (${target.id} → v${upgradedTarget?.practiceSpec?.version || "next"})`,
      blocks: guardResult.nextBlocks,
      userLayoutOverrides: nextOverrides,
    };
    mission.frames.push(newFrame);
    mission.activeFrameId = newFrameId;

    mission.audits.unshift({
      id: `aud_${crypto.randomUUID().slice(0, 8)}`,
      timestamp: nowIso(),
      frameId: newFrameId,
      triggerSummary: newFrame.triggerSummary,
      staleDiscarded: false,
      rawPatchesCount: rawPatches.length,
      appliedCount: guardResult.appliedPatches.length,
      rejectedReasons: guardResult.rejectedReasons,
      patches: rawPatches,
      turnSummary: `L3 升级主窗口 ${target.id} 并生成快照 ${snap.snapshotId}`,
    });
    if (mission.audits.length > 50) {
      mission.audits = mission.audits.slice(0, 50);
    }

    this.#save();
    return {
      upgraded: true,
      blocked: false,
      lockBlocked: false,
      snapshotId: snap.snapshotId,
      snapshot: snap,
      targetBlock: upgradedTarget,
      ...(addedChild ? { childBlock: addedChild } : {}),
      guardResult,
      newFrame,
      state: this.getPublicState(),
    };
  }

  rollbackBlockSnapshot({ missionId, snapshotId, blockId } = {}) {
    const mission = missionId ? this.state.missions[missionId] : this.getActiveMission();
    if (!mission) throw new Error("Mission not found");
    const snapshots = Array.isArray(mission.blockSnapshots) ? mission.blockSnapshots : [];
    const snap = snapshotId
      ? snapshots.find((s) => s.snapshotId === snapshotId)
      : blockId
        ? snapshots.find((s) => s.blockId === blockId)
        : snapshots[0];
    if (!snap) {
      throw new Error(`Snapshot not found: ${snapshotId || blockId || "latest"}`);
    }

    const frame = this.getActiveFrame(mission);
    const nextBlocks = frame.blocks.map((b) => normalizeBlock(b));
    const restoredBlock = normalizeBlock(structuredClone(snap.blockSnapshot));
    const idx = nextBlocks.findIndex((b) => b.id === snap.blockId);
    if (idx !== -1) {
      nextBlocks[idx] = restoredBlock;
    } else {
      nextBlocks.push(restoredBlock);
    }

    const newFrameId = `frm_${crypto.randomUUID().slice(0, 8)}`;
    const newFrame = {
      frameId: newFrameId,
      parentFrameId: frame.frameId,
      createdAt: nowIso(),
      triggerSummary: `L3 快照回滚 (${snap.snapshotId} → ${snap.blockId})`,
      blocks: nextBlocks,
      userLayoutOverrides: structuredClone(frame.userLayoutOverrides || {}),
    };
    mission.frames.push(newFrame);
    mission.activeFrameId = newFrameId;
    this.#cleanupOrphanOverlayPatches(mission, newFrame, `rollback_snapshot:${snap.snapshotId}`);

    mission.audits.unshift({
      id: `aud_${crypto.randomUUID().slice(0, 8)}`,
      timestamp: nowIso(),
      frameId: newFrameId,
      triggerSummary: newFrame.triggerSummary,
      staleDiscarded: false,
      rawPatchesCount: 1,
      appliedCount: 1,
      rejectedReasons: [],
      patches: [{ op: "rollback_snapshot", snapshotId: snap.snapshotId, blockId: snap.blockId }],
      turnSummary: `用户主权回滚快照 ${snap.snapshotId}，恢复 ${snap.blockId}`,
    });
    if (mission.audits.length > 50) {
      mission.audits = mission.audits.slice(0, 50);
    }

    this.#save();
    return {
      snapshotId: snap.snapshotId,
      restoredBlock,
      newFrame,
      state: this.getPublicState(),
    };
  }

  getNegotiationSession(sessionId) {
    return this.negotiationSessions.get(sessionId) || null;
  }

  saveNegotiationSession(session) {
    if (session?.sessionId) {
      this.negotiationSessions.set(session.sessionId, session);
    }
    return session;
  }

  /* ---------------- Per-Window Multi-Turn Conversation & Refinement ---------------- */

  getBlockConversation(blockId, missionId = null) {
    const mission = missionId ? this.state.missions[missionId] : this.getActiveMission();
    if (!mission) throw new Error("Mission not found");
    ensureSpaceMetaFields(mission);
    const list = mission.blockConversations?.[blockId];
    return Array.isArray(list) ? structuredClone(list) : [];
  }

  appendBlockConversation(blockId, entries = [], missionId = null) {
    const mission = missionId ? this.state.missions[missionId] : this.getActiveMission();
    if (!mission) throw new Error("Mission not found");
    ensureSpaceMetaFields(mission);
    if (!blockId) return [];
    if (!Array.isArray(mission.blockConversations[blockId])) {
      mission.blockConversations[blockId] = [];
    }
    const list = mission.blockConversations[blockId];
    for (const entry of entries) {
      if (!entry || !entry.content) continue;
      list.push({
        id: entry.id || `msg_${crypto.randomUUID().slice(0, 8)}`,
        role: entry.role === "assistant" ? "assistant" : "user",
        content: String(entry.content),
        timestamp: entry.timestamp || nowIso(),
        ...(entry.frameId ? { frameId: String(entry.frameId) } : {}),
        ...(entry.snapshotId ? { snapshotId: String(entry.snapshotId) } : {}),
        ...(typeof entry.appliedPatch === "boolean" ? { appliedPatch: entry.appliedPatch } : {}),
        ...(entry.needsClarification ? { needsClarification: true } : {}),
        ...(entry.runtimeError ? { runtimeError: String(entry.runtimeError) } : {}),
        ...(entry.kind ? { kind: String(entry.kind) } : {}),
      });
    }
    if (list.length > 40) {
      mission.blockConversations[blockId] = list.slice(-40);
    }
    this.#save();
    return structuredClone(mission.blockConversations[blockId]);
  }

  clearBlockConversation(blockId, missionId = null) {
    const mission = missionId ? this.state.missions[missionId] : this.getActiveMission();
    if (!mission) throw new Error("Mission not found");
    ensureSpaceMetaFields(mission);
    if (mission.blockConversations && blockId in mission.blockConversations) {
      delete mission.blockConversations[blockId];
      this.#save();
    }
    return this.getPublicState();
  }

  refineBlockWithSnapshot({
    missionId = null,
    blockId,
    patch = null,
    userMessage = "",
    assistantReply = "",
    needsClarification = false,
    runtimeError = "",
    poolWrites = [],
  } = {}) {
    const mission = missionId ? this.state.missions[missionId] : this.getActiveMission();
    if (!mission) throw new Error("Mission not found");
    ensureSpaceMetaFields(mission);
    const frame = this.getActiveFrame(mission);
    const idx = frame.blocks.findIndex((b) => b.id === blockId);
    if (idx === -1) {
      throw new Error(`Block not found: ${blockId}`);
    }
    const target = frame.blocks[idx];

    if (!patch || typeof patch !== "object") {
      // Pure discussion / clarification turn — no block mutation, no frame bloat
      const messages = this.appendBlockConversation(
        blockId,
        [
          {
            role: "user",
            content: userMessage,
            ...(runtimeError ? { runtimeError } : {}),
            kind: "discuss",
          },
          {
            role: "assistant",
            content: assistantReply || "请补充更具体的调整方向。",
            appliedPatch: false,
            needsClarification: Boolean(needsClarification),
            kind: "discuss",
          },
        ],
        mission.id
      );
      return {
        appliedPatch: false,
        lockBlocked: false,
        targetBlock: target,
        messages,
        state: this.getPublicState(),
      };
    }

    if (target.userLocked === true) {
      return {
        appliedPatch: false,
        lockBlocked: true,
        targetBlockId: target.id,
        error: `区块「${target.title}」(${target.id}) 处于 🔒 锁定状态，AI 迭代修改已被物理拦截。请先解锁后再继续修改。`,
      };
    }

    if (!Array.isArray(mission.blockSnapshots)) {
      mission.blockSnapshots = [];
    }
    const snap = {
      snapshotId: `snap_${crypto.randomUUID().replace(/-/g, "").slice(0, 8)}`,
      blockId: target.id,
      frameId: frame.frameId,
      summary: `对话迭代前 · ${String(userMessage).slice(0, 26)}`,
      createdAt: nowIso(),
      blockSnapshot: structuredClone(target),
    };
    mission.blockSnapshots.unshift(snap);
    if (mission.blockSnapshots.length > 50) {
      mission.blockSnapshots = mission.blockSnapshots.slice(0, 50);
    }

    const nextBlocks = frame.blocks.map((b) => normalizeBlock(b));
    const safePatch = structuredClone(patch);
    delete safePatch.id;
    delete safePatch.rect;
    delete safePatch.userLocked;
    delete safePatch.collapsed;

    const mergedRaw = {
      ...target,
      ...safePatch,
      id: target.id,
      rect: target.rect,
      userLocked: target.userLocked,
      userModified: true,
      collapsed: target.collapsed,
      ...(target.companionIntent ? { companionIntent: target.companionIntent } : {}),
    };
    const updatedBlock = normalizeBlock(mergedRaw, target.rect);
    nextBlocks[idx] = updatedBlock;

    if (Array.isArray(poolWrites)) {
      for (const w of poolWrites) {
        if (w && typeof w.table === "string" && w.record && typeof w.record === "object") {
          this.addPoolRecord(w.table, w.record);
        }
      }
    }

    const newFrameId = `frm_${crypto.randomUUID().slice(0, 8)}`;
    const newFrame = {
      frameId: newFrameId,
      parentFrameId: frame.frameId,
      createdAt: nowIso(),
      triggerSummary: `窗口多轮迭代 (${updatedBlock.title.slice(0, 14)})`,
      blocks: nextBlocks,
      userLayoutOverrides: structuredClone(frame.userLayoutOverrides || {}),
    };
    mission.frames.push(newFrame);
    mission.activeFrameId = newFrameId;

    mission.audits.unshift({
      id: `aud_${crypto.randomUUID().slice(0, 8)}`,
      timestamp: nowIso(),
      frameId: newFrameId,
      triggerSummary: newFrame.triggerSummary,
      staleDiscarded: false,
      rawPatchesCount: 1,
      appliedCount: 1,
      rejectedReasons: [],
      patches: [{ op: "refine_block", blockId: target.id, snapshotId: snap.snapshotId }],
      turnSummary: assistantReply || `迭代更新区块 ${target.id}`,
    });
    if (mission.audits.length > 50) {
      mission.audits = mission.audits.slice(0, 50);
    }

    const messages = this.appendBlockConversation(
      blockId,
      [
        {
          role: "user",
          content: userMessage,
          ...(runtimeError ? { runtimeError } : {}),
          kind: "refine",
        },
        {
          role: "assistant",
          content: assistantReply || `已根据你的要求更新「${updatedBlock.title}」。`,
          frameId: newFrameId,
          snapshotId: snap.snapshotId,
          appliedPatch: true,
          kind: "refine",
        },
      ],
      mission.id
    );

    this.#save();
    return {
      appliedPatch: true,
      lockBlocked: false,
      snapshotId: snap.snapshotId,
      snapshot: snap,
      targetBlock: updatedBlock,
      newFrame,
      messages,
      state: this.getPublicState(),
    };
  }

  recordSignal(topic, payload, source = "host") {
    const entry = {
      id: `sig_${crypto.randomUUID().slice(0, 8)}`,
      topic: String(topic),
      payload: payload ?? {},
      source,
      timestamp: nowIso(),
    };
    this.state.signals.push(entry);
    if (this.state.signals.length > 100) {
      this.state.signals = this.state.signals.slice(-100);
    }
    this.#save();
    return entry;
  }

  resetAutoRounds() {
    const mission = this.getActiveMission();
    mission.autoRoundsUsed = 0;
    this.#save();
    return this.getPublicState();
  }

  commitDirectorTurn({
    missionId,
    baseFrameId,
    inputHash,
    triggerSummary,
    isAutoSignal,
    drawnRegion = null,
    drawnIntent = "",
    directorResponse,
  }) {
    const mission = this.state.missions[missionId] || this.getActiveMission();
    const currentFrame = this.getActiveFrame(mission);

    if (mission.lastInputHash && inputHash && mission.lastInputHash !== inputHash) {
      mission.audits.unshift({
        id: `aud_${crypto.randomUUID().slice(0, 8)}`,
        timestamp: nowIso(),
        triggerSummary,
        inputHash,
        staleDiscarded: true,
        rawPatchesCount: Array.isArray(directorResponse?.patches) ? directorResponse.patches.length : 0,
        appliedCount: 0,
        rejectedReasons: [],
        turnSummary: directorResponse?.turnSummary || "stale response discarded",
      });
      this.#save();
      return { staleDiscarded: true, guardResult: null, state: this.getPublicState() };
    }

    const baseFrame = mission.frames.find((f) => f.frameId === baseFrameId) || currentFrame;
    const guardResult = applySovereignPatches(
      baseFrame.blocks,
      baseFrame.userLayoutOverrides,
      directorResponse.patches || []
    );

    const nextOverrides = structuredClone(baseFrame.userLayoutOverrides || {});

    if (drawnRegion && typeof drawnRegion === "object") {
      const targetRect = normalizeRect(drawnRegion);
      const baseIds = new Set(baseFrame.blocks.map((b) => b.id));
      const addedBlock = guardResult.nextBlocks.find((b) => !baseIds.has(b.id));
      if (addedBlock) {
        const maxZ = guardResult.nextBlocks.reduce((m, b) => Math.max(m, b.rect.z || 1), 1);
        addedBlock.rect = { ...targetRect, z: maxZ + 1 };
        addedBlock.userModified = true;
        if (drawnIntent) {
          addedBlock.companionIntent = String(drawnIntent);
        }
        nextOverrides[addedBlock.id] = {
          x: addedBlock.rect.x,
          y: addedBlock.rect.y,
          w: addedBlock.rect.w,
          h: addedBlock.rect.h,
        };
      }
    }

    if (Array.isArray(directorResponse.poolWrites)) {
      for (const w of directorResponse.poolWrites) {
        if (w && typeof w.table === "string" && w.record && typeof w.record === "object") {
          this.addPoolRecord(w.table, w.record);
        }
      }
    }

    if (Array.isArray(directorResponse.emitSignals)) {
      for (const s of directorResponse.emitSignals) {
        if (s && typeof s.topic === "string") {
          this.recordSignal(s.topic, s.payload, "reactive-canvas");
        }
      }
    }

    if (isAutoSignal) {
      mission.autoRoundsUsed += 1;
    } else {
      mission.autoRoundsUsed = 0;
    }

    const newFrameId = `frm_${crypto.randomUUID().slice(0, 8)}`;
    const newFrame = {
      frameId: newFrameId,
      parentFrameId: baseFrame.frameId,
      createdAt: nowIso(),
      triggerSummary: String(triggerSummary || directorResponse.turnSummary || "AI 导演重排"),
      blocks: guardResult.nextBlocks,
      userLayoutOverrides: nextOverrides,
    };

    mission.frames.push(newFrame);
    mission.activeFrameId = newFrameId;
    this.#cleanupOrphanOverlayPatches(mission, newFrame, "director_turn");

    if (drawnRegion && typeof drawnRegion === "object" && drawnIntent) {
      const baseIds = new Set(baseFrame.blocks.map((b) => b.id));
      const addedBlock = guardResult.nextBlocks.find((b) => !baseIds.has(b.id));
      if (addedBlock) {
        ensureSpaceMetaFields(mission);
        if (!Array.isArray(mission.blockConversations[addedBlock.id])) {
          mission.blockConversations[addedBlock.id] = [];
        }
        mission.blockConversations[addedBlock.id].push(
          {
            id: `msg_${crypto.randomUUID().slice(0, 8)}`,
            role: "user",
            content: String(drawnIntent),
            timestamp: nowIso(),
            kind: "create",
          },
          {
            id: `msg_${crypto.randomUUID().slice(0, 8)}`,
            role: "assistant",
            content: String(
              directorResponse.turnSummary ||
                `已在指定区域生成「${addedBlock.title}」。如果还没有完全达到你的预期，可以直接在这里继续对话微调或修复。`
            ),
            timestamp: nowIso(),
            frameId: newFrameId,
            appliedPatch: true,
            kind: "create",
          }
        );
      }
    }

    mission.audits.unshift({
      id: `aud_${crypto.randomUUID().slice(0, 8)}`,
      timestamp: nowIso(),
      frameId: newFrameId,
      triggerSummary: newFrame.triggerSummary,
      inputHash,
      staleDiscarded: false,
      rawPatchesCount: Array.isArray(directorResponse?.patches) ? directorResponse.patches.length : 0,
      appliedCount: guardResult.appliedPatches.length,
      rejectedReasons: guardResult.rejectedReasons,
      patches: directorResponse.patches || [],
      turnSummary: directorResponse.turnSummary || "",
    });
    if (mission.audits.length > 50) {
      mission.audits = mission.audits.slice(0, 50);
    }

    this.#save();
    return {
      staleDiscarded: false,
      guardResult,
      newFrame,
      state: this.getPublicState(),
    };
  }
}
