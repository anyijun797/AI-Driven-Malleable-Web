import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";

import {
  normalizeBlock,
  applyUserBlockAction,
  applySovereignPatches,
} from "../src/sovereign-guard.mjs";
import { DemoStore } from "../src/store.mjs";
import { extractJsonPayload, runDirectorTurn } from "../src/director.mjs";
import { createDemoServer } from "../src/server.mjs";
import { gradeAnswer, loadSeedQuestions } from "../src/practice-engine.mjs";

function makeTempStatePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wb-rc-test-"));
  return path.join(dir, "state.json");
}

test("SovereignPatchGuard physically blocks delete/update/move/resize/collapse on userLocked blocks", () => {
  const blocks = [
    normalizeBlock({
      id: "blk_locked",
      title: "核心约束",
      kind: "content",
      rect: { x: 40, y: 40, w: 320, h: 180, z: 1 },
      userLocked: true,
      contentSpec: { markdown: "不可覆盖内容" },
    }),
    normalizeBlock({
      id: "blk_free",
      title: "普通分析",
      kind: "content",
      rect: { x: 400, y: 40, w: 320, h: 180, z: 2 },
      userLocked: false,
      contentSpec: { markdown: "旧分析" },
    }),
  ];

  const patches = [
    { op: "remove_block", blockId: "blk_locked" },
    { op: "update_block", blockId: "blk_locked", patch: { title: "篡改标题" } },
    { op: "move_block", blockId: "blk_locked", rect: { x: 999, y: 999 } },
    { op: "resize_block", blockId: "blk_locked", rect: { w: 180, h: 100 } },
    { op: "collapse_block", blockId: "blk_locked", collapsed: true },
    { op: "update_block", blockId: "blk_free", patch: { title: "新分析" } },
  ];

  const res = applySovereignPatches(blocks, {}, patches);
  assert.equal(res.rejectedReasons.length, 5);
  assert.equal(res.appliedPatches.length, 1);

  const lockedAfter = res.nextBlocks.find((b) => b.id === "blk_locked");
  assert.ok(lockedAfter);
  assert.equal(lockedAfter.title, "核心约束");
  assert.equal(lockedAfter.rect.x, 40);
  assert.equal(lockedAfter.rect.w, 320);
  assert.equal(lockedAfter.collapsed, false);

  const freeAfter = res.nextBlocks.find((b) => b.id === "blk_free");
  assert.equal(freeAfter.title, "新分析");
});

test("userLayoutOverrides protects user-dragged and resized geometry against AI move/resize/update.rect", () => {
  const initial = [
    normalizeBlock({
      id: "blk_a",
      title: "区块 A",
      kind: "content",
      rect: { x: 20, y: 20, w: 300, h: 180, z: 1 },
    }),
  ];

  const userMoved = applyUserBlockAction(initial, {}, {
    type: "set_rect",
    blockId: "blk_a",
    rect: { x: 520, y: 260, w: 450, h: 310 },
  });

  assert.equal(userMoved.blocks[0].userModified, true);

  const guardRes = applySovereignPatches(
    userMoved.blocks,
    userMoved.userOverrides,
    [
      { op: "move_block", blockId: "blk_a", rect: { x: 10, y: 10 } },
      { op: "resize_block", blockId: "blk_a", rect: { w: 200, h: 110 } },
      { op: "update_block", blockId: "blk_a", patch: { title: "更新文本", rect: { x: 0, y: 0, w: 220, h: 120 } } },
    ]
  );

  assert.equal(guardRes.rejectedReasons.length, 3);
  const blkA = guardRes.nextBlocks.find((b) => b.id === "blk_a");
  assert.equal(blkA.rect.x, 520);
  assert.equal(blkA.rect.y, 260);
  assert.equal(blkA.rect.w, 450);
  assert.equal(blkA.rect.h, 310);
  assert.equal(blkA.title, "更新文本");
});

test("extractJsonPayload strips <think> blocks and markdown code fences", () => {
  const raw = `<think>先分析一下坐标...</think>\n\`\`\`json\n{"turnSummary":"ok","patches":[{"op":"move_block","blockId":"blk_1","rect":{"x":100,"y":200}}]}\n\`\`\``;
  const parsed = extractJsonPayload(raw);
  assert.equal(parsed.turnSummary, "ok");
  assert.equal(parsed.patches[0].rect.x, 100);
});

test("gradeAnswer accurately grades all 7 replicated English Test question types", () => {
  const questions = loadSeedQuestions();
  assert.ok(questions.length >= 19);

  assert.equal(gradeAnswer(questions.find((q) => q.type === "single_choice"), "a").isCorrect, true);
  assert.equal(gradeAnswer(questions.find((q) => q.type === "multi_choice"), ["c", "a"]).isCorrect, true);
  assert.equal(gradeAnswer({ type: "numeric", answer: "0.75" }, "3/4").isCorrect, true);
  assert.equal(gradeAnswer(questions.find((q) => q.type === "complete_words"), ["accommodate", "mena", "strategy"]).isCorrect, true);
  assert.equal(gradeAnswer(questions.find((q) => q.type === "fill_blank"), ["borate"]).isCorrect, true);
  assert.equal(
    gradeAnswer(
      questions.find((q) => q.id === "toefl-bs-01"),
      "Could you clarify whether the midterm essay requires primary sources"
    ).isCorrect,
    true
  );
  assert.equal(gradeAnswer(questions.find((q) => q.id === "det-rs-01"), true).isCorrect, true);
  assert.equal(gradeAnswer(questions.find((q) => q.id === "det-rs-02"), true).isCorrect, false);
});

test("Mock director generates question-aware breakdown and stats code_slot for Practice Room", async () => {
  const store = new DemoStore(makeTempStatePath());
  const mission = store.getActiveMission();
  assert.equal(mission.id, "mission_english_practice");
  const frame = store.getActiveFrame(mission);

  const respDraw = await runDirectorTurn({
    mission,
    currentFrame: frame,
    pool: store.state.pool,
    triggerEvent: { kind: "draw_region", rect: { x: 740, y: 80, w: 360, h: 240 }, value: "解析这道题的逻辑" },
    llmConfig: { mode: "mock" },
  });
  const addContent = respDraw.patches.find((p) => p.op === "add_block");
  assert.ok(addContent);
  assert.ok(addContent.block.contentSpec.markdown.includes("gre-tc-01"));

  const respStats = await runDirectorTurn({
    mission,
    currentFrame: frame,
    pool: store.state.pool,
    triggerEvent: { kind: "draw_region", rect: { x: 740, y: 340, w: 360, h: 220 }, value: "生成实时统计可视化" },
    llmConfig: { mode: "mock" },
  });
  const addCode = respStats.patches.find((p) => p.op === "add_block" && p.block?.kind === "code_slot");
  assert.ok(addCode);
  assert.ok(addCode.block.codeSlot.js.includes("window.wb.reactive.reportInteraction"));
});

test("Store supports timeline rollback/branching and independent crystallization", async () => {
  const store = new DemoStore(makeTempStatePath());
  const firstFrameId = store.getActiveFrame().frameId;

  const turn1 = await runDirectorTurn({
    mission: store.getActiveMission(),
    currentFrame: store.getActiveFrame(),
    pool: store.state.pool,
    triggerEvent: { kind: "input_slot", value: "第一轮输入" },
    llmConfig: { mode: "mock" },
  });

  const c1 = store.commitDirectorTurn({
    missionId: store.getActiveMission().id,
    baseFrameId: firstFrameId,
    inputHash: "h1",
    triggerSummary: "第1轮",
    isAutoSignal: false,
    directorResponse: turn1,
  });
  assert.equal(c1.staleDiscarded, false);
  const frame2Id = c1.newFrame.frameId;
  assert.notEqual(frame2Id, firstFrameId);

  const crys = store.crystallizeBlock("blk_director_analysis");
  assert.equal(crys.surface.track, "primitives");
  assert.equal(store.state.crystallizedSurfaces.length, 1);

  store.restoreSceneFrame(firstFrameId);
  assert.equal(store.getActiveFrame().frameId, firstFrameId);

  const turnBranch = await runDirectorTurn({
    mission: store.getActiveMission(),
    currentFrame: store.getActiveFrame(),
    pool: store.state.pool,
    triggerEvent: { kind: "input_slot", value: "分叉输入" },
    llmConfig: { mode: "mock" },
  });
  const cBranch = store.commitDirectorTurn({
    missionId: store.getActiveMission().id,
    baseFrameId: firstFrameId,
    inputHash: "h2",
    triggerSummary: "分叉轮",
    isAutoSignal: false,
    directorResponse: turnBranch,
  });
  assert.equal(cBranch.newFrame.parentFrameId, firstFrameId);
  assert.equal(store.state.crystallizedSurfaces.length, 1);
});

