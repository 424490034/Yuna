# Filee 文件转换后台能力 — 集成实现细节

> 上游：https://github.com/KnifeLemon/Filee （MIT, v2.3.0）
> 适用版本：Yuna 0.0.2（2026-11-07 打包验收通过）
> 定位：Yuna 平台的通用文件转换后台能力，同时供 IDE 内核（MCP 工具族）、
> nodeServer 端点（渲染层 UI 预留）与渠道会话（文件回发）三条链路调用。
> 详细文档见 [docs/filee-integration](../filee-integration/README.md)。

## 一、架构总览

```
[IDE 内核 Agent]           [渲染层 UI（预留）]        [渠道会话（Telegram/飞书/OneBot）]
      │ MCP 工具调用              │ nodeServer HTTP           │ Agent 调 filee 转换后回发
      ▼                          ▼                          ▼
mcp builtins: filee (13 工具)   /filee/* (9 端点)          channelFileReplyTools
      └──────────────────────────┬──────────────────────────┘
                                 ▼
              src/main/utils/filee/  核心层
               ├─ CliManager        安装状态机 + 下载解压 + SHA256 校验
               ├─ FileeTaskManager  任务状态机 + p-queue 并发 2 + watch 常驻
               ├─ cliArgs/cliProcess CLI 参数构建与子进程执行（适配层）
               └─ paths/vendor      路径常量 / 平台映射 / SHA256SUMS 解析
```

## 二、CLI 获取（三级优先级，两者兼容）

状态机：`not_installed → downloading → ready | error`

检测优先级（`CliManager.getFileeCliSnapshot`）：

1. **userData 下载目录**（`{userData}/filee/app`，source=`bundled-download`）——用户手动升级语义
2. **打包内置目录**（`{resourcesPath}/filee/win32/x64`，source=`bundled-app`）——安装包出厂兜底
3. **用户自装 Filee**（PATH / 常见安装路径，source=`user-installed`）

### 2.1 一键下载（CliManager.startFileeDownload）

- 资产：按平台/架构从 `FILEE_ASSET_NAMES` 表取包名（win x64 = Portable.zip 153MB）
- 下载源候选序：`YUNA_FILEE_MIRROR` 环境变量镜像 → GitHub 官方 → ghproxy.net → gh-proxy.com
- 双层校验：minBytes 下限（130MB）+ SHA256SUMS 官方清单比对（不匹配删包换下一镜像，
  实测拦截了 ghproxy.net 截断包 9.9MB）
- 解压：系统 tar.exe（Win10+ 原生支持 zip），unix 补可执行位
- 落位：`{userData}/filee/app/filee-cli.exe`，版本标记 `{userData}/filee/.version`
- 竞态防护：remove 触发代际 +1，进行中的旧下载流程各落盘步骤前自检失效

### 2.2 固定版本

`FILEE_VERSION = '2.3.0'`（types.ts），升级 = 改常量 + 资产名表 + minBytes 表 +
prepare-filee.mjs 四处同步。

## 三、转换任务模型

- **提交**（`submitFileeConvert`）：立即返回 `FileeTask`（taskId），p-queue 并发 2
- **状态**：`queued → running → done | error | cancelled`
- **取消**：queued 直接标记；running 杀进程（运行表登记句柄，取消方先行标记防覆盖）
- **结果解析**：CLI stdout 行级判定（`ok <源> -> <输出>` / `fail <源>: <原因>`），
  逐文件回填 `task.results`，不依赖整体退出码
- **退出码语义**：0 全部成功（含跳过）/ 1 部分失败或取消 / 2 参数错 / 3 无可转换
  （≤30 分钟兜底超时）
- **watch 常驻**：独立于队列，进程表管理；stdout/stderr 持续消费写日志防 pipe 阻塞；
  应用退出时 `killAllFileeProcesses()`（main.ts will-quit）收割全部子进程防孤儿

## 四、nodeServer 端点（全部 POST）

| URL | 说明 |
|-----|------|
| `/filee/cli/status` | 安装状态快照（含下载进度） |
| `/filee/cli/download` | 触发后台下载 |
| `/filee/cli/cancel-download` | 取消下载 |
| `/filee/cli/remove` | 删除运行时（重置） |
| `/filee/convert` | 提交转换（sources/target/outputDir/quality） |
| `/filee/task/status` | 查任务（taskId） |
| `/filee/task/list` | 最近任务列表（limit ≤100） |
| `/filee/task/cancel` | 取消任务 |
| `/filee/watch` | 提交文件夹监听（folder/target/moveOriginals） |

注册三件套：`NodeIPCServerUrl.Filee*` 枚举（consts/router.ts）→
`router/ai/basics.ts` FileeFunc 映射 → `server/filee/index.ts` handler。

## 五、MCP 工具族（builtin.filee，13 工具）

