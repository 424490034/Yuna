# Task A2 完成报告 — 作用域冲突检测与统计报告

- 状态：完成（4 条验证命令全部通过；CLI 退出码为 1，原因是检出 4 条真实宿主入站冲突，符合简报预期）
- 提交：`db941f8f`（vite 分支，本地提交，未 push）
- 提交信息：`feat(ai): 新增 yuna 作用域冲突检测与统计报告`

## 1. 实现摘要

- 新增 `scripts/yuna-scope/intersect.ts`，实现简报约定的 `ConflictEntry`、`findConflicts`、`findLeaks`：
  - 入站污染：class token 集合求交；宿主选择器若以 `.yuna-scope` 开头则跳过；命中按来源（host / tailwind）去重。
  - 出站泄漏：逐条选择器（`postcss.list.comma` 拆分）判定是否以 `.yuna-scope` 开头，`@keyframes` / `@font-face` 内部跳过。
  - class token 提取：剥离属性选择器与引号文本后按 `.class` 正则收集，排除作用域类名 `yuna-scope`；`:not(...)` 参数内的类名参与比较（见第 6 节口径差异说明）。
- 新增 `scripts/yuna-scope/cli.ts`：复用 A1 的 `transformCss` 改写 8 个源 CSS，读取宿主 `src/renderer/index.css`，从 `src/renderer/src/**/*.{ts,tsx}` 字符串字面量提取候选工具类，生成报告并打印一行摘要；存在泄漏或 host 冲突时退出码 1。
- 新增 `scripts/yuna-scope/__tests__/intersect.test.ts`：11 条用例，覆盖简报最低要求 1~6 及去重、属性选择器排除、多选择器泄漏。
- 生成 `docs/ai-yuna-replacement/yuna-scope-report.md`（CLI 输出，已随提交入库）。
- 未修改 A1 任何文件；未发现 A1 缺陷；未新增依赖、未改 lock。

## 2. 文件清单

| 类型 | 路径 | 行数 |
| --- | --- | --- |
| Create | `scripts/yuna-scope/intersect.ts` | 183 |
| Create | `scripts/yuna-scope/cli.ts` | 240 |
| Create | `scripts/yuna-scope/__tests__/intersect.test.ts` | 114 |
| Output | `docs/ai-yuna-replacement/yuna-scope-report.md` | 53（生成文件） |

复用（未改动）：`scripts/yuna-scope/transform.ts`（`transformCss`）、`scripts/yuna-scope/report.ts`（未被本任务调用）。

## 3. TDD 过程

1. 先写 `__tests__/intersect.test.ts` 并运行，得到预期失败：
   ```
   FAIL scripts/yuna-scope/__tests__/intersect.test.ts
   Cannot find module '../intersect' from 'scripts/yuna-scope/__tests__/intersect.test.ts'
   Test Suites: 1 failed, 2 passed, 3 total
   ```
2. 实现 `intersect.ts` 后转绿；随后实现 `cli.ts`。
3. 首次校验发现 `intersect.ts` 存在未使用常量（eslint `no-unused-vars`），已删除；`cli.ts` 首次为 270 行超出 250 行上限，已压缩至 240 行。

## 4. 验证输出

### 4.1 单元测试

```
PASS scripts/yuna-scope/__tests__/transform.test.ts
PASS scripts/yuna-scope/__tests__/intersect.test.ts
PASS scripts/yuna-scope/__tests__/report.test.ts

Test Suites: 3 passed, 3 total
Tests:       33 passed, 33 total
Snapshots:   0 total
Time:        1.951 s
```

（33 条 = A1 既有 22 条 + 本任务新增 11 条。）

### 4.2 CLI

```
yuna 作用域统计：文件数=8，泄漏数=0，冲突数=6（host=4，tailwind=2）
CLI_EXIT=1
```

退出码 1 由真实宿主冲突触发（简报规定：存在泄漏或 host 冲突即退 1），非异常。

### 4.3 ESLint

```
pnpm exec eslint --no-ignore scripts/yuna-scope --ext .ts
ESLINT_EXIT=0
```

### 4.4 严格类型检查

简报命令在 PowerShell 下不会做 glob 展开（`TS6053: File 'scripts/yuna-scope/*.ts' not found`），因此用等价方式先展开文件列表再执行：

```
$files = @(Get-ChildItem "scripts/yuna-scope/*.ts" | ForEach-Object { $_.FullName })
pnpm exec tsc --noEmit --strict --skipLibCheck --target ES2022 --module commonjs --moduleResolution node --esModuleInterop @files
TSC_EXIT=0
```

## 5. CLI 报告摘要与结论

生成的 `docs/ai-yuna-replacement/yuna-scope-report.md` 核心数据：

