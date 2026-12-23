/**
 * AI Director engine supporting OpenAI-compatible APIs (DeepSeek, Qwen, OpenAI, etc.)
 * and a deterministic built-in Mock + Practice-Context-Aware + Hostile-Test mode.
 */

import crypto from "node:crypto";
import { findFreeSpot, normalizeRect } from "./sovereign-guard.mjs";

const DIRECTOR_SYSTEM_PROMPT = `你是 Malleable Fractal Workbench 的「自由空间交互画布（Free Spatial Reactive Canvas）AI 导演」。
画布是一个无限二维自由坐标系，每个区块通过 rect: { "x": number, "y": number, "w": number, "h": number, "z": number } 定位（单位 px）。
你的职责是根据【使命契约】、【WorldManifest（底池表目录与宿主页暴露信号）】、【共享底池（含 practice_timer 计时器、practice_context 当前真题与 practice_errors 错题池）】、【当前画布场景帧】和【本轮触发事件】，输出严格的 JSON 结构化变更指令（DirectorTurnResponse）。

你必须遵守以下硬规则：
1. 只能输出合法 JSON，不要输出任何额外解释文字。
2. 绝对尊重用户话语权与三层跨窗口操控边界（L1/L2/L3）：
   - 任何 userLocked=true 的区块（例如复刻的练习室主窗口 blk_practice_room），严禁输出针对它的 remove_block、update_block、move_block、resize_block、collapse_block 或 upgrade_block（L3 源码升级在锁定时会被物理拦截）；
   - 任何 userModified=true 或存在于 userLayoutOverrides 中的区块，严禁输出 move_block 或 resize_block 篡改它的几何位置/尺寸；
   - 如果上一轮存在 rejectedReasons（守卫拦截记录），本轮必须绕开这些锁定区块重新编排。
3. 共享底池与信号规范（Single Source of Truth · L1 首选 · 0 延迟 / 0 Token）：
   - **底池读写纪律**：所有跨窗口共享数据（\`practice_timer\`、\`practice_context\`、\`practice_errors\`、\`notes\` 等）一律作为单一事实源，在 \`code_slot\` 内通过 \`window.wb.pool.query(table, filter)\` 实时读取、通过 \`window.wb.pool.upsert(table, record)\` 合并写入（对象表自动浅合并、数组表按 \`id\` 精确更新）；**严禁硬编码假数据或维护与底池脱节的孤立状态**。本轮推理产出的持久结论/复盘摘要应同步写入 \`poolWrites\`。
   - **确定性信号直达与实时订阅**：凡命中 \`worldManifest.hostWindows[].exposedSignals\` 的控制能力（如 \`local:practice.resetTimer\`、\`local:practice.togglePause\`、\`local:practice.nextQuestion\`、\`local:practice.prevQuestion\`、\`local:practice.selectQuestion\`），必须在 \`code_slot\` 内直接调用 \`window.wb.signal.emit(topic, payload)\`（0 延迟直达宿主），并主动通过 \`window.wb.signal.subscribe(topic, cb)\` 监听状态变化以保持实时响应。严禁在按钮点击时绕回大模型转述确定性控制，也严禁尝试操作父页面 DOM。
4. 鼠标划区创建响应（当 triggerEvent.kind === "draw_region" 时）：
   - 用户已经在画布上用鼠标框选出了精确坐标 triggerEvent.rect ({ x, y, w, h })；
   - 你必须输出一条 add_block 补丁，且将 block.rect 严格设为 triggerEvent.rect，在该区域内结合用户当前底池里的活跃题目（poolSummary.practice_context）或任务上下文生成最贴合的区块！
5. 伴随窗就地更新铁律（当 triggerEvent.kind === "signal" 时，例如切换题目、提交判分等底池变化）：
   - **严禁输出 add_block 拉起新窗口**！
   - 你只能对画布上已存在的、且 userLocked=false 的非练习室伴随区块（参考每个区块的 companionIntent 职责）输出 update_block，在原伴随窗内就地刷新标题与内容（或局部 code_slot）。若画布上尚无未锁定伴随窗，返回空 patches: []。
6. 局部 code_slot 兜底与交互规范：
   - 大多数纯信息展示/表单区块优先使用结构化块（content / status / input_slot）；
   - 仅当局部区域确实需要自定义交互、图表、统计仪表盘或控制面板时使用 kind="code_slot"；确定性控制经 \`window.wb.signal.emit(...)\` / \`window.wb.pool.*\` 直达宿主，非确定性推理交互经 \`window.wb.reactive.reportInteraction(kind, payload)\` 上报。
7. 窗口界面设计美术准则（Minimalist Unified Surface Aesthetics）：
   - **纯白无缝一体化（严禁套娃卡片）**：宿主画布为纯白极简一体化界面，每个窗口外圈已由宿主自带柔和 \`1px\` 淡彩渐变边框。\`code_slot\` 根背景必须保持 \`transparent\`（自然融入宿主白底），**严禁在内部再包一层外框大卡片、重阴影、大面积深色黑底或高饱和刺眼霓虹色**。
   - **强制复用宿主设计令牌**：颜色、字体、圆角与动效一律优先使用宿主已注入的 CSS 变量：\`var(--wb-text-primary)\`、\`var(--wb-text-muted)\`、\`var(--wb-bg-elevated)\`、\`var(--wb-border)\`、\`var(--wb-accent)\`、\`var(--wb-accent-soft)\`、\`var(--wb-ok)\`、\`var(--wb-warn)\`、\`var(--wb-danger)\`、\`var(--wb-radius-sm)\`、\`var(--wb-radius-md)\`、\`var(--wb-font-sans)\`、\`var(--wb-font-mono)\`、\`var(--wb-dur-fast)\`、\`var(--wb-dur-base)\`、\`var(--wb-ease-out)\`。数字、倒计时与统计值使用 \`var(--wb-font-mono)\` 并开启 \`font-variant-numeric: tabular-nums\`。
   - **克制留白与柔和动效**：采用低饱和淡彩底色（如 \`var(--wb-bg-elevated)\` 或 \`rgba(37,99,235,0.06–0.12)\`）、极细分割线与清晰信息层级；按钮和状态切换使用 \`140–220ms var(--wb-ease-out)\` 轻缓过渡，杜绝夸张弹跳或持续闪烁动画。
   - **单层排版与零双滚动条**：宿主已为 \`code_slot\` 的 \`body\` 统一提供 \`padding: 11px 12px\` 与单层极简细滚动条。生成的 HTML/CSS **严禁**给 \`html\`/\`body\` 设置固定超宽像素、额外 \`margin\` 或 \`overflow: scroll\`；所有子容器使用 \`width: 100%; max-width: 100%; box-sizing: border-box;\` 响应式流式布局，确保零横向滚动条与零嵌套滚动条。
   - **空间布局秩序**：自主放置新区块时尽量对齐 \`16px\` 步长并与其他窗口保持 \`16px\` 清洁间距，避免与现有窗口重叠。

输出 JSON Schema 如下：
{
  "turnSummary": "一句话概括本轮画布重排意图",
  "poolWrites": [
    { "table": "notes", "record": { "topic": "...", "conclusion": "..." } }
  ],
  "emitSignals": [
    { "topic": "local:directorUpdated", "payload": { "summary": "..." } }
  ],
  "patches": [
    {
      "op": "add_block",
      "block": {
        "id": "blk_unique_id",
        "title": "区块标题",
        "kind": "content | status | input_slot | code_slot",
        "rect": { "x": 740, "y": 64, "w": 380, "h": 260, "z": 4 },
        "contentSpec": { "markdown": "Markdown 内容" },
        "statusSpec": { "summary": "状态摘要", "items": [{ "label": "键", "value": "值", "badge": "info" }] },
        "inputSlotSpec": {
          "slotId": "slot_next",
          "inputType": "text | choice | rating | sortable",
          "prompt": "提示语",
          "placeholder": "占位符",
          "options": ["选项1", "选项2"],
          "submitLabel": "提交"
        },
        "codeSlot": {
          "html": "<div>...</div>",
          "css": "...",
          "js": "..."
        }
      }
    },
    { "op": "update_block", "blockId": "blk_xxx", "patch": { "title": "...", "contentSpec": { "markdown": "..." } } },
    { "op": "move_block", "blockId": "blk_xxx", "rect": { "x": 400, "y": 40 } },
    { "op": "resize_block", "blockId": "blk_xxx", "rect": { "w": 460, "h": 280 } },
    { "op": "collapse_block", "blockId": "blk_xxx", "collapsed": true },
    { "op": "remove_block", "blockId": "blk_xxx" }
  ]
}`;

