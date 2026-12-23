// info 编码 CLI ACP 对话共享类型定义
// info 定义 ACP 会话绑定、状态机、事件规范化、权限与 spawn 契约等跨进程类型

import type { CodeCli } from './codeCli';

// info ACP 会话绑定：一个 yuna 会话线程 ↔ 一个 CLI ACP 会话（挂起唤醒后 gen 递增）
export interface CodeCliAcpBinding {
  // info yuna 会话线程 id
  threadId: string;
  // info 编码 CLI 标识
  cliId: CodeCli;
  // info ACP 会话 id（session/new 返回，持久化供恢复）
  acpSessionId: string | null;
  // info 用户期望模型（desired，供 reconcile 对账）
  model: string | null;
  // info 用户期望模式（desired，供 reconcile 对账）
  mode: string | null;
  // info 连接代次：挂起重建/崩溃重启后 +1，渲染层丢弃旧代次事件
  gen: number;
  // info 工作区目录（ACP cwd，锁定为当前工作区）
  cwd: string;
  // info YOLO 自动应答开关（T26：开启后权限请求自动选 allow 系选项；仅 preset.supportsYolo 时可开启）
  yoloAutoAnswer?: boolean;
}

// info ACP MCP 键值对（wire 形状为数组，避免对象键序/大小写差异）
export interface AcpMcpNameValue {
  // info 键名
  name: string;
  // info 键值
  value: string;
}

// info ACP MCP server 声明（随 session/new / session/load 下发；stdio 不带 type）
export type AcpMcpServer =
  | {
      // info server 名称
      name: string;
      // info 可执行命令
      command: string;
      // info 命令参数
      args: string[];
      // info 环境变量（wire 数组；schema 必填，空数组表示无）
      env: AcpMcpNameValue[];
    }
  | {
      // info server 名称
      name: string;
      // info 远程传输
      type: 'http' | 'sse';
      // info 服务地址
      url: string;
      // info 请求头（wire 数组；schema 必填，空数组表示无）
      headers: AcpMcpNameValue[];
    };

// info ACP 会话状态机：idle 未建连 / connecting 握手中 / active 已连接 / suspending 挂起执行中
// info dormant 已挂起（进程已杀 sid 保留）/ recovering 意外退出自动重启窗口 / error 失败态
export type AcpSessionState =
  | 'idle'
  | 'connecting'
  | 'active'
  | 'suspending'
  | 'dormant'
  | 'recovering'
  | 'error';

// info ACP 错误分类（驱动渲染层差异化引导）
export type AcpErrorKind =
  | 'not_installed'
  | 'auth_required'
  | 'timeout'
  | 'session_expired'
  | 'session_not_found'
  | 'resource_not_found'
  | 'invalid_request'
  | 'invalid_params'
  | 'protocol_parse_error'
  | 'method_not_found'
  | 'agent_internal'
  | 'concurrency_limit'
  | 'unknown';

// info CLI 上报的可用模型条目
export interface AcpModelInfo {
  // info 模型 id（CLI 语义原样）
  modelId: string;
  // info 展示名
  name: string;
}

// info CLI 上报的可用模式条目
export interface AcpModeInfo {
  // info 模式 id
  id: string;
  // info 展示名
  name: string;
  // info 当前连接是否可用
  available: boolean;
}

// info CLI 上报的动态配置项（session/new 返回，驱动会话头选择器；T29 实测回填 category/currentValue/description）
export interface AcpConfigOption {
  // info 配置项 id（model/mode/effort/fast/agent 等）
  id: string;
  // info 值类型：下拉 / 布尔开关 / 文本
  type: 'select' | 'boolean' | 'string';
  // info 展示名
  name: string;
  // info 配置分类（mode/model/thought_level/model_config 等，CLI 语义）
  category?: string;
  // info 展示说明
  description?: string;
  // info 当前值
  value?: unknown;
  // info 当前值（config_option_update 推送形状字段名）
  currentValue?: string;
  // info select 类型的候选列表
  options?: { value: string; name: string; description?: string }[];
}

// info CLI 上报的认证方式条目（initialize 返回）
export interface AcpAuthMethod {
  // info 认证方式 id（session/authenticate 回传）
  id: string;
  // info 展示名
  name: string;
  // info 说明文案
  description?: string;
  // info 后端扩展字段（如 type/vars，保留原样）
  [key: string]: unknown;
}

// info 会话初始化结果（session/new 应用后推给渲染层）
export interface AcpSessionInit {
  // info ACP 会话 id
  acpSessionId: string;
  // info 可用模型列表
  models: AcpModelInfo[];
  // info 当前模型 id
  currentModelId?: string;
  // info 可用模式列表
  modes: AcpModeInfo[];
  // info 当前模式 id
  currentModeId?: string;
  // info 动态配置项
  configOptions: AcpConfigOption[];
  // info 认证方式列表
  authMethods: AcpAuthMethod[];
}

