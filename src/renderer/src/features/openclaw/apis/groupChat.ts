/**
 * 群聊 GroupChat API Hooks
 * 基于 useRequest / usePageRequest 封装的群聊相关请求 hooks
 * 自动触发的 hooks 不需要 manual
 * 手动触发的 hooks 使用 { manual: true }
 * 返回值就是 useRequest / usePageRequest 的原始返回值
 * 调用方通过 fetch({ data: params }) 传参
 */
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';
import { usePageRequest } from '../../../hooks/usePageRequest';
import type {
  CreateRoomParams,
  GroupRoom,
  RoomApiResponse,
  RoomListResponse,
  UpdateRoomParams,
} from '../pages/GroupChat/types/room';
import type {
  MemberListResult,
  MemberListParams,
  MemberActionResult,
  MemberAddParams,
  MemberRemoveParams,
  MemberChangeRoleParams,
  MemberSetAdminParams,
  MemberUpdateConfigParams,
  MemberStatusesResult,
  MemberStatusesParams,
  MemberMuteParams,
  MemberApiResponse,
} from '../pages/GroupChat/types/member';
import type {
  RoleApiResponse,
  RoleDefinition,
  CreateRoleParams,
  BatchCreateRoleParams,
  BatchCreateRoleData,
  UpdateRoleParams,
  DeleteRoleParams,
  RoleTemplate,
  AgentBinding,
  BindAgentParams,
  UnbindAgentParams,
  BindingListParams,
  UpdateBindingParams,
} from '../pages/GroupChat/types/role';
import type {
  RepoScanResponse,
  RepoScanParams,
} from '../pages/GroupChat/types/repoImport';
import type {
  Company,
  CompanyApiResponse,
  CompanyListParams,
  CompanyListResponse,
  CompanyDetailParams,
  CreateCompanyParams,
  UpdateCompanyParams,
  DeleteCompanyParams,
  CompanyTemplate,
} from '../pages/GroupChat/types/company';
import type {
  GroupMessage,
  MessageApiResponse,
  MessageHistoryParams,
  MessageHistoryResponse,
  MessageSearchParams,
  SendGroupMessageParams,
} from '../pages/GroupChat/types/message';
import type {
  Task,
  TaskApiResponse,
  TaskListParams,
  TaskListResponse,
  TaskDetailParams,
  PublishTaskParams,
  ConfirmDecompositionParams,
  CancelTaskParams,
  UpdateSubTaskStatusParams,
} from '../pages/GroupChat/types/task';
import type {
  ForceResponseRequest,
  ForceResponseResult,
  MentionEventsParams,
  MentionEventsResponse,
  MentionMarkReadParams,
  MentionMarkReadResult,
  MentionUnreadCountParams,
  MentionUnreadCountResult,
  MentionApiResponse,
} from '../pages/GroupChat/types/mention';
import type {
  OrchestrationApiResponse,
  OrchestrationStartRequest,
  OrchestrationStartResult,
  OrchestrationStatusResult,
  OrchestrationRetryRequest,
  OrchestrationSkipRequest,
  OrchestrationCancelRequest,
  OrchestrationManualTriggerRequest,
  ContextInjectionRequest,
  OrchestrationReplanRequest,
  OrchestrationReplanResult,
  OrchestrationRemoveNodeRequest,
  OrchestrationRemoveNodeResult,
  OrchestrationAddDependencyRequest,
  OrchestrationRemoveDependencyRequest,
  OrchestrationDependencyResult,
  OrchestrationContextBySlidingWindowRequest,
  OrchestrationContextBySlidingWindowResult,
  OrchestrationContextByTokenBudgetRequest,
  OrchestrationContextByTokenBudgetResult,
  OrchestrationContextBySummaryRequest,
  OrchestrationContextBySummaryResult,
  OrchestrationDelegateTaskRequest,
  OrchestrationDelegateTaskResult,
  OrchestrationHandoffRequest,
  OrchestrationHandoffResult,
  OrchestrationSnapshot,
} from '../pages/GroupChat/types/orchestration';
import type {
  StrategyApiResponse,
  StrategyListRequest,
  StrategyListResult,
  StrategyCurrentRequest,
  StrategyCurrentResult,
  StrategySwitchRequest,
  StrategySwitchResult,
  StrategyPreviewRequest,
  StrategyPreviewResult,
  StrategyHistoryRequest,
  StrategyHistoryResult,
} from '../pages/GroupChat/types/strategy';
import type {
  SummaryApiResponse,
  SummaryTriggerRequest,
  SummaryTriggerResult,
  ArchitectStartRequest,
  PmStartRequest,
  AcceptanceRequest,
  AcceptanceResult,
  RevisionRequest,
  RevisionResult,
  SummaryStatusResult,
  WorkflowRecord,
} from '../pages/GroupChat/types/summary';

