# Filee 文件转换 UI 设计方案

> 上游能力文档：[ide文件转换Filee-集成实现细节.md](./ide文件转换Filee-集成实现细节.md)
> 功能文档：[docs/filee-integration/README.md](../filee-integration/README.md)
> 定位：为已就绪的 Filee 后台能力补齐渲染层 UI（文档中的「渲染层 UI（预留）」）
> 编写日期：2026-11-07

## 一、背景与目标

后端三条链路已全部就绪：核心层（`src/main/utils/filee/`）、nodeServer 9 端点、MCP 13 工具。
本方案补齐渲染层 UI，目标：

1. 用户可在 IDE 设置中管理 Filee 转换内核（安装、下载进度、移除、安装目录）
2. 用户可查看并安装/移除 7 个可选转换引擎（插件），掌握能力边界
3. 用户可直接在 UI 提交格式转换与预设操作，并跟踪任务进度
4. 用户可配置文件夹监听（watch）
5. 用户可启用 Agent 侧 MCP 工具族（`builtin.filee`）

## 二、已确认决策

| 决策项 | 结论 |
|--------|------|
| UI 挂载点 | IDE 设置 → 工具 → 新增一级 tab「转换内核」 |
| tab 层级 | 与「本地模型」平级；原「本地模型」tab 更名为「本地模块」 |
| 面板范围 | CLI 运行时管理 + 转换任务操作 + watch 文件夹监听 |
| 安装目录 | 支持自定义（运行时目录可改） |
| 旧目录处理 | 改目录后提示用户自行迁移，后续只检测新目录 |
| 格式清单 | 后端新增 formats 端点（`formats --json`） |
| MCP 启用 | 「转换内核」面板内提供 `builtin.filee` 启用开关 |
| 任务刷新 | 仅存在活动任务时轮询 |
| 引擎 UI | 状态展示 + 安装/移除（安装进度） |
| 预设操作 | 暴露 5 个常用预设 |
| 产物操作 | 提供「在文件夹中显示」 |
| 目录策略 | 运行时目录自定义；引擎目录系统固定，只读展示 |
| 源码位置 | `features/yuna/components/settings/tools/filee/` |
| 设计文档位置 | `docs/ide扩展/` |

## 三、实测事实（2026-11-07 实机）

### 3.1 引擎目录不可重定向（关键约束）

| 项目 | 实测结论 |
|------|---------|
| CLI 运行时 | 可解压到任意目录（由我们控制） |
| 可选引擎 | 硬编码 `%LOCALAPPDATA%\Filee\engines`，不可重定向 |
| 配置/预设 | 固定 `%APPDATA%\Filee` |
| 环境变量重定向 | 给子进程覆盖 `LOCALAPPDATA` / `APPDATA` 无效（.NET 走系统 API） |
| 上游配置项 | 无引擎目录配置（仅「设置文件夹」展示 + 打开） |

结论：用户选择的目录只承载 CLI 运行时与临时下载；引擎固定在系统目录，UI 只读展示真实路径。

### 3.2 `filee engines --json` 返回结构

```json
{
  "platform": "win-x64",
  "engines": [
    {
      "id": "tesseract",
      "status": "notinstalled",
      "version": "5.4.0.20240606",
      "downloadable": true,
      "downloadSize": 50175248,
      "installedSize": 168000000,
      "converters": ["tesseract"]
    }
  ]
}
```

- 7 个引擎：libreoffice / pandoc / ghostscript / ffmpeg / calibre / tesseract / whisper
- 状态值：`notinstalled` / `installed` / `owncopy`（用户自装或系统已存在）

### 3.3 `filee engines install <id> --json` 进度（stderr 逐行 JSON）