// info 权限请求选项（CLI 语义原样透传）
export interface AcpPermissionOption {
  // info 选项 id（回传 CLI 用）
  optionId: string;
  // info 展示名
  name: string;
  // info 选项类别：允许一次/始终允许/拒绝一次/始终拒绝
  kind: 'allow_once' | 'allow_always' | 'reject_once' | 'reject_always';
}

// info 挂起中的权限请求（可恢复：切回会话从主进程拉取重建卡片）
export interface PendingPermission {
  // info 工具调用 id（去重键）
  toolCallId: string;
  // info 权限类型（CLI 语义）
  kind: string;
  // info 权限对象（如文件路径）
  subject?: string;
  // info 可选项列表
  options: AcpPermissionOption[];
  // info 创建时间（epoch ms，超时扫描依据）
  createdAt: number;
  // info 单调递增校验号：渲染层应答需携带，主进程不匹配则丢弃
  epoch: number;
}

// info elicitation 字段值（表单单项）
export type AcpElicitationValue = string | number | boolean | string[];

// info elicitation 字段（form 投影后）
export interface AcpElicitationField {
  // info 字段名（schema property 名）
  name: string;
  // info 展示标题
  title: string;
  // info 字段类型
  type: 'string' | 'number' | 'integer' | 'boolean' | 'array';
  // info 补充说明
  description?: string;
  // info 是否必填
  required: boolean;
  // info 默认值
  defaultValue?: AcpElicitationValue;
  // info 枚举候选
  options?: { value: string; title: string }[];
  // info 数组最多选择数
  maxItems?: number;
  // info 数组最少选择数
  minItems?: number;
  // info 是否为“其他”自由输入字段（`<name>__other`）
  other: boolean;
}

// info elicitation 表单（去重后）
export interface AcpElicitationForm {
  // info 已去重的提示文案
  message: string;
  // info 去重后的字段列表
  fields: AcpElicitationField[];
  // info 去重后的必填字段名
  required: string[];
  // info 去重后的 JSON Schema
  schema: Record<string, unknown>;
}

// info elicitation 响应动作
export type AcpElicitationAction = 'accept' | 'decline' | 'cancel';

// info elicitation 响应载荷
export interface AcpElicitationResponsePayload {
  // info 用户动作
  action: AcpElicitationAction;
  // info 接受时的字段值
  content?: Record<string, AcpElicitationValue>;
}

// info 等待用户填写的 elicitation（可恢复：切回会话从主进程拉取重建表单）
export interface PendingElicitation {
  // info 请求 id（JSON-RPC id）
  requestId: string;
  // info 表单投影
  form: AcpElicitationForm;
  // info 初始值（默认值，超时无变更判定依据）
  initialValues: Record<string, AcpElicitationValue>;
  // info 创建时间（epoch ms）
  createdAt: number;
  // info 超时截止时间（epoch ms）
  deadline: number;
}

// info usage 成本（CLI 上报的会话累计金额）
export interface AcpUsageCostInfo {
  // info 金额
  amount: number;
  // info 币种（ISO 4217）
  currency: string;
}

// info 会话用量上报（简形状 used/size 与富形状 token 分腿/累计成本兼容）
export interface AcpUsageReport {
  // info 上下文已用 token
  used?: number;
  // info 上下文窗口 token
  total?: number;
  // info 累计输入 token
  inputTokens?: number;
  // info 累计输出 token
  outputTokens?: number;
  // info 累计缓存读取 token
  cacheReadTokens?: number;
  // info 累计缓存写入 token
  cacheWriteTokens?: number;
  // info 累计总 token
  totalTokens?: number;
  // info 会话累计成本
  cost?: AcpUsageCostInfo;
}

// info 工具调用内容块：正文或 diff（文件编辑展示）
export type AcpToolCallContent =
  | { type: 'content'; text: string }
  | { type: 'diff'; path: string; oldText?: string; newText?: string };

// info CLI 上报的 plan 条目（渲染为独立 plan 卡，不写 yuna plan 模式状态）
export interface AcpPlanEntry {
  // info 条目内容
  content: string;
  // info 优先级
  priority: 'high' | 'medium' | 'low';
  // info 状态
  status: 'pending' | 'in_progress' | 'completed';
}

// info CLI 上报的可用命令定义（映射 composer slash 命令）
export interface AcpCommandDef {
  // info 命令名
  name: string;
  // info 说明
  description?: string;
}

