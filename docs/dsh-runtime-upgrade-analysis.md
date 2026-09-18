# DSH（DeepSeek Harness）运行时升级分析

> 研究日期：2026-09-18
> 研究对象：`@deepseek-ai/dsh-*` 系列 npm 包（当前锁定 `0.1.0-rc.7`，共 84 个子包）
> 参照物：Cherry Studio 的 DSH 集成（`0.1.2-rc.1`，PR #20214）
> 结论先行：**锁定 `0.1.0-rc.7` 不可持续——官方已停发本项目依赖的 demo 运行时入口；建议同步到 `0.1.2-rc.1`（Cherry 对齐版本），采用"结构同步"策略分三步走，并随升级引入捆绑 Bun 二进制**

---

## 一、版本事实与两条版本线

### 1.1 npm 版本时间线（`@deepseek-ai/dsh` 主包为基准）

| 版本 | 发布时间 | 备注 |
|------|---------|------|
| `0.1.0-rc.7` | 2026-08-17 | **yuan 当前锁定版本** |
| `0.1.0-rc.8` | 2026-08-19 | 同线补丁，无 API 变化 |
| `0.1.2-alpha.2 ~ .5` | 2026-08-30 ~ 09-02 | alpha 迭代 |
| `0.1.2-rc.1` | 2026-09-03 | **Cherry Studio 当前版本（升级目标）** |
| `0.1.5-alpha.1 / .2` | 2026-09-08 / 09-09 | |
| `0.1.5-rc.1 / rc.2` | 2026-09-10 | `dist-tags.next`；0.1.5-rc.2 仅比"现在"早 8 天 |
| `0.1.6-alpha.1 / .2` | — | `dist-tags.alpha`，最不稳定 |

dist-tags 现状：`latest` 停在 `0.0.1-rc.1`（官方未维护 latest），实际稳定预发布线为 `next = 0.1.5-rc.2`。

### 1.2 yuan 内的两条独立版本线

| 线 | 载体 | 版本来源 | 升级方式 |
|----|------|---------|---------|
| **线 A：内嵌 SDK** | 主仓 9 个包（[package.json](../package.json) L262-269）+ `packages/dsh-bridge` 84 个包，随应用打包 | package.json 显式锁定 | **用户升级 app 即自动升级**，无需用户操作 |
| **线 B：独立 CLI** | codeCli 预设 `@deepseek-ai/dsh`（`dsh` 可执行），用户经 mise 安装 | 不锁版本，`MISE_PRERELEASES=1` + `mise use -g npm:dsh@latest` | 用户在 codeCli 管理界面触发重装 |

两线 home 目录已隔离：线 B 用全局 `~/.dsh`（凭据格式已做 0.1.1 嵌套布局双向兼容），线 A 用 `userData/dsh`（`DSH_HOME` 环境变量显式指向），互不污染。

---

## 二、yuan 当前集成架构（升级影响面盘点）

```
Electron 主进程（Node，CJS bundle）
 ├─ dshSdk.ts        动态 import '@deepseek-ai/dsh-sdk-client'（ESM-only，静态导入会抛错）
 ├─ DshRuntimeConnection
 │   ├─ new HarnessClient({ command: process.execPath, args: [demoBin, compositionPath] })
 │   ├─ 子进程 env：ELECTRON_RUN_AS_NODE + API key + bridge socket/token + DSH_HOME
 │   └─ 事件模型：回调推送（onChunk/onEvent）—— 有意替代 Cherry 的 AsyncEventQueue 拉模式
 ├─ compositionBuilder  生成单连接 cordis.yml composition；入口 = '@deepseek-ai/dsh-sdk-jsonrpc-demo/bin'
 └─ packages/dsh-bridge 自研 cordis 插件（宿主↔子进程侧信道 socket，线协议复用 dsh JsonRpcLineTransport）
```

关键约束：

1. **双端同版本锁定**：`packages/dsh-bridge/src/protocol.ts` 注明宿主与 dsh 子进程"两端锁定同一版本"（`JsonRpcLineTransport` 线模型），84 个子包必须原子升级，无法灰度。
2. **会话持久化**：`sessionsRoot`（`userData/dsh/sessions`）JSONL 后端；resume token = 会话 id = JSONL 文件名。
3. **resume 宽松降级**：无会话日志时插件将 resume 静默降级为新建。

---

## 三、升级破坏面（4 项硬性变更）

### 障碍 1：demo 运行时入口已停发（存亡问题）

`@deepseek-ai/dsh-sdk-jsonrpc-demo` 的 npm 版本止步于 `0.1.1-rc.2`，0.1.2 线完全没有发布。Cherry PR 描述印证："The removed demo executable and agent spine"——官方删除了 demo 可执行文件与 agent spine。**任何离开 0.1.0-rc.7 的升级都必须先自建运行时启动入口，这一步躲不掉。**

