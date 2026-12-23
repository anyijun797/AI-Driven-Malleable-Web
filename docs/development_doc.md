# Malleable Fractal Workbench 工程开发文档

> **文档版本**：v1.4（Engineering Implementation Spec）  
> **关联架构文档**：[architecture_design.md](./architecture_design.md)（v1.3）  
> **目标**：将“本地优先、去中心化递归 `Space`、词法作用域底池、多宿主独立内核、外部网页分层导入、无损临时改线、静默层、业务态 AI、全链路非破坏性热开发、交互任务型画布、共享状态驱动与三层跨窗口边界”转化为可直接开工的 Monorepo 工程规范、数据库 DDL、通信协议与验收测试矩阵。  
> **v1.1 升级要点**：新增应用内业务 AI 支持（可选网关 `wb.ai` + 允许外部调用 + 动态编排 + 防雪崩熔断）、无缝热开发引擎（局部准模态 + 双缓冲影子构建 + 主进程任务不断流）、全链路非破坏性编辑（血缘副本 + 依赖图谱 + 破坏前影响面提醒闸门）。  
> **v1.2 升级要点**：新增交互任务型画布引擎（`reactive-canvas`）、结构化 `ScenePatch` 演进与局部 `code_slot` 兜底、宿主级用户绝对编排话语权守卫（`SovereignPatchGuard`）、场景帧时间轴/一键提取固化、多源 `ReactiveEvent` 防打扰联动及 `E2E-11`～`E2E-13` 验收矩阵。  
> **v1.3 升级要点**：落地类 Kubernetes + `etcd` 共享状态驱动（`pool.practice_timer`、`WorldManifest` 实时自省与 `POST /api/signal/emit` 0 Token 确定性直达）；确立 `SovereignPatchGuard` 与 `DemoStore` 对 L1 / L2 / L3 三层跨窗口操控与 🔒 锁边界的物理校验状态机（L2 锁下无损外挂与 `ownerBlockId` 级联自动摘除、L3 锁下 HTTP `423` 物理阻断与 `blockSnapshots` 快照回滚）；新增 `POST /api/negotiate` 与 `POST /api/negotiate/commit` 框内轻量预协商接口；制定默认无缝融合同一界面的 CSS 状态类与增量调和契约，补充 `E2E-14`～`E2E-17` 验收矩阵。  
> **v1.4 升级要点**：将内核与 UI 彻底解耦为独立 `Local Kernel Daemon` 与多宿主 `HostAdapter` 分层（首选 Electron `WebContentsView` / Tauri Multi-Webview）；新增去中心化递归 `Space` 树与 `ScopedPool` 词法作用域底池 DDL（`spaces`、`scoped_pool_entries`、`space_recipes`）及解析器契约；补充外部网页 Hybrid Import Pipeline 接口（`POST /api/spaces/import-url`）与 `demo/reactive-canvas` 去硬编码迁移清单；沉淀空间微交互（`set_rects`、`fusedGroups`、`silentBlockIds`、60fps Canvas 流光）契约；新增以未修改 `<path-to-english-test>/app` 为靶标的 `E2E-18`～`E2E-21` 验收矩阵。

---

## 1. 项目定位与核心技术选型（Tech Stack & Rationale）

### 1.1 MVP 推荐工程技术栈

| 分层 | 推荐技术栈 | 选型理由与可替换说明 |
| :--- | :--- | :--- |
| **桌面宿主壳** | **Electron 33+（主进程 Node.js + 隔离渲染器）** | 对 `webview` / 沙箱 `iframe`、`before-input-event` 全局逃生舱热键、原生子进程管理与多窗口路由支持最成熟；协议抽象干净，后续可平滑演进至 Tauri v2。 |
| **宿主前端框架** | **React 19 + TypeScript + Vite** | 生态完善，适合构建混合布局外壳、多模态锻造蒙层与版本时间轴工具。 |
| **混合布局底座** | **Dockview（平铺/标签/浮动组）+ 自研 Canvas 面板** | Dockview 原生支持序列化切分树、拖拽停靠与 Pop-out 悬浮窗；局部自由画布通过轻量 SVG/HTML 变换层实现。 |
| **本地互通底池** | **SQLite (`better-sqlite3` + FTS5) + `chokidar`** | 单文件零运维、支持 WAL 并发读写；FTS5 提供毫秒级静默层索引检索；`chokidar` 监听本地授权文件卷实时同步。 |
| **外部能力生态** | **`@modelcontextprotocol/sdk`（官方 MCP Client）** | 零成本吸纳社区现成 MCP Servers（GitHub、Notion、本地工具、数据库等），挂载为底池外部毛细血管。 |
| **AI 模型适配层** | **模型无关 LLM Adapter（支持多模态 Vision + JSON Schema）** | 统一封装 Anthropic / Gemini / OpenAI / 本地 Ollama 接口，支持草图截图视觉输入与结构化输出校验。 |
| **本地后端运行器** | **Python 3.11+ / Node.js / 系统 Shell 受控子进程** | 通过标准环境变量与 `stdin`/`stdout` JSON-Lines 协议运行固化脚本，不绑死重型后端框架。 |

### 1.2 融合开源生态调研与演进的关键工程决策

结合对 GitHub `json-render`、`A2UI`、`OpenUI`、`MCP-UI`、`tldraw/make-real` 及 `rzxx/malleable` 的调研结果与架构演进需求，本开发方案从立项起直接内嵌以下 9 项关键设计：

1. **双轨 Surface + 一键弹出（Eject）**：简单表单/列表/图表走 **Track 1（快速原语轨）** 1 秒流式渲染且风格一致；复杂视窗（滚轮逐帧、Canvas/WebGL、自定义手势）走 **Track 2（自由代码轨）**；任何 Track 1 表面支持一键 `Eject` 转为 Track 2 源码继续深度改造。
2. **MCP 作为底池外部卷**：通过本地 `mcp.json` 挂载外部 MCP Server，将其 Tools/Resources 自动注册进 `WorldManifest`，经由宿主权限校验后通过 `wb.mcp` 暴露给任意 Surface 调用。
3. **锻造态多模态直指式输入**：锻造蒙层内置极简画笔、区域箭头连线与剪贴板贴图能力，支持“框选 + 草图 + 贴图 + 一句话”共同输入给多模态模型。
4. **宿主统一视觉令牌（Design Tokens）**：宿主向每个 Surface 注入标准 CSS 变量表，防止“第 30 天”几十个自定义窗口长成风格割裂的缝合怪。
5. **GitHub URL 直连嫁接**：支持在锻造框粘贴任意 GitHub 开源工具链接，自动蒸馏意图并结合本机底池现场嫁接生长，直接破解社区冷启动难题。
6. **业务态 AI 自由接入与动态编排（v1.1）**：除造物 AI 外，支持用户在应用内接入业务态推理（如多角色商业企划评判），提供零密钥网关 `wb.ai` 的同时**放行外部 AI 调用**，编排拓扑与角色规则支持用户动态调整，并内建信号防雪崩与 `runId` 防脏写机制。
7. **无缝双缓冲热开发（v1.1）**：抛弃全局锁屏开发模式，通过局部准模态触发、后台双缓冲影子容器试跑、`wb.viewState` 瞬态接力与主进程任务不断流，实现“边正常使用、边热改应用”。
8. **全链路非破坏性编辑（v1.1）**：底层文件与底池结构默认**副本优先 + 血缘追踪**；若用户显式要求执行破坏性改动，强制经由依赖图谱扫描并列出受波及功能清单，提醒后再由用户拍板。
9. **交互任务型画布与用户绝对编排话语权（v1.2）**：任意工作区或划定表面可切换为“AI 导演驱动的交互任务型画布”，采用结构化 `ScenePatch` 增量重排为主、局部 `code_slot` 自由代码兜底；通过 `SovereignPatchGuard` 物理拦截锁定区篡改并继承用户空间覆盖，同时打通 `SignalBus` 与输入槽多源事件触发。
10. **去中心化递归 `Space`、词法作用域底池与外部网页分层导入（v1.4）**：取消硬编码特权主应用，把底池与常驻双速宿主 Agent 抽离为独立 `Local Kernel Daemon`；跨页面底池共享严格按 `parentSpaceId` 词法作用域解析（同父共享父池、子级私有视图态、独立根物理隔离）；支持经 Hybrid Import Pipeline 分级无损包裹外部网页（克制拆出 2–4 核心窗、次要沉入呼吸胶囊），优先以未修改的 `<path-to-english-test>/app` 作为外部输入验证靶标。

---

## 2. 代码仓库结构与本地落盘目录规范

### 2.1 Monorepo 源码目录结构

```text
malleable-workbench/
├── package.json
├── pnpm-workspace.yaml
├── apps/
│   └── desktop/                      # Electron 主进程、Preload、宿主壳 UI
│       ├── src/main/                 # 窗口管理、before-input-event 仲裁、IPC 注册
│       ├── src/preload/              # 安全隔离注入 window.wb 桥接对象
│       └── src/renderer/             # 混合布局壳、面包屑、锻造画笔蒙层、命令板
├── packages/
│   ├── shared-types/                 # Workspace / Surface / Seed / IPC 全量 TS 类型
│   ├── wb-sdk/                       # 注入给 Surface 的 window.wb 运行时客户端与类型声明
│   ├── primitives/                   # Track 1 快速原语组件库与 Eject 源码生成器
│   ├── pool-core/                    # SQLite 底池、ScopedPool 解析器、chokidar 文件索引、WorldManifest 压缩器
│   ├── kernel-daemon/                # 独立本地内核守护进程 (HTTP/WS 服务、常驻双速宿主 Agent、配方调度)
│   ├── space-runtime/                # 去中心化递归 Space 树、导航栈与词法作用域上下文管理
│   ├── web-importer/                 # 外部网页 Hybrid Import Pipeline (DOM+A11y 采集、L1/L2/L3 判定与合成)
│   ├── mcp-bridge/                   # MCP Client 生命周期管理与权限代理
│   ├── worker-runner/                # Python/Node/Shell 后端子进程调度与安全护栏
│   ├── silent-layer/                 # 临时改线补丁挂接器、FTS5 检索与冷存仓库
│   ├── forge-engine/                 # 多模态上下文装配、LLM 编排、异常自愈与快照固化
│   ├── reactive-canvas/              # 交互任务型画布内核：SceneGraph、ScenePatch、SovereignGuard 与多源触发器
│   └── seed-engine/                  # Seed 脱敏采种器与 GitHub Repo 灵感蒸馏嫁接器
└── tests/
    └── e2e/                          # Playwright + Electron 端到端测试套件
```

### 2.2 用户本机数据落盘结构（`~/.malleable-workbench/`）

所有用户状态、生成代码与静默资产均明文落盘在本地，天然兼容 Git 备份与单节点恢复：

