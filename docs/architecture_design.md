# 本地优先可塑应用引擎（Malleable Fractal Workbench）架构设计文档

> **文档版本**：v1.3  
> **状态**：正式定稿  
> **定位**：面向个人自由定制与社区灵感流转的本地优先、分形可塑应用引擎规范  
> **v1.1 升级要点**：确立「功能型（Forge）+ 交互任务型（Reactive）」双模态画布范式，新增交互任务型画布核心模型、结构化场景编排与局部代码兜底机制、用户绝对编排话语权及跨信号交互规范。  
> **v1.2 升级要点**：确立类 Kubernetes + `etcd` 共享状态驱动原则与 `WorldManifest` 主窗口能力自省契约（确定性控制 0 延迟、0 Token 直达底池与主窗口）；定义三层跨窗口操控取舍与 🔒 锁定语义边界（L1 共享底池与信号 / L2 锁下无损外挂且随子窗口生灭自动复原 / L3 锁下物理拦截与解锁升级快照回滚）；新增框内轻量预协商多轮对话工作流；升级默认态为去窗口化的无缝统一界面呈现，仅在修改态或边缘悬停/选中时浮现边界与操控控件。  
> **v1.3 升级要点**：升级产品形态为**可塑工作台外壳（Malleable Web Shell）**，抽离独立 `Local Kernel Daemon` 与多宿主 `HostAdapter` 分层（优先同壳多宿主 Electron `WebContentsView` / Tauri Multi-Webview）；确立去中心化递归分形 **`Space`** 节点（取消硬编码特权主应用）与基于 `parentSpaceId` 的**词法作用域底池（Scoped Pool）**（同父兄弟共享父池、子级保有私有视图池、独立根物理隔离）；定义页面级常驻宿主 Agent（双速编排）、外部网页分层导入流水线（Hybrid Import Pipeline：L1/L2/L3）与 `SpaceRecipe` 配方机制；沉淀空间微交互规范（对齐避让、`Shift` 磁吸拼接、Canvas 丝绸信号流光、呼吸胶囊）；新增以未修改的 `English Test` Web 工具为首个外部网页导入靶标的验证推演。

---

## 1. 文档概述与范式定位

### 1.1 背景与愿景

传统软件的功能在发布时即被开发者硬编码固定，用户只能被动适应软件预设的工作流；而当前的“AI 生成网页 / 低代码工具”虽然降低了创建页面的门槛，但大多停留在**一次性生成静态独立页面**的层面，功能之间彼此孤立、界面随着多次修改迅速熵增、临时需求无法无损沉淀。

本架构旨在定义一种全新的 AI 交互与软件构建范式——**本地优先的分形可塑个人应用引擎（Local-First Fractal Malleable Workbench）**：
- **活体编译器**：用户通过选区与自然语言描述，由 AI 现场生成并固化前后端功能单元，平时运行零模型开销、零延迟；
- **通用宿主底座**：软件不再是功能写死的成品外壳，而是一个拥有互通底池的统一宿主，所有界面与逻辑在其上按需生长；
- **分形可塑与静默记忆**：支持工作区无限递归嵌套、支持不污染主界面的“临时改线”，并将一次性能力与架构实现文档冷存至“静默层”随时唤醒；
- **灵感嫁接社区**：社区流转的不是死板的代码包与环境配置，而是可被 AI 读取并在本地底池中重新生长的“灵感种子”。
- **造物与导演双核画布**：除按需构建并固化功能外，系统内的任意工作区或划定区域均可承载持续性的交互任务——由 AI 响应用户输入与底池信号自主改写编排画布内容与动态输入槽，而用户始终保有对编排结果的绝对话语权。
- **可塑工作台外壳（Malleable Web Shell）**：不强迫用户从零重造日常工具页，而是寄生在现有高频常用网页之上提供自定义空间与跨站底池联动——默认以 L1 磁吸伴生方式不破坏原网页与登录态，按需叠加 L2 可逆缝合补丁，并将任意外部网页按复杂度分层重塑为可编排的 `Space`。

### 1.2 核心设计原则

1. **高度自定义优先，不求死板复现**：共享素材与指令的核心价值在于传递功能想法与设计灵感，而非在另一台机器上复刻一模一样的界面；AI 应结合接收者本机的底池数据与环境现场嫁接生长。
2. **词法作用域底池互通（同父共享、跨根隔离）**：所有数据由页面底池全权持有，底池按 `Space` 树形成词法作用域——**跨页面是否共享同一底池，仅取决于它们是否在同一父页面（`parentSpaceId`）下创建**。同父兄弟页面共享父级底池以消除孤岛并实现实时联动，子页面同时保有局部私有底池承载视图交互态，而独立根页面之间默认天然物理隔离。
3. **表现形式与交互模态不受限**：不对自定义区域做组件库级的死板限制；凡用户划区所需的任意形态（自定义视窗、滚轮缩放/切帧、Canvas/WebGL、快捷键驱动面板等），均以原生交互槽完整开放。
4. **本地宿主优先与前后端一体化**：以桌面本地宿主为首要载体，允许生成并固化本地后端脚本与系统工具调用；安全边界不重造轮子，直接沿用通用 Agent 的权限授权范式，由用户在定义功能时明确划定。
5. **优化定制方式，根治界面熵增**：重心在于革新“人如何定制和演化应用”，而非改变 AI 对话本身；通过“表层常驻 + 临时改线 + 静默层”三态机制与默认无缝融合的统一界面呈现，让高频能力固化、临时改造无损退场且永不丢失经验，同时消除多窗口割裂感。
6. **功能构建与交互导演双模态共生，用户掌绝对话语权**：画布既可用于构建确定性工具，也可被赋予持续交互使命实现“人机二维空间状态机”；交互编排以结构化场景演化为主、局部自由代码为辅，且用户通过硬锁、空间覆盖、即时规则改写与帧回溯对画布保持绝对控制权。
7. **共享状态驱动与三层跨窗口边界（类 Kubernetes + `etcd` 原则）**：共享业务状态统一沉入底池作为唯一事实源，主窗口通过 `WorldManifest` 声明可确定性操控的暴露信号，沙箱子窗口点击控制按钮 0 延迟、0 LLM Token 直达底池与主窗口；跨窗口联动严格区分 **L1（底池与暴露信号） / L2（锁下无损外挂、随子窗口生灭复原） / L3（解锁后显式升级主窗口与快照回滚）** 三层边界，复杂或有歧义的跨区需求先在框内轻量多轮预协商对齐后再由用户拍板。
8. **去中心化递归 `Space`、常驻宿主 Agent 与外部网页分层导入**：顶层页面与任意打开的子页面皆为完全同构的 `Space` 节点，取消硬编码的特权主应用；每个 `Space` 底层常驻双速宿主 Agent（0-LLM 确定性即时联动 + 按需 LLM 编排与底部呼吸胶囊轻量提示），并支持通过分层导入流水线（Hybrid Import Pipeline）将外部网页无损拆窗、重塑或包裹为 `host_app`。

### 1.3 范式对比

| 对比维度 | 传统预制软件 | 传统 AI 生成网页 / 低代码 | 本架构（可塑分形工作台） |
| :--- | :--- | :--- | :--- |
| **功能来源** | 开发者预制写死 | 一次性生成完整单页 Demo | 宿主底座按需划区生长，或分层导入包裹现有外部网页 |
| **运行时特征** | 确定性代码，0 AI 延迟 | 每次重生成慢且不稳定，或成死网页 | AI 负责“编译意图”，固化后 0 延迟确定性运行 |
| **人机交互模态** | 固定表单、菜单与页面流 | 一维聊天气泡流或静态单页 | **双模态画布**：确定性功能构建（Forge）+ 响应式任务画布（Reactive）二维演进 |
| **跨功能关系** | 封闭黑盒或固定接口 | 页面之间互相孤立 | **词法作用域底池**（同父共享、跨根隔离）+ 双通道信号总线 + 入口焦点继承 |
| **结构深度** | 固定菜单与页面树 | 扁平单页或简单路由 | **去中心化递归 `Space`**（无特权主应用，任意节点可派生同构子 `Space`） |
| **临时需求处理** | 无法临时改线 | 越改越乱或推倒重写 | **临时微工具 / 临时改线补丁**，用完无损撤回并沉入静默层 |
| **交互自由度** | 固定交互逻辑 | 受限于通用组件库与模板 | 混合布局 + 原生自由表面（视窗、滚轮、快捷键全开放） |
| **社区分享物** | 二进制安装包 / 源码库 | 完整 Prompt + 固定源码 | **灵感种子（Seed）**：意图 + 素材 + 演示，本地嫁接再生 |

---

## 2. 总体分层架构

系统自顶向下分为四个核心层次：多宿主混合空间外壳层、去中心化递归 `Space` 节点与三态功能层、独立本地内核守护进程层、常驻宿主 Agent 与网页导入/灵感引擎层。

