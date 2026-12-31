# Windows 数据目录、启动可靠性与进程清理实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use `- [ ]` checkboxes for tracking.
>
> 本文是方案阶段的工作包与任务级计划，用于锁定改动边界、接口和验收口径。开始实施前，按工作包补充零上下文实现步骤；在 Sir 明确同意开始前不修改源码。

**Goal:** 让 Windows 安装版遵循安装器里用户选择的数据目录，把所有运行数据从 ProgramData 迁出且失败可见，修复主窗口隐身/GPU 不可用、孤儿进程、静默退出安装更新，并补齐启动可观测性、设置自检与签名发布门禁。

**Architecture:** 新增唯一的启动入口，按「debug 覆盖 → `--user-data-dir` → portable → 安装器 `yuna-data.ini` → 旧安装默认」确定数据根，业务数据全部由该根派生；旧数据只在确认后复制、校验、原子切换，保留源目录。主窗口显示、GPU 兼容模式、子进程 Job Object 与退出硬时限分别抽成独立模块接到主进程；启动日志先于业务模块落盘，设置通过 nodeServer 查询与自检。

**Tech Stack:** Electron 44、TypeScript、Jest、styled-components、antd、nodeServer 路由、electron-builder 26.x/NSIS、Windows Job Object（`@deepseek-ai/dsh-win32-process` / Koffi）、PowerShell/signtool 签名校验。

**Design:** [Windows 数据目录、启动可靠性与进程清理设计](./2026-12-29-windows-startup-data-resilience-design.md)

## Global Constraints

- 源码修改需单独获得开始指令；方案阶段只允许改文档。
- 当前工作树可能已有其他会话的改动（含 native/cua、插件等），不得覆盖、`git add -A` 或顺手格式化无关文件；实施使用隔离分支/worktree，并从最新可用的提交基线开始。
- `src/main/main.ts`、`src/main/utils/openclaw/updater/index.ts` 等热点文件已有并发提交；修改前 `git diff` 核对，合并后重跑检查。
- TypeScript 不使用 `any`；新增核心逻辑必须配 Jest；UI 组件/页面以验收驱动测试。
- 每次检查和门禁按「相关 Jest → lint（改动文件）→ typecheck（改动文件）→ rules 检查」串行执行；全量门禁留给最终验收。
- 所有点击类交互节流或进行中禁用；按钮默认图标 + `title` + `aria-label`，主提交按钮可保留文字。
- 渲染层颜色、字号、字重使用项目 token；不引入内联样式；不提交构建产物、大文件或凭据。
- 不引入 `--no-sandbox` 自动降级；不静默切换数据目录；不删除或覆盖旧数据；不擅自修改第三方二进制或依赖。
- 不改变已在 `9ffef7597` 提交的“自动检查默认关闭”语义。
- 真实签名依赖发布方证书/云签名凭据；无凭据时只能完成代码与门禁，不能宣称签名闭环。
- Windows 实机验收使用隔离的 `PORT` / CDP / Inspector / `YUNA_DEBUG_USER_DATA` / ProgramData 名称，结束清理进程树与测试数据。

## 工作包边界

| 工作包 | 交付物 | 依赖 | 主要改动面 | 完成标准 |
| --- | --- | --- | --- | --- |
| A 引导、数据根与迁移 | 单一入口、安装器选择解析、结构化探测、日志路径、业务数据迁出、显式迁移 | 无 | `entry.ts`、bootstrap/path 模块、`folderAssets.ts`、`logger.ts`、安装器脚本 | 安装器三种选择按预期生效；ProgramData 不再被新版本写入；失败可定位且不换目录 |
| B 主窗口、单实例与 GPU | 强显控制器、统一唤醒入口、GPU 一次自动降级 | A 的入口与状态文件 | `main.ts`、窗口/托盘/菜单调用方、GPU 模块、设置项 | 首帧事件不触发时窗口仍可见；二次启动可唤醒隐藏/加载中窗口；GPU 不可用可自动恢复 |
| C 进程清理与退出更新 | 共享 Job/登记表、MCP 托管、退出硬时限、更新退出提示 | A 的固定状态/日志接口 | `LocalLlmProcessTree.ts`、`mcp/host/stdio.ts`、`main.ts` 退出清理、updater | 正常退出、清理超时、主进程硬杀三种场景均无托管子进程残留；退出安装需明确确认 |
| D 可观测性、设置与发布 | 启动指纹、自检路由/设置页、安装器完成页核验、签名门禁与文档 | A/B/C 的日志/状态 | 启动日志模块、nodeServer、`ApplicationSettings`、安装器/发布脚本、workflow | 设置页可看路径并跑写入自检；发布缺证书即失败；安装后产物签名验证通过 |

