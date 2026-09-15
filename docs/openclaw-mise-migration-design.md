# OpenClaw mise 化迁移 — 调研与实施设计

> 状态：设计定稿（待实施）
> 日期：2026-09-15
> 范围：将本地打包进安装包的 OpenClaw 运行时，替换为经应用托管的 mise 动态安装

---

## 一、背景与目标

### 现状问题

OpenClaw 引擎（npm 包 `openclaw@2026.7.1-2`）目前以「构建期全量打包」方式随安装包分发：

- 构建期由 `scripts/bundle-openclaw.mjs` 从 pnpm virtual store 收集全部传递依赖到 `build/openclaw/`（实测 **2444.4 MB**），是安装包 resources 的最大体积来源
- OpenClaw 的版本升级与 App 发版强耦合，用户无法独立获得引擎更新
- 打包链路涉及 4 个脚本 + electron-builder 双段处理（extraResources + afterPack），维护成本高

### 目标

1. 安装包显著瘦身（移除 2.4 GB 级别的 OpenClaw 资源）
2. OpenClaw 版本升级与 App 发版解耦，复用既有 mise 工具生命周期管理体系（安装/升级/校验/进度广播）
3. 统一 dev/prod 的 OpenClaw 来源，消除多路径分支

---

## 二、调研结论（现状架构）

### 2.1 当前打包链路

| 环节 | 位置 | 作用 |
|------|------|------|
| 构建期打包 | `scripts/bundle-openclaw.mjs` | pnpm virtual store BFS 收集 openclaw + 全部传递依赖 → `build/openclaw/`（扁平 node_modules），应用 ~8 类运行时补丁、修剪技能/文档、复制 npm-cli.js，带缓存清单 |
| 安装包 | `package.json` build.extraResources（`build/openclaw/` → `openclaw/`，排除 node_modules）+ `scripts/after-pack.cjs`（手动复制 node_modules、npm 生态、插件、体积校验） | electron-builder 因 .gitignore 规则跳过 node_modules，需 afterPack 兜底 |
| 触发 | `scripts/package-timer.mjs` 并行任务「打包 OpenClaw」（test 模式跳过） | — |
| 运行时解析 | `src/main/utils/openclaw/utils/paths.ts` `getOpenClawDir()` | 打包后 `process.resourcesPath/openclaw`；dev `node_modules/openclaw` |
| 版本补丁 | `patches/openclaw@2026.7.1-2.patch`（pnpm patchedDependencies） | 15 个 dist chunk 文件的功能修复（ACP replay 等），**文件名为版本锁定的 chunk 哈希** |

### 2.2 关键事实：mise 基础设施已存在且深度接入

1. **mise.exe 已随包分发**：`resources/binaries/win32-x64/mise.exe` 由 `src/main/utils/binary/binaryUnpacker.ts` 启动时解包到 `~/.yuan-platform/bin/`，配套隔离的 `MISE_*` 目录体系（`src/main/utils/binary/binaryEnv.ts`）
2. **mise node 已是 OpenClaw 的运行时依赖**：
   - Gateway 启动前强制 `ensureMiseNodeReady()`（`src/main/utils/openclaw/gateway/manager.ts`，注释明确「openclaw 引擎不支持 Electron node」）
   - CLI / ACP 嵌入式会话已强制 mise node 执行（`src/main/utils/openclaw/utils/openclaw-cli.ts` `getOpenClawCliSpawnSpec`）
3. **BinaryManager 已有成熟的 npm 后端工具管理**：`mise use -g npm:<pkg>@<ver>` + reshim + 升级/卸载/进程锁/中国镜像，claude、codex、qwen、kimi 等生产在用；npm 后端安装布局为 `installs/npm-<pkg>/<version>/node_modules/<pkg>`（`src/main/utils/aiRuntime/codeCli/packageManager.ts`）
4. **Gateway 启动方式不变**：Gateway 本体通过 Electron `utilityProcess.fork(openclaw.mjs)` 启动（`process-launcher.ts`），不依赖系统 node 二进制 → mise 安装后仅需替换入口路径

### 2.3 定制化代码全量清单（按生命周期阶段）