```text
~/.malleable-workbench/
├── config.json                       # LLM 配置、全局热键、主题偏好
├── mcp.json                          # 挂载的外部 MCP Server 声明文件
├── theme-tokens.css                  # 宿主统一注入的 CSS 视觉变量表
├── pool/
│   ├── pool.db                       # 核心 SQLite 数据库 (含 WAL)
│   ├── blobs/                        # 临时提取的缓存帧/索引缩略图
│   ├── derived/                      # 原始文件加工副本与血缘产出区 (默认只读原件)
│   └── snapshots/                    # 破坏性底池操作前的自动恢复点快照
├── workspaces/
│   └── ws_<id>.json                  # 工作区布局树、模板标识与入口 Schema（演进兼容）
├── spaces/
│   └── sp_<id>.json                  # 递归 Space 节点定义、拼接组、呼吸胶囊列表与外部导入来源
├── recipes/
│   └── rcp_<id>.json                 # 外部网页 URL 自动唤醒与 SpaceRecipe 空间配方
├── surfaces/
│   └── sf_<id>/
│       ├── manifest.json             # Intent Spec、权限策略、信号声明、activeVersion
│       └── versions/
│           └── v_<hash>/
│               ├── frontend/         # 固化前端产物 (index.html / main.js / style.css)
│               └── backend/          # 固化后端脚本 (actions/*.py 等)
├── silent-layer/
│   └── cap_<id>/
│       ├── meta.json                 # 摘要、目标提示、权限声明、唤醒统计
│       ├── architecture.md           # 简明架构实现文档 (供后续 AI 派生适配)
│       └── bundle/                   # 冷存的临时工具代码或拦截补丁脚本
├── scenes/                           # 交互任务型画布场景帧归档与局部 code_slot 产物
└── assets/                           # 用户拖入锻造框的参考图、草图与种子素材
```

---

## 3. 数据库 Schema 与本地互通底池实现（`pool-core` & `mcp-bridge`）

### 3.1 核心 SQLite DDL

```sql
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

-- 1. 挂载的本地文件卷
CREATE TABLE IF NOT EXISTS pool_volumes (
  id TEXT PRIMARY KEY,
  root_path TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- 2. 实时同步的文件索引（含血缘副本字段）
CREATE TABLE IF NOT EXISTS pool_files (
  id TEXT PRIMARY KEY,
  volume_id TEXT NOT NULL REFERENCES pool_volumes(id) ON DELETE CASCADE,
  rel_path TEXT NOT NULL,
  abs_path TEXT NOT NULL,
  ext TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  mtime_ms INTEGER NOT NULL,
  origin_file_id TEXT,                -- 若为加工副本，指向原文件 ID
  is_derived INTEGER NOT NULL DEFAULT 0,
  meta_json TEXT DEFAULT '{}',
  UNIQUE(volume_id, rel_path)
);
CREATE INDEX IF NOT EXISTS idx_pool_files_ext ON pool_files(ext);
CREATE INDEX IF NOT EXISTS idx_pool_files_origin ON pool_files(origin_file_id);

-- 3. 通用 KV 与结构化记录元信息（用户数据表由 pool-core 动态维护）
CREATE TABLE IF NOT EXISTS kv_store (
  namespace TEXT NOT NULL,
  key TEXT NOT NULL,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (namespace, key)
);

CREATE TABLE IF NOT EXISTS user_tables_meta (
  table_name TEXT PRIMARY KEY,
  columns_json TEXT NOT NULL,         -- { colName: typeDesc }
  description TEXT DEFAULT '',
  updated_at TEXT NOT NULL
);

-- 4. 工作区与分形关系索引
CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('instance', 'template')),
  canvas_mode TEXT NOT NULL DEFAULT 'forge' CHECK(canvas_mode IN ('forge', 'reactive')),
  layout_mode TEXT NOT NULL CHECK(layout_mode IN ('tiling', 'canvas', 'hybrid')),
  parent_workspace_id TEXT,
  parent_surface_id TEXT,
  manifest_path TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 5. Surface 元数据与版本索引
CREATE TABLE IF NOT EXISTS surfaces (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  surface_mode TEXT NOT NULL DEFAULT 'forge' CHECK(surface_mode IN ('forge', 'reactive')),
  track TEXT NOT NULL CHECK(track IN ('primitives', 'code')),
  lifecycle TEXT NOT NULL CHECK(lifecycle IN ('pinned', 'ephemeral', 'dormant')),
  active_version TEXT NOT NULL,
  manifest_path TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 6. 静默层能力表 + FTS5 全文检索虚拟表
CREATE TABLE IF NOT EXISTS dormant_capabilities (
  id TEXT PRIMARY KEY,
  mode TEXT NOT NULL CHECK(mode IN ('ephemeral-tool', 'rewire-patch')),
  summary TEXT NOT NULL,
  keywords TEXT DEFAULT '',
  target_surface_hint TEXT DEFAULT '',
  target_signals_json TEXT DEFAULT '[]',
  bundle_dir TEXT NOT NULL,
  permissions_json TEXT NOT NULL,
  call_count INTEGER NOT NULL DEFAULT 1,
  last_used_at TEXT NOT NULL
);

CREATE VIRTUAL TABLE IF NOT EXISTS dormant_fts USING fts5(
  cap_id UNINDEXED,
  summary,
  keywords,
  target_surface_hint,
  content='dormant_capabilities',
  content_rowid='rowid'
);

-- 7. 安全审计日志
CREATE TABLE IF NOT EXISTS permission_audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  surface_id TEXT NOT NULL,
  action_type TEXT NOT NULL,
  detail_json TEXT NOT NULL,
  allowed INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

-- 8. 底池依赖图谱（用于破坏性变更的爆炸半径扫描）
CREATE TABLE IF NOT EXISTS pool_dependencies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  resource_type TEXT NOT NULL CHECK(resource_type IN ('table', 'column', 'volume', 'file')),
  resource_key TEXT NOT NULL,         -- 如 "deals" / "deals.budget" / "vol_main"
  consumer_type TEXT NOT NULL CHECK(consumer_type IN ('surface', 'workspace', 'dormant')),
  consumer_id TEXT NOT NULL,
  consumer_title TEXT NOT NULL,
  access_mode TEXT NOT NULL CHECK(access_mode IN ('read', 'write', 'read-write')),
  updated_at TEXT NOT NULL,
  UNIQUE(resource_type, resource_key, consumer_type, consumer_id)
);
CREATE INDEX IF NOT EXISTS idx_pool_deps_resource ON pool_dependencies(resource_type, resource_key);

-- 9. 业务态 AI 运行记录（支撑多角色跨轮次复盘、后台不断流与防脏写）
CREATE TABLE IF NOT EXISTS ai_runs (
  run_id TEXT PRIMARY KEY,
  surface_id TEXT NOT NULL,
  role_id TEXT DEFAULT '',
  input_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('running', 'completed', 'aborted', 'discarded_stale', 'failed')),
  token_usage_json TEXT DEFAULT '{}',
  result_json TEXT DEFAULT '{}',
  created_at TEXT NOT NULL,
  finished_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_ai_runs_surface ON ai_runs(surface_id, created_at);

-- 10. 交互任务型画布使命契约
CREATE TABLE IF NOT EXISTS reactive_missions (
  id TEXT PRIMARY KEY,
  target_type TEXT NOT NULL CHECK(target_type IN ('workspace', 'surface')),
  target_id TEXT NOT NULL UNIQUE,
  goal_prompt TEXT NOT NULL,
  preferences_json TEXT DEFAULT '[]',
  signal_triggers_json TEXT DEFAULT '[]',
  max_auto_rounds INTEGER NOT NULL DEFAULT 3,
  active_frame_id TEXT,
  updated_at TEXT NOT NULL
);

-- 11. 交互任务型画布不可变场景帧快照（时间轴回溯与分叉）
CREATE TABLE IF NOT EXISTS scene_snapshots (
  frame_id TEXT PRIMARY KEY,
  mission_id TEXT NOT NULL REFERENCES reactive_missions(id) ON DELETE CASCADE,
  parent_frame_id TEXT,
  trigger_summary TEXT NOT NULL,
  blocks_json TEXT NOT NULL,
  user_overrides_json TEXT DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_scene_snapshots_target ON scene_snapshots(mission_id, created_at);

-- 12. 去中心化递归 Space 节点表（v1.4）
CREATE TABLE IF NOT EXISTS spaces (
  id TEXT PRIMARY KEY,
  parent_space_id TEXT REFERENCES spaces(id) ON DELETE CASCADE,
  root_space_id TEXT NOT NULL,
  title TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('instance', 'template')) DEFAULT 'instance',
  canvas_mode TEXT NOT NULL CHECK(canvas_mode IN ('forge', 'reactive', 'hybrid')) DEFAULT 'hybrid',
  imported_source_json TEXT,
  fused_groups_json TEXT DEFAULT '[]',
  silent_block_ids_json TEXT DEFAULT '[]',
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_spaces_parent ON spaces(parent_space_id);
CREATE INDEX IF NOT EXISTS idx_spaces_root ON spaces(root_space_id);

-- 13. 词法作用域底池键值表（同父共享父池、子级私有视图池、跨根物理隔离）
CREATE TABLE IF NOT EXISTS scoped_pool_entries (
  pool_id TEXT NOT NULL,              -- 如 "sp_root_a:shared" 或 "sp_child_a1:local"
  scope_kind TEXT NOT NULL CHECK(scope_kind IN ('shared', 'local')),
  table_name TEXT NOT NULL,
  record_key TEXT NOT NULL,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (pool_id, table_name, record_key)
);
CREATE INDEX IF NOT EXISTS idx_scoped_pool_lookup ON scoped_pool_entries(pool_id, table_name);

-- 14. 外部网页空间配方表（SpaceRecipe：URL 自动唤醒与复用）
CREATE TABLE IF NOT EXISTS space_recipes (
  recipe_id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  url_patterns_json TEXT NOT NULL,
  default_tier TEXT NOT NULL CHECK(default_tier IN ('L1_doc_split', 'L2_schema_reshape', 'L3_host_app_wrap')),
  auto_wake INTEGER NOT NULL DEFAULT 0,
  recipe_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
```

### 3.2 `WorldManifest` 实时生成与共享状态驱动契约

随着用户定制功能达到 20～50 个，若把全部代码和全量文件列表塞进 LLM 上下文会导致严重超长与退化。`pool-core` 负责按固定 Token 预算（默认上限 3,000 Tokens）动态组装 `WorldManifest`，并在交互画布运行期由 `store.getWorldManifest(mission)` 实时自省输出（随 `GET /api/state` 及 `GET /api/world-manifest` 返回）：

- **文件卷汇总**：仅输出各挂载卷的根路径、总文件数与扩展名 Top 10 分布（不直接灌入全量文件路径清单）。
- **结构化表目录与共享底池（`poolTables`）**：从 `user_tables_meta` 提取表名、列名及近 3 条采样记录的脱敏骨架；在共享底池状态中将核心业务状态（如 `practice_timer`、`practice_context`、`practice_errors`、`workspace_items`、`notes`、`decision_logs`）描述为 `{ kind: "object" | "array", fields?, count?, summary? }`。
- **宿主页/主窗口能力声明（`hostWindows` 与 `sharedSignals`）**：实时列举活跃宿主页/主窗口的 `{ blockId, kind, title, userLocked, version, exposedSignals: Array<{ topic, description, payloadSchema }>, activeOverlayPatchIds }`，与工作区可直达信号列表 `sharedSignals` 一并注入 AI 导演上下文，使 AI 优先复用已暴露信号（L1）而非盲目重写主窗口。
- **当前工作区契约**：仅展开当前活跃 `Workspace` 内 Surface 的 `id`、`title`、`emits`、`subscribes`、`actions` 与 `entryContextSchema`；其余嵌套层只保留工作区名称与 ID 索引。
- **MCP 外部能力摘要**：仅列出已连接 MCP Server 的 `serverId`、工具名与单行说明。

