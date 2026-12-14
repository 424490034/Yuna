# Filee 文件转换后台能力 — 功能文档

> 上游：https://github.com/KnifeLemon/Filee （MIT, v2.3.0）
> 定位：Yuna 平台的通用文件转换后台能力。CLI 不随包分发，由用户按需下载；
> 同时供渲染层 UI（nodeServer 端点）与 IDE 内核（MCP 工具族）两条链路调用。
> 实测细节见同目录 [TEST-REPORT.md](./TEST-REPORT.md)。

## 一、架构总览

```
[渲染层 UI（后期）]              [IDE 内核 Agent]
      │ nodeServer HTTP               │ MCP 工具调用
      ▼                               ▼
nodeServer /filee/*  (9 端点)   mcp builtins: filee (13 工具)
      └───────────────┬──────────────┘
                      ▼
      src/main/utils/filee/  核心层
       ├─ CliManager      安装状态机 + 下载解压 + SHA256 校验
       ├─ FileeTaskManager 任务状态机 + p-queue + watch 常驻
       ├─ cliArgs/cliProcess CLI 参数构建与子进程执行（适配层）
       └─ paths/vendor    路径常量 / 平台映射 / SHA256SUMS 解析
```

## 二、CLI 获取（用户自行下载 + 打包内置，两者兼容）

状态机：`not_installed → downloading → ready | error`

检测优先级（`CliManager.getFileeCliSnapshot`）：
1. **userData 下载目录**（`{userData}/filee/app`，source=`bundled-download`）——用户手动升级语义
2. **打包内置目录**（`{resourcesPath}/filee/<platform>/<arch>`，source=`bundled-app`）——安装包出厂兜底
3. **用户自装 Filee**（PATH / 常见安装路径，source=`user-installed`）

### 2.0 打包内置（package:win:all）

```
pnpm run package:win:all
# = node scripts/prepare-filee.mjs && node scripts/package-timer.mjs --win --x64
```

- `prepare:filee`（scripts/prepare-filee.mjs）：下载 Filee Portable（镜像链 + SHA256 校验）
  → 解压到 `resources/filee/win32-${arch}/` → 写 `.prepared` 标记；已存在自动跳过（`--force` 重下，`--check` 仅校验）
- electron-builder `build.win.extraResources` 将 `resources/filee/win32-${arch}/` 拷入安装包
  `{install}/resources/filee/win32-${arch}/`（filter 剔除 .pdb/.xml）
- `install:all` 亦接入 prepare:filee（失败不中断，可后续单独补装）
- 运行时 `fileeBundledCliPath()`（paths.ts）在 `app.isPackaged` 时指向内置目录
- 体积增量约 300MB（.NET self-contained + 内置引擎，用户已确认接受）

### 2.1 一键下载（CliManager.startFileeDownload）

- 资产：按当前平台/架构从 `FILEE_ASSET_NAMES` 表取包名（win x64 = Portable.zip 153MB）
- 下载源候选序：`YUNA_FILEE_MIRROR` 环境变量镜像 → GitHub 官方 → ghproxy.net → gh-proxy.com
- 校验：minBytes 下限（130MB）+ SHA256SUMS 官方清单比对（不匹配删包抛错，实测拦截了镜像截断包）
- 解压：系统 tar.exe（Win10+ 原生支持 zip）/ tar -xzf，unix 补可执行位
- 落位：`{userData}/filee/app/filee-cli.exe`，版本标记 `{userData}/filee/.version`
- 竞态防护：remove 触发代际 +1，进行中的旧下载流程各落盘步骤前自检失效

### 2.2 检测已安装 Filee（paths.ts detectUserInstalledFilee）

PATH 探测（filee.exe / filee-cli.exe / filee.cmd）→ Windows 常见安装路径 / macOS /Linux 常见安装路径。

### 2.3 固定版本

`FILEE_VERSION = '2.3.0'`（升级 = 改常量 + 资产表 + minBytes 表 + prepare-filee.mjs 同步）。