```mermaid
flowchart TD
    subgraph L1["1. 多宿主混合空间外壳层 (HostAdapter & Spatial Shell)"]
        Adapters["多宿主适配 (Electron WCV / Tauri Webview / Chrome / VS Code)"]
        Layout["混合布局 (平铺 / 自由画布 / 悬浮层 / 磁吸拼接)"]
        FX["空间微交互 (对齐避让 / Canvas 丝绸流光 / 底部呼吸胶囊)"]
        Router["递归 Space 路由器 (钻取面包屑 / 多标签 / 内嵌 / 独立窗)"]
    end

    subgraph L2["2. 去中心化递归 Space 节点与三态功能层 (Fractal Space & Lifecycle)"]
        Space["同构 SpaceNode (无特权主应用，统一支持 forge / reactive / hybrid)"]
        HostApp["外部包裹表面 (host_app，保留原壳与登录态)"]
        Pinned["表层常驻态 Surface (前端固化 + 本地后端)"]
        Reactive["交互任务型画布 Reactive Canvas (使命契约 + ScenePatch + code_slot)"]
        Ephemeral["临时在场态 (临时微工具 / L2 无损外挂补丁)"]
        Silent["静默层 / 呼吸胶囊 (零UI / 零运行 / 冷存代码与架构文档)"]
        Pinned <-->|"高频转正 / 低频沉降"| Silent
        Ephemeral -->|"用完沉降 / 相似唤醒"| Silent
        Reactive -->|"一键提取固化"| Pinned
        Space --- HostApp
    end

    subgraph L3["3. 独立本地内核守护进程层 (Local Kernel Daemon)"]
        Files["本地授权文件卷 (Files & Streams)"]
        ScopedDB["树形词法作用域底池 (ScopedPool: 父共享 + 子局部 + 跨根隔离)"]
        Bus["双通道信号总线 (local:* 隔离 / global:* 穿透)"]
        Manifest["动态世界清单 WorldManifest (实时自省，零硬编码应用)"]
    end

    subgraph L4["4. 常驻宿主 Agent、网页导入与安全边界层 (Resident Agent & Importer)"]
        Agent["页面级常驻宿主 Agent (双速编排: 0-LLM 快轨 + 按需 LLM 慢轨)"]
        Importer["外部网页分层导入器 (Hybrid Import: L1拆窗 / L2重塑 / L3包裹)"]
        Inspire["空间配方与灵感引擎 (SpaceRecipe / Seed / GitHub 嫁接)"]
        Sandbox["通用 Agent 安全边界 (权限差分确认 / 白名单 / L3 物理锁拦截)"]
    end

    L1 --> L2
    L2 -->|"window.wb 运行时桥接"| L3
    L4 -->|"读写清单 / 合成 ScenePatch"| L2
    L4 -.->|"读取作用域与索引"| L3
```

### 各层职责边界

1. **多宿主混合空间外壳层（`HostAdapter` & Spatial Shell）**：以桌面同壳多宿主（Electron `WebContentsView` / Tauri Multi-Webview）为首选载体，通过统一 `HostAdapter` 协议抽象后续扩展 Chrome / VS Code 薄壳桥接插件；管理平铺/自由画布/悬浮混合布局、磁吸拼接、60fps Canvas 丝绸信号流光、底部呼吸胶囊坞、输入焦点仲裁与递归 `Space` 路由栈。
2. **去中心化递归 `Space` 节点与三态功能层**：取消特权硬编码主应用，顶层页与子页皆为同构 `SpaceNode`，统一承载功能构建型（`forge`）、交互任务型（`reactive`）或混合态（`hybrid`）表面，支持包裹未修改外部网页的 `host_app` 节点，并维护“表层常驻—临时在场—静默沉睡/呼吸胶囊”三态升降级机制。
3. **独立本地内核守护进程层（`Local Kernel Daemon`）**：脱离具体 UI 宿主独立运行，提供统一 HTTP/WS 协议服务；维护基于 `parentSpaceId` 的树形 `ScopedPool` 词法作用域底池、双通道信号路由、本地授权文件卷及动态生成的 `WorldManifest`。
4. **常驻宿主 Agent、网页导入与安全边界层**：每个 `Space` 底层常驻双速宿主 Agent（快轨 0-LLM 确定性联动，慢轨响应划区召唤与按需呼吸胶囊提示）；内置 Hybrid Web Importer 分级无损解析导入外部网页，所有前后端能力与外部配方均在通用 Agent 权限沙箱与 L1/L2/L3 锁边界内受控运行。

---

## 3. 核心概念与数据模型规范（Schemas）

本地宿主持久化存储的核心对象由五大结构化实体构成，全部以明文元信息 + 独立产物目录的方式保存在本地工作区存储中，天然兼容本地快照与版本回滚。

