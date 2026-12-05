# 第十一期 R7I/R8I 并行批次验收

## 范围

- 目标版本：19.4.0。
- 并行方式：从集成 HEAD 建 10 个 worktree，子代理 5+5 两波实现并提交，主控合并、门禁、文档。
- 本批 10 任务：hooks 失败策略、Agent 命令 Unicode、eval 空闲看门狗、MCP 工具自动批准、市场空态/安装阶段、read Markdown/图片、上下文 token 绝对档、设置分区顺序、设置字段辅助信息、read 警告行。
- 未做：OAuth/Devin Provider、真实 UI 实机验收。

## 分任务结果

| 任务 | 结果 | 任务 commit |
| --- | --- | --- |
| r7i-01 hooks 失败策略 | 默认 fail-open；可选 fail-safe；异常/超时阻断；按工具熔断与恢复窗口 | `3b1219b80` |
| r7i-02 Agent 命令 Unicode | 码点切片替换；位置/重叠/越界校验；CJK/emoji/组合字符安全 | `fc845135a` |
| r7i-03 eval 空闲看门狗 | 5min 默认空闲阈值、env/settings 覆盖、超时中止与槽位释放 | `6a9741592` |
| r8i-01 MCP 工具自动批准 | 工具列表、启用/自动批准开关、乐观更新/回滚、IDE/宿主持久化 | `fd3bee0fc` |
| r8i-02 市场空态/安装阶段 | 分层空态、确认/下载/注册/连接/完成阶段、失败回滚 | `c514fd810` |
| r8i-03 read Markdown/图片 | contentType 分流；Markdown 单元；图片媒体附件/尺寸；普通代码行号 | `0f22647e7` |
| r8i-04 上下文 token 绝对档 | 百分比与 270K/500K 绝对档先到者；环/底栏同源 | `8a6ece157` |
| r8i-05 设置分区顺序 | 显式导航/tab 顺序常量，渲染按常量排序 | `2bf2be950` |
| r8i-06 设置字段辅助信息 | lead、已改/默认徽标、风险 warning、env 覆盖 | `a66470c70` |
| r8i-07 read 警告行 | 路径纠正/首行超限/截断/续读/内核 notes，头尾渲染 | `809a15ded` |

## 合并与修正

- 合并提交：`953c6fe52`（设置顺序 + 字段辅助信息冲突）、`59ca55db3`（read 警告 + Markdown/图片分流冲突）。
- 合并后修正：`f644b274a`。
  - 修复 AgentResultCard 重复 `t` 声明与未用 import。
  - 修复 eval watchdog 测试变量被 TS 收窄为 `never`。
  - 放宽 `orderSettingsItems` id 泛型，保持排序语义并消除测试类型错误。
  - 调整 tool hook fail-safe 断言，保留异常原因校验。
- 最终代码 HEAD：`f644b274a`；文档提交随后。

## 验证

- `pnpm run typecheck`：通过。
- 定向 Jest：31 套件 / 298 用例全部通过。
- `pnpm run lint`：0 error、16 warning（均为既有 hooks 依赖类告警）。
- `pnpm run rules:check`：通过（注释脱敏、禁 localhost、禁 OMP 标识、依赖放置）。
- `pnpm run check:wiring`：通过。
- `pnpm run check:fast`：通过。
- `pnpm run build`：通过（renderer/main/daemon/preload 全部产物）。
- 测试仍存在既有 `act(...)`、antd `maskClosable` 弃用告警，不影响通过。

## 风险与后续

- fail-safe 为 opt-in，默认行为不变；熔断为进程内状态，重启复位。
- eval 活跃心跳主要来自工具调用，纯计算无中途输出不会重置空闲计时。
- MCP 工具自动批准复用 `autoApproveTools`，`disabledAutoApproveTools` 仅透传，未单独暴露第三开关。
- 市场安装阶段由真实可观测状态映射，后端暂无细粒度下载/注册事件。
- read 图片尺寸依赖结果真实字段；缺字段时仅显示文件名。Markdown 首次展开有懒加载解析。
- 上下文 token 绝对档暂为固定 270K/500K，未随模型窗口缩放；环与底栏分母语义不同。
- 设置字段 env 徽标目前对声明了 env 的字段常显；风险 warning 由真实生效值规则派生。
- read 截断警告在缺少 `kind` 且无 `resolvedPath` 时宁缺勿错。
- 仍需实机核对明暗主题、窄面板、多窗口、MCP 工具开关、市场安装阶段、read Markdown/图片、设置辅助信息。

## 结论

本批 10 任务全部合并，代码与文档门禁通过，可作为 19.4.0 的功能候选。剩余工作以实机 UI 验收、少量长尾候选和最终版本收口为主。