对 openclaw 的定制化修改分布在五个阶段，迁移时需逐项映射到 provisioner 或删除：

| 阶段 | 定制点 | 位置 | 内容 | 迁移去向 |
|------|--------|------|------|---------|
| **install** | pnpm patchedDependencies | `pnpm-workspace.yaml` + `patches/openclaw@2026.7.1-2.patch` | `pnpm install` 自动应用：15 个 dist chunk 功能修复（ACP replay 等），文件名为版本锁定的 chunk 哈希 | patcher 迁移清单 #2（内容锚点化） |
| **postinstall** | patch-browser-hint | `scripts/patch-browser-hint.mjs`（package.json postinstall 链） | dev 模式修补 `node_modules/openclaw/dist` 浏览器工具提示词（允许瞬态错误重试一次） | 并入 patcher（迁移清单 #5），脚本删除 |
| **dev 运行时** | 扩展依赖链接 | `config-sync.ts` `ensureExtensionDepsResolvable` / `linkExtensionDepsFromProjectRoot` | 每次 Gateway 启动：dev 清理 openclaw/node_modules 影子目录；打包模式创建 node_modules/openclaw 自引用 junction + 扩展依赖预填充 | 逻辑与安装来源无关（操作 getOpenClawDir()），**自动存续**；自引用 junction 在 mise 目录同样需要 |
| **打包期** | bundle 八类补丁 | `scripts/bundle-openclaw.mjs` | PTY windowsHide/win32 禁用、browser hint、OpenAI 图片 response_format、node-domexception/lru-cache shim、plugin-sdk 自引用重写、discord opusscript 版本、skills 修剪、npm-cli.js 复制、sessionExtension 校验 | 全部平移至 provisioner/patcher（见 5.1/5.2） |
| **打包期** | 主进程 NODE_PATH 注入 | `vite.config.ts`（主进程产物注入运行时代码段） | 运行时把 `app.asar.unpacked/node_modules/openclaw/node_modules` 与 `resources/openclaw/node_modules` 加入 NODE_PATH | **改造**：resources/openclaw 不复存在，需按 mise 安装目录在运行时计算（见风险 #10） |
| **打包期** | NSIS 陈旧 chunk 清理 | `scripts/patch-nsis-extract.mjs` | 安装/升级时执行 `rd /s /q resources\openclaw\dist`，清理旧版本残留 chunk | 删除（迁移后无 resources/openclaw 产物） |
| **App 运行时** | 技能修剪 / fetch 补丁 | `startup.ts trimBundledOpenClawSkillsAndConfigs`；`process-launcher.ts ensureGatewayFetchPreload`（dev NODE_OPTIONS require 注入） | 运行时修剪内置技能；dev 注入 OpenRouter headers + windowsHide 补丁 | 与安装来源无关，自动存续 |

> 补充：after-pack.cjs 的 `patchBrokenModules` 与 `cleanupKnownRuntimeJunk` 在打包期对 `resources/openclaw` 二次执行 shim 与垃圾清理，随打包链路一并删除（逻辑已并入 patcher）。

### 2.4 直接引用 OpenClaw 路径的代码点（需收口）

统一出口 `getOpenClawDir()` / `getOpenClawEntryPath()` 之外的散点引用（约 10 处）：

- `src/main/utils/openclaw/utils/whatsapp-login.ts`
- `src/main/utils/openclaw/utils/openclaw-sdk.ts`
- `src/main/utils/openclaw/gateway/config-sync.ts`（自链接 junction + `ensureExtensionDepsResolvable`）
- `src/main/utils/openclaw/gateway/skills-symlink-cleanup.ts`（需感知版本目录切换）
- `src/main/utils/openclaw/utils/plugin-install.ts`
- `src/main/ipcRenderer/openclaw/file-preview.ts`
- `src/main/utils/openclaw/utils/openclaw-auth.ts`（扩展路径）
- `src/main/utils/openclaw/utils/openclaw-cli.ts`（dev 分支）
- `src/main/utils/openclaw/utils/openclaw-doctor.ts`
- `src/main/utils/openclaw/utils/control-ui-device-pairing.ts`

---

## 三、决策记录