| 文件 | 行数 | 选择器总数 | 已加前缀 | 已丢弃 | :root 改写 |
| --- | --- | --- | --- | --- | --- |
| index.css | 33360 | 4622 | 4473 | 5 | 126 |
| tokens.css | 49 | 1 | 0 | 0 | 1 |
| theme-dark.css | 92 | 2 | 0 | 0 | 2 |
| theme-light.css | 106 | 1 | 0 | 0 | 1 |
| motion.css | 53 | 7 | 6 | 0 | 1 |
| mac-codex.css | 3878 | 996 | 0 | 0 | 996 |
| terminal-window.css | 4900 | 716 | 715 | 0 | 1 |
| appended.css | 173 | 24 | 24 | 0 | 0 |

- 出站泄漏（`findLeaks`）：0 条。
- 入站冲突（`findConflicts`）：6 条，其中 host 4 条、tailwind 2 条。
  - host：`.ant-modal-root`、`.ant-modal-mask`、`.ant-modal-wrap`、`.ant-btn-primary`
  - tailwind：`.active`、`.bubble`

冲突清单（报告结论段要求写入）：

| 来源 | selector | 宿主侧证据 |
| --- | --- | --- |
| host | `.ant-modal-root` | `src/renderer/index.css:269-270` 全局 `.ant-modal-root .ant-modal-mask, .ant-modal-root .ant-modal-wrap` |
| host | `.ant-modal-mask` | 同上（269） |
| host | `.ant-modal-wrap` | 同上（270） |
| host | `.ant-btn-primary` | `src/renderer/index.css:496` `html body .ant-btn-primary` |
| tailwind | `.active` | `src/renderer/src` 字符串字面量候选工具类与 yuna class `active` 相交 |
| tailwind | `.bubble` | 同上，yuna class `bubble` |

yuna 侧对应类出现在已作用域化规则中（如 `terminal-window.css:4851` `.ref-uterm-root .ant-modal-mask`、`terminal-window.css:4881` `.ref-uterm-root .ant-modal-footer .ant-btn-primary...`、yuna `index.css:29439-29445` `.ref-settings-backdrop .ant-modal-*`）。

**报告结论：出站泄漏为 0，但存在 4 条宿主入站冲突，当前不能作为 P0-2 门禁通过的证据**；需先对宿主全局 antd 覆盖（`.ant-modal-*`、html body `.ant-btn-primary`）作出保留/收敛决策或明确豁免，再复跑 CLI 得到退出码 0。

## 6. 口径与假设（需上游确认）

1. **`:not(...)` 参数（已裁决）**：简报「语义定义 5」写"去掉 `:not(...)` 参数"，但「测试」用例 6 要求"`:not(.bubble)` 参数内的 class 参与 class 集合比较"，二者字面冲突。评审裁决：以用例 6 为准，函数型伪类参数内的类名参与比较，不修改代码；实现与用例保持一致。
2. **冲突输出粒度**：语义 1 可读作"按宿主选择器输出"，本次按命中类名输出（`selector: '.active'`），与 tailwind 输出形态统一、便于去重与排序；同一类名跨多条宿主选择器只输出一条，跨来源各保留一条。
3. **工具类候选**：白名单 15 个 token（`flex|inline-flex|grid|inline-grid|block|inline-block|hidden|static|relative|absolute|fixed|sticky|active|bubble|content-box`），扫描 `src/renderer/src/**/*.{ts,tsx}` 全部字符串字面量（含 `className` 值与模板字面量片段）后按空白拆分匹配；非全量 Tailwind 语义扫描，结果属候选级提示。
4. **泄漏判定范围**：以 8 个文件 `transformCss` 产物拼接后逐条选择器判定；`@keyframes` 与 `@font-face` 内部跳过，其它 at-rule 内规则照常判定。

## 7. 遗留风险

1. **P0-2 门禁当前为红**：4 条 host 冲突真实存在。宿主 `src/renderer/index.css` 为 8,395 字节 / 510 行（非空 420 行），yuna `styles/index.css` 为 33,360 行，两者体量差异显著，不存在同源重复关系；冲突来自宿主少量全局 antd 覆盖与 yuna 作用域产物中的同名类相交，需对宿主侧 `.ant-modal-*` / `html body .ant-btn-primary` 的保留或收敛作出决策（属 P0-2 需决策项）。
2. **CLI 退出码 1 会阻塞按严格退出码调用的流水线**：在冲突收敛前，任何 `&&` 串联或 CI step 直接调用该命令都会失败；建议 P0-2 决策后复跑，或在流水线中显式允许该步失败并消费报告。
3. **class token 提取为启发式**：剥离属性选择器/引号文本后正则提取，函数型伪类（`:not()` / `:is()` / `:has()` / `:where()`）参数内的 `.class` 一并计入；选择器中出现转义点号或非常规类名（如 `.\\31 0`）时不保证精确；当前 8 个产物的泄漏结果为 0，说明常规路径可靠。
4. **工具类白名单有限**：可能漏报非白名单 Tailwind 类（如 `p-4`、`items-center`）；如需全量覆盖，需要引入 Tailwind 配置驱动的候选生成（本任务按简报"简单实现即可"）。
5. **报告为生成物且无时间戳**：重复执行结果稳定（便于 diff），但无法从文件判断生成时刻；需要时可结合提交 hash 追溯。
6. **报告与实现耦合的口径**：若后续调整冲突粒度（类名级 → 选择器级），报告数字会变化，P0-2 门禁基线需同步刷新。