```typescript
/**
 * 1. 工作区（分形容器节点；v1.3 起已由去中心化递归节点 SpaceNode 泛化取代，保留本接口作演进对照）
 */
export interface Workspace {
  id: string;
  name: string;
  /** instance: 专属唯一实例；template: 供同类数据项复用的共享模板 */
  kind: "instance" | "template";
  /** forge: 功能构建型工作区；reactive: 交互任务型画布工作区 */
  canvasMode: "forge" | "reactive";
  layoutMode: "tiling" | "canvas" | "hybrid";
  /** 平铺切分树节点 + 自由画布坐标 + 悬浮层定义 */
  layoutTree: LayoutNode;
  surfaceIds: string[];
  /** 当 canvasMode === "reactive" 时，定义该画布持有的长期交互使命 */
  missionContract?: MissionContract;
  /** 若由父级跳转进入，定义期望接收的入口焦点数据结构说明 */
  entryContextSchema?: Record<string, string>;
  /** 指向来源父工作区与触发表面（根节点为空） */
  parentRef?: {
    workspaceId: string;
    surfaceId: string;
  };
}

/**
 * 2. 自由表面（前后端一体的功能承载单元）
 */
export interface Surface {
  id: string;
  title: string;
  /** forge: 固化型功能表面；reactive: 局部划定的交互任务型画布表面 */
  surfaceMode: "forge" | "reactive";
  missionContract?: MissionContract;
  intentSpec: {
    promptHistory: string[];       // 历次创建与增量改造的自然语言记录
    referenceAssets: string[];     // 拖入的参考图、样式卡、样本文件相对路径
    seedOrigin?: string;           // 若经社区或 GitHub 灵感嫁接生成，记录溯源 ID
  };
  /** 安全边界：沿用通用 Agent 范式，在定义与扩权时由用户显式勾选确认 */
  permissions: PermissionPolicy;
  frontend: {
    entryFile: string;             // 固化后的前端入口文件 (HTML/JS/CSS)
    /** 声明该表面在使用态下主动接管的原生输入模态 */
    captures: Array<"wheel" | "keyboard" | "drag" | "pointer">;
  };
  /** 可选的本地后端逻辑固化配置 */
  backend?: {
    runtime: "python" | "node" | "shell";
    actions: Record<string, {
      entryFile: string;
      description: string;
      timeoutSec?: number;
    }>;
  };
  signals: {
    emits: Record<string, string>; // 对外广播信号名及其数据语义（写入世界清单）
    subscribes: string[];          // 订阅的信号主题列表
  };
  /** 分形嵌套入口：点击或触发后进入同构子工作区 */
  childWorkspaceLink?: {
    workspaceId: string;
    openMode: "drill" | "tab" | "window" | "embed";
    passContextExpr?: string;      // 跳转时透传的焦点数据表达式
  };
  activeVersion: string;
  snapshots: VersionSnapshot[];
}

export interface PermissionPolicy {
  pool: "read" | "read-write";
  fsRead: string[];                // 授权只读的本地目录白名单
  fsWrite: string[];               // 授权可写的本地目录白名单
  runCommands: string[];           // 允许执行的命令/运行器，如 ["python", "ffmpeg"]
  network: "none" | "allowlist" | "full";
  networkAllowlist?: string[];
}

export interface VersionSnapshot {
  versionId: string;
  createdAt: string;
  promptSummary: string;
  frontendBundleDir: string;
  backendBundleDir?: string;
}

/**
 * 3. 静默层能力单元（冷存的临时工具与改线补丁）
 */
export interface DormantCapability {
  id: string;
  /** ephemeral-tool: 独立临时浮窗工具；rewire-patch: 挂载于现有表面或总线的无损改线补丁 */
  mode: "ephemeral-tool" | "rewire-patch";
  summary: string;                 // 语义摘要，供 AI 优先检索匹配与用户命令板搜索
  /** 简明架构实现文档：记录设计意图、改动位置、依赖底池表与信号接线方式 */
  architectureDoc: string;
  codeBundlePath: string;          // 冷存的前端/后端/补丁源码目录
  /** 若为临时改线补丁，记录曾挂载的目标表面或信号通道提示 */
  targetHint?: {
    surfaceTitlePattern?: string;
    signalTopics?: string[];
  };
  permissions: PermissionPolicy;   // 上次执行时确认的安全边界
  usageStats: {
    callCount: number;             // 累计唤醒次数（用于触发转正推荐）
    lastUsedAt: string;
  };
}

/**
 * 4. 互通底池与世界清单（实时自省视图）
 */
export interface WorldManifest {
  poolFilesSummary: Array<{
    volumeId: string;
    rootPath: string;
    fileTypeStats: Record<string, number>;
  }>;
  tables: Array<{
    tableName: string;
    columns: Record<string, string>;
    rowCount: number;
  }>;
  /** 共享状态底池实时目录（如 practice_timer、practice_context、practice_errors 等唯一事实源） */
  poolTables: Record<string, {
    kind: "object" | "array";
    fields?: string[];
    count?: number;
    summary?: unknown;
  }>;
  /** 宿主页/主窗口实时自省清单：声明锁状态、版本号与已暴露的确定性控制信号 */
  hostWindows: Array<{
    blockId: string;
    kind: string;
    title: string;
    userLocked: boolean;
    version: number;
    exposedSignals: Array<{
      topic: string;
      description: string;
      payloadSchema: string;
    }>;
    activeOverlayPatchIds: string[];
  }>;
  /** 当前工作区可直接 0 Token 触发的共享信号主题列表 */
  sharedSignals: string[];
  activeWorkspace: {
    id: string;
    name: string;
    entryContext?: Record<string, unknown>;
    surfaces: Array<{
      id: string;
      title: string;
      emits: Record<string, string>;
      subscribes: string[];
      actions: string[];
    }>;
  };
  dormantIndexCount: number;       // 静默层可用索引数量
}

/**
 * 5. 灵感种子（社区流转单元：不含私人数据，不强制复现环境）
 */
export interface Seed {
  id: string;
  granularity: "surface" | "workspace" | "tree";
  title: string;
  intentSummary: string;           // 提炼后的核心问题、交互理念与设计思路
  assets: string[];                // 脱敏后的通用参考素材（配色、结构样例、示意文本）
  previewMedia: string[];          // 效果截图或交互录屏路径
  capabilityHints: string[];       // 能力需求提示（如 "滚轮逐帧"、"本地音频转写"）
  childrenSeeds?: Seed[];          // 当粒度为 tree 时，递归描述子工作区结构思路
}

/**
 * 6. 交互任务型画布核心模型（Reactive Canvas）
 */
export interface MissionContract {
  id: string;
  goalPrompt: string;              // 赋予该画布的交互使命与推进规则
  poolReadScopes: string[];        // 允许读取的底池表/文件卷范围
  poolWriteTargets: string[];      // 允许沉淀交互过程状态与结论的底池表
  /** 用户追加的长期编排偏好元指令（如“诊断摘要始终置顶左侧”） */
  orchestrationPreferences: string[];
  /** 外部信号订阅与触发策略 */
  signalTriggers: Array<{
    topic: string;                 // 支持 local:* / global:* / entryContext
    policy: "auto" | "suggest" | "manual";
    debounceMs?: number;
  }>;
  maxAutoRounds: number;           // 信号联动防雪崩轮数熔断上限
}

export interface SceneBlock {
  id: string;
  kind: "content" | "input_slot" | "code_slot" | "status";
  region: { zone: string; order: number; colSpan?: number };
  /** 宿主级硬锁：为 true 时物理禁止 AI 删除、覆盖或移位该区块 */
  userLocked: boolean;
  /** 用户手工编辑或拖拽覆盖标记：AI 下一轮必须尊重当前既成事实 */
  userModified: boolean;
  contentSpec?: Record<string, unknown>;
  inputSlotSpec?: {
    slotId: string;
    inputType: "text" | "choice" | "rating" | "sketch" | "sortable";
    placeholder?: string;
    options?: string[];
  };
  codeSlotBundleDir?: string;      // 仅当 kind === "code_slot" 时挂载局部 Track 2 自由代码
}

export type ScenePatch =
  | { op: "add_block"; block: SceneBlock }
  | { op: "update_block"; blockId: string; patch: Partial<SceneBlock> }
  | { op: "move_block"; blockId: string; region: SceneBlock["region"] }
  | { op: "collapse_block"; blockId: string; collapsed: boolean }
  | { op: "remove_block"; blockId: string }
  | {
      op: "upgrade_block";
      blockId: string;
      upgradeSpec: {
        title?: string;
        capabilityId?: string;
        label?: string;
        signalTopic?: string;
        description?: string;
        contentPatch?: Record<string, unknown>;
      };
    }
  | { op: "set_layout"; skeleton: "single" | "two-col" | "focus-side" | "grid" };

export interface SceneSnapshot {
  frameId: string;
  parentFrameId?: string;
  createdAt: string;
  triggerSummary: string;          // 本帧由哪类输入或外部信号驱动演进
  blocks: SceneBlock[];
  userLayoutOverrides: Record<string, { zone: string; order: number; colSpan?: number; collapsed?: boolean }>;
}

/**
 * 7. L2 生命周期绑定无损外挂补丁（OverlayPatch）
 * 允许在目标主窗口处于 🔒 锁定时挂载，零修改原件源码，随 ownerBlockId 生灭自动摘除复原
 */
export interface OverlayPatch {
  id: string;                      // 如 "ovp_<8hex>"
  tier: "L2";
  targetBlockId: string;           // 被外挂增强的目标主窗口 blockId
  ownerBlockId: string;            // 绑定生命周期的子窗口 blockId
  title: string;
  description: string;
  patchType: "badge_overlay" | "style_hook" | "signal_bridge" | "action_bar";
  overlaySpec: {
    badgeText?: string;
    accentColor?: string;
    bannerText?: string;
    cssVars?: Record<string, string>;
    actionButton?: {
      label: string;
      signalTopic: string;
      payload?: Record<string, unknown>;
    };
  };
  createdAt: string;
}

/**
 * 8. L3 主窗口升级前不可变快照（MainWindowSnapshot）
 */
export interface MainWindowSnapshot {
  snapshotId: string;              // 如 "snap_<8hex>"
  blockId: string;
  frameId: string;
  summary: string;
  createdAt: string;
  blockSnapshot: SceneBlock;       // 升级前 targetBlock 的完整深拷贝
}

/**
 * 9. 框内轻量预协商会话与 L1/L2/L3 分支决策模型（NegotiationSession）
 */
export interface NegotiationSession {
  sessionId: string;
  rect?: { x: number; y: number; w: number; h: number };
  status: "ready_direct" | "negotiating" | "committed";
  needsNegotiation: boolean;
  complexityReason: string;
  targetBlockId?: string;
  targetLocked: boolean;
  messages: Array<{
    role: "user" | "assistant";
    content: string;
    timestamp: string;
  }>;
  recommendedTier: "L1" | "L2" | "L3";
  options: Array<{
    tier: "L1" | "L2" | "L3";
    label: string;
    description: string;
    allowed: boolean;
    requiresUnlock: boolean;
    blockedReason?: string;
  }>;
  chosenTier?: "L1" | "L2" | "L3";
}

/**
 * 10. 去中心化递归分形空间节点（SpaceNode）
 * 无论顶层页面还是窗口打开的子页面，均为完全同构的 SpaceNode，不再存在硬编码特权主应用
 */
export interface SpaceNode {
  id: string;
  /** 父 Space ID；根节点为 null（决定词法作用域底池共享边界） */
  parentSpaceId: string | null;
  /** 所属根 Space ID；独立根 Space 间天然物理隔离 */
  rootSpaceId: string;
  title: string;
  kind: "instance" | "template";
  canvasMode: "forge" | "reactive" | "hybrid";
  poolBinding: ScopedPoolBinding;
  residentAgent: ResidentHostAgentSpec;
  blocks: SceneBlock[];
  /** Shift 磁吸无缝拼接组（持久化贴边融合关系） */
  fusedGroups: Array<{ groupId: string; blockIds: string[] }>;
  /** 沉入底部呼吸胶囊坞的静默区块 ID 列表 */
  silentBlockIds: string[];
  /** 若由外部网页导入生成，记录来源 URL 与分层等级 */
  importedSource?: {
    url: string;
    tier: WebImportTier;
    recipeId?: string;
    importedAt: string;
  };
  entryContextSchema?: Record<string, string>;
  parentTriggerBlockId?: string;
}

/**
 * 11. 词法作用域底池契约（PoolScope & ScopedPoolBinding）
 * 跨页面是否共享同一底池，仅取决于它们是否在同一 parentSpaceId 下创建
 */
export type PoolScope = "auto" | "local" | "parent" | "root";

export interface ScopedPoolBinding {
  /** 当前 Space 专属局部私有底池（承载视图交互态、滚动/筛选/草稿等私有状态） */
  localPoolId: string;
  /** 指向父级共享底池 ID；同父兄弟共享同一父池，根节点为 null */
  parentSharedPoolId: string | null;
  /** 所属根树 ID，用于强校验跨根物理隔离 */
  rootPoolId: string;
  /** 读查找顺序：局部 -> 父共享 -> 祖先共享（严禁跨根读取） */
  readOrder: ["local", "parent", "ancestors"];
  /** 写归属纪律：业务实体写父/自身共享池，视图交互态写子级局部池 */
  writePolicy: {
    domainEntities: "parent_or_self_shared";
    viewState: "local";
  };
}

/**
 * 12. 页面级常驻宿主 Agent 规范（双速编排）
 */
export interface ResidentHostAgentSpec {
  spaceId: string;
  /** 快轨：0-LLM 确定性即时联动的底池/信号主题列表 */
  fastPathTopics: string[];
  /** 慢轨：按需 LLM 编排与轻量提示策略 */
  slowPathPolicy: "on_summon" | "capsule_hint" | "auto_debounced";
  maxAutoRounds: number;
}

/**
 * 13. 外部网页分层导入类型与计划（Hybrid Import Pipeline）
 */
export type WebImportTier = "L1_doc_split" | "L2_schema_reshape" | "L3_host_app_wrap";

export interface WebImportPlan {
  sourceUrl: string;
  tier: WebImportTier;
  captureSummary: {
    title: string;
    detectedKind: "document" | "data_form" | "heavy_app";
    regionsCount: number;
    hasAuthOrStatefulJs: boolean;
  };
  /** 克制拆出的核心窗口（严格建议 2–4 个，防止导入即熵增） */
  coreBlocks: SceneBlock[];
  /** 自动沉入底部呼吸胶囊坞的次要导航、工具栏与低频模块 */
  silentCapsules: Array<{
    id: string;
    title: string;
    summary: string;
    sourceSelector?: string;
  }>;
  /** 抽取出写入父级/当前 Space 共享底池的初始实体数据 */
  poolSeed: Record<string, unknown>;
  /** 仅 L3_host_app_wrap 启用：原网页宿主桥接声明 */
  hostAppBridge?: {
    url: string;
    preserveSession: boolean;
    exposedSignals: Array<{ topic: string; description: string; payloadSchema: string }>;
    bridgeMode: "non_invasive_l1" | "reversible_l2_stitch";
  };
}

/**
 * 14. 多宿主适配器契约（HostAdapterContract）
 */
export interface HostAdapterContract {
  adapterId: string;
  hostKind: "electron-wcv" | "tauri-webview" | "browser-shell" | "chrome-ext" | "vscode-webview";
  /** 指向独立 Local Kernel Daemon 的 HTTP/WS 端点 */
  kernelEndpoint: string;
  capabilities: {
    nativeMultiWebview: boolean;
    sessionIsolation: boolean;
    globalEscapeShortcut: boolean;
    localFsBridge: boolean;
  };
}

/**
 * 15. 空间配方（SpaceRecipe）
 * 按 URL / 域名规则自动唤醒绑定好的空间排布、导入策略与伴生窗模板
 */
export interface SpaceRecipe {
  recipeId: string;
  title: string;
  urlPatterns: string[];
  defaultImportTier: WebImportTier;
  autoWake: boolean;
  companionTemplates: Array<{
    title: string;
    kind: SceneBlock["kind"];
    relativePlacement: "left" | "right" | "top" | "bottom" | "capsule";
    intentPrompt: string;
  }>;
  poolMappings: Record<string, string>;
  seedOrigin?: string;
}
```

---

## 4. 全栈运行时与宿主桥接协议（Runtime SDK & Backend Contract）

为确保 AI 现场编写的前后端代码稳定衔接互通底池，同时避免复杂框架带来的生成幻觉，本地宿主向每个 Surface 注入极简、稳定且版本锁定的全局桥接对象 `window.wb`。

### 4.0 共享状态驱动原则（类 Kubernetes + `etcd` 原则）