## 三、转换任务模型

- **提交**（`submitFileeConvert`）：立即返回 `FileeTask`（taskId），p-queue 并发 2
- **状态**：`queued → running → done | error | cancelled`
- **取消**：queued 直接标记；running 杀进程（运行表登记句柄，取消方先行标记防覆盖）
- **结果解析**：CLI stdout 行级判定（`ok <源> -> <输出>` / `fail <源>: <原因>`），
  逐文件回填 `task.results`
- **退出码语义**：0 全部成功 / 1 部分失败 / 2 参数错 / 3 无可转换（≤30 分钟兜底超时）
- **watch 常驻**：独立于队列，进程表管理；stdout/stderr 持续消费写日志防 pipe 阻塞；
  应用退出时 `killAllFileeProcesses()`（main.ts will-quit）收割全部子进程防孤儿

### 3.1 文档模型处理（格式清洗 / 内容美化）

两个开关位于设置 → 工具 → 转换内核，**互斥**：开启一个会立即关闭另一个（`updateFileeSettings` 内强制，
服务端设置快照再做一次兜底），避免同一任务既改格式又重写内容。

| 能力 | 作用 | 模型角色 | 适用面 |
|------|------|----------|--------|
| 格式清洗（formatClean） | 仅规范排版格式，内容严格保真（相似度/长度比守卫） | formatClean → 会话/全局默认模型 | 文本源前置、文本/docx 目标后置；pptx 无清洗路径 |
| 内容美化（formatBeautify） | 把正文重构为目标格式友好的大纲/要点 | formatBeautify → formatClean → 默认模型 | 源：文本/docx/pptx/pdf；目标：除媒体/归档/字体与预设名外的全部文档格式 |

内容美化执行链（`formatBeautifyService.prepareBeautifiedSource`）：

1. 按源格式抽取正文（文本直读、Office 走 `officeDocService`、PDF 走 `pdfTextService`）；
2. 长文按行分块（≤12k 字符/段）分段提炼，合并结果 >24k 字符时再做一次整合；整篇 >400k 字符直接跳过；
3. 产出守卫只校验结构/非空/非代码围栏/膨胀比，不做逐字相似度比对（内容本就被重构）；
4. 按目标格式落盘：`pptx` 本地 `buildPptx`（H1 封面 + H2 分页）、`docx` 本地 `buildDocxBuffer`、
   `md/markdown/txt` 直接写大纲、其余文档目标写临时 Markdown 交 CLI；
5. 任一步失败或 CLI 转换临时源失败都会回退普通转换，原文件不动，并在结果 `beautify` 字段注明原因。

- 文件夹监听：开启内容美化时改由应用侧轮询监听（`contentWatch`），逐文件复用完整转换管线；
  关闭时保持 CLI `watch` 原行为（PDF + LibreOffice 优先仍走原生监听）。
- MCP：`filee_convert` / `filee_watch_folder` 不新增参数，自动跟随全局开关。
- 结果字段：`FileeFileResult.beautify = { applied, error?, slides? }`（三份类型同步）。

## 四、nodeServer 端点（全部 POST）

| URL | handler | 说明 |
|-----|---------|------|
| `/filee/cli/status` | cliStatus | 安装状态快照（含下载进度） |
| `/filee/cli/download` | cliDownload | 触发后台下载 |
| `/filee/cli/cancel-download` | cliCancelDownload | 取消下载 |
| `/filee/cli/remove` | cliRemove | 删除运行时（重置） |
| `/filee/convert` | convert | 提交转换（sources/target/outputDir/quality） |
| `/filee/task/status` | taskStatus | 查任务（taskId） |
| `/filee/task/list` | taskList | 最近任务列表（limit ≤100） |
| `/filee/task/cancel` | taskCancel | 取消任务 |
| `/filee/watch` | watch | 提交文件夹监听（folder/target/moveOriginals） |

注册三件套：`NodeIPCServerUrl.Filee*` 枚举（consts/router.ts）→ `router/ai/basics.ts`
FileeFunc 映射 → `server/filee/index.ts` handler。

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

