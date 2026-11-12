import { NodeIPCServerUrl } from '../../consts/router';
import type { LogicFuncProps } from '../index';
import { notifyDownloadOperation } from '../../../aria2/notice/aria2NoticeRuntime';
import type { DownloadOperationAction } from '../../../aria2/notice/aria2NoticeModel';

// 导入应用管理服务
import initAria2App from '../../server/aria2/app/initAria2App';
import quitAria2App from '../../server/aria2/app/quitAria2App';
import loadConfigFromNativeStore from '../../server/aria2/app/loadConfigFromNativeStore';
import savePreference from '../../server/aria2/app/savePreference';

// 导入任务管理服务
import addUriTask from '../../server/aria2/task/addUriTask';
import addTorrentTask from '../../server/aria2/task/addTorrentTask';
import addMetalinkTask from '../../server/aria2/task/addMetalinkTask';
import pauseTask from '../../server/aria2/task/pauseTask';
import resumeTask from '../../server/aria2/task/resumeTask';
import restartTask from '../../server/aria2/task/restartTask';
import removeTask from '../../server/aria2/task/removeTask';
import forcePauseTask from '../../server/aria2/task/forcePauseTask';
import forceRemoveTask from '../../server/aria2/task/forceRemoveTask';
import batchPauseTask from '../../server/aria2/task/batchPauseTask';
import batchResumeTask from '../../server/aria2/task/batchResumeTask';
import batchRemoveTask from '../../server/aria2/task/batchRemoveTask';
import pauseAllTask from '../../server/aria2/task/pauseAllTask';
import resumeAllTask from '../../server/aria2/task/resumeAllTask';
import forcePauseAllTask from '../../server/aria2/task/forcePauseAllTask';

// 导入任务查询服务
import getTaskStatus from '../../server/aria2/query/getTaskStatus';
import getActiveTaskList from '../../server/aria2/query/getActiveTaskList';
import getWaitingTaskList from '../../server/aria2/query/getWaitingTaskList';
import getStoppedTaskList from '../../server/aria2/query/getStoppedTaskList';
import getTaskFiles from '../../server/aria2/query/getTaskFiles';
import getTaskUris from '../../server/aria2/query/getTaskUris';
import getTaskOptions from '../../server/aria2/query/getTaskOptions';
import getTaskPeers from '../../server/aria2/query/getTaskPeers';
import getTaskServers from '../../server/aria2/query/getTaskServers';
import changeTaskPosition from '../../server/aria2/query/changeTaskPosition';
import changeTaskUri from '../../server/aria2/query/changeTaskUri';
import changeTaskOptions from '../../server/aria2/query/changeTaskOptions';
import purgeTaskResult from '../../server/aria2/query/purgeTaskResult';
import removeTaskResult from '../../server/aria2/query/removeTaskResult';

// 导入配置管理服务
import getGlobalOptions from '../../server/aria2/config/getGlobalOptions';
import changeGlobalOptions from '../../server/aria2/config/changeGlobalOptions';
import getGlobalStats from '../../server/aria2/config/getGlobalStats';
import saveSession from '../../server/aria2/config/saveSession';
import shutdownEngine from '../../server/aria2/config/shutdownEngine';
import forceShutdownEngine from '../../server/aria2/config/forceShutdownEngine';
import getVersion from '../../server/aria2/config/getVersion';
import getSessionInfo from '../../server/aria2/config/getSessionInfo';
import multicall from '../../server/aria2/config/multicall';
import getEngineStatus from '../../server/aria2/config/getEngineStatus';
import startEngine from '../../server/aria2/config/startEngine';
import stopEngine from '../../server/aria2/config/stopEngine';
import restartEngine from '../../server/aria2/config/restartEngine';

/** Aria2 路由处理器 */
type Aria2Handler<T, R> = (props: LogicFuncProps<T, R>) => Promise<R>;

/** 操作结果摘要 */
interface OperationResultSummary {
  /** 是否全部成功 */
  ok: boolean;
  /** 成功数（全部操作为空） */
  count?: number;
  /** 失败数 */
  failedCount?: number;
  /** 失败原因 */
  error?: string;
}

/** 读取请求影响的任务数 */
const countFromRequestBody = (body: unknown): number | undefined => {
  if (!body || typeof body !== 'object') {
    return undefined;
  }
  const record = body as Record<string, unknown>;
  if (Array.isArray(record.gids)) {
    return record.gids.length;
  }
  return typeof record.gid === 'string' ? 1 : undefined;
};

/** 读取操作结果摘要 */
const summarizeResult = (result: unknown): OperationResultSummary => {
  if (Array.isArray(result)) {
    return { ok: true, count: result.length };
  }
  if (result && typeof result === 'object') {
    const record = result as Record<string, unknown>;
    if (
      typeof record.successCount === 'number' &&
      typeof record.failedCount === 'number'
    ) {
      const failures = Array.isArray(record.results)
        ? record.results.filter(
            (item) =>
              item &&
              typeof item === 'object' &&
              (item as Record<string, unknown>).success === false,
          )
        : [];
      const firstError = failures.find((item) =>
        typeof (item as Record<string, unknown>).error === 'string',
      );
      return {
        ok: record.failedCount === 0,
        count: record.successCount,
        failedCount: record.failedCount,
        error:
          firstError &&
          typeof (firstError as Record<string, unknown>).error === 'string'
            ? String((firstError as Record<string, unknown>).error)
            : undefined,
      };
    }
  }
  return { ok: true, count: 1 };
};