系统对跨窗口共享业务数据严格遵循**“数据与视图逻辑分离、共享状态统一沉池”**的类 Kubernetes + `etcd` 协同原则：

1. **底池即唯一事实源（Single Source of Truth）**：
   练习室计时器（`practice_timer`：含 `elapsedSec`、`paused`、`resetAt`、`updatedAt`、`lastAction`）、当前活跃题目（`practice_context.activeQuestion`）、错题池（`practice_errors`）等跨窗口共享状态，均严禁私藏在某一个组件或 `iframe` 的局部内存变量中，必须统一沉入共享底池（Shared Pool）。主窗口与所有伴随子窗口都是围绕底池观测并响应状态变更的视图控制器。*（注：以上 `practice_*` 表为动态声明的领域底池示例，v1.3 内核本身不硬编码任何特定应用表；由导入器、配方或用户在任意 `Space` 内动态声明。）*
2. **宿主能力清单自省（`WorldManifest`）**：
   宿主页/主窗口通过 `WorldManifest` 实时向 AI 声明 `poolTables`（共享底池结构目录）以及 `hostWindows`（每个宿主页/主窗口的 `userLocked` 锁状态、`version` 版本号与 `exposedSignals` 控制信号列表，如 `local:practice.resetTimer`、`local:practice.togglePause`、`local:practice.nextQuestion`、`local:practice.prevQuestion`、`local:practice.selectQuestion` 等）。
3. **沙箱直达与 0 LLM Token 确定性铁律**：
   子窗口 `code_slot` 在沙箱 `iframe` 内隔离运行，禁止直接穿透 DOM 操作主窗口；当用户点击子窗口中的确定性控制按钮（如“重置计时器”、“暂停/继续”、“下一题”）时，子窗口通过 `window.wb.signal.emit(...)` 与 `window.wb.pool.*` 经宿主桥接 **0 延迟、0 LLM Token** 直接作用于共享底池与主窗口。**严禁将确定性控制按钮的点击事件误路由给大模型回合**。

### 4.1 前端运行时桥接 API（`window.wb`）

所有前端逻辑（无论是 DOM、Canvas、WebGL 还是自定义滚轮视窗）均通过以下六组原语与系统通信：

```typescript
interface WorkbenchBridge {
  /** 1. 词法作用域底池读写（options.scope 默认 "auto"：读沿 local→parent→ancestors，业务实体写父/自身共享池） */
  pool: {
    listFiles(filter?: { ext?: string[]; volumeId?: string }): Promise<PoolFileMeta[]>;
    readFile(fileId: string, mode: "text" | "arrayBuffer" | "streamUrl"): Promise<string | ArrayBuffer>;
    query<T = Record<string, unknown>>(
      table: string,
      filter?: Record<string, unknown>,
      options?: { scope?: PoolScope }
    ): Promise<T[]>;
    upsert(
      table: string,
      record: Record<string, unknown>,
      options?: { scope?: PoolScope }
    ): Promise<{ id: string }>;
  };

  /** 2. 双通道信号总线 */
  signal: {
    /** local:* 仅在当前工作区内部流转；global:* 穿透全部分形层级 */
    emit(topic: string, payload: unknown): void;
    subscribe(topic: string, handler: (payload: unknown) => void): () => void;
    getLatest(topic: string): unknown;
  };

  /** 3. 分形入口焦点 */
  context: {
    /** 获取父工作区跳转进来时传入的上下文焦点对象 */
    get<T = Record<string, unknown>>(): Promise<T | null>;
  };

  /** 4. 本地后端执行器调用（经宿主权限护栏校验） */
  action: {
    run<T = unknown>(
      actionName: string,
      payload?: Record<string, unknown>,
      callbacks?: {
        onProgress?: (percent: number, message?: string) => void;
        onLog?: (line: string) => void;
      }
    ): Promise<T>;
  };

  /** 5. 分形空间导航（打开子 Space 时自动绑定 parentSpaceId 并继承父级共享底池） */
  nav: {
    open(
      childSpaceId: string,
      options?: {
        mode?: "drill" | "tab" | "window" | "embed";
        context?: Record<string, unknown>;
      }
    ): Promise<void>;
    back(): Promise<void>;
  };

  /** 6. 交互控制权声明 */
  input: {
    setCapture(options: {
      wheel?: boolean;
      keyboard?: string[] | "all";
      drag?: boolean;
    }): void;
  };
}
```

> **设计考量**：将运行时 API 压缩在 6 个直白的子命名空间内，AI 无需学习第三方状态库或复杂 RPC 协议，即可一次性写出可联动、支持流式预览和本地后端调度的完整交互界面。

### 4.2 本地后端执行器契约（Backend Worker Contract）

当 Surface 挂载本地后端动作（如 Python 数据处理、FFmpeg 媒体切分、本地 Git 扫描等）时，宿主通过受控子进程（Worker）执行：
1. **环境注入**：宿主启动脚本时注入标准环境变量：
   - `WB_POOL_DB_PATH`：本地共享数据库访问路径（只读或读写凭证由权限策略决定）；
   - `WB_ALLOWED_READ_DIRS` / `WB_ALLOWED_WRITE_DIRS`：授权目录白名单；
   - `WB_ENTRY_CONTEXT`：序列化后的当前入口焦点 JSON。
2. **标准输入输出协议**：
   - 宿主通过 `stdin` 传入调用参数 JSON；
   - 脚本按行向 `stdout` 输出约定格式的结构化事件（`{"type":"progress","percent":45}`、`{"type":"log","text":"..."}`、`{"type":"result","data":{...}}`）；
   - `stderr` 实时收集用于异常诊断与 AI 自愈。
3. **资源与生命周期保护**：强制应用 `timeoutSec` 超时上限，并在前端 UI 卡片上提供一键强制中止按钮，防止后台死循环脚本拖垮宿主机。

### 4.3 跨窗口操控三层取舍（L1 / L2 / L3）与 🔒 锁定语义边界

当子窗口或新划定区域需要影响或联动已有主窗口（如练习室主面板）时，系统严禁越权篡改主窗口源码，而是依据能力暴露情况与用户 🔒 锁定语义，严格划分为三层操控路径：

| 层级 | 路径名称 | 适用前提 | 主窗口源码/规格改动 | 🔒 锁定时是否允许 | 生命周期与回滚 | 运行期延迟与 Token |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **L1（首选）** | **共享底池 + 已暴露信号** | 所需状态已在底池、或能力已声明在 `WorldManifest.hostWindows[].exposedSignals` | **零改动**（主窗口完全不动） | **允许** | 独立消费底池与信号，随子窗口关闭自然停止交互 | **0 延迟 / 0 Token** |
| **L2（无损外挂）** | **生命周期绑定外挂补丁（`OverlayPatch`）** | 主窗口未暴露该能力（如额外提醒徽标、样式钩子、快捷动作条），且用户不希望改动/解锁原件 | **字节级零修改**（`targetBlock` 的源码、`rect`、`practiceSpec`、`userLocked` 等完全不动） | **允许**（锁下合法无损外挂） | 通过 `ownerBlockId` 强绑定子窗口生灭：删除/关闭子窗口或帧回退移除子窗口时**自动摘除，100% 复原主窗口** | **0 延迟 / 0 Token**（外挂后确定性运行） |
| **L3（显式升级）** | **显式升级主窗口（`upgrade_block`）** | 必须真正修改主窗口源码/定义、变更内部结构或向 `exposedSignals` / `nativeExtensions` 暴露全新原生能力 | **实际变更主窗口定义**（递增 `version` 并写入新能力或 `contentPatch`） | **物理禁止（HTTP `423`）**：必须先由用户显式解锁 | 升级前自动保存不可变 `MainWindowSnapshot`，支持随时一键回滚至升级前快照 | 升级后新能力确定性运行 |

#### L2 与 L3 的核心运行机制与不变量

1. **L2 无损外挂拦截与生灭绑定**：
   - **前端行为与视图外挂**：当用户明确同意走 L2 时，宿主在目标主窗口容器外围挂载独立的 `OverlayPatch` 渲染/代理层（如 `badge_overlay`、`style_hook`、`signal_bridge`、`action_bar`），劫持或叠加视觉提示与动作按钮，原主窗口内部源码与序列化定义字节级不动。
   - **信号拦截器**：在信号总线的 `emit` 与 `subscribe` 之间插入轻量变换或桥接中间件（例如临时对 A 发往 B 的数据流执行过滤、映射或代理转发）。
   - **自动摘除与 100% 复原**：每一条 `OverlayPatch` 强制记录 `ownerBlockId`。只要关联子窗口被用户删除、被 AI 移除、或因场景帧回退离开该子窗口所在帧，宿主**自动卸载并清理全部关联补丁**，同时触发 `local:overlayPatchRemoved` 信号，主窗口瞬间 100% 字节级复原。
2. **L3 物理拦截与不可变快照回滚**：
   - **内核物理阻断**：只要 `targetBlock.userLocked === true`，无论来自预协商提交还是直接升级请求，内核与服务端（`SovereignPatchGuard` 与升级路由）均在协议层物理拒绝（返回 HTTP `423`），绝不允许任何 Prompt 绕过或静默自动解锁。
   - **解锁升级与快照留痕**：用户显式解锁后，宿主先将目标块完整深拷贝保存为不可变 `MainWindowSnapshot`，再执行升级并递增主窗口版本号。后续用户随时可凭 `snapshotId` 一键回滚还原（回滚属于用户主权操作，即使主窗口后续重新加锁仍允许恢复快照）。

---

## 5. 去中心化递归 `Space`、词法作用域底池与常驻宿主 Agent

v1.3 将原有“单一根底池 + 特权主应用”演进为**完全去中心化的递归分形 `Space` 树**：顶层页与任意子页同构，数据共享边界严格由 `parentSpaceId` 词法作用域决定，并由每个 `Space` 底层常驻的双速宿主 Agent 统一编排。