test("Server handles Practice Room submit, draw_region pinning, hostile guard, circuit breaker and stale discard", async () => {
  const { server } = createDemoServer({ stateFilePath: makeTempStatePath() });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Practice Room questions & wrong answer auto-logs into pool.practice_errors
    const qRes = await fetch(`${baseUrl}/api/practice/questions?exam=GRE`);
    assert.equal(qRes.status, 200);
    const qJson = await qRes.json();
    assert.ok(qJson.items.length >= 8);

    const subRes = await fetch(`${baseUrl}/api/practice/submit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ questionId: "gre-tc-01", userAnswer: "B", durationSec: 12, autoLogError: true }),
    });
    assert.equal(subRes.status, 200);
    const subJson = await subRes.json();
    assert.equal(subJson.isCorrect, false);
    assert.equal(subJson.practiceErrorsCount, 1);
    assert.equal(subJson.state.pool.practice_errors.length, 1);

    // 2. Hostile test attempts to delete locked blk_practice_room -> physically blocked
    const hostileRes = await fetch(`${baseUrl}/api/turn`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ forceHostileTest: true, llmConfig: { mode: "mock" } }),
    });
    const hostileJson = await hostileRes.json();
    assert.ok(hostileJson.guardResult.rejectedReasons.some((r) => r.blockId === "blk_practice_room"));

    // 3. Mouse marquee draw_region creates block at exact user rect & records userLayoutOverrides
    const drawRes = await fetch(`${baseUrl}/api/turn`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        triggerEvent: {
          kind: "draw_region",
          rect: { x: 740, y: 80, w: 360, h: 240 },
          value: "汇总错题",
        },
        llmConfig: { mode: "mock" },
      }),
    });
    assert.equal(drawRes.status, 200);
    const drawJson = await drawRes.json();
    const drawnBlock = drawJson.newFrame.blocks.find((b) => b.id.startsWith("blk_drawn_"));
    assert.ok(drawnBlock);
    assert.equal(drawnBlock.rect.x, 740);
    assert.equal(drawnBlock.rect.w, 360);
    assert.ok(drawnBlock.contentSpec.markdown.includes("gre-tc-01"));

    // 4. Trigger 3 auto signal rounds then verify 4th trips circuit breaker
    for (let i = 0; i < 3; i++) {
      const r = await fetch(`${baseUrl}/api/turn`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          triggerEvent: { kind: "signal", topic: "local:answerSubmitted", payload: { i } },
          isAutoSignal: true,
          llmConfig: { mode: "mock" },
        }),
      });
      assert.equal(r.status, 200);
    }

    const tripped = await fetch(`${baseUrl}/api/turn`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        triggerEvent: { kind: "signal", topic: "local:answerSubmitted", payload: { i: 4 } },
        isAutoSignal: true,
        llmConfig: { mode: "mock" },
      }),
    });
    assert.equal(tripped.status, 429);
    const trippedJson = await tripped.json();
    assert.equal(trippedJson.circuitBroken, true);

    // 5. Optimistic lock stale discard
    const slowPromise = fetch(`${baseUrl}/api/turn`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        clientInputHash: "slow_hash",
        simulateSlowMs: 250,
        triggerEvent: { kind: "input_slot", value: "慢请求" },
        llmConfig: { mode: "mock" },
      }),
    });

    await new Promise((r) => setTimeout(r, 40));

    const fastRes = await fetch(`${baseUrl}/api/turn`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        clientInputHash: "fast_hash",
        triggerEvent: { kind: "input_slot", value: "新请求" },
        llmConfig: { mode: "mock" },
      }),
    });
    const fastJson = await fastRes.json();
    assert.equal(fastJson.staleDiscarded, false);

    const slowRes = await slowPromise;
    const slowJson = await slowRes.json();
    assert.equal(slowJson.staleDiscarded, true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("Companion blocks auto-update in-place on pool signal changes without spawning new windows", async () => {
  const { server } = createDemoServer({ stateFilePath: makeTempStatePath() });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 0. Check default signal triggers are auto
    const st0 = await (await fetch(`${baseUrl}/api/state`)).json();
    const qChangedCfg = st0.mission.missionContract.signalTriggers.find((t) => t.topic === "local:questionChanged");
    assert.equal(qChangedCfg.policy, "auto");
    assert.equal(st0.currentFrame.blocks.length, 1);

    // 1. Signal with 0 unlocked companions -> does NOT spawn a new block
    const noCompRes = await fetch(`${baseUrl}/api/turn`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        triggerEvent: { kind: "signal", topic: "local:questionChanged", payload: { questionId: "gre-tc-01" } },
        isAutoSignal: true,
        isUserDrivenSignal: true,
        llmConfig: { mode: "mock" },
      }),
    });
    const noCompJson = await noCompRes.json();
    assert.equal(noCompJson.newFrame.blocks.length, 1);

    // 2. Draw one companion block at custom coordinates
    const drawRes = await fetch(`${baseUrl}/api/turn`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        triggerEvent: {
          kind: "draw_region",
          rect: { x: 740, y: 80, w: 360, h: 250 },
          value: "解析这道题的逻辑",
        },
        llmConfig: { mode: "mock" },
      }),
    });
    const drawJson = await drawRes.json();
    assert.equal(drawJson.newFrame.blocks.length, 2);
    const companion = drawJson.newFrame.blocks.find((b) => b.id !== "blk_practice_room");
    assert.ok(companion);
    assert.ok(companion.contentSpec.markdown.includes("gre-tc-01"));

    // 3. Switch active question to gre-tc-02 and emit local:questionChanged -> updates SAME block in-place
    await fetch(`${baseUrl}/api/practice/active`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ questionId: "gre-tc-02" }),
    });
    const sigRes = await fetch(`${baseUrl}/api/turn`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        triggerEvent: { kind: "signal", topic: "local:questionChanged", payload: { questionId: "gre-tc-02" } },
        isAutoSignal: true,
        isUserDrivenSignal: true,
        llmConfig: { mode: "mock" },
      }),
    });
    const sigJson = await sigRes.json();
    assert.equal(sigJson.newFrame.blocks.length, 2);
    const updatedCompanion = sigJson.newFrame.blocks.find((b) => b.id === companion.id);
    assert.ok(updatedCompanion);
    assert.equal(updatedCompanion.rect.x, 740);
    assert.equal(updatedCompanion.rect.y, 80);
    assert.equal(updatedCompanion.rect.w, 360);
    assert.equal(updatedCompanion.rect.h, 250);
    assert.ok(updatedCompanion.contentSpec.markdown.includes("gre-tc-02"));

    // 4. Lock companion block, switch to gre-tc-03 -> remains frozen at gre-tc-02
    await fetch(`${baseUrl}/api/user-action`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "toggle_lock", blockId: companion.id, locked: true }),
    });
    await fetch(`${baseUrl}/api/practice/active`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ questionId: "gre-tc-03" }),
    });
    const lockedSigRes = await fetch(`${baseUrl}/api/turn`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        triggerEvent: { kind: "signal", topic: "local:questionChanged", payload: { questionId: "gre-tc-03" } },
        isAutoSignal: true,
        isUserDrivenSignal: true,
        llmConfig: { mode: "mock" },
      }),
    });
    const lockedSigJson = await lockedSigRes.json();
    const frozenCompanion = lockedSigJson.newFrame.blocks.find((b) => b.id === companion.id);
    assert.ok(frozenCompanion.contentSpec.markdown.includes("gre-tc-02"));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

async function withDemoServer(fn) {
  const stateFilePath = makeTempStatePath();
  const { server, store } = createDemoServer({ stateFilePath });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn({ baseUrl, server, store, stateFilePath });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function apiPost(baseUrl, endpoint, body) {
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
  return { status: res.status, json: await res.json() };
}

test("Shared pool, WorldManifest, deterministic host signals (0 LLM tokens), timer guards, and pool upsert/query", async () => {
  await withDemoServer(async ({ baseUrl }) => {
    const manifestRes = await fetch(`${baseUrl}/api/world-manifest`);
    assert.equal(manifestRes.status, 200);
    const { worldManifest } = await manifestRes.json();

    const stateRes = await fetch(`${baseUrl}/api/state`);
    assert.equal(stateRes.status, 200);
    const st0 = await stateRes.json();

    assert.equal(typeof st0.pool.practice_timer, "object");
    assert.equal(Array.isArray(st0.pool.practice_timer), false);
    assert.equal(st0.pool.practice_timer.elapsedSec, 0);
    assert.equal(st0.pool.practice_timer.paused, false);
    assert.ok(st0.worldManifest);
    assert.ok(worldManifest.poolTables.practice_timer);
    assert.equal(worldManifest.poolTables.practice_timer.kind, "object");

    const practiceHost = worldManifest.hostWindows.find((w) => w.blockId === "blk_practice_room");
    assert.ok(practiceHost);
    assert.equal(practiceHost.userLocked, true);
    const exposedTopics = practiceHost.exposedSignals.map((s) => s.topic);
    for (const expectedTopic of [
      "local:practice.resetTimer",
      "local:practice.togglePause",
      "local:practice.nextQuestion",
      "local:practice.prevQuestion",
      "local:practice.selectQuestion",
    ]) {
      assert.ok(exposedTopics.includes(expectedTopic), `Missing exposedSignal ${expectedTopic}`);
    }

    const initialAuditsLen = st0.mission.audits.length;
    const initialFramesLen = st0.mission.frames.length;
    const initialQuestionId = st0.pool.practice_context.activeQuestion.id;

    // Timer tick increments elapsedSec when running, and obeys paused + stale baseResetAt guards
    const tick1 = await apiPost(baseUrl, "/api/practice/timer", {
      action: "tick",
      baseResetAt: st0.pool.practice_timer.resetAt,
    });
    assert.equal(tick1.status, 200);
    assert.equal(tick1.json.ignored, false);
    assert.equal(tick1.json.practice_timer.elapsedSec, 1);

    const staleTick = await apiPost(baseUrl, "/api/practice/timer", {
      action: "tick",
      baseResetAt: "1999-01-01T00:00:00.000Z",
    });
    assert.equal(staleTick.json.ignored, true);
    assert.equal(staleTick.json.practice_timer.elapsedSec, 1);

    // Deterministic host signal: togglePause (0 LLM tokens, no LLM turn)
    const pauseEmit = await apiPost(baseUrl, "/api/signal/emit", {
      topic: "local:practice.togglePause",
      payload: {},
    });
    assert.equal(pauseEmit.status, 200);
    assert.equal(pauseEmit.json.handled, true);
    assert.equal(pauseEmit.json.deterministic, true);
    assert.equal(pauseEmit.json.llmTokensUsed, 0);
    assert.equal(pauseEmit.json.pool.practice_timer.paused, true);

    // Tick while paused must be ignored
    const pausedTick = await apiPost(baseUrl, "/api/practice/timer", { action: "tick" });
    assert.equal(pausedTick.json.ignored, true);
    assert.equal(pausedTick.json.practice_timer.elapsedSec, 1);

    // Deterministic host signal: resetTimer
    const resetEmit = await apiPost(baseUrl, "/api/signal/emit", {
      topic: "local:practice.resetTimer",
      payload: {},
    });
    assert.equal(resetEmit.json.handled, true);
    assert.equal(resetEmit.json.deterministic, true);
    assert.equal(resetEmit.json.llmTokensUsed, 0);
    assert.equal(resetEmit.json.pool.practice_timer.elapsedSec, 0);
    assert.equal(resetEmit.json.pool.practice_timer.paused, false);

    // Deterministic host signal: nextQuestion -> prevQuestion -> selectQuestion
    const nextEmit = await apiPost(baseUrl, "/api/signal/emit", {
      topic: "local:practice.nextQuestion",
      payload: {},
    });
    assert.equal(nextEmit.json.handled, true);
    assert.equal(nextEmit.json.deterministic, true);
    assert.equal(nextEmit.json.llmTokensUsed, 0);
    const secondQuestionId = nextEmit.json.pool.practice_context.activeQuestion.id;
    assert.notEqual(secondQuestionId, initialQuestionId);

    const prevEmit = await apiPost(baseUrl, "/api/signal/emit", {
      topic: "local:practice.prevQuestion",
      payload: {},
    });
    assert.equal(prevEmit.json.handled, true);
    assert.equal(prevEmit.json.llmTokensUsed, 0);
    assert.equal(prevEmit.json.pool.practice_context.activeQuestion.id, initialQuestionId);

    // Clamped at start (prev at index 0 stays at index 0)
    const clampedPrev = await apiPost(baseUrl, "/api/signal/emit", {
      topic: "local:practice.prevQuestion",
      payload: {},
    });
    assert.equal(clampedPrev.json.pool.practice_context.activeQuestion.id, initialQuestionId);

    const selEmit = await apiPost(baseUrl, "/api/signal/emit", {
      topic: "local:practice.selectQuestion",
      payload: { questionId: "gre-tc-03" },
    });
    assert.equal(selEmit.json.handled, true);
    assert.equal(selEmit.json.llmTokensUsed, 0);
    assert.equal(selEmit.json.pool.practice_context.activeQuestion.id, "gre-tc-03");

    const unknownSel = await apiPost(baseUrl, "/api/signal/emit", {
      topic: "local:practice.selectQuestion",
      payload: { questionId: "non-existent-q-999" },
    });
    assert.equal(unknownSel.json.handled, false);
    assert.equal(unknownSel.json.llmTokensUsed, 0);

    // Verify none of the deterministic signals triggered an LLM turn or created new frames/audits
    assert.equal(unknownSel.json.state.mission.audits.length, initialAuditsLen);
    assert.equal(unknownSel.json.state.mission.frames.length, initialFramesLen);

    // Pool upsert & query: object tables stay objects via shallow merge; array tables support upsert-by-id
    const objUpsert = await apiPost(baseUrl, "/api/pool/upsert", {
      table: "practice_timer",
      record: { elapsedSec: 42 },
    });
    assert.equal(objUpsert.status, 200);
    assert.equal(Array.isArray(objUpsert.json.pool.practice_timer), false);
    assert.equal(objUpsert.json.pool.practice_timer.elapsedSec, 42);
    assert.equal(objUpsert.json.pool.practice_timer.paused, false);

    const objQuery = await apiPost(baseUrl, "/api/pool/query", { table: "practice_timer" });
    assert.equal(objQuery.status, 200);
    assert.equal(objQuery.json.value.elapsedSec, 42);
    assert.equal(objQuery.json.rows[0].elapsedSec, 42);

    const ctxUpsert = await apiPost(baseUrl, "/api/pool/upsert", {
      table: "practice_context",
      record: { customNote: "keep-object" },
    });
    assert.equal(ctxUpsert.status, 200);
    assert.equal(Array.isArray(ctxUpsert.json.pool.practice_context), false);
    assert.equal(ctxUpsert.json.pool.practice_context.customNote, "keep-object");
    assert.ok(ctxUpsert.json.pool.practice_context.activeQuestion);

    const arrInsert = await apiPost(baseUrl, "/api/pool/upsert", {
      table: "notes",
      record: { id: "note_custom_1", topic: "grammar", conclusion: "initial" },
    });
    assert.equal(arrInsert.status, 200);
    const arrUpdate = await apiPost(baseUrl, "/api/pool/upsert", {
      table: "notes",
      record: { id: "note_custom_1", conclusion: "updated" },
    });
    assert.equal(arrUpdate.status, 200);
    const arrQuery = await apiPost(baseUrl, "/api/pool/query", {
      table: "notes",
      filter: { id: "note_custom_1" },
    });
    assert.equal(arrQuery.json.rows.length, 1);
    assert.equal(arrQuery.json.rows[0].conclusion, "updated");
    assert.equal(arrQuery.json.rows[0].topic, "grammar");
  });
});

test("DemoStore migrates legacy v1/v2 state.json cleanly to schemaVersion 3", () => {
  const legacyPath = makeTempStatePath();
  const legacyState = {
    activeMissionId: "mission_english_practice",
    missions: {
      mission_english_practice: {
        id: "mission_english_practice",
        name: "标化练习室",
        missionContract: {
          id: "mc_english_practice",
          goalPrompt: "legacy",
          poolReadScopes: ["practice_context"],
          poolWriteTargets: ["notes"],
          orchestrationPreferences: [],
          signalTriggers: [],
          maxAutoRounds: 3,
        },
        activeFrameId: "frm_legacy_1",
        frames: [
          {
            frameId: "frm_legacy_1",
            parentFrameId: null,
            createdAt: "2026-12-16T00:00:00.000Z",
            triggerSummary: "legacy frame",
            blocks: [
              {
                id: "blk_practice_room",
                title: "练习室",
                kind: "practice_room",
                rect: { x: 28, y: 64, w: 680, h: 570, z: 1 },
                userLocked: true,
                userModified: true,
                collapsed: false,
              },
            ],
            userLayoutOverrides: {},
          },
        ],
        autoRoundsUsed: 0,
        lastInputHash: "",
        audits: [],
      },
    },
    pool: {
      practice_errors: [],
      workspace_items: [],
      notes: [],
      decision_logs: [],
    },
    signals: [],
    crystallizedSurfaces: [],
  };
  fs.writeFileSync(legacyPath, JSON.stringify(legacyState, null, 2), "utf8");

  const store = new DemoStore(legacyPath);
  assert.equal(store.state.schemaVersion, 4);
  assert.equal(typeof store.state.pool.practice_timer, "object");
  assert.equal(Array.isArray(store.state.pool.practice_timer), false);
  assert.equal(store.state.pool.practice_timer.elapsedSec, 0);
  assert.ok(Array.isArray(store.state.missions.mission_english_practice.overlayPatches));
  assert.ok(Array.isArray(store.state.missions.mission_english_practice.blockSnapshots));

  const prBlk = store.getActiveFrame().blocks.find((b) => b.id === "blk_practice_room");
  assert.equal(prBlk.practiceSpec.version, 1);
  assert.ok(prBlk.practiceSpec.exposedSignals.includes("local:practice.resetTimer"));

  const persisted = JSON.parse(fs.readFileSync(legacyPath, "utf8"));
  assert.equal(persisted.schemaVersion, 4);
});

test("Box-selection lightweight pre-negotiation handles direct 1-shot, multi-turn follow-up, and L1 commit", async () => {
  await withDemoServer(async ({ baseUrl }) => {
    // 1. Simple request -> ready_direct
    const directRes = await apiPost(baseUrl, "/api/negotiate", {
      rect: { x: 740, y: 80, w: 360, h: 240 },
      message: "解析这道题的逻辑",
      llmConfig: { mode: "mock" },
    });
    assert.equal(directRes.status, 200);
    assert.equal(directRes.json.status, "ready_direct");
    assert.equal(directRes.json.needsNegotiation, false);

    // 2. Cross-window / locked main window request -> negotiating with L1/L2/L3 options
    const negRes1 = await apiPost(baseUrl, "/api/negotiate", {
      rect: { x: 740, y: 80, w: 360, h: 260 },
      message: "把左侧练习室计时器改成醒目提醒并加控制面板",
      llmConfig: { mode: "mock" },
    });
    assert.equal(negRes1.status, 200);
    assert.equal(negRes1.json.status, "negotiating");
    assert.equal(negRes1.json.needsNegotiation, true);
    assert.equal(negRes1.json.targetBlockId, "blk_practice_room");
    assert.equal(negRes1.json.targetLocked, true);
    assert.equal(negRes1.json.messages.length, 2);

    const optTiers = negRes1.json.options.map((o) => o.tier);
    assert.deepEqual(optTiers, ["L1", "L2", "L3"]);
    const optL3 = negRes1.json.options.find((o) => o.tier === "L3");
    assert.equal(optL3.allowed, false);
    assert.equal(optL3.requiresUnlock, true);

    // 3. Follow-up with sessionId accumulates multi-turn messages
    const negRes2 = await apiPost(baseUrl, "/api/negotiate", {
      sessionId: negRes1.json.sessionId,
      message: "如果走 L2 外挂，删掉子窗口会复原吗？",
      llmConfig: { mode: "mock" },
    });
    assert.equal(negRes2.status, 200);
    assert.equal(negRes2.json.sessionId, negRes1.json.sessionId);
    assert.equal(negRes2.json.status, "negotiating");
    assert.equal(negRes2.json.messages.length, 4);

    // 4. Commit L1 -> deterministic code_slot using window.wb.signal.emit & window.wb.pool without altering main window
    const beforeSt = await (await fetch(`${baseUrl}/api/state`)).json();
    const beforePrJson = JSON.stringify(beforeSt.currentFrame.blocks.find((b) => b.id === "blk_practice_room"));

    const commitL1 = await apiPost(baseUrl, "/api/negotiate/commit", {
      sessionId: negRes1.json.sessionId,
      chosenTier: "L1",
      llmConfig: { mode: "mock" },
    });
    assert.equal(commitL1.status, 200);
    assert.equal(commitL1.json.committedTier, "L1");
    assert.ok(commitL1.json.childBlock);
    assert.equal(commitL1.json.childBlock.kind, "code_slot");
    assert.ok(commitL1.json.childBlock.codeSlot.js.includes("window.wb.signal.emit"));
    assert.ok(commitL1.json.childBlock.codeSlot.js.includes("window.wb.pool"));
    assert.equal(commitL1.json.state.overlayPatches.length, 0);

    const afterPrJson = JSON.stringify(commitL1.json.newFrame.blocks.find((b) => b.id === "blk_practice_room"));
    assert.equal(afterPrJson, beforePrJson);
  });
});

test("L2 lossless overlay patch works under lock, keeps target byte-identical, and auto-detaches on child delete or frame rollback", async () => {
  await withDemoServer(async ({ baseUrl }) => {
    const st0 = await (await fetch(`${baseUrl}/api/state`)).json();
    const preChildFrameId = st0.currentFrame.frameId;
    const prBefore = st0.currentFrame.blocks.find((b) => b.id === "blk_practice_room");
    assert.equal(prBefore.userLocked, true);
    const prBeforeJson = JSON.stringify(prBefore);

    // Start negotiation & commit L2 while blk_practice_room is locked
    const neg = await apiPost(baseUrl, "/api/negotiate", {
      rect: { x: 740, y: 80, w: 360, h: 240 },
      message: "给左侧练习室加上醒目计时提醒横幅",
      llmConfig: { mode: "mock" },
    });
    assert.equal(neg.json.needsNegotiation, true);

    const commitL2 = await apiPost(baseUrl, "/api/negotiate/commit", {
      sessionId: neg.json.sessionId,
      chosenTier: "L2",
      llmConfig: { mode: "mock" },
    });
    assert.equal(commitL2.status, 200);
    assert.equal(commitL2.json.committedTier, "L2");
    assert.ok(commitL2.json.overlayPatch);
    assert.equal(commitL2.json.overlayPatch.tier, "L2");
    assert.equal(commitL2.json.overlayPatch.targetBlockId, "blk_practice_room");
    assert.equal(commitL2.json.overlayPatch.ownerBlockId, commitL2.json.childBlock.id);
    assert.equal(commitL2.json.state.overlayPatches.length, 1);

    // Byte-for-byte identical blk_practice_room after L2 attach
    const prAfterAttach = commitL2.json.newFrame.blocks.find((b) => b.id === "blk_practice_room");
    assert.equal(JSON.stringify(prAfterAttach), prBeforeJson);

    // Path A: Deleting child block auto-detaches OverlayPatch & restores blk_practice_room 100%
    const delRes = await apiPost(baseUrl, "/api/user-action", {
      type: "delete_block",
      blockId: commitL2.json.childBlock.id,
    });
    assert.equal(delRes.status, 200);
    assert.equal(delRes.json.overlayPatches.length, 0);
    assert.ok(delRes.json.signals.some((s) => s.topic === "local:overlayPatchRemoved"));
    assert.equal(
      JSON.stringify(delRes.json.currentFrame.blocks.find((b) => b.id === "blk_practice_room")),
      prBeforeJson
    );

    // Path B: Attach another L2 patch, then rollback to pre-child frame -> also auto-detaches OverlayPatch
    const neg2 = await apiPost(baseUrl, "/api/negotiate", {
      rect: { x: 740, y: 340, w: 360, h: 220 },
      message: "给练习室挂一个无损样式补丁",
      llmConfig: { mode: "mock" },
    });
    const commitL2Again = await apiPost(baseUrl, "/api/negotiate/commit", {
      sessionId: neg2.json.sessionId,
      chosenTier: "L2",
      llmConfig: { mode: "mock" },
    });
    assert.equal(commitL2Again.status, 200);
    assert.equal(commitL2Again.json.state.overlayPatches.length, 1);

    const rollbackRes = await apiPost(baseUrl, "/api/rollback", { frameId: preChildFrameId });
    assert.equal(rollbackRes.status, 200);
    assert.equal(rollbackRes.json.overlayPatches.length, 0);
    assert.equal(
      JSON.stringify(rollbackRes.json.currentFrame.blocks.find((b) => b.id === "blk_practice_room")),
      prBeforeJson
    );

    // Path C: Explicit DELETE /api/overlay-patches/:id removes patch cleanly
    const neg3 = await apiPost(baseUrl, "/api/negotiate", {
      rect: { x: 740, y: 80, w: 360, h: 220 },
      message: "给练习室挂一个角标提醒",
      llmConfig: { mode: "mock" },
    });
    const commitL2Third = await apiPost(baseUrl, "/api/negotiate/commit", {
      sessionId: neg3.json.sessionId,
      chosenTier: "L2",
      llmConfig: { mode: "mock" },
    });
    assert.equal(commitL2Third.json.state.overlayPatches.length, 1);
    const delPatchRes = await fetch(
      `${baseUrl}/api/overlay-patches/${encodeURIComponent(commitL2Third.json.overlayPatch.id)}`,
      { method: "DELETE" }
    );
    assert.equal(delPatchRes.status, 200);
    const delPatchJson = await delPatchRes.json();
    assert.equal(delPatchJson.removedCount, 1);
    assert.equal(delPatchJson.state.overlayPatches.length, 0);
    assert.equal(
      JSON.stringify(delPatchJson.state.currentFrame.blocks.find((b) => b.id === "blk_practice_room")),
      prBeforeJson
    );
  });
});

test("L3 physically rejects with HTTP 423 under lock, upgrades after unlock with snapshot, and rolls back even when re-locked", async () => {
  await withDemoServer(async ({ baseUrl }) => {
    const st0 = await (await fetch(`${baseUrl}/api/state`)).json();
    const prInitial = st0.currentFrame.blocks.find((b) => b.id === "blk_practice_room");
    assert.equal(prInitial.userLocked, true);
    assert.equal(prInitial.practiceSpec.version, 1);

    // 0. Guard unit check: applySovereignPatches blocks upgrade_block when locked
    const unitBlocked = applySovereignPatches([prInitial], {}, [
      { op: "upgrade_block", blockId: "blk_practice_room", upgradeSpec: { label: "blocked" } },
    ]);
    assert.equal(unitBlocked.appliedPatches.length, 0);
    assert.equal(unitBlocked.rejectedReasons[0].lockBlocked, true);

    // 1. Negotiate & try L3 commit while locked -> HTTP 423
    const neg = await apiPost(baseUrl, "/api/negotiate", {
      rect: { x: 740, y: 80, w: 360, h: 240 },
      message: "永久升级练习室源码新增原生提示按钮",
      llmConfig: { mode: "mock" },
    });
    const blockedCommit = await apiPost(baseUrl, "/api/negotiate/commit", {
      sessionId: neg.json.sessionId,
      chosenTier: "L3",
    });
    assert.equal(blockedCommit.status, 423);
    assert.equal(blockedCommit.json.lockBlocked, true);
    assert.equal(blockedCommit.json.blocked, true);

    // 2. Direct /api/blocks/upgrade while locked -> HTTP 423 and version stays 1
    const blockedUpgrade = await apiPost(baseUrl, "/api/blocks/upgrade", {
      blockId: "blk_practice_room",
      upgradeSpec: {
        capabilityId: "cap_direct",
        label: "直接升级",
        signalTopic: "local:practice.highlightTimer",
      },
    });
    assert.equal(blockedUpgrade.status, 423);
    assert.equal(blockedUpgrade.json.lockBlocked, true);

    const stAfterBlock = await (await fetch(`${baseUrl}/api/state`)).json();
    assert.equal(
      stAfterBlock.currentFrame.blocks.find((b) => b.id === "blk_practice_room").practiceSpec.version,
      1
    );

    // 3. Explicit user unlock -> L3 commit succeeds, increments version, records snapshotId
    const unlockRes = await apiPost(baseUrl, "/api/user-action", {
      type: "toggle_lock",
      blockId: "blk_practice_room",
      locked: false,
    });
    assert.equal(unlockRes.status, 200);
    assert.equal(
      unlockRes.json.currentFrame.blocks.find((b) => b.id === "blk_practice_room").userLocked,
      false
    );

    const commitL3 = await apiPost(baseUrl, "/api/negotiate/commit", {
      sessionId: neg.json.sessionId,
      chosenTier: "L3",
      extraInstruction: "高亮计时器扩展",
    });
    assert.equal(commitL3.status, 200);
    assert.equal(commitL3.json.committedTier, "L3");
    assert.ok(commitL3.json.snapshotId);
    const upgradedPr = commitL3.json.newFrame.blocks.find((b) => b.id === "blk_practice_room");
    assert.equal(upgradedPr.practiceSpec.version, 2);
    assert.ok(upgradedPr.practiceSpec.nativeExtensions.length >= 1);
    assert.ok(upgradedPr.practiceSpec.exposedSignals.includes("local:practice.highlightTimer"));
    assert.equal(commitL3.json.state.blockSnapshots.length, 1);

    // 4. Re-lock blk_practice_room, then rollback-snapshot still works (user sovereignty) and restores pre-upgrade state
    await apiPost(baseUrl, "/api/user-action", {
      type: "toggle_lock",
      blockId: "blk_practice_room",
      locked: true,
    });

    const rollbackSnap = await apiPost(baseUrl, "/api/blocks/rollback-snapshot", {
      snapshotId: commitL3.json.snapshotId,
    });
    assert.equal(rollbackSnap.status, 200);
    assert.equal(rollbackSnap.json.snapshotId, commitL3.json.snapshotId);
    const restoredPr = rollbackSnap.json.newFrame.blocks.find((b) => b.id === "blk_practice_room");
    assert.equal(restoredPr.practiceSpec.version, 1);
    assert.equal(restoredPr.practiceSpec.nativeExtensions.length, 0);
    assert.equal(restoredPr.practiceSpec.exposedSignals.includes("local:practice.highlightTimer"), false);
  });
});

test("Seamless UI & window.wb host bridge contracts hold in served public assets", async () => {
  await withDemoServer(async ({ baseUrl }) => {
    const [htmlRes, cssRes, jsRes] = await Promise.all([
      fetch(`${baseUrl}/`),
      fetch(`${baseUrl}/styles.css`),
      fetch(`${baseUrl}/app.js`),
    ]);
    assert.equal(htmlRes.status, 200);
    assert.equal(cssRes.status, 200);
    assert.equal(jsRes.status, 200);

    const [html, css, js] = await Promise.all([htmlRes.text(), cssRes.text(), jsRes.text()]);

    // 1. HTML contains edit-mode button & inline pre-negotiation UI containers
    for (const id of [
      "toggleEditModeBtn",
      "inlineDraftCard",
      "draftComposeView",
      "negotiateView",
      "negotiateThread",
      "negotiateLockWarn",
      "negotiateOptions",
      "negotiateFollowupInput",
    ]) {
      assert.ok(html.includes(`id="${id}"`), `Missing element #${id} in index.html`);
    }

    // 2. CSS enforces default seamless surface (borderless/shadowless & hidden header) and scoped reveal
    assert.match(css, /\.block-card\s*\{[^}]*border:\s*1px\s+solid\s+transparent;[^}]*box-shadow:\s*none;/s);
    assert.match(css, /\.block-header\s*\{[^}]*height:\s*0;[^}]*opacity:\s*0;[^}]*pointer-events:\s*none;/s);
    assert.match(css, /\.spatial-canvas\.edit-mode\s+\.block-card\s+\.block-header/);
    assert.match(css, /\.block-card\.collapsed\s+\.block-header/);
    assert.match(css, /\.block-edge-hotspot/);
    assert.match(css, /\.spatial-canvas\.edit-mode\s+\.block-card\.locked/);

    // 3. app.js exposes full window.wb bridge, routes local:practice.* to /api/signal/emit, and toggles editMode via Alt+E
    for (const token of [
      "wb-code-slot",
      "wb-host",
      "wb-rpc-result",
      "wb-pool-sync",
      "wb-signal-push",
      "signal:",
      "subscribe(topic, handler)",
      "getLatest(topic)",
      "pool:",
      "query(table, filter, options)",
      "upsert(table, record, options)",
      "space:",
      "getScopeInfo()",
      "openChild(options)",
      "getSnapshot()",
      "/api/signal/emit",
      "/api/negotiate",
      "/api/negotiate/commit",
      "/api/blocks/rollback-snapshot",
      "reconcilePracticeRoom",
      'e.key === "e" || e.key === "E"',
    ]) {
      assert.ok(js.includes(token), `Missing bridge/UI contract token "${token}" in app.js`);
    }
  });
});