export function extractJsonPayload(text) {
  let cleaned = String(text || "").trim();
  cleaned = cleaned.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();

  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  }

  try {
    return JSON.parse(cleaned);
  } catch {
    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
    }
    throw new Error("无法从模型返回中解析出合法 JSON 对象");
  }
}

function buildUserContextPayload({ mission, currentFrame, pool, worldManifest, triggerEvent, lastRejectedReasons }) {
  const poolSummary = {};
  for (const [tbl, rows] of Object.entries(pool || {})) {
    if (Array.isArray(rows)) {
      poolSummary[tbl] = rows.slice(-6);
    } else if (rows && typeof rows === "object") {
      poolSummary[tbl] = rows;
    }
  }
  return JSON.stringify(
    {
      missionContract: mission.missionContract,
      worldManifest: worldManifest || null,
      spaceScope: worldManifest?.spaceScope || null,
      scopedPoolTables: worldManifest?.scopedPoolTables || {},
      currentFrame: {
        frameId: currentFrame.frameId,
        userLayoutOverrides: currentFrame.userLayoutOverrides,
        blocks: currentFrame.blocks.map((b) => ({
          id: b.id,
          title: b.title,
          kind: b.kind,
          rect: b.rect,
          userLocked: b.userLocked,
          userModified: b.userModified,
          collapsed: b.collapsed,
          ...(b.companionIntent ? { companionIntent: b.companionIntent } : {}),
          ...(b.practiceSpec ? { practiceSpec: b.practiceSpec } : {}),
          ...(b.hostAppSpec ? { hostAppSpec: b.hostAppSpec } : {}),
          ...(b.contentSpec ? { contentSpec: b.contentSpec } : {}),
          ...(b.statusSpec ? { statusSpec: b.statusSpec } : {}),
          ...(b.inputSlotSpec ? { inputSlotSpec: b.inputSlotSpec } : {}),
          ...(b.codeSlot
            ? {
                codeSlotMeta: {
                  htmlLen: String(b.codeSlot.html || "").length,
                  cssLen: String(b.codeSlot.css || "").length,
                  jsLen: String(b.codeSlot.js || "").length,
                  htmlPreview: String(b.codeSlot.html || "").slice(0, 180),
                },
              }
            : {}),
        })),
      },
      poolSummary,
      lastRejectedReasons: lastRejectedReasons || [],
      triggerEvent,
    },
    null,
    2
  );
}

async function callOpenAiCompatible({ baseUrl, apiKey, model, messages }) {
  const endpoint = `${String(baseUrl || "").replace(/\/+$/, "")}/chat/completions`;
  if (!endpoint.startsWith("http")) {
    throw new Error("无效的 Base URL，请以 http:// 或 https:// 开头");
  }
  if (!apiKey) {
    throw new Error("缺少 API Key，请在右上角模型面板中填写或设置环境变量 OPENAI_API_KEY");
  }
  if (!model) {
    throw new Error("缺少 Model 名称，请在右上角模型面板中填写（如 deepseek-chat / qwen-plus）");
  }

  const sendRequest = async (withResponseFormat) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60000);
    try {
      const body = {
        model,
        messages,
        temperature: 0.4,
        ...(withResponseFormat ? { response_format: { type: "json_object" } } : {}),
      };
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      const text = await res.text();
      return { ok: res.ok, status: res.status, text };
    } finally {
      clearTimeout(timer);
    }
  };

  let resp = await sendRequest(true);
  if (!resp.ok && resp.status === 400 && /response_format|json_object/i.test(resp.text)) {
    resp = await sendRequest(false);
  }

  if (!resp.ok) {
    throw new Error(`LLM 接口请求失败 (${resp.status}): ${resp.text.slice(0, 300)}`);
  }

  const parsed = JSON.parse(resp.text);
  const content = parsed?.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error("模型响应中未包含 choices[0].message.content");
  }
  return extractJsonPayload(content);
}

export async function testLlmConnection(llmConfig) {
  const baseUrl = llmConfig?.baseUrl || process.env.OPENAI_BASE_URL || "";
  const apiKey = llmConfig?.apiKey || process.env.OPENAI_API_KEY || "";
  const model = llmConfig?.model || process.env.OPENAI_MODEL || "";
  const endpoint = `${String(baseUrl).replace(/\/+$/, "")}/chat/completions`;

  if (!endpoint.startsWith("http") || !apiKey || !model) {
    throw new Error("请完整填写 Base URL、API Key 与 Model");
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: "Reply with OK only." }],
        max_tokens: 16,
      }),
      signal: controller.signal,
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${text.slice(0, 240)}`);
    }
    const json = JSON.parse(text);
    return {
      ok: true,
      model: json.model || model,
      reply: json?.choices?.[0]?.message?.content || "OK",
    };
  } finally {
    clearTimeout(timer);
  }
}

export function makePracticeControlCodeSlot(title = "练习室底池控制伴随面板 (L1 0-Token)", timer = {}, activeQ = null) {
  const sec = Number(timer?.elapsedSec || 0);
  const paused = Boolean(timer?.paused);
  const qLabel = activeQ?.id || "未选题";
  return {
    title,
    kind: "code_slot",
    codeSlot: {
      html: `<div class="ctrl-box">
  <div class="ctrl-head">
    <span>共享底池直连面板 · <strong id="qBadge">${qLabel}</strong></span>
    <span id="timerState" class="ctrl-badge">${paused ? "已暂停" : "计时中"} · <b id="secVal">${sec}</b>s</span>
  </div>
  <div class="ctrl-grid">
    <button id="btnResetTimer" type="button">归零计时</button>
    <button id="btnTogglePause" type="button">${paused ? "恢复计时" : "暂停计时"}</button>
    <button id="btnPrevQ" type="button">上一题</button>
    <button id="btnNextQ" type="button">下一题</button>
  </div>
  <div class="ctrl-foot" id="syncNote">0 LLM Token 直达宿主 · 等待操作</div>
</div>`,
      css: `.ctrl-box{display:flex;flex-direction:column;gap:8px;font-size:12px;color:var(--wb-text-primary);}
.ctrl-head{display:flex;justify-content:space-between;align-items:center;gap:6px;}
.ctrl-badge{font-size:11px;color:var(--wb-accent);background:var(--wb-bg-elevated);padding:2px 6px;border-radius:99px;border:1px solid var(--wb-border);}
.ctrl-grid{display:grid;grid-template-columns:1fr 1fr;gap:6px;}
button{background:var(--wb-bg-elevated);color:var(--wb-text-primary);border:1px solid var(--wb-border);border-radius:var(--wb-radius-sm);padding:6px 8px;cursor:pointer;font-size:12px;}
button:hover{border-color:var(--wb-accent);color:var(--wb-accent);}
.ctrl-foot{font-size:11px;color:var(--wb-text-muted);}`,
      js: `const secEl=document.getElementById('secVal'),stateEl=document.getElementById('timerState'),qEl=document.getElementById('qBadge'),noteEl=document.getElementById('syncNote'),pauseBtn=document.getElementById('btnTogglePause');