```mermaid
flowchart TD
    subgraph TreeA["根空间树 A (rootSpaceId: sp_root_a)"]
        RootA["Root Space A (parentSpaceId: null)"]
        SharedA[("sharedPool(A) 共享业务底池")]
        ChildA1["Child Space A1 (parentSpaceId: sp_root_a)"]
        LocalA1[("localPool(A1) 私有视图态")]
        ChildA2["Child Space A2 (parentSpaceId: sp_root_a)"]
        LocalA2[("localPool(A2) 私有视图态")]
        GrandA1a["Grandchild Space A1a (parentSpaceId: sp_child_a1)"]
        LocalA1a[("localPool(A1a) 私有视图态")]

        RootA --- SharedA
        RootA -->|"打开子页"| ChildA1
        RootA -->|"打开子页"| ChildA2
        ChildA1 --- LocalA1
        ChildA1 -.->|"共享父池"| SharedA
        ChildA2 --- LocalA2
        ChildA2 -.->|"共享父池"| SharedA
        ChildA1 -->|"递归钻取"| GrandA1a
        GrandA1a --- LocalA1a
        GrandA1a -.->|"沿祖先链只读/继承"| SharedA
    end

    subgraph TreeB["独立根空间树 B (rootSpaceId: sp_root_b)"]
        RootB["Root Space B (parentSpaceId: null)"]
        SharedB[("sharedPool(B) 独立底池")]
        RootB --- SharedB
    end

    TreeA x--x|"跨根天然物理隔离"| TreeB
```

### 5.1 去中心化递归 `Space` 同构原则

1. **取消特权主应用**：系统不再存在类似于旧 Demo 中 `practice_room` 那样硬编码特权地位的“唯一主应用”。无论外部导入的 `host_app`、原生重构的视图窗还是 AI 生成的交互画布，在内核眼里都是平等的 `SceneBlock`。
2. **全层级完全同构**：顶层页与窗口内部打开的任意子页均为同构 `SpaceNode`，统一拥有自由画布、划区召唤入口、对齐/磁吸拼接/Canvas 信号流光/底部呼吸胶囊与底层常驻宿主 Agent。

### 5.2 词法作用域底池共享法则（Scoped Pool）

跨页面是否共享同一底池，**不再依靠人工配表或扁平大一统全局库，而仅取决于它们是否在同一个父页面（`parentSpaceId`）下创建**：

1. **同父共享父池**：`Child A1` 与 `Child A2` 由同一 `Root Space A` 创建（共享相同的 `parentSpaceId`），二者天然挂载同一个 `sharedPool(A)`——A1 中写入或变更业务实体，A2 即可零延迟观测并联动（触发流光与确定性更新）。
2. **读写分离纪律**：
   - **业务实体数据**（题目、笔记、错题、抽取的表记录、导入实体等）默认写入**父级共享底池**（根节点写入自身共享池）；
   - **视图交互态**（筛选条件、滚动位置、展开面板、草稿文本、临时高亮等）默认写入**当前子级局部私有底池（`localPool`）**，避免同一父页下的多个兄弟视窗互抢 UI 状态。
3. **词法查找链与物理隔离**：
   - 缺省读取（`scope: "auto"`）按 `local → parent → ancestors` 词法链逐级解析；
   - 不同 `rootSpaceId` 的独立根页面（例如个人学习空间 vs 工作财务空间）在内核存储与总线层**天然物理隔离**，禁止隐式串读；确需跨根流转时必须由用户显式通过导入/引用或 `global:*` 显式授权通道完成。

### 5.3 页面级常驻宿主 Agent 与双速编排

用户在任意画布位置鼠标框选划区召唤的动作，本质上是向当前 `Space` 底层常驻的宿主 Agent 发送一条**带空间坐标与邻接窗口上下文的召唤请求**。为兼顾零延迟体验与克制防打扰，常驻 Agent 采用**双速编排**：

- **快轨（0-LLM 确定性即时联动）**：订阅 `fastPathTopics` 中的底池变更与暴露信号，直接驱动本地视图重绘、计数刷新、计时器同步与 Canvas 丝绸信号流光，**零 LLM 调用、零网络延迟**。
- **慢轨（按需 LLM 编排与呼吸胶囊提示）**：仅在用户显式划区召唤、框内发起多轮预协商或命中策略条件时启动 LLM 推理；对于低优先级发现或上下文变化建议，优先在画布底部**呼吸胶囊坞**亮起轻量提示而不强行弹窗或覆盖当前布局。

### 5.4 打开形态、导航栈、模板 CoW 与双通道信号防串台

1. **四种打开形态**：点击带有子 `Space` 链接的按钮或交互元素时，支持 **钻取跳转（`drill`，带面包屑导航）**、**多标签页（`tab`）**、**独立桌面窗（`window`）** 与 **画中画内嵌（`embed`）** 四种呈现模式。
2. **入口焦点继承与导航栈**：跳转时通过 `passContextExpr` 传递当前对象焦点（如 `{ itemId: "q_042" }`），子 `Space` 内生成新功能时自动感知 `entryContextSchema`；宿主维护完整导航栈 `{ spaceId, entryContext, scrollAndViewState }`，连续钻取多层后退时精准恢复每一层视窗状态。
3. **实例 vs. 模板与写时复制（CoW）**：专属实例（`kind: "instance"`）改动只作用于自身；共享模板（`kind: "template"`）面向同类对象复用，修改固化时提供“更新至模板（默认）”或“仅特化当前对象（分叉独立实例）”两种选择。
4. **双通道信号防串台**：**`local:*`（层内隔离通道）**仅在同一 `Space` 实例内各表面间广播，跨层级默认不可见，防止同名信号（如 `selectedItem`）串台；**`global:*`（全域穿透通道）**专用于全局播放器进度、任务队列通知等跨窗同步场景（仍受跨根隔离边界校验）。

---

## 6. 功能三态生命周期与静默层机制（Three-Tier Lifecycle & Silent Layer）

为了彻底区分于“生成一次就乱堆按钮的 AI 网页”，所有自定义能力遵循**表层常驻、临时在场、静默沉睡**的三态生命周期管理。

```mermaid
stateDiagram-v2
    [*] --> 表层常驻态: 划区常规锻造并固化
    [*] --> 临时在场态: 发起临时微工具或临时改线

    表层常驻态 --> 静默沉睡态: 低频清理 / 手动收起 (Demote)
    临时在场态 --> 静默沉睡态: 任务完成或关闭浮层 / 撤销改线
    静默沉睡态 --> 临时在场态: AI意图优先命中 / 快捷命令板召回
    临时在场态 --> 表层常驻态: 高频使用触发转正 (Promote)
    静默沉睡态 --> 表层常驻态: 用户显式固定到画布
```

### 6.1 “临时改线”的两种核心形态

1. **临时微工具（Ephemeral Tool）**：
   - 用户输入一次性需求（如“临时帮我把选中的 20 个文件按体积分布画个对比浮窗”）。
   - 系统在主工作区上方以**轻量虚线框悬浮层或临时抽屉**呈现，**绝不修改工作区的 `layoutTree`**。任务结束点击关闭，界面瞬间恢复原状。
2. **临时改线补丁（Ephemeral Re-wire Patch）**：
   - 针对现有界面的临时行为改道（如“临时把主视窗滚轮改成调亮度”或“临时在 A 与 B 之间加一道正则过滤”）。
   - 通过 4.3 节的无损拦截层外挂生效，目标表面角标亮起`临时改线中 [一键还原]`提示；点击还原即刻摘除，原固化代码零修改。

### 6.2 静默层（Silent Layer）的三大铁律

静默层是用户的**个人隐性技能仓库**，与传统回收站有本质区别，必须遵守三条运行时铁律：
1. **零 UI 占用**：沉入静默层的任何能力不在工作区画布或布局树中占据任何空间。
2. **零运行开销**：前端不加载 DOM/JS，后端不启动进程，不注册信号总线监听器，对主应用性能零拖累。
3. **代码与架构实现文档双冷存**：每次临时功能在第一次完成执行并退场时，宿主自动将其**可执行代码包**与AI 提炼生成的**简明架构实现文档（`architectureDoc`）**一并归档冷存，同时仅在内存中维护极轻量的语义索引。架构文档需写明：解决了什么问题、改了哪类表面、读了底池哪张表、如何接线信号。

### 6.3 静默唤醒与升降级演化路径

1. **AI 意图优先检索命中（Primary Lookup）**：
   当用户再次发出临时需求时，锻造引擎在调用模型重写代码之前，**先检索静默层语义索引**：
   - **精准命中**：直接提示“静默层中存在历史能力《XXX》，是否直接热唤醒？”——确认后 0 秒挂载、零重写成本且行为完全一致；
   - **近似命中**：AI 连同旧代码与 `architectureDoc` 一并读取，即便底层数据表字段已发生变化，也能精准做最小增量适配后快速派生。
2. **快捷命令板手动召回**：通过全局快捷键唤起命令板搜索历史静默工具或补丁，按需拉起执行一次，用完继续沉睡。
3. **动态升降级（Promote / Demote）**：
   - 当某静默能力被唤醒次数超过阈值（例如近期唤醒达 3 次以上），宿主提示是否将其**转正（Promote）**为正式固定区域并写入 `layoutTree`；
   - 当常驻表层的某个老旧按钮长期闲置时，用户可将其**沉降（Demote）**入静默层，保持工作台清爽而能力不丢。

---

## 7. 交互任务型画布规范（Reactive Canvas & User Sovereignty）

与“通过自然语言编写并固化稳定功能”的功能型画布不同，**交互任务型画布（Reactive Canvas）**赋予 AI 的是一份**持续演进的交互使命**而非代码开发任务：AI 依据用户在该画布下的输入与底池信号，对整块画布的内容、结构与动态输入槽进行自主改写和重排。

### 7.1 功能型画布 vs. 交互任务型画布（双模态分形同构）

| 对比维度 | 功能型画布（`forge`） | 交互任务型画布（`reactive`） |
| :--- | :--- | :--- |
| **AI 角色** | **构建者（Builder）**：把意图编译成确定性前后端能力并固化 | **导演（Director）**：围绕使命契约，实时组织每一轮信息呈现与人机交互节奏 |
| **用户输出语义** | 对软件形态或逻辑的修改指令 | 交互任务中的实质响应（文本回答、选择、批注、反馈、状态调整） |
| **画布演化方式** | 定稿后稳定不变，0 AI 延迟运行 | 随交互轮次或上下文信号平滑变形，动态划定内容区与下一轮输入槽 |
| **分形承载形态** | 根/子工作区或划定区域（`Surface`） | **完全同构**：既可作为按钮钻取打开的独立子工作区，也可作为普通工作区内的局部划定区域 |