test("Regression: rapid draw_region turns within the same millisecond must generate unique block IDs", async () => {
  const store = new DemoStore(makeTempStatePath());
  const mission = store.getActiveMission();
  const currentFrame = store.getActiveFrame(mission);

  const turn1 = await runDirectorTurn({
    mission,
    currentFrame,
    pool: store.state.pool,
    worldManifest: store.getWorldManifest(mission),
    triggerEvent: {
      kind: "draw_region",
      rect: { x: 740, y: 64, w: 320, h: 180 },
      value: "给练习室加第一个控制面板",
      negotiationTier: "L2",
    },
    llmConfig: { mode: "mock" },
  });
  const turn2 = await runDirectorTurn({
    mission,
    currentFrame,
    pool: store.state.pool,
    worldManifest: store.getWorldManifest(mission),
    triggerEvent: {
      kind: "draw_region",
      rect: { x: 740, y: 270, w: 320, h: 180 },
      value: "给练习室加第二个控制面板",
      negotiationTier: "L2",
    },
    llmConfig: { mode: "mock" },
  });

  const id1 = turn1.patches?.[0]?.block?.id;
  const id2 = turn2.patches?.[0]?.block?.id;
  assert.ok(id1 && id2);
  assert.notEqual(id1, id2, `Rapid draw_region block IDs collided within same ms: ${id1} === ${id2}`);
});