/* ====== 房间相关类型 ====== */

/* 房间列表查询额外参数 */
interface RoomListExtraParams {
  /* 搜索关键词 */
  keyword?: string;
  /* 状态过滤 */
  status?: string;
}

/* 房间详情查询参数 */
interface RoomDetailParams {
  /* 房间ID */
  roomId: string;
}

/* 房间暂停参数 */
interface RoomPauseParams {
  /* 房间ID */
  roomId: string;
  /* 暂停原因 */
  reason?: string;
}

/* 房间暂停响应数据 */
interface RoomPauseResponseData {
  /* 房间ID */
  roomId: string;
  /* 暂停后状态 */
  status: string;
  /* 暂停时间 */
  pausedAt: number;
  /* 暂停前状态 */
  previousStatus: string;
}

/* 房间恢复参数 */
interface RoomResumeParams {
  /* 房间ID */
  roomId: string;
}

/* 房间恢复响应数据 */
interface RoomResumeResponseData {
  /* 房间ID */
  roomId: string;
  /* 恢复后状态 */
  status: string;
  /* 恢复时间 */
  resumedAt: number;
  /* 暂停持续时长(ms) */
  pausedDuration: number;
}

/* 房间删除参数 */
interface RoomDeleteParams {
  /* 房间ID */
  roomId: string;
}

/* 房间更新响应数据 */
interface RoomUpdateResponseData {
  /* 更新的房间ID */
  roomId: string;
}

/* 房间列表请求体类型 */
interface RoomListRequestBody {
  /* 页码 */
  page: number;
  /* 每页数量 */
  pageSize: number;
  /* 搜索关键词 */
  keyword: string | null;
  /* 状态过滤 */
  status: string | null;
}

/* ====== 消息相关类型 ====== */

/* 发送消息响应数据 */
interface SendMessageResponseData {
  /* 用户消息 */
  userMessage: GroupMessage | null;
  /* Agent占位消息ID列表 */
  agentMessageIds: string[];
  /* Agent绑定信息列表 */
  agentBindings: Array<{
    /* Agent ID */
    agentId: string;
    /* Agent名称 */
    agentName: string | null;
    /* 角色ID */
    roleId: string;
    /* 是否为协调者 */
    isCoordinator: boolean;
  }>;
}

/* ====== 公司相关类型 ====== */

/* 公司环境初始化请求参数 */
interface CompanyInitEnvironmentParams {
  /* 公司ID */
  companyId: string;
  /* 房间ID */
  roomId: string;
}

/* 公司环境初始化响应数据 */
interface CompanyInitEnvironmentResult {
  /* 环境是否有效 */
  isValid: boolean;
  /* 已初始化的Agent列表 */
  initializedAgents: Array<{
    /* Agent ID */
    agentId: string;
    /* 会话Key */
    sessionKey: string;
    /* 是否已写入SOUL.md */
    soulMdWritten: boolean;
  }>;
  /* 配置校验错误列表 */
  validationErrors: string[];
}

/* ====== 提及相关类型别名 ====== */

/* 提及API响应泛型 */
type MentionApiRes<T> = MentionApiResponse<T>;

/* ====== 编排相关类型别名 ====== */

/* 编排API响应泛型 */
type OrchApiRes<T> = OrchestrationApiResponse<T>;

/* 编排快照保存参数 */
interface OrchestrationSnapshotSaveParams {
  /* 编排快照 */
  snapshot: OrchestrationSnapshot;
}

/* 编排快照最新查询参数 */
interface OrchestrationSnapshotLatestParams {
  /* 任务ID */
  taskId: string;
  /* 房间ID */
  roomId?: string;
}

/* 编排快照列表查询参数 */
interface OrchestrationSnapshotListParams {
  /* 房间ID */
  roomId: string;
  /* 页码 */
  page?: number;
  /* 每页数量 */
  pageSize?: number;
}

/* 编排快照列表结果 */
interface OrchestrationSnapshotListResult {
  /* 快照列表 */
  list: OrchestrationSnapshot[];
  /* 总数 */
  total: number;
  /* 页码 */
  page: number | string;
  /* 每页数量 */
  pageSize: number | string;
}

/* 编排快照恢复结果 */
interface OrchestrationSnapshotRestoreResult {
  /* 编排快照 */
  snapshot: OrchestrationSnapshot;
  /* 编排执行记录 */
  execution: OrchestrationSnapshot['execution'];
  /* DAG图快照 */
  dag: OrchestrationSnapshot['dag'];
  /* 等待执行队列 */
  pendingQueue: string[];
  /* 正在运行子任务 */
  runningSubTasks: string[];
  /* 待处理错误 */
  pendingErrors: OrchestrationSnapshot['pendingErrors'];
  /* 可恢复节点ID */
  resumeFromNodeId: string | null;
  /* 是否只读恢复 */
  readonly: boolean;
}