```json
{"id":"tesseract","stage":"downloading","component":"tesseract","fraction":0.5,"bytesDone":25000000,"bytesTotal":50175248}
{"id":"tesseract","stage":"unpacking","component":"tesseract","fraction":1,"bytesDone":50175248,"bytesTotal":50175248}
{"id":"tesseract","state":"installed","version":"5.4.0.20240606"}
```

- `stage`：`downloading` / `unpacking`
- 结束行用 `state` 标识：`installed`
- `filee engines remove <id> --json` 返回 `{"id":"tesseract","state":"removed"}`

### 3.4 `filee formats --json` 返回结构

```json
{
  "formats": [
    {
      "id": "png",
      "name": "PNG",
      "category": "image",
      "extensions": ["png", "png_large"],
      "writable": true
    }
  ]
}
```

- 全量 276 个格式，不含 targets
- `filee formats <格式> --json` 单格式查询额外返回 `targets`（可转换目标格式 id 列表）

## 四、目录布局

### 4.1 默认（未自定义）

```
{userData}/filee/
├── app/          # CLI 运行时（filee-cli.exe + 内置引擎 engines/7zip、engines/rhwp）
├── downloads/    # 发布包临时下载目录
└── .version      # 版本标记
```

### 4.2 自定义运行时目录

```
<用户选择的根目录>/
├── app/          # CLI 运行时
├── downloads/    # 临时下载
└── .version      # 版本标记
```

### 4.3 引擎目录（系统固定，不随自定义变化）

```
Windows: %LOCALAPPDATA%\Filee\engines\<engine-id>
macOS:   ~/Library/Application Support/Filee/engines
Linux:   ~/.local/share/Filee/engines（上游文档已确认）
```

引擎目录由后端按平台解析后随 `/filee/settings/get` 返回，前端只展示、不自行拼接路径。
macOS 路径为按平台惯例推定，实施时需在 macOS 实机核对一次。

### 4.4 检测优先级（自定义生效后）

1. 自定义安装目录（存在 `app/filee-cli` 且 `.version` 匹配）
2. 打包内置目录（`{resourcesPath}/filee/<platform>/<arch>`）
3. 用户自装 Filee（PATH / 常见安装路径）

## 五、UI 信息架构

设置 → 工具，tab 序列：

```
内置工具 / 编码 CLI / 语言服务器 / 调试适配器 / 本地模块 / 转换内核
```

「转换内核」tab 区块：

| 区块 | 内容 |
|------|------|
| A. 转换内核 | 状态徽章、版本、运行时目录（可改）、引擎目录（只读）、下载/取消/移除 |
| B. 可选插件 | 7 引擎列表：状态、版本、体积、安装/移除、安装进度 |
| C. 文件转换 | 模式切换（格式/预设）、源文件、目标、输出目录、质量、提交 |
| D. 文件夹监听 | 文件夹、目标格式、移动原文件开关、启动 |
| E. 任务列表 | 最近 20 条、状态、逐文件结果、在文件夹中显示、取消 |
| F. Agent 工具 | `builtin.filee` 启用开关 + 说明 |

## 六、交互规格

### 6.1 区块 A：转换内核（CLI 运行时）

状态与操作矩阵：

| 状态 | 展示 | 操作 |
|------|------|------|
| not_installed | 「未安装」+ 说明 | 下载（主按钮） |
| downloading | 进度条 + 百分比 + 速率 + ETA + 阶段（下载/解压） | 取消 |
| ready | 版本 + 运行时路径 + 来源徽章 | 移除 |
| error | 错误信息 | 重试下载 + 移除 |

- 轮询：downloading 时 1s；其余状态挂载时拉取一次
- 运行时目录行：显示当前路径 + 「更改」按钮（原生目录选择）
- 更改目录时若当前为 ready：`Modal.confirm` 提示「修改后需在新目录重新下载，旧目录文件不会自动删除，请自行迁移」
- 引擎目录行：只读展示真实路径 + 说明「引擎由 Filee 内核统一管理，不随运行时目录变化」
- 移除：`Modal.confirm` 危险操作确认
- 所有按钮强制 loading

