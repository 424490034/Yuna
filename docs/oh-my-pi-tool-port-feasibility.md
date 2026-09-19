# oh-my-pi (omp) 内置工具接入可行性研究

> 研究日期：2026-09-17（2026-09-18 补充第八、九章：捆绑 Bun 供应链前提下的路径重估）
> 研究对象：[can1357/oh-my-pi](https://github.com/can1357/oh-my-pi)（MIT 协议）
> 研究目标：评估将 yuan-platform 自研文件增删改查工具替换/增强为 omp 内置工具的可行性
> 结论先行：**直接替换不可行；算法移植（hashline 哈希锚定编辑协议）可行，建议分两阶段实施；捆绑 Bun 供应链落地后，omp 整体 sidecar 接入（形态 A）成为获得原版能力的推荐路径**
>
> **⚠️ 2026-09-19 更新：**「直接替换不可行」的三障碍在捆绑 Bun 前提下均已有解（omp 官方存在最小 ToolSession mock 先例，见新方案文档第二章）；推荐路径已更新为**形态 B（常驻 Bun worker + 工具级 RPC）**，详见 [oh-my-pi-tool-integration-plan.md](./oh-my-pi-tool-integration-plan.md)；形态 A 降为能力并存备选。第六章旧算法移植方案与该文档 Tier 方案均已废弃。

---

## 一、oh-my-pi 概况

| 维度 | 事实 |
|------|------|
| 仓库 | `can1357/oh-my-pi`，~30k stars，MIT 协议 |
| 来源 | Mario Zechner 的 Pi（`badlogic/pi-mono`）的 fork，由 Can Bölük 扩展 |
| 定位 | 终端编码 Agent（`omp` CLI），32 个内置工具 |
| 运行时 | **Bun >= 1.3.14** + **Rust 原生引擎**（`@oh-my-pi/pi-natives` 平台二进制） |
| npm 包 | `@oh-my-pi/pi-coding-agent`（18.x，发布 TS 源码，`main: ./src/index.ts`，依赖 Bun 直接执行） |
| 核心特色 | hashline 哈希锚定编辑、LSP 接入每次写入、DAP 调试器、内置 ripgrep/coreutils |
| 入口形态 | 交互 TUI / 一次性 print / RPC（JSONL stdin/stdout）/ ACP（编辑器模式） |
| 维护活跃度 | 日更级别（npm 18.1.x 每日发版） |

### 内置工具源码布局（`packages/coding-agent/src/tools/`）

文件读写编辑相关核心文件：

```
read.ts / read-format.ts / read-selector.ts / read-summary.ts   # 读取（分段/摘要/选择器）
write.ts                                                        # 写入
hashline-format.ts                                              # hashline 格式（薄封装 → Rust native）
ast-edit.ts / ast-grep.ts                                       # AST 编辑
edit/                                                           # 编辑子系统
  ├── index.ts            # edit 工具主入口（依赖 pi-natives 的 EditSession）
  ├── hashline-compact.md # patch 微语言规范（给模型看的 API 文档）
  ├── auto-repair.md/ts   # 编辑失败自动修复回路
  ├── store.ts            # 快照/哈希标签存储
  └── normalize.ts        # 行尾归一化
glob.ts / grep.ts                                               # 搜索
```

---

## 二、直接替换不可行：3 个硬性障碍（均有源码证据）

### 障碍 1：运行时不兼容

- `packages/coding-agent/package.json` 声明 `engines: { bun: ">=1.3.14" }`
- 发布产物为 TS 源码（`main: ./src/index.ts`），无 Node 可用的编译产物
- `write.ts` 首行 `import { Database } from "bun:sqlite"` —— Bun 专有 API，Node 无法 polyfill
- 使用 `import ... with { type: "text" }` 等 Bun 特性加载 prompt markdown

**结论：Electron 主进程（Node 运行时）无法直接 import omp 的工具代码。**

### 障碍 2：核心算法在 Rust 原生模块

`hashline-format.ts` 全文仅 40 余行，所有核心函数委托给 `@oh-my-pi/pi-natives`：

```ts
// omp 源码（hashline-format.ts）—— 全部委托 Rust native
import {
  hashlineFileHash,           // 文件哈希计算
  hashlineFormatHeader,       // [PATH#TAG] header 格式化
  hashlineFormatNumberedLines,// 行号前缀格式化
  hashlineStripPrefixes,      // 行前缀剥离
} from "@oh-my-pi/pi-natives";
```

`edit/index.ts` 同样依赖 `pi-natives` 的 `EditSession / editDescription / editGrammar / editInspect`。

**结论：哈希锚定编辑的内核不是可复用的 TS 代码，是编译后的平台二进制（且区分 win32/linux-x64/darwin 等平台包）。**

### 障碍 3：工具与 Agent 会话深度耦合

以 `write.ts` 为例，工具签名是 `ToolSession` 上下文方法，内部牵扯：

- edit store（快照/哈希标签记录）
- LSP writethrough（写后诊断联动）
- conflict-detect（冲突拼接）
- plan-mode guard（计划模式写保护）
- xdev 设备路由 / 内部 URL 路由器（`xd://`、`conflict://`、`ssh://`）
- TUI 渲染缓存

**结论：抽离单个工具 = 抽离整套 session 架构。omp 没有提供"裸工具库"的包边界。**

---

## 三、可行路径对比

| 路径 | 做法 | 工程量 | 收益 | 适用判断 |
|------|------|--------|------|---------|
| **1. 算法移植（推荐）** | 按 MIT 协议将 hashline 协议用纯 TS 重写，挂进现有 `AnyAgentTool` | 中（一个 spec 变更） | 编辑可靠性 + token 节省，零运行时依赖 | 目标是"自研工具达到 omp 工具质量" |
| 2. Bun sidecar 桥接 | 主进程拉起常驻 Bun worker，工具级 RPC 代理 | 高 | 100% 原版行为（含 LSP/Rust 性能） | ~~桌面产品要求用户装 Bun，部署负担重~~ → **随 DSH 升级引入捆绑 Bun 后重新可行，见第八章形态 B** |
| **3a. CLI 整体接入（形态 A，新推荐）** | omp 作为 sidecar 进程经 bundled Bun 拉起，JSONL RPC 交互 | 低 | 完整 omp Agent（32 工具全量，含 LSP/AST/Rust 内核） | 随 DSH 升级引入捆绑 Bun 后成本进一步降低，见第八章 |
| 3b. CLI 终端接入（原路径 3） | omp 作为终端智能体的一个 CLI 选项（与 claude/opencode 同级） | 低 | 完整 omp Agent，但属"并存"非"替换" | 已有 `codeCli/configBuilders/pi.ts` 基础，可作为独立需求 |

**本次研究聚焦路径 1（算法移植）；捆绑 Bun 供应链落地后，3a（形态 A）成为"获得原版能力"的最低成本路径，见第八章。**

---

## 四、算法移植：优缺点分析

### 4.1 优点

| # | 优点 | 依据 |
|---|------|------|
| 1 | 零运行时依赖：纯 TS + `node:fs`，Electron 主进程原生兼容 | 协议本身简单（`[path#4位哈希]` header + `行号:` 前缀），TS 层可自实现 |
| 2 | 编辑可靠性实质提升：读时打哈希标签 → 编辑时校验标签 → 过期拒绝并要求重读，根治"模型基于过期内容编辑覆盖他人/用户修改" | 现有 `openclawEdit` 的 oldText 是纯文本匹配，无新鲜度校验 |
| 3 | Token 节省：omp README 实测输出 token 降约 61%（编辑只带短锚点，不重述大段上下文） | hashline 设计初衷（见 omp README benchmark） |
| 4 | MIT 协议合规，可自由移植借鉴 | 注释按项目开源脱敏规则写通用表达 |
| 5 | 渐进接入、架构零侵入：`AnyAgentTool` 接口不变，ToolRegistry / 审批门禁（`readOnly`/`dangerous`/forceApproval）全部保留 | 已核对 `src/main/utils/ai/tools/_shared/toolTypes.ts` |
| 6 | 可裁剪：只移植核心校验协议即可见效，LSP/conflict-detect 等配套可不做 | 协议与配套解耦 |

### 4.2 缺点

| # | 缺点 | 说明与对策 |
|---|------|-----------|
| 1 | 拿到的是"协议思路"而非"代码"：哈希计算、行前缀剥离在 Rust native 里，TS 重写质量决定效果，无法 1:1 继承原版行为边界 | 用 TDD 补齐边界覆盖（见 6.3 测试点） |
| 2 | 持续跟进成本：omp 迭代极快（日更），auto-repair 等算法升级需手动跟进 | 属一次性 fork 思路，按需选择性跟进 |
| 3 | Prompt 适配成本（最大风险点）：需让模型理解/使用新格式，教不好反而增加格式错误率 | **omp 源码证明风险可控**，详见第五章 |
| 4 | 测试负担：哈希碰撞、CRLF、大文件、二进制、并发写等边界需完整 jest 覆盖 | 符合项目 jest 强制要求 |
| 5 | 收益场景集中在长会话/并发编辑：单轮简单编辑收益有限 | 建议先在终端智能体（workspace 编码场景）灰度验证 |

---

## 五、prompt 适配风险分析（omp 源码查证结论）

omp 的 prompt 适配是**三层精细设计**，风险远低于"教模型学新格式"的直觉判断。

### 5.1 第一层：条件渲染 —— 按模式注入，不学就不教

`read.md` 中的关键结构（Handlebars 条件块）：

```handlebars
{{#if IS_HL_MODE}}
File + selector → [foo.ts#1A2B] snapshot header + numbered lines.
Copy [FILENAME#TAG] for anchored edits; NEVER fabricate the tag.
{{/if}}
```

- HL 模式**关闭**时，read 工具 prompt 不含任何 hashline 内容，模型看到的就是普通行号读取
- 模板变量由 `system-prompt.ts` 的 `prompt.render(template, data)` 注入

**启示**：hashline 是工具级 prompt 开关，不影响其他场景。yuan 可做成按 agent/会话级别开关。

### 5.2 第二层：patch 微语言 —— 给 LLM 的 API spec，不是教程

`edit/hashline-compact.md` 是独立、紧凑的 patch 语法规范（全文约 30 行）：

```text
*** Begin Patch
[PATH#TAG]
PUT 3.=3:
+replacement
*** End Patch
```

核心语法（摘要）：

| 操作 | 语法 | 说明 |
|------|------|------|
| 替换行 | `PUT N.=M:` | 替换闭区间 N–M 行，替换体以 `+` 开头 |
| 替换语法块 | `PUT N*:` | 替换第 N 行所在语法块 |
| 行前插入 | `PUT <N:` | 在第 N 行前插入 |
| 行后插入 | `PUT >N:` / `PUT >$:` | 第 N 行后插入 / 末尾追加 |
| 删除并捕获 | `CUT N.=M` / `CUT N*` | 可捕获为 `@name` 寄存器 |
| 粘贴 | `PUT <N @name` 等 | 从寄存器粘贴 |
| 删除/移动文件 | `REM` / `MV DEST` | 多文件 patch 的文件级操作 |

关键规则（全部是祈使句，无解释性内容）：

- `TAG` 必填：4 位十六进制快照哈希，**禁止伪造**（NEVER fabricate the tag）
- body 行以 `+` 开头，单独 `+` 表示空行；不发送删除的 `-` 行、裸上下文行、未改动行
- 每次编辑后 tag/行号都变，**必须重读**；只触碰改动的行，非相邻改动拆分提交
- 范围不得从表达式/语法块中间开始或结束

**启示**：omp 没让模型自由发挥，而是定义严格微语言 + 极简 API 式文档。

### 5.3 第三层：auto-repair 反馈回路 —— 不指望 prompt 完美，靠工具层兜底

`edit/auto-repair.md` 是模板化修复 prompt：

```handlebars
An automated edit just modified a region of a {{lang}} file and the file
no longer parses. The BEFORE region parsed; the AFTER region contains
the syntax error.

BEFORE (valid {{lang}}): {{before}}
AFTER (broken): {{after}}

Task: output the corrected AFTER region. Keep the intended change from
BEFORE to AFTER; fix ONLY the syntax error (e.g. stray/missing braces,
duplicated or truncated lines). Do not revert the intended change.
```

- 编辑后文件 parse 失败 → 自动触发一次小模型修复，只修语法错误、不回退意图
- `previousAttempt` 字段：第一次修不好会再试，并把上次失败结果一并喂入

**启示**：omp 假定模型一定会犯错（格式错误、行号偏移），风险对冲放在工具执行层，而非 prompt。

### 5.4 风险重估结论

| 之前的风险判断 | 源码查证后的修正 |
|---------------|-----------------|
| prompt 适配成本高，模型学不会 | 条件渲染，不学就不教；开关在工具层 |
| 格式错误率高 | auto-repair 回路兜底，不靠 prompt 完美 |
| 需要大段 prompt 教模型 | patch 规范仅约 30 行，是 API spec 不是教程 |

---

## 六、移植实施方案

> **⚠️ 本章为 2026-09-17 旧方案，已被阶段一实测否决（根因：只有校验层没有协议闭环）。新方案见 [oh-my-pi-edit-protocol-plan-v2.md](./oh-my-pi-edit-protocol-plan-v2.md)（Tier 1/Tier 2 分档设计），本章仅作历史存档。**

### 6.1 涉及修改的工具清单

**核心改造（3 个）：**

| 工具 | 文件 | 改动内容 |
|------|------|---------|
| `openclawEdit` | `src/main/utils/ai/tools/openclaw/edit/tool.ts` | **主目标**：oldText 匹配前校验哈希锚点，过期则拒绝并提示重读 |
| `readFile` | `src/main/utils/ai/tools/basics/readFile.ts` | 读取成功时输出附带 `[path#hash]` header；写入快照 store |
| `writeFile` | `src/main/utils/ai/tools/basics/writeFile.ts` | 写入成功后记录新哈希标签并返回新 header；剥离模型误拷贝的 hashline 前缀 |

**新增支撑模块（1 个）：**

- `src/main/utils/ai/tools/_shared/hashline/`（新建）
  - 文件哈希计算（建议 TS 实现，4 位十六进制截断，参考碰撞率选哈希基）
  - `[path#hash]` header 格式化 / 解析
  - `行号:` 前缀生成 / 剥离
  - 快照 store（内存版 Map，key 为绝对路径，value 为最近快照内容 + tag；不落盘）

**可选跟进（低优先级，第二阶段评估）：**

| 工具 | 改动 |
|------|------|
| `appendFile` | 追加后同步更新哈希记录 |
| `movePath` | 文件移动时迁移哈希记录 |

**完全不用动：**

- `deletePath` / `copyPath` / `listDirectory` / `createDirectories` / `searchInFiles(Rg)` / glob —— 目录与搜索类操作与内容寻址无关
- ToolRegistry / toolExecutor / 审批层 / IPC / 渲染层 —— 接口零变化

### 6.2 分阶段策略

#### 阶段一：只做校验层（prompt 改动最小，零风险）

1. 新建 `_shared/hashline/` 模块（哈希、header、store）
2. `readFile` 输出附带 `[path#hash]` header（现有 `offset`/`limit` 逻辑天然支持行号信息）
3. `openclawEdit` 校验：若模型在参数中带了 `[path#tag]` 或工具层记录的 tag 与当前文件不符 → 拒绝执行，返回"文件已变更，请重新读取"
4. `writeFile` 写入后记录新 tag 并返回新 header

**此阶段模型无需学习任何新格式** —— 模型可以完全忽略 header；只有当模型尝试引用过期内容编辑时才被拦截。拿到的是"防并发覆盖"核心收益，prompt 零变化。

#### 阶段二（可选）：patch 微语言 + auto-repair

前置条件：阶段一灰度验证编辑成功率有实质提升。

1. `openclawEdit`（或新工具）支持 patch 格式输入（`*** Begin Patch` / `[PATH#TAG]` / `PUT`/`CUT`/`MV`）
2. 工具 description 注入约 30 行 patch 规范（参考 omp 条件渲染：按会话开关）
3. auto-repair 回路：编辑导致语法错误时，取错误前后片段喂小模型修复（可后置，依赖语法解析能力，首期可用"拒绝 + 要求重读"替代）

**此阶段才有 prompt 适配成本，但为渐进式** —— 不用 patch 格式的模型行为完全不变，patch 是可选输入。

### 6.3 TDD 测试点（阶段一）

| 类别 | 用例 |
|------|------|
| 哈希计算 | 空文件 / 单行 / 大文件（>1MB 性能基线）/ 相同内容不同行尾（CRLF/LF 归一化后同哈希）|
| 哈希碰撞 | 4 位十六进制空间内模拟碰撞时的拒绝策略（碰撞 → 要求全文比对，不静默放行）|
| header 格式 | `[path#hash]` 生成与解析；含中文/空格/反斜杠的 Windows 路径 |
| 前缀剥离 | `N:` 前缀剥离的幂等性；模型误拷贝前缀进 content 的清洗（writeFile）|
| store 行为 | 重复读同文件 tag 稳定；写后 tag 变化；store 容量上限与 LRU 淘汰 |
| edit 校验 | tag 匹配放行 / 不匹配拒绝 / 无 tag 时的兼容行为（降级为现行为或拒绝，需决策）|
| 并发写 | 模拟两次编辑间隔文件被外部修改 → 第二次编辑被拦截 |
| 既有回归 | readFile/writeFile/openclawEdit 现有测试全绿；outputSchema 不变 |

### 6.4 需要用户确认的决策点

| # | 决策点 | 选项 |
|---|--------|------|
| 1 | 无 tag 时的 edit 行为 | A. 降级为现有纯文本匹配（兼容优先）/ B. 强制要求 tag（严格优先） |
| 2 | 灰度范围 | A. 仅终端智能体（terminal agent）先启用 / B. 全局启用 |
| 3 | 阶段二是否纳入 | A. 先只做阶段一，验证后再议 / B. 一次到位 |
| 4 | 哈希算法 | 建议由方案设计阶段确定（候选：FNV-1a 32bit 截断 / xxhash32，需碰撞率评估） |

---

## 七、风险与对策汇总

| 风险 | 等级 | 对策 |
|------|------|------|
| 模型伪造 tag（幻觉出不存在的哈希） | 中 | store 只存真实快照，伪造 tag 一律校验失败 → 拒绝并要求重读（omp 同策略：NEVER fabricate the tag） |
| 4 位哈希碰撞误放行 | 低 | 碰撞时降级为全文内容比对 |
| header 污染模型输出（模型把 header 当内容写回） | 中 | writeFile 入口剥离 hashline 前缀/header（omp 的 `stripWriteContent` 同策略） |
| 大文件哈希性能 | 低 | 读时哈希与文件读取同遍完成；写入路径异步记账 |
| 多窗口/多会话并发 | 中 | store 按 sessionKey 隔离（对齐 `ToolExecutionContext.sessionKey`） |
| 阶段二 patch 格式学习失败 | 中 | patch 为可选输入，失败自动降级；auto-repair 兜底 |

---

## 八、参考资料

- omp 仓库：https://github.com/can1357/oh-my-pi
- 工具层源码：`packages/coding-agent/src/tools/`（read.ts / write.ts / hashline-format.ts）
- patch 微语言规范：`packages/coding-agent/src/edit/hashline-compact.md`
- auto-repair 模板：`packages/coding-agent/src/edit/auto-repair.md`
- 条件渲染示例：`packages/coding-agent/src/prompts/tools/read.md`（`{{#if IS_HL_MODE}}`）
- 系统 prompt 组装：`packages/coding-agent/src/system-prompt.ts`
- 本项目相关文件：
  - 工具类型定义：`src/main/utils/ai/tools/_shared/toolTypes.ts`
  - legacy 工具注册：`src/main/utils/aiRuntime/core/tools/registerLegacyTools.ts`
  - 现有文件工具：`src/main/utils/ai/tools/basics/readFile.ts`、`writeFile.ts`、`appendFile.ts`
  - 现有编辑工具：`src/main/utils/ai/tools/openclaw/edit/tool.ts`

---

## 八、捆绑 Bun 供应链前提下的路径重估（2026-09-18 补充）

> 背景：DSH 升级方案（见 `dsh-runtime-upgrade-analysis.md`）决定随 `0.1.2-rc.1` 同步引入捆绑 Bun 执行器（参照 Cherry Studio 的分发模式：CI 下载 Bun 1.3.14 全平台二进制 → sha256 校验 → `.bun-version` 版本标记 → asar.unpacked 分发 → 运行时版本实测）。
> 该前提推翻了本文 §三 对路径 2 的原始否决依据（"要求用户装 Bun，部署负担重"）——Bun 由产品自带后，omp 的 TS 源码 + `bun:sqlite` + Rust natives 在 Bun 进程内均为原生场景。

### 8.1 三种形态

#### 形态 A：omp 整体 sidecar（本次采用）

```
Electron 主进程 (Node)
 ├─ DSH runtime (bundled Bun)          ← DSH 升级引入
 └─ omp sidecar (同一个 bundled Bun)   ← 复用同一份二进制
      └─ JSONL stdin/stdout RPC（omp 官方入口形态之一）
```

- 主进程不 import 任何 omp 代码，进程边界即信任边界；omp 崩溃不影响主进程
- 32 个工具全量获得（含 LSP writethrough、AST edit、auto-repair、Rust 编辑内核），无 ToolSession 解耦问题——omp 是完整 Agent 在自己的会话架构里跑
- 与既有 codeCli 终端智能体体系自然衔接（omp CLI 本就是 codeCli 候选项），sidecar 形态可视为该集成的"托管版"

**代价与边界**：
- 属"omp 能力接入"而非"自研工具替换"——omp 有自己的会话/系统提示词/persona，与 yuan 自研工具链是并存关系
- 交互模型为 omp Agent 级（整轮对话），非单工具调用级；模型路由、审批策略需经 RPC 协议映射

#### 形态 B：常驻 Bun worker + 工具级 RPC（原路径 2 复活）

```
主进程 ToolRegistry ──RPC──> 常驻 Bun worker
                              ├─ import omp tools/*
                              └─ EditSession（pi-natives）
```

- 拿到原版工具行为且保持 yuan 的 `AnyAgentTool` 接口与审批体系融合
- **本文 §二障碍 3 依然有效**：omp 工具是 `ToolSession` 上下文方法（edit store / LSP / plan guard / xdev 路由），需在 worker 内重建最小 ToolSession 壳，且 omp 日更导致壳随时漂移——工程量与维护成本仍高
- 仅当形态 A 验证后、确有"单工具粒度融合进自研 Agent"的强需求时再评估

#### 形态 C：仅用 Bun 跑 pi-natives 纯函数

- worker 只暴露 `hashlineFileHash` / `EditSession.apply` 等纯函数 RPC，TS 层自研（路径 1 产出）
- 为几个纯函数引入进程边界 + 序列化开销，性价比低于路径 1 纯 TS 重写，**不推荐**

### 8.2 决策矩阵

| 维度 | 路径 1（纯 TS 移植） | 形态 A（sidecar，采用） | 形态 B（worker 代理） |
|------|---------------------|------------------------|----------------------|
| 前提依赖 | 无 | DSH Bun 供应链 | DSH Bun 供应链 |
| 原版行为保真度 | 协议级重写 | 100% | 100% |
| ToolSession 解耦工程 | 不需要 | 不需要 | 需要（最大成本） |
| 维护漂移风险 | 中（协议级跟进） | 低（版本锁定） | 高（API 级日更跟踪） |
| 与自研工具链关系 | 替换/增强 | 并存 | 融合 |
| 增量成本（Bun 已引入后） | 零 | 低 | 中 |

### 8.3 形态 A 实施要点

1. **版本锁定**：`@oh-my-pi/pi-coding-agent` 锁定具体版本（拒绝 floating），随发版手动升级验证——omp 日更节奏下不锁版本等于不可测试
2. **执行器复用**：直接使用 DSH 引入的 bundled Bun + `.bun-version` 校验设施；sidecar 与 DSH runtime 共享二进制，不增加分发体积
3. **RPC 通道**：JSONL stdin/stdout（omp 官方 RPC 入口），沿用 dsh-bridge 的 socket/token 认证与 fail-loud 生命周期模式（boot + stdin EOF + SIGTERM 优雅退出）
4. **工作区与权限**：sidecar 的 cwd 限定为会话 workspace；文件操作经 omp 自身工具完成，yuan 侧审批门禁作用于"启动 sidecar / 会话级授权"层，工具粒度审批暂依赖 omp 内建策略（plan guard / xdev），后续按需经 RPC 映射
5. **与路径 1 的关系**：路径 1 阶段一（纯 TS 校验层）仍然独立成立、零依赖，服务的是**自研工具**的编辑可靠性；形态 A 服务的是**用户可用的 omp 级编码能力**。两者目标不同、互不阻塞，可并行立项

### 8.4 更新后的推荐路径

| 阶段 | 内容 | 依赖 |
|------|------|------|
| 立即 | 路径 1 阶段一（`_shared/hashline/` 纯 TS 校验层） | 无 |
| DSH 升级落地后 | 形态 A sidecar 接入（捆绑 Bun 到位后启动） | DSH Bun 供应链 |
| 形态 A 验证后 | 评估是否需要形态 B（工具级融合）或路径 1 阶段二（自研 patch 微语言） | 形态 A 灰度结论 |

---

## 九、参考资料补充（2026-09-18）

- Cherry Studio 捆绑 Bun 分发先例：`scripts/download-binaries.js`（`BUN_VERSION = '1.3.14'`、`.bun-version`、sha256）、`src/main/ai/runtime/dsh/bunRuntime.ts`（运行时版本实测）
- omp RPC 入口：`packages/coding-agent` 的 RPC（JSONL stdin/stdout）形态（见本文 §一 入口形态）
- 关联文档：`docs/dsh-runtime-upgrade-analysis.md`（Bun 供应链引入的决策来源与三步实施计划）