/* ====== 策略相关类型别名 ====== */

/* 策略API响应泛型 */
type StratApiRes<T> = StrategyApiResponse<T>;

/* ====== 汇总相关类型别名 ====== */

/* 汇总API响应泛型 */
type SummaryApiRes<T> = SummaryApiResponse<T>;

/* 工作流归档参数 */
interface WorkflowRecordArchiveParams {
  /* 工作流归档记录 */
  record: WorkflowRecord;
}

/* 工作流归档列表查询参数 */
interface WorkflowRecordListParams {
  /* 房间ID */
  roomId: string;
  /* 页码 */
  page?: number;
  /* 每页数量 */
  pageSize?: number;
}

/* 工作流归档最新查询参数 */
interface WorkflowRecordLatestParams {
  /* 任务ID */
  taskId: string;
}

/* 工作流归档列表结果 */
interface WorkflowRecordListResult {
  /* 工作流归档记录列表 */
  list: WorkflowRecord[];
  /* 总数 */
  total: number;
  /* 页码 */
  page: number | string;
  /* 每页数量 */
  pageSize: number | string;
}

/* 导出内部定义的类型供外部使用 */
export type {
  RoomListExtraParams,
  RoomDetailParams,
  RoomPauseParams,
  RoomResumeParams,
  RoomDeleteParams,
  RoomListRequestBody,
  MemberApiResponse,
  SendMessageResponseData,
  CompanyInitEnvironmentParams,
  CompanyInitEnvironmentResult,
  OrchestrationSnapshotSaveParams,
  OrchestrationSnapshotLatestParams,
  OrchestrationSnapshotListParams,
  OrchestrationSnapshotListResult,
  OrchestrationSnapshotRestoreResult,
  WorkflowRecordArchiveParams,
  WorkflowRecordListParams,
  WorkflowRecordLatestParams,
  WorkflowRecordListResult,
};

/* ====== 房间 API Hooks ====== */

/**
 * 房间列表 API Hook（分页，自动触发）
 * 返回 usePageRequest 原始返回值
 * 调用方通过 fetch({ data: { page, pageSize, keyword, status } }) 传参
 */
export const useRoomList = () =>
  usePageRequest<RoomApiResponse<RoomListResponse>, RoomListRequestBody>({
    url: NodeIPCServerUrl.OpenClawGroupChatRoomList,
    method: 'POST',
  });

/**
 * 创建房间 API Hook（手动触发）
 * 通过 fetch({ data: CreateRoomParams }) 传入创建参数
 */
export const useRoomCreate = () =>
  useRequest<RoomApiResponse<GroupRoom>, CreateRoomParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatRoomCreate,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 房间详情 API Hook（手动触发）
 * 通过 fetch({ data: { roomId } }) 加载指定房间详情
 */
export const useRoomDetail = () =>
  useRequest<RoomApiResponse<GroupRoom>, RoomDetailParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatRoomDetail,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 更新房间 API Hook（手动触发）
 * 通过 fetch({ data: UpdateRoomParams }) 传入更新参数
 */
export const useRoomUpdate = () =>
  useRequest<RoomApiResponse<RoomUpdateResponseData>, UpdateRoomParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatRoomUpdate,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 暂停房间 API Hook（手动触发）
 * 通过 fetch({ data: { roomId, reason } }) 暂停指定房间
 */
export const useRoomPause = () =>
  useRequest<RoomApiResponse<RoomPauseResponseData>, RoomPauseParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatRoomPause,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 恢复房间 API Hook（手动触发）
 * 通过 fetch({ data: { roomId } }) 恢复指定房间
 */
export const useRoomResume = () =>
  useRequest<RoomApiResponse<RoomResumeResponseData>, RoomResumeParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatRoomResume,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 删除房间 API Hook（手动触发）
 * 通过 fetch({ data: { roomId } }) 删除指定房间
 */
export const useRoomDelete = () =>
  useRequest<RoomApiResponse<null>, RoomDeleteParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatRoomDelete,
      method: 'POST',
    },
    { manual: true },
  );

/* ====== 成员 API Hooks ====== */

/**
 * 成员列表 API Hook（手动触发）
 * 通过 fetch({ data: { roomId } }) 加载指定房间成员列表
 */