---

## 工作包 A：引导、数据根与迁移

### A1. 建立唯一引导入口

**Files:**
- Create: `src/main/entry.ts`
- Modify: `vite.config.ts`（主进程入口与 banner）
- Modify: `src/main/bootstrapUserData.ts`（先变成薄接线，不改变现有行为）
- Test: 现有 `src/main/__tests__/bootstrapUserData.test.ts`、构建/打包冒烟

**Interfaces:**
- `entry.ts` 只静态导入 Electron/Node 内置模块和纯数据路径模块；完成路径与日志初始化后 `await import('./main')`。
- 删除 Vite banner 中 userData/portable/debug 的重复解析和探测；保留启动 uptime 打点。
- 本任务不改变目录选择结果，只保证主进程业务模块求值前已完成同一份引导逻辑。

**Acceptance:**
- 开发、打包、`--portable`、`YUNA_DEBUG_USER_DATA` 路径行为与当前一致（为 A2 建立可对比基线）。
- `vite.config.ts` 不再存在第二份 `yuna_database`/探测代码。

### A2. 解析必须遵循安装器选择

**Files:**
- Modify: `src/main/utils/userDataPath.ts`、`src/main/utils/installerDataChoice.ts`、`src/main/bootstrapUserData.ts`
- Test: `src/main/utils/__tests__/userDataPath.test.ts`、`src/main/utils/__tests__/installerDataChoice.test.ts`、`src/main/__tests__/bootstrapUserData.test.ts`、新增 `--user-data-dir` 解析测试

**Interfaces / rules:**
- `InstallerDataChoice` 保持 `system | yuna_database | custom(root)`。
- 路径优先级固定：`YUNA_DEBUG_USER_DATA` → `--user-data-dir`（等号/空格两种形式）→ `YUNA_PORTABLE_DIR` / `--portable[=path]` → 安装器 `yuna-data.ini` → 无安装器记录的旧安装默认。
- `system` 使用 Electron 默认 `userData`；`yuna_database` 解析到安装目录同级；`custom` 使用绝对根目录。移除“打包版无条件默认 `yuna_database`”。
- `yuna-data.ini` 缺失时走旧安装默认并进入迁移探测；文件存在但不可读/非法 mode/相对 root 必须报错，不静默跳过。
- `bootstrap.json` 只记录上次生效根和迁移/GPU 运行状态，不能成为第二个目录选择源。

**Acceptance:**
- 三模式安装器选择的单测覆盖 + 升级回显值；debug/portable/CLI 的单次覆盖测试；非法/缺失 INI 的差异测试。
- 安装器选择变化能被应用识别（例如对比 `activeRoot` 与安装器解析根）。

### A3. 结构化探测、固定 probe 与启动日志基础

**Files:**
- Modify: `src/main/utils/userDataDirPrepare.ts`
- Create: 早期启动日志模块（固定 `%LOCALAPPDATA%\Yuna\logs\startup.log`）
- Modify: `src/main/bootstrapUserData.ts`
- Test: `src/main/utils/__tests__/userDataDirPrepare.test.ts`、启动日志测试

**Interfaces:**
- 探测返回 `{ ok: true } | { ok: false, stage, path, code?, errno?, message }`；不再返回布尔值吞错。
- 固定探测文件名 `.yuna-write-probe`；启动时清理历史 `.yuna-write-probe-*`。
- 启动日志 JSON Lines，带时间戳/事件名；写日志自身失败也必须可见（弹窗/错误输出）。
- 选择目录失败在业务模块加载前弹出路径、阶段、错误码与“重试 / 重新运行安装程序选择其他目录 / 退出”；禁止自动回退 `%APPDATA%\Yuna` 或 `yuna_database`。