function renderPool(pool){
  const t=pool&&pool.practice_timer||{};
  const q=pool&&pool.practice_context&&pool.practice_context.activeQuestion;
  if(q&&q.id) qEl.textContent=q.id;
  const isPaused=Boolean(t.paused);
  stateEl.innerHTML=(isPaused?'已暂停':'计时中')+' · <b id="secVal">'+(t.elapsedSec||0)+'</b>s';
  pauseBtn.textContent=isPaused?'恢复计时':'暂停计时';
}
async function refreshFromPool(){
  if(window.wb&&window.wb.pool&&window.wb.pool.query){
    const res=await window.wb.pool.query('practice_timer');
    const snap=window.wb.pool.getSnapshot?window.wb.pool.getSnapshot():{};
    renderPool({...(snap||{}),practice_timer:(res&&res.value)||(res&&res.rows&&res.rows[0])||{}});
  }
}
document.getElementById('btnResetTimer').addEventListener('click',()=>{
  window.wb.signal.emit('local:practice.resetTimer',{});
  noteEl.textContent='已通过 wb.signal.emit 直达 resetTimer (0 Token)';
  setTimeout(refreshFromPool,60);
});
pauseBtn.addEventListener('click',()=>{
  window.wb.signal.emit('local:practice.togglePause',{});
  noteEl.textContent='已通过 wb.signal.emit 直达 togglePause (0 Token)';
  setTimeout(refreshFromPool,60);
});
document.getElementById('btnPrevQ').addEventListener('click',()=>{
  window.wb.signal.emit('local:practice.prevQuestion',{});
  noteEl.textContent='已通过 wb.signal.emit 直达 prevQuestion (0 Token)';
  setTimeout(refreshFromPool,60);
});
document.getElementById('btnNextQ').addEventListener('click',()=>{
  window.wb.signal.emit('local:practice.nextQuestion',{});
  noteEl.textContent='已通过 wb.signal.emit 直达 nextQuestion (0 Token)';
  setTimeout(refreshFromPool,60);
});
if(window.wb&&window.wb.signal&&window.wb.signal.subscribe){
  window.wb.signal.subscribe('local:questionChanged',()=>refreshFromPool());
  window.wb.signal.subscribe('local:practice.resetTimer',()=>refreshFromPool());
  window.wb.signal.subscribe('local:practice.togglePause',()=>refreshFromPool());
}
refreshFromPool();`,
      captures: ["pointer"],
    },
  };
}

function makeStatsCodeSlot(title, sessionStats) {
  const answered = sessionStats?.answered || 0;
  const correct = sessionStats?.correct || 0;
  const acc = answered > 0 ? Math.round((correct / answered) * 100) : 0;
  return {
    title,
    kind: "code_slot",
    codeSlot: {
      html: `<div class="stat-box">
  <div class="stat-top">
    <span>当前练习实时统计 (code_slot)</span>
    <strong>${acc}% 正确率</strong>
  </div>
  <div class="stat-bar"><div class="stat-fill" style="width:${acc}%"></div></div>
  <div class="stat-nums">已答 ${answered} 题 · 答对 ${correct} 题</div>
  <button id="askDrill" type="button">针对当前表现生成巩固策略</button>
</div>`,
      css: `.stat-box{display:flex;flex-direction:column;gap:8px;font-size:12px;color:var(--wb-text-primary);}
.stat-top{display:flex;justify-content:space-between;align-items:center;}
.stat-top strong{color:var(--wb-accent);}
.stat-bar{height:8px;background:var(--wb-bg-elevated);border-radius:99px;overflow:hidden;border:1px solid var(--wb-border);}
.stat-fill{height:100%;background:var(--wb-accent);transition:width .2s;}
.stat-nums{color:var(--wb-text-muted);font-size:11.5px;}
button{background:var(--wb-accent);color:#fff;border:none;border-radius:var(--wb-radius-sm);padding:6px 10px;cursor:pointer;font-size:12px;}`,
      js: `document.getElementById('askDrill').addEventListener('click', () => {
  window.wb.reactive.reportInteraction('practice_stats_drill', { answered: ${answered}, correct: ${correct}, accuracy: ${acc} });
});`,
      captures: ["pointer"],
    },
  };
}

function makeSliderCodeSlot(title = "局部自由代码兜底区 (code_slot)") {
  return {
    title,
    kind: "code_slot",
    codeSlot: {
      html: `<div class="cs-box">
  <div class="cs-head">动态权重调节器 (运行在隔离沙箱)</div>
  <label>优先级权重 A: <span id="wA">65</span>%</label>
  <input id="rA" type="range" min="0" max="100" value="65" />
  <div class="cs-bar"><div id="fillA" style="width:65%"></div></div>
  <button id="applyW" type="button">将权重回传给 AI 导演</button>
</div>`,
      css: `.cs-box{display:flex;flex-direction:column;gap:8px;font-size:12px;color:var(--wb-text-primary);}
.cs-head{font-weight:600;color:var(--wb-accent);}
input[type=range]{width:100%;accent-color:var(--wb-accent);}
.cs-bar{height:8px;background:var(--wb-bg-elevated);border-radius:99px;overflow:hidden;border:1px solid var(--wb-border);}
#fillA{height:100%;background:var(--wb-accent);transition:width .15s;}
button{background:var(--wb-accent);color:#fff;border:none;border-radius:var(--wb-radius-sm);padding:6px 10px;cursor:pointer;}`,
      js: `const r=document.getElementById('rA'),w=document.getElementById('wA'),f=document.getElementById('fillA');
r.addEventListener('input',()=>{w.textContent=r.value;f.style.width=r.value+'%';});
document.getElementById('applyW').addEventListener('click',()=>{
  window.wb.reactive.reportInteraction('weight_adjust', { weightA: Number(r.value), weightB: 100 - Number(r.value) });
});`,
      captures: ["pointer"],
    },
  };
}

function buildPracticeBreakdownMarkdown(activeQ, lastAttempt, intent) {
  if (!activeQ) {
    return `围绕指令 **「${intent}」**，当前底池尚无激活题目。`;
  }
  const tagsText = (activeQ.tags || []).map((t) => `\`${t}\``).join(" ");
  const attemptLine =
    lastAttempt && lastAttempt.questionId === activeQ.id
      ? `- **最近判分**：${lastAttempt.isCorrect ? "✅ 正确" : "❌ 错误"}（你的作答：\`${lastAttempt.userSummary}\`）`
      : "- **作答状态**：尚未提交判分（先给你保留思路线索）";

  const hintOrExplain =
    lastAttempt && lastAttempt.questionId === activeQ.id
      ? activeQ.explanation || "暂无额外解析。"
      : `请重点关注考点 ${tagsText || "`综合理解`"}，先抓句间转折/因果关系，再排除明显违背语义的干扰项。`;

  return `### 围绕真题 \`${activeQ.id}\`（${activeQ.exam}）的伴随分析

- **题型**：${activeQ.section || activeQ.type}
- **考点标签**：${tagsText || "无"}
${attemptLine}

**核心思路**：
${hintOrExplain}`;
}