export const useMemberList = () =>
  useRequest<MemberApiResponse<MemberListResult>, MemberListParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatMemberList,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 添加成员 API Hook（手动触发）
 * 通过 fetch({ data: MemberAddParams }) 添加成员到房间
 */
export const useMemberAdd = () =>
  useRequest<MemberApiResponse<MemberActionResult>, MemberAddParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatMemberAdd,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 移除成员 API Hook（手动触发）
 * 通过 fetch({ data: { roomId, roleId } }) 移除成员
 */
export const useMemberRemove = () =>
  useRequest<MemberApiResponse<MemberActionResult>, MemberRemoveParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatMemberRemove,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 变更角色 API Hook（手动触发）
 * 通过 fetch({ data: MemberChangeRoleParams }) 变更成员角色类型
 */
export const useMemberChangeRole = () =>
  useRequest<MemberApiResponse<MemberActionResult>, MemberChangeRoleParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatMemberChangeRole,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 设置管理员 API Hook（手动触发）
 * 通过 fetch({ data: MemberSetAdminParams }) 设置成员管理员权限
 */
export const useMemberSetAdmin = () =>
  useRequest<MemberApiResponse<MemberActionResult>, MemberSetAdminParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatMemberSetAdmin,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 更新成员配置 API Hook（手动触发）
 * 通过 fetch({ data: MemberUpdateConfigParams }) 更新成员能力标签和职责描述
 */
export const useMemberUpdateConfig = () =>
  useRequest<MemberApiResponse<MemberActionResult>, MemberUpdateConfigParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatMemberUpdateConfig,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 成员状态列表 API Hook（手动触发）
 * 通过 fetch({ data: { roomId } }) 获取成员状态列表
 */
export const useMemberStatuses = () =>
  useRequest<MemberApiResponse<MemberStatusesResult>, MemberStatusesParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatMemberStatuses,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 禁言/解除禁言 API Hook（手动触发）
 * 通过 fetch({ data: { roomId, roleId, isMuted } }) 操作成员禁言状态
 */
export const useMemberMute = () =>
  useRequest<MemberApiResponse<MemberActionResult>, MemberMuteParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatMemberMute,
      method: 'POST',
    },
    { manual: true },
  );

/* ====== 角色与Agent绑定 API Hooks ====== */

/**
 * 查询角色列表 API Hook（手动触发）
 * 通过 fetch({ data: null }) 加载角色列表
 */
export const useRoleList = () =>
  useRequest<RoleApiResponse<RoleDefinition[]>, null>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatRoleList,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 创建角色 API Hook（手动触发）
 * 通过 fetch({ data: CreateRoleParams }) 创建角色
 */
export const useRoleCreate = () =>
  useRequest<RoleApiResponse<RoleDefinition>, CreateRoleParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatRoleCreate,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 批量创建角色 API Hook（手动触发，仓库导入专用）
 * 通过 fetch({ data: BatchCreateRoleParams }) 批量创建角色
 * 一次请求完成所有角色创建，减少IPC通信开销
 */
export const useRoleBatchCreate = () =>
  useRequest<RoleApiResponse<BatchCreateRoleData>, BatchCreateRoleParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatRoleBatchCreate,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 更新角色 API Hook（手动触发）
 * 通过 fetch({ data: UpdateRoleParams }) 更新角色
 */
export const useRoleUpdate = () =>
  useRequest<RoleApiResponse<boolean>, UpdateRoleParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatRoleUpdate,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 删除角色 API Hook（手动触发）
 * 通过 fetch({ data: { id } }) 删除角色
 */
export const useRoleDelete = () =>
  useRequest<RoleApiResponse<boolean>, DeleteRoleParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatRoleDelete,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 查询角色模板列表 API Hook（手动触发）
 * 通过 fetch({ data: null }) 加载角色模板
 */
export const useRoleTemplateList = () =>
  useRequest<RoleApiResponse<RoleTemplate[]>, null>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatRoleTemplateList,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 绑定Agent API Hook（手动触发）
 * 通过 fetch({ data: BindAgentParams }) 绑定Agent到房间角色
 */
export const useAgentBind = () =>
  useRequest<RoleApiResponse<AgentBinding>, BindAgentParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatAgentBind,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 解绑Agent API Hook（手动触发）
 * 通过 fetch({ data: { bindingId, roomId } }) 解绑Agent
 */
export const useAgentUnbind = () =>
  useRequest<RoleApiResponse<boolean>, UnbindAgentParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatAgentUnbind,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 查询房间绑定列表 API Hook（手动触发）
 * 通过 fetch({ data: { roomId } }) 加载房间绑定列表
 */