**Acceptance:**
- 覆盖 mkdir/open/write/unlink 各失败阶段、权限/句柄类错误、历史残留清理失败；证明不会生成新随机 probe。
- 即使 `userData` 与 ProgramData 不可写，用测试注入日志路径验证错误反馈链路。

### A4. 业务数据迁出 ProgramData

**Files:**
- Modify: `src/main/config/folderAssets.ts`、`src/main/utils/programData.ts`、`src/main/utils/logger.ts`
- Modify: 引用 `PROGRAM_PATH` / `LOG_PATH` / `DATABASE_PATH` 的模块与测试（按 grep 清单核对）
- Test: 目录派生、日志路径、数据库路径相关 Jest

**Interfaces / rules:**
- 当前生效用户数据根成为所有可变运行数据的父根；数据库、主日志、下载缓存、AI 运行时等 19 类目录不再从 ProgramData 派生。
- `app.setPath('logs', <userData>/logs)`，业务主日志与已有 `logs/` 合并；`folderAssets.LOG_PATH` 跟随 `app.getPath('logs')`。
- `PROGRAM_DATA_NAME` / ProgramData 路径只允许存在于旧数据探测与迁移源列表；新版本不创建/写入 `%ProgramData%\YuanPlatform`。
- `createProgramFolder` 等初始化在新根下进行；`sessionData` 跟随当前 `userData`。

**Acceptance:**
- 所有目录常量在安装器 `system`、`yuna_database`、`custom` 三种根下跟随；不存在写死的 `C:\ProgramData`；测试无残留。
- 运行中的数据库和日志实际落到所选根，错误信息带新路径。

### A5. 显式迁移状态机

**Files:**
- Create: 迁移规划/执行/校验纯核心与主进程服务（单一职责拆分）
- Modify: `src/main/bootstrapUserData.ts` / entry 流程、启动状态文件读写
- Test: 新增迁移单测/集成测试（临时目录、SQLite/WAL、冲突、失败注入）

**Interfaces:**
- `planMigration` 输出源列表、目标、动作与阻塞原因；`executeMigration` 逐项复制，返回结果，不修改源。
- 校验：文件数量/大小、关键配置 hash、数据库 `PRAGMA integrity_check`，处理遗留 `-wal/-shm`。
- 状态文件原子写入 `activeRoot`、上次安装器选择签名、`pendingMigration`；迁移成功前不得启用新根。
- 规则：ProgramData 的旧运行数据必须在启动数据库前迁移；旧 `yuna_database` 允许用户选稍后继续使用但不混用其他 profile；安装器选择与上次生效根不同时提示迁移。
- 迁移在业务模块/数据库/日志器初始化前执行；若不能保证另一实例未写同一根，则中止并提示。
- 设置页不提供第二套数据目录选择；更换目录只能通过重新运行安装程序修改安装器选择。

**Acceptance:**
- 成功、目标冲突、源不存在、部分复制失败、校验失败、SQLite 损坏/WAL 场景均有测试，失败后旧根保持可用且不更新状态。
- 模拟“安装器从 system 改为 custom”触发迁移提示，确认前不切目录。

### A6. 安装器选择保留与回归

**Files:**
- Keep: `assets/installer.nsh` 的 `YunaData*` 页面、INI 写入、升级回显、`icacls` 授权
- Modify: 安装器相关测试
- Test: `src/main/__tests__/installer-user-data-path.test.ts`、安装器脚本文本测试

**Acceptance:**
- 安装器仍写入/回显三种 mode 与 root；不删除 `customPageAfterChangeDir`。
- 应用读取路径与安装器写入字段保持一致；旧 INI 兼容与非法 INI 报错测试通过。

---

## 工作包 B：主窗口、单实例与 GPU

### B1. 主窗口显示状态机（纯逻辑）