// info 规范化 ACP 更新事件：sessionUpdate 折叠后的统一形态（ide-chat:event 推送 data 字段）
export type NormalizedAcpUpdate =
  | { kind: 'message_delta'; text: string }
  | { kind: 'thinking_delta'; text: string }
  | {
      kind: 'tool_call';
      toolCallId: string;
      title: string;
      // info 工具类别（read/edit/execute 等，ACP kind 字段重命名避免与事件 kind 冲突）
      toolKind: string;
      status: string;
      content?: AcpToolCallContent[];
      rawInput?: unknown;
      rawOutput?: unknown;
    }
  | {
      kind: 'tool_call_update';
      toolCallId: string;
      status?: string;
      content?: AcpToolCallContent[];
      rawOutput?: unknown;
    }
  | { kind: 'plan_update'; entries: AcpPlanEntry[] }
  | { kind: 'available_commands_update'; commands: AcpCommandDef[] }
  // info 配置项全量同步（T29 实测：config_option_update 推送，会话头选择器数据源）
  | { kind: 'config_options_sync'; options: AcpConfigOption[] }
  | {
      kind: 'config_sync';
      model?: string;
      mode?: string;
      usage?: AcpUsageReport;
      // info YOLO 开关态回推（T26：setConfig 变更后同步渲染层展示）
      yoloAutoAnswer?: boolean;
    }
  | { kind: 'terminal_output'; toolCallId: string; chunk: string }
  // info 未知变体透传（渲染层降级显示原始 JSON 卡，不吞真错误）
  | { kind: 'agent_specific'; raw: unknown };

// info 发送给 ACP 会话的 prompt 内容块（text + image base64；image 由主进程按路径读取后编码）
export type AcpPromptBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; mimeType: string; data: string };

// info CLI 子进程 spawn 规格（由 preset.acp + 模型网关地址 + 模型名合成）
export interface CliSpawnSpec {
  // info 可执行文件绝对路径（mise 解析的 CLI/adapter bin）
  command: string;
  // info 命令行参数（native 型含 acpArgs）
  args: string[];
  // info 环境变量注入（模型网关地址/凭据/模型名，键由 spawnEnvKeys 决定）
  env: Record<string, string>;
  // info 工作区目录
  cwd: string;
  // info env 组装模式：managed 托管安装（剥离 ambient MISE_* 后注入隔离目录，默认）/
  // info system 系统安装（保留用户 ambient MISE_* 与系统 PATH）
  envMode?: 'managed' | 'system';
}

// info 进程注册表条目（文件型持久化，崩溃重启后孤儿收割依据）
export interface ProcessRegistryEntry {
  // info 子进程 pid
  pid: number;
  // info 所属会话线程 id
  threadId: string;
  // info 编码 CLI 标识
  cliId: CodeCli;
  // info 注册时间（epoch ms，兼做 PID 重用粗校验）
  registeredAt: number;
}

// info ACP 生命周期事件（除更新流外的状态/错误/会话指派事件）
export type AcpLifecycleEvent =
  | { kind: 'state_change'; state: AcpSessionState; errorKind?: AcpErrorKind; message?: string }
  | { kind: 'session_assigned'; acpSessionId: string }
  | { kind: 'session_reassigned'; oldSessionId: string; newSessionId: string }
  // info /session delete 完成（渲染层清空本地消息并停留在懒后继线程）
  | { kind: 'session_deleted' }
  | { kind: 'permission_pending'; list: PendingPermission[] }
  // info elicitation 表单待填写（全量同步；空列表表示已全部关闭）
  | { kind: 'elicitation_pending'; list: PendingElicitation[] }
  // info elicitation 关闭（用户提交/超时/取消后收敛渲染层卡片）
  | { kind: 'elicitation_closed'; requestId: string }
  | { kind: 'queue_sync'; items: { id: string; text: string }[] }
  // info 回合终结（正文已落库；渲染层收敛等待态并从消息存储恢复历史）
  | { kind: 'turn_finished'; error?: string }
  // info 回合无响应：warning 仅提示，aborting 表示已进入 cancel→kill 自动中止
  | { kind: 'turn_stalled'; phase: 'warning' | 'aborting'; idleMs: number };

// info 主进程推送 ACP 事件的完整载荷（ide-chat:event 通道）
export interface AcpEventPayload {
  // info 会话线程 id
  threadId: string;
  // info 连接代次（渲染层与 binding.gen 比对过滤）
  gen: number;
  // info 会话内单调递增序号（渲染层丢弃 <= lastSeq）
  seq: number;
  // info 事件来源标识
  source: 'codecli-acp';
  // info 更新或生命周期事件二选一
  update?: NormalizedAcpUpdate;
  lifecycle?: AcpLifecycleEvent;
}
