// info OperatingFloor 数据层类型：嵌入会话返回值与线程动作契约
import type { YunaEmbeddedThreadsApi } from '../../yunaPanel/useYunaEmbeddedThreads';
import type {
  YunaPanelChatSource,
  YunaPanelNativeRuntime,
  YunaPanelProps,
} from '../../yunaPanel/types';

// info 平台 yuna 壳（主窗口安装后才有值）
export type OperatingFloorYunaShell = NonNullable<Window['yunaShell']>;

// info 聊天数据层输入
export interface OperatingFloorChatParams {
  // info 面板翻译函数（缺省仅回显 key）
  t?: YunaPanelProps['t'];
  // info 默认线程工作区根（自动建会时使用）
  workspaceRoot?: string;
  // info 已安装的平台壳（缺省时自动安装）
  shell?: OperatingFloorYunaShell;
  // info 宿主常驻的知识库选择（发送时与内联 chip 合并去重）
  selectedKnowledgeBaseIds?: number[];
  // info 按轮联网开关（缺省保持既有工具面）
  webSearch?: boolean;
  // info 交互门降级文案中的面板名称
  panelLabel?: string;
}

// info 聊天数据层输出
export interface OperatingFloorChatResult {
  // info 已安装的平台壳（供线程动作复用）
  shell: OperatingFloorYunaShell | undefined;
  // info yuna 线程状态与管理方法
  threadsApi: YunaEmbeddedThreadsApi;
  // info 面板数据源
  source: YunaPanelChatSource;
  // info 原生运行态
  native: YunaPanelNativeRuntime;
}

// info 线程动作失败原因（由宿主映射文案）
export type OperatingFloorThreadError =
  | 'create-failed'
  | 'select-failed'
  | 'rename-failed'
  | 'delete-failed'
  | 'invalid-title';

// info 删除二次确认结果：armed=已进入确认，deleted=已删除，failed=删除失败
export type OperatingFloorDeleteOutcome = 'armed' | 'deleted' | 'failed';

// info 线程动作输入
export interface OperatingFloorThreadActionsParams {
  // info 平台壳（未安装时为空）
  shell: OperatingFloorYunaShell | undefined;
  // info 复用嵌入会话的线程状态与切换能力
  threadsApi: YunaEmbeddedThreadsApi;
  // info 当前项目根（重命名/删除时作为作用域透传）
  workspaceRoot?: string | null;
}

// info 工作区右键菜单定位与选中路径
export interface OperatingFloorWorkspaceMenu {
  // info 菜单目标工作区（空=关闭）
  path: string | null;
  // info 菜单顶部坐标
  top: number;
  // info 菜单左侧坐标
  left: number;
}

// info 线程动作输出
export interface OperatingFloorThreadActionsApi {
  // info 新建线程（projectPath 为空走全局，指定则作为线程工作区根）
  createThread: (projectPath?: string | null) => Promise<string | null>;
  // info 切换线程并加载消息
  selectThread: (threadId: string) => Promise<void>;
  // info 重命名线程（标题空白视为无效）
  renameThread: (
    threadId: string,
    title: string,
    threadWorkspaceRoot?: string | null,
  ) => Promise<boolean>;
  // info 删除线程（首次调用进入 2.5s 二次确认，再次调用才真正删除）
  deleteThread: (
    threadId: string,
    threadWorkspaceRoot?: string | null,
  ) => Promise<OperatingFloorDeleteOutcome>;
  // info 当前处于删除确认窗口的线程 id
  pendingDeleteId: string | null;
  // info 任一动作执行中
  loading: boolean;
  // info 最近一次动作失败原因
  error: OperatingFloorThreadError | null;
  // info 清空失败原因
  clearError: () => void;
}