export const useBindingList = () =>
  useRequest<RoleApiResponse<AgentBinding[]>, BindingListParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatAgentBindingList,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 更新绑定配置 API Hook（手动触发）
 * 通过 fetch({ data: UpdateBindingParams }) 更新绑定配置
 */
export const useBindingUpdate = () =>
  useRequest<RoleApiResponse<boolean>, UpdateBindingParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatAgentBindingUpdate,
      method: 'POST',
    },
    { manual: true },
  );

/* ====== 公司 API Hooks ====== */

/**
 * 创建公司 API Hook（手动触发）
 * 通过 fetch({ data: CreateCompanyParams }) 创建公司
 */
export const useCompanyCreate = () =>
  useRequest<CompanyApiResponse<Company>, CreateCompanyParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatCompanyCreate,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 查询公司列表 API Hook（手动触发）
 * 通过 fetch({ data: CompanyListParams }) 加载公司列表
 */
export const useCompanyList = () =>
  useRequest<CompanyApiResponse<CompanyListResponse>, CompanyListParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatCompanyList,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 查询公司详情 API Hook（手动触发）
 * 通过 fetch({ data: CompanyDetailParams }) 加载公司详情
 */
export const useCompanyDetail = () =>
  useRequest<CompanyApiResponse<Company>, CompanyDetailParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatCompanyDetail,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 更新公司 API Hook（手动触发）
 * 通过 fetch({ data: UpdateCompanyParams }) 更新公司
 */
export const useCompanyUpdate = () =>
  useRequest<CompanyApiResponse<boolean>, UpdateCompanyParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatCompanyUpdate,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 删除公司 API Hook（手动触发）
 * 通过 fetch({ data: DeleteCompanyParams }) 删除公司
 */
export const useCompanyDelete = () =>
  useRequest<CompanyApiResponse<boolean>, DeleteCompanyParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatCompanyDelete,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 查询公司模板列表 API Hook（手动触发）
 * 通过 fetch({ data: null }) 加载公司模板
 */
export const useCompanyTemplates = () =>
  useRequest<CompanyApiResponse<CompanyTemplate[]>, null>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatCompanyTemplateList,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 公司环境初始化 API Hook（手动触发）
 * 通过 fetch({ data: { companyId, roomId } }) 初始化公司环境
 */
export const useCompanyInitEnvironment = () =>
  useRequest<
    CompanyApiResponse<CompanyInitEnvironmentResult>,
    CompanyInitEnvironmentParams
  >(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatCompanyInitEnvironment,
      method: 'POST',
    },
    { manual: true },
  );

/* ====== 消息 API Hooks ====== */

/**
 * 发送群聊消息 API Hook（手动触发）
 * 通过 fetch({ data: SendGroupMessageParams }) 发送消息
 */
export const useGroupMessageSend = () =>
  useRequest<
    MessageApiResponse<SendMessageResponseData>,
    SendGroupMessageParams
  >(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatMessageSend,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 查询消息历史 API Hook（手动触发）
 * 通过 fetch({ data: MessageHistoryParams }) 加载消息历史
 */
export const useGroupMessageHistory = () =>
  useRequest<MessageApiResponse<MessageHistoryResponse>, MessageHistoryParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatMessageHistory,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 搜索消息 API Hook（手动触发）
 * 通过 fetch({ data: MessageSearchParams }) 搜索消息
 */
export const useGroupMessageSearch = () =>
  useRequest<MessageApiResponse<GroupMessage[]>, MessageSearchParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatMessageSearch,
      method: 'POST',
    },
    { manual: true },
  );

/* ====== 任务 API Hooks ====== */

/**
 * 发布任务 API Hook（手动触发）
 * 通过 fetch({ data: PublishTaskParams }) 发布任务
 */
export const useTaskPublish = () =>
  useRequest<TaskApiResponse<Task>, PublishTaskParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatTaskPublish,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 查询任务列表 API Hook（手动触发）
 * 通过 fetch({ data: TaskListParams }) 加载任务列表
 */
export const useTaskList = () =>
  useRequest<TaskApiResponse<TaskListResponse>, TaskListParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatTaskList,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 查询任务详情 API Hook（手动触发）
 * 通过 fetch({ data: TaskDetailParams }) 加载任务详情
 */
export const useTaskDetail = () =>
  useRequest<TaskApiResponse<Task>, TaskDetailParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatTaskDetail,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 确认拆解 API Hook（手动触发）
 * 通过 fetch({ data: ConfirmDecompositionParams }) 确认任务拆解
 */
export const useTaskConfirmDecomposition = () =>
  useRequest<TaskApiResponse<boolean>, ConfirmDecompositionParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatTaskConfirmDecomposition,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 取消任务 API Hook（手动触发）
 * 通过 fetch({ data: CancelTaskParams }) 取消任务
 */