| 决策 | 结论 | 影响 |
|------|------|------|
| D1 首启策略 | **纯联网（方案 A）** | 安装包最小化；首次启动在线安装 OpenClaw，失败显示重试入口；离线首启 Gateway 不可用（明确提示） |
| D2 开发模式 | **统一 mise 安装** | dev/prod 单一代码路径；删除 devDep `openclaw`、pnpm patchedDependencies、patch 文件；运行时补丁器成为唯一补丁通道，dev 持续验证 |
| D3 安装入口 | **双入口**：CodeCli 页 openclaw 卡片承担安装/升级管理；openclaw 功能页进入时检查并显示安装进度卡，就绪后才开放页面操作 | GatewayCard 现注释「不走安装/版本链路」需重构为引擎生命周期卡；App.tsx 初始化前置门禁 |
| D4 CLI 终端 | **保留 `cli-terminal.ts`**，用户可直接执行 openclaw 命令行 | 仅做 mise 化适配（见 5.6.3 排查结论），不改变交互模式 |

---

## 四、总体架构

```
现状：  安装包内置 resources/openclaw (2.44GB) ← bundle-openclaw.mjs 构建期生产
目标：  首次需要时由 provisioner 经 mise 动态安装
        ~/.yuan-platform/bin/mise/installs/npm-openclaw/<ver>/node_modules/openclaw/
        （安装后运行时打补丁 + 补装扩展依赖 + 修剪，与 mise node 供给模式同构）
```

核心原则：**将 bundle-openclaw.mjs 的构建期逻辑整体平移为运行期 provisioner**，复用 BinaryManager / mise 已有的隔离环境、中国镜像、互斥队列、复验体系。

---

## 五、详细设计

### 5.1 provisioner（供应器，核心新模块）

位置：`src/main/utils/openclaw/provision/`（建议拆分 index.ts / patcher.ts / extras.ts / trim.ts / sentinel.ts）

```ts
// 幂等单例，模式对齐 ensureMiseNodeReady
ensureOpenClawReady(onProgress?): Promise<ProvisionResult>
```

安装管线（串行互斥，复用 `BinaryManager.runExclusive`）：

| 步骤 | 实现 | 来源 |
|------|------|------|
| 1. node 就绪 | `ensureMiseNodeReady()` | 既有 |
| 2. 安装主包 | `runMise(['use','-g','npm:openclaw@<PINNED>'])`，超时/镜像/隔离 HOME 复用 packageManager 封装 | 既有 runMise |
| 3. 扩展依赖补装 | 在 openclaw 安装目录内用 mise node 的 npm-cli.js 执行 `npm install --no-save <EXTRA 包列表>`（registry 镜像策略对齐现有 npm 后端） | bundle 脚本 `EXTRA_BUNDLED_PACKAGES` |
| 4. 打补丁 | patcher（见 5.2） | pnpm patch + bundle 补丁 |
| 5. 修剪 | skills 白名单（仅留 skill-creator）、docs/tests/大目录清理 | bundle 脚本 cleanupDir / trimBundledOpenClawSkills 移植 |
| 6. 校验 + sentinel | `openclaw.mjs` / `dist/entry.js` / 关键依赖存在性 + sessionExtension 一致性校验通过后写 `.yuna-provisioned`（版本 + patchManifest 哈希 + extras 哈希） | bundle 脚本验证段移植 |

状态判定与进度：

- sentinel 匹配 pinned 版本且哈希一致 → `applied`（跳过 3~6 步）
- 不匹配 / sentinel 缺失 → 重新执行 3~6 步
- 进度事件经 nodeServer 广播渲染层（对齐 `binaryChangeBroadcast` 既有机制）
- 旧 `resources/openclaw` 目录不做迁移，直接无视（用户数据 `~/.openclaw` 与程序目录分离，无状态迁移）

### 5.2 patcher（运行时补丁器）

- Patch 结构：`{ id, versionRange, fileGlob, anchor, replace, required }`，按**内容锚点**做 search/replace
- **禁用文件名锚定**：dist chunk 文件名含版本哈希（如 `acp-cli-BXc5GttU.js`），随版本变化
- 迁移清单（按优先级）：

