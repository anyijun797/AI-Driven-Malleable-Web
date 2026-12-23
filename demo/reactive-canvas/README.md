# Reactive Canvas 研究型 Demo（集成复刻 English Test 练习室）

基于 [architecture_design.md](../../docs/architecture_design.md)（v1.3）与 [development_doc.md](../../docs/development_doc.md)（v1.4）构建的零外部依赖本地研究型 Demo。

本 Demo 在纯净无缝的自由画布之上，完整复刻并嵌入了 `<path-to-english-test>/app` 的 **「仿真习题练习室」主窗口**（只读自包含题库与 7 题型判分逻辑，零修改原项目），并完整落地 **共享状态驱动（类 Kubernetes + `etcd`）+ 三层跨窗口操控取舍与 🔒 锁边界（L1/L2/L3）+ 框内轻量预协商连续对话 + 默认无缝融入同一界面的双态 UI**。

## 启动方式

需要 Node.js 22+（当前环境已验证 Node v24.14.0，无需执行 `npm install`）：

```powershell
cd demo/reactive-canvas
node src/server.mjs
```

启动后在浏览器访问：`http://127.0.0.1:3456`

## 接入 OpenAI 兼容模型（DeepSeek / 通义千问 / OpenAI 等）

方式 A（界面配置，推荐）：
- 点击页面右上角状态圆点或 **⚙ 面板 → 模型**，选择预设模板（DeepSeek / 通义千问 / OpenAI）或填入自定义 `Base URL`、`Model` 与 `API Key`，点击 **测试连接** 后保存即可。Key 仅存本地浏览器 `localStorage`，由本机 `127.0.0.1` Node 服务代理转发以规避浏览器跨域。

方式 B（环境变量启动）：
```powershell
$env:OPENAI_BASE_URL = "https://api.deepseek.com/v1"
$env:OPENAI_API_KEY = "sk-你的密钥"
$env:OPENAI_MODEL = "deepseek-chat"
node src/server.mjs
```

未配置真实 Key 时，内置 **Mock 导演模式** 同样已接入练习室共享底池上下文（`practice_timer` / `practice_context` / `practice_errors`）与 `WorldManifest` 信号目录。

## 核心架构演示与验证路线

1. **共享底池与确定性信号直达（0 延迟 / 0 LLM Token）**：
   - 练习室计时器（`pool.practice_timer`: `elapsedSec` / `paused` / `resetAt`）、当前真题（`pool.practice_context`）与错题池（`pool.practice_errors`）统一沉入共享底池。
   - `WorldManifest`（`GET /api/world-manifest`）向 AI 实时声明宿主页暴露的控制信号：`local:practice.resetTimer`、`local:practice.togglePause`、`local:practice.nextQuestion`、`local:practice.prevQuestion`、`local:practice.selectQuestion`。
   - 沙箱 `iframe`（`code_slot`）通过 `window.wb.signal.emit(...)`、`window.wb.signal.subscribe(...)`、`window.wb.pool.query(...)` / `upsert(...)` 与宿主通信；命中 `local:practice.*` 的确定性控制直达 `POST /api/signal/emit`，不经过大模型回合。
2. **鼠标拉框 → 框内轻量预协商连续对话**：
   - 在画布空白处按住鼠标左键拖出选区并松手，直接在选区内部弹出输入框：
     - 简单需求（如 `"解析这道题的逻辑"`、`"生成实时统计可视化"`、`"汇总错题"`）一轮直接生成；
     - 涉及跨窗口操控、未暴露能力或锁定主窗口取舍的请求（如 `"把左侧练习室计时器改成醒目提醒并加控制面板"`）会就地展开 **方案对齐** 多轮对话视图，支持连续追问并由用户拍板选择 **L1 / L2 / L3**。