#### 共享底池计时器（`pool.practice_timer`）与 `schemaVersion: 3` 无损迁移

1. **`practice_timer` 唯一事实源结构**：
   ```json
   {
     "elapsedSec": 0,
     "paused": false,
     "resetAt": "2026-12-16T16:32:00.000Z",
     "updatedAt": "2026-12-16T16:32:00.000Z",
     "lastAction": "init"
   }
   ```
   切题方法 `setActivePracticeQuestion(questionId)` 同步将 `practice_timer` 重置为 `{ elapsedSec: 0, paused: false, resetAt: now, updatedAt: now, lastAction: "question_change" }`。
2. **`practice_room` 标准化能力规格（`practiceSpec`）**：
   默认携带 `{ defaultExam: "ALL", version: 1, exposedSignals: ["local:practice.resetTimer", "local:practice.togglePause", "local:practice.nextQuestion", "local:practice.prevQuestion", "local:practice.selectQuestion"], nativeExtensions: [] }`。
3. **`DemoStore.#loadOrInit()` 向后兼容迁移（`schemaVersion < 3`）**：
   读取既有 `state.json` 且 `(parsed.schemaVersion || 1) < 3` 时自动执行无损迁移并落盘：补齐 `parsed.pool.practice_timer`、为所有 `mission` 补齐 `overlayPatches ||= []` 与 `blockSnapshots ||= []`（同时保留既有 `signalTriggers` 补齐逻辑）、为所有帧内 `kind === "practice_room"` 区块补齐默认 `practiceSpec`，并将 `parsed.schemaVersion` 升至 `3`。

#### 确定性信号总线与共享底池 HTTP 契约（0 LLM Token）

| 端点 | 请求参数 | 确定性行为与不变量 | 返回契约 |
| :--- | :--- | :--- | :--- |
| **`GET /api/world-manifest`** | 无 | 实时调用 `store.getWorldManifest()` | `{ worldManifest }` |
| **`POST /api/signal/emit`** | `{ topic, payload?, source? }` | 确定性信号直达总控（**0 LLM Tokens**）：<br>• `local:practice.resetTimer` → 归零并设 `paused: false`, `resetAt: now`, `lastAction: "reset"`<br>• `local:practice.togglePause` → 按 `payload.paused`（布尔）设置或翻转 `!paused`<br>• `local:practice.nextQuestion` → 在过滤题库中定位当前 `activeQuestion.id` 并夹紧前进 `curIdx === -1 ? 0 : Math.min(list.length - 1, curIdx + 1)`（不循环回绕），重置 `practice_timer` 并记录 `local:questionChanged`<br>• `local:practice.prevQuestion` → 夹紧后退 `Math.max(0, curIdx - 1)` 并重置 `practice_timer`<br>• `local:practice.selectQuestion` (`{ questionId }`) → 切换至目标题并重置计时器；未找到返回 `handled: false`<br>• `local:practice.syncTimer` (`{ elapsedSec?, paused? }`) → 同步指定字段 | `{ handled, deterministic: true, llmTokensUsed: 0, topic, pool, state }` |
| **`POST /api/practice/timer`** | `{ action: "tick" \| "reset" \| "pause" \| "resume" \| "set", elapsedSec?, paused?, baseResetAt? }` | **竞态与暂停护栏**：`action === "tick"` 时若 `practice_timer.paused === true` 或 `baseResetAt` 与服务器当前 `resetAt` 不一致，立即忽略该陈旧 `tick` 返回 `{ ignored: true, practice_timer, state }`；否则原子推进计时状态 | `{ ignored?, practice_timer, state }` |
| **`POST /api/pool/query`** | `{ table, filter? }` | 数组表按 `filter` 精确键值过滤；对象表（`practice_timer`、`practice_context`）返回 `[pool[table]]` 与 `value` | `{ table, rows, value? }` |
| **`POST /api/pool/upsert`** | `{ table, record }` | **对象表**执行浅合并 `{ ...pool[tbl], ...record, updatedAt }`（**严禁将对象表覆写为数组**）；**数组表**按 `record.id` 原地合并更新或生成 `id` 追加 | `{ table, row, pool, state }` |

### 3.3 MCP 外部毛细血管挂载机制（`mcp-bridge`）

1. 宿主启动时读取 `~/.malleable-workbench/mcp.json`，通过 `@modelcontextprotocol/sdk` 拉起或连接已声明的本地/远程 MCP Server。
2. 周期同步各 Server 暴露的 `tools` 与 `resources` 至内存目录并注入 `WorldManifest`。
3. 任何 Surface 调用外部 MCP 工具时，必须经过与本地后端相同的权限校验：该 Surface 的 `permissions.mcpTools`（如 `["github:search_repositories"]`）必须已由用户确认放行，否则由宿主拦截并弹出权限追加确认条。

### 3.4 全链路非破坏性编辑与破坏前影响面闸门

系统遵循**“默认非破坏性（Non-Destructive by Default）”**原则，严格保护用户原始文件与跨窗口共享数据：

1. **底层文件血缘副本制**：
   - 挂载进底池的本地原始文件默认处于只读保护态。任何前端按钮或后端脚本触发的转码、裁剪、批量重命名或内容改写，默认写入 `~/.malleable-workbench/pool/derived/`（或用户指定的副本目录），并在 `pool_files` 记录 `origin_file_id -> id` 血缘关系，方便任意视窗随时做原件与副本对照。
2. **底池结构化数据增量演进**：
   - 给共享表补充字段或清洗数据时，优先采用“追加新列 / 创建派生视图 / 新建版本表（如 `plans_v2`）”，绝不静默删改现有字段，保证同屏其他老视窗不崩溃。
3. **显式破坏性操作的影响面扫描与决策闸门**：
   当用户明确要求**覆盖/删除本地原文件、删除或改型底池共享表字段、或清空共享表**时，宿主强制拦截执行并运行 `analyzeBlastRadius(resourceKeys)` 查询 `pool_dependencies`：
   - **列出受波及清单**：精确告知本次破坏将影响到哪些**常驻 Surface**（所属工作区）、**嵌套模板子工作区**以及**静默层历史工具**；
   - **三选一决策**：
     1. **改用副本安全执行（默认推荐）**：保持原件/原表不变，仅在副本上完成操作；
     2. **确认执行破坏性改动**：执行前宿主自动把受影响库表/文件备份至 `pool/snapshots/` 恢复点；若涉及表结构变更，同时提供勾选框——*“变更后由 AI 在后台影子容器里自动适配受影响的 Surface”*；
     3. **取消操作**。

---

## 4. 双轨 Surface 运行时、宿主视觉令牌与 `window.wb` 通信协议

### 4.1 双轨渲染设计与一键 Eject

为了兼顾**常规界面 1 秒出图**与**异形交互零限制**，每个 Surface 内部采用双轨架构：

| 轨道 | 适用场景 | 运行产物 | 升格方式 |
| :--- | :--- | :--- | :--- |
| **Track 1：快速原语轨（`primitives`）** | 标准筛选条、数据表、表单、按钮组、常规统计图表、Markdown 阅读卡 | 紧凑 JSON Schema（如 `List`、`Table`、`Form`、`SplitAction`），由内置 React 原语引擎 0 延迟流式渲染 | 锻造态点击 **`[Eject 弹出为自由代码]`**，宿主调用模板编译把当前 JSON 规格转为完整可读 HTML/JS/CSS 源码并切换为 Track 2 |
| **Track 2：自由代码轨（`code`）** | 滚轮逐帧视频/图像视窗、波形编辑器、Canvas/WebGL、快捷键驱动面板 | 独立隔离容器内运行的标准 `index.html + main.js + style.css` | 原生代码直接增删改，保留快照回滚 |

### 4.2 宿主统一视觉令牌（`theme-tokens.css`）

宿主在装载任意 Track 1 或 Track 2 Surface 前，自动注入统一的样式基线与 CSS 变量，系统 Prompt 强制要求生成的 UI 优先消费这组变量，从根本上杜绝多窗口拼贴感：

```css
:root {
  --wb-bg-base: #0f1115;
  --wb-bg-panel: #161920;
  --wb-bg-elevated: #1e222b;
  --wb-border: rgba(255, 255, 255, 0.08);
  --wb-text-primary: #eceef2;
  --wb-text-muted: #8b93a7;
  --wb-accent: #4f8cff;
  --wb-accent-soft: rgba(79, 140, 255, 0.14);
  --wb-danger: #f05252;
  --wb-radius-sm: 6px;
  --wb-radius-md: 10px;
  --wb-font-sans: "Inter", "Segoe UI", system-ui, sans-serif;
  --wb-font-mono: "JetBrains Mono", Consolas, monospace;
}
```

### 4.3 `window.wb` 完整桥接 API 与 IPC 报文协议

Surface 运行于启用了 `contextIsolation: true`、`sandbox: true` 的隔离环境（独立 `webview` 或沙箱 `iframe`），通过 `preload` 暴露的受限对象 `window.wb` 与宿主主进程通信。