export const useTaskCancel = () =>
  useRequest<TaskApiResponse<boolean>, CancelTaskParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatTaskCancel,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 更新子任务状态 API Hook（手动触发）
 * 通过 fetch({ data: UpdateSubTaskStatusParams }) 更新子任务状态
 */
export const useSubTaskUpdateStatus = () =>
  useRequest<TaskApiResponse<boolean>, UpdateSubTaskStatusParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatSubTaskUpdateStatus,
      method: 'POST',
    },
    { manual: true },
  );

/* ====== @提及 API Hooks ====== */

/**
 * 触发强制响应 API Hook（手动触发）
 * 通过 fetch({ data: ForceResponseRequest }) 触发强制响应
 */
export const useMentionForceResponse = () =>
  useRequest<MentionApiRes<ForceResponseResult>, ForceResponseRequest>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatMentionForceResponse,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 获取提及事件列表 API Hook（手动触发）
 * 通过 fetch({ data: MentionEventsParams }) 加载提及事件
 */
export const useMentionEvents = () =>
  useRequest<MentionApiRes<MentionEventsResponse>, MentionEventsParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatMentionEvents,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 标记提及已读 API Hook（手动触发）
 * 通过 fetch({ data: MentionMarkReadParams }) 标记已读
 */
export const useMentionMarkRead = () =>
  useRequest<MentionApiRes<MentionMarkReadResult>, MentionMarkReadParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatMentionMarkRead,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 获取未读提及计数 API Hook（手动触发）
 * 通过 fetch({ data: MentionUnreadCountParams }) 刷新未读计数
 */
export const useMentionUnreadCount = () =>
  useRequest<MentionApiRes<MentionUnreadCountResult>, MentionUnreadCountParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatMentionUnreadCount,
      method: 'POST',
    },
    { manual: true },
  );

/* ====== 编排 API Hooks ====== */

/**
 * 启动编排执行 API Hook（手动触发）
 * 通过 fetch({ data: OrchestrationStartRequest }) 启动编排
 */
export const useOrchestrationStart = () =>
  useRequest<OrchApiRes<OrchestrationStartResult>, OrchestrationStartRequest>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatOrchestrationStart,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 获取编排状态 API Hook（手动触发）
 * 通过 fetch({ data: { taskId } }) 刷新编排状态
 */
export const useOrchestrationStatus = () =>
  useRequest<OrchApiRes<OrchestrationStatusResult>, { taskId: string }>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatOrchestrationStatus,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 重试子任务 API Hook（手动触发）
 * 通过 fetch({ data: OrchestrationRetryRequest }) 重试子任务
 */
export const useOrchestrationRetry = () =>
  useRequest<OrchApiRes<{ success: boolean }>, OrchestrationRetryRequest>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatOrchestrationRetry,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 跳过子任务 API Hook（手动触发）
 * 通过 fetch({ data: OrchestrationSkipRequest }) 跳过子任务
 */
export const useOrchestrationSkip = () =>
  useRequest<OrchApiRes<{ success: boolean }>, OrchestrationSkipRequest>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatOrchestrationSkip,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 取消编排 API Hook（手动触发）
 * 通过 fetch({ data: OrchestrationCancelRequest }) 取消编排
 */