两类画布并非隔离孤岛，而是运行在同一套全域底池、分形路由与信号总线之上。典型工作台往往采用**混合同屏**：左侧为确定性功能型列表或资料看板，右侧划定一块交互任务型画布，双方通过底池与信号实时联动。

### 7.2 混合编排机制：结构化场景补丁为主 + 局部自由代码兜底

为了兼顾**流畅的交互节奏（秒级响应、零白屏闪烁）**与**不设上限的表现力**，交互任务型画布采用两层编排机制：

1. **主轨——结构化场景补丁（`ScenePatch`）**：
   画布内部维护一棵轻量级场景树（由内容块、状态块与动态 `input_slot` 组成）。AI 每轮响应无需推倒重写整页 HTML/JS，而是输出一组增、删、改、折叠或重排区块的 `ScenePatch` 指令，驱动画布在原位平滑增量演进，完整保留人的空间记忆。
2. **兜底轨——局部自由代码槽（`code_slot`）**：
   当 AI 判断当前交互场景中的**某一个特定区块**需要高度定制的可视化或异形交互（如交互式关系拓扑、自定义滚轮视图、Canvas/WebGL 推演沙盘）时，仅针对该区块挂载隔离的自由代码容器，同样自动继承宿主视觉令牌与 `window.wb` 桥接协议；其余区块继续走极速结构化编排。

```mermaid
sequenceDiagram
    actor User as 用户
    participant Canvas as 交互任务型画布 & 话语权守卫
    participant Bus as 底池 & 双通道信号总线
    participant Director as AI 导演引擎

    User->>Canvas: 在动态 input_slot 提交内容 / 触发画布内交互
    Bus-->>Canvas: (或) 外部信号 / Entry Context 变更到达
    Canvas->>Director: 装配 [使命契约 + 底池上下文 + 当前场景帧 + 用户锁定/覆盖状态 + 触发事件]
    Director-->>Canvas: 返回底池增量沉淀 + ScenePatch 补丁 (含可选局部 code_slot)
    Canvas->>Canvas: 话语权守卫校验 (拦截对 userLocked 区块的修改并叠加用户空间覆盖)
    Canvas->>Bus: 将新过程结论写入互通底池，广播关联信号
    Canvas->>Canvas: 平滑重排画布并归档新 SceneSnapshot
```

### 7.3 用户的绝对编排话语权（四项宿主级硬约束）

AI 在交互任务型画布中拥有“编排主动权”，但**用户拥有不可逾越的绝对话语权**。这一原则不由脆弱的 Prompt 祈祷保证，而是由宿主内核在协议与渲染层强制执行：

1. **硬锁保护（Pin / Lock 物理拦截）**：
   用户对画布上任意区块点击锁定后，该区块标记为 `userLocked: true`。宿主在应用 AI 下发的 `ScenePatch` 时，**物理拦截**所有针对锁定区块的删除、覆盖、折叠或强制移位操作，并将拦截事实回灌给下一轮 AI 上下文，要求其围绕锁定区继续编排。
2. **空间意图继承（User Spatial Override）**：
   用户手动拖拽区块位置、调整宽高比例、折叠或删除某块后，宿主将用户的空间改动记录为高优先级覆盖表（`userLayoutOverrides`）。下一轮 AI 重排时必须以用户调整后的版面为既成事实基线，严禁擅自“恢复成 AI 偏好的布局”。
3. **局部直接编辑与编排规则改写**：
   用户可直接在任意内容块上修改文本或追加批注，也可随时下达元指令（如“分析结论始终置顶”、“精简输入槽，每次只问一个核心问题”），实时写入 `MissionContract.orchestrationPreferences` 并持久约束后续轮次。
4. **不可变场景时间轴 + 一键提取固化（Crystallize）**：
   - 每一轮编排均落盘为一帧不可变 `SceneSnapshot`，支持随时回退查看历史帧或从任意历史帧分叉继续推进；
   - 若 AI 在交互过程中编排出了一个极具复用价值的局部区块或输入工具，用户可一键将其**提取固化**为标准常驻功能型 `Surface`，脱离 AI 改写成为 0 延迟工具。

### 7.4 多源信号触发与防打扰护栏

交互任务型画布将所有驱动重排的输入统一抽象为 **`ReactiveEvent`**：
- **画布内显式提交**：用户在 AI 划定的 `input_slot`（文本框、选项组、评分条、画板、排序区等）完成输出并提交；
- **画布内非文本交互**：划词标注、勾选状态变化、聚焦某块区域或局部 `code_slot` 上报的交互事件；
- **外部信号与焦点联动**：订阅同工作区的 `local:*`、跨工作区的 `global:*` 信号，以及分形路由跳转携带的 `Entry Context`（例如父工作区切换选中对象时，交互画布自动随焦点切换而重新组织画面）。

为防止多源信号打断用户思考或引发循环消耗，宿主内建三道护栏：
1. **可配置触发策略**：每条外部信号订阅可设为 `auto`（带 `debounceMs` 防抖自动重排）、`suggest`（画布角标亮起更新提示，由用户点击确认后重排）或 `manual`；
2. **输入态零打扰缓冲**：当用户正在某个 `input_slot` 内打字或操作时，外部信号到达只进入后台预生成缓冲，绝不抢夺输入焦点或覆盖未提交草稿；
3. **循环熔断与乐观锁**：跨面板信号联动受 `maxAutoRounds` 熔断限制，且每次推演携带输入快照哈希，过期慢返回自动丢弃，杜绝信号互听引发的 Token 雪崩与脏写。

### 7.5 框内轻量预协商工作流（Direct 1-Shot vs. Multi-Turn Box Negotiation）

为了在“简单需求秒级直出”与“复杂跨窗需求不走弯路”之间取得平衡，用户在画布上鼠标框选拉出就地输入框并提交意图时，系统在正式生成前执行轻量分流与框内预协商：

```mermaid
flowchart TD
    Input["用户在框选就地输入框提交需求"] --> Classify["轻量意图与影响面评估 (/api/negotiate)"]
    Classify -->|"简单/单一局部需求<br/>(needsNegotiation: false)"| Direct["1-Shot Direct：直接生成并关闭输入框"]
    Classify -->|"涉及跨窗口操控 / 未暴露能力<br/>🔒 锁定主窗口取舍 / 多方案分支"| BoxChat["就地框内轻量多轮连续对话"]
    BoxChat -->|"用户继续追问补充细节"| BoxChat
    BoxChat -->|"用户拍板选择分支"| Branch{"选择操控层级"}
    Branch -->|"L1"| ExecL1["生成消费底池与暴露信号的子块 (0改主窗)"]
    Branch -->|"L2"| ExecL2["生成子块 + 挂载绑定生灭的 OverlayPatch (锁下允许)"]
    Branch -->|"L3 (主窗锁定)"| Block423["物理拦截 (423) -> 引导用户显式解锁"]
    Block423 -->|"用户点击解锁"| ExecL3["保存 MainWindowSnapshot -> 升级主窗口"]
    Branch -->|"L3 (主窗未锁)"| ExecL3
```

1. **简单清晰需求（1-Shot Direct）**：如单一维度解析、错题汇总、统计图表或纯文本输入槽，不触发冗余追问，立即生成并收起输入框。
2. **复杂跨窗需求（框内多轮连续对话）**：当检测到需要读取或操控其他已有窗口、目标能力尚未在 `WorldManifest` 中暴露、目标主窗口处于 🔒 锁定状态、或存在“改底池 vs 外挂补丁 vs 升级主窗口”多种路径取舍时，系统**在当前框选出的就地输入框内直接切换为轻量多轮对话态**：
   - 支持用户在同一输入框内连续追问澄清细节（保留完整 `messages` 上下文）；
   - 实时呈现目标窗口锁状态与 **L1 / L2 / L3** 选项卡片（当目标锁定时 L3 明确标示需先显式解锁，L2 标示锁下可无损外挂且随子窗口删除自动复原）；
   - 一切由用户最终拍板提交，AI 绝不擅自越权篡改主窗口。

---

## 8. 混合布局与交互输入仲裁规范

### 8.1 双态工作模式与无缝融合界面规范

为彻底消除传统多窗口工作台的“重边框拼贴感”，系统将默认态设计为**无缝融合的统一界面**，仅在需要编辑或调节布局时才显现窗口边界与操控元素：

| 模式 / 状态 | 核心心智 | 视觉与交互表现 |
| :--- | :--- | :--- |
| **默认使用态（Seamless Use Mode）** | 多窗口自然融为同一应用的不同板块，专注业务交互 | **隐藏独立窗口标题栏、重阴影、明显窗口边框与常驻控制按钮**；画布背景纯净统一，0 网格噪点与 0 AI 干扰；多个窗口/区块以统一页面质感无缝衔接；各自由视窗全速运行固化代码并独占声明的滚轮、拖拽与快捷键。 |
| **修改态或边缘交互态（Edit Mode / Edge Hover & Selected）** | 按需提出窗口边界，进入“排布 / 锁定 / 改造 / 补丁管理”状态 | 通过顶栏开关或快捷键（`Alt+E`）进入修改态，或在默认态下**悬停板块右上角极轻量边缘热点 / 选中某板块**时，才平滑浮现细边界线、拖拽移位与四向缩放手柄、🔒/🔓 锁状态、L2 外挂补丁角标（含一键查看/摘除）、L3 快照回滚按钮（`⏪`）及编辑/折叠/固化/删除入口；折叠态区块保留标题栏可见以便随时展开。 |

### 8.2 混合布局三层叠放模型