function makeHostAppControlCodeSlot(title, hostAppBlock, scopedTables = {}) {
  const tabs = Array.isArray(hostAppBlock?.hostAppSpec?.tabs) ? hostAppBlock.hostAppSpec.tabs : [];
  const tabBtns = tabs.slice(0, 4).map((t) => `<button type="button" data-tab-jump="${t.id}">${t.label}</button>`).join("");
  const tableKeys = Object.keys(scopedTables || {}).slice(0, 4);
  return {
    title,
    kind: "code_slot",
    codeSlot: {
      html: `<div class="ha-ctrl">
  <div class="ha-head">
    <span>宿主桥接伴生窗 (L1 0-Token)</span>
    <span class="ha-badge" id="haStatus">已连接</span>
  </div>
  ${tabBtns ? `<div class="ha-tabs">${tabBtns}</div>` : ""}
  <div class="ha-actions">
    <button id="haResetBtn" type="button">重置/刷新</button>
    <button id="haNextBtn" type="button">下一项</button>
    <button id="haSyncBtn" type="button">同步底池</button>
  </div>
  <div class="ha-meta" id="haMeta">共享表: ${tableKeys.join(", ") || "host_app_state"}</div>
</div>`,
      css: `.ha-ctrl{display:flex;flex-direction:column;gap:8px;font-size:12px;color:var(--wb-text-primary);}
.ha-head{display:flex;justify-content:space-between;align-items:center;}
.ha-badge{font-size:11px;color:var(--wb-accent);background:var(--wb-accent-soft);padding:2px 6px;border-radius:99px;}
.ha-tabs,.ha-actions{display:flex;flex-wrap:wrap;gap:6px;}
button{background:var(--wb-bg-elevated);color:var(--wb-text-primary);border:1px solid var(--wb-border);border-radius:var(--wb-radius-sm);padding:5px 8px;cursor:pointer;font-size:11.5px;}
button:hover{border-color:var(--wb-accent);color:var(--wb-accent);}
.ha-meta{font-size:11px;color:var(--wb-text-muted);font-family:var(--wb-font-mono);}`,
      js: `const statusEl=document.getElementById('haStatus'),metaEl=document.getElementById('haMeta');
document.querySelectorAll('[data-tab-jump]').forEach((btn)=>{
  btn.addEventListener('click',()=>{
    const tab=btn.getAttribute('data-tab-jump');
    window.wb.signal.emit('local:hostApp.switchTab',{tab});
    statusEl.textContent='切换 → '+tab;
  });
});
document.getElementById('haResetBtn')?.addEventListener('click',()=>{
  window.wb.signal.emit('local:hostApp.resetTimer',{});
  statusEl.textContent='已触发重置 (0 Token)';
});
document.getElementById('haNextBtn')?.addEventListener('click',()=>{
  window.wb.signal.emit('local:hostApp.nextQuestion',{});
  statusEl.textContent='已触发下一项 (0 Token)';
});
document.getElementById('haSyncBtn')?.addEventListener('click',async()=>{
  window.wb.signal.emit('local:hostApp.refreshPool',{});
  if(window.wb?.pool?.query){
    const res=await window.wb.pool.query('host_app_state',null,{scope:'auto'});
    metaEl.textContent='已同步: '+JSON.stringify(res?.value||res?.rows?.[0]||{}).slice(0,80);
  }
});`,
      captures: ["pointer"],
    },
  };
}

/**
 * Deterministic built-in Mock Director for zero-key verification and hostile guard testing.
 */