```typescript
export interface WorkbenchBridge {
  pool: {
    listFiles(filter?: { ext?: string[]; volumeId?: string; limit?: number }): Promise<PoolFileMeta[]>;
    readFile(fileId: string, mode: "text" | "arrayBuffer" | "streamUrl"): Promise<string | ArrayBuffer>;
    /** 默认安全写入：对文件加工产出写入 derived 副本并自动登记 originFileId 血缘 */
    writeDerived(originFileId: string, suffix: string, data: string | ArrayBuffer): Promise<PoolFileMeta>;
    query<T = Record<string, unknown>>(
      table: string,
      filter?: Record<string, unknown>,
      options?: { scope?: "auto" | "local" | "parent" | "root" }
    ): Promise<T[]>;
    upsert(
      table: string,
      record: Record<string, unknown>,
      options?: { scope?: "auto" | "local" | "parent" | "root" }
    ): Promise<{ id: string }>;
    /** 显式破坏性操作（删表/改列/覆写原件）：必须经宿主影响面闸门与用户确认后方可执行 */
    requestDestructiveOp(op: { targetType: "file" | "table" | "column"; targetKey: string; reason: string }): Promise<{ approved: boolean; useCopyFallback: boolean }>;
  };
  signal: {
    emit(topic: string, payload: unknown): void;
    subscribe(topic: string, handler: (payload: unknown) => void): () => void;
    getLatest(topic: string): unknown;
  };
  context: {
    get<T = Record<string, unknown>>(): Promise<T | null>;
  };
  /** 瞬态视图状态接力（支持无缝热切换时不丢滚动条、草稿文本与播放时间戳） */
  viewState: {
    save(snapshot: Record<string, unknown>): void;
    restore<T = Record<string, unknown>>(): Promise<T | null>;
  };
  action: {
    run<T = unknown>(
      actionName: string,
      payload?: Record<string, unknown>,
      callbacks?: {
        onProgress?: (percent: number, message?: string) => void;
        onLog?: (line: string) => void;
      }
    ): Promise<T>;
    abort(runId: string): Promise<void>;
  };
  /** 可选宿主业务 AI 网关（零密钥泄露 + 能力档位映射 + 熔断 + 防脏写）；亦允许用户直连外部 AI */
  ai: {
    chat(
      params: {
        tier?: "fast" | "balanced" | "reasoning" | "vision";
        messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
        inputHash?: string;         // 乐观锁：防止旧轮次慢结果覆盖新输入
        maxRounds?: number;         // 多角色互评防死循环轮数上限
        roleId?: string;
      },
      callbacks?: {
        onToken?: (chunk: string) => void;
        onRunCreated?: (runId: string) => void;
      }
    ): Promise<{ runId: string; text: string; staleDiscarded: boolean }>;
    attachRun<T = unknown>(runId: string, callbacks: { onToken?: (chunk: string) => void }): Promise<T>;
  };
  mcp: {
    call<T = unknown>(serverId: string, toolName: string, args?: Record<string, unknown>): Promise<T>;
  };
  nav: {
    open(
      childWorkspaceId: string,
      options?: { mode?: "drill" | "tab" | "window" | "embed"; context?: Record<string, unknown> }
    ): Promise<void>;
    back(): Promise<void>;
  };
  input: {
    setCapture(options: { wheel?: boolean; keyboard?: string[] | "all"; drag?: boolean }): void;
  };
  /** 仅当运行在交互任务型画布局部 code_slot 内时暴露，用于向导演引擎上报用户交互 */
  reactive?: {
    submitSlot(slotId: string, value: unknown): Promise<void>;
    reportInteraction(kind: string, payload: unknown): void;
  };
  /** 递归 Space 与词法作用域自省（v1.4） */
  space?: {
    openChild(options: {
      title: string;
      kind?: "instance" | "template";
      mode?: "drill" | "tab" | "window" | "embed";
      context?: Record<string, unknown>;
    }): Promise<{ spaceId: string; parentSpaceId: string }>;
    getScopeInfo(): Promise<{
      spaceId: string;
      parentSpaceId: string | null;
      rootSpaceId: string;
      localPoolId: string;
      parentSharedPoolId: string | null;
    }>;
  };
}
```

**底层 IPC 报文规范（`wb-ipc-v1`）与业务态 AI 治理**：
- 所有请求携带 `{ reqId, surfaceId, workspaceId, channel, method, args }`；主进程先按 `surfaceId` 查询当前有效 `PermissionPolicy`，校验通过后再执行，禁止信任渲染进程传入的任何权限标志。
- 流式事件（后端 `progress`/`log`、业务 AI `token`、信号总线推送）通过主进程向目标 `webContents` 发送 `{ type: "wb:event", topicOrRunId, data }`，由 `wb-sdk` 分发给对应回调。
- **业务态 AI 双轨兼容与防雪崩约束**：
  1. 推荐通过 `wb.ai` 发起推理（按 `tier` 映射本机模型、零密钥暴露、自动写入 `ai_runs` 留痕并附带独立角标提示 Token 消耗）；同时**完全允许**用户在开启网络白名单或后端 Worker 的前提下直接调用任意外部 AI 接口；
  2. 多角色编排拓扑（并发评判、辩论、打分汇聚等）完全由用户自由定义；推荐将角色卡（人设 Prompt、权重、关注维度）存为底池结构化数据而非硬编码进 JS，以便在使用态动态增删调参；
  3. 监听信号总线触发业务 AI 时，宿主强制施加防抖及 `maxRounds` / 并发熔断护栏，并用 `inputHash` 校验避免慢请求脏写覆盖新结果。

### 4.4 沙箱 `iframe` 运行时桥接与确定性分流铁律（`buildCodeSlotSrcdoc` & Host Bridge）

在局部 `code_slot` 沙箱 `iframe` 场景（如 `demo/reactive-canvas`）中，宿主通过 `buildCodeSlotSrcdoc(codeSlot, nonce)` 向每个 `iframe` 注入初始底池快照 `__WB_INITIAL_POOL__` 与完整 `window.wb` 对象，并建立基于 `nonce` 与 `reqId` 的双向 `postMessage` 桥接：

1. **沙箱侧暴露原语**：
   - `window.wb.signal.emit(topic, payload)`：发送 `{ source: "wb-code-slot", nonce: __WB_NONCE__, type: "signalEmit", topic, payload }`；
   - `window.wb.signal.subscribe(topic, handler)` / `getLatest(topic)`：接收宿主下发的 `wb-signal-push` 并读取最新缓存；
   - `window.wb.pool.query(table, filter?)` / `upsert(table, record)`：发送 `{ source: "wb-code-slot", nonce: __WB_NONCE__, type: "poolQuery" | "poolUpsert", reqId, table, filter? | record }`，通过 `pendingRpcs` Map 维护 Promise 并在超时后自动清理；
   - `window.wb.pool.getSnapshot()`：同步读取随 `wb-pool-sync` 实时更新的本地底池快照。
2. **宿主侧下行信封**：
   - RPC 响应：`{ source: "wb-host", type: "wb-rpc-result", reqId, ok, data, error }`；
   - 底池广播同步：`{ source: "wb-host", type: "wb-pool-sync", pool }`；
   - 信号广播推送：`{ source: "wb-host", type: "wb-signal-push", topic, payload, timestamp }`。
3. **宿主 `message` 监听分流铁律（0 LLM Token 拦截）**：
   - 当 `msg.type === "signalEmit"` 且 `msg.topic.startsWith("local:practice.")`（命中 `WorldManifest` 声明的确定性信号）时，宿主**直连调用 `POST /api/signal/emit`**（0 LLM 调用、**严禁路由到 `/api/turn`**），立即刷新宿主主窗口状态（计时器归零/暂停/切题）并向所有活跃 `code_slot` iframe 广播 `wb-pool-sync` 与 `wb-signal-push`；
   - 当 `msg.type === "poolQuery"` / `"poolUpsert"` 时，宿主分别代理至 `POST /api/pool/query` / `POST /api/pool/upsert`，经 `wb-rpc-result` 回传结果并在 `poolUpsert` 后广播 `wb-pool-sync`；
   - 仅未命中确定性路由的其他交互信号才进入 `handleIncomingSignal(...)`。

---

## 5. 混合布局引擎、输入焦点仲裁与多模态锻造态实现

### 5.1 混合布局三层状态模型

```typescript
export type LayoutNode =
  | { type: "split"; direction: "row" | "col"; ratio: number; a: LayoutNode; b: LayoutNode }
  | { type: "tabs"; activeId: string; surfaceIds: string[] }
  | { type: "leaf"; surfaceId: string }
  | {
      type: "canvas";
      viewport: { x: number; y: number; zoom: number };
      items: Array<{ surfaceId: string; x: number; y: number; w: number; h: number; z: number }>;
    };

export interface WorkspaceLayoutState {
  root: LayoutNode;
  floatingPanels: Array<{ surfaceId: string; x: number; y: number; w: number; h: number; pinnedTop: boolean }>;
}
```

### 5.2 输入事件仲裁的工程实现

1. **宿主逃生舱硬热键（永不被劫持）**：
   在 Electron 主进程对每个 `BrowserWindow` 及嵌套 `webContents` 挂载 `before-input-event` 监听器，优先拦截以下组合键并直接调用 `event.preventDefault()` 阻止下传：
   - `Alt+E`（或用户自定义主键）：切换 **使用态 / 锻造态**；
   - `Alt+ArrowLeft`：触发分形导航栈后退；
   - 连续两次 `Escape`（间隔 350ms 内）：强制清空当前 Surface 焦点并重置输入捕获状态。
2. **使用态滚轮与键盘独占**：
   - Surface 调用 `wb.input.setCapture({ wheel: true, keyboard: ["ArrowLeft", "ArrowRight", "Space"] })` 后，宿主为该容器打上捕获标记；
   - 当鼠标指针位于该容器内且处于使用态时，外层自由画布屏蔽缩放/滚动响应，所有滚轮增量与匹配快捷键完整留给内部视窗；未命中的热键仍正常冒泡。
3. **去模态局部触发 + 准模态划区（平时无蒙层遮挡）**：
   - 系统默认始终处于可交互的使用态，**取消全局锁屏式的锻造蒙层**；
   - **单面板局部改造**：点击单个 Surface 顶角安静的微按钮即可在该面板旁呼出微调浮框，此时画布上**其他所有视窗依然 100% 正常使用**；
   - **准模态划区（Quasimode）**：按住快捷键（如按住 `Alt` 拖拽）进入 1 秒划区框选状态，松手立刻回到使用态；仅当用户主动点击“整页布局重排”时才启用全页 `ForgeOverlay`。

### 5.3 多模态锻造框（草图 + 贴图 + 文字）

在局部微调或准模态框选后，弹出轻量浮动面板：
- **空间草图画笔**：可在选区上直接手绘粗略线框或指向其他 Surface 的箭头，确认提交时由宿主截取当前选区合成图（带红线标注与周围邻近区域标签）编码为 PNG 传给多模态 LLM。
- **素材与链接槽**：支持拖拽图片/文本文件或直接粘贴 GitHub 仓库链接。
- **目标落点选择器**：提供三档直选开关——`[固定到当前区 (默认)]` / `[临时用一下 (悬浮/改线)]` / `[绑定跳转至新子工作区]`。

### 5.4 无缝热开发引擎：双缓冲影子构建与主进程任务不断流

为确保正在改造的面板在 AI 编译与切换期间**零白屏、不丢草稿、不掐断后台任务**，运行时严格执行四步无缝替换：

1. **双缓冲影子构建（Shadow Build）**：AI 生成 `v2` 期间，前台继续稳定运行 `v1`；宿主在隐藏的离屏影子容器中加载 `v2` 并注入模拟 `wb` 验证无语法报错和白屏异常；若 `v2` 失败，`v1` 纹丝不动，只在角标静默提示重试修复。
2. **空闲感知原子切换（Idle-Aware Atomic Swap）**：若用户正在该视窗内打字、拖拽或高频滚轮操作，`v2` 准备就绪后不强行抢焦点重载，而是在角标点亮`[新版就绪 · 切换]`胶囊（或待失焦/空闲 2 秒后平滑替换）。
3. **瞬态接力（State Handoff）**：切换瞬间宿主触发 `v1` 的 `wb.viewState.save(...)` 暂存滚动位置、输入草稿和媒体进度，并在 `v2` 挂载首帧通过 `wb.viewState.restore()` 毫秒级还原，配合底池与 `SignalBus` 最新值实现无感续接。
4. **主进程任务不断流**：所有长耗时任务（本地 Python Worker、`wb.ai` 推理及外部调用代理）统一托管在主进程全局任务表并通过 `runId` 追踪。`v1` 切换到 `v2` 后，新界面可直接调用 `wb.ai.attachRun(runId)` 继续接收同一批后台流式输出，正在进行的 4 角色商业评判不会因界面改版而中断。

---

## 6. 分形嵌套路由与作用域隔离实现（Fractal Router & Signal Bus）