3. **三层跨窗口操控取舍与 🔒 锁定语义边界**：
   - **L1（首选 · 共享底池与暴露信号）**：生成消费 `window.wb.signal.emit` 与 `window.wb.pool` 的伴随 `code_slot`，完全不触碰主窗口。
   - **L2（锁下无损外挂补丁）**：即使 `blk_practice_room` 处于 🔒 锁定状态也允许挂载 `OverlayPatch`（原件规格字节级完全不动）；删除对应子窗口或回退到子窗口创建前帧时自动摘除补丁并 100% 复原，也可通过卡片角标 `🧩 ×N` 手动摘除。
   - **L3（显式解锁升级主窗口与快照回滚）**：`blk_practice_room` 处于 🔒 锁定时，任何 L3 升级请求都会被服务端物理拦截（返回 **HTTP `423`**）；点击锁按钮显式解锁后可升级并自动留存 `MainWindowSnapshot`，随后可通过边缘控件 `⏪` 或 `/api/blocks/rollback-snapshot` 一键回滚（即使重新锁定也允许用户回滚）。
4. **默认无缝统一界面 vs 修改模式（`Alt+E`）**：
   - **默认使用态**：隐藏独立窗口标题栏、阴影、重边框与常驻控制按钮，所有板块无缝融入同一页面；
   - **修改态 / 边缘浮现**：点击右上角 **`✎ 修改模式`**（或按快捷键 **`Alt+E`**），或悬停/点击区块右上角边缘热点 `•••` 选中区块时，浮现窗口边界、拖拽移动标题栏、缩放手柄、🔒 锁开关、L2 `🧩 ×N` 外挂角标与 L3 `⏪` 快照回滚按钮。点击空白画布或按 `Escape` 可退出选中态。

## 核心后端接口概览

| 端点 | 用途 |
| :--- | :--- |
| `GET /api/state` | 获取完整公开状态（含 `pool`、`worldManifest`、`overlayPatches`、`blockSnapshots`） |
| `GET /api/world-manifest` | 获取实时 `WorldManifest`（底池表目录与宿主页暴露信号） |
| `POST /api/signal/emit` | 确定性信号直达总线（0 LLM Token，即时驱动 `local:practice.*`） |
| `POST /api/practice/timer` | 练习室计时器原子同步（含 `paused` 与 `baseResetAt` 陈旧 `tick` 防护） |
| `POST /api/pool/query` / `/api/pool/upsert` | 供 `window.wb.pool` 实时查询与合并写入底池（对象表浅合并、数组表按 `id` 更新） |
| `POST /api/negotiate` / `/api/negotiate/commit` | 框内轻量预协商多轮对齐与 L1 / L2 / L3 分支拍板提交（L3 锁下返回 HTTP `423`） |
| `POST /api/overlay-patches/remove` / `DELETE /api/overlay-patches/:id` | 显式摘除 L2 无损外挂补丁 |
| `POST /api/blocks/upgrade` / `/api/blocks/rollback-snapshot` | 直接 L3 主窗口升级（锁下 `423` 拦截）与升级前快照回滚 |
| `GET/POST/DELETE /api/blocks/:id/chat`（及 `POST /api/blocks/chat`） | 单窗口多轮对话迭代（保留完整历史、源码上下文、脚本报错修复与每轮快照撤销；锁下返回 `423`） |
| `POST /api/user-action` / `/api/rollback` / `/api/turn` | 用户主权操作、场景帧时间轴回溯与 AI 导演推演回合 |

## 导入未修改的外部网页（阶段 A：以 `English Test` 为验证靶标）

无需改动 `<path-to-english-test>/` 下任何一行文件。另开一个终端以不同端口启动原版 `English Test` Web 服务：

```powershell
cd "<path-to-english-test>/app"
$env:PORT = "4173"
node server.js
```

回到 `http://127.0.0.1:3456`，点击左上角 **`🌐 导入网页`**，输入 `http://127.0.0.1:4173`（分层策略选“自动判定”），即可体验：
- **L3 原壳包裹（`host_app`）**：经本机内存级非侵入反向代理 `/proxy/<proxyId>/` 保留完整原应用交互与状态，零修改原磁盘文件；
- **首屏克制拆出 2–4 个核心窗** + 次要导航/主题/标签自动沉入底部**呼吸胶囊坞**；
- **L1 伴生与词法作用域子 `Space`**：在 `host_app` 旁划区召唤伴生控制面板（0 Token 直达 `local:hostApp.*`），点击顶栏 **`↳ 子空间`** 或区块 **`↳`** 派生共享父底池的同构子 `Space`（独立根 `Space` 间 100% 物理隔离）。

## 运行自动化测试

```powershell
node --test demo/reactive-canvas/tests/reactive-canvas.test.mjs
```
