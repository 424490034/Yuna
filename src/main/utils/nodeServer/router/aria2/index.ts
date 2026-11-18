import { NodeIPCServerUrl } from '../../consts/router';
import type { LogicFuncProps } from '../index';
import {
  downloadBridgeClientsList,
  downloadBridgeClientsRevoke,
  downloadBridgeHealth,
  downloadBridgeNativeHostInstall,
  downloadBridgeNativeHostStatus,
  downloadBridgeNativeHostUninstall,
  downloadBridgePairStart,
  downloadBridgePairStatus,
  downloadBridgeSubmit,
} from '../../../downloadBridge/handlers';
import { notifyDownloadOperation } from '../../../aria2/notice/aria2NoticeRuntime';
import type { DownloadOperationAction } from '../../../aria2/notice/aria2NoticeModel';

// 导入应用管理服务
import initAria2App from '../../server/aria2/app/initAria2App';
import quitAria2App from '../../server/aria2/app/quitAria2App';
import loadConfigFromNativeStore from '../../server/aria2/app/loadConfigFromNativeStore';
import loadPreferences from '../../server/aria2/app/loadPreferences';
import loadDirectoryPreferences from '../../server/aria2/app/loadDirectoryPreferences';
import savePreference from '../../server/aria2/app/savePreference';
import saveDirectoryPreferences from '../../server/aria2/app/saveDirectoryPreferences';
import saveRestartPreference from '../../server/aria2/app/saveRestartPreference';
import getAppInfo from '../../server/aria2/app/getAppInfo';
import openAppFolder from '../../server/aria2/app/openFolder';
import openTaskFolder from '../../server/aria2/app/openTaskFolder';
import openExternalLink from '../../server/aria2/app/openExternal';
import getAdvancedInfo from '../../server/aria2/advanced/getInfo';
import revealRpcSecret from '../../server/aria2/advanced/revealRpcSecret';
import resetRpcSecret from '../../server/aria2/advanced/resetRpcSecret';
import saveEnginePersistence from '../../server/aria2/advanced/saveEnginePersistence';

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
import reAddTask from '../../server/aria2/task/reAddTask';
import stopSeeding from '../../server/aria2/task/stopSeeding';
import batchReAddTask from '../../server/aria2/task/batchReAddTask';
import batchStopSeeding from '../../server/aria2/task/batchStopSeeding';
import openTaskFile from '../../server/aria2/task/openTaskFile';
import moveTasks from '../../server/aria2/task/moveTasks';
import changeBtStorage from '../../server/aria2/task/changeBtStorage';
import getBtStorageOperation from '../../server/aria2/task/getBtStorageOperation';
import cancelBtStorageOperation from '../../server/aria2/task/cancelBtStorageOperation';

// 导入任务查询服务
import getTaskStatus from '../../server/aria2/query/getTaskStatus';
import getActiveTaskList from '../../server/aria2/query/getActiveTaskList';
import getWaitingTaskList from '../../server/aria2/query/getWaitingTaskList';
import getStoppedTaskList from '../../server/aria2/query/getStoppedTaskList';
import getTaskFiles from '../../server/aria2/query/getTaskFiles';
import getTaskUris from '../../server/aria2/query/getTaskUris';
import getTaskOptions from '../../server/aria2/query/getTaskOptions';
import getTaskPeers from '../../server/aria2/query/getTaskPeers';
import lookupPeerGeo from '../../server/aria2/query/lookupPeerGeo';
import getTaskServers from '../../server/aria2/query/getTaskServers';
import changeTaskPosition from '../../server/aria2/query/changeTaskPosition';
import changeTaskUri from '../../server/aria2/query/changeTaskUri';
import changeTaskTrackers from '../../server/aria2/query/changeTaskTrackers';
import changeTaskOptions from '../../server/aria2/query/changeTaskOptions';
import purgeTaskResult from '../../server/aria2/query/purgeTaskResult';
import removeTaskResult from '../../server/aria2/query/removeTaskResult';
import checkTaskFileExists from '../../server/aria2/query/checkTaskFileExists';
import getTaskMagnet from '../../server/aria2/query/getTaskMagnet';
import getTaskRequestPrefill from '../../server/aria2/query/getTaskRequestPrefill';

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
import resetRpcPort from '../../server/aria2/config/resetRpcPort';