1. **底层平铺切分树（Tiling Layer）**：默认工作模式，支持水平/垂直嵌套切分、拖拽调整比例、标签页合并，确保日常高频操作的屏幕空间利用率。
2. **局部自由画布（Canvas Panel）**：任意平铺分区或整个子工作区可声明为无限自由画布，允许内部 Surface 自由坐标放置、叠放、缩放及连线。
3. **顶层悬浮层（Floating Layer）**：任意 Surface 均可一键“浮起（Pop-out）”成为置顶悬浮窗或工具条，并支持随时拖回平铺格重新吸附。

### 8.3 输入焦点三层仲裁机制

由于本架构允许在视窗内部自由使用滚轮、拖拽和自定义热键，必须建立严格的事件仲裁规则防止与外层画布打架：

| 控制层级 | 接管条件 | 仲裁动作 |
| :--- | :--- | :--- |
| **1. 活跃 Surface 优先** | 使用态下，鼠标悬停或焦点落入某 Surface，且其调用过 `wb.input.setCapture(...)` | 宿主将该区域的滚轮（如缩放、切帧）与指定快捷键完全透传给内部逻辑并阻止事件向外冒泡；未声明捕获的常规滚动才回退至外层容器。 |
| **2. 宿主逃生舱（永不被劫持）** | 系统保留硬热键（如切锻造态、面包屑返回、双击 `Esc` 强制释放焦点） | 在操作系统/宿主最外层窗口事件钩子中优先拦截，**禁止任何 Surface 代码屏蔽或吞掉**，确保哪怕用户写出了死循环键盘监听也能一键脱身。 |
| **3. 锻造态统一接管** | 切换至锻造态 | 宿主在所有 Surface 表面覆盖透明编辑蒙层，屏蔽内部业务交互；点击=选中改造目标，拖拽=移位或拉连线，滚轮=画布缩放/滚动。 |

### 8.4 七大核心交互动作汇总

| 交互动作 | 触发方式 | 核心闭环行为 |
| :--- | :--- | :--- |
| **1. 划区即生** | 锻造态下框选区域或点击切分加号 | 输入需求 + 可选参考素材 + 确认权限边界 → AI 生成前后端代码并固化挂载。 |
| **2. 一步钻取造子区** | 对按钮下令“点击进入新工作区” | 自动生成入口按钮与关联子工作区（实例或模板），点击钻入即可用同一方式继续自由定制。 |
| **3. 就地增量改造与回滚** | 锻造态点选任意现有区域或局部按钮 | 追加自然语言修改意见，AI 局部增量更新并生成新版本快照；支持一键时间轴回退。 |
| **4. 跨区与跨层联动** | 自然语言提及、拖拽连线或 `@引用` | 自动对接双通道信号总线与入口焦点，实现同屏多视窗实时联动及父子状态接力。 |
| **5. 临时改线与静默唤醒** | 指令勾选“临时用一下”或命令板唤醒 | 以悬浮工具或无损改线补丁运行，不改动主布局；退场后代码与架构文档冷存静默层。 |
| **6. 灵感召唤与本地嫁接** | 对选区点击“找灵感”或输入模糊痛点 | 面向非开发者检索社区与 GitHub 思路，给出方案卡后在本地底池土壤中嫁接生长；开发者可直接跳过或查看源码微调。 |
| **7. 分形采种分享** | 选中单组件、单工作区或整棵嵌套树 | 自动剥离本地私人数据与绝对路径，打包意图脉络、素材与演示录屏为 Seed 发布社区。 |

### 8.5 空间微交互体系（对齐避让、磁吸拼接、Canvas 流光与呼吸胶囊）

在默认去窗口化的统一纯白界面基础上，系统沉淀四项已在原型中验证的空间微交互能力，使多窗口协作具备连贯的物理直觉：

1. **自动对齐与锁尊重碰撞弹开**：拖拽或缩放窗口时，按 `8px` 阈值自动吸附至兄弟窗口的边线、中线、`16px` 标准间距与画布安全边距，并实时显示 `1px` 虚线参考辅助线。发生重叠时，未锁定窗口沿最小位移轴实时让位；若触碰 🔒 锁定窗口，锁定窗口保持不动，当前窗口平滑弹开至最近空位，松手后通过 `set_rects` 批量原子落盘。
2. **磁吸拼接（`Shift` 贴边融合）**：拖拽时按住 `Shift` 靠近兄弟窗口边缘（`28px` 内），触发 `0px` 无缝贴合与柔光接缝预览，松手即结成拼接组（`fusedGroups`）并自动消融贴合侧圆角，使其在视觉上合为一体；拼接组支持整体联动拖拽，按住 `Alt` 拉动或点击顶栏 `⛓` 即可随时拆开。
3. **高分屏 60fps Canvas 丝绸信号流光**：替代生硬虚线连线，采用独立高分屏 `<canvas>` + `requestAnimationFrame` 在跨底池/信号联动时发射沿边线法向自然伸展的三次贝塞尔 S 曲线光束（28 段渐细渲染 + 外层柔雾光带 + 径向光珠头 + 抵达微涟漪）；动画结束后自动停帧清屏，零空闲开销且兼容 `prefers-reduced-motion`。
4. **静默层呼吸胶囊坞**：点击窗口顶栏 `⤓` 即可将窗口平滑沉入画布底部居中的磨砂胶囊坞（保留对应窗口色系的呼吸光点与完整运行状态，沉底期间不参与碰撞与对齐计算），点击胶囊原位舒展唤醒；外部网页导入时次要导航/工具栏亦默认沉入此处以防止初始画面熵增。
5. **轻盈边框与单层极简滚动条**：按窗口类型赋予 `1px` 低饱和 `135deg` 淡彩渐变边框（常态无阴影不破坏一体化质感，编辑/选中/锁定态平滑提亮并搭配半透明微磨砂顶栏与极简圆角缩放弧线）；`code_slot` 严格采用 `transparent` 背景融入纯白底并禁用外层叠加滚动，全站统一使用悬停显现的 `5px` 极简细滚动条。

---

## 9. AI 锻造流水线、Agent 安全边界与灵感社区闭环

### 9.1 锻造与静默命中完整时序

```mermaid
sequenceDiagram
    actor User as 用户
    participant Host as 本地宿主 & 混合画布
    participant Silent as 静默层索引
    participant Forge as AI 锻造引擎
    participant Sandbox as 通用 Agent 权限层
    participant Surface as Surface 运行容器

    User->>Host: 划区或选中目标，输入意图 (+ 可选素材)
    Host->>Silent: 1. 优先检索静默层语义索引
    alt 命中可复用历史临时能力
        Silent-->>Host: 返回历史代码包 + architectureDoc
        Host-->>User: 提示直接唤醒或微调派生
    else 未命中，进入全新/增量锻造
        Host->>Forge: 2. 装配 World Manifest + 当前焦点 + 目标源码 + 灵感参考
        Forge-->>Host: 返回实现方案与权限变更清单
        opt 涉及新增本地目录/后端命令/联网权限
            Host-->>User: 3. 弹出权限差分确认条
            User->>Host: 勾选放行边界
        end
        Host->>Sandbox: 4. 注册权限策略并挂载后端 Worker
        Host->>Surface: 热加载前端产物并注入 window.wb
        alt 运行期捕获白屏或脚本异常
            Surface-->>Host: 上报报错堆栈
            Host-->>User: 原地提示 [AI自动修复] / [回滚上一版本]
        else 运行稳定
            Host->>Host: 5. 写入 VersionSnapshot 固化，平时 0 AI 开销运行
        end
    end
```

### 9.2 通用 Agent 安全边界落地规范

本架构不发明新的 AI 安全模型，而是将通用 Agent 的权限治理原则直接绑定在每个 `Surface` 与 `DormantCapability` 之上：
1. **默认最小权限**：纯前端界面操作默认仅拥有只读底池权限，禁止任何外部联网与写盘行为。
2. **权限差分确认**：仅当本次新增或增量修改引入了**新的目录读写范围、本地脚本运行时（如 Python/FFmpeg）或外部网络域名**时，才向用户发起明确勾选确认，做到“日常微调零打扰，越权扩展必弹窗”。
3. **外部 Seed 权限清零原则**：从社区或 GitHub 引入任何灵感种子（Seed）时，无论原作者在描述中提及何种环境或工具，其隐含能力声明**在本地一律归零**，必须由当前用户在本机重新审视并显式授权后方可生效。

### 9.3 双轨服务生态：社区灵感图谱与外部源整合

为了同时兼顾**无开发经验用户**与**资深开发者**：
- **针对无开发经验用户（灵感发现 + 引导嫁接）**：
  当用户面对空白区域不知如何下手时，可触发“找灵感”。引擎自动读取当前底池中的文件形态（如“大量 Markdown + PDF”、“一批 RAW 照片”），向**开放社区 Seed 库**以及**外部源（如 GitHub 开源交互模式、经典小工具设计思路）**发起语义匹配，提炼出 2～3 个可落地交互方案（附功能说明与效果示意）。用户选中后，AI 结合本地环境差异现场嫁接长出定制界面。
- **针对有开发经验用户（高密度指令 + 源码级掌控）**：
  支持跳过灵感推荐，直接通过精确指令生成复杂架构；并允许随时在锻造态下展开任意 Surface 的前端代码、后端脚本与 `architectureDoc` 进行手工微调，改完后自动纳入版本快照。
- **分形采种脱敏流水线**：
  用户分享自己捏出的单组件、整页工作区或整棵分形应用树时，宿主自动剥离本地数据库内容、真实文件路径、个人密钥及本机硬编码路径，仅保留意图演化脉络、通用视觉素材、脱敏样本与录屏演示，打包为标准 `Seed` 发布。

---

## 10. 多宿主内核架构、外部网页分层导入与空间配方

### 10.1 Local Kernel Daemon 与多宿主分层演进路径

为使「可塑工作台外壳」不锁死在单一前端框架或浏览器标签页内，系统将底池、状态与 AI 编排能力彻底下沉为与 UI 解耦的**独立本地内核守护进程（`Local Kernel Daemon`）**：

