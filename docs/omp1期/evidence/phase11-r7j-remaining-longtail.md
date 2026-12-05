# 第十一期 R7J 剩余长尾批次验收

## 范围

- 目标版本：19.4.0；OAuth/Devin 不做。
- 并行方式：从集成 HEAD 建 10 个 worktree，子代理 5+5 两波实现并提交，主控合并、门禁、文档。
- 本批聚焦 68 清单中剩余可搬运长尾：daemon 通知/端口、Goal 预算、市场来源、自动更新、目录大小写、LSP 多定义、协同密钥、统计类型、commit 字符串。

## 分任务结果

| 任务 | 结果 | 任务 commit |
| --- | --- | --- |
| r7j-01 daemon 通知限流 | 同目标同文本窗口合并计数；错误必达；窗口结算与释放 | `044dce41c` |
| r7j-02 daemon 端口预检 | 绑定探测区分 free/occupied/denied/unknown；占用快速失败且无残留 | `750cc934b` |
| r7j-03 Goal 预算进度 | token/cost/time 三维状态；接近/超限结构化阻断；缺字段不假算 | `222df79bf` |
| r7j-04 市场来源徽标 | npm/git/local/url 真实来源；缺省/未知不显示；窄布局独立行 | `c4d0c595e` |
| r7j-05 自动更新版本 | semver 升级才提示；同版/降级/非法安全跳过；预发布按标准排序 | `2cbdb41bc` |
| r7j-06 目录大小写冲突 | 插件平台感知；skills 扫描/安装冲突拒绝；Linux 保留大小写目录 | `3243e5b06` |
| r7j-07 LSP 多定义 | Location/LocationLink 多结果去重排序；单定义直跳，多定义选择器 | `0ef5b1d54` |
| r7j-08 协同 guest 密钥预载 | 预取去重/超时/取消/缓存；失败降级手动口令，不阻塞进房 | `a242c57b9` |
| r7j-09 统计 agentType | 已知类型归一；未知/空归 unknown 并保留 raw；聚合不污染 | `ec55f834b` |
| r7j-10 commit 字符串 | 码点安全切片/截断/路径/ref；空值与非法范围明确处理 | `5216a0e97` |

## 合并与修正

- 10 个分支全部 `--no-ff` 合并，无冲突。
- `3dfcc8b2b`：修复市场来源组件与纯逻辑文件仅大小写不同导致的 TS 文件冲突，重命名纯逻辑为 `marketSourceBadgeCore.ts`；市场徽标测试改用 title 断言。
- `9ae4cb396`：修正 CSS 注释中触发 comment-sanitize 的表述。
- 最终代码 HEAD：`9ae4cb396`；文档提交随后。

## 验证

- `pnpm run typecheck`：通过。
- 定向 Jest：28 套件 / 361 用例全部通过。
- `pnpm run lint`：0 error、16 warning（既有 hooks 依赖类告警）。
- `pnpm run rules:check`：通过。
- `pnpm run check:wiring`：通过。
- `pnpm run check:fast`：通过。
- `pnpm run build`：通过（renderer/main/daemon/preload/worker 全部产物）。
- 测试仍存在既有 `act(...)`、antd `maskClosable` 弃用告警，不影响通过。

## 风险与后续

- daemon 错误判定为文本启发式；限流器/熔断状态为进程内，重启复位。
- 端口预检存在 bind→close→spawn 的 TOCTOU；旧 daemon 分支未接入预检。
- Goal 的 cost/时间预算因缺真实字段映射为 off；渲染状态条仍用本地百分比。
- 市场来源当前后端主要下发 `npmLink`，git/local/URL 依赖显式字段；未知来源不显示。
- 自动更新预发布采用标准 semver，同号预发布不高于稳定版；稳定渠道是否完全屏蔽预发布仍需产品决定。
- 目录冲突在 macOS 默认按大小写不敏感处理；APFS 大小写敏感卷未逐卷探测。
- LSP 多定义优先 Monaco peek，自定义弹窗为兜底，未实机核对。
- guest 预载会短暂建立 relay guest 连接；失败降级不阻塞进房。
- 统计显式脏 `agentType` 改为 `unknown`，不再按 purpose 回落，属行为变更。
- commit diff 截断由 UTF-16 码元改为码点，超长 emoji diff 上限可能略增。
- 仍需实机验收 UI/交互与明暗主题。

## 结论

本批 10 个剩余长尾任务全部合并，代码门禁通过。工作重点转入实机 UI 验收、风险收口与版本交付。