| # | 补丁 | required |
|---|------|----------|
| 1 | PTY windowsHide + win32 禁用 PTY | true（缺失即安装失败，保持 bundle 脚本 fail-fast 语义） |
| 2 | pnpm patch 的 15 个 dist 修复（ACP replay 等） | 逐项评估：可锚定 → true；不可锚定 → false + 警告 |
| 3 | node-domexception / lru-cache 互操作 shim | true |
| 4 | plugin-sdk 自引用重写 | true |
| 5 | 浏览器工具提示 / 图片 response_format / discord opusscript | false |

- 补丁执行后立即跑 sessionExtension 一致性校验（防同版本号 npm 重发布导致锚点漂移——bundle 脚本既有防御，必须保留；失败显式报错禁止启动 Gateway）
- 补丁器以单测覆盖：锚点存在性用 fixture 文件测试

### 5.3 路径收口

- `src/main/utils/binary/binaryEnv.ts`（或 openclawPaths）新增：
  - 常量 `OPENCLAW_PINNED_VERSION = '2026.7.1-2'`（模式对齐 `MISE_NODE_VERSION`，随 App 版本升级）
  - `getMiseOpenClawDir()` / `getMiseOpenClawEntryPath()`（最终路径以 M1 spike 实测为准）
- `getOpenClawDir()` 简化为**只返回 mise 安装目录**，不再有 dev/resources 分支；缺失一律由 `ensureOpenClawReady()` 门控兜住
- 2.4 节列出的散点引用逐一收口；config-sync 的 node_modules/openclaw 自链接 junction、skills-symlink-cleanup 需适配版本目录切换

### 5.4 启动门控

4 个消费入口统一 `await ensureOpenClawReady()`：

1. Gateway `startProcess`（现有 `ensureMiseNodeReady` 调用处扩展）
2. CLI spawn（`getOpenClawCliSpawnSpecAsync`）
3. ACP 嵌入式 fork
4. doctor repair

其他编排调整：

- `startup.ts deploySkillsAndStartGateway` 中插件部署（`ensureAllBundledPluginsInstalled`）移到 provision 完成之后（插件写入 OpenClaw 目录）
- 失败态 UX 与安装入口设计详见 5.6（D3/D4 已确认）

### 5.5 升级编排与版本策略

- App 版本升级 → `OPENCLAW_PINNED_VERSION` 变化 → provisioner 自动升级
- 编排：**先停 Gateway/CLI**（GatewayManager.stop）→ `mise use` 新版本 → 重打补丁/extras → reshim → 重启 → 复验
- 进程锁：不适用 findRunningPids（OpenClaw 无独立 exe），以 Gateway 运行状态为准
- 回滚：mise installs 按版本目录天然隔离，升级失败 sentinel 保持指向旧版本；skills 符号链接清理沿用 skills-symlink-cleanup
- 卸载：应用卸载不清理 `~/.yuan-platform`（与 rg/mise 现策略一致）

### 5.6 UX 安装设计（D3/D4）

#### 5.6.1 CodeCli 页安装入口（D3-1）

承载点：`src/renderer/src/features/ai/pages/CodeCli`。现状 `GatewayCard.tsx` 头部注释明确「OpenClaw 工具：启停 + 仪表盘，不走安装/版本链路」，本设计将其升级为**引擎生命周期卡**：

| 引擎状态 | 卡片表现 |
|----------|---------|
| 未安装（absent） | 「安装」按钮（触发 provisioner 管线，按钮强制 loading，遵循 Loading 强制规则） |
| 安装中 | 阶段化进度：node 就绪 → 主包安装 → 扩展依赖 → 补丁 → 校验 |
| 已安装（applied） | 版本号 + 检查更新/升级按钮 + 现有启停/仪表盘能力 |
| 异常（broken） | 失败原因摘要 + 重试按钮 + 「查看日志」入口 |