**Files:**
- Create: 主窗口显示控制器纯逻辑（时间输入可注入）
- Test: 新增 fake timer 单测

**Interfaces / rules:**
- 输入：窗口是否存在/加载中/已销毁、初始意图（show/minimize/hide）、是否被显式唤醒、`ready-to-show`/`did-finish-load` 事件、5 秒超时。
- 输出：一次且仅一次显示/聚焦/最小化/隐藏动作；重复调用幂等；显式隐藏/启动最小化不得被普通超时强行显示。
- 记录触发来源与相对创建耗时。

### B2. 接入主窗口创建与 `ready-to-show`

**Files:**
- Modify: `src/main/main.ts`
- Test: 主窗口逻辑单测 + 隔离实际启动验收

**Rules:**
- `new BrowserWindow({ show:false })` 后立即登记控制器与 5 秒硬超时；`did-finish-load` 后 1 秒作为第二触发。
- `ready-to-show` 回调先按初始意图显示/隐藏/最小化，再异步执行文件投递、MCP、quick start；`aria2ApplicationReady` 等不再是显示前置条件。
- 任何被 `await` 卡住的后置步骤不能阻塞 `show()`；异常写日志但不吞显示。

### B3. 第二次启动/托盘/菜单统一强显入口

**Files:**
- Modify: `src/main/main.ts` 的 `second-instance`、托盘/菜单/快捷入口显示函数、`src/main/utils/openclaw/main/main-window-focus.ts`
- Modify callers: tray、menu、quickStart、MCP 协议处理等当前直接 `show()` 的入口
- Test: 新增/更新 `second-instance`、托盘显示测试

**Rules:**
- 现有窗口：`restore()`（若最小化）→ `show()` → `focus()`；隐藏窗口也走强显。
- 创建中/加载中：登记显式唤醒，窗口创建后按强显状态机显示。
- 无窗口/已销毁且 app 已 ready：只触发一次创建；创建中再次请求不并发建窗，重复请求合并。
- 所有显式唤醒只走一个入口，失败原因写启动日志。

### B4. GPU 兼容模式与一次性自动降级

**Files:**
- Create: GPU 兼容策略纯逻辑 + 主进程接线
- Modify: 启动入口的硬件加速设置读取、`main.ts` 的 `child-process-gone` 处理、设置项/更新重检入口
- Test: GPU 策略 fake timer 单测 + `YUNA_DISABLE_GPU=1` 实机验收

**Rules:**
- 引导阶段读 `hardwareAcceleration`、`YUNA_DISABLE_GPU=1` 与持久化兼容模式。
- 启动 30 秒内 GPU `launch-failed`，或窗口尚未首帧时连续 2 次 GPU 异常退出 → 记录原因/版本/时间，写入兼容模式，`app.relaunch` 带 `--disable-gpu` 重启一次。
- 已在软件模式或同一版本/时间窗已降级过 → 不再自动重启，提示可恢复错误；设置可“重新检测硬件加速”并清除状态。
- 不启用 `--no-sandbox`。

---

## 工作包 C：进程清理与退出更新

### C1. 抽取 Job Object 与进程登记表

**Files:**
- Create: 共享 Win32 Job 辅助（从 `src/main/utils/localLlm/LocalLlmProcessTree.ts` 抽取，不复制两份实现）
- Create: 托管子进程登记表/管理器（登记、退出移除、并行终止、总截止）
- Modify: `LocalLlmProcessTree.ts` 改为使用共享实现
- Test: 现有 LocalLlm 进程树测试迁移；新增普通子进程+孙进程 Job 测试

**Rules:**
- Windows 使用 `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`；Job 不可用回退 `taskkill /T /F`，非 Windows 保持进程组语义。
- 子进程自然退出时关闭 Job，防止孙进程残留；退出时并行终止并等待活动进程归零。
- 只托管本应用拥有的长驻服务，不托管用户主动打开的外部程序。

### C2. MCP stdio 与长驻服务接入