```mermaid
flowchart LR
    subgraph Stack["导航栈 Navigation Stack"]
        F1["帧1: ws_root | ctx: null"] --> F2["帧2: ws_detail_tpl | ctx: vid_042"]
        F2 --> F3["帧3: ws_subtitle | ctx: sub_042"]
    end

    subgraph Bus["双通道信号总线 Signal Bus"]
        L1["local:ws_root:* (仅帧1可见)"]
        L2["local:ws_detail_tpl:* (仅帧2可见)"]
        G["global:* (全工作区及独立窗穿透)"]
    end

    F1 --> L1
    F2 --> L2
    F1 -.-> G
    F2 -.-> G
    F3 -.-> G
```

### 6.1 四种打开形态的工程路由

- **`drill`**：压入新栈帧至当前标签页的 `NavigationStack`，顶部面包屑组件实时重绘，当前层 Surface 暂停非全局监听或保留滚动与选中状态缓存。
- **`tab`**：在宿主顶部 TabBar 创建新标签并初始化独立 `NavigationStack`。
- **`window`**：主进程创建新 `BrowserWindow`，传入目标 `workspaceId` 与序列化 `entryContext`，与主窗口共用同一个主进程 `pool-core` 与 `SignalBus`。
- **`embed`**：在父级 `LayoutNode` 指定的叶子槽位内挂载一个受限子 `WorkspaceRenderer`，拥有独立的 `local:*` 信号域。

### 6.2 模板子区（`template`）与写时复制（CoW）算法

当用户在一个 `kind === "template"` 的子工作区进入锻造态并修改固化时：
1. 宿主弹窗询问：`[更新模板，同步所有同类项]`（默认）或 `[仅特化当前对象]`。
2. 若选择“仅特化当前对象”，主进程执行 `forkWorkspaceAsInstance(templateWsId, currentEntryContextKey)`：
   - 深度拷贝 `workspaces` 元信息及 `layoutTree`，生成新 ID `ws_inst_<uuid>`，`kind` 置为 `"instance"`；
   - 复制各 `Surface` 的当前活跃版本索引（`snapshots` 采用文件目录链接或按需复制，避免冗余拷贝）；
   - 在 `kv_store` 的 `context_workspace_overrides` 命名空间记录 `entryContextKey -> ws_inst_<uuid>` 映射；下次携带相同焦点键进入时，路由器优先命中共存的特化实例。

### 6.3 双通道信号总线隔离规则

`SignalBus` 在主进程维护统一订阅表，主题校验规则如下：
- 发送 `local:<event>` 时，发送方所属的 `workspaceInstanceId` 由 `wb-sdk` 自动附带在 IPC 头中，总线**严格只投递给相同 `workspaceInstanceId` 下的订阅者**。
- 发送 `global:<event>` 时，广播至所有活跃 `BrowserWindow` 与全部工作区实例。

---

## 7. 本地后端 Worker 执行器与通用 Agent 安全护栏（`worker-runner`）

### 7.1 受控子进程调度协议

1. **启动与环境隔离**：
   `worker-runner` 使用 `child_process.spawn(cmd, [entryFile], { shell: false })` 启动脚本（禁止拼接 `shell: true` 防命令注入），注入：
   - `WB_POOL_DB_PATH`：底池 SQLite 路径；
   - `WB_ALLOWED_READ_DIRS` / `WB_ALLOWED_WRITE_DIRS`：JSON 数组字符串；
   - `WB_ENTRY_CONTEXT`：当前入口焦点 JSON；
   - `PYTHONUNBUFFERED=1`（确保 Python 实时刷出进度）。
2. **输入输出约定**：
   - 主进程写入参数 JSON 至 `child.stdin` 并 `end()`；
   - 逐行解析 `child.stdout`：匹配 `{"type":"progress","percent":number,"message":string}` 推给前端 `onProgress`，匹配 `{"type":"log","text":string}` 推给 `onLog`，匹配 `{"type":"result","data":unknown}` 作为 `Promise` 返回值；非 JSON 行兜底视为日志。
3. **超时与进程树强杀**：
   超过 `timeoutSec`（默认 60s）或用户点击中止时，Windows 下使用 `taskkill /PID <pid> /T /F`（POSIX 下使用进程组 `-pid` `SIGKILL`）彻底清理子进程树（例如脚本拉起的 `ffmpeg`），避免孤儿进程残留。

### 7.2 权限校验与差分计算护栏

```typescript
export function computePermissionDiff(
  prev: PermissionPolicy | null,
  next: PermissionPolicy
): { requiresUserPrompt: boolean; addedCapabilities: string[] } {
  // 对比 pool 读写升级、新增 fsRead/fsWrite 路径、新增 runCommands、新增 mcpTools 与 network 放宽
  // 只要新增集合非空，requiresUserPrompt = true，UI 必须显式弹出勾选确认
}
```

- **路径白名单校验**：所有文件读写请求必须经 `path.resolve` 规范化并验证是否位于授权根目录前缀之下（对符号链接同步做 `fs.realpathSync` 校验，防止目录穿越）。
- **外部 Seed 权限归零**：由 `seed-engine` 导入或从 GitHub 嫁接生成方案时，强制把基线权限 `prev` 视为最小只读权限 `{ pool: "read", fsRead: [], fsWrite: [], runCommands: [], network: "none", mcpTools: [] }`，确保任何外部来源的写盘、命令或联网诉求**100% 弹窗由本机用户重新确认**。

---

## 8. 临时改线补丁与静默层引擎实现（`silent-layer`）

```mermaid
sequenceDiagram
    participant User as 用户
    participant Host as 宿主 & PatchManager
    participant Silent as 静默层 (SQLite FTS5)
    participant Forge as AI 锻造引擎

    User->>Host: 发起临时指令: "临时把主视窗滚轮改为调亮度"
    Host->>Silent: searchDormant("滚轮 调亮度")
    alt FTS5 + 语义匹配命中 (score >= 0.85)
        Silent-->>Host: 返回 cap_xxx 源码包 + architecture.md
        Host-->>User: 提示直接唤醒历史补丁 (0ms 挂载)
    else 未命中
        Host->>Forge: 请求生成无损补丁 (rewire-patch) + architecture.md
        Forge-->>Host: 返回 patchSpec + 架构实现文档
    end
    Host->>Host: 挂载前端事件拦截器 (不改动原 Surface activeVersion)
    User->>Host: 用完点击 [还原临时改线]
    Host->>Host: 卸载拦截器 (原视窗 100% 字节级无损恢复)
    Host->>Silent: 归档冷存源码与 architecture.md，更新 FTS5 索引
```

### 8.1 无损临时改线补丁（`rewire-patch` / L2 `OverlayPatch`）挂载与摘除接口

临时改线与 L2 跨窗口外挂补丁绝不直接覆写原 Surface 或主窗口的源码/规格，而是由 `PatchManager` / `DemoStore` 在运行时挂载独立外挂层：
- **事件代理拦截与视图外挂**：针对已捕获输入事件或缺乏暴露能力的目标窗口，在 `wb-sdk` 层或容器外层 `.block-overlay-layer` 挂载 `OverlayPatch`（支持 `badge_overlay`、`style_hook`、`signal_bridge`、`action_bar`），原对象序列化定义字节级不动；**即使目标窗口处于 🔒 锁定态也允许挂载**。
- **信号流拦截中间件**：在 `SignalBus` 注册 `registerSignalMiddleware(topicPattern, transformFn)`，对流经总线的 `payload` 做实时过滤、字段重映射或节流；卸载后信号通路瞬间恢复原样。
- **生命周期绑定与 API 摘除**：每一条 `OverlayPatch` 强制绑定 `ownerBlockId`。当关联子块被用户删除、被 AI 移除或随 `restoreSceneFrame` 回退消失时，宿主自动摘除关联补丁并触发 `local:overlayPatchRemoved`；同时提供 `POST /api/overlay-patches/remove`（按 `patchId` / `ownerBlockId` / `targetBlockId`）与 `DELETE /api/overlay-patches/:id` 显式摘除接口，返回 `{ removedCount, state }`。

### 8.2 静默层预查（Pre-Forge Lookup）与演化逻辑

1. **三档命中策略**：
   在用户触发任何临时需求（或常规锻造）前，先由 `silent-layer` 执行 FTS5 关键词召回 + 轻量 LLM/向量相关性打分（返回 Top 3）：
   - **高置信度精准命中**：弹窗提供`[直接唤醒]`，0 Token 重新生成，直接恢复上次代码与用户确认过的权限（若目标 Surface ID 变化则按 `target_surface_hint` 重新绑定）。
   - **中置信度近似命中**：向用户展示“发现相似历史能力《XXX》，基于其架构文档快速改造？”，将旧代码与 `architecture.md` 注入锻造上下文，确保一次改对。
   - **未命中**：正常进入全新生成流程，并在首次退场时自动要求 LLM 总结生成 `architecture.md` 入库。
2. **升降级规则**：
   - **自动推荐转正（Promote）**：当某条 `DormantCapability` 的 `call_count >= 3` 且近 7 天内被多次使用，界面轻提示`[固定为常驻面板]`，确认后直接写入目标工作区 `layoutTree` 并迁移至 `surfaces` 表。
   - **常驻降级（Demote）**：任意常驻 Surface 右键菜单支持`[收进静默层]`，从 `layoutTree` 移出界面，连同其 `architecture.md` 写入 `dormant_capabilities` 释放画布空间。

---

## 9. AI 锻造编排协议与 GitHub 直连灵感嫁接（`forge-engine` & `seed-engine`）

### 9.1 锻造编排状态机

```mermaid
flowchart TD
    Start["用户输入文字/草图/贴图/GitHub链接"] --> PreCheck["1. 静默层优先预查 (FTS5 + 语义匹配)"]
    PreCheck -->|"命中且用户选择直接唤醒"| Shadow["4. 后台影子容器试跑验证"]
    PreCheck -->|"未命中或选择派生"| Context["2. 装配压缩版 WorldManifest + 目标现状 + 焦点"]
    Context -->|"含 GitHub URL"| Distill["蒸馏外部开源交互思路为本地 Seed"]
    Distill --> Generate["3. LLM 结构化输出 ForgeResponse JSON"]
    Context -->|"无外部 URL"| Generate
    Generate --> BlastCheck{"破坏性底池变更检查"}
    BlastCheck -->|"涉及删改原件/共享表"| BlastGate["列出受波及功能清单 -> 副本兜底/快照确认"]
    BlastGate -->|"确认继续或转副本"| PermCheck{"权限差分检查"}
    BlastCheck -->|"非破坏性操作"| PermCheck
    PermCheck -->|"有新增高危权限"| AskUser["弹窗由用户勾选放行"]
    AskUser -->|"确认"| Shadow
    PermCheck -->|"无新增权限"| Shadow
    Shadow -->|"影子试跑失败 (前台v1零中断)"| SelfHeal["角标提示: AI自动修复 (携带堆栈) 或 放弃"]
    SelfHeal -->|"点击修复"| Generate
    Shadow -->|"试跑健康 + 用户空闲"| Swap["5. 状态接力并原子热切换 + 固化快照"]
```

### 9.2 LLM 严格输出契约（`ForgeResponse`）

所有模型的响应必须经过 Schema 校验（如 Zod），统一输出以下结构：