// 下载中心监控接口
import queryActivity from '../../server/aria2/activity/query';
import queryTaskActivity from '../../server/aria2/activity/task';
import clearActivity from '../../server/aria2/activity/clear';
import queryTransferStats from '../../server/aria2/activity/transfer';
import queryNotifications from '../../server/aria2/notification/list';
import markNotificationRead from '../../server/aria2/notification/read';
import removeNotification from '../../server/aria2/notification/remove';
import clearNotifications from '../../server/aria2/notification/clear';
import getTrackerSources from '../../server/aria2/tracker/getSources';
import saveTrackerSources from '../../server/aria2/tracker/saveSources';
import getTrackerState from '../../server/aria2/tracker/getState';
import syncTrackers from '../../server/aria2/tracker/sync';
import getEffectiveTrackers from '../../server/aria2/tracker/getEffective';
import saveTrackerBlacklist from '../../server/aria2/tracker/saveBlacklist';
import probeTrackers from '../../server/aria2/tracker/probe';
import getTrackerList from '../../server/aria2/tracker/getList';
import retryTrackerSources from '../../server/aria2/tracker/retrySources';
import refreshTrackers from '../../server/aria2/tracker/refresh';
import saveTrackerSettings from '../../server/aria2/tracker/saveSettings';
import getNatStatus from '../../server/aria2/nat/getStatus';
import refreshNatMapping from '../../server/aria2/nat/refresh';
import getNatExternalAddress from '../../server/aria2/nat/externalIp';
import getNatCapabilities from '../../server/aria2/nat/getCapabilities';
import runNatDiagnostic from '../../server/aria2/nat/runDiagnostic';
import getNatDiagnostics from '../../server/aria2/nat/getDiagnostics';
import exportNatDiagnostics from '../../server/aria2/nat/exportBundle';
import enableNat from '../../server/aria2/nat/enable';
import disableNat from '../../server/aria2/nat/disable';
import getSettingsDomains from '../../server/aria2/settings/getSettings';
import saveSettingsDomains from '../../server/aria2/settings/saveSettings';
import getGeoIpStatus from '../../server/aria2/settings/geoipStatus';
import updateGeoIpDatabase from '../../server/aria2/settings/geoipUpdate';
import getSpeedLimitState from '../../server/aria2/speedLimit/getState';
import setSpeedLimitTurtle from '../../server/aria2/speedLimit/setTurtle';
import setSpeedLimitProfile from '../../server/aria2/speedLimit/setProfile';
import estimateSpeedLimitFromPeak from '../../server/aria2/speedLimit/estimateFromPeak';
import runSpeedLimitTest from '../../server/aria2/speedLimit/runSpeedTest';
import importSystemProxy from '../../server/aria2/config/importSystemProxy';
import validateProxy from '../../server/aria2/config/validateProxy';
import getAppliedProxy from '../../server/aria2/config/getAppliedProxy';
import { completionShutdownRouter } from '../../server/aria2/shutdown';
import { downloadPluginsRouter } from '../../server/aria2/plugins';
import { mediaDownloadRouter } from '../../server/aria2/media';
import batchDeleteFiles from '../../server/aria2/task/batchDeleteFiles';
import parseTorrent from '../../server/aria2/task/parseTorrent';
import { torrentCreatorRouter } from '../../server/aria2/torrent';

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

  /** 读取系统与用户偏好 */
  [NodeIPCServerUrl.Aria2LoadPreferences]: loadPreferences,

  /** 读取收藏与历史目录偏好（不依赖下载引擎） */
  [NodeIPCServerUrl.Aria2LoadDirectoryPreferences]: loadDirectoryPreferences,

  /**
   * 保存偏好设置
   * 保存用户的Aria2偏好配置
   */
  [NodeIPCServerUrl.Aria2SavePreference]: savePreference,

  /** 保存收藏与历史目录偏好（不依赖下载引擎） */
  [NodeIPCServerUrl.Aria2SaveDirectoryPreferences]: saveDirectoryPreferences,

  /** 保存需要重启引擎的配置 */
  [NodeIPCServerUrl.Aria2SaveRestartPreference]: saveRestartPreference,

  /** 读取应用信息（版本、许可证、路径与资源链接） */
  [NodeIPCServerUrl.Aria2GetAppInfo]: getAppInfo,

  /** 在系统文件管理器中打开应用目录 */
  [NodeIPCServerUrl.Aria2OpenAppFolder]: openAppFolder,

  /** 在系统文件管理器中定位文件或打开目录 */
  [NodeIPCServerUrl.Aria2OpenTaskFolder]: openTaskFolder,

  /** 使用系统默认浏览器打开外部链接 */
  [NodeIPCServerUrl.Aria2OpenExternalLink]: openExternalLink,

  /** 读取高级设置信息（密钥状态、持久化与路径） */
  [NodeIPCServerUrl.Aria2GetAdvancedInfo]: getAdvancedInfo,

  /** 查看 RPC 密钥 */
  [NodeIPCServerUrl.Aria2RevealRpcSecret]: revealRpcSecret,

  /** 重置 RPC 密钥 */
  [NodeIPCServerUrl.Aria2ResetRpcSecret]: resetRpcSecret,

  /** 保存引擎持久化与历史保留设置 */
  [NodeIPCServerUrl.Aria2SaveEnginePersistence]: saveEnginePersistence,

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

  /** 查询节点地理位置 */
  [NodeIPCServerUrl.Aria2LookupPeerGeo]: lookupPeerGeo,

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

  /** 修改任务 Tracker */
  [NodeIPCServerUrl.Aria2ChangeTaskTrackers]: changeTaskTrackers,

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

  /**
   * 重新添加任务
   * 按重试、重新下载或重新做种模式重建任务
   */
  [NodeIPCServerUrl.Aria2ReAddTask]: withDownloadNotice('add', reAddTask),

  /**
   * 停止做种
   * 强制暂停活动中的做种任务
   */
  [NodeIPCServerUrl.Aria2StopSeeding]: withDownloadNotice('pause', stopSeeding),

  /** 批量重新添加任务（retry/redownload/reseed） */
  [NodeIPCServerUrl.Aria2BatchReAddTask]: withDownloadNotice(
    'add',
    batchReAddTask,
  ),

  /** 批量停止做种 */
  [NodeIPCServerUrl.Aria2BatchStopSeeding]: withDownloadNotice(
    'pause',
    batchStopSeeding,
  ),

  /** 批量移动等待队列任务 */
  [NodeIPCServerUrl.Aria2MoveTasks]: moveTasks,

  /** 打开已完成单文件任务 */
  [NodeIPCServerUrl.Aria2OpenTaskFile]: openTaskFile,

  /** 检查任务目标文件是否存在及大小 */
  [NodeIPCServerUrl.Aria2CheckTaskFileExists]: checkTaskFileExists,

  /** 获取任务磁力链接 */
  [NodeIPCServerUrl.Aria2GetTaskMagnet]: getTaskMagnet,

  /** 获取任务重试预填数据 */
  [NodeIPCServerUrl.Aria2GetTaskRequestPrefill]: getTaskRequestPrefill,

  /**
   * 变更 BT 存储
   * 支持重新校验、重新定位和搬移文件
   */
  [NodeIPCServerUrl.Aria2ChangeBtStorage]: changeBtStorage,

  /** 查询 BT 存储操作进度 */
  [NodeIPCServerUrl.Aria2GetBtStorageOperation]: getBtStorageOperation,

  /** 取消 BT 存储操作 */
  [NodeIPCServerUrl.Aria2CancelBtStorageOperation]: cancelBtStorageOperation,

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

  /** 读取限速状态 */
  [NodeIPCServerUrl.Aria2SpeedLimitGetState]: getSpeedLimitState,

  /** 设置低速模式 */
  [NodeIPCServerUrl.Aria2SpeedLimitSetTurtle]: setSpeedLimitTurtle,

  /** 设置限速档位 */
  [NodeIPCServerUrl.Aria2SpeedLimitSetProfile]: setSpeedLimitProfile,

  /** 从历史峰值估算链路容量 */
  [NodeIPCServerUrl.Aria2SpeedLimitEstimateFromPeak]: estimateSpeedLimitFromPeak,

  /** 运行限速测速 */
  [NodeIPCServerUrl.Aria2SpeedLimitRunSpeedTest]: runSpeedLimitTest,

  /** 导入系统代理 */
  [NodeIPCServerUrl.Aria2ProxyImportSystem]: importSystemProxy,

  /** 校验代理配置 */
  [NodeIPCServerUrl.Aria2ProxyValidate]: validateProxy,

  /** 读取已应用代理 */
  [NodeIPCServerUrl.Aria2ProxyGetApplied]: getAppliedProxy,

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

  /** 恢复默认 RPC 端口 */
  [NodeIPCServerUrl.Aria2ResetRpcPort]: resetRpcPort,

  // ==================== 下载中心监控接口 ====================

  /** 查询下载活动数据 */
  [NodeIPCServerUrl.Aria2QueryActivity]: queryActivity,

  /** 查询单任务速度采样 */
  [NodeIPCServerUrl.Aria2QueryTaskActivity]: queryTaskActivity,

  /** 清空下载活动数据 */
  [NodeIPCServerUrl.Aria2ClearActivity]: clearActivity,

  /** 查询传输统计 */
  [NodeIPCServerUrl.Aria2QueryTransferStats]: queryTransferStats,

  /** 查询通知列表 */
  [NodeIPCServerUrl.Aria2QueryNotifications]: queryNotifications,

  /** 标记通知已读 */
  [NodeIPCServerUrl.Aria2MarkNotificationRead]: markNotificationRead,

  /** 标记全部通知已读 */
  [NodeIPCServerUrl.Aria2MarkAllNotificationsRead]: markNotificationRead,

  /** 删除通知 */
  [NodeIPCServerUrl.Aria2RemoveNotification]: removeNotification,

  /** 清空通知 */
  [NodeIPCServerUrl.Aria2ClearNotifications]: clearNotifications,

  /** 获取Tracker源 */
  [NodeIPCServerUrl.Aria2GetTrackerSources]: getTrackerSources,

  /** 保存Tracker源 */
  [NodeIPCServerUrl.Aria2SaveTrackerSources]: saveTrackerSources,

  /** 获取Tracker状态 */
  [NodeIPCServerUrl.Aria2GetTrackerState]: getTrackerState,

  /** 立即同步Tracker */
  [NodeIPCServerUrl.Aria2SyncTrackers]: syncTrackers,

  /** 获取有效 Tracker 与黑名单 */
  [NodeIPCServerUrl.Aria2GetEffectiveTrackers]: getEffectiveTrackers,

  /** 保存 Tracker 黑名单 */
  [NodeIPCServerUrl.Aria2SaveTrackerBlacklist]: saveTrackerBlacklist,

  /** 探测 Tracker 健康状态 */
  [NodeIPCServerUrl.Aria2ProbeTrackers]: probeTrackers,

  /** 获取 Tracker 全量列表 */
  [NodeIPCServerUrl.Aria2GetTrackerList]: getTrackerList,

  /** 重试失败的 Tracker 来源 */
  [NodeIPCServerUrl.Aria2RetryTrackerSources]: retryTrackerSources,

  /** 刷新 Tracker 健康状态 */
  [NodeIPCServerUrl.Aria2RefreshTrackers]: refreshTrackers,

  /** 保存 Tracker 配置 */
  [NodeIPCServerUrl.Aria2SaveTrackerSettings]: saveTrackerSettings,

  /** 获取NAT状态 */
  [NodeIPCServerUrl.Aria2GetNatStatus]: getNatStatus,

  /** 刷新NAT映射 */
  [NodeIPCServerUrl.Aria2RefreshNatMapping]: refreshNatMapping,

  /** 检测 NAT 外网地址 */
  [NodeIPCServerUrl.Aria2GetNatExternalAddress]: getNatExternalAddress,

  /** 读取 NAT 能力标记 */
  [NodeIPCServerUrl.Aria2GetNatCapabilities]: getNatCapabilities,

  /** 执行 NAT 诊断 */
  [NodeIPCServerUrl.Aria2RunNatDiagnostic]: runNatDiagnostic,

  /** 读取 NAT 诊断状态 */
  [NodeIPCServerUrl.Aria2GetNatDiagnostics]: getNatDiagnostics,

  /** 导出 NAT 诊断包 */
  [NodeIPCServerUrl.Aria2ExportNatDiagnostics]: exportNatDiagnostics,

  /** 启用 NAT 端口映射 */
  [NodeIPCServerUrl.Aria2EnableNat]: enableNat,

  /** 禁用 NAT 端口映射 */
  [NodeIPCServerUrl.Aria2DisableNat]: disableNat,

  /** 读取 NAT/GeoIP 设置域 */
  [NodeIPCServerUrl.Aria2GetSettingsDomains]: getSettingsDomains,

  /** 保存 NAT/GeoIP 设置域 */
  [NodeIPCServerUrl.Aria2SaveSettingsDomains]: saveSettingsDomains,

  /** 读取 GeoIP 状态 */
  [NodeIPCServerUrl.Aria2GetGeoIpStatus]: getGeoIpStatus,

  /** 手动更新 GeoIP 数据库 */
  [NodeIPCServerUrl.Aria2UpdateGeoIpDatabase]: updateGeoIpDatabase,

  /** 批量删除任务与文件 */
  [NodeIPCServerUrl.Aria2BatchDeleteFiles]: withDownloadNotice(
    'remove',
    batchDeleteFiles,
  ),

  /** 解析种子文件 */
  [NodeIPCServerUrl.Aria2ParseTorrent]: parseTorrent,

  // ==================== 浏览器下载接管桥接口 ====================

  /** 创建一次性配对码 */
  [NodeIPCServerUrl.DownloadBridgePairStart]: downloadBridgePairStart,

  /** 查询配对状态或批准/拒绝 */
  [NodeIPCServerUrl.DownloadBridgePairStatus]: downloadBridgePairStatus,

  /** 查询可信扩展列表 */
  [NodeIPCServerUrl.DownloadBridgeClientsList]: downloadBridgeClientsList,

  /** 撤销可信扩展 */
  [NodeIPCServerUrl.DownloadBridgeClientsRevoke]: downloadBridgeClientsRevoke,

  /** 本地受信入口提交下载 */
  [NodeIPCServerUrl.DownloadBridgeDownloadSubmit]: downloadBridgeSubmit,

  /** 查询桥接健康状态 */
  [NodeIPCServerUrl.DownloadBridgeHealth]: downloadBridgeHealth,

  /** 查询原生消息主机状态 */
  [NodeIPCServerUrl.DownloadBridgeNativeHostStatus]: downloadBridgeNativeHostStatus,

  /** 安装原生消息主机 */
  [NodeIPCServerUrl.DownloadBridgeNativeHostInstall]: downloadBridgeNativeHostInstall,

  /** 卸载原生消息主机 */
  [NodeIPCServerUrl.DownloadBridgeNativeHostUninstall]: downloadBridgeNativeHostUninstall,

  // ==================== 创建种子接口 ====================

  ...torrentCreatorRouter,

  // ==================== 媒体下载接口 ====================

  ...mediaDownloadRouter,

  // ==================== 旧版任务迁移接口 ====================

  // ==================== 完成后关机接口 ====================

  ...completionShutdownRouter,

  // ==================== 下载插件接口 ====================

  ...downloadPluginsRouter,
};