### 障碍 2：SDK 启动 API 变更

0.1.2 起 `HarnessClientOptions` 改为 `resolveDshLaunch` + `dshBin` 模式（内部解析启动命令）。证据：Cherry 必须给 `dsh-sdk-client@0.1.2-rc.1` 打 patch 重新注入 `runtimeExecutable` / `runtimeArgs` 两个字段才能自定义启动命令；yuan 现在直接传 `command/args` 的写法升级后即编译报错。

### 障碍 3：会话数据格式迁移

- `0.1.3-alpha.1`：Session 格式升级 v2，旧 v0/v1 日志经"不可变相邻 generation"自动迁移，保留原文件。
- `0.1.5`：V2→V3 再迁移，同样保留原文件，**但升级后的会话不支持降级读取**。
- 对 yuan 的两个待实测点：① 旧 JSONL resume 触发自动迁移是否成功；② 迁移生成新文件后 resume token（文件名 session id）是否保持。Cherry 专门写了双启动测试抓"resume 静默降级为新建会话"这类断链。

### 障碍 4：插件 API 破坏性调整

`0.1.3 ~ 0.1.6` 期间：`ctx.agent` 移除、`agent/session-start` 改为异步串行的 `agent/created`、Inbox 改为类型接口（`hasPending`/`claim` 退出公共 API）、`agentLoop.create()` 异步化并新增 session 锁、插件依赖改运行时解析。`packages/dsh-bridge` 的自研 cordis 插件在受影响清单上。

### 升级收益（对应上游修复/新增）

- `0.1.5-rc.1` 修复 DeepSeek 流式工具调用续传分片覆盖 call ID/名称（会导致会话无法重新打开）——直接影响会话完整性。
- Windows 专项：盘符根目录 workspace、控制台窗口闪现、子进程残留清理。
- 0.1.2 系列：长会话/密集消息性能优化、会话磁盘占用改善、`dsh <profile>` 启动、pnpm peer dependency 优化、Node 24.0–24.11.1 启动失败修复。

---

## 四、Cherry Studio 升级操作全流程还原（PR #20214）

两个 commit：`a8e3ae1ab2`（2026-09-08，主体改造，26 文件 +6307/-2009）→ `c7cc52452b`（2026-09-11，PR #20214 squash 合入 main，追加修复）。

### 第 1 步：版本原子升级

- 主仓 9 个 SDK 包 + `packages/dsh-bridge` 依赖清单（162 行变更）全部 `0.1.0-rc.7 → 0.1.2-rc.1`。
- pnpm override 移除 SDK umbrella 依赖（SDK 客户端硬依赖整套 `@deepseek-ai/dsh` CLI，宿主自带 runtime 时是纯浪费）：

```yaml
# 上游改为 optional/peer 后移除（PR #20214, discussion_r3965278746）
"@deepseek-ai/dsh-sdk-client@0.1.2-rc.1>@deepseek-ai/dsh": "-"
```

### 第 2 步：自建运行时启动入口（最重的改动）

- `packages/dsh-bridge/src/runtimeBin.ts`：基于 `@deepseek-ai/dsh-app-boot` 的 `boot()` + fail-loud 安装 + stdin EOF / SIGTERM / SIGINT 优雅退出；composition 路径经 `CHERRY_DSH_CONFIG` 环境变量传入；API key 只进子进程环境变量、不写 YAML。
- `runtimeEntries.ts`：57 个入口显式登记（官方包入口 + 自有 bridge plugin/bin）。
- 构建期全量预打包：tsdown 将全部入口打成 `dist/runtime/*.mjs`，`noExternal: () => true` 内联，仅 4 个原生依赖保持 external；含两个内容级 transform 补丁（Windows ACL 静态导入隔离、dsh-llm 版本号内联）——**对上游 dist 产物做精确正则替换，上游内容一变即构建失败**。
- SDK 侧 patch：给 `HarnessClientOptions` 补 `runtimeExecutable` / `runtimeArgs`。

### 第 3 步：Bun 执行器

- 捆绑 Bun 1.3.14：CI 按 `平台-架构` 下载官方 zip → sha256 校验 → `.bun-version` 版本标记 → asar.unpacked 分发。
- 运行时 `resolveDshBunRuntime()`：解压路径解析 + `--version` 实测比对版本标记 + 缺失时 i18n 提示。
- 启动参数：`runtimeExecutable: bun`，`runtimeArgs: ['--no-env-file']`，`dshBin` 指向自建入口，`processCwd` 固定到入口目录（防 Bun 发现 workspace preloads 绕过权限门）。

### 第 4 步：API 适配

采用新版 API：`ToolCallId`、branded `SessionSeq`、session snapshots、user-question 事件监听、四参数 command API；删除 developer-role 兼容 patch（新适配器原生支持）。