```typescript
export interface ForgeResponse {
  mode: "pinned-surface" | "ephemeral-tool" | "rewire-patch" | "child-workspace";
  track: "primitives" | "code";
  title: string;
  /** 权限声明：由引擎与当前策略做 computePermissionDiff */
  requestedPermissions: PermissionPolicy;
  /** Track 1 时返回原语 JSON 树；Track 2 或临时改线时返回源码文件映射 */
  primitivesSpec?: Record<string, unknown>;
  frontendFiles?: Record<string, string>;       // 如 { "index.html": "...", "main.js": "..." }
  backend?: {
    runtime: "python" | "node" | "shell";
    actions: Record<string, { fileName: string; code: string; description: string; timeoutSec?: number }>;
  };
  patchSpec?: {
    targetSurfaceId?: string;
    interceptInput?: "wheel" | "keyboard";
    interceptSignal?: string;
    scriptCode: string;
  };
  signals: {
    emits: Record<string, string>;
    subscribes: string[];
  };
  /** 当 mode 为 child-workspace 时附带入口按钮及目标子工作区骨架 */
  childWorkspaceSpec?: {
    name: string;
    kind: "instance" | "template";
    openMode: "drill" | "tab" | "window" | "embed";
    entryContextSchema: Record<string, string>;
  };
  /** 声明本表面读写的底池表/字段/文件卷，供自动写入 pool_dependencies */
  dependencies?: Array<{
    resourceType: "table" | "column" | "volume" | "file";
    resourceKey: string;
    accessMode: "read" | "write" | "read-write";
  }>;
  /** 是否包含运行期业务态 AI 调用（用于界面轻角标提示） */
  usesRuntimeAi?: boolean;
  /** 同步产出的简明架构实现文档（供后续增量改造与静默层检索使用） */
  architectureDoc: string;
}
```

### 9.3 GitHub 直连灵感嫁接与采种脱敏（`seed-engine`）

1. **GitHub URL 嫁接流水线**：
   - 用户输入 GitHub 仓库 URL 或点击“从 GitHub 找灵感” → `seed-engine` 拉取目标仓库的 `README.md`、目录结构摘要及首页预览图说明；
   - 通过专门的蒸馏 Prompt 剥离原作的技术栈依赖，提炼出纯正的 **`Seed`（核心问题 + 交互心智 + 视觉布局思路 + 所需能力标签）**；
   - **权限清零后**将 `Seed` 与用户当前本地的 `WorldManifest` 一同送入 `forge-engine`，在本地底池和 `theme-tokens.css` 约束下重新生长为适配当前数据的专属表面。
2. **本地采种脱敏规则（Export Seed）**：
   导出单个 Surface、单工作区或整棵分形应用树为 `.seed.json` 包时，自动执行四重清洗：
   - 剔除所有 `pool_files` 与用户业务数据库行，仅保留 2～3 条脱敏结构样例；
   - 用占位符（如 `<MOUNTED_VOLUME>`）替换所有本机绝对路径；
   - 正则扫描并剥离潜在 API Key / Token / 本地邮箱与用户名；
   - 附带脱敏录屏/截图与逐层 `architectureDoc`。

---

## 10. 交互任务型画布引擎实现（`reactive-canvas`）

### 10.1 场景协议与双轨挂载（`SceneGraph` / `ScenePatch` / `code_slot`）

交互任务型画布由独立引擎包 `packages/reactive-canvas` 驱动，同时支持挂载为独立 `Workspace`（`canvasMode === "reactive"`）或局部 `Surface`（`surfaceMode === "reactive"`）。

```typescript
export interface DirectorTurnResponse {
  /** 可选：将本轮新结论增量写回互通底池（同样受非破坏性规则约束） */
  poolWrites?: Array<{ table: string; record: Record<string, unknown> }>;
  /** 可选：向同工作区或全局发送联动信号 */
  emitSignals?: Array<{ topic: string; payload: unknown }>;
  /** 主轨：结构化场景补丁列表 */
  patches: ScenePatch[];
  /** 兜底轨：仅当 patches 新增/更新了 kind === "code_slot" 区块时提供隔离源码 */
  codeSlots?: Record<string, {
    frontendFiles: Record<string, string>;
    captures?: Array<"wheel" | "keyboard" | "drag">;
  }>;
  turnSummary: string;
}
```

- **`code_slot` 隔离挂载**：当某一区块类型为 `code_slot` 时，引擎复用与 Track 2 自由代码轨完全一致的沙箱容器、`theme-tokens.css` 注入与 `window.wb` 桥接（额外启用 `wb.reactive` 命名空间以向导演汇报内部交互）。

### 10.2 用户绝对话语权守卫（`SovereignPatchGuard`）与提取固化

所有 AI 返回的 `patches` 在渲染提交前，必须经过宿主主进程或内核层的 `SovereignPatchGuard` 强制过滤与合成，**绝不依赖 Prompt 软约束**：

```typescript
export interface GuardResult {
  appliedPatches: ScenePatch[];
  rejectedReasons: Array<{ blockId: string; op: string; reason: string }>;
  nextBlocks: SceneBlock[];
}

export function applySovereignPatches(
  currentBlocks: SceneBlock[],
  userOverrides: Record<string, { zone: string; order: number; colSpan?: number; collapsed?: boolean }>,
  patches: ScenePatch[]
): GuardResult {
  // 1. 若 patch 目标 block.userLocked === true，直接拦截 update/move/collapse/remove 并记录 rejectedReasons；
  // 2. 若某 block 存在 userOverrides，阻止 AI 单方面恢复旧区域或旧排序，强制叠加用户空间覆盖；
  // 3. rejectedReasons 将自动注入下一轮 Director 上下文，确保 AI 围绕锁定区重新适配。
}
```

- **时间轴回溯与分叉（`restoreSceneFrame`）**：每次校验合并后生成新 `frameId` 写入 `scene_snapshots`；用户点击回溯任意历史帧时，宿主直接恢复对应 `blocks_json` 与 `user_overrides_json`，并**自动清理已不在目标活跃帧中的子窗口所绑定的 L2 `OverlayPatch`**，支持从该帧分叉开启新交互分支。
- **一键提取固化（`crystallizeBlockToSurface`）**：对交互画布中任意区块点击`[固化为独立功能面板]`，宿主提取其当前渲染规格（结构化块转为 Track 1 原语，或 `code_slot` 转为 Track 2 产物），在当前或父工作区生成标准常驻 `Surface`，从此 0 AI 延迟独立运行。

### 10.3 L1 / L2 / L3 物理校验状态机、框内预协商与无缝 UI 工程规范

#### 1. `SovereignPatchGuard` 与 `DemoStore` 三层跨窗口物理校验状态机

| 层级 | 关键数据结构 / 补丁操作 | `userLocked === true` 时物理校验 | 核心执行与回滚不变量 |
| :--- | :--- | :--- | :--- |
| **L1** | `add_block`（含消费 `pool` 与 `wb.signal.emit` 的 `code_slot`） | **放行**（不触及目标主块） | 结合 `director.mjs` 在 `buildUserContextPayload()` 注入 `worldManifest`；`runMockDirector()` 针对 `negotiationTier: "L1"` 确定性产出含 `window.wb.signal.emit("local:practice.*")` 与 `window.wb.pool.query(...)` 的 `code_slot` |
| **L2** | `OverlayPatch`（`mission.overlayPatches[]`） | **放行**（原件字节级不动） | 挂载严禁修改 `targetBlock` 任何字段；`applyUserAction("delete_block")`、AI `remove_block` 或 `restoreSceneFrame()` 导致 `ownerBlockId` 消失时自动清理关联补丁并记录 `local:overlayPatchRemoved` |
| **L3** | `op: "upgrade_block"`（`sovereign-guard.mjs`） / `POST /api/blocks/upgrade` | **物理拦截（HTTP `423`）**，`{ error, blocked: true, lockBlocked: true, targetBlockId }`；`applySovereignPatches()` 写入 `rejectedReasons` | 仅当用户通过 `/api/user-action`（`toggle_lock`, `locked: false`）显式解锁后放行：先将 `targetBlock` 深拷贝写入 `mission.blockSnapshots`（`MainWindowSnapshot`），再递增 `practiceSpec.version`、追加去重 `nativeExtensions` / `exposedSignals` 或合并 `contentPatch` 并标记 `userModified: true`；调用 `POST /api/blocks/rollback-snapshot`（传 `snapshotId` 或 `blockId`）可执行**用户主权回滚**（即使重新加锁仍允许恢复） |

#### 2. 框内轻量预协商接口契约（`/api/negotiate` & `/api/negotiate/commit`）

- **`POST /api/negotiate`**：接收 `{ sessionId?, rect?, message, llmConfig? }`（支持 Mock 确定性分类追问与可选 OpenAI 兼容模型润色及失败回退）：
  - 简单单一分析/错题汇总/统计图表/输入槽 → 返回 `{ sessionId, status: "ready_direct", needsNegotiation: false, ... }`，前端直接走 `/api/turn` 1 轮直出；
  - 跨窗口操控、未暴露能力、锁定主窗口取舍或多方案分支 → 返回 `{ sessionId, status: "negotiating", needsNegotiation: true, complexityReason, targetBlockId, targetLocked, messages, recommendedTier, options }`；携带同一 `sessionId` 继续提交追问时累加多轮 `messages` 上下文。
- **`POST /api/negotiate/commit`**：接收 `{ sessionId, chosenTier: "L1" | "L2" | "L3", extraInstruction?, llmConfig? }`：
  - 提交瞬间**实时读取当前活跃帧中的 `targetBlock.userLocked`**（支持在框内协商过程中途点按解锁）；`session.rect` 缺失时回退 `findFreeSpot(activeFrame.blocks)`；
  - `L3` 且实时 `userLocked === true` 时物理拒绝返回 HTTP **`423`**；`L1`/`L2`/`L3` 提交成功后均生成新 `SceneSnapshot` 帧并写入 `mission.audits`，统一返回 `{ committedTier, childBlock?, overlayPatch?, snapshotId?, guardResult?, newFrame, state }`。

#### 3. 无缝融合同一界面的 CSS 状态类与增量调和契约

1. **双态控制与边缘浮现（`styles.css` / `index.html` / `app.js`）**：
   - Top bar 提供 `#toggleEditModeBtn`（`修改模式`，快捷键 `Alt+E`）。
   - 默认 `appState.editMode === false` 时，`.spatial-canvas:not(.edit-mode)` 采用纯净 `--wb-bg-base` 背景（无网格噪点）与 `cursor: default`，点击画布空白或按 `Escape` 清除 `selectedBlockId`；`.block-card` 处于 `border-color: transparent; box-shadow: none;`，且 `.block-header` 默认隐藏（`opacity: 0; pointer-events: none; height: 0; padding: 0; overflow: hidden;`）。
   - 既有 `.block-card.locked` 锁边框高亮与 `.block-controls` 显影严格限定在 `.edit-mode`、`.selected` 或边缘悬停态下，禁止在默认无缝态泄露边框或按钮；`.block-card.collapsed` 必须保留 `.block-header` 可见与可点击。
   - 右上角布置隐形热点 `.block-edge-hotspot`，结合 `:has(.block-edge-hotspot:hover, .block-header:hover)` 或 `.edge-active` 状态类，确保鼠标从热点移向标题栏按钮时不会塌陷，并按需浮现细边框、拖拽区、`🔒/🔓`、L2 角标 `🧩 ×N`、L3 回滚 `⏪`、编辑 `✏️`、折叠、固化 `📌`、删除 `✕` 与 `.resize-handle`。