export const useOrchestrationCancel = () =>
  useRequest<
    OrchApiRes<{ success: boolean; cancelledSubTaskIds: string[] }>,
    OrchestrationCancelRequest
  >(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatOrchestrationCancel,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 手动触发子任务 API Hook（手动触发）
 * 通过 fetch({ data: OrchestrationManualTriggerRequest }) 手动触发子任务
 */
export const useOrchestrationManualTrigger = () =>
  useRequest<
    OrchApiRes<{ success: boolean }>,
    OrchestrationManualTriggerRequest
  >(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatOrchestrationManualTrigger,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 上下文注入 API Hook（手动触发）
 * 通过 fetch({ data: ContextInjectionRequest }) 注入上下文
 */
export const useContextInjection = () =>
  useRequest<
    OrchApiRes<{ success: boolean; usedTokens: number }>,
    ContextInjectionRequest
  >(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatOrchestrationInjectContext,
      method: 'POST',
    },
    { manual: true },
  );

/* ====== 动态重编排 API Hooks ====== */

/**
 * 动态重编排 API Hook（手动触发）
 * 通过 fetch({ data: OrchestrationReplanRequest }) 执行重编排
 */
export const useOrchestrationReplan = () =>
  useRequest<OrchApiRes<OrchestrationReplanResult>, OrchestrationReplanRequest>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatOrchestrationReplan,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 移除失败节点 API Hook（手动触发）
 * 通过 fetch({ data: OrchestrationRemoveNodeRequest }) 移除节点
 */
export const useOrchestrationRemoveNode = () =>
  useRequest<
    OrchApiRes<OrchestrationRemoveNodeResult>,
    OrchestrationRemoveNodeRequest
  >(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatOrchestrationRemoveNode,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 添加依赖关系 API Hook（手动触发）
 * 通过 fetch({ data: OrchestrationAddDependencyRequest }) 添加依赖
 */
export const useOrchestrationAddDependency = () =>
  useRequest<
    OrchApiRes<OrchestrationDependencyResult>,
    OrchestrationAddDependencyRequest
  >(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatOrchestrationAddDependency,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 移除依赖关系 API Hook（手动触发）
 * 通过 fetch({ data: OrchestrationRemoveDependencyRequest }) 移除依赖
 */
export const useOrchestrationRemoveDependency = () =>
  useRequest<
    OrchApiRes<OrchestrationDependencyResult>,
    OrchestrationRemoveDependencyRequest
  >(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatOrchestrationRemoveDependency,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 滑动窗口上下文选择 API Hook（手动触发）
 * 通过 fetch({ data: OrchestrationContextBySlidingWindowRequest }) 选择上下文
 */
export const useOrchestrationContextBySlidingWindow = () =>
  useRequest<
    OrchApiRes<OrchestrationContextBySlidingWindowResult>,
    OrchestrationContextBySlidingWindowRequest
  >(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatOrchestrationContextBySlidingWindow,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * Token预算上下文选择 API Hook（手动触发）
 * 通过 fetch({ data: OrchestrationContextByTokenBudgetRequest }) 选择上下文
 */
export const useOrchestrationContextByTokenBudget = () =>
  useRequest<
    OrchApiRes<OrchestrationContextByTokenBudgetResult>,
    OrchestrationContextByTokenBudgetRequest
  >(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatOrchestrationContextByTokenBudget,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 摘要模式上下文选择 API Hook（手动触发）
 * 通过 fetch({ data: OrchestrationContextBySummaryRequest }) 选择上下文
 */
export const useOrchestrationContextBySummary = () =>
  useRequest<
    OrchApiRes<OrchestrationContextBySummaryResult>,
    OrchestrationContextBySummaryRequest
  >(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatOrchestrationContextBySummary,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * Agent间委托子任务 API Hook（手动触发）
 * 通过 fetch({ data: OrchestrationDelegateTaskRequest }) 委托子任务
 */
export const useOrchestrationDelegateTask = () =>
  useRequest<
    OrchApiRes<OrchestrationDelegateTaskResult>,
    OrchestrationDelegateTaskRequest
  >(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatOrchestrationDelegateTask,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * Agent间切换 API Hook（手动触发）
 * 通过 fetch({ data: OrchestrationHandoffRequest }) 执行Agent切换
 */
export const useOrchestrationHandoff = () =>
  useRequest<
    OrchApiRes<OrchestrationHandoffResult>,
    OrchestrationHandoffRequest
  >(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatOrchestrationHandoff,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 保存编排快照 API Hook（手动触发）
 * 通过 fetch({ data: { snapshot } }) 持久化当前快照
 */
export const useOrchestrationSnapshotSave = () =>
  useRequest<
    OrchApiRes<OrchestrationSnapshot>,
    OrchestrationSnapshotSaveParams
  >(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatOrchestrationSnapshotSave,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 获取任务最新编排快照 API Hook（手动触发）
 * 通过 fetch({ data: { taskId } }) 获取最新快照
 */
export const useOrchestrationSnapshotLatest = () =>
  useRequest<
    OrchApiRes<OrchestrationSnapshot | null>,
    OrchestrationSnapshotLatestParams
  >(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatOrchestrationSnapshotLatest,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 获取房间编排快照列表 API Hook（手动触发）
 * 通过 fetch({ data: { roomId, page, pageSize } }) 获取快照列表
 */
export const useOrchestrationSnapshotList = () =>
  useRequest<
    OrchApiRes<OrchestrationSnapshotListResult>,
    OrchestrationSnapshotListParams
  >(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatOrchestrationSnapshotList,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 恢复任务最新编排快照 API Hook（手动触发）
 * 通过 fetch({ data: { taskId } }) 获取可恢复状态
 */
export const useOrchestrationSnapshotRestore = () =>
  useRequest<
    OrchApiRes<OrchestrationSnapshotRestoreResult | null>,
    OrchestrationSnapshotLatestParams
  >(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatOrchestrationSnapshotRestore,
      method: 'POST',
    },
    { manual: true },
  );

/* ====== 策略 API Hooks ====== */

/**
 * 获取策略列表 API Hook（手动触发）
 * 通过 fetch({ data: { roomId } }) 加载策略列表
 */
export const useStrategyList = () =>
  useRequest<StratApiRes<StrategyListResult>, StrategyListRequest>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatStrategyList,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 获取当前策略 API Hook（手动触发）
 * 通过 fetch({ data: { roomId } }) 刷新当前策略
 */
export const useStrategyCurrent = () =>
  useRequest<StratApiRes<StrategyCurrentResult>, StrategyCurrentRequest>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatStrategyCurrent,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 切换策略 API Hook（手动触发）
 * 通过 fetch({ data: StrategySwitchRequest }) 确认切换策略
 */
export const useStrategySwitch = () =>
  useRequest<StratApiRes<StrategySwitchResult>, StrategySwitchRequest>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatStrategySwitch,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 预览策略切换 API Hook（手动触发）
 * 通过 fetch({ data: StrategyPreviewRequest }) 预览切换影响
 */
export const useStrategyPreview = () =>
  useRequest<StratApiRes<StrategyPreviewResult>, StrategyPreviewRequest>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatStrategyPreview,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 获取策略变更历史 API Hook（手动触发）
 * 通过 fetch({ data: StrategyHistoryRequest }) 加载变更历史
 */
export const useStrategyHistory = () =>
  useRequest<StratApiRes<StrategyHistoryResult>, StrategyHistoryRequest>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatStrategyHistory,
      method: 'POST',
    },
    { manual: true },
  );

/* ====== 汇总 API Hooks ====== */

/**
 * 触发汇总 API Hook（手动触发）
 * 通过 fetch({ data: SummaryTriggerRequest }) 触发汇总
 */
export const useSummaryTrigger = () =>
  useRequest<SummaryApiRes<SummaryTriggerResult>, SummaryTriggerRequest>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatSummaryTrigger,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 启动架构师汇总 API Hook（手动触发）
 * 通过 fetch({ data: ArchitectStartRequest }) 启动架构师汇总
 */
export const useArchitectStart = () =>
  useRequest<SummaryApiRes<{ success: boolean }>, ArchitectStartRequest>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatSummaryArchitectStart,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 启动产品经理报告 API Hook（手动触发）
 * 通过 fetch({ data: PmStartRequest }) 启动产品经理报告
 */
export const usePmStart = () =>
  useRequest<SummaryApiRes<{ success: boolean }>, PmStartRequest>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatSummaryPmStart,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 验收操作 API Hook（手动触发）
 * 通过 fetch({ data: AcceptanceRequest }) 执行验收
 */
export const useSummaryAccept = () =>
  useRequest<SummaryApiRes<AcceptanceResult>, AcceptanceRequest>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatSummaryAccept,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 重新执行 API Hook（手动触发）
 * 通过 fetch({ data: RevisionRequest }) 请求重新执行
 */
export const useSummaryRevision = () =>
  useRequest<SummaryApiRes<RevisionResult>, RevisionRequest>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatSummaryRevision,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 获取汇总状态 API Hook（手动触发）
 * 通过 fetch({ data: { taskId } }) 刷新汇总状态
 */
export const useSummaryStatus = () =>
  useRequest<SummaryApiRes<SummaryStatusResult>, { taskId: string }>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatSummaryStatus,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 归档工作流记录 API Hook（手动触发）
 * 通过 fetch({ data: { record } }) 持久化工作流记录
 */
export const useWorkflowRecordArchive = () =>
  useRequest<SummaryApiRes<WorkflowRecord>, WorkflowRecordArchiveParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatWorkflowRecordArchive,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 获取房间工作流归档列表 API Hook（手动触发）
 * 通过 fetch({ data: { roomId, page, pageSize } }) 获取归档列表
 */
export const useWorkflowRecordList = () =>
  useRequest<SummaryApiRes<WorkflowRecordListResult>, WorkflowRecordListParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatWorkflowRecordList,
      method: 'POST',
    },
    { manual: true },
  );

/**
 * 获取任务最新工作流归档 API Hook（手动触发）
 * 通过 fetch({ data: { taskId } }) 获取最新归档
 */
export const useWorkflowRecordLatest = () =>
  useRequest<SummaryApiRes<WorkflowRecord | null>, WorkflowRecordLatestParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatWorkflowRecordLatest,
      method: 'POST',
    },
    { manual: true },
  );

// info 仓库扫描
export const useRepoScan = () =>
  useRequest<RepoScanResponse, RepoScanParams>(
    {
      url: NodeIPCServerUrl.OpenClawGroupChatRepoScan,
      method: 'POST',
    },
    { manual: true },
  );
