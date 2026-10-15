## ADDED Requirements

### Requirement: 连接生命周期管理

系统 SHALL 在用户于新会话选择满足条件链（mise 安装完成 → 模型供应商已启用 → 该 CLI ACP 开关打开）的编码 CLI 时，在主进程 spawn CLI/adapter 子进程并完成 ACP 握手，会话状态遵循七态状态机（idle/connecting/active/suspending/dormant/recovering/error）。

#### Scenario: 满足条件链启动会话
- **WHEN** 用户在无历史消息的会话中通过 Composer 二级选择器选择一满足条件链的编码 CLI
- **THEN** 主进程执行并发上限检查（默认 3，超限时对最久空闲且非回合中且无待确认权限的会话执行 LRU 挂起）
- **AND** 以 mise 解析的 bin 完成 spawn（adapter 型先校验精确版本 pin）并完成 initialize/session-new 握手
- **AND** 推送 session_assigned 事件携带 CLI 上报的 models/modes/configOptions

#### Scenario: 条件链不满足时入口禁用
- **WHEN** 某 CLI 未安装、供应商未启用或 ACP 开关关闭
- **THEN** 该 CLI 在选择器中禁用并展示对应引导文案（not_installed / provider_inactive / acp_off）

#### Scenario: 空闲挂起与唤醒
- **WHEN** 会话处于 active 且空闲超过 10 分钟、无进行中回合、无待确认权限
- **THEN** 系统杀进程树并进入 dormant（保留 acpSessionId 持久化）
- **WHEN** dormant 会话收到新消息或用户手动唤醒
- **THEN** 按 preset.resumeKind 重 spawn 并重放恢复握手，连接代次 gen+1，渲染层丢弃旧代次事件

#### Scenario: 会话删除与 IDE 退出收割
- **WHEN** 用户删除 ACP 会话或 IDE 退出
- **THEN** 进行中回合先 cancel（3s 未终结升级 kill），随后杀进程树、注销进程注册表并清除绑定

### Requirement: 回合终止与消息映射

系统 SHALL 以 `session/prompt` 请求的响应体（stopReason）作为回合唯一终止信号，stdout 单一有序 reader 保证 session/update 增量先于终止折叠；规范化事件 SHALL 映射到 yuna segment 模型渲染。

#### Scenario: 回合正常终止
- **WHEN** reader 认领到 pendingPrompts 中请求 id 的响应
- **THEN** 回合以 stopReason 终结，turnActive 复位，持久化消息按规范化 segment 序列 flush 落库，消息队列自动续发下一条

#### Scenario: 更新流渲染
- **WHEN** CLI 推送 message/thinking 增量、tool_call（含 diff）、plan、available_commands、config_sync 或 terminal 输出
- **THEN** 分别渲染为 markdown/thinking/tool_call/plan_todo/动态命令/会话头徽标/command 卡 segment；上下文用量展示于底栏（数据缺失时隐藏）

#### Scenario: 回合完成防御
- **WHEN** 回合终结后出现迟到大消息、1 秒内重复 finish、或 15 秒无活动（且无待确认权限）
- **THEN** 迟到消息不得复活已完成状态；重复 finish 去重；超时自动判定回合完成

#### Scenario: 回合中发送入队
- **WHEN** 用户在回合进行中发送消息
- **THEN** 消息进入该会话队列并在回合终结后自动发出；队列支持编辑/删除/清空；发送异常保留已产生输出

### Requirement: 权限交互

系统 SHALL 将 `session/request_permission` 以内联卡片形式呈现于消息流，支持四类选项应答、顺序排队、epoch 防误答、30 分钟超时自动拒绝与切回会话恢复；对支持 YOLO 的 CLI 提供会话级跳过开关。

#### Scenario: 权限请求排队应答
- **WHEN** CLI 发起权限请求（同 toolCallId 重复请求时旧请求自动取消）
- **THEN** 渲染层按到达顺序展示内联卡（allow_once/allow_always/reject_once/reject_always），会话列表显示"待确认"标记，权限到达不计入空闲时长

#### Scenario: 权限超时
- **WHEN** 权限请求超过 30 分钟未应答（60 秒周期扫描）
- **THEN** 自动以 reject_once 应答并通知渲染层移除卡片

#### Scenario: 切回会话恢复
- **WHEN** 用户切回存在挂起权限请求的会话
- **THEN** 从主进程 listPending 恢复卡片，epoch 不匹配的历史应答被丢弃

### Requirement: 会话恢复与配置自愈

系统 SHALL 按 preset.resumeKind 三分支（claudeCode meta / session/load / legacy）恢复挂起或重连后的会话；SessionNotFound MUST 结构化上抛并触发清 sid 重建，禁止静默吞错；期望与观测配置差异 SHALL 通过最小幂等操作集自愈。

#### Scenario: 恢复会话
- **WHEN** dormant/意外退出后的会话被唤醒
- **THEN** 按 resumeKind 分支执行恢复；meta 分支 CLI 可能分配新 sid 并持久化
- **WHEN** 恢复过程遇 SessionNotFound
- **THEN** 清除持久化 sid 并以新会话重建，同时推送"CLI 会话已失效，已重建"提示

#### Scenario: 配置 reconcile 与模型切换
- **WHEN** 唤醒/重连后或用户切换模型/模式
- **THEN** 生成最小幂等 reconcile 操作集（上限 8）执行；模型切换以三态（pending_next_turn → observed / command_ack）确认，不假装同步

### Requirement: 进程管理与安全

系统 SHALL 维护文件型进程注册表并在启动时收割孤儿 CLI 进程；Windows 下以进程树方式强杀；日志采集 SHALL 脱敏；子进程环境变量 MUST NOT 回传渲染层。

#### Scenario: 孤儿收割
- **WHEN** 应用启动时注册表存在残留条目
- **THEN** 逐条校验 pid 存活且命令行匹配该 CLI 后执行 `taskkill /PID x /T /F` 强杀整棵进程树并清空注册表

#### Scenario: 并发上限
- **WHEN** 启动或唤醒将导致存活进程数超过上限（默认 3）且无可挂起会话
- **THEN** 返回明确错误提示，不创建新进程

#### Scenario: 日志与凭据安全
- **WHEN** 采集 CLI 子进程 stdout/stderr 日志或连接错误摘要
- **THEN** api_key 类值强制掩码；spawn env 不回传渲染层；权限卡仅在绑定会话的窗口渲染