### 第 5 步：行为级增强（借升级顺带完成）

- 未验证 workspace 的工具调用直接拒绝。
- 工具审批拒绝原因在当前轮次内送达模型（不再排队到下一轮）。
- 全量模式 bash/pwsh schema 去掉提权参数；facts-based 工具守卫对过期/畸形请求返回纠正性错误。
- runtime 关停加有界资源清理；Windows ACL 仅在 Windows 加载；打包外部 runtime 补 Win32 进程依赖。

### 第 6 步：验证（配套升级测试文档）

- 离线双启动测试（`runtimeUpgrade.test.ts`）：真实 SDK + 认证 bridge 启动 runtime 两次，第一次提交 plan mode，第二次必须报 `noop`——专抓 resume 静默降级；模型端点为 dummy loopback，不花模型费。
- 回归套件：bridge/adapter/打包规则 + tsc。
- 8 项手动场景表：流式取消 / 文件审批 / plan 审阅 / 冷恢复 / 图片 MCP / Skill / 子代理 / 压缩。
- 旧数据规则：只验证 rc.1 写出的会话可恢复，**不承诺 rc.7 旧日志兼容**；采用前备份并用旧日志**副本**在隔离 profile 测试。

### 附：降级预检的教训

Cherry 对"不兼容已升级 DSH home 快速失败"（#20443 家族）经历 add → revert → 重做三个回合，最终形态：启动失败时记录 dsh 版本、给出明确修复指引。说明该功能真实必要但细节易错，需预留迭代空间。

---

## 五、同步策略评估：全量同步 vs 结构同步

### 5.1 全量同步（整体替换为 Cherry 的 DSH 子系统）的代价

1. **Bun 打包供应链**：每平台几十 MB 二进制 + 解压/版本标记/更新链路（若决策引入则为收益项）。
2. **两处脆弱构建 transform**：每次上游升版都要重推正则。
3. **最大障碍：Cherry 的 runtime 层不自包含**——`DshRuntimeConnection.ts` 深度编织其 `@application` 服务定位器、toolApprovalRegistry、userDataSqliteGuard、agentApiGateway、i18n 等主进程子系统，全量同步等于移植整个 `main/ai` 子系统。
4. **与 yuan 有意架构决策冲突**：yuan 的事件回调推送模型、自有 DshMcpToolBridge、modelInjection 边界均为有意设计，全量同步会推翻并牵连服务层重写。

### 5.2 结论：结构同步（采纳架构决策、保留自有实现边界）

| 采纳（Cherry 验证过的决策） | 保留（yuan 自有边界） |
|---------------------------|---------------------|
| 自建 boot entry 替代已死的 demo bin | 回调推送事件模型 |
| `dshBin` 启动模式 + SDK patch | 自有 DshMcpToolBridge / modelInjection |
| 构建期预打包 runtime（57 入口模式） | `packages/dsh-bridge` 插件与线协议（随升级适配 API） |
| SDK umbrella override | sessionsRoot / resume token 语义 |
| 捆绑 Bun 执行器（含 .bun-version 校验） | home 隔离（userData/dsh） |

升级收益拿到主要部分（demo bin 危机解除、全套修复、验证方法论），冲突面避开。

---

## 六、存量用户升级路径（旧版本 → 新版本）

### 6.1 线 A：内嵌 SDK（随 app 升级，真正的问题是数据）

| 事项 | 说明 |
|------|------|
| 旧会话日志 | 上游自动迁移（v0/v1→v2→v3），保留原文件、不支持降级读取；发版前必须实测：① 旧 JSONL resume 迁移成功；② 迁移后 resume token（文件名 session id）保持；③ 迁移失败的降级行为符合预期 |
| resume 失败行为决策 | 现状为静默降级新建（丢历史无感）；升级场景建议改为"提示后新建"（Cherry 同选择） |
| 应用降级防护 | `userData/dsh` 写入 runtime 版本标记，启动预检快速失败并给指引（借鉴 #20443 最终形态）；不做则降级用户可能神秘崩溃 |
| 备份提示 | 首次用新版启动且检测到旧格式会话时，告知用户 sessionsRoot 已保留原文件 |

### 6.2 线 B：独立 CLI（mise 线，机制现成）

| 用户状态 | 升级方式 |
|---------|---------|
| 新装 | `dist-tags.latest` 已是新版（现 `0.1.5-rc.2`），直接装到最新 |
| 已装旧版 | codeCli 管理界面触发更新 → 重跑 `installPackage('dsh')`（`mise use -g` 幂等覆盖）→ `prunePackage` 回收旧版本磁盘空间 |

注意：线 B 不锁版本，用户可能先于线 A 拿到 `0.1.5` 甚至 `0.1.6-alpha`；两线 home 隔离保证互不污染，但全局 `~/.dsh` 凭据格式的版本兼容逻辑需持续维护（已有 0.1.1 嵌套布局双向兼容先例）。

