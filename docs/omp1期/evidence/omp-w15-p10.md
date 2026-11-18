# 六期 WS-P 扩展包验收（P10）证据

- 日期：2026-11-18
- 分支：`port/omp-w15-acc`
- 基线提交：`93b86183f`
- 范围：提示前缀稳定、计划保存与恢复、命令注册与磁盘发现、上下文来源归因

## 1. 验收方式

本批只做验收与证据，不重复实现既有能力。检查 P1~P9 落点后新增一个集成验收测试，把四条主链路串起来：

`src/main/utils/aiRuntime/ide/chat/__tests__/promptPrefixAcceptance.test.ts`、`planCommandAcceptance.test.ts`、`contextSourceAcceptance.test.ts`（同目录）

## 2. 场景与结果

| 链路 | 验收内容 | 结果 |
|---|---|---|
| 前缀稳定 | 工具定义顺序变化后 `computeStablePrefix` 字节与指纹一致 | 通过 |
| 前缀复用 | 同轮重试第二次 `StablePrefixCache.build` 返回未变化且字节复用 | 通过 |
| 工具段隔离 | 工具集变化后系统提示首段不变，指纹变化 | 通过 |
| 冻结器 | 身份一致时 `identity-hit` 直接复用产物，构建函数只调用一次 | 通过 |
| 计划落盘 | `autosaveApprovedPlan` 在真实临时目录写入 `<TOPIC>_PLAN.md`，内容可回读 | 通过 |
| 计划交接 | 工作区内计划生成相对路径，交接块包含标题、路径与正文 | 通过 |
| 计划截断 | 正文超过 4000 字符时截断并提示按路径读取；空正文不注入 | 通过 |
| 审批恢复 | `plan → none(路径) → plan_paused → none(路径)` 反向重放，路径大小写与斜杠归一匹配 | 通过 |
| 命令注册 | 名称归一解析、子命令/提示可见、同名异源冲突不覆盖、同源可注销 | 通过 |
| 命令发现 | 真实磁盘目录扫描 frontmatter，`side:true` 与 `prompt` 注入方式生效 | 通过 |
| 命令优先级 | 项目级命令覆盖用户级同名命令，设置域已占用触发词被排除 | 通过 |
| 来源可读 | `buildThreadContextSourceReport` 归因指令文件/技能/工具，归因合计 70 | 通过 |
| 占用分解 | 六类分解合计恒等于 usage 锚定总量 380 | 通过 |

## 3. 验证命令与结果

```bash
pnpm exec jest \
  src/main/utils/aiRuntime/ide/chat/__tests__/promptPrefixAcceptance.test.ts \
  src/main/utils/aiRuntime/ide/chat/__tests__/planCommandAcceptance.test.ts \
  src/main/utils/aiRuntime/ide/chat/__tests__/contextSourceAcceptance.test.ts \
  --runInBand --silent
```

结果：3 套 / 9 条测试通过。

```bash
pnpm exec eslint \
  src/main/utils/aiRuntime/ide/chat/__tests__/promptPrefixAcceptance.test.ts \
  src/main/utils/aiRuntime/ide/chat/__tests__/planCommandAcceptance.test.ts \
  src/main/utils/aiRuntime/ide/chat/__tests__/contextSourceAcceptance.test.ts
pnpm run typecheck
pnpm run rules:check
pnpm run docs:lint
```

结果：ESLint 无告警；类型检查通过；规则校验通过；文档校验通过。

## 4. 边界

- 计划交接只验证工作区内相对路径与摘要上限；工作区外计划仅保留绝对路径，未做 UI 展示核对。
- 命令发现使用真实临时目录与真实文件系统；未启动 Electron 窗口核对斜杠菜单补全。
- 来源报告输入为装配期同源结构，未接真实模型请求；区间与实际发送文本的一致性由既有 P9 单元测试覆盖。