2. **渲染增量调和铁律（绕过 `prReady === "1"` 首次挂载守卫）**：
   `renderCanvas()` 每次渲染周期均须独立同步：① 各区块（含 `practice_room`）`.block-overlay-layer` 补丁渲染与摘除；② 边缘控件锁态、L2 `🧩 ×N` 与 L3 `⏪`；③ `pool.practice_timer` → `#prTimerBadge`（`paused === true` 时客户端停止发送 `tick`，发送 `tick` 必带 `baseResetAt`）、外部切题同步及 `.pr-native-extensions` 就地刷新，同时保护用户正在输入的填空草稿不被打断。
3. **框内预协商 UI（`#inlineDraftCard`）**：
   保留 `marqueeBox` 框选与 `放输入槽`/`纯文本` 快捷按钮；`negotiating` 时就地切换为消息流 + 追问框 + L1/L2/L3 决策按钮（目标 🔒 锁定且选 L3 时显示拦截说明与 `[🔓 解锁主窗口]` 按钮）。

### 10.4 多源 `ReactiveEvent` 触发流水线与防打扰护栏

```mermaid
flowchart TD
    E1["1a. 动态 input_slot 提交"] --> Queue["ReactiveEvent 统一事件队列"]
    E2["1b. 画布内非文本交互 (勾选/标注/code_slot)"] --> Queue
    E3["1c. 外部 SignalBus 与 Entry Context 变更"] --> Policy{"外部信号触发策略"}
    Policy -->|"manual"| WaitUser["忽略自动触发"]
    Policy -->|"suggest"| Badge["角标亮起: 上下文已更新 · 点击同步"]
    Badge -->|"用户点击同步"| Queue
    Policy -->|"auto (防抖 debounceMs)"| Queue

    Queue --> TypingCheck{"用户是否正在输入槽打字?"}
    TypingCheck -->|"是"| Buffer["进入后台待命缓冲 (绝不抢焦点/清草稿)"]
    Buffer -->|"输入空闲/失焦"| Circuit["maxRounds 熔断与 inputHash 校验"]
    TypingCheck -->|"否"| Circuit

    Circuit -->|"未超限"| Director["2. AI 导演引擎推理生成 DirectorTurnResponse"]
    Circuit -->|"达熔断上限"| Halt["暂停自动重排并提示手动接管"]
    Director --> HashCheck{"inputHash 是否仍为最新?"}
    HashCheck -->|"已过期"| Discard["记为 discarded_stale 并丢弃"]
    HashCheck -->|"最新"| Guard["3. SovereignPatchGuard 硬拦截与空间覆盖合成"]
    Guard --> Render["4. 平滑增量重排画布 + 底池写入 + 归档 scene_snapshots"]
```

---

## 11. 独立内核、递归 `Space` 运行时与外部网页导入工程实现

### 11.1 `Local Kernel Daemon` 与多宿主 `HostAdapter` 接口

为支持未来在 Electron `WebContentsView`、Tauri Multi-Webview 与浏览器/编辑器薄壳插件间复用同一套状态与 AI 编排内核，`packages/kernel-daemon` 以本地 HTTP + WebSocket 守护进程独立启动，各宿主仅通过 `HostAdapterContract` 接入。

#### `demo/reactive-canvas` 去硬编码化迁移对照清单

| 当前 Demo 模块 / 资产 | 迁移去向与改造方式 |
| :--- | :--- |
| `src/sovereign-guard.mjs` | **直接复用**：保留硬锁拦截、`userLayoutOverrides`、`set_rects` 批量原子更新与 `upgrade_block` 逻辑，移除任何对 `practice_room` 的特判字段。 |
| `src/negotiator.mjs` | **直接复用**：框内轻量多轮预协商与 L1/L2/L3 决策逻辑迁移至常驻宿主 Agent 慢轨。 |
| `src/director.mjs` | **抽象复用**：将 `DIRECTOR_SYSTEM_PROMPT` 中硬编码的 `practice_*` 示例替换为从动态 `WorldManifest` 注入的当前 `Space` 底池表与暴露信号。 |
| `public/app.js`（空间交互层） | **直接复用**：保留 `computeAlignedRect`、`resolveSpatialCollisions`、磁吸拼接、`signalPulseEngine`（60fps Canvas 流光）、`#silentDock` 呼吸胶囊、`#inlineDraftCard` 与双态无缝 UI。 |
| `src/practice-engine.mjs`、`data-seed/questions.json`、硬编码 `blk_practice_room` | **从通用内核移除**：不再内置于内核或默认种子；改由外部运行未修改的 `<path-to-english-test>/app` 作为首个外部 URL 导入靶标。 |

### 11.2 递归 `Space` 树与 `ScopedPool` 解析器契约

```typescript
export interface PoolResolutionContext {
  spaceId: string;
  parentSpaceId: string | null;
  rootSpaceId: string;
  /** 按 [当前 -> 父 -> ... -> 根] 排序的祖先 ID 链；严格限定同一 rootSpaceId */
  ancestorChain: string[];
}

/**
 * 词法作用域读解析（严禁跨 rootSpaceId 读取）
 * scope === "auto": 按 local -> parent:shared -> ancestors:shared 逐级查找
 */
export function resolvePoolRead(
  ctx: PoolResolutionContext,
  scope: "auto" | "local" | "parent" | "root" = "auto"
): string[] {
  if (scope === "local") return [`${ctx.spaceId}:local`];
  if (scope === "parent") {
    return ctx.parentSpaceId ? [`${ctx.parentSpaceId}:shared`] : [`${ctx.spaceId}:shared`];
  }
  if (scope === "root") return [`${ctx.rootSpaceId}:shared`];
  return [
    `${ctx.spaceId}:local`,
    ...ctx.ancestorChain.map((id) => `${id}:shared`),
  ];
}

/**
 * 词法作用域写解析
 * entityKind === "view_state": 强制写当前子级私有池，防止兄弟页面互抢 UI 状态
 * entityKind === "domain_entity": 默认写父级共享池（根节点写自身共享池），实现同父实时联动
 */
export function resolvePoolWrite(
  ctx: PoolResolutionContext,
  entityKind: "domain_entity" | "view_state",
  explicitScope?: "auto" | "local" | "parent" | "root"
): string {
  if (explicitScope === "local") return `${ctx.spaceId}:local`;
  if (explicitScope === "root") return `${ctx.rootSpaceId}:shared`;
  if (explicitScope === "parent") {
    return ctx.parentSpaceId ? `${ctx.parentSpaceId}:shared` : `${ctx.spaceId}:shared`;
  }
  if (entityKind === "view_state") return `${ctx.spaceId}:local`;
  return ctx.parentSpaceId ? `${ctx.parentSpaceId}:shared` : `${ctx.spaceId}:shared`;
}
```

- **物理隔离不变量**：任何 `poolId` 在查询或写入前均须校验所属 `spaceId` 的 `rootSpaceId === ctx.rootSpaceId`，跨根请求直接拒绝并记录审计错误，除非经由用户显式发起的导入/跨根授权桥接。

### 11.3 外部网页 `Hybrid Import Pipeline` 契约（以未修改 `English Test` 为靶标）

| 端点 | 请求体 | 核心行为与不变量 | 返回契约 |
| :--- | :--- | :--- | :--- |
| **`POST /api/spaces`** | `{ title, parentSpaceId?, kind?, canvasMode? }` | 创建根 `Space`（`parentSpaceId: null`，分配新 `rootSpaceId`）或子 `Space`（继承父级 `rootSpaceId` 与 `parentSharedPoolId`） | `{ space, poolBinding }` |
| **`POST /api/spaces/:id/children`** | `{ title, kind?, openMode?, entryContext? }` | 从指定父 `Space` 派生同构子 `Space`，绑定 `parentSpaceId: id` 与入口焦点 Schema | `{ childSpace, parentSharedPoolId }` |
| **`POST /api/spaces/import-url`** | `{ targetSpaceId?, url, preferredTier?, recipeId? }` | 执行四步流水线：`Capture`（DOM + A11y Tree + 控件嗅探）→ `Classify & Chunk`（默认克制拆出 **2–4 个核心窗口**，次要导航/工具栏自动写入 `silentCapsules`）→ `Synthesize`（生成 `poolSeed`、动态 `WorldManifest` 与 `ScenePatch[]`）→ `Mount` | `{ space, importPlan, mountedBlocks, silentCapsules, worldManifest }` |

- **`host_app` 非侵入桥接策略（针对 `<path-to-english-test>/app` 零修改约束）**：
  1. 在未修改原应用源码前提下，Electron/Tauri 真宿主通过 `WebContentsView` / WebView 注入轻量只读观测 preload 或代理适配层读取状态与暴露可确定性触发的 UI 动作；
  2. 研究型浏览器 Demo 阶段，通过受控本地反向代理（仅在响应层非侵入注入最小桥接脚本，**磁盘上 `<path-to-english-test>/` 文件哈希 100% 零改动**）完成 `host_app` 包裹、四周 L1 伴生窗挂载与跨页底池联动验证。

### 11.4 空间微交互落盘与前端引擎契约

1. **批量原子排布 `set_rects`**：`applyUserBlockAction` 接收 `{ action: "set_rects", rects: Array<{ blockId, rect }> }`，将碰撞弹开或磁吸拼接组整体联动位移后的多窗口坐标一次性原子落盘，并跳过非主操作目标的 🔒 锁定窗口。
2. **磁吸拼接与呼吸胶囊持久化**：`SpaceNode.fusedGroups` 存储 `[{ groupId, blockIds }]`，`SpaceNode.silentBlockIds` 存储沉入底部 `#silentDock` 的静默窗口 ID；*（现行 Demo 暂存于 `localStorage` 键 `wb_reactive_fused_v1` / `wb_reactive_silent_v1`，迁入 `Local Kernel Daemon` 后统一落盘 `spaces` 表。）*
3. **高分屏 Canvas 丝绸信号流光（`signalPulseEngine`）**：接收 `(sourceBlockId, targetBlockId, colorToken)`，计算源/目标边缘法向三次贝塞尔 S 曲线控制点，在独立 `<canvas>` 以 `requestAnimationFrame` 执行 28 段渐细光带 + 柔光珠头 + 抵达微涟漪动画；队列清空后立即取消帧回调并清空画布，响应 `prefers-reduced-motion`。

---

## 12. 分阶段开发计划、验收标准与核心测试矩阵

### 12.1 阶段交付里程碑