- **内核独立常驻**：`Local Kernel Daemon` 统一托管递归 `Space` 树、`ScopedPool` 词法作用域存储、双通道信号路由、外部网页分层导入器（Hybrid Web Importer）、`SpaceRecipe` 配方库与常驻宿主 Agent。
- **多宿主统一接入（`HostAdapter`）**：不同承载环境仅作为薄壳渲染端，通过标准 HTTP/WebSocket 契约接入同一内核：
  1. **首选演进路径——同壳多宿主（Electron `WebContentsView` / Tauri Multi-Webview）**：原生支持真正的多 WebView 隔离、独立登录态 Session 持久化、跨站无跨域限制采集与全局逃生舱热键。
  2. **按需扩展路径——薄壳桥接插件（Chrome Extension / VS Code Webview）**：复用同一套 Local Kernel Daemon，将现有浏览器或编辑器中的高频页面纳入本地 `Space` 与底池协同网络。

### 10.2 外部网页分层导入流水线（Hybrid Import Pipeline）

面对复杂度千差万别的真实外部网页，系统摒弃“一刀切抓 HTML 重画”的脆弱做法，而是按网页特征分级导入：

| 导入等级 | 适用网页类型 | 导入与承载策略 | 视觉与登录态保真 |
| :--- | :--- | :--- | :--- |
| **`L1_doc_split`（内容/文档型）** | 知识库、文章、说明书、静态笔记页 | 无损解析正文结构并拆分为独立内容窗口，核心条目与标签沉淀至当前 `Space` 共享底池 | 统一融入纯白极简界面，可自由重组排版 |
| **`L2_schema_reshape`（数据/表单型）** | 仪表盘、错题本、列表统计、轻量表单页 | 抽取数据结构 Schema 与初始数据入共享底池，用原生/自定义白底窗口重塑呈现，支持即时筛选与跨窗联动 | 重塑为高一致统一 UI，脱离原站死板表格 |
| **`L3_host_app_wrap`（重型交互型）** | 带复杂状态机、实时音频/画布或强登录态的 Web 应用 | **保留原壳与完整登录态作为 `host_app` 节点**；默认以 **L1 磁吸伴生窗**环绕原应用不破坏源码，按需挂载 **L2 可逆缝合补丁** | 100% 保留原应用交互能力与会话状态 |

#### 四步导入流水线

```mermaid
flowchart LR
    S1["1. Capture (采集DOM + A11y Tree + 交互/接口嗅探)"] --> S2["2. Classify & Chunk (克制拆出 2-4 核心窗, 次要沉入呼吸胶囊)"]
    S2 --> S3["3. Synthesize (合成 ScopedPool 种子 + WorldManifest + ScenePatch)"]
    S3 --> S4["4. Mount (挂载入当前 Space 并开放划区召唤)"]
```

1. **Capture（多维采集）**：结合 DOM 结构、Accessibility Tree 无障碍语义树、核心交互控件与可观测网络/存储特征，避免纯截图 OCR 丢失结构或纯抓源码陷入混淆泥潭。
2. **Classify & Chunk（克制切块，防熵增铁律）**：判定页面所属导入等级（支持混合多视图页按视图分别赋级），强制遵守**克制原则——首屏默认仅拆出 2–4 个核心窗口**；次要导航栏、页脚、低频辅助工具自动沉入底部**呼吸胶囊坞**，需要时一键唤醒。
3. **Synthesize（结构合成）**：产出写入父级/当前 `Space` 共享底池的 `poolSeed`、供 AI 自省的动态 `WorldManifest`（含 `host_app` 可声明或桥接的信号清单）以及可幂等渲染的 `ScenePatch[]`。
4. **Mount（无感挂载）**：将生成的窗口或 `host_app` 挂载进当前 `Space`，立刻解锁划区召唤、磁吸拼接、信号流光与派生子 `Space` 能力。

### 10.3 URL 自动唤醒与空间配方（`SpaceRecipe`）

随着用户反复打磨某类外部网站的工作流，可将导入策略、伴生窗意图、相对空间排布与底池字段映射固化为可复用的 **`SpaceRecipe`**：
- **按 URL 自动唤醒**：当宿主打开匹配 `urlPatterns` 的页面（例如本地工具或高频文档站）时，内核自动唤醒对应 `SpaceRecipe`，一键还原伴生窗与跨窗联动布局；
- **与灵感社区 `Seed` 融合**：导出配方时复用第 9.3 节脱敏规则，剔除个人 Cookie、账号会话与私有底池数据，仅流转 URL 规则、伴生意图模板与排布结构，供他人在本机一键嫁接复现工作流。

---

## 11. 端到端综合场景推演与分阶段演进路线

### 11.1 首个外部网页导入验证场景：未修改的 `English Test` Web 工具

为以零反爬、零账号摩擦且 100% 可复现的方式检验“内核是否彻底摆脱单应用硬编码”，项目选定本地已有 Web 工具 **`<path-to-english-test>/app`**（**严禁修改其任何源码**）作为首个外部网页输入靶标，完整串联三级导入与递归 `Space` 闭环：

1. **输入外部 URL，零硬编码挂载**：用户在空白通用 `Space` 中输入 `English Test` 的本地运行 URL（不依赖任何内置 `practice-engine.mjs` 或专属 `blk_practice_room`），由 Hybrid Import Pipeline 完成采集与分层判定。
2. **四大视图覆盖三级导入策略**：
   - **Practice Room（重型做题交互页）** → 走 **`L3_host_app_wrap`**：原样包裹为 `host_app` 保留完整做题交互、计时与状态；用户在其四周通过鼠标划区召唤伴生窗（如题干解析、生词摘录、节奏提醒），默认走 L1 磁吸伴生不改原应用，必要时挂载 L2 可逆外挂补丁。
   - **Dashboard（统计仪表盘）& Error Notebook（错题本）** → 走 **`L2_schema_reshape`**：抽取指标与错题结构写入当前 `Space` 共享底池，重塑为风格统一的纯白数据窗口并与 `host_app` 实时联动（提交错题后发射信号流光，仪表盘自动刷新）。
   - **Vocab Center（词库中心）** → 走 **`L1_doc_split` / `L2_schema_reshape`**：克制保留核心词表与检索区在首屏（全屏维持 2–4 个核心窗口），其余次要导航栏与辅助筛选器自动沉入底部呼吸胶囊坞。
3. **验证递归子 `Space` 与词法作用域隔离**：从 `Error Notebook` 或某道难题一键钻入子 `Space`（例如“长难句精析”），在同一 `parentSpaceId` 下验证同父兄弟共享父池实时同步、子级筛选/高亮写局部私有池互不冲突；同时另开一个独立根 `Space` 验证跨根物理隔离。

### 11.2 经典本地资产推演：个人视频与灵感整理工作台

假设一位非技术背景的视频创作者在本地安装宿主应用，从零生长出一套贴合自己习惯的工具流：

1. **挂载底池**：将本地素材目录拖入空白工作台，视频、字幕与笔记索引自动进入当前根 `Space` 的**共享底池**。
2. **灵感召唤与滚轮视窗**：在主工作台左侧平铺区放置文件列表；在右侧划出大块区域点击“找灵感”，AI 参考社区交互方案生成并固化了一个**支持滚轮逐帧预览、中键拖拽平移的原生视频视窗**（自动订阅左侧选中信号）。
3. **挂载本地后端脚本**：在视窗下方划出按钮“提取当前视频字幕与关键帧存回底池”，定义时勾选允许读取素材目录并调用本机 Python/FFmpeg。AI 现场写出前端触发按钮与后台 Python 脚本并固化。
4. **分形嵌套进深度工作区**：新增按钮“进入片段精修子 Space”（设为 `template` 模板子区并携带当前视频焦点）。点击后界面钻入全新同构子 `Space`，面包屑显示 `素材库 > 片段精修`。用户将其切换为**混合自由画布**，搭建了音频波形区、台词校对面板和一个悬浮导出按钮——此后从列表点开任何视频，均可复用并按需特化这套深度子空间。
5. **临时改线与静默层沉淀**：某天需临时排查一批过曝素材，用户选中主视窗下令“临时把滚轮改为调节预览曝光度”。AI 挂载无损补丁并亮起临时改线角标，用完点击还原，视窗立刻恢复滚轮逐帧能力；该补丁的代码与架构实现文档自动沉入**静默层**，下月再遇类似需求时 AI 直接提示一键唤醒。
6. **分形采种分享**：作者点击“导出整棵工作区树为 Seed”分享到社区。另一位做科研实验记录的用户引入该种子后，系统不强制复现视频播放器，而是结合他的本地 PDF 与图表底池，由 AI 重新嫁接出了一套“滚轮翻页文献预览 + 自动提取实验数据表 + 深度精修子区”的科研工作台。

### 11.3 分阶段产品与架构演进路线

| 演进阶段 | 核心目标 | 关键交付物与验证指标 |
| :--- | :--- | :--- |
| **Phase 1：本地宿主与共享底池闭环** | 跑通“划区生自由表面 + 固化运行 + 互通底池”最小内核 | 桌面壳/研究型原型 + `window.wb` 核心桥接 + 双态无缝融合界面 + 滚轮/快捷键焦点仲裁 + 单 Surface 版本回滚。 |
| **Phase 2（阶段 A）：内核去中心化与外部网页导入闭环** | 取消硬编码单应用，跑通递归 `Space`、词法作用域底池与 Hybrid Import Pipeline | `Local Kernel Daemon` 雏形 + `SpaceNode` 树与 `ScopedPool`（同父共享/跨根隔离）+ 常驻双速宿主 Agent + **以未修改的 `English Test` Web 工具验证三级导入与伴生联动**。 |
| **Phase 3（阶段 B）：桌面多 WebView 真宿主与跨站联动** | 落地真正隔离登录态的同壳多宿主与跨站点协作 | Electron `WebContentsView` / Tauri Multi-Webview `HostAdapter` + 多外部站并行包裹 + 无损 L2 跨站缝合 + 静默层冷存（含 `architectureDoc`）与命令板唤醒。 |
| **Phase 4（阶段 C）：URL 自动唤醒、配方与灵感社区** | 降低日常使用门槛，打通 `SpaceRecipe` 与社区生态 | URL 自动唤醒匹配器 + `SpaceRecipe` 导入/导出与脱敏 `Seed` 打包 + GitHub 开源思路提取器 + 权限清零与本地嫁接生成器。 |