/* ---------------- Stage A Tests (E2E-18 ~ E2E-21) ---------------- */

test("E2E-18: recursive Space tree & lexical ScopedPool enforce same-parent sharing, private view_state, and cross-root isolation", async () => {
  const { server } = createDemoServer({ stateFilePath: makeTempStatePath() });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  const post = async (p, body) => {
    const res = await fetch(`${base}${p}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: res.status, data: await res.json() };
  };

  try {
    // Root A + two sibling children A1, A2
    const rootA = await post("/api/spaces", { title: "Root Space A" });
    assert.equal(rootA.status, 200);
    const rootAId = rootA.data.space.id;

    const childA1 = await post(`/api/spaces/${rootAId}/children`, { title: "Child A1" });
    const childA2 = await post(`/api/spaces/${rootAId}/children`, { title: "Child A2" });
    const a1Id = childA1.data.childSpace.id;
    const a2Id = childA2.data.childSpace.id;

    assert.equal(childA1.data.childSpace.parentSpaceId, rootAId);
    assert.equal(childA2.data.childSpace.parentSpaceId, rootAId);
    assert.equal(childA1.data.poolBinding.parentSharedPoolId, `${rootAId}:shared`);
    assert.equal(childA2.data.poolBinding.parentSharedPoolId, `${rootAId}:shared`);

    // Independent Root B
    const rootB = await post("/api/spaces", { title: "Root Space B" });
    const rootBId = rootB.data.space.id;
    assert.notEqual(rootB.data.space.rootSpaceId, rootAId);

    // A1 writes domain_entity -> goes to parent shared pool -> A2 sees it immediately
    const upDomain = await post(`/api/spaces/${a1Id}/pool/upsert`, {
      table: "study_notes",
      record: { id: "n1", text: "Shared fact from A1" },
      options: { entityKind: "domain_entity" },
    });
    assert.equal(upDomain.status, 200);
    assert.equal(upDomain.data.poolId, `${rootAId}:shared`);

    const a2ReadsDomain = await post(`/api/spaces/${a2Id}/pool/query`, {
      table: "study_notes",
      options: { scope: "auto" },
    });
    assert.equal(a2ReadsDomain.status, 200);
    assert.equal(a2ReadsDomain.data.rows.length, 1);
    assert.equal(a2ReadsDomain.data.rows[0].text, "Shared fact from A1");

    // A1 writes view_state -> goes to A1:local -> A2 MUST NOT see it
    const upView = await post(`/api/spaces/${a1Id}/pool/upsert`, {
      table: "ui_filters",
      record: { filter: "wrongOnly" },
      options: { entityKind: "view_state", asObject: true },
    });
    assert.equal(upView.status, 200);
    assert.equal(upView.data.poolId, `${a1Id}:local`);

    const a2ReadsView = await post(`/api/spaces/${a2Id}/pool/query`, {
      table: "ui_filters",
      options: { scope: "auto" },
    });
    assert.equal(a2ReadsView.data.rows.length, 0);

    // Root B cannot read Root A's pool (auto returns empty, explicit cross-root returns HTTP 403)
    const bAutoRead = await post(`/api/spaces/${rootBId}/pool/query`, {
      table: "study_notes",
      options: { scope: "auto" },
    });
    assert.equal(bAutoRead.data.rows.length, 0);

    const bCrossRead = await post(`/api/spaces/${rootBId}/pool/query`, {
      table: "study_notes",
      options: { targetPoolId: `${rootAId}:shared` },
    });
    assert.equal(bCrossRead.status, 403);
    assert.equal(bCrossRead.data.crossRootBlocked, true);

    const bCrossWrite = await post(`/api/spaces/${rootBId}/pool/upsert`, {
      table: "study_notes",
      record: { id: "evil", text: "hack" },
      options: { targetPoolId: `${rootAId}:shared` },
    });
    assert.equal(bCrossWrite.status, 403);
    assert.equal(bCrossWrite.data.crossRootBlocked, true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("E2E-19: Hybrid Import Pipeline wraps unmodified external app (L3), splits doc (L1), reshapes table (L2), and proxies non-invasively", async () => {
  // Start a mock unmodified English Test external web app
  const upstream = http.createServer((req, res) => {
    const u = new URL(req.url || "/", "http://127.0.0.1");
    if (u.pathname === "/app.js") {
      res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8" });
      res.end("fetch('/api/dashboard'); fetch('/api/errors'); fetch('/api/questions'); fetch('/api/vocab');");
      return;
    }
    if (u.pathname === "/api/dashboard") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ vocab: { dueToday: 5 }, errors: { pending: 2 }, practice: { totalAttempts: 10, totalCorrect: 8 } }));
      return;
    }
    if (u.pathname === "/api/errors") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ items: [{ id: "e1", prompt: "Sample error" }, { id: "e2", prompt: "Second error" }] }));
      return;
    }
    if (u.pathname === "/api/questions") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ items: [{ id: "q1", exam: "GRE" }] }));
      return;
    }
    if (u.pathname === "/api/vocab") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ items: [{ id: "v1", word: "cogent" }] }));
      return;
    }
    if (u.pathname === "/doc") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end("<!DOCTYPE html><html><head><title>学习笔记</title></head><body><section><h2>第一章</h2><p>这是静态文档正文内容，用于验证 L1 拆窗。</p></section><section><h2>第二章</h2><p>第二章节内容。</p></section><section><h2>第三章</h2><p>应沉入呼吸胶囊。</p></section></body></html>");
      return;
    }
    if (u.pathname === "/table") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end("<!DOCTYPE html><html><head><title>成绩表</title></head><body><table><tr><th>科目</th><th>分数</th></tr><tr><td>GRE</td><td>325</td></tr></table></body></html>");
      return;
    }
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "X-Frame-Options": "DENY",
    });
    res.end(`<!DOCTYPE html><html><head><title>标化备考工作室</title><script src="/app.js"></script></head><body>
      <aside><nav><button data-tab="dashboard" class="active">学习总览</button><button data-tab="vocab">背单词中心</button><button data-tab="practice">习题练习室</button><button data-tab="errors">错题整理本</button></nav><button id="theme-toggle">切换暗色</button></aside>
      <main><span id="practice-timer">00:12</span><form><input type="text" /></form></main>
    </body></html>`);
  });

  const { server } = createDemoServer({ stateFilePath: makeTempStatePath() });
  await new Promise((resolve) => upstream.listen(0, "127.0.0.1", resolve));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const upPort = upstream.address().port;
  const appBase = `http://127.0.0.1:${server.address().port}`;

  try {
    // 1. L3 host_app wrap for SPA-like external tool
    const impRes = await fetch(`${appBase}/api/spaces/import-url`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: `http://127.0.0.1:${upPort}/` }),
    });
    assert.equal(impRes.status, 200);
    const imp = await impRes.json();
    assert.equal(imp.importPlan.tier, "L3_host_app_wrap");
    assert.ok(imp.mountedBlocks.length >= 2 && imp.mountedBlocks.length <= 4, `Expected 2-4 core blocks, got ${imp.mountedBlocks.length}`);
    assert.ok(imp.silentCapsules.length >= 1, "Secondary chrome/tabs should go into silentCapsules");
    const hostBlk = imp.mountedBlocks.find((b) => b.kind === "host_app");
    assert.ok(hostBlk, "Expected a host_app block");
    assert.equal(hostBlk.userLocked, true);
    assert.ok(imp.worldManifest.hostWindows.some((w) => w.kind === "host_app" && w.exposedSignals.length > 0));

    // Verify reverse proxy injects <base> + non-invasive bridge and strips X-Frame-Options
    const proxiedHtmlRes = await fetch(`${appBase}${hostBlk.hostAppSpec.proxyUrl}`);
    assert.equal(proxiedHtmlRes.status, 200);
    assert.equal(proxiedHtmlRes.headers.get("x-frame-options"), null);
    const proxiedHtml = await proxiedHtmlRes.text();
    assert.ok(proxiedHtml.includes(`<base href="/proxy/${hostBlk.hostAppSpec.proxyId}/" />`));
    assert.ok(proxiedHtml.includes("__WB_HOST_APP_BRIDGE__"));

    // Verify API passthrough via proxy
    const proxiedApiRes = await fetch(`${appBase}/proxy/${hostBlk.hostAppSpec.proxyId}/api/dashboard`);
    assert.equal(proxiedApiRes.status, 200);
    const proxiedDash = await proxiedApiRes.json();
    assert.equal(proxiedDash.errors.pending, 2);

    // 2. L1 doc split
    const docRes = await fetch(`${appBase}/api/spaces/import-url`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: `http://127.0.0.1:${upPort}/doc` }),
    }).then((r) => r.json());
    assert.equal(docRes.importPlan.tier, "L1_doc_split");
    assert.ok(docRes.mountedBlocks.length >= 2 && docRes.mountedBlocks.length <= 4);

    // 3. L2 table reshape
    const tblRes = await fetch(`${appBase}/api/spaces/import-url`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: `http://127.0.0.1:${upPort}/table` }),
    }).then((r) => r.json());
    assert.equal(tblRes.importPlan.tier, "L2_schema_reshape");
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => upstream.close(resolve));
  }
});

