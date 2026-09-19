# oh-my-pi 编辑协议移植方案 V2（重研版）

> 研究日期：2026-09-18 晚
> 前置文档：[oh-my-pi-tool-port-feasibility.md](./oh-my-pi-tool-port-feasibility.md)（可行性研究，第六章旧方案已被本文档替代）
> 研究方法：sparse clone [can1357/oh-my-pi](https://github.com/can1357/oh-my-pi) main 分支源码逐文件查证（非文档推断）
> 结论先行：**放弃「阶段一只做校验层」的旧路线；改为 Tier 1（全员编辑守卫）+ Tier 2（按模型族启用的 hashline 协议）两档设计，开关可回退**
>
> **⚠️ 2026-09-19 废弃声明：本文第三、四章的 Tier 1/Tier 2 分档方案已被推翻**（方向修正：目标改为接入 omp 原版完整工具能力；yuan 侧静态模型族名单不再维护——分档由 omp 原生按当前活跃模型动态分级，用户确认保留该机制）。新方案见 [oh-my-pi-tool-integration-plan.md](./oh-my-pi-tool-integration-plan.md)。本文第二章（omp 源码机制研究）仍然有效，可继续引用。

---

## 一、阶段一为什么失败（根因回顾）

阶段一实现（已全部回退）只移植了「读时打快照 → 编辑时校验」的薄保险，实测判定效果不理想。根因五条：

| #   | 根因                                                                                                                | 本质       |
| --- | ------------------------------------------------------------------------------------------------------------------- | ---------- |
| 1   | omp 的核心收益（61% 输出 token 节省 + 短锚点编辑）全部在行号化输出 + patch 微语言，阶段一只有防覆盖保险             | 收益错位   |
| 2   | prompt 零变化 → 模型不认识 `[path#tag]` header、不传 tag → 校验只剩 store 兜底分支                                  | 协议未闭环 |
| 3   | store 兜底校验的是「文件 vs 最近一次工具链版本」，不是「文件 vs 模型 oldText 依据的版本」，多会话交叉写放行过期编辑 | 语义错误   |
| 4   | 不走 readFile 的读（grep、IDE 上下文注入等）不记快照 → 校验跳过                                                     | 覆盖不全   |
| 5   | header 对未学习协议的模型是纯噪音                                                                                   | 未教先用   |

**核心教训：hashline 是一套「输出格式 + 编辑协议 + prompt 教学三层闭环」，只搬校验层等于只搬噪音。**

---

## 二、omp 源码深研结论（本轮查证）

> 源码位置：`packages/coding-agent/src/`，临时目录 `omp-src` 已核对，下述均为源码事实。

### 2.1 编辑模式体系（utils/edit-mode.ts）

- edit 工具有 **5 种模式**：`replace`（old_string/new_string，Claude Code 式）/ `patch` / `apply_patch` / `hashline` / `sloppy`
- **默认 `DEFAULT_EDIT_MODE = "hashline"`**
- **关键：模型族条件降级**（edit-mode.ts L43-56）——`hashline` 模式下若活跃模型是 `kimi / mimo / minimax / deepseek / stepfun / codex-spark / glm-5.3-flash`，自动回落为 `replace`：

```ts
if (mode === "hashline" && !$flag("PI_STRICT_EDIT_MODE") && activeModel) {
  const identity = classifyModel("", activeModel, { lenient: true });
  if (identity.class === "kimi" || identity.class === "deepseek" || ...) return "replace";
}
```

> **对 yuan 的决定性启示：omp 官方数据认定 DeepSeek 等模型族跑不好 hashline，强制启用反而劣化。yuan 主力模型恰是 DeepSeek/GLM，任何方案必须按模型族分档。**

### 2.2 快照锚定真实语义（edit/store.ts + tools/read-format.ts）

- `EditStore`（session 级，Rust native）：`Map<path, {全文快照, tag, seenLines}>`
- tag = **全文 LF 归一化后内容哈希**的 4-hex 截断；**部分读取也记录全文快照**（read-format.ts `recordFullHashlineContext` 拿的是整个文件文本）
- **快照记录通道全覆盖**（这是旧方案没做到的）：

| 通道                | 源码位置                   | 行为                                                                        |
| ------------------- | -------------------------- | --------------------------------------------------------------------------- |
| read                | read-format.ts:70          | `recordSnapshot(path, 全文)` + `recordSeenLines(path, tag, 展示行)`         |
| grep                | grep.ts:1447,1495          | `recordSnapshotFile(path)` + `recordSeenLinesFromBody(path, tag, 输出文本)` |
| ast-grep / ast-edit | ast-grep.ts:286            | 同上                                                                        |
| @file mention       | utils/file-mentions.ts:316 | 提及注入也记快照 + 行号化输出                                               |
| write               | tools/write.ts:437         | 写后 `recordSnapshot(path, 新全文, [])` 并返回新 header                     |

- **双闸校验**（EditPolicy，native EditSession 执行）：
  1. **tag 新鲜度闸**：patch header 的 TAG 必须 == store 当前 tag，否则拒绝（文件在 read 后被外部改过）
  2. **seenLines 闸**（`edit.enforceSeenLines` **默认 true**，settings-schema.ts:3662）：_Reject edits anchored on lines a prior read/search never displayed in full_ —— 锚定行必须真实展示过

### 2.3 write 路径的三个守卫（tools/write.ts）

- `stripWriteContent`：剥离模型误拷贝的 `N|` 行号前缀与松散 header（仅 hashline 模式激活）
- `assertNotShorterReadProjection`：**拒绝「以 read 截断 notice 结尾且比当前文件短」的 write**，防模型拿半截读取结果覆盖全文件
- 写后快照 `seenLines=[]`，注释原文：_"Authoring content is not knowing its line numbers"_ —— 写完立即编辑同文件必须先重读（行号锚定语义特有）

### 2.4 prompt 注入三层（本轮全部拿到原文）

1. **read.md 条件渲染**（prompts/tools/read.md L21，仅 1 句）：
   `{{#if IS_HL_MODE}}File + selector → [foo.ts#1A2B] snapshot header + numbered lines. Copy [FILENAME#TAG] for anchored edits; NEVER fabricate the tag.{{/if}}`
2. **edit description 按模型分档**：模型 catalog 的 `editPromptVariant === "compact"` 时用 24 行的 `hashline-compact.md`，否则用 native 全量描述；两档都完整覆盖所有操作与不变量
3. **system prompt 完全不含 hashline**——协议只活在工具描述层，grep system-prompt.md 无任何 hashline/anchor 字样

### 2.5 patch 微语言完整规范（edit/hashline-compact.md，全文 24 行已取回）

```
*** Begin Patch
[PATH#TAG]
PUT 3.=3:
+replacement
*** End Patch
```

- `PUT N.=M:` 替换闭区间 / `PUT <N:` 前插 / `PUT >N:` 后插 / `PUT >$:` 追加
- `CUT N.=M` 删除并可捕获 `@name` 寄存器，`PUT <N @name` 粘贴
- `REM` 删文件 / `MV DEST` 移动（多文件 patch）
- `PUT N*:` 语法块替换——**依赖 Rust native 的 AST 能力（editGrammar），纯 TS 移植做不到，必须砍**
- 铁律：body 以 `+` 开头、不发删除行/上下文行、每次编辑后 tag 与行号都变必须重读、只碰改动行、范围不跨界表达式

### 2.6 auto-repair 回路（edit/auto-repair.md + index.ts L536-567）

- 编辑后 `parseRegressed` 时，取 BEFORE/AFTER 区间喂小模型修语法，`previousAttempt` 支持重试；成功后 `store.invalidate(path)`
- 触发前提是「能判断文件不再 parse」——omp 靠 native AST。**yuan 无全语言 AST，此项砍掉或仅对 TS/JS 用 tsc 试水，后置**

### 2.7 纯 TS 可重建面盘点

| 组件                       | omp 实现                                              | TS 重建难度                                                   |
| -------------------------- | ----------------------------------------------------- | ------------------------------------------------------------- |
| 行号前缀 `N\|` / 剥离      | native（formatNumberedLines / stripHashlinePrefixes） | 低（read-format.ts 的 `prependLineNumbers` 就是 TS 参考实现） |
| LF/BOM/Unicode 归一化      | **纯 TS（edit/normalize.ts）**                        | 直接移植                                                      |
| 快照 store + seenLines     | native EditStore                                      | 低（Map + LRU）                                               |
| tag 哈希                   | native hashlineFileHash                               | 低（FNV-1a 32 位取 4-hex）                                    |
| patch 微语言解析/校验/应用 | **native EditSession（AST + grammar）**               | 中（行号操作可 TS；语法块锚定不可）                           |
| seenLinesFromBody          | native                                                | 低（解析带行号的输出文本）                                    |

---

## 三、方案对比与选型

| 方案                      | 内容                                  | 对根因   | 结论                                                     |
| ------------------------- | ------------------------------------- | -------- | -------------------------------------------------------- |
| ① 完整 hashline 全员启用  | 行号化 + patch 微语言 + prompt        | 收益最大 | **对 DeepSeek 反效果（omp 官方降级名单），否决全员启用** |
| ② read-before-edit 硬约束 | mtime/tag 校验                        | 修可靠性 | 单独做仍是「无收益只有拦截」，阶段一翻版                 |
| ③ ①+② 混合                | omp 原版形态                          | —        | 未解决模型族适配问题                                     |
| **④（本方案）Tier 分档**  | Tier 1 守卫全员 + Tier 2 协议按模型族 | 逐条对应 | **推荐**                                                 |

**设计原则转变**：不再「校验层先行、协议后置」，而是**可靠性（守卫）与收益（协议）拆成两档独立开关**——守卫对模型透明（只在拒绝时教育），协议按模型族启用。

---

## 四、新方案详细设计

### 4.1 模式开关（新增，agent/会话级配置）

```
editGuard.mode: "off" | "guard" | "hashline"
  off      = 现行为（完全回退位）
  guard    = Tier 1：编辑守卫（所有模型默认）
  hashline = Tier 1 + Tier 2：hashline 协议（按模型族白名单启用，deepseek/kimi/minimax/stepfun/glm-flash 强制回落 guard，对齐 omp 降级名单）
```

### 4.2 新增共享模块 `src/main/utils/ai/tools/_shared/editGuard/`

| 文件                    | 职责                                                                | 参照                                |
| ----------------------- | ------------------------------------------------------------------- | ----------------------------------- |
| `hash.ts`               | FNV-1a 32 位 → 4-hex tag                                            | 对齐 omp 4-hex 截断                 |
| `normalize.ts`          | LF 归一化 / BOM 剥离                                                | **omp normalize.ts 直接移植**       |
| `lines.ts`              | `N\|` 前缀生成 / 剥离 / seenLinesFromBody 解析                      | read-format.ts `prependLineNumbers` |
| `store.ts`              | session 级 `Map<absPath, {content, tag, seenLines:Set>}` + LRU 上限 | omp EditStore TS 重建               |
| `verify.ts`             | 双闸校验 + 拒绝消息构造                                             | EditPolicy 语义                     |
| `patch.ts`（仅 Tier 2） | patch 微语言解析 + 行号应用（砍语法块锚定/寄存器）                  | hashline-compact.md                 |

每文件 ≤250 行、中文注释、禁 any。

### 4.3 Tier 1：编辑守卫（guard 模式，全员默认）

**数据流**：

1. `readFile` 成功 → `store.recordSnapshot(absPath, 全文LF)` + `store.recordSeenLines(absPath, tag, 本次展示行集合)`；输出**不**加 header（guard 模式不教协议）
2. `searchInFiles` 命中 → `recordSeenLines`（命中行及上下文行）
3. `writeFile` 成功 → `recordSnapshot(新全文)`，seenLines = 全部行
   > 语义适配：omp 写后 seenLines=[] 是行号锚定特有约束（"写≠看过行号"）；yuan 的 oldText 是文本匹配，模型对自己刚写的内容完全知晓，记全部行才是「模型确切知道内容的行」的本质对齐
4. `openclawEdit` 执行时三步校验（oldText 匹配**成功后**）：
   - **闸 A 新鲜度**：store 快照 tag ≠ 当前磁盘 tag → 拒绝：「文件在读取后被外部修改，请重新读取」
   - **闸 B seenLines**：oldText 命中区间的行 ⊄ seenLines → 拒绝：「编辑目标包含未读取的内容（第 X–Y 行），请先读取该区域」
   - **闸 C 无快照**：文件从未 read/search/write 过 → 拒绝并提示先读（read-before-edit 硬约束，Claude Code 同款）
   - 编辑成功 → `recordSnapshot(新全文)`，seenLines = 全部行
5. `appendFile` / `movePath` 同步维护快照（写后重记 / 移动迁移）

**Tier 1 对模型的透明性**：不改任何输出格式、不改工具 description、模型无需学习——只在它要犯错时被拦下并给出恢复指引。这是与阶段一的本质区别：**阶段一的校验因为模型不认识协议而退化成 store 兜底；Tier 1 的校验对象是 oldText 匹配结果与「模型真实看过的内容」，与模型是否懂协议无关。**

### 4.4 Tier 2：hashline 协议（hashline 模式，按模型族）

1. `readFile` 输出：`[path#TAG]` header + `N|` 行号前缀（omp 格式 1:1）
2. `openclawEdit` 新增 patch 输入：`*** Begin Patch / [PATH#TAG] / PUT|CUT / *** End Patch`（PUT N.=M / PUT <N / PUT >N / PUT >$ / CUT N.=M；**砍** N\* 语法块锚定、@寄存器、REM/MV——yuan 已有独立工具）
3. edit 工具 description 注入 compact 规范（~24 行，改写自 hashline-compact.md，条件渲染：仅 hashline 模式追加）
4. readFile description 追加 1 句 header 说明（对齐 read.md 的 `{{#if IS_HL_MODE}}` 块）
5. 编辑成功 → 响应附新 `[path#TAG]` header，模型免重读即拿到新锚点
6. write 清洗：剥离模型误拷贝的 `N|` 前缀与松散 header；拒绝「以截断 notice 结尾且变短」的写入
7. 模型族降级：deepseek / kimi / minimax / stepfun / glm-flash → 强制 guard 模式（名单维护在常量里，对齐 omp edit-mode.ts 方向）

### 4.5 明确砍掉 / 后置

| 项                                 | 处理                          | 原因                          |
| ---------------------------------- | ----------------------------- | ----------------------------- |
| 语法块锚定 `PUT N*`                | 砍                            | 依赖 Rust AST，纯 TS 不可行   |
| CUT 寄存器 `@name`                 | Tier 2 二期                   | 复杂度高、收益边际            |
| auto-repair                        | 后置（可先做 TS/JS tsc 试水） | 需全语言语法判断能力          |
| read 结构化摘要（声明式省略 body） | 不属本次                      | 独立需求，另立项              |
| MV/REM 文件级 patch 操作           | 砍                            | yuan 已有 movePath/deletePath |

---

## 五、与根因逐条对应

| 根因                   | 本方案对应                                                                                                |
| ---------------------- | --------------------------------------------------------------------------------------------------------- |
| 1 收益在协议不在校验   | Tier 2 完整协议（行号化 + patch + 新 tag 回传）；Tier 1 亦有独立可靠性价值                                |
| 2 零 prompt 模型不认识 | Tier 2 的 description 注入 + read 1 句说明 + 新 tag 回传，三层闭环对齐 omp                                |
| 3 store 兜底语义弱     | 闸 A/B/C 语义 = 「模型 oldText 依据的内容是否真实看过且仍新鲜」，tag 是读时全文哈希，与工具链调用顺序无关 |
| 4 读路径覆盖不全       | read + grep + write + append + move 全通道记录；闸 C 把漏网变成显式拒绝而非静默跳过                       |
| 5 header 纯噪音        | header 只在 hashline 模式出现，且该模式必注入协议说明；guard 模式零 header                                |

---

## 六、TDD 测试点

### Tier 1（jest，main 层 TDD 先行）

| 类别         | 用例                                                                  |
| ------------ | --------------------------------------------------------------------- |
| hash.ts      | 空文件 / 单行 / 大文件性能基线 / LF-CRLF 归一化同 tag                 |
| normalize.ts | BOM 往返 / 非 ASCII 归一化（移植 omp 用例语义）                       |
| lines.ts     | `N\|` 生成幂等 / 剥离还原 / seenLinesFromBody 解析（含 `...` 断行）   |
| store.ts     | 重复读 tag 稳定 / 写后 tag 变 / LRU 淘汰 / 跨会话隔离                 |
| 闸 A         | 读后外部改文件 → 拒绝且消息含重读指引；外部未变 → 放行                |
| 闸 B         | oldText 全部命中已见行 → 放行；跨越未见行 → 拒绝并报行号区间          |
| 闸 C         | 未读先编 → 拒绝提示先读                                               |
| 全通道       | grep 命中后编辑命中行放行 / write 后立即编辑放行 / append 后 tag 更新 |
| write 守卫   | 截断 notice 结尾且变短 → 拒绝；hashline 模式下前缀剥离                |

### Tier 2

| 类别       | 用例                                                                              |
| ---------- | --------------------------------------------------------------------------------- |
| patch 解析 | 合法 PUT/CUT 全形态 / 非法语法逐类报错 / header 路径解析（中文/空格/反斜杠）      |
| patch 应用 | 区间替换 / 前插后插 / 追加 / CUT / tag 不匹配拒绝 / 行号越界拒绝 / `+-`/`++` 转义 |
| 协议闭环   | 编辑成功响应含新 header；重读后行号对齐                                           |
| 模式开关   | off 零行为变化 / guard 无 header 无行号 / hashline 全开 / deepseek 强制回落       |
| prompt     | description 条件渲染两种模式文本快照                                              |

---

## 七、实施顺序与验证

1. **TDD 第一轮**：`_shared/editGuard/` 五件套（hash/normalize/lines/store/verify）纯单元
2. **TDD 第二轮**：三工具接入（readFile / searchInFiles / writeFile / openclawEdit / appendFile / movePath），guard 模式
3. 质量门禁：改动文件 eslint + typecheck + jest 全量回归（tools + ai 模块）
4. **CDP 实测**（项目验收惯例，`pnpm start:debug:ide` + cdp-driver）：真实会话验证闸 A/B/C 拒绝消息与放行路径
5. **TDD 第三轮（用户确认 Tier 2 后）**：patch.ts + Tier 2 接入 + prompt 注入
6. 每步完成后 tasks 状态与证据更新；提交遵守分支规范

## 八、风险与对策

| 风险                           | 对策                                                                      |
| ------------------------------ | ------------------------------------------------------------------------- |
| 闸 C/B 过度拦截降低编辑成功率  | 模式开关可随时回落 off；先在终端智能体灰度；拒绝消息给出精确恢复指引      |
| DeepSeek 上 Tier 2 适得其反    | omp 官方降级名单直接内建为默认，hashline 模式对 deepseek 硬回落           |
| oldText 命中多处时行号区间判定 | 以全部命中区间做 seenLines 覆盖判定（与 omp「锚定必须全部看过」语义一致） |
| store 内存占用                 | LRU 上限 + 快照仅 session 级不落盘（对齐 omp EditStore 生命周期）         |

---

## 九、待 Sir 决策点

1. **Tier 1 是否先行实施**（Tier 2 待灰度数据后再议）——推荐是
2. **闸 C（未读先编一律拒绝）是否接受**——最严格但最安全；备选「无快照时降级放行 + 结果附警告」
3. **Tier 2 patch 微语言裁剪版是否接受**（砍语法块锚定/寄存器/文件操作）
4. 模式开关默认值：guard 全员默认，还是先仅终端智能体灰度