### 6.2 区块 B：可选插件（引擎）

- 列表行：引擎名（id 映射友好名）、状态徽章、版本、下载体积/安装后体积、操作按钮
- 状态徽章：
  - `installed` → 「已安装」
  - `notinstalled` → 「未安装」
  - `owncopy` → 「使用本机副本」（不可移除，按钮置灰 + tooltip 说明）
- 安装：点击后进入 installing 态（行内进度条），1.5s 轮询 `/filee/engines`
- 移除：`Modal.confirm` 确认；`owncopy` 不可移除
- 安装取消：杀子进程，状态回落 `notinstalled`（staging 目录由 CLI 自行清理）
- 顶部提示：安装大引擎会占用较多磁盘（列出各引擎体积）

### 6.3 区块 C：文件转换

模式切换（Segmented）：`格式转换` / `预设操作`

**格式转换模式字段：**

| 字段 | 说明 |
|------|------|
| 源文件 | 多选，原生文件对话框；支持追加/清空 |
| 目标格式 | Select 分组（按 category），选项来自 writable 格式；选中源文件后按 `targets` 交集过滤 |
| 输出目录 | 可选，原生目录选择；留空表示输出到源文件旁 |
| 质量 | 可选 1-100，仅当目标为图片格式（jpg/webp/avif 等）显示 |
| 提交 | 调 `/filee/convert`，成功后清空表单并刷新任务列表 |

**预设操作模式字段：**

| 预设 | id | 源文件约束 |
|------|----|-----------|
| 合并 PDF | merge-pdf | 多选，仅 PDF，按选择顺序合并 |
| 拆分 PDF | pdf-split | 单选，仅 PDF |
| 压缩 PDF | compress-pdf | 单选，仅 PDF |
| 打包 ZIP | zip-all | 多选，任意文件 |
| 解压 | extract | 单选，归档文件 |

- 预设模式同样支持输出目录
- CLI 非 ready 时整个表单禁用并提示先安装转换内核
- 源文件为空或必填项缺失时提交按钮禁用

### 6.4 区块 D：文件夹监听

| 字段 | 说明 |
|------|------|
| 监听文件夹 | 原生目录选择，必填 |
| 目标格式 | 同格式转换的目标格式选择（必填） |
| 移动原文件 | Switch；开启后转换成功即移走源文件 |
| 启动监听 | 调 `/filee/watch`，成功后刷新任务列表 |

- 运行中的 watch 在任务列表展示（kind=watch，状态 running）
- 停止 watch 走 `/filee/task/cancel`

### 6.5 区块 E：任务列表

- 数据源：`/filee/task/list`（limit=20）
- 行内容：任务类型（转换/监听）、目标、源文件数量、状态徽章、创建时间
- 状态徽章：queued/running/done/error/cancelled
- 展开行：逐文件结果（成功显示产物路径 + 「在文件夹中显示」；失败显示原因）
- 操作：queued/running/watch 显示「取消」
- 轮询：存在 queued/running/watch 时 2s；全部终态则停止
- 页面不可见（tab 隐藏）时停止轮询

### 6.6 区块 F：Agent 工具

- 开关：`builtin.filee` MCP 启停，复用 `McpBuiltinSetEnabled`
- 状态：connected 视为启用
- 说明文案：启用后 Agent 可通过 13 个 `filee_*` 工具调用转换能力；新建会话生效
- 切换时按钮 loading，失败提示

## 七、后端改动清单

### 7.1 路径函数化与设置持久化