test("E2E-20: L1 companion alongside locked host_app, deterministic hostApp signals (0 Token), and child Space pool sync", async () => {
  const upstream = http.createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(`<!DOCTYPE html><html><head><title>Ext Tool</title></head><body><button data-tab="practice">练习</button><button data-tab="errors">错题</button><span id="timer">00:05</span><input /></body></html>`);
  });
  const { server } = createDemoServer({ stateFilePath: makeTempStatePath() });
  await new Promise((resolve) => upstream.listen(0, "127.0.0.1", resolve));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const appBase = `http://127.0.0.1:${server.address().port}`;
  const upUrl = `http://127.0.0.1:${upstream.address().port}/`;

  try {
    const imp = await fetch(`${appBase}/api/spaces/import-url`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: upUrl }),
    }).then((r) => r.json());

    const parentSpaceId = imp.space.id;
    const hostBlk = imp.mountedBlocks.find((b) => b.kind === "host_app");
    const hostBefore = JSON.stringify(hostBlk);

    // Draw L1 companion control panel around host_app
    const turn = await fetch(`${appBase}/api/turn`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        triggerEvent: {
          kind: "draw_region",
          rect: { x: 760, y: 60, w: 320, h: 200 },
          value: "添加宿主控制切换标签伴生面板",
          negotiationTier: "L1",
        },
        llmConfig: { mode: "mock" },
      }),
    }).then((r) => r.json());

    const hostAfter = JSON.stringify(turn.newFrame.blocks.find((b) => b.id === hostBlk.id));
    assert.equal(hostAfter, hostBefore, "Locked host_app must remain byte-for-byte intact");
    const addedCtrl = turn.newFrame.blocks.find((b) => b.kind === "code_slot");
    assert.ok(addedCtrl && addedCtrl.codeSlot.js.includes("local:hostApp.switchTab"));

    // Emit deterministic hostApp signal (0 LLM tokens)
    const sigRes = await fetch(`${appBase}/api/signal/emit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic: "local:hostApp.switchTab", payload: { tab: "errors" }, source: addedCtrl.id }),
    }).then((r) => r.json());
    assert.equal(sigRes.handled, true);
    assert.equal(sigRes.deterministic, true);
    assert.equal(sigRes.llmTokensUsed, 0);
    assert.equal(sigRes.scopedPool.host_app_state.activeTab, "errors");

    // Spawn child Space sharing parent's pool
    const child = await fetch(`${appBase}/api/spaces/${parentSpaceId}/children`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "长难句精析子空间" }),
    }).then((r) => r.json());
    const childId = child.childSpace.id;

    await fetch(`${appBase}/api/spaces/${childId}/pool/upsert`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        table: "review_cards",
        record: { id: "rc1", title: "Inverted clause" },
        options: { entityKind: "domain_entity" },
      }),
    });

    const parentRead = await fetch(`${appBase}/api/spaces/${parentSpaceId}/pool/query`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ table: "review_cards" }),
    }).then((r) => r.json());
    assert.equal(parentRead.rows.length, 1);
    assert.equal(parentRead.rows[0].title, "Inverted clause");
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => upstream.close(resolve));
  }
});

test("E2E-21: spatial-meta persists fusedGroups & silentBlockIds across reloads and migrates schemaVersion 3 -> 4 cleanly", async () => {
  const tempPath = makeTempStatePath();

  // Seed legacy schemaVersion 3 state file
  const store1 = new DemoStore(tempPath);
  const v3State = structuredClone(store1.state);
  v3State.schemaVersion = 3;
  delete v3State.scopedPools;
  for (const m of Object.values(v3State.missions)) {
    delete m.parentSpaceId;
    delete m.rootSpaceId;
    delete m.fusedGroups;
    delete m.silentBlockIds;
    delete m.silentCapsules;
  }
  fs.writeFileSync(tempPath, JSON.stringify(v3State, null, 2), "utf8");

  // Reload and verify seamless migration to schemaVersion 4
  const { server } = createDemoServer({ stateFilePath: tempPath });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const appBase = `http://127.0.0.1:${server.address().port}`;

  try {
    const migratedRaw = JSON.parse(fs.readFileSync(tempPath, "utf8"));
    assert.equal(migratedRaw.schemaVersion, 4);
    assert.ok(migratedRaw.scopedPools && typeof migratedRaw.scopedPools === "object");

    const spaceRes = await fetch(`${appBase}/api/spaces`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Spatial Meta Space" }),
    }).then((r) => r.json());
    const spId = spaceRes.space.id;

    // Persist fusedGroups & silentBlockIds
    const patchRes = await fetch(`${appBase}/api/spaces/${spId}/spatial-meta`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fusedGroups: [{ groupId: "fg_1", blockIds: ["blk_a", "blk_b"] }],
        silentBlockIds: ["blk_c"],
      }),
    }).then((r) => r.json());
    assert.equal(patchRes.fusedGroups.length, 1);
    assert.deepEqual(patchRes.silentBlockIds, ["blk_c"]);

    // Verify lock-respecting set_rects atomic update persists without moving locked block
    await fetch(`${appBase}/api/user-action`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "create_block",
        block: { id: "blk_locked_s", title: "Locked", kind: "content", rect: { x: 40, y: 40, w: 220, h: 140 }, userLocked: true },
      }),
    });
    await fetch(`${appBase}/api/user-action`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "create_block",
        block: { id: "blk_free_s", title: "Free", kind: "content", rect: { x: 300, y: 40, w: 220, h: 140 } },
      }),
    });
    const rectState = await fetch(`${appBase}/api/user-action`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "set_rects",
        primaryBlockId: "blk_free_s",
        updates: [
          { blockId: "blk_locked_s", rect: { x: 999, y: 999 } },
          { blockId: "blk_free_s", rect: { x: 320, y: 120 } },
        ],
      }),
    }).then((r) => r.json());
    assert.equal(rectState.currentFrame.blocks.find((b) => b.id === "blk_locked_s").rect.x, 40);
    assert.equal(rectState.currentFrame.blocks.find((b) => b.id === "blk_free_s").rect.x, 320);

    // Confirm reload keeps spatial-meta intact
    const reloaded = new DemoStore(tempPath);
    assert.deepEqual(reloaded.state.missions[spId].fusedGroups, [{ groupId: "fg_1", blockIds: ["blk_a", "blk_b"] }]);
    assert.deepEqual(reloaded.state.missions[spId].silentBlockIds, ["blk_c"]);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("1:1 UI fidelity: slice_1to1 original-CSS DOM slices strip __wb_* upstream, full_1to1 preserves full width, and Practice Room matches English Test tokens", async () => {
  const seenUpstreamUrls = [];
  const upstream = http.createServer((req, res) => {
    seenUpstreamUrls.push(req.url || "/");
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(`<!DOCTYPE html><html><head><title>Prep Studio</title></head><body>
      <div class="app-shell">
        <aside class="sidebar"><nav aria-label="主导航">
          <button data-tab="dashboard" class="active">学习总览</button>
          <button data-tab="vocab">背单词中心</button>
          <button data-tab="practice">习题练习室</button>
          <button data-tab="errors">错题整理本</button>
        </nav></aside>
        <main class="main-content"><input type="text" /></main>
      </div>
    </body></html>`);
  });

  const { server } = createDemoServer({ stateFilePath: makeTempStatePath() });
  await new Promise((resolve) => upstream.listen(0, "127.0.0.1", resolve));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const upUrl = `http://127.0.0.1:${upstream.address().port}/`;
  const appBase = `http://127.0.0.1:${server.address().port}`;

  try {
    // 1. slice_1to1 creates 3 real host_app slices (practice, dashboard, errors) + vocab capsule
    const sliceImp = await fetch(`${appBase}/api/spaces/import-url`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: upUrl, layoutStyle: "slice_1to1" }),
    }).then((r) => r.json());

    assert.equal(sliceImp.importPlan.captureSummary.layoutStyle, "slice_1to1");
    assert.equal(sliceImp.mountedBlocks.length, 3);
    assert.ok(sliceImp.mountedBlocks.every((b) => b.kind === "host_app"));
    assert.deepEqual(
      sliceImp.mountedBlocks.map((b) => b.hostAppSpec.sliceTab),
      ["practice", "dashboard", "errors"]
    );
    assert.ok(sliceImp.silentCapsules.some((c) => c.tabId === "vocab" && c.proxyId));

    // Verify slice proxy injects __wb-slice-style__ and strips __wb_* before forwarding upstream
    seenUpstreamUrls.length = 0;
    const practiceSlice = sliceImp.mountedBlocks[0];
    const sliceHtml = await fetch(`${appBase}${practiceSlice.hostAppSpec.proxyUrl}`).then((r) => r.text());
    assert.ok(sliceHtml.includes('id="__wb-slice-style__"'));
    assert.ok(sliceHtml.includes("INITIAL_SLICE_TAB = \"practice\""));
    assert.equal(seenUpstreamUrls.length, 1);
    assert.equal(seenUpstreamUrls[0], "/");

    // 2. full_1to1 creates a single full-width 1:1 mirror (w >= 1100) with zero degraded cards
    const fullImp = await fetch(`${appBase}/api/spaces/import-url`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: upUrl, layoutStyle: "full_1to1" }),
    }).then((r) => r.json());

    assert.equal(fullImp.mountedBlocks.length, 1);
    const fullHost = fullImp.mountedBlocks[0];
    assert.equal(fullHost.kind, "host_app");
    assert.ok(fullHost.rect.w >= 1100, `Expected full width >= 1100, got ${fullHost.rect.w}`);
    assert.equal(fullHost.hostAppSpec.sliceTab, "");
    assert.equal(fullImp.silentCapsules.filter((c) => c.tabId).length, 4);

    // 3. Verify built-in Practice Room matches English Test 1:1 visual tokens & structure
    const css = await fetch(`${appBase}/styles.css`).then((r) => r.text());
    const js = await fetch(`${appBase}/app.js`).then((r) => r.text());
    const html = await fetch(`${appBase}/index.html`).then((r) => r.text());
    assert.ok(css.includes("#f4f6fb"));
    assert.ok(css.includes("#4f46e5"));
    assert.ok(css.includes(".pr-stage-card"));
    assert.ok(js.includes("pr-panel-header"));
    assert.ok(js.includes("pr-stage-card"));
    assert.ok(html.includes('id="importLayoutStyleSelect"'));
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => upstream.close(resolve));
  }
});