- 数据源：BinaryManager 工具快照路由扩展 openclaw 条目（fact/version/progress），进度事件复用 `binaryChangeBroadcast` socket 通道
- BinaryManager 集成方式：`ToolRecipe` 增加 provisioner 委托标记——`installByName` / `installTool` / `upgradeTool` 检测到 openclaw 时委托 `ensureOpenClawReady` 管线（含补丁/extras/trim/sentinel），复用 `runExclusive` 互斥与 `emitChange` 事件广播；openclaw 的「runnable」判定 = sentinel 有效 + entry 存在（非 mise ls 可执行探测）
- 状态联动：安装/升级进行中禁用启停按钮（与 GatewayManager 状态互斥）

#### 5.6.2 openclaw 功能页引擎门禁（D3-2）

承载点：`src/renderer/src/features/openclaw/App.tsx`（现有初始化 `useEffect`：`initEventSubscriptions` → `gatewayStatusFetch` → 会话/模型目录加载）。

- **App.tsx 挂载时前置 provision 状态查询**（新增 nodeServer 状态查询路由，POST，`NodeIPCServerUrl` 注册）
- 未就绪 → 渲染 `EngineProvisionGate` 组件（`features/openclaw/components/EngineProvisionGate.tsx`，新建）：
  - 「OpenClaw 引擎」安装进度卡：阶段 + 进度 + 当前步骤说明，实时订阅安装进度事件
  - 完成 → 自动继续现有初始化流程（gateway 状态拉取、会话加载等）
  - 失败 → 错误说明 + 重试按钮 + 「前往 CodeCli 管理」跳转链接
  - 就绪前阻断页面操作（不渲染 MainLayout 业务区）
- 已就绪 → 行为与现状完全一致，零额外开销（仅一次状态查询）

#### 5.6.3 CLI 终端保留与适配排查（D4）

`src/main/utils/openclaw/cli-terminal.ts` 保留，排查结论与适配点：

| # | 位置 | 现状 | 适配 |
|---|------|------|------|
| 1 | `detectOpenClawEnv` L52-60 | entry 缺失时返回「OpenClaw CLI 未找到，请重新安装应用」 | 文案改为「OpenClaw 引擎未安装，请在 CodeCli 或引擎卡片中安装」+ 引导跳转；错误语义从「应用损坏」变为「未安装」 |
| 2 | `detectOpenClawEnv` L63 | `getOpenClawCliSpawnSpecAsync` 仅 await `ensureMiseNodeReady` | `openclaw-cli.ts` 的 spawn spec 系列统一前置 `ensureOpenClawReady`（node + openclaw 本体都就绪） |
| 3 | `executeCommand` L126-136 | 失败时 stderr 反馈「mise node 未就绪…」 | 错误文案随 provisioner 语义更新（区分 node 未就绪 / openclaw 未安装 / 下载失败） |
| 4 | `executeCommand` L141-146 | `spawn(spec.command, fullArgs, { env: spec.env ?? process.env })`，而 `getOpenClawCliSpawnSpec` 当前**不返回 env** | 对齐 embedded fork spec 的做法：PATH 前置 mise node bin 目录，保证 openclaw 内部 spawn 的 node/npm/npx 命中 mise 托管版本（缺失会导致会话内工具解析到系统 node） |
| 5 | `detectOpenClawEnv` L88-89 | Node 版本守卫提示「请升级系统 Node（nvm install 24）」 | 改为 mise 语境：引擎自动安装托管 node，提示重试或检查网络 |
| 6 | 渲染层 `features/openclaw/pages/Settings/Settings/components/CommandTab`（EnvironmentStatus / EnvMissingGuide / useEnvDetection） | 检测的是 entry 文件存在性 | 状态源改为 provision 状态查询路由；未安装时展示安装引导而非「环境缺失」 |

交互模式不变：仍是每次命令新建进程 + sessionId 事件流 + 5 分钟超时 + 进程树强杀，仅数据源与文案适配。

---

## 六、打包与依赖侧裁剪清单

