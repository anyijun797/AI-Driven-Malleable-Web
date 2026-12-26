# Malleable Fractal Workbench（AI-Driven Malleable Web）

> 面向个人自由定制与社区灵感流转的本地优先、分形可塑个人应用引擎。  
> A local-first, fractal malleable web workbench where interfaces grow dynamically on a shared lexical pool under strict user sovereignty.

[![CI](https://github.com/anyijun797/AI-Driven-Malleable-Web/actions/workflows/ci.yml/badge.svg)](https://github.com/anyijun797/AI-Driven-Malleable-Web/actions/workflows/ci.yml)
![Node.js >= 22](https://img.shields.io/badge/node-%3E%3D22-339933?logo=node.js&logoColor=white)
![Zero Dependencies](https://img.shields.io/badge/dependencies-0-2563eb)
![Tests](https://img.shields.io/badge/tests-22%20passing-16a34a)
![Docs](https://img.shields.io/badge/arch%20v1.3-%7C%20dev%20v1.4-475569)

---

## 核心理念

传统软件的功能在发布时即被硬编码写死；而常见的 AI 生成网页工具大多停留在一次性静态单页，功能彼此孤立，越改越乱。

**Malleable Fractal Workbench** 将软件转化为运行在统一底池之上的**活体可塑工作台外壳（Malleable Web Shell）**：AI 负责按意图“编译”前后端功能或编排交互任务，固化后以确定性代码零延迟运行，而用户始终掌握对布局、锁定边界与跨窗口联动的绝对话语权。

| 对比维度 | 传统预制软件 | 传统 AI 生成网页 / 低代码 | Malleable Fractal Workbench |
| :--- | :--- | :--- | :--- |
| **功能来源** | 开发者预制写死 | 一次性生成静态单页 | 宿主底座按需划区生长，或分层导入包裹现有外部网页 |
| **运行时特征** | 确定性代码，0 AI 延迟 | 每次重生成慢且不稳定 | AI 编译意图，固化与确定性控制 0 延迟、0 Token |
| **人机交互模态** | 固定表单与页面流 | 一维聊天气泡或静态页面 | **双模态画布**：功能构建（Forge）+ 交互导演（Reactive） |
| **跨功能关系** | 封闭黑盒或固定接口 | 页面彼此孤立 | **词法作用域底池**（同父共享、跨根隔离）+ 双通道信号总线 |
| **结构深度** | 固定菜单与页面树 | 扁平单页或简单路由 | **去中心化递归 `Space`**（无特权主应用，任意节点可派生子空间） |
| **临时需求处理** | 无法临时改线 | 界面熵增或推倒重写 | **L2 无损外挂 / 临时改线补丁**，撤回即沉入静默层 |
| **交互自由度** | 固定组件与操作流 | 受限于组件库与模板 | 双轨表面 + 原生自由代码槽（DOM / Canvas / WebGL 全开放） |

---

## 总体架构

```mermaid
flowchart TD
    subgraph L1["1. 多宿主混合空间外壳层 (HostAdapter & Spatial Shell)"]
        Adapters["多宿主适配 (Electron WCV / Tauri Webview / Browser Demo)"]
        Layout["混合布局 (平铺 / 自由画布 / 悬浮层 / Shift 磁吸拼接)"]
        FX["双态无缝界面 (使用态隐框 / Alt+E 修改态 / 底部呼吸胶囊)"]
        Router["递归 Space 路由器 (面包屑钻取 / 多标签 / 子空间派生)"]
    end

    subgraph L2["2. 去中心化递归 Space 节点与三态功能层 (Fractal Space & Lifecycle)"]
        Space["同构 SpaceNode (无特权主应用，支持 forge / reactive / hybrid)"]
        HostApp["外部包裹表面 (host_app，保留原壳与交互状态)"]
        Pinned["表层常驻 Surface (双轨原语 + 自由代码 / 快照可回滚)"]
        Reactive["交互任务画布 (使命契约 + ScenePatch + code_slot)"]
        Ephemeral["临时在场态 (L2 无损外挂补丁，随子窗口生灭复原)"]
        Silent["静默层 / 呼吸胶囊 (冷存代码与架构文档，按需唤醒)"]
        Pinned <-->|"转正 / 沉降"| Silent
        Ephemeral -->|"撤回沉降 / 相似唤醒"| Silent
        Reactive -->|"提取固化"| Pinned
        Space --- HostApp
    end

    subgraph L3["3. 独立本地内核与词法作用域底池层 (Local Kernel & ScopedPool)"]
        ScopedDB["ScopedPool (同父共享父池 / 子级私有视图态 / 跨根隔离)"]
        Bus["双通道信号总线 (local:* 隔离 / global:* 穿透)"]
        Manifest["动态 WorldManifest (实时自省底池与暴露信号)"]
    end

    subgraph L4["4. 常驻宿主 Agent、网页导入与安全边界层 (Resident Agent & Importer)"]
        Agent["双速宿主 Agent (0-LLM 确定性快轨 + 按需 LLM 慢轨)"]
        Importer["外部网页分层导入 (L1 拆窗 / L2 重塑 / L3 原壳包裹)"]
        Guard["SovereignPatchGuard (硬锁拦截 HTTP 423 / 空间覆盖保护)"]
    end

    L1 --> L2
    L2 -->|"window.wb 运行时桥接"| L3
    L4 -->|"读写清单 / 合成 ScenePatch"| L2
    L4 -.->|"读取作用域与索引"| L3
```

---

## 核心特性

- **双模态画布与绝对编排话语权**：支持「功能构建型（Forge）」与「交互任务型（Reactive）」双模态，以结构化 `ScenePatch` 增量编排为主、`code_slot` 隔离自由代码兜底；通过 `SovereignPatchGuard` 保护硬锁区块与用户拖拽/缩放几何覆盖（`userLayoutOverrides`），配合场景帧时间轴回溯与分支。
- **共享状态驱动与三层跨窗口边界（L1 / L2 / L3）**：共享状态统一沉入底池，主窗口通过 `WorldManifest` 声明暴露信号，子窗口经 `window.wb.signal.emit(...)` / `window.wb.pool.*` 0 延迟、0 LLM Token 直达底池与主窗口：
  - **L1（底池与暴露信号）**：首选方式，完全不触碰目标主窗口；
  - **L2（锁下无损外挂）**：即使目标窗口锁定也允许挂载 `OverlayPatch`，原件字节级不动，删除子窗口或回退创建前帧时自动复原；
  - **L3（显式解锁升级）**：锁定态下服务端物理拦截并返回 **HTTP `423`**，显式解锁升级后自动留存 `MainWindowSnapshot`，支持随时一键回滚。
- **框内轻量预协商与窗口级多轮对话迭代**：拉框选区即弹出就地输入框，简单需求直出一轮生成，跨窗口/锁冲突需求就地展开多轮对齐与分支拍板；每个窗口内置持久化多轮 AI 对话（`💬` 入口），携带历史与完整 `codeSlot` 源码上下文，纯提问讨论不误改、支持运行时报错一键修复、每轮自动快照与 `⏪ 撤销此轮`。
- **外部网页非侵入分层导入（Hybrid Import Pipeline）**：无需改动目标应用源码，通过内存级反向代理（`/proxy/<proxyId>/`）剥离帧限制并注入最小桥接脚本，支持 **L1 内容拆窗 / L2 结构重塑 / L3 原壳包裹** 以及 `slice_1to1`（多窗 1:1 视觉切片）与 `full_1to1`（完整镜像）两种布局策略。
- **去中心化递归 `Space` 与词法作用域底池（`ScopedPool`）**：取消硬编码特权主应用，顶层页与子页皆为同构 `Space`；同一 `parentSpaceId` 下的兄弟空间共享父级业务底池，子级视图态隔离在局部私有池，独立根空间间 100% 物理隔离。
- **默认无缝统一界面与空间微交互**：使用态隐藏独立标题栏、重边框与重阴影，多窗口融入同一画布质感；按 `Alt+E`（或点击右上角 `✎ 修改模式`）或悬停/选中边缘热点按需浮现边界、拖拽缩放、锁开关、磁吸拼接（`Shift`）与底部静默层呼吸胶囊坞。

---

## 快速开始（Quick Start）

### 环境要求

- **Node.js `>= 22.0.0`**（零外部 npm 依赖，无需 `npm install`）

### 1. 克隆并启动研究型 Demo

```bash
git clone https://github.com/anyijun797/AI-Driven-Malleable-Web.git
cd AI-Driven-Malleable-Web/demo/reactive-canvas
node src/server.mjs
```

启动后在浏览器访问：`http://127.0.0.1:3456`

### 2. 配置模型接口（可选）

未配置模型密钥时，内置 **Mock 导演模式** 即可体验完整画布编排、底池联动、L1/L2/L3 锁边界、预协商与多轮迭代流程。

如需接入 OpenAI 兼容模型（DeepSeek / 通义千问 / OpenAI 等）：

- **方式 A（推荐，界面配置）**：点击右上角状态圆点或 **⚙ 面板 → 模型**，填入 `Base URL`、`Model` 与 `API Key`，测试连接后保存（Key 仅存于本地浏览器 `localStorage`，经本机 `127.0.0.1` 服务转发）。
- **方式 B（环境变量）**：

  ```powershell
  # PowerShell 示例
  $env:OPENAI_BASE_URL = "https://api.deepseek.com/v1"
  $env:OPENAI_API_KEY = "your-api-key"
  $env:OPENAI_MODEL = "deepseek-chat"
  node src/server.mjs
  ```

### 3. 导入任意本地 Web 应用

另起终端运行任意本地 Web 服务（例如 `http://127.0.0.1:<port>`），回到 `http://127.0.0.1:3456` 点击左上角 **`🌐 导入网页`** 并填入地址：

- 多视图 / 服务端渲染应用可直接选 **自动判定**；
- React / Vue / Vite 等空壳 SPA 建议手动选择 **L3 原壳包裹** + **完整 1:1 镜像（`full_1to1`）**。

> 更详细的代理机制与已知通用边界见 [demo/reactive-canvas/README.md](./demo/reactive-canvas/README.md)。

### 4. 运行自动化测试

```bash
cd demo/reactive-canvas
npm test
```

或从仓库根目录直接执行：

```bash
node --test demo/reactive-canvas/tests/reactive-canvas.test.mjs
```

---

## 仓库目录结构

```text
.
├── .github/
│   └── workflows/
│       └── ci.yml                 # Node 22 / 24 语法检查与测试矩阵
├── docs/
│   ├── architecture_design.md     # 架构设计文档（v1.3）
│   └── development_doc.md         # 工程开发文档与 DDL/接口/E2E 规范（v1.4）
├── demo/
│   └── reactive-canvas/           # 零依赖研究型 Demo
│       ├── data-seed/             # 内置只读示例题库（自包含）
│       ├── public/                # 双态无缝画布前端（HTML/CSS/JS 与设计令牌）
│       ├── src/                   # 本地服务端、导演、预协商、作用域底池、守卫与网页导入器
│       ├── tests/                 # 自动化端到端与回归测试套件（22 项）
│       ├── package.json
│       └── README.md
├── .gitignore
└── README.md
```

---

## 文档导航

- **架构设计文档（v1.3）**：[docs/architecture_design.md](./docs/architecture_design.md)
- **工程开发文档（v1.4）**：[docs/development_doc.md](./docs/development_doc.md)
- **研究型 Demo 说明与接口表**：[demo/reactive-canvas/README.md](./demo/reactive-canvas/README.md)

---

## 演进路线图（Roadmap）

| 阶段 | 核心目标 | 当前状态 |
| :--- | :--- | :--- |
| **Phase 1** | 双态无缝画布、共享底池、`window.wb` 桥接、L1/L2/L3 锁边界、框内预协商与窗口多轮对话迭代 | ✅ 已在研究型 Demo 落地 |
| **Phase 2（阶段 A）** | 去中心化递归 `Space`、`ScopedPool` 词法作用域底池与外部网页非侵入分层导入（`POST /api/spaces/import-url`） | ✅ 已在研究型 Demo 落地（待进一步泛化 SPA / XHR / History 代理） |
| **Phase 3（阶段 B）** | Electron `WebContentsView` / Tauri Multi-Webview 桌面多宿主、本地后端 Worker、`wb.ai` 与静默层 FTS5 唤醒 | 🚧 规划中（规范已定稿） |
| **Phase 4（阶段 C）** | `SpaceRecipe` URL 自动唤醒、三档脱敏 `Seed` 灵感社区导出与 GitHub URL 蒸馏嫁接 | 🚧 规划中（规范已定稿） |
