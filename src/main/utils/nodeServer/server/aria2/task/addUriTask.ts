import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';
import { updateDirectoryHistory } from '../../../../aria2/utils/directoryHistory';
import { getAria2HistoryStore } from '../../../../aria2/storage/Aria2HistoryStore';

/**
 * 添加URI任务请求参数
 */
export interface AddUriTaskRequest {
  uris: string[];
  outs?: string[];
  options?: Record<string, string | string[]>;
}

type AddUriTaskProps = LogicFuncProps<AddUriTaskRequest, string[]>;

/**
 * 添加URI下载任务
 * 支持HTTP/HTTPS、FTP、磁力链接等多种协议
 */
export default async function addUriTask({
  requestBody,
}: AddUriTaskProps): Promise<string[]> {
  const { uris, outs, options } = requestBody.body;
  // 日志只记录数量，避免链接中的签名参数泄露
  aria2Logger.info('[Aria2-Server] 添加URI任务:', {
    uriCount: uris.length,
    outCount: outs?.length ?? 0,
    optionKeys: Object.keys(options ?? {}),
  });
  
  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }
  
  // 添加URI任务
  const result = await Aria2Application.engineClient.addUri({
    uris,
    outs,
    options,
  });

  // 缓存任务原始 URI，完成任务后引擎可能不再返回 URI
  if (result.length > 0) {
    getAria2HistoryStore().upsertTaskUris(
      result.map((gid, index) => ({
        gid,
        uris: result.length === uris.length ? [uris[index]] : uris,
      })),
    );
  }

  // 记录下载目录历史，供新建任务时快速选择
  const directory = typeof options?.dir === 'string' ? options.dir : '';
  if (directory && Aria2Application.configManager) {
    const history =
      (Aria2Application.configManager.getUserConfig(
        'history-directories',
      ) as string[] | undefined) ?? [];
    Aria2Application.configManager.setUserConfig(
      'history-directories',
      updateDirectoryHistory(history, directory),
    );
  }
  
  aria2Logger.info('[Aria2-Server] URI�������ӳɹ�');
  
  return result;
}