**Files:**
- Modify: `src/main/utils/aiRuntime/mcp/host/stdio.ts`
- Modify: 本地 LLM、MCP 守护、OpenClaw Gateway、统一守护、DSH 运行时、ACP/工具 worker 的已登记长驻入口
- Test: MCP stdio 关闭/自然退出测试、进程树集成测试

**Rules:**
- `spawnNodeChild` 返回的每个 stdio child 立即登记 Job；`cmd.exe → npx → node` 孙进程随 Job 终止。
- `close()` 保持先关 stdin 的优雅关闭，再在短超时后终止 Job；不再只依赖 `child.kill()`。
- 子进程意外退出也要关闭 Job；最近提交 `576faa043` 的 DSH 清理接入登记表，不覆盖其逻辑。

### C3. 退出总硬时限与强杀兜底

**Files:**
- Modify: `src/main/main.ts` 的 `runShutdownCleanupOnce` / `handleBeforeQuit`、`src/main/utils/shutdownGate*` 接线
- Test: 退出时限单测、进程树模拟验收

**Rules:**
- 退出闸门之后的既有清理增加总截止时间；不能因单个 await/模块卸载悬挂而无限等待。
- 超时先通过登记表并行终止全部托管 Job，再 `app.exit`；在退出日志中列出未完成的清理阶段。
- 正常顺序仍先关数据库等关键资源；主进程被外部硬杀时由 Job close 兜底。

### C4. 退出时安装更新

**Files:**
- Modify: `src/main/utils/openclaw/updater/index.ts`
- Modify: `src/main/main.ts` 退出确认/退出编排
- Modify: 更新状态/设置页的错误与手动安装入口
- Test: `src/main/utils/openclaw/updater/__tests__/appUpdaterAutoUpdate.test.ts`、退出流程测试

**Rules:**
- `autoUpdater.autoInstallOnAppQuit = false`。
- 已下载更新且用户主动退出时弹“取消 / 仅退出 / 退出并安装更新”；系统关机/会话结束或更新页主动安装不重复提示。
- 选择安装时先完成清理，再显式 `quitAndInstall`；加幂等标志；清理失败不静默安装。
- 安装失败/中断保留可重试状态，更新页提供重试与“下载完整安装包”入口；不改自动检查默认关闭的行为。

---

## 工作包 D：可观测性、设置与发布

### D1. 启动指纹与时间线

**Files:**
- Modify: 早期启动日志模块（A3）
- Create: 环境探测（父子进程、完整性级别/elevation）与事件写入
- Test: 纯分类/脱敏/JSONL 单测

**Rules:**
- 启动日志记录：版本、启动参数摘要（脱敏）、父进程 pid/名称/路径/分类、完整性级别（Low/Medium/High/System 或 unknown）、是否 Elevated。
- 路径候选、安装器选择、显式覆盖来源、探测失败阶段/错误码；GPU 失败与兼容模式；`ready-to-show` / `did-finish-load` / `show()` 时间；退出更新选择与清理超时。
- 优先用现有 Win32 绑定读 TokenIntegrityLevel/elevation 与父进程信息，不在启动路径额外起 PowerShell；失败写 unknown 及原因。
- 业务主日志迁到 `<userData>/logs`，启动日志固定在 `%LOCALAPPDATA%\Yuna\logs\startup.log`；凭据不得入日志。

### D2. nodeServer 数据/日志状态与自检接口

**Files:**
- Modify: nodeServer `NodeIPCServerUrl` 枚举与 router
- Create: 服务端处理（状态/自检/打开目录）与纯核心
- Test: handler 单测；自检边界测试

**Rules:**
- 状态返回：当前生效 userData/运行数据根/业务日志目录/启动日志路径/来源（安装器/默认/显式覆盖）、提权与待迁移/兼容渲染提示。
- 自检只写固定 probe 文件并立即清理；返回每路径的成功/失败、阶段、错误码、耗时；不访问数据库或用户配置。
- 目录打开走主进程 shell/nodeServer 封装；渲染层不直接读文件系统。
- 路由遵循项目 POST 约定，请求期间 UI loading。

### D3. 设置页“数据与日志”区