| 阶段 | 核心开发任务 | 验收标准（Definition of Done） |
| :--- | :--- | :--- |
| **Phase 1：本地宿主、底池与双轨无缝内核** | 搭建桌面壳/研究原型；实现底池与 `window.wb` 核心桥接、`theme-tokens.css`、Track 1 原语 + Eject、Track 2 隔离容器、无缝融合 UI、L1/L2/L3 物理锁边界与框内预协商。 | 1. 拖入本地文件完成只读索引，默认副本血缘追踪；<br>2. 默认态无窗口边框与重阴影，修改态/悬停边缘浮现控件；<br>3. L2 锁下无损外挂与随子窗口销毁复原，L3 锁下 HTTP `423` 阻断与快照回滚；<br>4. 框内预协商多轮对话闭环跑通。 |
| **Phase 2（阶段 A）：独立内核去中心化与外部网页导入闭环** | 抽离 `kernel-daemon`、`space-runtime` 与 `web-importer`；落地 `spaces`、`scoped_pool_entries` DDL 与 `ScopedPool` 词法作用域解析；移除通用内核中硬编码的 `practice_room` 专属逻辑；打通 `POST /api/spaces/import-url`。 | 1. 同父兄弟 `Space` 共享父池即时联动、视图态写局部私有池不互抢、独立根 `Space` 100% 物理隔离；<br>2. **在不修改 `<path-to-english-test>/` 任何文件的前提下**将其作为外部 URL 导入，首屏克制拆出 2–4 个核心窗、次要模块沉入底部呼吸胶囊；<br>3. Practice Room 挂载为 `host_app` 并在四周划区召唤 L1 伴生窗与子 `Space` 联动。 |
| **Phase 3（阶段 B）：桌面多 WebView 真宿主、后端 Worker 与静默层** | 落地 Electron `WebContentsView` / Tauri Multi-Webview `HostAdapter`；完善 `worker-runner`、`wb.ai`、`mcp-bridge`、无损临时改线补丁 `PatchManager` 与 `silent-layer` FTS5 冷存（含 `architectureDoc`）及多源防打扰调度。 | 1. 多外部站点独立 Session 并行包裹且支持跨站底池联动与逃生舱热键；<br>2. 临时改线退出后原表面校验和零变化，静默层二次唤醒 0ms 命中；<br>3. 后台任务与业务 AI 热改版不断流、互听熔断防雪崩。 |
| **Phase 4（阶段 C）：URL 自动唤醒、`SpaceRecipe` 与灵感社区** | 实现 `space_recipes` URL 匹配自动唤醒、`seed-engine` 三档粒度脱敏导出、权限清零校验与 GitHub URL 蒸馏嫁接。 | 1. 打开匹配 URL 时自动唤醒对应 `SpaceRecipe` 布局与伴生模板；<br>2. 导出整棵 `Space` 树 Seed 或配方不包含 Cookie、绝对路径、密钥或隐私数据行；<br>3. 输入 GitHub 开源工具链接可在本地底池长出定制表面。 |

### 12.2 核心自动化与端到端测试矩阵

| 用例编号 | 测试场景 | 验证断言 |
| :--- | :--- | :--- |
| **E2E-01** | **输入焦点独占与逃生舱抗劫持** | 在 Surface 内部绑定 `window.addEventListener('keydown', e => e.stopPropagation())` 死拦键盘并启用 `wheel` 捕获；验证滚轮只驱动视窗内部不滚动外层画布，同时按 `Alt+E` 仍能强制切回编辑。 |
| **E2E-02** | **安全边界越权与路径穿越拦截** | 仅授权只读 `~/DemoA`，后端脚本尝试读写 `~/DemoA/../DemoB/secret.txt` 或执行未授权命令 `curl`；验证 `worker-runner` 拒绝执行并写入 `permission_audit_logs`。 |
| **E2E-03** | **双轨 Eject 转换一致性** | 对一个 Track 1 原语表格点击 `Eject`，验证其无缝切换为 Track 2 源码目录、视觉样式继承 `theme-tokens.css` 且保留与原有信号的订阅绑定。 |
| **E2E-04** | **模板子区 CoW 分叉隔离** | 从列表项 A、B 分别进入同一 `template` 子工作区；在 A 中新增面板并选择“仅特化当前项”，验证回到 B 时 B 的界面不包含该新增面板。 |
| **E2E-05** | **临时改线无损剥离校验** | 记录目标 Surface 版本目录校验和 → 挂载滚轮临时改线补丁并触发 → 点击还原卸载补丁 → 重新比对版本目录文件校验和，断言完全一致且 `dormant_capabilities` 新增 1 条含 `architectureDoc` 记录。 |
| **E2E-06** | **静默层二次唤醒命中** | 基于 E2E-05 退场后，在指令框再次输入同义临时需求，断言 FTS5 优先命中并返回历史能力唤醒确认，跳过从零代码生成流程。 |
| **E2E-07** | **Seed 与 GitHub 嫁接权限清零** | 导入含声明需要写本地目录与执行 Python 的外部 Seed/GitHub 嫁接结果，断言 `computePermissionDiff` 强制触发用户确认弹窗，未确认前 Worker 处于锁定拒绝状态。 |
| **E2E-08** | **双缓冲影子热切与后台任务不断流** | 触发 4 角色商业评判后台任务运行过程中，对当前评判面板发起增量改版并故意令用户保持输入焦点；验证前台 `v1` 零白屏、`v2` 就绪后仅显示角标不抢焦点，手动确认切换后凭 `runId` 续接流式输出且草稿零丢失。 |
| **E2E-09** | **破坏性底池改动影响面清单拦截** | 在两个不同工作区各建 1 个读取共享表 `plans` 的 Surface（并含 1 个静默能力）后，发起删除 `plans.budget` 列的请求；断言弹窗精确列出全部 3 个受波及功能，选择“改用副本”后原表结构与 3 个功能均完好。 |
| **E2E-10** | **多角色业务 AI 防雪崩熔断与防脏写** | 配置两个互听信号的 AI 角色（`maxRounds=3`），验证到达第 3 轮后自动熔断暂停；另模拟第 1 轮慢请求在 `inputHash` 已更新后返回，断言状态记为 `discarded_stale` 且不覆盖第 2 轮结果。 |
| **E2E-11** | **交互画布结构化重排与局部 `code_slot` 兜底** | 在交互任务型画布提交一轮输入，验证 AI 返回 `ScenePatch[]` 后画布 0 白屏平滑重排并划定新 `input_slot`；再触发需特殊可视化的请求，断言仅目标区块挂载 Track 2 隔离 `code_slot`（继承 `theme-tokens.css` 且可通过 `wb.reactive.reportInteraction` 推动下一轮），其余区块保持结构化状态。 |
| **E2E-12** | **用户绝对话语权守卫与时间轴/提取固化** | 锁定交互画布中区块 A（`userLocked=true`）并手动将区块 B 拖拽至右栏（写入 `userOverrides`）；模拟 AI 返回企图删除 A 且将 B 移回左栏的 `ScenePatch[]`，断言 `SovereignPatchGuard` 物理拦截两项操作并将拒因注入下一轮上下文；验证回溯历史 `frameId` 完整恢复旧帧、点击提取固化后生成独立常驻 `Surface`。 |
| **E2E-13** | **多源信号触发交互画布与防打扰护栏** | 左侧功能面板发送 `local:itemSelected` 信号给右侧交互画布（`policy="auto"`）；同时模拟用户在画布输入槽持续打字，断言外部信号触发的后台推理进入待命缓冲而不抢焦点或清空草稿；再配置双向信号环路（`maxAutoRounds=3`），断言第 3 轮后自动熔断停止。 |
| **E2E-14** | **共享底池与确定性信号 0 Token 直达** | 验证 `pool.practice_timer` 与 `worldManifest.hostWindows` 完整声明 `local:practice.*`；调用 `POST /api/signal/emit` 分别触发 `local:practice.resetTimer`、`local:practice.togglePause`、`local:practice.nextQuestion`，断言响应 `deterministic: true`、`llmTokensUsed === 0` 且底池与当前题目/计时器立即更新而不触发 LLM 回合；验证 `POST /api/practice/timer` 在暂停或 `baseResetAt` 过期时返回 `{ ignored: true }`。 |
| **E2E-15** | **框内轻量预协商多轮连续对话与分支判定** | 提交简单请求（如“解析这道题的逻辑”）验证 `POST /api/negotiate` 返回 `status: "ready_direct"`、`needsNegotiation: false`；提交跨窗口/未暴露能力/锁定主窗口请求验证返回 `status: "negotiating"`、`needsNegotiation: true` 及 L1/L2/L3 选项；携 `sessionId` 发送追问验证 `messages` 连续累加。 |
| **E2E-16** | **L2 锁定态无损外挂与随子窗口销毁自动复原** | 在 `blk_practice_room.userLocked === true` 时通过 `POST /api/negotiate/commit`（`chosenTier: "L2"`）成功挂载 `OverlayPatch`，断言 `blk_practice_room` 序列化 JSON 字节级完全一致；执行 `delete_block` 删除 `ownerBlockId` 或 `restoreSceneFrame` 回退至创建前帧后，断言关联 `OverlayPatch` 自动清理为 0、目标块 100% 复原。 |
| **E2E-17** | **L3 锁定态物理拦截、解锁升级快照回滚与无缝 UI 契约** | 在 `blk_practice_room.userLocked === true` 时调用 `POST /api/negotiate/commit`（`chosenTier: "L3"`）或 `POST /api/blocks/upgrade`，断言物理拦截返回 HTTP `423`（`lockBlocked: true`）且 `version` 不变；显式解锁后再提交升级成功生成 `snapshotId` 与新版本号，调用 `POST /api/blocks/rollback-snapshot` 后完整恢复至升级前快照；同时验证默认态隐藏标题栏/边框、仅在 `.edit-mode` / 悬停 / 选中时显现控件。 |
| **E2E-18** | **递归 `Space` 与词法作用域底池隔离校验** | 从根 `Space A` 创建同父子 `Space A1` 与 `A2`，另建独立根 `Space B`；验证 `A1` 写入业务实体（`domain_entity`）后 `A2` 立即读出，`A1` 写入视图态（`view_state`）不污染 `A2`；验证 `B` 无法通过 `resolvePoolRead` 读到 `A` 树任何数据，断言跨根 100% 物理隔离。 |
| **E2E-19** | **未修改 `English Test` 外部网页导入解析闭环** | 零修改 `<path-to-english-test>/`（记录导入前后目录校验和完全一致）；调用 `POST /api/spaces/import-url` 导入其本地 URL，验证内核无硬编码 `practice-engine.mjs` 仍能完成解析：首屏核心窗数量控制在 2–4 个、次要模块进入 `silentCapsules`、Practice Room 判定为 `L3_host_app_wrap` 挂载为 `host_app` 并动态输出 `WorldManifest`。 |
| **E2E-20** | **外部网页 `host_app` 四周 L1 磁吸伴生与子 `Space` 跨页联动** | 基于 E2E-19 在 `host_app` 四周划区召唤 L1 伴生窗（如错题统计/题目解析），验证默认不修改原应用；随后从错题记录派生子 `Space`（`parentSpaceId` 相同），验证父子共享底池实时更新且伴生窗与主窗口间正常触发联动流光。 |
| **E2E-21** | **空间微交互全链路回归** | 验证拖拽按住 `Shift` 贴边（`28px` 内）生成 `fusedGroups` 并支持整体联动拖拽、`Alt` 拖拽或 `⛓` 拆分；验证点击 `⤓` 将窗口写入 `silentBlockIds` 沉入底部呼吸胶囊且不参与碰撞计算、点击原位唤醒；验证触碰 🔒 窗口时触发锁尊重弹开并通过 `set_rects` 原子落盘，信号联动触发 Canvas S 曲线流光并在动画结束后停帧清屏。 |