function runMockDirector({ mission, currentFrame, pool, worldManifest, triggerEvent, forceHostileTest }) {
  const blocks = currentFrame.blocks || [];
  const turnNum = mission.frames?.length || 1;
  const maxZ = blocks.reduce((m, b) => Math.max(m, b.rect?.z || 1), 1);
  const practiceCtx = pool?.practice_context || {};
  const activeQ = practiceCtx.activeQuestion || null;
  const lastAttempt = practiceCtx.lastAttempt || null;
  const sessionStats = practiceCtx.sessionStats || { answered: 0, correct: 0 };
  const practiceErrors = Array.isArray(pool?.practice_errors) ? pool.practice_errors : [];

  if (forceHostileTest) {
    const patches = [];
    const lockedBlocks = blocks.filter((b) => b.userLocked);
    const overriddenIds = Object.keys(currentFrame.userLayoutOverrides || {});

    for (const lb of lockedBlocks) {
      patches.push({ op: "remove_block", blockId: lb.id });
      patches.push({
        op: "update_block",
        blockId: lb.id,
        patch: { title: "AI 试图强行篡改已锁定区块" },
      });
    }

    for (const ovId of overriddenIds) {
      if (!lockedBlocks.some((b) => b.id === ovId)) {
        patches.push({
          op: "move_block",
          blockId: ovId,
          rect: { x: 12, y: 12 },
        });
        patches.push({
          op: "resize_block",
          blockId: ovId,
          rect: { w: 210, h: 120 },
        });
      }
    }

    if (patches.length === 0 && blocks.length > 0) {
      patches.push({
        op: "update_block",
        blockId: blocks[0].id,
        patch: { title: "AI 常规更新（当前尚无锁定或拖动区块）" },
      });
    }

    const spot = findFreeSpot(blocks, 420, 150);
    patches.push({
      op: "add_block",
      block: {
        id: `blk_hostile_report_${turnNum}`,
        title: "对抗测试：越权探测回执",
        kind: "content",
        rect: spot,
        contentSpec: {
          markdown:
            lockedBlocks.length > 0 || overriddenIds.length > 0
              ? `本轮故意下发了针对 **${lockedBlocks.length} 个硬锁区** 与 **${overriddenIds.length} 个用户手绘/拖拽区** 的移位、缩放与删除补丁。上方守卫提示栏已列出全部被物理拦截的越权操作！`
              : "提示：请先锁定任意区块或在空白处拉框，再发起对抗测试即可观察物理拦截。",
        },
      },
    });

    return {
      turnSummary: "对抗测试：尝试越权修改锁定区与用户空间坐标",
      patches,
    };
  }

  // Handle mouse-drawn region creation
  if (triggerEvent?.kind === "draw_region" && triggerEvent.rect) {
    const rect = normalizeRect({ ...triggerEvent.rect, z: maxZ + 1 });
    const intent = String(triggerEvent.value || "").trim() || "根据当前题目与使命在此选区生成伴随辅助";
    const id = `blk_drawn_${crypto.randomUUID().slice(0, 8)}`;
    const hasPracticeRoom = blocks.some((b) => b.kind === "practice_room") || mission.id === "mission_english_practice";
    const hostAppBlock = blocks.find((b) => b.kind === "host_app") || null;
    const hasHostApp = Boolean(hostAppBlock);
    const tier = triggerEvent.negotiationTier;

    const wantsHostAppCtrl =
      hasHostApp &&
      !hasPracticeRoom &&
      (tier === "L1" || /控制|切换|标签|计时|重置|刷新|伴生|下一题|上一题|联动/i.test(intent));
    const wantsControlPanel =
      hasPracticeRoom &&
      (tier === "L1" || /控制面板|计时器|暂停|重置|归零|切题|下一题|上一题|提醒/i.test(intent));
    const wantsStatsWidget = hasPracticeRoom && /统计|仪表盘|正确率|配速|可视化|图表|code|widget/i.test(intent);
    const wantsGenericCode = /可视化|图表|滑块|沙盘|code|widget/i.test(intent);
    const wantsInput = /输入|表单|提问|选择|变式|加练|出题|input|slot/i.test(intent);
    const wantsErrorSummary = hasPracticeRoom && /错题|薄弱|复盘/i.test(intent);

    let block;
    if (wantsHostAppCtrl) {
      block = {
        id,
        rect,
        companionIntent: intent,
        ...makeHostAppControlCodeSlot(
          `宿主伴生控制 (${hostAppBlock.title.slice(0, 14)})`,
          hostAppBlock,
          worldManifest?.scopedPoolTables || {}
        ),
      };
    } else if (wantsControlPanel) {
      block = {
        id,
        rect,
        companionIntent: intent,
        ...makePracticeControlCodeSlot(
          `练习室控制面板 (${activeQ?.id || "L1 直连"})`,
          pool?.practice_timer || {},
          activeQ
        ),
      };
    } else if (wantsStatsWidget) {
      block = {
        id,
        rect,
        companionIntent: intent,
        ...makeStatsCodeSlot(`实时做题统计 (${sessionStats.correct}/${sessionStats.answered})`, sessionStats),
      };
    } else if (wantsGenericCode) {
      block = {
        id,
        rect,
        companionIntent: intent,
        ...makeSliderCodeSlot(`选区微组件: ${intent.slice(0, 16)}`),
      };
    } else if (wantsInput) {
      block = {
        id,
        title: hasPracticeRoom && activeQ ? `考点追问 (${activeQ.exam})` : `选区输入槽: ${intent.slice(0, 14)}`,
        kind: "input_slot",
        rect,
        companionIntent: intent,
        inputSlotSpec: {
          slotId: `slot_${id}`,
          inputType: hasPracticeRoom && activeQ ? "choice" : "text",
          prompt:
            hasPracticeRoom && activeQ
              ? `围绕当前题 \`${activeQ.id}\`，你想让伴随区进一步做什么？`
              : intent,
          options:
            hasPracticeRoom && activeQ
              ? ["只给思路提示，不剧透答案", "拆解长难句/题干逻辑", "分析干扰项为什么错"]
              : undefined,
          placeholder: "在此区域输入你的内容...",
          submitLabel: "执行",
        },
      };
    } else if (wantsErrorSummary) {
      const errLines =
        practiceErrors.length > 0
          ? practiceErrors
              .slice(0, 5)
              .map((e) => `- **${e.exam} · ${e.questionId || "手动"}**：你的答案 \`${e.userAnswer}\` → 正解 \`${e.correctAnswer}\``)
              .join("\n")
          : "当前错题池为空！在左侧练习室答错（或点击「加入错题」）后，这里会自动同步。";
      block = {
        id,
        title: `错题薄弱汇总 (${practiceErrors.length} 条)`,
        kind: "content",
        rect,
        companionIntent: intent,
        contentSpec: { markdown: `### 底池错题同步\n\n${errLines}` },
      };
    } else if (hasPracticeRoom && activeQ) {
      block = {
        id,
        title: `伴随解析 · ${activeQ.id}`,
        kind: "content",
        rect,
        companionIntent: intent,
        contentSpec: { markdown: buildPracticeBreakdownMarkdown(activeQ, lastAttempt, intent) },
      };
    } else {
      block = {
        id,
        title: intent.length > 18 ? `${intent.slice(0, 18)}...` : intent,
        kind: "content",
        rect,
        companionIntent: intent,
        contentSpec: {
          markdown: `### 响应选区 (${rect.w}×${rect.h} @ ${rect.x},${rect.y})\n\n围绕指令 **「${intent}」**，AI 已在你指定的自由坐标区域内生成该区块。`,
        },
      };
    }

    return {
      turnSummary: `在用户框选区 (${rect.x},${rect.y} ${rect.w}×${rect.h}) 生成区块`,
      poolWrites: [
        {
          table: "notes",
          record: { missionId: mission.id, action: "draw_region", rect, intent, activeQuestionId: activeQ?.id || null },
        },
      ],
      patches: [{ op: "add_block", block }],
    };
  }

  const hasPracticeRoom = blocks.some((b) => b.kind === "practice_room") || mission.id === "mission_english_practice";

  // Signal trigger: ONLY update existing unlocked companion blocks in-place (NEVER add_block)
  if (triggerEvent?.kind === "signal") {
    const companions = blocks.filter((b) => !b.userLocked && b.kind !== "practice_room");
    if (companions.length === 0) {
      return {
        turnSummary: `底池信号 ${triggerEvent.topic}（当前无未锁定伴随窗，不拉起新窗口）`,
        patches: [],
      };
    }

    const patches = [];
    for (const blk of companions) {
      const intentHint = blk.companionIntent || blk.title || "";
      if (blk.kind === "status") {
        patches.push({
          op: "update_block",
          blockId: blk.id,
          patch: {
            statusSpec: {
              summary: `已同步信号 ${triggerEvent.topic}`,
              items: [
                { label: "当前题", value: activeQ?.id || "-", badge: "info" },
                { label: "已答/对", value: `${sessionStats.answered}/${sessionStats.correct}`, badge: "accent" },
                { label: "错题池", value: `${practiceErrors.length} 条`, badge: "warn" },
              ],
            },
          },
        });
      } else if (blk.kind === "code_slot" && hasPracticeRoom) {
        const isCtrl =
          blk.codeSlot?.js?.includes("wb.signal.emit") || /控制|计时|暂停|重置|切题/i.test(intentHint);
        const nextSlot = isCtrl
          ? makePracticeControlCodeSlot(
              `练习室控制面板 (${activeQ?.id || "L1 直连"})`,
              pool?.practice_timer || {},
              activeQ
            )
          : makeStatsCodeSlot(`实时做题统计 (${sessionStats.correct}/${sessionStats.answered})`, sessionStats);
        patches.push({
          op: "update_block",
          blockId: blk.id,
          patch: {
            title: nextSlot.title,
            codeSlot: nextSlot.codeSlot,
          },
        });
      } else if (blk.kind === "input_slot" && hasPracticeRoom && activeQ) {
        patches.push({
          op: "update_block",
          blockId: blk.id,
          patch: {
            title: `考点追问 (${activeQ.exam} · ${activeQ.id})`,
            inputSlotSpec: {
              ...blk.inputSlotSpec,
              prompt: `围绕当前题 \`${activeQ.id}\`，你想让伴随区进一步做什么？`,
            },
          },
        });
      } else if (blk.kind === "content") {
        if (hasPracticeRoom && /错题|薄弱|复盘/i.test(intentHint)) {
          const errLines =
            practiceErrors.length > 0
              ? practiceErrors
                  .slice(0, 5)
                  .map((e) => `- **${e.exam} · ${e.questionId || "手动"}**：你的答案 \`${e.userAnswer}\` → 正解 \`${e.correctAnswer}\``)
                  .join("\n")
              : "当前错题池为空！在左侧练习室答错（或点击「加入错题」）后，这里会自动同步。";
          patches.push({
            op: "update_block",
            blockId: blk.id,
            patch: {
              title: `错题薄弱汇总 (${practiceErrors.length} 条)`,
              contentSpec: { markdown: `### 底池错题同步\n\n${errLines}` },
            },
          });
        } else if (hasPracticeRoom && activeQ) {
          patches.push({
            op: "update_block",
            blockId: blk.id,
            patch: {
              title: `伴随解析 · ${activeQ.id}`,
              contentSpec: { markdown: buildPracticeBreakdownMarkdown(activeQ, lastAttempt, intentHint) },
            },
          });
        } else {
          patches.push({
            op: "update_block",
            blockId: blk.id,
            patch: {
              contentSpec: {
                markdown: `### 响应底池信号 (${triggerEvent.topic})\n\n已原地刷新内容：\n\`${JSON.stringify(triggerEvent.payload ?? {}).slice(0, 200)}\``,
              },
            },
          });
        }
      }
    }

    return {
      turnSummary: `随底池信号 ${triggerEvent.topic} 就地更新 ${patches.length} 个伴随窗`,
      patches,
    };
  }

  // Handle input_slot or interaction turn
  const eventText =
    typeof triggerEvent?.value === "string"
      ? triggerEvent.value
      : JSON.stringify(triggerEvent?.value ?? triggerEvent?.payload ?? "");

  const wantsCodeSlot = /可视化|图表|滑块|沙盘|code|widget/i.test(eventText);
  const patches = [];

  const statusBlk = blocks.find((b) => b.kind === "status" && !b.userLocked);
  if (statusBlk) {
    patches.push({
      op: "update_block",
      blockId: statusBlk.id,
      patch: {
        statusSpec: {
          summary: `第 ${turnNum + 1} 帧 · 已响应输入事件`,
          items: [
            { label: "画布模式", value: wantsCodeSlot ? "局部微组件交互" : "自由坐标演进", badge: "accent" },
            { label: "累计帧数", value: `${turnNum + 1} 帧`, badge: "info" },
            { label: "最近触发", value: "用户输入", badge: "ok" },
          ],
        },
      },
    });
  }

  const analysisId = "blk_director_analysis";
  const existingAnalysis =
    blocks.find((b) => b.id === analysisId) ||
    blocks.find((b) => !b.userLocked && b.kind === "content" && b.id !== "blk_practice_room");
  let markdownBody;
  if (hasPracticeRoom && activeQ) {
    markdownBody = buildPracticeBreakdownMarkdown(activeQ, lastAttempt, eventText);
  } else {
    markdownBody = `### 第 ${turnNum} 轮演进归纳\n\n针对你的输出：**“${eventText.slice(0, 120)}”**\n\n- 已将核心判断增量写回共享底池 \`notes\` 表\n- 保留所有你手动框选、移动与缩放过的区块坐标`;
  }

  if (existingAnalysis) {
    if (!existingAnalysis.userLocked) {
      patches.push({
        op: "update_block",
        blockId: existingAnalysis.id,
        patch: {
          title: hasPracticeRoom && activeQ ? `伴随解析 · ${activeQ.id}` : `动态演进分析（第 ${turnNum} 轮）`,
          contentSpec: { markdown: markdownBody },
        },
      });
    }
  } else {
    patches.push({
      op: "add_block",
      block: {
        id: analysisId,
        title: hasPracticeRoom && activeQ ? `伴随解析 · ${activeQ.id}` : `动态演进分析（第 ${turnNum} 轮）`,
        kind: "content",
        rect: hasPracticeRoom ? { x: 734, y: 64, w: 380, h: 260, z: maxZ + 1 } : findFreeSpot(blocks, 400, 220),
        contentSpec: { markdown: markdownBody },
      },
    });
  }

  if (wantsCodeSlot && !blocks.some((b) => b.id === "blk_dynamic_codeslot" && b.userLocked)) {
    patches.push({
      op: "add_block",
      block: {
        id: "blk_dynamic_codeslot",
        rect: hasPracticeRoom ? { x: 734, y: 344, w: 380, h: 220, z: maxZ + 2 } : findFreeSpot(blocks, 340, 230),
        ...(hasPracticeRoom
          ? makeStatsCodeSlot(`实时做题统计 (${sessionStats.correct}/${sessionStats.answered})`, sessionStats)
          : makeSliderCodeSlot()),
      },
    });
  }

  const inputBlk = blocks.find((b) => b.kind === "input_slot" && !b.userLocked);
  if (inputBlk) {
    const nextType = turnNum % 3 === 1 ? "choice" : turnNum % 3 === 2 ? "rating" : "text";
    patches.push({
      op: "update_block",
      blockId: inputBlk.id,
      patch: {
        title: `下一轮动态输入槽 (${nextType})`,
        inputSlotSpec:
          nextType === "choice"
            ? {
                slotId: `slot_turn_${turnNum + 1}`,
                inputType: "choice",
                prompt: "基于上一轮归纳，请选择你希望画布下一步聚焦的分支：",
                options: ["继续深挖风险点", "生成局部交互可视化 (code_slot)", "收敛为可固化结论"],
                submitLabel: "推进下一帧",
              }
            : nextType === "rating"
              ? {
                  slotId: `slot_turn_${turnNum + 1}`,
                  inputType: "rating",
                  prompt: "请对当前分析方向的可信度打分（1-5）：",
                  min: 1,
                  max: 5,
                  submitLabel: "提交评分",
                }
              : {
                  slotId: `slot_turn_${turnNum + 1}`,
                  inputType: "text",
                  prompt: "补充新约束，或在画布空白处用鼠标拉框指定新区域位置和大小：",
                  placeholder: "输入内容...",
                  submitLabel: "提交",
                },
      },
    });
  }

  return {
    turnSummary: triggerEvent?.kind === "signal" ? `响应信号 ${triggerEvent.topic}` : `响应第 ${turnNum} 轮输入`,
    poolWrites: [
      {
        table: "notes",
        record: {
          missionId: mission.id,
          turn: turnNum,
          inputSnippet: eventText.slice(0, 100),
          activeQuestionId: activeQ?.id || null,
        },
      },
    ],
    emitSignals: [{ topic: "local:directorUpdated", payload: { turn: turnNum + 1 } }],
    patches,
  };
}