test("E2E-22: per-window multi-turn conversation seeds on draw_region, supports pure clarification without frame bloat, stacks incremental edits preserving rect, rolls back per turn, and persists across reload", async () => {
  const tempPath = makeTempStatePath();
  const { server } = createDemoServer({ stateFilePath: tempPath });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const appBase = `http://127.0.0.1:${server.address().port}`;

  try {
    // 1. Create a widget via draw_region -> initial conversation should be seeded automatically
    const turn = await fetch(`${appBase}/api/turn`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        triggerEvent: {
          kind: "draw_region",
          rect: { x: 760, y: 80, w: 360, h: 240 },
          value: "生成一个可视化滑块组件",
        },
        llmConfig: { mode: "mock" },
      }),
    }).then((r) => r.json());

    const createdBlk = turn.newFrame.blocks.find((b) => b.kind === "code_slot");
    assert.ok(createdBlk, "Expected draw_region to create a code_slot block");
    const initRect = { ...createdBlk.rect };
    const framesBeforeDiscuss = turn.state.mission.frames.length;

    const getChat0 = await fetch(`${appBase}/api/blocks/${encodeURIComponent(createdBlk.id)}/chat`).then((r) => r.json());
    assert.equal(getChat0.messages.length, 2, "Expected initial user+assistant turn seeded");

    // 2. Pure question/discussion -> appliedPatch=false, needsClarification=true, no spurious frame
    const discussRes = await fetch(`${appBase}/api/blocks/${encodeURIComponent(createdBlk.id)}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "这个窗口现在可以怎么优化？", llmConfig: { mode: "mock" } }),
    }).then((r) => r.json());
    assert.equal(discussRes.appliedPatch, false);
    assert.equal(discussRes.needsClarification, true);
    assert.equal(discussRes.state.mission.frames.length, framesBeforeDiscuss);
    assert.equal(discussRes.messages.length, 4);

    // 3. Round 1 concrete refinement: color tweak -> creates snapshotId & preserves rect
    const refine1 = await fetch(`${appBase}/api/blocks/${encodeURIComponent(createdBlk.id)}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "把强调色改成绿色，标题改成绿色权重器", llmConfig: { mode: "mock" } }),
    }).then((r) => r.json());
    assert.equal(refine1.appliedPatch, true);
    assert.ok(refine1.snapshotId);
    assert.equal(refine1.targetBlock.title, "绿色权重器");
    assert.ok(refine1.targetBlock.codeSlot.css.includes("#16a34a"));
    assert.equal(refine1.targetBlock.rect.x, initRect.x);
    assert.equal(refine1.targetBlock.rect.y, initRect.y);
    assert.equal(refine1.targetBlock.rect.w, initRect.w);
    assert.equal(refine1.targetBlock.rect.h, initRect.h);

    // 4. Round 2 cumulative refinement: add button -> preserves Round 1 green color & title
    const refine2 = await fetch(`${appBase}/api/blocks/${encodeURIComponent(createdBlk.id)}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "再加个重置按钮", llmConfig: { mode: "mock" } }),
    }).then((r) => r.json());
    assert.equal(refine2.appliedPatch, true);
    assert.equal(refine2.targetBlock.title, "绿色权重器");
    assert.ok(refine2.targetBlock.codeSlot.css.includes("#16a34a"), "Round 1 style must survive Round 2");
    assert.ok(refine2.targetBlock.codeSlot.html.includes("重置状态"), "Round 2 button should be added");
    assert.equal(refine2.messages.length, 8);

    // 5. Rollback to pre-Round-1 snapshot restores original title & css
    const rolled = await fetch(`${appBase}/api/blocks/rollback-snapshot`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ snapshotId: refine1.snapshotId, blockId: createdBlk.id }),
    }).then((r) => r.json());
    assert.equal(rolled.restoredBlock.title, createdBlk.title);
    assert.equal(rolled.restoredBlock.codeSlot.css.includes("#16a34a"), false);

    // 6. Persistence across reload
    const reloaded = new DemoStore(tempPath);
    const persistedMsgs = reloaded.getBlockConversation(createdBlk.id);
    assert.equal(persistedMsgs.length, 8);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("E2E-23: per-window chat physically blocks locked blocks (HTTP 423), allows repair after unlock with runtimeError, clears history, and exposes UI popover contracts", async () => {
  const { server } = createDemoServer({ stateFilePath: makeTempStatePath() });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const appBase = `http://127.0.0.1:${server.address().port}`;

  try {
    // 1. Default blk_practice_room is locked -> POST /chat returns HTTP 423
    const lockedRes = await fetch(`${appBase}/api/blocks/blk_practice_room/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "把标题改一下", llmConfig: { mode: "mock" } }),
    });
    assert.equal(lockedRes.status, 423);
    const lockedJson = await lockedRes.json();
    assert.equal(lockedJson.lockBlocked, true);

    // 2. Create unlocked code_slot and simulate runtimeError repair turn
    const createdState = await fetch(`${appBase}/api/user-action`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "create_block",
        block: {
          id: "blk_buggy",
          title: "实验组件",
          kind: "code_slot",
          rect: { x: 800, y: 80, w: 300, h: 180 },
          codeSlot: { html: "<div>hi</div>", css: "", js: "throw new Error('boom');" },
        },
      }),
    }).then((r) => r.json());
    assert.ok(createdState.currentFrame.blocks.some((b) => b.id === "blk_buggy"));

    const repairRes = await fetch(`${appBase}/api/blocks/blk_buggy/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: "修复这个运行时报错",
        runtimeError: "Error: boom",
        llmConfig: { mode: "mock" },
      }),
    }).then((r) => r.json());
    assert.equal(repairRes.appliedPatch, true);
    assert.ok(repairRes.targetBlock.codeSlot.js.includes("try {"));
    assert.ok(repairRes.targetBlock.codeSlot.js.includes("catch"));

    // 3. DELETE /api/blocks/:id/chat clears conversation cleanly
    const delRes = await fetch(`${appBase}/api/blocks/blk_buggy/chat`, { method: "DELETE" }).then((r) => r.json());
    assert.equal(delRes.cleared, true);
    const afterDel = await fetch(`${appBase}/api/blocks/blk_buggy/chat`).then((r) => r.json());
    assert.equal(afterDel.messages.length, 0);

    // 4. Verify UI contracts exist cleanly in served assets
    const html = await fetch(`${appBase}/index.html`).then((r) => r.text());
    const css = await fetch(`${appBase}/styles.css`).then((r) => r.text());
    const js = await fetch(`${appBase}/app.js`).then((r) => r.text());
    assert.ok(html.includes('id="blockChatPopover"'));
    assert.ok(html.includes('id="refineToast"'));
    assert.ok(css.includes(".block-chat-popover"));
    assert.ok(js.includes('data-act="chat"'));
    assert.ok(js.includes("/api/blocks/"));
    assert.ok(js.includes("runtimeError"));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