默认 `autoStart: false`（用户显式启用）；读类 3 工具自动批准
（`filee_status` / `filee_list_formats` / `filee_task_list`）。

| 工具 | 语义 | 模式 |
|------|------|------|
| filee_status | CLI 安装状态/下载进度 | 同步 |
| filee_install | 触发 CLI 下载 | 同步（后台下载） |
| filee_list_formats | 格式清单（CLI 动态 `formats --json`，未装降级静态矩阵） | 同步 |
| filee_convert | 提交转换（--to 格式语义） | 异步 taskId |
| filee_convert_status | 查任务进度/逐文件结果 | 同步 |
| filee_convert_cancel | 取消任务/停 watch | 同步 |
| filee_merge_pdf | merge-pdf 预设 | 同步执行 |
| filee_split_pdf | pdf-split 预设 | 同步执行 |
| filee_compress_pdf | compress-pdf 预设 | 同步执行 |
| filee_extract_archive | extract 预设（zip/7z/rar/tar.gz/iso…） | 同步执行 |
| filee_create_archive | zip-all 预设（多文件→单 zip） | 同步执行 |
| filee_watch_folder | watch 常驻（--move-originals 可选） | 常驻任务 |
| filee_task_list | 最近任务 | 同步 |

注册四件套：`builtins/filee/index.ts`（工厂 + registerTool）→
`defaults.ts` BUILTIN_SERVER_DEFS 条目 → `seed.ts` BUILTIN_SEED 条目
（`types.ts` BuiltinId 联合）→ `runtimes/agentMcpServers.ts`
BUILTIN_NAME_TO_ID 会话挂载映射（`filee: 'builtin.filee'`）。

> 会话级 MCP 挂载为创建时快照：已存在的旧会话不会自动获得新启用的 filee 工具，
> 新建会话才能挂载。tool_search 新登记的工具自下一轮对话起可调用（预期行为）。

## 六、CLI 接口实测口径（v2.3.0）

```
filee convert <files...> --to <format> | --preset <id> [--quality N] [-o dir]
filee watch <folder> --to <format> [--move-originals]
filee formats [<format>] [--json]     # 动态格式清单（含 category/extensions/writable）
filee presets [--json]                # 143 个预设
filee engines [--json]                # 引擎状态
filee version                         # "filee 2.3.0"
```

stdout：`ok    <源> -> <输出>` / `fail  <源>: <原因>` / `Converted N of M file(s).`

关键实测结论：

- **归档是预设不是格式**：`--to zip` / `--to extract` 无效，必须用
  `--preset zip-all` / `--preset extract`（cliArgs.ts 已按预设语义实现）
- **pdf→docx 免引擎直转**：v2.3.0 内置 DocumentReader+DocxWriter，`formats pdf`
  中 docx 为直接目标（48 个直接目标），无需 LibreOffice；文字版转换文本保真实测通过
- **老 Office 格式需引擎**：doc/odt/rtf 等依赖 7 个可选引擎（FFmpeg/LibreOffice 等），
  CLI 首次用到时自行下载（Filee 自管理，Yuna 不介入）
- **动态格式清单**：`filee_list_formats` 优先执行 `formats --json` 返回真实矩阵，
  解析失败或 CLI 未装时降级内置静态矩阵

## 七、目录与配置

```
{userData}/filee/
├── app/          # 解压目录（filee-cli.exe + 内置引擎 + 依赖）
├── downloads/    # 发布包临时目录（解压后即删）
└── .version      # 版本标记（与 FILEE_VERSION 比对判定就绪）

{resourcesPath}/filee/win32/x64/   # 打包内置（app.isPackaged 时生效）
```

环境变量：`YUNA_FILEE_MIRROR`（自定义镜像，http(s) 前缀，插入官方源之后优先使用）。

## 八、渠道文件转换回发（Telegram / 飞书 / OneBot）

渠道用户发文件 → Agent 调 filee 工具转换 → 转换产物回发到渠道。实现于 `server/channels/`：

- **类型层**：`OutboundContent` 新增 `{type:'file', absPath, filename?}` +
  `isFileOutboundContent` 守卫；`ChannelFileReplyCore.ts` 提供文件校验
  （绝对路径/非空/≤50MB）与 `sendFileViaAdapter`（能力闸门：`capabilities.supportsFile`）
- **适配器 file 分支**：
  - Telegram：`sendDocument`（telegraf `Input.fromLocalFile`，multipart 上传）
  - 飞书：`im.file.create` 上传得 `file_key` → `msg_type:'file'` 两步发送
  - OneBot：`upload_group_file` / `upload_private_file` action（本地绝对路径）
  - QQ 官方 bot：富媒体接口需审核白名单，降级为文件路径提示文本
