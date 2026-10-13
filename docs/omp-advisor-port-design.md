# omp advisor 搬运方案（C2 · 务实子集）

> 日期：2026-10-12
> 上游参考：oh-my-pi advisor 子系统（`advisor/runtime.ts` 1807 行 + advise-tool/emission-guard/transcript-recorder 等，合计 ~4k 行）
> 结论先行：**不做 4k 行全量搬迁**；取其**第二模型逐轮审阅 + 结构化旁注 + 注入主轮 + 输出隔离**内核，复用 IDE 既有「通用 → 特殊节点模型」角色链路承载第二模型。

---

## 一、omp advisor 机制摘要（用于裁剪）

| 机制 | 说明 | 本方案取舍 |
|------|------|-----------|
| 第二模型逐轮审阅 | 主模型每轮动作后，配对模型读同一轮 transcript 产出旁注 | ✅ 取（核心） |
| 旁注分级 | `nit` / `concern` / `blocker`（`prompts/advisor/system.md`） | ✅ 取 |
| 注入主轮 | 旁注进主模型上下文，促其纠偏 | ✅ 取（下一轮 system note） |
| 输出隔离 | 危险输出改写/拦截 | ✅ 复用 IDE `outputQuarantineCore`（已搬） |
| 默认只读工具 | read/grep/glob，可经 WATCHDOG.yml 扩权 | ⚪ MVP 不给工具（纯文本审阅） |
| WATCHDOG.yml 发现/多 advisor/IRC/advise 工具/transcript 落盘/reviewInterval | 完整多 advisor 体系 | ⚪ 不做（过度设计） |
| watchdog / loop-guard / emission-guard | 循环与刷屏防护 | ⚠️ 取精简版（note 上限 + 指纹去重 + 不自循环） |

---

## 二、IDE 复用点

- **角色链路**：`IdeAuxiliaryRoleModels`（`title/memory/summary/commit`）→ `resolveIdeRoleModelId` → 渲染层「通用 → 辅助角色模型」`SettingsRoleModelsPanel`。**新增 `advisor` 角色**即可让用户配置第二模型。
- **隔离**：`ide/chat/outputQuarantineCore.ts`（round2 已搬）。
- **注入**：复用 IDE 逐轮消息装配（system 段/steering 通道）。

---

## 三、MVP 设计

### 3.1 配置
- 扩展 `IdeAuxiliaryRoleModels` + `AUXILIARY_ROLES` + `normalizeRoleModels` 增加 `advisor`。
- 渲染层 `RoleModelSettings` + `SettingsRoleModelsPanel.ROLE_ROWS` + i18n（`settings.roleModels.advisor.*`）。
- **未配置 advisor 角色 ⇒ 整个功能零注入零开销**（与 IDE 单模型零破坏语义一致）。

### 3.2 触发
- **主轮结束**（assistant 最终响应落库后）fire-and-forget 执行一次审阅（类比 omp `reviewMode: 'agent-end'`）。
- 审阅期间不阻塞主轮；失败 fail-open（静默告警）。

### 3.3 输入（有界）
- 本轮 `user` 消息 + `assistant` 最终文本 + 本轮工具调用摘要（名称 + 关键参数/结果首行，复用既有工具结果元数据），**截断到预算**（如 16KB）。

### 3.4 输出
- 解析为 `AdvisorNote[] = { severity: 'nit'|'concern'|'blocker', text }`，**上限 4 条**（blocker 不受限）。
- 解析失败/空 → 无注入。

### 3.5 投递（**待 Sir 决策**）
- **A. 注入下一轮 system note**（omp 语义，促主模型纠偏，无新 UI）——推荐。
- **B. 仅 UI 旁注卡**（用户可见，不改主模型行为）。
- **C. A + B**（最完整，成本最高）。

### 3.6 护栏
- 未配置角色 → 跳过；`streamText`/`generateText` 失败 → fail-open。
- note 上限 4；**指纹去重**（同文本不重复注入）；**不自循环**（advisor 不改主轮、不再触发 advisor）。
- 经 `outputQuarantineCore` 隔离后再注入。

### 3.7 明确不做
WATCHDOG.yml 文件发现、多 advisor 命名空间、IRC、`advise` 工具、transcript 落盘与 reviewInterval 调度、watchdog 进程级机制。

---

## 四、实施步骤（TDD）

1. 角色链路：`ideRoleModels.ts`（+advisor，含 `normalizeRoleModels` 白名单与单测）+ 渲染层类型/面板/i18n。
2. 提示词：`resources/builtin-prompts/agent/advisor-system.md`（裁剪自上游 system.md，去 WATCHDOG/工具引用）+ `runtimeBaseline` 基线。
3. 纯核：`ide/chat/advisorCore.ts`——`buildAdvisorReviewInput(transcript)`（有界拼接）+ `parseAdvisorNotes(text)`（分级解析 + 上限）+ 指纹；单测覆盖。
4. 接线：主轮结束处 fire-and-forget 调第二模型（复用 `readIdeRoleModel*` + 既有 LLM 调用范式）；投递按 3.5 决策实现。
5. 验证：typecheck/lint/rules + 单测；CDP（配置 advisor 模型 → 触发一轮 → 断言旁注注入/展示）。

---

## 五、决策点

| # | 决策点 | 选项 | 建议 |
|---|--------|------|------|
| A1 | 投递方式 | A 注入下一轮 / B UI 旁注卡 / C 两者 | **C**（执行效率 + 可观测），或先 A |
| A2 | 触发时机 | 每轮结束 / 仅"任务结束"（无工具调用的最终轮） | 每轮结束（覆盖长任务中的纠偏） |
| A3 | 是否给 advisor 只读工具 | 否（纯文本审阅）/ 是（read/grep/glob，可核验） | MVP 否；后续按需扩 |
| A4 | 中文/英文提示词 | 跟随用户语言 / 英文原文 | 跟随用户语言（第二模型产中文旁注） |