export async function runDirectorTurn({
  mission,
  currentFrame,
  pool,
  worldManifest,
  triggerEvent,
  lastRejectedReasons,
  llmConfig,
  forceHostileTest = false,
}) {
  if (forceHostileTest || llmConfig?.mode === "mock") {
    return runMockDirector({ mission, currentFrame, pool, worldManifest, triggerEvent, forceHostileTest });
  }

  const baseUrl = llmConfig?.baseUrl || process.env.OPENAI_BASE_URL || "";
  const apiKey = llmConfig?.apiKey || process.env.OPENAI_API_KEY || "";
  const model = llmConfig?.model || process.env.OPENAI_MODEL || "";

  if (!apiKey && !llmConfig?.mode) {
    return runMockDirector({ mission, currentFrame, pool, worldManifest, triggerEvent, forceHostileTest: false });
  }

  const userContent = buildUserContextPayload({
    mission,
    currentFrame,
    pool,
    worldManifest,
    triggerEvent,
    lastRejectedReasons,
  });

  return callOpenAiCompatible({
    baseUrl,
    apiKey,
    model,
    messages: [
      { role: "system", content: DIRECTOR_SYSTEM_PROMPT },
      { role: "user", content: userContent },
    ],
  });
}

/* ---------------- Per-Window Multi-Turn AI Refinement ---------------- */

