# 六期 WS-P 扩展包验收（P10）证据

- 分支：`port/omp-fix-acc`
- 基线：`0feffc90e`（本轮补测起点）
- 日期：2026-11-18
- 范围：提示前缀稳定、计划保存与恢复、命令注册与磁盘发现、上下文来源归因、斜杠子命令与中文输入法界面

## 1. 本轮补测

### 1.1 斜杠菜单与中文 IME（jsdom / Testing Library）

| 验收点 | 验收方式 | 结论 |
| --- | --- | --- |
| 子命令可见 | 渲染真实 `ComposerSlashMenu`，行集合含分组标题、命令与 `subcommand` 行 | 子命令显示 `/pause` 与用法 `/goal pause` |
| 子命令可选 | 点击子命令按钮 | `onSelect` 收到 `{ kind: 'subcommand', row }` |
| 键盘序号 | 分组标题不占 `data-slash-menu-idx`；`highlightIndex=1` 命中子命令 | 标题不占位，高亮按可执行行计 |
| 中文组合输入 | 渲染真实 `ChatComposer`（jsdom，含真实 `ComposerRichInput`），在其 `role="textbox"` 上派发 `isComposing=true` 与旧 `keyCode=229`，经生产 `shouldIgnoreComposerKeyForIme` 门控 | 组合期间 Enter 不提交；组合结束后 Enter 正常提交 |

### 1.2 来源归因接真实装配结构

| 验收点 | 验收方式 | 结论 |
| --- | --- | --- |
| 装配块解析 | 用生产 `prepareAgentUserTurn` 由真实规则/技能配置生成 `rulesSystemBlock` 与 `skillsIndexBlock`，动态段由 `renderDateCwdReminderText` 生成；再交 `parsePromptSourceRecords` 解析 | 产出指令文件与技能来源 |
| 槽位解析 | 生产 `resolvePromptSourceSlots` 在真实段文本上定位片段 | 片段全部归因，`unattributedCount=0` |
| 区间一致 | `buildContextSourceReport` 报告中的 `range` 直接切片实际段文本 | 切片结果等于来源 `fragment`，且包含真实规则/技能正文 |
| 工具预算 | 工具明细与 `toolsBudget` 进入同一报告 | 工具类别可读 |

## 2. 既有验收（保留）

| 链路 | 验收内容 | 结果 |
|---|---|---|
| 前缀稳定 | 工具定义顺序变化后 `computeStablePrefix` 字节与指纹一致 | 通过 |
| 前缀复用 | 同轮重试第二次 `StablePrefixCache.build` 返回未变化且字节复用 | 通过 |
| 工具段隔离 | 工具集变化后系统提示首段不变，指纹变化 | 通过 |
| 冻结器 | 身份一致时 `identity-hit` 直接复用产物 | 通过 |
| 计划落盘/交接/截断 | 真实临时目录写入与回读 | 通过 |
| 审批恢复 | `plan → none(路径) → plan_paused → none(路径)` 反向重放 | 通过 |
| 命令注册/发现/优先级 | 真实磁盘目录扫描 frontmatter | 通过 |

## 3. 验证命令与结果

```bash
pnpm exec jest \
  src/renderer/packages/ide/src/features/yuna/components/menus/__tests__/ComposerSlashMenu.acceptance.test.tsx \
  src/renderer/packages/ide/src/features/yuna/components/panel/__tests__/chatComposerIme.acceptance.test.tsx \
  src/main/utils/aiRuntime/ide/chat/__tests__/contextSourceAcceptance.test.ts \
  src/main/utils/aiRuntime/ide/chat/__tests__/promptPrefixAcceptance.test.ts \
  src/main/utils/aiRuntime/ide/chat/__tests__/planCommandAcceptance.test.ts \
  --runInBand --silent
```

结果：5 套 / 15 条测试通过。

```bash
pnpm exec eslint \
  src/renderer/packages/ide/src/features/yuna/components/menus/__tests__/ComposerSlashMenu.acceptance.test.tsx \
  src/main/utils/aiRuntime/ide/chat/__tests__/contextSourceAcceptance.test.ts
pnpm run typecheck
pnpm run rules:check
pnpm run docs:lint
```

结果：ESLint 无告警；类型检查通过；规则校验通过；文档校验通过。

## 4. 边界

- 斜杠菜单在 jsdom 中渲染，未启动 Electron 核对真实窗口内的定位与样式。
- 来源报告输入为生产装配函数生成的同源结构，未接真实模型请求；区间与实际发送文本的一致性由生产解析函数保证。
- 计划交接仍只验证工作区内相对路径与摘要上限；工作区外计划 UI 未核对。
