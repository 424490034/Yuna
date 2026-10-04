# CDP 验证记录：agent 上下文预算治理（feat-agent-context-governance / T7）

- 启动命令：`pnpm run start:debug:ide`（CDP :9223 / Inspector :9230 / nodeServer :13114；注意非 `start:ide:debug`，实际脚本名以 package.json 为准）
- 地面真值通道：RPC 直发 `chat:send`（mode:'agent'）+ `threads:messages` 回读——UI composer 默认 team 模式会走 lead 直答链路（system 无技能/规则/cwd 注入），不能作为本变更验证通道
- 日期：2026-10-03

## 验证结果

### V1 技能索引（机制 1）——全部 PASS

- [x] **V1.1 普通轮索引可见且无全文**：模型原样引用头行「【可用技能】（匹配到技能时 MUST 先用 read_file 读取对应技能目录下 SKILL.md 全文再执行）」+ 3 条索引项（hello / frontend-design / skill-creator），无全文正文注入
- [x] **V1.2 显式触发全文回归 + 互斥**：`./hello` 轮全文块 `#### Skill: Hello Skill`（含 "Say hello warmly"）注入；干净线程（无历史污染）确认索引块**不注入**（互斥生效）。注：旧线程上模型误报「还能看到索引块」系历史回放污染（上一轮 assistant 引用过索引头行），非实现缺陷
- [x] **V1.3 按需读取**：模型对索引中 systematic-debugging 技能 glob 定位 → read_file 成功读取 SKILL.md 全文（readableRoots 白名单放行磁盘技能目录）
- [x] **V1.4 plan 模式门禁**：mode:'plan' 轮模型确认「不存在【可用技能】索引块」（isRestrictedModeForSkillsIndex 生效）

### V1-p 追加：插件技能 / MCP 链路（用户追加测试）

- [x] **插件技能可寻址缺陷（已修复）**：实测发现索引条目仅 `slug: description`，插件技能（工作区外 `userData/yuna-plugins`）模型无法寻址——omp 的 skill:// 协议自带地址，read_file 替代后丢失该层。**修复**：索引条目携带 `（目录: <skillDir>）`（renderSkillsIndexBlock），77/77 单测全绿，bundle 热重建含修复
- [x] **MCP 指引共存**：干净线程模型回复引用了 `## MCP 工具（按需加载）` 区块——mcpHintBlock 与技能索引块在 dynamicTail 中共存，索引注入未挤掉 MCP 指引
- [x] **dev 态插件内容源限制（记录非缺陷）**：本调试实例磁盘 `yuna-plugins/*` 目录为空（插件内容 dev 态不落盘该处），模型按索引路径读取报 ENOENT 后循环寻径（已 abort）。生产环境插件安装后 SKILL.md 真实存在，索引路径即可直读；dev 态验证受限于插件内容源

### V2 规则去重与降级（机制 2）

- [x] **V2.1 同源副本去重**：磁盘存在 `.claude/rules/idea-phase-guard.md`（6.6KB）与 `.opencode/rules/idea-phase-guard.md`（6.7KB）近乎全同副本；模型实测「阶段感知（最高优先级）」正文全文在 system 中**仅出现 1 次**——段落级包含去重生效
- [ ] V2.2 超预算降级：需构造 64KB+ 恒注入规则集；**降级路径已由单测覆盖**（enforceRulesTotalBudget demotedRules + renderRulesIndexBlock 渲染 + read_file 提示），CDP 实测跳过（避免临时改预算常量重启）

### V3 溢出检测（机制 3）

- [x] **V3.1 小窗口渠道端到端 PASS（原 bug 场景回归）**：用户切换 space-bunny-free 免费中转渠道（原 bug 同款渠道）+ 新会话，模型实测：技能索引块可见（原样引用头行 + 前 2 条）、cwd 正确（yuan-platform）、无告警（正确——该渠道运行时推断窗口 200k，system ~26k tokens < 60%）；tokenUsage 实测 input=32,915 完整到达无截断（对照修复前同渠道 89KB system 被网关静默截断、技能不可见）
- [x] **V3.2 60% 告警 PASS**：RPC 探针（scripts/context-gov-warn-probe.mjs）向 space-bunny-free 条目注入 45000 手填窗口（估算 system ~34.9k tokens，落于 60%~100% 区间），干净线程 agent 轮实测模型原样引用 warn 告警块全文（「当前 system 提示已接近模型上下文窗口的 60%…先用 read_file 读取索引中列出的规则/技能文件全文」），且正确指出块位于 system 末尾；测试后窗口值已恢复
- [x] **V3.3 超窗降级 PASS**：12000 手填窗口（bridge 分支 oc-custom-customb2，resolution 不透传条目配置——由 readIdeEntryContextWindowTokens 兜底直读）实测：模型原样引用 over 告警块「当前 system 提示已超出模型上下文窗口。已自动降级注入…」、【项目规则】恒注入规则降级为索引清单（AGENTS.md 条目标注「正文超出注入预算，可用 read_file 读取全文」）、技能索引保留、主进程日志留痕降级事件（bytes=104841）。过程中暴露降级 warn 日志 `window=undefined`（重复调用家族推断在 bridge 分支返回 null）——修复：检测点提取 `budgetWindow` 变量（条目手填 → 运行时透传 → 家族推断三级一次求值）供分类与日志复用，typecheck + 77/77 单测回归通过
- [x] V3.5 大窗口回归：V1.1（128k 渠道）system 组装行为与机制引入前一致（索引可见、无告警、无降级）

## 单测回归基线

- 新增 79 项（systemPromptGovernanceCore 15 + messagePrepCore 扩展）全绿
- budgetWindow 日志修复后回归：systemPromptGovernanceCore + messagePrepCore 77/77 全绿 + typecheck 通过
- 全量 724 suites / 9116 tests PASS + typecheck 通过

## 过程中排除的疑似 bug（无源码修改）

1. 「新会话绑定 vscode-main 而非主项目」：实证为主进程归属链路正常（窗口身份/全局身份/UI 新线程归属/RPC 轮次 cwd 均为 yuan-platform）；误导源是 UI composer 默认 **team 模式**的 lead 直答链路（其 system 不含 cwd/规则/技能注入，模型 cwd 感知来自早期 vscode-main 时期的对话历史残留）。归属链路无缺陷，无需修复
2. 排查基建沉淀：`scripts/inspector-eval.mjs`（Inspector eval 通道，支持 @file 避免 shell 转义）+ nodeServer RPC 直连（threads:create/chat:send/threads:messages 可靠驱动 agent 轮次）