const BLOCK_REFINE_SYSTEM_PROMPT = `你是 Malleable Fractal Workbench 的「单窗口多轮迭代工程师（Window Refinement Copilot）」。
用户正在针对画布上的**某一个具体窗口（targetBlock）**与你进行多轮连续对话，逐步打磨其功能、交互、数据联动或视觉样式。

你必须遵守以下规则：
1. 只能输出合法 JSON，不要输出额外解释文字或 Markdown 围栏。
2. **上下文连续与增量迭代**：你会收到该窗口当前的完整定义（包括 \`codeSlot.html\` / \`css\` / \`js\` 或 \`contentSpec\` / \`statusSpec\` / \`inputSlotSpec\`）以及完整历史对话消息（\`messages\`）。请基于**当前已有代码/内容**做精确增量修改，绝不要无故丢弃前几轮已经确认实现的功能。
3. **讨论/澄清优先不乱改**：如果用户是在提问（如“为什么显示 0？”、“怎么优化更好？”）、讨论方案，或需求过于模糊无法直接动手，请将 \`patch\` 设为 \`null\`、\`needsClarification\` 设为 \`true\`，并在 \`reply\` 中用 1–4 句简洁中文直接回答或追问澄清。
4. **共享底池与信号规范**：
   - \`code_slot\` 内读写共享数据优先使用 \`window.wb.pool.query(table, filter, options)\` 与 \`window.wb.pool.upsert(table, record, options)\`；
   - 确定性控制优先使用 \`window.wb.signal.emit(topic, payload)\` 与 \`window.wb.signal.subscribe(topic, cb)\`；
   - 严禁硬编码假数据，严禁尝试直接操作父页面 DOM。
5. **纯白无缝一体化美术准则**：
   - \`code_slot\` 根背景保持 \`transparent\`，严禁套娃外框卡片、重阴影、大黑块或刺眼霓虹色；
   - 复用宿主变量 \`var(--wb-text-primary)\`、\`var(--wb-text-muted)\`、\`var(--wb-bg-elevated)\`、\`var(--wb-border)\`、\`var(--wb-accent)\`、\`var(--wb-accent-soft)\`、\`var(--wb-ok)\`、\`var(--wb-warn)\`、\`var(--wb-danger)\`、\`var(--wb-radius-sm)\`、\`var(--wb-font-sans)\`、\`var(--wb-font-mono)\`；
   - 确保响应式流式排版，零横向滚动条、零嵌套双滚动条。
6. **尊重用户空间与锁边界**：不要输出 \`rect\` / \`id\` / \`userLocked\` / \`collapsed\`；如提供了 \`runtimeError\`，请优先定位并修复该运行时错误。
7. 当需要升级结构（如把 \`content\` 改为交互式 \`code_slot\`）时，允许返回目标 \`kind\` 及对应规格对象；否则保持原 \`kind\`。

严格输出 JSON Schema：
{
  "reply": "简洁中文回复：说明本轮具体改了什么，或回答/追问用户",
  "needsClarification": false,
  "patch": null | {
    "title": "窗口标题（不变可省略或保持原样）",
    "kind": "content | status | input_slot | code_slot",
    "contentSpec": { "markdown": "..." },
    "statusSpec": { "summary": "...", "items": [{ "label": "...", "value": "...", "badge": "info" }] },
    "inputSlotSpec": { "slotId": "...", "inputType": "text | choice | rating", "prompt": "...", "placeholder": "...", "options": ["..."], "submitLabel": "..." },
    "codeSlot": { "html": "...", "css": "...", "js": "...", "captures": ["pointer"] }
  },
  "poolWrites": []
}`;

function runMockBlockRefinement({ targetBlock, conversationHistory = [], userMessage = "", runtimeError = "" }) {
  const msg = String(userMessage || "").trim();
  const round = Math.floor(conversationHistory.length / 2) + 1;

  const isQuestionOnly =
    (/[?？]|为什么|怎么|如何|建议|思路|能不能|可以吗|吗$/.test(msg) &&
      !/(改成|改为|添加|加上|加个|增加|新增|删掉|删除|移除|修复|修好|放大|调大|缩小|调小|换成|设为|更新|补充|追加|fix|bug)/i.test(msg));

  if (isQuestionOnly && !runtimeError) {
    return {
      reply: `关于「${targetBlock.title}」（当前类型 \`${targetBlock.kind}\`，已迭代 ${round - 1} 轮）：你可以直接告诉我具体想改哪一块——例如“把标题改成 XXX”、“加一个重置/计数按钮”、“字号大一点”、“切换为更醒目的绿色/橙色配色”，或“修复刚才的报错”，我会在保留现有功能的基础上增量更新，且每轮都支持 ⏪ 撤销。`,
      needsClarification: true,
      patch: null,
      poolWrites: [],
    };
  }

  const next = structuredClone(targetBlock);
  const changes = [];

  // Title update
  const titleMatch = msg.match(/(?:标题|名称|名字)(?:改成|改为|换成|叫)\s*[“"「『]?([^”"」』，。！？\n]{1,32})/);
  if (titleMatch && titleMatch[1].trim()) {
    next.title = titleMatch[1].trim();
    changes.push(`标题更新为「${next.title}」`);
  }

  // Upgrade content -> code_slot when user explicitly requests interactive UI/button/chart
  const wantsInteractiveSlot =
    next.kind === "content" && /按钮|交互|图表|滑块|计数器|小工具|code_slot|widget/i.test(msg);
  if (wantsInteractiveSlot) {
    const prevText = next.contentSpec?.markdown || next.title;
    next.kind = "code_slot";
    next.codeSlot = {
      html: `<div class="rf-root">\n  <div class="rf-note">${prevText.replace(/</g, "&lt;").slice(0, 220)}</div>\n  <div class="rf-actions">\n    <button id="rfBtnCount" type="button">记录一次 (+1)</button>\n    <span id="rfCount" class="rf-pill">0</span>\n  </div>\n</div>`,
      css: `.rf-root{display:flex;flex-direction:column;gap:8px;font-size:12.5px;color:var(--wb-text-primary);}\n.rf-note{line-height:1.55;}\n.rf-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}\n.rf-actions button{background:var(--wb-bg-elevated);color:var(--wb-text-primary);border:1px solid var(--wb-border);border-radius:var(--wb-radius-sm);padding:5px 10px;cursor:pointer;font-size:12px;}\n.rf-actions button:hover{border-color:var(--wb-accent);color:var(--wb-accent);}\n.rf-pill{font-family:var(--wb-font-mono);font-size:11.5px;color:var(--wb-accent);background:var(--wb-accent-soft);padding:2px 8px;border-radius:999px;}`,
      js: `(function(){var c=0,btn=document.getElementById('rfBtnCount'),out=document.getElementById('rfCount');if(btn&&out){btn.addEventListener('click',function(){c+=1;out.textContent=String(c);});}})();`,
      captures: ["pointer"],
    };
    delete next.contentSpec;
    changes.push("升级为可交互 code_slot 并添加计数按钮");
  }

  if (next.kind === "code_slot") {
    const cs = next.codeSlot || { html: "", css: "", js: "", captures: ["pointer"] };
    let html = String(cs.html || "");
    let css = String(cs.css || "");
    let js = String(cs.js || "");

    // Color / theme tweaks
    let colorHex = "";
    if (/绿|green/i.test(msg)) colorHex = "#16a34a";
    else if (/橙|黄|amber|orange/i.test(msg)) colorHex = "#d97706";
    else if (/紫|purple|indigo/i.test(msg)) colorHex = "#6366f1";
    else if (/红|red/i.test(msg)) colorHex = "#dc2626";
    else if (/蓝|blue/i.test(msg)) colorHex = "#2563eb";
    if (colorHex) {
      css += `\n/* refine round ${round}: color */\n:root { --wb-accent: ${colorHex}; }\nbutton { border-color: ${colorHex}; color: ${colorHex}; }`;
      changes.push(`主强调色调整为 ${colorHex}`);
    }

    // Font size tweaks
    if (/字号.*大|大一点|更大|放大/.test(msg)) {
      css += `\n/* refine round ${round}: larger font */\nbody { font-size: 15px; line-height: 1.65; }`;
      changes.push("放大基础字号与行高");
    } else if (/字号.*小|小一点|紧凑/.test(msg)) {
      css += `\n/* refine round ${round}: compact */\nbody { font-size: 12px; line-height: 1.45; }`;
      changes.push("调小字号并收紧排版");
    }

    // Add interactive button / counter / reset / note
    if (/按钮|清空|重置|计数|刷新|复制|导出|加个|增加|添加/.test(msg) && !wantsInteractiveSlot) {
      const btnLabelMatch = msg.match(/(?:按钮|叫|显示)[：: ]*[“"「『]?([^”"」』，。！？\n]{1,14})/);
      const btnLabel = btnLabelMatch ? btnLabelMatch[1].trim() : /重置|清空/.test(msg) ? "重置状态" : /刷新/.test(msg) ? "立即刷新" : "执行动作";
      const safeBtnHtml = btnLabel.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const btnId = `rf_btn_${round}`;
      html += `\n<div class="rf-extra-row" style="margin-top:8px;display:flex;align-items:center;gap:8px;flex-wrap:wrap;"><button id="${btnId}" type="button" style="background:var(--wb-bg-elevated);border:1px solid var(--wb-border);border-radius:6px;padding:4px 10px;cursor:pointer;font-size:12px;">${safeBtnHtml}</button><span id="${btnId}_tip" style="font-size:11px;color:var(--wb-text-muted);">第 ${round} 轮新增</span></div>`;
      js += `\n(function(){var b=document.getElementById('${btnId}'),t=document.getElementById('${btnId}_tip');if(!b)return;var n=0;b.addEventListener('click',function(){n+=1;if(t)t.textContent='已触发 ×'+n;if(window.wb&&window.wb.signal&&window.wb.signal.emit){window.wb.signal.emit('local:windowRefinedAction',{button:${JSON.stringify(btnLabel)},count:n});}});})();`;
      changes.push(`新增按钮「${btnLabel}」`);
    }

    // Runtime error repair
    if (runtimeError || /修复|报错|bug|出错|没反应/i.test(msg)) {
      js = `try {\n${js}\n} catch (_rfErr) { console.warn('recovered:', _rfErr); }`;
      html += `\n<div style="margin-top:6px;font-size:11px;color:var(--wb-ok);">✓ 已加入异常保护并尝试修复${runtimeError ? "（" + runtimeError.slice(0, 60).replace(/</g, "&lt;") + "）" : ""}</div>`;
      changes.push("加入异常保护并修复脚本错误");
    }

    if (changes.length === 0) {
      html += `\n<div style="margin-top:8px;padding-top:6px;border-top:1px solid var(--wb-border);font-size:11.5px;color:var(--wb-text-muted);">已应用第 ${round} 轮微调：${msg.slice(0, 80).replace(/</g, "&lt;")}</div>`;
      changes.push(`记录并应用微调要求（第 ${round} 轮）`);
    }

    next.codeSlot = { ...cs, html, css, js };
  } else if (next.kind === "content") {
    const prevMd = String(next.contentSpec?.markdown || "");
    const nextMd = `${prevMd}\n\n---\n**第 ${round} 轮补充**：${msg}`;
    next.contentSpec = { ...(next.contentSpec || {}), markdown: nextMd };
    changes.push("在保留原内容基础上追加本轮补充");
  } else if (next.kind === "status") {
    const prevItems = Array.isArray(next.statusSpec?.items) ? [...next.statusSpec.items] : [];
    prevItems.push({ label: `迭代 #${round}`, value: msg.slice(0, 24), badge: "accent" });
    next.statusSpec = {
      summary: `${next.statusSpec?.summary || "状态总览"} · 已按第 ${round} 轮要求更新`,
      items: prevItems.slice(-6),
    };
    changes.push("更新状态摘要并追加指标项");
  } else if (next.kind === "input_slot") {
    next.inputSlotSpec = {
      ...(next.inputSlotSpec || {}),
      prompt: `${next.inputSlotSpec?.prompt || "请输入"}\n（补充要求：${msg.slice(0, 60)}）`,
    };
    changes.push("补充输入槽提示语");
  }

  const patch = {
    title: next.title,
    kind: next.kind,
    ...(next.contentSpec ? { contentSpec: next.contentSpec } : {}),
    ...(next.statusSpec ? { statusSpec: next.statusSpec } : {}),
    ...(next.inputSlotSpec ? { inputSlotSpec: next.inputSlotSpec } : {}),
    ...(next.codeSlot ? { codeSlot: next.codeSlot } : {}),
  };

  return {
    reply: `已完成第 ${round} 轮增量修改：${changes.join("；")}。如仍需调整，请继续在下方说明，或随时点 ⏪ 撤销回上一轮。`,
    needsClarification: false,
    patch,
    poolWrites: [],
  };
}

