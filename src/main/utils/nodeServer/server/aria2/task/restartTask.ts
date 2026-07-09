import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/**
 * 重新下载任务请求参数
 */
export interface RestartTaskRequest {
  gid: string;
}

type RestartTaskProps = LogicFuncProps<RestartTaskRequest, string>;

/**
 * 重新下载失败任务
 * 获取失败任务的原始URI和配置，然后重新添加任务
 */
export default async function restartTask({
  requestBody,
}: RestartTaskProps): Promise<string> {
  const { gid } = requestBody.body;
  aria2Logger.info('[Aria2-Server] 重新下载任务:', { gid });

  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }

  try {
    // 首先获取任务状态和详细信息
    const taskStatus = await Aria2Application.engineClient.fetchTaskItem({
      gid,
      keys: [
        'status',
        'errorCode',
        'errorMessage',
        'dir',
        'files',
        'bittorrent',
      ],
    });

    aria2Logger.info('[Aria2-Server] 任务当前状态:', {
      gid,
      status: taskStatus.status,
      errorCode: taskStatus.errorCode,
      errorMessage: taskStatus.errorMessage,
    });

    // 检查任务状态是否为错误状态
    if (taskStatus.status !== 'error') {
      throw new Error(
        `任务状态为 ${taskStatus.status}，只有错误状态的任务才能重新下载`,
      );
    }

    // 获取任务的URI列表
    const urisList = await Aria2Application.engineClient.getTaskUris({ gid });

    if (!urisList || urisList.length === 0) {
      throw new Error('无法获取任务的下载链接，无法重新下载');
    }

    // 提取所有有效的URI
    const uris: string[] = [];
    urisList.forEach((fileUris: { uri: string }[]) => {
      if (fileUris && fileUris.length > 0) {
        fileUris.forEach((uriInfo) => {
          if (uriInfo.uri && !uris.includes(uriInfo.uri)) {
            uris.push(uriInfo.uri);
          }
        });
      }
    });

    if (uris.length === 0) {
      throw new Error('未找到有效的下载链接，无法重新下载');
    }

    // 准备下载选项，保持原有的下载目录
    const options: Record<string, string> = {};
    if (taskStatus.dir) {
      options.dir = taskStatus.dir;
    }

    // 如果是BT任务，需要特殊处理
    if (taskStatus.bittorrent) {
      throw new Error('BT任务暂不支持重新下载，请重新添加种子文件');
    }

    // 移除原有的错误任务
    try {
      await Aria2Application.engineClient.removeTask({ gid });
      aria2Logger.info('[Aria2-Server] 已移除原有错误任务');
    } catch (removeError) {
      aria2Logger.warn(
        '[Aria2-Server] 移除原有任务失败，继续重新添加:',
        removeError,
      );
    }

    // 重新添加任务
    const newGids = await Aria2Application.engineClient.addUri({
      uris,
      options,
    });
    const newGid = newGids[0];
    if (!newGid) {
      throw new Error('重新下载任务未返回有效GID');
    }

    aria2Logger.info('[Aria2-Server] 重新下载任务成功，新GID:', newGid);

    return newGid;
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : '未知错误';
    aria2Logger.error('[Aria2-Server] 重新下载任务失败:', {
      gid,
      error: errorMessage,
    });

    // 重新抛出错误
    throw error;
  }
}