---

## 七、建议实施方案（三步走，结构同步）

| 步骤 | 内容 | 风险 |
|------|------|------|
| **第 0 步：自建 boot entry（在 0.1.0-rc.7 上完成）** | 参照 Cherry `runtimeBin.ts` 模式新建 yuan 自有启动入口（boot + fail-loud + stdin EOF/SIGTERM）；composition 经环境变量传入；在当前版本上验证启动/退出路径 | 零（不动版本，纯增量，失败可单独回退） |
| **第 1 步：版本原子升级 + API 适配** | 主仓 9 包 + bridge 84 包 → `0.1.2-rc.1`；SDK patch（runtimeExecutable/runtimeArgs）或改用 dshBin 模式；bridge 插件 API 适配；umbrella override | 中（一次性切换，依赖第 0 步就绪） |
| **第 2 步：验证 + 存量数据策略落地** | 双启动离线测试 + 8 场景手动验收（借 Cherry 清单）；旧 JSONL 迁移三件事实测；dshRoot 版本标记 + 降级预检；resume 失败改为提示后新建 | 低（测试为主） |

随第 1 步引入捆绑 Bun 执行器（`0.1.2-rc.1` 的启动模式以此为前提最顺），为 omp 形态 A 接入提供运行时前提（见 `oh-my-pi-tool-port-feasibility.md` 第八章）。

---

## 八、待决策点

| # | 决策点 | 选项 | 倾向 |
|---|--------|------|------|
| 1 | 旧会话迁移失败行为 | A. 静默降级新建（现状）/ B. 明确提示后新建 | B（Cherry 同选择） |
| 2 | dshRoot 版本标记 + 降级预检 | A. 做 / B. 不做 | A（#20443 证明必要，预留迭代空间） |
| 3 | 升级目标版本 | A. `0.1.2-rc.1`（Cherry 对齐）/ B. 直接 `0.1.5-rc.2` | A（Cherry 踩坑经验可直接复用；0.1.5 的 V3 会话迁移与插件 API 破坏叠加，风险翻倍） |
| 4 | SDK 启动适配方式 | A. 沿用 Cherry patch 思路 / B. 等上游 optional/peer | A（上游无时间表） |
| 5 | 捆绑 Bun 引入时机 | A. 随本次升级 / B. 推迟 | A（omp 形态 A 依赖此前提；0.1.2 启动模式顺势接入最省） |

---

## 九、参考资料

- Cherry Studio 升级 PR：https://github.com/CherryHQ/cherry-studio/pull/20214（squash commit `c7cc52452b`，前置 commit `a8e3ae1ab2`，分支 `origin/chore/dsh-sdk-0.1.2-rc.1`）
- Cherry 升级测试文档（PR 中被裁剪，存于前置 commit）：`docs/references/testing/dsh-runtime-upgrade.md` @ `a8e3ae1ab2`
- Cherry 降级预检迭代：`17e3332e4f`（add）→ `866ed6a005`（revert）→ `3e36217b97` / `3ec837c1d6`（重做 + 版本记录）
- Cherry 捆绑 Bun 分发：`scripts/download-binaries.js`（`BUN_VERSION`、`.bun-version`、sha256）、`src/main/ai/runtime/dsh/bunRuntime.ts`（运行时校验）
- DeepSeek Harness releases：https://github.com/deepseek-ai/deepseek-harness/releases（v0.1.2-rc.1 / v0.1.5-rc.1 说明含破坏性变更清单）
- 本项目相关文件：
  - SDK 动态加载：`src/main/utils/aiRuntime/runtimes/dsh/dshSdk.ts`
  - 运行时连接：`src/main/utils/aiRuntime/runtimes/dsh/DshRuntimeConnection.ts`（启动参数 L324-337、resume 降级 L351、resume token 语义 L732）
  - composition 生成：`src/main/utils/aiRuntime/runtimes/dsh/compositionBuilder.ts`（demo bin 入口 L53-55）
  - bridge 线协议：`packages/dsh-bridge/src/protocol.ts`（双端同版本约束）
  - bridge 依赖清单：`packages/dsh-bridge/package.json`（84 个锁定子包）
  - CLI 安装/回收：`src/main/utils/aiRuntime/codeCli/packageManager.ts`（installPackage L403、prunePackage L798）
  - CLI 预设：`src/shared/data/presets/codeCliTools.ts`（DSH 条目 L138-151）
  - 凭据格式兼容：`src/main/utils/aiRuntime/codeCli/deepSeekHarness/config.ts`（0.1.1 嵌套布局双向兼容 L334-354）
- 关联文档：`docs/oh-my-pi-tool-port-feasibility.md`（omp 接入，第八章依赖本文件的 Bun 供应链前提）