| 项 | 动作 | 阶段 |
|----|------|------|
| `package.json` extraResources 中 `build/openclaw/` 条目 | 删除 | M4 |
| devDependency `openclaw` | 删除 | M4 |
| `pnpm-workspace.yaml` patchedDependencies + `patches/openclaw@*.patch` | 删除 | M4 |
| `package-timer.mjs`「打包 OpenClaw」并行任务 | 删除 | M4 |
| `after-pack.cjs` openclaw node_modules 复制 + `ELECTRON_MAIN_RUNTIME_PACKAGES` 校验 | 删除（**openclaw-plugins 打包保留**） | M4 |
| after-pack bundled npm 生态复制（npm/corepack） | 待 M1 spike 验证：provisioner 模式下 mise node 自带 npm，预计可删 | M1→M4 |
| `scripts/bundle-openclaw.mjs` / `openclaw-bundle-config.mjs` / `openclaw-self-import-patch.mjs` | 删除（逻辑已迁移） | M4 |
| postinstall `patch-browser-hint.mjs` | 逻辑并入 patcher 后删除（postinstall 链同步移除该节点） | M4 |
| `vite.config.ts` 主进程产物 NODE_PATH 注入段（指向 `resources/openclaw/node_modules` 等） | 改造：resources 路径失效，注入段需按 mise 安装目录在运行时计算（`homedir()` 依赖，构建期无法写死） | M2 |
| `scripts/patch-nsis-extract.mjs`（NSIS 安装器清理 `resources/openclaw/dist` 陈旧 chunk） | 删除（迁移后无该产物；注意其可能由 prepackage 链调用，一并解绑） | M4 |
| `scripts/install-all.mjs`（pnpm install:all） | **无结构改动** | — |
| `build/.openclaw-bundle-cache.json` / `build/openclaw/` | 历史产物，构建清理 | M4 |

过渡期安全策略：M2/M3 期间暂不删 devDep（dev 仍可用 node_modules 兜底跑通），M4 补丁器验证通过后才执行删除，任何时刻可回退。

---

## 七、里程碑计划

| 阶段 | 内容 | 关键产出 |
|------|------|---------|
| **M1 验证 spike** | 手动 `mise use -g npm:openclaw@2026.7.1-2` 实测：实际目录布局、下载体积/耗时、extras 目录内补装可行性、Windows 深路径兼容、npm 生态依赖必要性 | spike 结论（决定目录常量、npm 生态去留、超时与进度 UI 参数） |
| M2 路径收口 + provisioner 骨架 | ensureOpenClawReady 门控、路径统一出口、provision 状态查询路由 + 进度广播；补丁暂缺时 dev 用 node_modules 兜底 | Gateway 可从 mise 目录启动；状态路由可查询 |
| M3 补丁器迁移 | pnpm patch 15 文件锚点化 + 8 类补丁移植 + sessionExtension 校验 + 单测 | 补丁后行为与现打包产物等价 |
| M4 打包裁剪 | 删 bundle 链路、体积对比、E2E | 安装包瘦身数据 |
| M5 UX 集成 + 升级编排 | CodeCli 引擎生命周期卡（5.6.1）、openclaw 页 EngineProvisionGate 门禁（5.6.2）、CLI 终端适配（5.6.3）、版本切换自动升级、失败重试态 | 完整闭环 |

---

## 八、风险与缓解

| # | 风险 | 缓解 |
|---|------|------|
| 1 | pnpm patch 锚点化工作量最大（15 个 minified chunk diff） | M3 前先按「可锚定/不可锚定」分类；不可锚定项与上游确认是否已修复；无法修复的降级为警告 |
| 2 | 同版本号 npm 重发布导致锚点漂移 | sessionExtension 一致性校验兜底，失败显式报错禁止启动 |
| 3 | 离线首启 Gateway 不可用 | 明确降级 UX：进度卡 + 重试入口 + 提示需联网（D1 已接受） |
| 4 | 升级时 Windows 文件锁（os error 5） | 升级编排强制先停 Gateway/CLI 再执行 mise 操作 |
| 5 | mise npm 后端实际目录布局与假设不符 | M1 spike 实测确认后再定常量 |
| 6 | 测试环境（jest）触发 provision | 测试内 mock provisioner 或固定回退路径 |
| 7 | renderer/main 存在未发现的 openclaw 静态类型导入 | M2 前全局 grep `from 'openclaw`（含 src/renderer）确认 |
| 8 | CodeCli 引擎卡安装/升级与 Gateway 启停状态竞争（安装中误启 Gateway） | 卡片状态机统一：provisioning 中禁用启停；BinaryManager `runExclusive` 与 GatewayManager 启停互斥 |
| 9 | CLI 终端会话内 spawn 的 node/npm 解析到系统 node（spec 无 env） | `getOpenClawCliSpawnSpec` 补齐 PATH 前置 mise node bin（对齐 embedded fork spec，见 5.6.3 #4） |
| 10 | `vite.config.ts` 注入的 NODE_PATH 段指向已不存在的 `resources/openclaw/node_modules`，主进程裸模块解析退化 | M2 改造注入段：运行时以 `homedir()/.yuan-platform/bin/mise/installs/...` 计算；spike 验证 NODE_PATH 对 mise 深路径的有效性，无效则改由 `getOpenClawDir()` 显式 createRequire 解析 |

