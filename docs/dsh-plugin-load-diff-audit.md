# dsh 插件加载逻辑差异审计（2026-12-12）

> 审计方式：官方 cordis@4.2.0 / cordis-plugin-loader / cordis-plugin-include / dsh-app-boot /
> dsh-tools / dsh-agent 源码逐行核对 × 宿主 `.worktrees/dsh-event-surface` 现状逐行核验。
> 本文件取代对话中早期子代理报告（该报告有 3 处失实，已在下文标注）。

## 一、子代理报告失实项（核验后剔除）

| 早期论断 | 核验证据 | 结论 |
|---|---|---|
| 「volatile 热更未实现，任何配置保存都重启插件」 | 宿主 `updatePluginConfig`（cordisRuntime.ts:646）走官方 `loader.update({config})`；官方 loader（cordis-plugin-loader/lib/index.js:761-763）本身实现 `volatileOnly → rawConfig 直写不重启`。宿主调用链完整落到官方逻辑。 | **已同步** ✅ |
| 「engines.dsh 版本门未实现」 | `pluginDshGate.ts:89-153`：闸门 1 = engines.dsh semver（includePrerelease + pkg@version 豁免），闸门 2 = @deepseek-ai/* peer 可解析性 | **已同步** ✅ |
| 「inject pending 无诊断」 | `cordisRuntime.ts:220-233 listMissingInjectedServices`（缺失键清单）+ `pluginDoctorRuntime.ts:60-119`（Doctor 报告含 missingServices/激活失败原因）+ `pluginCompatibilityCore.ts:68-89`（安装期拦截） | **已同步** ✅（诊断甚至比官方更完善） |

## 二、确认未同步的真实差异（按兼容性影响排序）

### 高危

1. **事件 scope 过滤缺失（scopeTarget + Context.filter）**
   - 官方：`tools/*`、`agent/*` 派发以 `scopeTarget(tools, exec.agent)` 为 thisArg，hook 按 `hook.global || filter(hook.ctx)` 过滤（cordis/lib/index.js:853-863；dsh-tools shared-B6s8-yfD.js:1392,1509,1614,1688）
   - 宿主：全仓 grep `scopeTarget|Context.filter` 零命中；根 Context 单例广播
   - 影响：agent-scoped 监听（`agent.ctx.on(...)`）收到全局事件；插件间事件串台。当前 bench 12 款插件实际用 agent 门面拿到的 `ctx.on` 是宿主 no-op 垫片（dshSessionCompat），等价于「收不到」而非「收错」——mnemon 的 per-agent 记忆门控、subagent 的 structured_output 捕获依赖此语义。

2. **agent/request-error 已声明未接线**
   - 官方：模型请求失败 → waterfall 认领 `{kind:'retry'}`（dsh-agent runtime-types.d.ts:279-287；mnemon L9561-9577 用它做 request-error 恢复）
   - 宿主：`emitCordisAgentRequestError`（cordisEventBus.ts:340）实现完整但全仓无调用点（grep 仅测试文件命中）
   - 影响小但修复成本低：ideChatService 失败路径（断流自愈判定前 L29111 / 回退链前 L29277）插一次 waterfall，插件认领即跳过宿主恢复链。

3. **官方 tool-* 工具行全族禁用**
   - 官方：dsh 插件预期 bash/fs/todo/subagent/web 等工具经 tool-* 行注册进 tools 注册表
   - 宿主：cordisBundleOverlay.ts:88-108 禁用 tool-bash/pwsh/jobs/fs/fs-search/goal/todo/web/subagent×3/workflow
   - 影响：官方 dsh 插件之间互相调用对方贡献的工具（如 mnemon guard 检查 `tools.get('run_code')`）时行为缺失；但 IDE 自有工具面替代了这些行，属**设计取舍**而非纯缺口——需要逐行评估哪些该恢复。

### 中危

4. **settings.register 三层语义垫片不完整**
   - 官方：schema default → composition base → 用户 section + `watch()` 订阅 + revision 防陈旧写（dsh-settings types/index.d.ts:20-134）
   - 宿主：cordisHostServiceMount.ts:728-787 垫片只落盘 JSON；无 watch 订阅
   - 影响：依赖 `settings.watch` 的官方插件收不到变更通知。

5. **bundle 子行 config 无独立热更**
   - 官方：Include journal → reconcile 差量 create/remove/update（cordis-plugin-include index.js:664-781）
   - 宿主：子行启停走 `setPluginBundleRowDisabled`（写回 patch 文件，pluginBundleRowToggle.ts:135-179 ✅），但子行 config 改动只能整插件重载；子行 config 也不进 pluginConfigStore 面板
   - 影响：dsh-marketplace 等多行插件改子行配置体验降级（功能可用、热更缺失）。

6. **`system-prompt/assemble` 未派发事件**
   - 官方：waterfall，插件按 agent 过滤改写组装结果（dsh-agent runtime-types.d.ts:273-286）
   - 宿主：宿主在**服务层**直接调 `service.assemble()`（cordisHostServiceMount.ts:958-979，ideChatService.ts:19433 消费）——插件经 `systemPrompt.section()` 注册的段落**生效**，但插件直接监听 `system-prompt/assemble` 事件的（mnemon L11691/13928/15229 用它做 per-agent 记忆视图引导）**收不到**。
   - 注意：这是「服务贡献面已通、事件面未通」的中间态。

### 低危（长尾）

7. **事件面覆盖率 ~21%**：`llm/stream`、`session/*`、`connection/request`、`workflow/*`、`hmr/*`、`schedule/*`、`agent/request`(配置选择 waterfall) 等未派发。bench 12 款核心插件未踩到，但新装深度集成插件可能静默失效。
8. **卸载写回 disabled:true**：官方 loader 在 fiber 意外结束时自动写回 patch 持久化（loader index.js:1049-1072）；宿主崩溃插件重启后可能反复崩（宿主有 Doctor 诊断兜底，但无自动持久化）。
9. **agentDefaultModel 中性默认**：deepseek/deepseek-chat 默认与 IDE 模型体系不一致（官方语义是宿主接线项，宿主有 agentDefaultModel 行但值偏中性）。
10. **双轨服务挂载**：宿主自研 tools/commands/skills + 官方 dsh-base 行双轨（官方单轨 boot）；已用 overlay 处理冲突，但服务 provide 顺序与官方 boot 存在语义漂移空间。

## 三、修复建议顺序

1. **#2 request-error 接线**（半天级：一处调用点 + 参数快照现成）
2. **#1 scope 过滤**（核心工程：宿主事件派发带 thisArg carrier + hook.filter 匹配 agent 门面；收益是 mnemon/subagent per-agent 语义真正生效）
3. **#6 system-prompt/assemble 事件化**（把服务层 assemble 改为经事件 waterfall 派发，插件监听器即可生效；与 #1 同框架）
4. **#4 settings.watch 补齐**（垫片加订阅通知）
5. **#5 子行 config 热更**（读 configEditor.edit 链路扩展到子行）
6. **#3 逐行评估 tool-\* 恢复**（需要产品决策：哪些官方工具面该回来）

## 四、验证锚点（修复后必验）

- bench 实机：mnemon 空闲复盘（依赖 agent-scoped pre-step）、subagent structured_output（依赖 tools/result agent-scoped）、goal-round driver（已清零项回归）
- 日志锚点：`[cordis] event ... listener failed` 应保持零增长；`session "..." is not live in this store` 是遗留项（见对话记录），scope 过滤落地后预期一并消失大半