| 文件 | 改动 |
|------|------|
| `src/main/utils/filee/paths.ts` | 常量改函数：`getFileeRootDir()` / `getFileeAppDir()` / `getFileeDownloadsDir()` / `getFileeVersionFile()`；根目录读设置，缺省 `{userData}/filee` |
| `src/main/utils/filee/fileeSettings.ts`（新增） | `getFileeSettings()` / `updateFileeSettings({ installDir })`，仿 `localModelSettings.ts`，走 electron-store |
| `src/main/consts/index.ts` | 新增 `StoreStorageKey.FileeSettingsStore` |
| `src/main/utils/filee/types.ts` | `FileeCliSnapshot` 增 `installDir` |
| `src/main/utils/filee/CliManager.ts` | 引用改为函数调用；`removeFileeRuntime()` 仅删除 `app`/`downloads`/`.version` 已知产物，绝不递归删除用户选定根目录 |
| `src/main/utils/filee/FileeTaskManager.ts` | 间接依赖 `resolveFileeCliPath()`，无需改 |

**安装目录校验规则：**

- 必须为绝对路径
- 不得为盘符根（如 `D:\`）
- 不得包含 `..`
- 目标目录不存在时允许（下载时创建），存在时必须可写
- 保存后立即按新路径重新检测快照

### 7.2 新增 nodeServer 端点

| 枚举 | URL | 说明 |
|------|-----|------|
| `FileeSettingsGet` | `/filee/settings/get` | 读设置（installDir + 引擎目录 + 运行时路径） |
| `FileeSettingsSave` | `/filee/settings/save` | 保存 installDir（含校验） |
| `FileeFormats` | `/filee/formats` | 格式清单；可选 `sources` 返回 targets 交集；未装降级静态清单 |
| `FileeEngines` | `/filee/engines` | 引擎列表 + 安装中进度 |
| `FileeEngineInstall` | `/filee/engine/install` | 后台启动引擎安装 |
| `FileeEngineRemove` | `/filee/engine/remove` | 移除引擎 |
| `FileeEngineCancel` | `/filee/engine/cancel` | 取消引擎安装 |
| `FileeReveal` | `/filee/reveal` | 在文件夹中显示产物 |

注册三件套：`consts/router.ts` 枚举 → `router/ai/basics.ts` FileeFunc 映射 → `server/filee/index.ts` handler。

### 7.3 引擎安装管理器（新增）

`src/main/utils/filee/EngineManager.ts`：

- 内存状态：`Map<engineId, { status: installing, stage, fraction, bytesDone, bytesTotal }>`
- 子进程：`filee engines install <id> --json`，逐行解析 stderr JSON 更新进度
- 结束：解析到 `state: installed` 标记完成；非零退出记为 error
- 取消：杀子进程 + 状态回落 notinstalled
- 并发：全局同一时刻仅允许一个引擎安装（避免多路下载抢占带宽），同引擎重复触发直接拒绝
- 应用退出：`killAllFileeProcesses()` 一并收割引擎安装子进程

### 7.4 格式清单解析

扩展 `parseFormatsJson`：保留 `writable`，新增 `targets` 解析（单格式查询）。
`/filee/formats` 逻辑：

- 无 `sources`：返回全量 `{ id, name, category, extensions, writable }`
- 有 `sources`：按源文件扩展名去重（上限 10），逐个执行 `formats <ext> --json`，取 `targets` 交集返回
- CLI 未装：返回静态可写格式清单（category 分组）

## 八、前端结构

### 8.1 API 层

`src/renderer/packages/ide/src/features/yuna/apis/filee.ts`

- 全部走 `useRequest`（`../../../hooks/useRequest`）+ `NodeIPCServerUrl.Filee*`
- 手动触发类 `{ manual: true }`，查询类按需

### 8.2 目录结构

```
features/yuna/components/settings/tools/filee/
├─ FileeSettingsPanel.tsx              # 区块组装（无业务逻辑）
├─ filee.types.ts                      # 前端类型
├─ fileeFormat.ts                      # 字节/状态/引擎名格式化纯函数
├─ hooks/
│  ├─ useFileeCli.ts                   # 快照查询 + 下载中轮询
│  ├─ useFileeSettings.ts              # installDir 读写 + 目录校验提示
│  ├─ useFileeEngines.ts               # 引擎列表 + 安装中轮询 + 安装/移除/取消
│  ├─ useFileeFormats.ts               # 格式清单 + 源文件 targets 过滤
│  ├─ useFileeTasks.ts                 # 任务列表 + 活动任务轮询
│  └─ useFileeMcpEnable.ts             # builtin.filee 启停
└─ components/
   ├─ FileeCliCard.tsx                 # 区块 A
   ├─ FileeEngineList.tsx              # 区块 B
   ├─ FileeEngineRow.tsx
   ├─ FileeConvertForm.tsx             # 区块 C
   ├─ FileeWatchForm.tsx               # 区块 D
   ├─ FileeTaskList.tsx                # 区块 E
   ├─ FileeTaskRow.tsx
   └─ FileeMcpCard.tsx                 # 区块 F