**Files:**
- Modify: `src/renderer/src/features/settings/pages/ApplicationSettings/index.tsx` 及同目录组件/hook
- Test: 组件交互测试（若与现有页面测试模式一致）+ 实际 UI 验收

**Rules:**
- 显示路径、来源、告警（无安装器选择/待迁移/提权/兼容渲染）。
- 提供“打开数据目录”“打开日志目录”“数据目录写入自检”按钮，使用现有设计组件与样式体系，图标 + `title` + `aria-label`，请求期间 loading/禁用。
- 不增加会与安装器选择冲突的数据位置切换入口。
- 明暗主题、窄窗口、长路径换行实际核对。

### D4. 安装器完成页与快捷方式核验

**Files:**
- Modify（仅在复现需要时）: `assets/installer.nsh` 或受控模板补丁脚本
- Create/Modify: 打包验证脚本或测试
- Test: 安装器脚本静态校验 + 实际安装

**Rules:**
- 当前 electron-builder 模板的完成页 `StartApp` 使用 `${StdUtils.ExecShellAsUser}`，不得引入 `nsExec` 启动主程序。
- 先复现实际 0.0.9 安装包的 `nsExec.exe` 行为再决定是否改模板；当前依赖未复现时只加回归校验。
- 快捷方式参数保持一致；若需要工作目录，安装后明确设置为 `$INSTDIR`，卸载/重装不残留旧参数。
- 保留数据目录页与 INI 选择逻辑（A6）。

### D5. Windows 签名发布门禁

**Files:**
- Modify: `package.json`（win/nsis 签名相关配置，仅发布构建强制）
- Modify: `.github/workflows/publish.yml`、`scripts/release-win.ts`
- Create: 签名/未签名产物验证脚本与测试
- Modify: 发布文档

**Rules:**
- 支持 electron-builder PFX 环境变量或 Azure Trusted Signing；固定 SHA-256 与 RFC 3161 时间戳、`publisherName`、`verifyUpdateCodeSignature`。
- `release:win`/CI 无证书或发布名未配置时 fail-fast；本地未签名冒烟构建保留显式逃生口，不默认放宽。
- 发布后校验安装包、`yuna.exe`、卸载器、更新安装器签名与时间戳；第三方二进制不伪称由本项目签名。
- 证书/云签名凭据由发布方提供，不写入仓库；无凭据时不宣称签名完成。

### D6. 回归、文档与验收

**Files:**
- Modify: `AGENTS.md` 数据目录规则；新增 Windows 启动排障文档；更新提及 ProgramData/logFolder 的文档
- Test: 最终相关 Jest、lint、typecheck、rules:check、打包/安装验收

**Acceptance:**
- 文档定稿新路径、安装器选择、迁移、日志、软件渲染、`--no-sandbox` 最后手段与签名核验。
- 串行执行全部门禁；在隔离调试实例做 A–D 的真实验收并登记未覆盖环境（GPU 被安全软件拦截、真实证书签名等）。
- 清理所有临时实例、测试数据与进程，确认无遗留端口/Job。

---

## 实施顺序与合并策略

1. A1–A4（唯一入口、安装器路径解析、结构化探测、数据根）作为第一批，先跑通并评审。
2. A5–A6（迁移状态机、安装器回归）单独提测；不先改 UI。
3. B（窗口/单实例/GPU），依赖 A 的状态文件与入口。
4. C（Job 共用、MCP 托管、退出硬时限、更新退出确认）。
5. D（启动指纹、自检、设置页、安装器完成页核验、签名门禁、文档）。
6. 以上可在独立分支按序提交；若多人并行，B/C 不直接共用同一文件版本，合并后至少重跑相关 Jest 与 typecheck。

## 执行前检查

- Sir 明确确认开始实施。
- 先从主分支/worktree 刷新当前 HEAD 与未提交改动清单；选择独立分支/worktree，避免覆盖并行会话改动。
- 从本计划为当前工作包补充零上下文实现步骤（精确代码片段、命令、预期失败/通过输出），再按 `executing-plans` 或 `subagent-driven-development` 执行。