注册四件套：`builtins/filee/index.ts`（工厂 + registerTool）→ `defaults.ts`
BUILTIN_SERVER_DEFS 条目 → `seed.ts` BUILTIN_SEED 条目（`types.ts` BuiltinId 联合）→
`runtimes/agentMcpServers.ts` BUILTIN_NAME_TO_ID 会话挂载映射（`filee: 'builtin.filee'`，
IDE 内核经此表把 server 名解析到 builtinId 并按会话创建实例）。

工厂冒烟测试：`builtins/filee/__tests__/smoke.test.ts`（真实工厂创建 + 13 工具注册断言）。

## 六、CLI 接口实测口径（v2.3.0）

```
filee convert <files...> --to <format> | --preset <id> [--quality N] [-o dir]
filee watch <folder> --to <format> [--move-originals]
filee formats [--json]     # 格式清单（含 category/extensions/writable）
filee presets [--json]     # 143 个预设（merge-pdf / pdf-split / compress-pdf / zip-all / extract …）
filee version              # "filee 2.3.0"
```

stdout：`ok    <源> -> <输出>` / `fail  <源>: <原因>` / `Converted N of M file(s).`

注意：`--to zip`、`--to extract` 无效（归档是预设不是格式）；音视频/Office 转换首次使用时
CLI 会按需自下载可选引擎（FFmpeg/LibreOffice 等，Filee 自管理）。

## 七、目录与配置

```
{userData}/filee/
├── app/          # 解压目录（filee-cli.exe + 内置引擎 + 依赖）
├── downloads/    # 发布包临时目录（解压后即删）
└── .version      # 版本标记（与 FILEE_VERSION 比对判定就绪）
```

环境变量：`YUNA_FILEE_MIRROR`（自定义镜像，http(s) 前缀，插入官方源之后优先使用）。

## 九、渠道文件转换回发（Telegram / 飞书 / OneBot）

渠道用户发文件 → Agent 调 filee 工具转换 → 转换产物回发到渠道。实现于 `server/channels/`：

- **类型层**：`OutboundContent` 新增 `{type:'file', absPath, filename?}`（types.ts）+
  `isFileOutboundContent` 守卫；`ChannelFileReplyCore.ts` 提供文件校验（绝对路径/非空/≤50MB）
  与 `sendFileViaAdapter`（能力闸门：`capabilities.supportsFile`）
- **适配器 file 分支**：
  - Telegram：`sendDocument`（telegraf `Input.fromLocalFile`，multipart 上传）
  - 飞书：`im.file.create` 上传得 `file_key` → `msg_type:'file'` 两步发送（file_type 按扩展名映射）
  - OneBot：`upload_group_file` / `upload_private_file` action（本地绝对路径，协议端自行读取）
  - QQ 官方 bot：富媒体接口需审核白名单，**降级为文件路径提示文本**（`send()` 内递归转 text）
- **Agent 回发工具**：`channelFileReplyTools.ts` 提供 `send_file_to_channel` 工具（ai tool 定义，
  注入式依赖），经各适配器 `buildAgentTools` 挂载进渠道会话工具集
- **提示词注入**：`channelTurnPromptCore.buildChannelTurnSystemPrompt` 新增 `hasFileAttachment`
  选项——本轮消息含 `file_ref` 附件时注入「附件绝对路径规则 + filee 转换 + send_file_to_channel
  回发」指引（ChannelTurnRunner 检测 `readChannelAttachmentRefs` 传入）
- **微信暂缓**：媒体走 CDN 密文（`supportsFile: false`），收发均不可用

## 十、质量门禁

- jest：`src/main/utils/filee/__tests__/fileeCore.test.ts`（25 用例）
  + `src/main/utils/nodeServer/server/filee/__tests__/handlers.test.ts`（12 用例）
- CLI 核心参数构建/结果解析测试与 v2.3.0 实机行为逐条对齐
- lint / typecheck / rules:check 通过