```

### 8.3 接入点

| 文件 | 改动 |
|------|------|
| `tools/ToolsSettingsPanel.tsx` | tab 列表新增 `fileeEngine`，插入在 `localModels` 之后；新增 TabBody，并向面板传入 `active={tab === 'fileeEngine'}` 以驱动轮询启停 |
| `i18n/messages.zh-CN.ts` | `settings.tab.localModels` 改「本地模块」；新增 `settings.tab.fileeEngine`「转换内核」及 `settings.filee.*` |
| `i18n/messages.en.ts` | 同步英文 |
| `features/yuna/styles/index.css` | 追加 `.ref-filee-*` 类，仅用 `--void-*` 令牌 |

### 8.4 样式规范

- 卡片：`1px solid var(--void-border-soft)` + `var(--void-bg-1)`
- 标题 14px/600，行标题 13px/600，描述 12px `var(--void-fg-3)`，行内标签 12px `var(--void-fg-2)`
- 字段行间距 6px，区块间距 12px
- 明暗两套主题实机核对，文字不得粘连

## 九、数据流与轮询

| 数据 | 触发 | 轮询 |
|------|------|------|
| CLI 快照 | 挂载 | downloading 时 1s |
| 引擎列表 | 挂载 | 有安装中任务时 1.5s |
| 格式清单 | 首次进入区块 C 或切换源文件 | 不轮询 |
| 任务列表 | 挂载 / 提交后 | 有活动任务时 2s |
| MCP 状态 | 挂载 | 不轮询 |

- 页面隐藏（`hidden` tab）时暂停轮询，切回时立即拉取一次
- 轮询实现基于 `setTimeout` 链式调度，组件卸载清理

## 十、异常与边界

| 场景 | 处理 |
|------|------|
| CLI 未安装 | 表单禁用 + 引导安装 |
| 下载失败 | 展示错误 + 重试；镜像链由后端负责 |
| 引擎安装失败 | 行内错误提示 + 重试 |
| 引擎 `owncopy` | 移除按钮置灰 + 说明 |
| 安装目录不可写 | 保存时校验报错，不落库 |
| 修改安装目录后旧 CLI 仍在 | 提示需重新下载，快照按新路径检测 |
| 任务被取消 | 状态徽章 cancelled，结果保留已产出的部分 |
| 产物文件已不存在 | 「在文件夹中显示」由主进程兜底返回失败提示 |
| 长任务超时 | 后端 30 分钟兜底，UI 只展示状态 |

## 十一、测试计划

### 11.1 后端 jest

- `paths` 函数化：默认路径 / 自定义路径 / 版本标记 / 就绪判定
- `fileeSettings`：读写、非法路径拒绝、盘符根拒绝
- 安全护栏：运行时清理仅删除已知产物，不递归删除用户根目录
- `parseFormatsJson`：writable/targets 解析、降级
- `EngineManager`：进度解析（downloading/unpacking/installed）、取消、防重入
- 新增 handler 契约测试：settings/formats/engines/install/remove/cancel/reveal

### 11.2 前端 jest

- `toolsSettingsPanelTabs`：新增 tab 注册断言
- `fileeFormat` 纯函数：字节、状态文案、引擎名映射
- 轮询启停：活动任务存在时启动、终态停止（`useFileeTasks.polling.test.tsx` 覆盖）

### 11.3 手工验收

- CLI 四态切换（未装/下载中/就绪/错误）
- 安装目录修改与重新检测
- 7 引擎状态展示 + 安装（tesseract 实测）+ 移除
- 格式转换（png→webp）、5 个预设
- watch 启动/停止
- 任务列表轮询与逐文件结果
- MCP 开关
- 明暗主题核对

### 11.4 实机验收（强制）

实现完成后必须通过 `pnpm run start:debug:ide`（CDP 9223 / Inspector 9230）启动真实应用完成验收，不得仅依赖单测：

1. 进入「设置 → 工具 → 转换内核」，核对全部区块渲染无空白、无重复标题/卡片/字段
2. 走完整安装流程：移除运行时 → 重新下载 → 就绪 → 修改安装目录 → 重新检测
3. 安装并移除一个引擎，核对进度与状态回流
4. 真实提交格式转换与预设，核对磁盘产物与任务列表逐文件结果
5. 启动/停止 watch，核对任务状态
6. 切换 MCP 开关，核对会话工具挂载
7. 明暗两套主题逐项核对文字间距与对齐

### 11.5 CDP 自动化验证（强制）

在 `start:debug:ide`（CDP 9223）基础上脚本化验证，不依赖纯手工点击：

1. 连接 CDP，导航到「设置 → 工具 → 转换内核」
2. 断言 6 个区块 DOM 均渲染（无空容器、无重复卡片）
3. 断言 CLI 状态徽章、引擎列表 7 行、格式下拉选项数量与分组
4. 提交一次真实转换，轮询任务列表直到终态，核对 `results` 与磁盘产物
5. 触发引擎安装并轮询进度，断言状态从 notinstalled → installed
6. 截图明暗两套主题留档

### 11.6 智能体验收（强制）

实机与 CDP 验证通过后，派发验收子智能体，按本设计文档逐条核对实现：

1. 对照 §六 交互规格核对每个区块行为
2. 对照 §七 后端改动清单核对端点、校验、安全护栏
3. 对照 §八 前端结构核对文件组织与样式令牌使用
4. 对照 §十一 测试计划核对用例覆盖
5. 输出验收报告，列出偏差项与修复建议；偏差项修复后重新验收

## 十二、实施顺序

1. 后端：paths 函数化 + fileeSettings + 安全护栏 + 单测
2. 后端：formats 端点 + 解析扩展 + 单测
3. 后端：engines/install/remove/cancel + EngineManager + 单测
4. 后端：settings/reveal 端点 + 注册 + 单测
5. 前端：apis + hooks + 纯函数 + 单测
6. 前端：区块 A/B（运行时 + 引擎）
7. 前端：区块 C/D/E/F（转换 + 监听 + 任务 + MCP）
8. 样式与 i18n + 明暗核对
9. 验收：`start:debug:ide` 实机 + CDP 自动化 + 智能体验收 + lint/typecheck/rules:check

## 十三、风险

| 风险 | 应对 |
|------|------|
| 引擎安装进度 schema 依赖上游 | 已实测固化；解析失败降级为不定态进度 |
| 引擎安装取消可能留下 staging 残留 | CLI 采用 staging 原子替换；取消后状态回落，残留由 CLI 下次安装覆盖 |
| 自定义目录跨盘 | 只提示不迁移（已确认） |
| 大引擎磁盘占用（LibreOffice 1.27GB） | UI 明确展示体积与磁盘提示 |
| 276 格式下拉过长 | 按 category 分组 + 可搜索 Select |
