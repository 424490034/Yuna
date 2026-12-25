/** teamBoardApi.ts — IDE 团队模式 v2 任务板读取（IdeChatRpc：team:board）。 */
import { axiosInstance } from '../vendor/renderer/packages/ide/src/config/setupAxios';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';

/** 任务板任务视图（Team Core snapshot 精简形态） */
export interface TeamBoardTaskView {
  /** 任务编号 */
  id: string;
  /** 标题 */
  title: string;
  /** 状态 */
  status: 'pending' | 'in_progress' | 'completed';
  /** 负责人名称（为空串 = 无主） */
  ownerName: string;
  /** 负责人 id */
  ownerId: string;
  /** revision（CAS 用） */
  revision: number;
}

/** 任务板快照视图 */
export interface TeamBoardSnapshotView {
  /** 团队 id */
  teamId: string;
  /** 任务列表 */
  tasks: TeamBoardTaskView[];
}

/** 读取窗口 id */
function readYunaWinId(): string {
  try {
    return new URLSearchParams(window.location.search).get('yunaWinId') ?? '';
  } catch {
    return '';
  }
}

/** 查询本线程团队任务板（线程未开团返回 snapshot=null） */
export async function fetchTeamBoard(threadId: string): Promise<{
  ok: boolean;
  snapshot?: TeamBoardSnapshotView | null;
  error?: string;
}> {
  const response = await axiosInstance.post(NodeIPCServerUrl.IdeChatRpc, {
    action: 'team:board',
    args: [{ threadId }],
    yunaWinId: readYunaWinId(),
  });
  return (response.data ?? { ok: false }) as {
    ok: boolean;
    snapshot?: TeamBoardSnapshotView | null;
    error?: string;
  };
}