---

## 九、验证清单

- 改动文件逐个 `pnpm lint` + `pnpm typecheck`；相关模块 jest 单测
- M4 完整 NSIS 打包，对比安装包体积（预期 resources/openclaw 2.44 GB 移除）
- E2E 场景：
  1. 在线首启：安装进度 → Gateway 启动 → 会话对话
  2. 离线首启：明确失败提示 + 恢复联网后重试成功
  3. App 升级触发 pinned 版本切换：停 Gateway → 升级 → 重启 → 复验
  4. Windows PTY：无控制台窗口弹出
  5. 频道扩展加载：feishu / dingtalk / wecom / qqbot
  6. ACP 会话、图片生成、浏览器工具
  7. 旧版本 App 升级到新版：残留 `resources/openclaw` 不干扰新逻辑
  8. CodeCli 引擎卡：未安装 → 安装（进度阶段）→ 版本显示 → 升级 → 异常重试全链路；安装中启停按钮禁用
  9. openclaw 功能页门禁：未就绪阻断并显示进度卡 → 就绪自动进入；失败重试与「前往 CodeCli 管理」跳转
  10. CLI 终端：未安装时引导文案；安装后 openclaw 命令直接执行成功；会话内 `node -v` 输出为 mise 托管版本（PATH 前置生效）

---

## 十、非阻塞性优化建议

> 本节为方案可行性评审补充的建议，不阻塞里程碑推进、不改变既有决策，在对应阶段顺带落实即可。

### 10.1 下载体积预期管理（关联 5.6.1 / 5.6.2 / 风险 #3）

D1 纯联网策略下，用户首次启动需在线下载 openclaw 主包及全量传递依赖（安装后 ~2.4 GB，压缩下载体积略小，具体以 M1 spike 实测为准），即使走 npmmirror 也需数分钟。为避免「长时间无反馈」被误判为卡死：

- 安装进度卡在触发安装前显示预估下载体积与当前镜像源（npmmirror / 官方源），管理用户预期
- 「主包安装」阶段是耗时大头且 mise 无细粒度进度回调，建议以 M1 spike 实测耗时设置阶段化提示文案（如「正在下载引擎，约需 X 分钟」），避免不确定 spinner
- 若 M1 spike 确认 mise 下载不支持断点续传，进度卡需提示「下载中断将重新开始」，失败重试文案同步体现

### 10.2 M1 spike 补充验证项（关联七、M1）

M1 spike 除既定验证项外，低成本补充验证隔离 `MISE_CONFIG_DIR` 下 `mise use -g` 的多工具共存行为：

- 生产环境 BinaryManager 已在同一 config.toml 中维护 claude/codex/qwen/kimi 等多个工具 pin（`mise use -g` 增量写入），预期 openclaw 追加 pin 互不干扰——此项为低成本确认，非开放风险
- 验证方法：隔离 MISE_CONFIG_DIR 中先 `mise use -g` 任一既有工具，再 `mise use -g npm:openclaw@2026.7.1-2`，确认既有 pin 保留、`mise ls` 两工具并存、reshim 后 shims 目录同时含两工具入口
- 若实测出现覆盖行为（理论上不应发生），provisioner 需改用独立 config 文件（mise 支持 `MISE_GLOBAL_CONFIG_FILE` 覆盖全局配置路径），并回填 5.1 节安装管线设计
