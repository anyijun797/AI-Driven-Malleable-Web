import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { DemoStore, hashObject } from "./store.mjs";
import { runDirectorTurn, runBlockRefinementTurn, testLlmConnection, makePracticeControlCodeSlot } from "./director.mjs";
import { findFreeSpot, normalizeRect } from "./sovereign-guard.mjs";
import { startOrContinueNegotiation } from "./negotiator.mjs";
import { WebProxyRegistry, handleProxyRequest, importExternalUrl } from "./web-importer.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const PUBLIC_DIR = path.join(ROOT_DIR, "public");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

async function readJsonBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > 2 * 1024 * 1024) {
      throw new Error("Request body too large");
    }
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) return {};
  return JSON.parse(text);
}

function serveStatic(reqPath, res) {
  const cleanRel = reqPath === "/" ? "index.html" : reqPath.replace(/^\/+/, "");
  const resolved = path.resolve(PUBLIC_DIR, cleanRel);
  if (!resolved.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }
  if (!fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
    res.writeHead(404);
    res.end("Not Found");
    return;
  }
  const ext = path.extname(resolved).toLowerCase();
  res.writeHead(200, {
    "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
    "Cache-Control": "no-store",
  });
  fs.createReadStream(resolved).pipe(res);
}

export function createDemoServer({
  stateFilePath = path.join(ROOT_DIR, "data", "state.json"),
} = {}) {
  const store = new DemoStore(stateFilePath);
  const proxyRegistry = new WebProxyRegistry();

  const server = http.createServer(async (req, res) => {
    const urlObj = new URL(req.url || "/", "http://127.0.0.1");
    const pathname = urlObj.pathname;

    try {
      // Non-invasive reverse proxy for imported external host_app pages
      const proxyMatch = pathname.match(/^\/proxy\/([^/]+)(\/.*)?$/);
      if (proxyMatch) {
        const proxyId = decodeURIComponent(proxyMatch[1]);
        const subPath = proxyMatch[2] || "/";
        await handleProxyRequest(req, res, proxyRegistry, proxyId, subPath, urlObj.search);
        return;
      }

      if (req.method === "GET" && !pathname.startsWith("/api/")) {
        serveStatic(pathname, res);
        return;
      }

      if (req.method === "GET" && pathname === "/api/state") {
        sendJson(res, 200, {
          ...store.getPublicState(),
          envHints: {
            hasEnvKey: Boolean(process.env.OPENAI_API_KEY),
            envBaseUrl: process.env.OPENAI_BASE_URL || "",
            envModel: process.env.OPENAI_MODEL || "",
          },
        });
        return;
      }

      if (req.method === "POST" && pathname === "/api/missions") {
        const body = await readJsonBody(req);
        const state = store.createMission(body);
        sendJson(res, 200, state);
        return;
      }

      if (req.method === "POST" && pathname === "/api/missions/select") {
        const body = await readJsonBody(req);
        const state = store.selectMission(body.missionId);
        sendJson(res, 200, state);
        return;
      }

      if (req.method === "PATCH" && pathname === "/api/missions/config") {
        const body = await readJsonBody(req);
        const state = store.updateMissionConfig(body);
        sendJson(res, 200, state);
        return;
      }

      if (req.method === "POST" && pathname === "/api/user-action") {
        const body = await readJsonBody(req);
        const state = store.applyUserAction(body);
        sendJson(res, 200, state);
        return;
      }

      if (req.method === "POST" && pathname === "/api/rollback") {
        const body = await readJsonBody(req);
        const state = store.restoreSceneFrame(body.frameId);
        sendJson(res, 200, state);
        return;
      }

      if (req.method === "POST" && pathname === "/api/crystallize") {
        const body = await readJsonBody(req);
        const result = store.crystallizeBlock(body.blockId);
        sendJson(res, 200, result);
        return;
      }

      if (req.method === "DELETE" && pathname.startsWith("/api/crystallize/")) {
        const surfaceId = decodeURIComponent(pathname.slice("/api/crystallize/".length));
        const state = store.deleteCrystallizedSurface(surfaceId);
        sendJson(res, 200, state);
        return;
      }

      if (req.method === "GET" && pathname === "/api/world-manifest") {
        sendJson(res, 200, { worldManifest: store.getWorldManifest() });
        return;
      }

      if (req.method === "POST" && pathname === "/api/signal/emit") {
        const body = await readJsonBody(req);
        if (!body.topic || typeof body.topic !== "string") {
          sendJson(res, 400, { error: "Missing signal topic" });
          return;
        }
        const result = store.emitHostSignal(body.topic, body.payload || {}, body.source || "code-slot");
        sendJson(res, 200, result);
        return;
      }

      if (req.method === "POST" && pathname === "/api/practice/timer") {
        const body = await readJsonBody(req);
        const result = store.updatePracticeTimer(body);
        sendJson(res, 200, result);
        return;
      }

      if (req.method === "POST" && pathname === "/api/pool/add") {
        const body = await readJsonBody(req);
        const row = store.addPoolRecord(body.table || "notes", body.record || {});
        sendJson(res, 200, { row, state: store.getPublicState() });
        return;
      }

      if (req.method === "GET" && pathname === "/api/spaces") {
        sendJson(res, 200, store.getSpacesOverview());
        return;
      }

      if (req.method === "POST" && pathname === "/api/spaces") {
        const body = await readJsonBody(req);
        const result = store.createSpace(body);
        sendJson(res, 200, result);
        return;
      }

      if (req.method === "POST" && pathname === "/api/spaces/import-url") {
        const body = await readJsonBody(req);
        if (!body.url || typeof body.url !== "string") {
          sendJson(res, 400, { error: "Missing url" });
          return;
        }
        const proxyEntry = proxyRegistry.register(body.url, body.targetSpaceId || null);
        const importPlan = await importExternalUrl({
          url: body.url,
          preferredTier: body.preferredTier || "auto",
          layoutStyle: body.layoutStyle || "slice_1to1",
          proxyEntry,
        });
        const mounted = store.mountImportedWebPage({
          targetSpaceId: body.targetSpaceId || null,
          title: body.title || "",
          importPlan,
          proxyEntry,
        });
        proxyEntry.targetSpaceId = mounted.space.id;
        sendJson(res, 200, mounted);
        return;
      }

      const spaceChildMatch = pathname.match(/^\/api\/spaces\/([^/]+)\/children$/);
      if (req.method === "POST" && spaceChildMatch) {
        const parentId = decodeURIComponent(spaceChildMatch[1]);
        const body = await readJsonBody(req);
        const result = store.createChildSpace(parentId, body);
        sendJson(res, 200, result);
        return;
      }

      const spaceSelectMatch = pathname.match(/^\/api\/spaces\/([^/]+)\/select$/);
      if (req.method === "POST" && spaceSelectMatch) {
        const spaceId = decodeURIComponent(spaceSelectMatch[1]);
        const state = store.selectMission(spaceId);
        sendJson(res, 200, state);
        return;
      }

      const spacePoolQueryMatch = pathname.match(/^\/api\/spaces\/([^/]+)\/pool\/query$/);
      if (req.method === "POST" && spacePoolQueryMatch) {
        const spaceId = decodeURIComponent(spacePoolQueryMatch[1]);
        const body = await readJsonBody(req);
        try {
          const result = store.queryScopedPool(spaceId, body.table || "notes", body.filter || null, body.options || {});
          sendJson(res, 200, result);
        } catch (err) {
          if (err?.crossRootBlocked) {
            sendJson(res, 403, { error: err.message, crossRootBlocked: true });
            return;
          }
          throw err;
        }
        return;
      }

      const spacePoolUpsertMatch = pathname.match(/^\/api\/spaces\/([^/]+)\/pool\/upsert$/);
      if (req.method === "POST" && spacePoolUpsertMatch) {
        const spaceId = decodeURIComponent(spacePoolUpsertMatch[1]);
        const body = await readJsonBody(req);
        try {
          const result = store.upsertScopedPool(spaceId, body.table || "notes", body.record || {}, body.options || {});
          sendJson(res, 200, result);
        } catch (err) {
          if (err?.crossRootBlocked) {
            sendJson(res, 403, { error: err.message, crossRootBlocked: true });
            return;
          }
          throw err;
        }
        return;
      }

      const spaceMetaMatch = pathname.match(/^\/api\/spaces\/([^/]+)\/spatial-meta$/);
      if (req.method === "PATCH" && spaceMetaMatch) {
        const spaceId = decodeURIComponent(spaceMetaMatch[1]);
        const body = await readJsonBody(req);
        const result = store.updateSpaceSpatialMeta(spaceId, body);
        sendJson(res, 200, result);
        return;
      }

      if (req.method === "POST" && pathname === "/api/pool/query") {
        const body = await readJsonBody(req);
        if (body.spaceId || body.options?.scope || body.options?.targetPoolId) {
          try {
            const result = store.queryScopedPool(body.spaceId, body.table || "notes", body.filter || null, body.options || {});
            sendJson(res, 200, result);
          } catch (err) {
            if (err?.crossRootBlocked) {
              sendJson(res, 403, { error: err.message, crossRootBlocked: true });
              return;
            }
            throw err;
          }
          return;
        }
        const result = store.queryPoolTable(body.table || "notes", body.filter || null);
        sendJson(res, 200, result);
        return;
      }

      if (req.method === "POST" && pathname === "/api/pool/upsert") {
        const body = await readJsonBody(req);
        if (body.spaceId || body.options?.scope || body.options?.targetPoolId || body.options?.entityKind) {
          try {
            const result = store.upsertScopedPool(body.spaceId, body.table || "notes", body.record || {}, body.options || {});
            sendJson(res, 200, { ...result, pool: store.state.pool });
          } catch (err) {
            if (err?.crossRootBlocked) {
              sendJson(res, 403, { error: err.message, crossRootBlocked: true });
              return;
            }
            throw err;
          }
          return;
        }
        const { table, row } = store.upsertPoolRecord(body.table || "notes", body.record || {});
        sendJson(res, 200, { table, row, pool: store.state.pool, state: store.getPublicState() });
        return;
      }

      if (req.method === "POST" && pathname === "/api/negotiate") {
        const body = await readJsonBody(req);
        const mission = store.getActiveMission();
        const currentFrame = store.getActiveFrame(mission);
        const existingSession = body.sessionId ? store.getNegotiationSession(body.sessionId) : null;
        const session = await startOrContinueNegotiation({
          sessionId: body.sessionId,
          rect: body.rect || null,
          message: body.message || "",
          currentFrame,
          worldManifest: store.getWorldManifest(mission),
          llmConfig: body.llmConfig,
          existingSession,
        });
        store.saveNegotiationSession(session);
        sendJson(res, 200, session);
        return;
      }

      if (req.method === "POST" && pathname === "/api/negotiate/commit") {
        const body = await readJsonBody(req);
        const session = body.sessionId ? store.getNegotiationSession(body.sessionId) : null;
        if (!session) {
          sendJson(res, 404, { error: "Negotiation session not found" });
          return;
        }
        const chosenTier = ["L1", "L2", "L3"].includes(body.chosenTier) ? body.chosenTier : session.recommendedTier || "L1";
        const mission = store.getActiveMission();
        const currentFrame = store.getActiveFrame(mission);
        const targetBlockId =
          body.targetBlockId ||
          session.targetBlockId ||
          currentFrame.blocks.find((b) => b.kind === "practice_room")?.id ||
          currentFrame.blocks[0]?.id ||
          null;
        const targetBlock = targetBlockId ? currentFrame.blocks.find((b) => b.id === targetBlockId) : null;

        if (chosenTier === "L3") {
          if (!targetBlock) {
            sendJson(res, 404, { error: "Target block not found for L3 upgrade" });
            return;
          }
          if (targetBlock.userLocked === true) {
            sendJson(res, 423, {
              error: `区块「${targetBlock.title}」(${targetBlock.id}) 处于 🔒 锁定状态，L3 主窗口源码升级已被物理拦截。`,
              blocked: true,
              lockBlocked: true,
              targetBlockId: targetBlock.id,
            });
            return;
          }

          const rect = session.rect ? normalizeRect(session.rect) : findFreeSpot(currentFrame.blocks, 360, 220);
          const userTexts = (session.messages || []).filter((m) => m.role === "user").map((m) => m.content);
          if (body.extraInstruction) userTexts.push(String(body.extraInstruction));
          const intent = userTexts.join(" | ") || "L3 主窗口原生扩展";
          const childId = `blk_l3_ctrl_${crypto.randomUUID().slice(0, 8)}`;
          const childBlockSpec = {
            id: childId,
            rect,
            companionIntent: intent,
            ...makePracticeControlCodeSlot(
              `主窗口联动面板 (L3 v${(targetBlock.practiceSpec?.version || 1) + 1})`,
              store.state.pool.practice_timer || {},
              store.state.pool.practice_context?.activeQuestion || null
            ),
          };
          const upgradeSpec = {
            capabilityId: `cap_${crypto.randomUUID().slice(0, 8)}`,
            label: body.extraInstruction ? String(body.extraInstruction).slice(0, 24) : "原生计时提醒与扩展信号",
            signalTopic: "local:practice.highlightTimer",
            description: intent,
          };
          const result = store.upgradeMainWindowBlock({
            missionId: mission.id,
            blockId: targetBlock.id,
            upgradeSpec,
            childBlockSpec,
          });
          if (result.lockBlocked) {
            sendJson(res, 423, {
              error: result.error,
              blocked: true,
              lockBlocked: true,
              targetBlockId: result.targetBlockId,
            });
            return;
          }
          session.status = "committed";
          store.saveNegotiationSession(session);
          if (result.childBlock) {
            store.appendBlockConversation(
              result.childBlock.id,
              [
                { role: "user", content: intent, kind: "create" },
                {
                  role: "assistant",
                  content: `已通过 L3 显式升级创建「${result.childBlock.title}」。若功能尚未达标，可继续在此多轮对话迭代。`,
                  frameId: result.newFrame?.frameId,
                  appliedPatch: true,
                  kind: "create",
                },
              ],
              mission.id
            );
          }
          sendJson(res, 200, {
            committedTier: "L3",
            childBlock: result.childBlock,
            snapshotId: result.snapshotId,
            targetBlock: result.targetBlock,
            guardResult: result.guardResult,
            newFrame: result.newFrame,
            state: store.getPublicState(),
          });
          return;
        }

        const rect = session.rect ? normalizeRect(session.rect) : findFreeSpot(currentFrame.blocks, 360, 220);
        const userTexts = (session.messages || []).filter((m) => m.role === "user").map((m) => m.content);
        if (body.extraInstruction) userTexts.push(String(body.extraInstruction));
        const intent = userTexts.join(" | ") || "预协商生成伴随窗";

        const directorResponse = await runDirectorTurn({
          mission,
          currentFrame,
          pool: store.state.pool,
          worldManifest: store.getWorldManifest(mission),
          triggerEvent: {
            kind: "draw_region",
            rect,
            value: intent,
            negotiationTier: chosenTier,
          },
          lastRejectedReasons: [],
          llmConfig: body.llmConfig || { mode: "mock" },
        });

        const commitHash = hashObject({ sessionId: session.sessionId, chosenTier, ts: Date.now(), nonce: Math.random() });
        mission.lastInputHash = commitHash;

        const committed = store.commitDirectorTurn({
          missionId: mission.id,
          baseFrameId: currentFrame.frameId,
          inputHash: commitHash,
          triggerSummary: `${chosenTier} 预协商拍板 (${rect.w}×${rect.h})`,
          isAutoSignal: false,
          drawnRegion: rect,
          drawnIntent: intent,
          directorResponse,
        });

        const baseIds = new Set(currentFrame.blocks.map((b) => b.id));
        const childBlock = committed.newFrame.blocks.find((b) => !baseIds.has(b.id)) || null;

        let overlayPatch = null;
        if (chosenTier === "L2" && targetBlock && childBlock) {
          overlayPatch = store.attachOverlayPatch({
            missionId: mission.id,
            targetBlockId: targetBlock.id,
            ownerBlockId: childBlock.id,
            title: /计时|提醒/i.test(intent) ? "醒目计时提醒 (L2 无损外挂)" : "L2 无损外挂补丁",
            description: intent,
            patchType: /计时|提醒/i.test(intent) ? "action_bar" : "badge_overlay",
            overlaySpec: {
              badgeText: /计时|提醒/i.test(intent) ? "⏱ 醒目计时提醒 · L2 外挂" : "🧩 L2 无损外挂",
              accentColor: "#f59e0b",
              bannerText: `关联子窗 ${childBlock.id} 无损外挂（原件未改，删子窗自动复原）`,
              cssVars: { "--wb-overlay-accent": "#f59e0b" },
              actionButton: { label: "归零计时", signalTopic: "local:practice.resetTimer", payload: {} },
            },
          });
        }

        session.status = "committed";
        store.saveNegotiationSession(session);
        if (childBlock) {
          const existingConv = store.getBlockConversation(childBlock.id, mission.id);
          if (existingConv.length === 0) {
            store.appendBlockConversation(
              childBlock.id,
              [
                { role: "user", content: intent, kind: "create" },
                {
                  role: "assistant",
                  content: `已按 **${chosenTier}** 方案生成「${childBlock.title}」。如效果未达预期，可随时打开 💬 继续多轮对话迭代。`,
                  frameId: committed.newFrame?.frameId,
                  appliedPatch: true,
                  kind: "create",
                },
              ],
              mission.id
            );
          }
        }
        sendJson(res, 200, {
          committedTier: chosenTier,
          ...(childBlock ? { childBlock } : {}),
          ...(overlayPatch ? { overlayPatch } : {}),
          guardResult: committed.guardResult,
          newFrame: committed.newFrame,
          state: store.getPublicState(),
        });
        return;
      }

      if (req.method === "POST" && pathname === "/api/overlay-patches/remove") {
        const body = await readJsonBody(req);
        const result = store.removeOverlayPatches({
          patchId: body.patchId,
          ownerBlockId: body.ownerBlockId,
          targetBlockId: body.targetBlockId,
        });
        sendJson(res, 200, { removedCount: result.removedCount, state: result.state });
        return;
      }

      if (req.method === "DELETE" && pathname.startsWith("/api/overlay-patches/")) {
        const patchId = decodeURIComponent(pathname.slice("/api/overlay-patches/".length));
        const result = store.removeOverlayPatches({ patchId });
        sendJson(res, 200, { removedCount: result.removedCount, state: result.state });
        return;
      }

      if (req.method === "POST" && pathname === "/api/blocks/upgrade") {
        const body = await readJsonBody(req);
        if (!body.blockId) {
          sendJson(res, 400, { error: "Missing blockId" });
          return;
        }
        const result = store.upgradeMainWindowBlock({
          blockId: body.blockId,
          upgradeSpec: body.upgradeSpec || {},
          childBlockSpec: body.childBlockSpec || null,
        });
        if (result.lockBlocked) {
          sendJson(res, 423, {
            error: result.error,
            blocked: true,
            lockBlocked: true,
            targetBlockId: result.targetBlockId,
          });
          return;
        }
        sendJson(res, 200, {
          upgraded: true,
          snapshotId: result.snapshotId,
          targetBlock: result.targetBlock,
          newFrame: result.newFrame,
          state: result.state,
        });
        return;
      }

      if (req.method === "POST" && pathname === "/api/blocks/rollback-snapshot") {
        const body = await readJsonBody(req);
        const result = store.rollbackBlockSnapshot({
          snapshotId: body.snapshotId,
          blockId: body.blockId,
        });
        sendJson(res, 200, result);
        return;
      }

      const blockChatMatch = pathname.match(/^\/api\/blocks\/([^/]+)\/chat$/);
      if (req.method === "GET" && blockChatMatch) {
        const blockId = decodeURIComponent(blockChatMatch[1]);
        const mission = store.getActiveMission();
        const frame = store.getActiveFrame(mission);
        const blk = frame.blocks.find((b) => b.id === blockId);
        if (!blk) {
          sendJson(res, 404, { error: `Block not found: ${blockId}` });
          return;
        }
        const messages = store.getBlockConversation(blockId, mission.id);
        const snapshots = (mission.blockSnapshots || []).filter((s) => s.blockId === blockId);
        sendJson(res, 200, {
          blockId: blk.id,
          title: blk.title,
          kind: blk.kind,
          userLocked: Boolean(blk.userLocked),
          messages,
          snapshots,
        });
        return;
      }

      if (req.method === "DELETE" && blockChatMatch) {
        const blockId = decodeURIComponent(blockChatMatch[1]);
        const state = store.clearBlockConversation(blockId);
        sendJson(res, 200, { blockId, cleared: true, state });
        return;
      }

      if (
        (req.method === "POST" && pathname === "/api/blocks/chat") ||
        (req.method === "POST" && blockChatMatch)
      ) {
        const body = await readJsonBody(req);
        const blockId = blockChatMatch ? decodeURIComponent(blockChatMatch[1]) : String(body.blockId || "");
        const message = String(body.message || "").trim();
        const runtimeError = body.runtimeError ? String(body.runtimeError) : "";
        if (!blockId) {
          sendJson(res, 400, { error: "Missing blockId" });
          return;
        }
        if (!message) {
          sendJson(res, 400, { error: "Missing message" });
          return;
        }

        const mission = store.getActiveMission();
        const currentFrame = store.getActiveFrame(mission);
        const targetBlock = currentFrame.blocks.find((b) => b.id === blockId);
        if (!targetBlock) {
          sendJson(res, 404, { error: `Block not found: ${blockId}` });
          return;
        }
        if (targetBlock.userLocked === true) {
          sendJson(res, 423, {
            error: `区块「${targetBlock.title}」(${targetBlock.id}) 处于 🔒 锁定状态，AI 多轮迭代修改已被物理拦截。请先解锁后再继续。`,
            blocked: true,
            lockBlocked: true,
            targetBlockId: targetBlock.id,
          });
          return;
        }

        const conversationHistory = store.getBlockConversation(blockId, mission.id);
        const publicState = store.getPublicState();
        const refined = await runBlockRefinementTurn({
          mission,
          currentFrame,
          targetBlock,
          conversationHistory,
          userMessage: message,
          runtimeError,
          pool: store.state.pool,
          scopedPool: publicState.scopedPool,
          worldManifest: publicState.worldManifest,
          llmConfig: body.llmConfig,
        });

        const committed = store.refineBlockWithSnapshot({
          missionId: mission.id,
          blockId,
          patch: refined.patch,
          userMessage: message,
          assistantReply: refined.reply,
          needsClarification: refined.needsClarification,
          runtimeError,
          poolWrites: refined.poolWrites,
        });

        if (committed.lockBlocked) {
          sendJson(res, 423, {
            error: committed.error,
            blocked: true,
            lockBlocked: true,
            targetBlockId: committed.targetBlockId,
          });
          return;
        }

        sendJson(res, 200, {
          blockId,
          reply: refined.reply,
          appliedPatch: committed.appliedPatch,
          needsClarification: refined.needsClarification,
          ...(committed.snapshotId ? { snapshotId: committed.snapshotId } : {}),
          messages: committed.messages,
          targetBlock: committed.targetBlock,
          ...(committed.newFrame ? { newFrame: committed.newFrame } : {}),
          state: committed.state,
        });
        return;
      }

      if (req.method === "POST" && pathname === "/api/rounds/reset") {
        const state = store.resetAutoRounds();
        sendJson(res, 200, state);
        return;
      }

      if (req.method === "POST" && pathname === "/api/llm/test") {
        const body = await readJsonBody(req);
        const result = await testLlmConnection(body.llmConfig || {});
        sendJson(res, 200, result);
        return;
      }

      if (req.method === "GET" && pathname === "/api/practice/questions") {
        const items = store.getPracticeQuestions({
          exam: urlObj.searchParams.get("exam") || "ALL",
          type: urlObj.searchParams.get("type") || "ALL",
          wrongOnly: urlObj.searchParams.get("wrongOnly") === "true",
        });
        sendJson(res, 200, { items });
        return;
      }

      if (req.method === "POST" && pathname === "/api/practice/active") {
        const body = await readJsonBody(req);
        const question = store.setActivePracticeQuestion(body.questionId);
        if (!question) {
          sendJson(res, 404, { error: "Question not found" });
          return;
        }
        sendJson(res, 200, { question, state: store.getPublicState() });
        return;
      }

      if (req.method === "POST" && pathname === "/api/practice/submit") {
        const body = await readJsonBody(req);
        if (!body.questionId) {
          sendJson(res, 400, { error: "Missing questionId" });
          return;
        }
        const result = store.submitPracticeAnswer(body);
        if (!result) {
          sendJson(res, 404, { error: "Question not found" });
          return;
        }
        sendJson(res, 200, { ...result, state: store.getPublicState() });
        return;
      }

      if (req.method === "POST" && pathname === "/api/practice/error") {
        const body = await readJsonBody(req);
        if (!body.prompt) {
          sendJson(res, 400, { error: "Missing prompt" });
          return;
        }
        const entry = store.addPracticeError(body);
        sendJson(res, 200, { entry, state: store.getPublicState() });
        return;
      }

      if (req.method === "POST" && pathname === "/api/turn") {
        const body = await readJsonBody(req);
        const mission = store.getActiveMission();
        const currentFrame = store.getActiveFrame(mission);
        const triggerEvent = body.triggerEvent || { kind: "input_slot", value: "" };
        const isAutoSignal = Boolean(body.isAutoSignal);
        const isUserDrivenSignal = Boolean(body.isUserDrivenSignal);
        const drawnRegion = triggerEvent.kind === "draw_region" ? triggerEvent.rect || null : null;
        const drawnIntent = triggerEvent.kind === "draw_region" ? String(triggerEvent.value || "") : "";

        if (isAutoSignal && !isUserDrivenSignal && mission.autoRoundsUsed >= mission.missionContract.maxAutoRounds) {
          sendJson(res, 429, {
            error: `自动信号联动已达到熔断上限 (${mission.missionContract.maxAutoRounds} 轮)，已暂停自动重排，请手动确认或重置计数。`,
            circuitBroken: true,
            state: store.getPublicState(),
          });
          return;
        }

        if (triggerEvent.kind === "signal") {
          store.recordSignal(triggerEvent.topic || "local:external", triggerEvent.payload ?? {}, "external-panel");
        }

        const inputHash =
          body.clientInputHash ||
          hashObject({
            missionId: mission.id,
            frameId: currentFrame.frameId,
            triggerEvent,
            ts: Date.now(),
            nonce: Math.random(),
          });

        mission.lastInputHash = inputHash;

        if (Number.isFinite(Number(body.simulateSlowMs)) && Number(body.simulateSlowMs) > 0) {
          await new Promise((r) => setTimeout(r, Math.min(3000, Number(body.simulateSlowMs))));
        }

        const lastAudit = mission.audits[0];
        const lastRejectedReasons = lastAudit?.rejectedReasons || [];

        const directorResponse = await runDirectorTurn({
          mission,
          currentFrame,
          pool: store.state.pool,
          worldManifest: store.getWorldManifest(mission),
          triggerEvent,
          lastRejectedReasons,
          llmConfig: body.llmConfig,
          forceHostileTest: Boolean(body.forceHostileTest),
        });

        const committed = store.commitDirectorTurn({
          missionId: mission.id,
          baseFrameId: currentFrame.frameId,
          inputHash,
          triggerSummary:
            body.forceHostileTest
              ? "对抗测试守卫拦截"
              : triggerEvent.kind === "draw_region"
                ? `鼠标框选生成 (${Math.round(drawnRegion?.w || 0)}×${Math.round(drawnRegion?.h || 0)})`
                : triggerEvent.kind === "signal"
                  ? `信号联动: ${triggerEvent.topic}`
                  : directorResponse.turnSummary || "用户输入推进",
          isAutoSignal: isAutoSignal && !isUserDrivenSignal,
          drawnRegion,
          drawnIntent,
          directorResponse,
        });

        sendJson(res, 200, committed);
        return;
      }

      sendJson(res, 404, { error: `Unknown endpoint: ${req.method} ${pathname}` });
    } catch (err) {
      sendJson(res, 500, { error: err?.message || String(err) });
    }
  });

  return { server, store, proxyRegistry };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const port = Number(process.env.PORT || 3456);
  const host = "127.0.0.1";
  const { server } = createDemoServer();
  server.listen(port, host, () => {
    console.log(`Reactive Canvas Demo running at http://${host}:${port}`);
  });
}