/** 包装下载操作：成功/失败后上报桌宠通知 */
const withDownloadNotice = <T, R>(
  action: DownloadOperationAction,
  handler: Aria2Handler<T, R>,
  allTasks = false,
): Aria2Handler<T, R> => async (props) => {
  try {
    const result = await handler(props);
    const summary = allTasks
      ? { ok: true, count: undefined }
      : summarizeResult(result);
    notifyDownloadOperation({ action, ...summary });
    return result;
  } catch (error) {
    notifyDownloadOperation({
      action,
      ok: false,
      count: allTasks ? undefined : countFromRequestBody(props.requestBody.body),
      error: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }
};

/**
 * Aria2下载管理路由配置
 * 提供完整的Aria2下载引擎管理接口
 */
export const aria2Router = {
  // ==================== 应用管理接口 ====================

  /**
   * 初始化Aria2应用程序
   * 启动Aria2引擎并建立连接
   */
  [NodeIPCServerUrl.Aria2InitApp]: initAria2App,

  /**
   * 退出Aria2应用程序
   * 停止Aria2引擎并清理资源
   */
  [NodeIPCServerUrl.Aria2QuitApp]: quitAria2App,

  /**
   * 从本地存储加载配置
   * 加载用户保存的Aria2配置
   */
  [NodeIPCServerUrl.Aria2LoadConfig]: loadConfigFromNativeStore,

  /**
   * 保存偏好设置
   * 保存用户的Aria2偏好配置
   */
  [NodeIPCServerUrl.Aria2SavePreference]: savePreference,

  // ==================== 任务管理接口 ====================

  /**
   * 添加URI下载任务
   * 支持HTTP/HTTPS、FTP、磁力链接等
   */
  [NodeIPCServerUrl.Aria2AddUriTask]: withDownloadNotice('add', addUriTask),

  /**
   * 添加种子下载任务
   * 支持BT种子文件下载
   */
  [NodeIPCServerUrl.Aria2AddTorrentTask]: withDownloadNotice('add', addTorrentTask),

  /**
   * 添加Metalink下载任务
   * 支持Metalink元数据文件下载
   */
  [NodeIPCServerUrl.Aria2AddMetalinkTask]: withDownloadNotice('add', addMetalinkTask),

  /**
   * 暂停任务
   * 暂停指定GID的下载任务
   */
  [NodeIPCServerUrl.Aria2PauseTask]: withDownloadNotice('pause', pauseTask),

  /**
   * 恢复任务
   * 恢复指定GID的下载任务
   */
  [NodeIPCServerUrl.Aria2ResumeTask]: withDownloadNotice('resume', resumeTask),

  /**
   * 重新下载任务
   * 重新下载失败的任务
   */
  [NodeIPCServerUrl.Aria2RestartTask]: withDownloadNotice('restart', restartTask),

  /**
   * 移除任务
   * 移除指定GID的下载任务
   */
  [NodeIPCServerUrl.Aria2RemoveTask]: withDownloadNotice('remove', removeTask),

  /**
   * 强制暂停任务
   * 强制暂停指定GID的下载任务
   */
  [NodeIPCServerUrl.Aria2ForcePauseTask]: withDownloadNotice('pause', forcePauseTask),

  /**
   * 强制移除任务
   * 强制移除指定GID的下载任务
   */
  [NodeIPCServerUrl.Aria2ForceRemoveTask]: withDownloadNotice('remove', forceRemoveTask),

  /**
   * 批量暂停任务
   * 批量暂停多个指定GID的下载任务
   */
  [NodeIPCServerUrl.Aria2BatchPauseTask]: withDownloadNotice('pause', batchPauseTask),

  /**
   * 批量恢复任务
   * 批量恢复多个指定GID的下载任务
   */
  [NodeIPCServerUrl.Aria2BatchResumeTask]: withDownloadNotice('resume', batchResumeTask),

  /**
   * 批量移除任务
   * 批量移除多个指定GID的下载任务
   */
  [NodeIPCServerUrl.Aria2BatchRemoveTask]: withDownloadNotice('remove', batchRemoveTask),

  /**
   * 暂停所有任务
   * 暂停所有正在进行的下载任务
   */
  [NodeIPCServerUrl.Aria2PauseAllTask]: withDownloadNotice('pause', pauseAllTask, true),

  /**
   * 恢复所有任务
   * 恢复所有暂停的下载任务
   */
  [NodeIPCServerUrl.Aria2ResumeAllTask]: withDownloadNotice('resume', resumeAllTask, true),

  /**
   * 强制暂停所有任务
   * 强制暂停所有正在进行的下载任务
   */
  [NodeIPCServerUrl.Aria2ForcePauseAllTask]: withDownloadNotice('pause', forcePauseAllTask, true),

  // ==================== 任务查询接口 ====================

  /**
   * 获取任务状态
   * 获取指定GID任务的详细状态信息
   */
  [NodeIPCServerUrl.Aria2GetTaskStatus]: getTaskStatus,

  /**
   * 获取活动任务列表
   * 获取所有正在进行的下载任务列表
   */
  [NodeIPCServerUrl.Aria2GetActiveTaskList]: getActiveTaskList,

  /**
   * 获取等待任务列表
   * 获取所有等待中的下载任务列表
   */
  [NodeIPCServerUrl.Aria2GetWaitingTaskList]: getWaitingTaskList,

  /**
   * 获取已停止任务列表
   * 获取所有已停止的下载任务列表
   */
  [NodeIPCServerUrl.Aria2GetStoppedTaskList]: getStoppedTaskList,

  /**
   * 获取任务文件列表
   * 获取指定GID任务的文件列表信息
   */
  [NodeIPCServerUrl.Aria2GetTaskFiles]: getTaskFiles,

  /**
   * 获取任务URI列表
   * 获取指定GID任务的URI列表信息
   */
  [NodeIPCServerUrl.Aria2GetTaskUris]: getTaskUris,

  /**
   * 获取任务选项
   * 获取指定GID任务的配置选项
   */
  [NodeIPCServerUrl.Aria2GetTaskOptions]: getTaskOptions,

  /**
   * 获取任务对等节点
   * 获取指定GID任务的对等节点信息（BT任务）
   */
  [NodeIPCServerUrl.Aria2GetTaskPeers]: getTaskPeers,

  /**
   * 获取任务服务器列表
   * 获取指定GID任务的服务器列表信息
   */
  [NodeIPCServerUrl.Aria2GetTaskServers]: getTaskServers,

  /**
   * 更改任务位置
   * 更改指定GID任务在队列中的位置
   */
  [NodeIPCServerUrl.Aria2ChangeTaskPosition]: changeTaskPosition,

  /**
   * 更改任务URI
   * 更改指定GID任务的URI列表
   */
  [NodeIPCServerUrl.Aria2ChangeTaskUri]: changeTaskUri,

  /**
   * 更改任务选项
   * 更改指定GID任务的配置选项
   */
  [NodeIPCServerUrl.Aria2ChangeTaskOptions]: changeTaskOptions,

  /**
   * 清除已完成任务
   * 清除所有已完成/错误/已移除的任务记录
   */
  [NodeIPCServerUrl.Aria2PurgeTaskResult]: purgeTaskResult,

  /**
   * 移除任务结果
   * 移除指定GID任务的结果记录
   */
  [NodeIPCServerUrl.Aria2RemoveTaskResult]: removeTaskResult,

  // ==================== 配置管理接口 ====================

  /**
   * 获取全局配置选项
   * 获取Aria2引擎的全局配置选项
   */
  [NodeIPCServerUrl.Aria2GetGlobalOptions]: getGlobalOptions,

  /**
   * 更改全局配置选项
   * 更改Aria2引擎的全局配置选项
   */
  [NodeIPCServerUrl.Aria2ChangeGlobalOptions]: changeGlobalOptions,

  /**
   * 获取全局统计信息
   * 获取Aria2引擎的全局统计信息
   */
  [NodeIPCServerUrl.Aria2GetGlobalStats]: getGlobalStats,

  /**
   * 保存会话
   * 保存当前会话到文件
   */
  [NodeIPCServerUrl.Aria2SaveSession]: saveSession,

  /**
   * 关闭Aria2引擎
   * 关闭Aria2引擎进程
   */
  [NodeIPCServerUrl.Aria2ShutdownEngine]: shutdownEngine,

  /**
   * 强制关闭Aria2引擎
   * 强制关闭Aria2引擎进程
   */
  [NodeIPCServerUrl.Aria2ForceShutdownEngine]: forceShutdownEngine,

  /**
   * 获取版本信息
   * 获取Aria2引擎的版本信息
   */
  [NodeIPCServerUrl.Aria2GetVersion]: getVersion,

  /**
   * 获取会话信息
   * 获取当前会话的信息
   */
  [NodeIPCServerUrl.Aria2GetSessionInfo]: getSessionInfo,

  /**
   * 多路复用调用
   * 在单个请求中执行多个RPC调用
   */
  [NodeIPCServerUrl.Aria2Multicall]: multicall,

  // ==================== 引擎控制接口 ====================

  /**
   * 获取引擎状态
   * 获取Aria2引擎的运行状态
   */
  [NodeIPCServerUrl.Aria2GetEngineStatus]: getEngineStatus,

  /**
   * 启动引擎
   * 启动Aria2引擎进程
   */
  [NodeIPCServerUrl.Aria2StartEngine]: startEngine,

  /**
   * 停止引擎
   * 停止Aria2引擎进程
   */
  [NodeIPCServerUrl.Aria2StopEngine]: stopEngine,

  /**
   * 重启引擎
   * 重启Aria2引擎进程
   */
  [NodeIPCServerUrl.Aria2RestartEngine]: restartEngine,
};