## 8. Fix round 1（评审修正，仅文档）

- **事实修正**：宿主 `src/renderer/index.css` 实测 8,395 字节 / 510 行（非空 420 行），此前误记为 711,491 字节并据此推断与 yuna `styles/index.css` 同源重复，该结论不成立，已整体改写为事实描述；yuna `styles/index.css` 为 33,360 行，两者体量差异显著。
- **口径修正**：`docs/ai-yuna-replacement/yuna-scope-report.md` 的「提取口径」改为「除属性选择器与引号文本外，任意位置的 `.class` 均计入 class 集合（含 `:not()` / `:is()` / `:has()` / `:where()` 等函数型伪类参数）」，与实现一致（实现未剥离这些函数参数）；同时在 3.2 工具类小节补充「候选级提示，来源为字符串字面量启发式提取」说明。
- **裁决记录**：简报语义 5（去掉 `:not(...)` 参数）与用例 6（参数内 class 参与比较）冲突，评审裁决以用例 6 为准；实现与测试保持不变，本报告第 6 节同步记录裁决结论。
- **命令与结果**：
  - `pnpm exec tsx scripts/yuna-scope/cli.ts` → `文件数=8，泄漏数=0，冲突数=6（host=4，tailwind=2）`，退出码 1；该次重跑前后报告文件 SHA256 均为 `08D1E2C37E40BC8C2D8BB33A1CA2A8E29443433312F3E089DFCEA880FF962412`，说明的是**旧口径产物**在重跑前后的幂等性，不能证明本轮修正内容可由生成器产出（当时修正为手工编辑，该缺陷已在 Fix round 2 修复）。
  - 未修改 `scripts/yuna-scope` 任何代码与测试，故未重跑单测（无代码变更）；本轮无新增依赖、未改 lock。
- **遗留**：上述口径与 tailwind 说明由 `scripts/yuna-scope/cli.ts` 的 `renderReport` 生成，下一轮 CLI 运行会用旧文案覆盖本文件的手工修正；本次受「不改代码」约束未同步 `cli.ts`，需在后续任务将两处文案回写到生成逻辑（已在 Fix round 2 完成回写，产物改为纯生成）。

## 9. Fix round 2（生成器同步，消除手工产物）

- **问题**：fix round 1 只改了产物文档，未回写 `scripts/yuna-scope/cli.ts` 的 `renderReport` 文案，导致下次 CLI 运行会覆盖修正内容，产物不可持久。
- **修改文件**：
  - `scripts/yuna-scope/cli.ts`：`renderReport` 中「提取口径」第 1 条改为「除属性选择器与引号文本外，任意位置的 `.class` 均计入 class 集合（含 `:not()` / `:is()` / `:has()` / `:where()` 等函数型伪类参数），仅排除作用域类名 `yuna-scope`」；`3.2 工具类` 小节补入「tailwind 组为候选级提示，来源为字符串字面量启发式提取」说明。仅文案变更，检测逻辑未动。
  - `docs/ai-yuna-replacement/yuna-scope-report.md`：由更新后的 CLI 重新生成，生成器为唯一真源，不再手工编辑产物。
- **命令与结果**：
  - `pnpm exec tsx scripts/yuna-scope/cli.ts` → `文件数=8，泄漏数=0，冲突数=6（host=4，tailwind=2）`，退出码 1（4 条真实 host 入站冲突，属预期）；复跑前（fix round 1 手工修正版）与复跑后产物 SHA256 均为 `CD3B5B4DA9C8EF1EE5D18C2B7B6FF385D276F265BA6A814A0D2E0A4E9B2CF232`，且 `git diff` 为空，证明生成器输出与修正后产物逐字一致。
  - `pnpm jest scripts/yuna-scope --runInBand` → `Test Suites: 3 passed, 3 total / Tests: 33 passed, 33 total`。
  - `pnpm exec tsc --noEmit --strict --skipLibCheck --target ES2022 --module commonjs --moduleResolution node --esModuleInterop <scripts/yuna-scope/*.ts 展开>` → 退出码 0；`pnpm exec eslint --no-ignore scripts/yuna-scope --ext .ts` → 退出码 0。
- **结果**：生成器与产物口径一致，后续任意一次 CLI 运行均可稳定复现当前报告；无新增依赖、未改 lock。