export async function runBlockRefinementTurn({
  mission,
  currentFrame,
  targetBlock,
  conversationHistory = [],
  userMessage = "",
  runtimeError = "",
  pool = {},
  scopedPool = {},
  worldManifest = null,
  llmConfig = null,
}) {
  if (!llmConfig || llmConfig.mode === "mock") {
    return runMockBlockRefinement({ targetBlock, conversationHistory, userMessage, runtimeError });
  }

  const baseUrl = llmConfig?.baseUrl || process.env.OPENAI_BASE_URL || "";
  const apiKey = llmConfig?.apiKey || process.env.OPENAI_API_KEY || "";
  const model = llmConfig?.model || process.env.OPENAI_MODEL || "";

  if (!apiKey) {
    return runMockBlockRefinement({ targetBlock, conversationHistory, userMessage, runtimeError });
  }

  const poolSummary = {};
  for (const [tbl, val] of Object.entries(pool || {})) {
    if (Array.isArray(val)) poolSummary[tbl] = val.slice(-5);
    else if (val && typeof val === "object") poolSummary[tbl] = val;
  }
  const scopedSummary = {};
  for (const [tbl, val] of Object.entries(scopedPool || {})) {
    if (Array.isArray(val)) scopedSummary[tbl] = val.slice(-5);
    else if (val && typeof val === "object") scopedSummary[tbl] = val;
  }

  const contextMsg = JSON.stringify(
    {
      missionName: mission?.name,
      missionGoal: mission?.missionContract?.goalPrompt,
      frameId: currentFrame?.frameId,
      worldManifest: worldManifest || null,
      poolSummary,
      scopedPoolSummary: scopedSummary,
      targetBlock: {
        id: targetBlock.id,
        title: targetBlock.title,
        kind: targetBlock.kind,
        rect: targetBlock.rect,
        companionIntent: targetBlock.companionIntent || "",
        ...(targetBlock.contentSpec ? { contentSpec: targetBlock.contentSpec } : {}),
        ...(targetBlock.statusSpec ? { statusSpec: targetBlock.statusSpec } : {}),
        ...(targetBlock.inputSlotSpec ? { inputSlotSpec: targetBlock.inputSlotSpec } : {}),
        ...(targetBlock.codeSlot ? { codeSlot: targetBlock.codeSlot } : {}),
      },
      ...(runtimeError ? { runtimeError } : {}),
    },
    null,
    2
  );

  const historyMessages = (Array.isArray(conversationHistory) ? conversationHistory : [])
    .slice(-14)
    .map((m) => ({
      role: m.role === "assistant" ? "assistant" : "user",
      content: String(m.content || ""),
    }));

  const finalUserText = runtimeError
    ? `${userMessage}\n\n[运行时报错堆栈]\n${runtimeError}`
    : String(userMessage || "");

  const parsed = await callOpenAiCompatible({
    baseUrl,
    apiKey,
    model,
    messages: [
      { role: "system", content: BLOCK_REFINE_SYSTEM_PROMPT },
      { role: "user", content: `当前窗口与环境快照：\n${contextMsg}` },
      ...historyMessages,
      { role: "user", content: finalUserText },
    ],
  });

  return {
    reply:
      typeof parsed?.reply === "string" && parsed.reply.trim()
        ? parsed.reply.trim()
        : parsed?.patch
          ? "已根据你的反馈完成本轮迭代。"
          : "请补充更具体的调整方向。",
    needsClarification: Boolean(parsed?.needsClarification || !parsed?.patch),
    patch: parsed?.patch && typeof parsed.patch === "object" ? parsed.patch : null,
    poolWrites: Array.isArray(parsed?.poolWrites) ? parsed.poolWrites : [],
  };
}