- **Agent 回发工具**：`channelFileReplyTools.ts` 的 `send_file_to_channel` 工具，
  经各适配器 `buildAgentTools` 挂载进渠道会话工具集
- **提示词注入**：`channelTurnPromptCore` 新增 `hasFileAttachment` 选项——本轮消息含
  `file_ref` 附件时注入「附件绝对路径规则 + filee 转换 + send_file_to_channel 回发」指引
- **微信暂缓**：媒体走 CDN 密文（`supportsFile: false`），收发均不可用

## 九、打包集成（package:win:all）

```
pnpm run package:win:all
# = node scripts/prepare-filee.mjs && node scripts/package-timer.mjs --win --x64
```

### 9.1 prepare-filee.mjs（打包前置）

- 下载 Filee Portable（镜像链 + SHA256 校验，与运行时下载同源）→ 解压到
  `resources/filee/<platform>/<arch>/`（win = `win32/x64` 嵌套布局）
- 哨兵校验：`engines/7zip/7z.exe` 存在 + 文件数达标（≈342）
- 已存在自动跳过；`--force` 重下、`--check` 仅校验；完成写 `resources/filee/.prepared` 标记
- `install:all` 亦接入（失败不中断，可后续单独补装）

### 9.2 electron-builder extraResources（关键路径口径）

**本次打包发现并修复的缺陷**：三处路径口径曾不一致——

| 位置 | 口径 |
|------|------|
| prepare-filee.mjs 输出 | `resources/filee/win32/x64/`（嵌套） |
| 运行时 fileeBundledCliPath()（paths.ts） | `{resourcesPath}/filee/win32/x64/filee-cli.exe`（嵌套） |
| package.json win extraResources（修复前） | `resources/filee/win32-${arch}/`（连字符，**目录不存在**） |

from 目录不存在时 electron-builder 静默跳过 → 安装包内 Filee CLI 会整体缺失。
已修复为嵌套口径（package.json build.win.extraResources）：

```json
{
  "from": "resources/filee/win32/",
  "to": "filee/win32/",
  "filter": ["!**/*.pdb", "!**/*.xml"]
}
```

注意区分：`resources/bin/win32-${arch}/`、`resources/binaries/win32-${arch}/`
是真实存在的连字符布局，**勿动**；`.prepared` 标记在 `resources/filee/` 顶层，
不在 from 范围内不会进包（无碍）。

### 9.3 打包验收结果（2026-11-07 实测）

产物：`release/build/Yuna_Setup_0.0.2.exe`（955.5 MB），总耗时 39 分 46 秒。

| 检查项 | 结果 |
|--------|------|
| Filee 内置目录 | ✅ 328 文件，`filee-cli.exe` + `engines/7zip/7z.exe` + `engines/rhwp/rhwp.exe` 哨兵齐全 |
| 包内 CLI 可执行 | ✅ 直接运行 `--version` → `filee 2.3.0` exit 0 |
| 包内 CLI 功能 | ✅ `formats pdf --json` 确认 docx 仍为直接目标 |
| 其他 extraResources | ✅ bin/binaries/cli/assets/daemon/ide/openclaw/filee/preinstalled-skills/builtin-prompts/skills/team-experts/openclaw-plugins/native 全部落位 |
| app.asar | ✅ 674.9 MB，main 入口在位 |

打包链路确认：`package-timer.mjs` / `before-pack.cjs` / `after-pack.cjs` 均无 filee
特殊处理（filee-cli.exe 随 extraResources 拷入后统一走代码签名）。

## 十、实测纠正记录（v2.3.0）

1. **镜像质量分层**：github.com 直连仅小文件可靠（大文件 15 分钟超时）；ghproxy.net
   HTTP 200 但截断返回 9.9MB（被 SHA256 校验拦截）；gh-proxy.com 153.3MB 完整（216s）
2. **归档走预设**：`--to zip`/`--to extract` 实测报错，已全部改为 `--preset` 语义
3. **动态格式清单替代静态矩阵**：`formats --json` 实测含 category/extensions/writable
4. **pdf→docx 免引擎**：修正了「Office 转换需要 LibreOffice」的初始假设

## 十一、质量门禁

- jest：`src/main/utils/filee/__tests__/fileeCore.test.ts`（25 用例）
  + `src/main/utils/nodeServer/server/filee/__tests__/handlers.test.ts`（12 用例）
  + `builtins/filee/__tests__/smoke.test.ts`（工厂冒烟，13 工具注册断言）
- CLI 核心参数构建/结果解析测试与 v2.3.0 实机行为逐条对齐
- lint / typecheck / rules:check 通过
- 端到端实测（start:debug:ide，CDP 9223）：nodeServer 状态机 → 转换任务 →
  MCP 启用 → Agent 真实会话调用（glm-5.3-flash）→ 磁盘产物核对，全链路通过
