import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';
import { decorateTaskSources } from '../../../../aria2/taskSourceRegistry';
import { TaskInfo } from '../types/TaskInfo';

/**
 * 获取已停止任务列表请求参数
 */
export interface GetStoppedTaskListRequest {
  offset?: number;
  num?: number;
  keys?: string[];
}

// 导出TaskInfo类型供外部使用
export type { TaskInfo };

type GetStoppedTaskListProps = LogicFuncProps<
  GetStoppedTaskListRequest,
  TaskInfo[]
>;

const isAria2UnavailableError = (err: unknown): boolean => {
  const e = err as { message?: unknown; cause?: unknown; code?: unknown };
  const message = typeof e?.message === 'string' ? e.message : '';
  const cause = e?.cause as { message?: unknown; code?: unknown } | undefined;
  const causeMessage = typeof cause?.message === 'string' ? cause.message : '';
  const code = typeof cause?.code === 'string' ? cause.code : '';
  const fullMessage = `${message} ${causeMessage}`.trim();
  return (
    code === 'ECONNREFUSED' ||
    /ECONNREFUSED/i.test(fullMessage) ||
    /fetch failed/i.test(fullMessage)
  );
};

/**
 * 获取已停止任务列表
 * 获取所有已停止的下载任务列表
 */
export default async function getStoppedTaskList({
  requestBody,
}: GetStoppedTaskListProps): Promise<TaskInfo[]> {
  const { offset = 0, num = 1000, keys } = requestBody.body;

  if (!Aria2Application.engineClient) {
    aria2Logger.warn('[Aria2-Server] Aria2引擎客户端未初始化，返回空列表');
    return [];
  }

  try {
    const result = await Aria2Application.engineClient.fetchStoppedTaskList({
      offset,
      num,
      keys,
    });

    aria2Logger.info('[Aria2-Server] 获取已停止任务列表成功');

    return Array.isArray(result) ? decorateTaskSources(result as TaskInfo[]) : [];
  } catch (err: unknown) {
    if (isAria2UnavailableError(err)) {
      aria2Logger.warn('[Aria2-Server] Aria2不可用，返回空列表:', err);
      return [];
    }
    throw err;
  }
}
