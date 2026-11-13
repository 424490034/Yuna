import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';
import { updateDirectoryHistory } from '../../../../aria2/utils/directoryHistory';
import { parseTorrentMetadata } from '../../../../aria2/utils/torrent';
import { getAria2TorrentStore } from '../../../../aria2/storage/Aria2TorrentStore';
import { getAria2HistoryStore } from '../../../../aria2/storage/Aria2HistoryStore';

/**
 * 添加种子任务请求参数
 */
export interface AddTorrentTaskRequest {
  torrent: string; // Base64编码的种子文件内容或磁力链接
  uris?: string[];
  options?: Record<string, string | string[]>;
}

type AddTorrentTaskProps = LogicFuncProps<AddTorrentTaskRequest, string[]>;

/**
 * 添加种子下载任务
 * 支持BT种子文件下载和磁力链接下载
 */
export default async function addTorrentTask({
  requestBody,
}: AddTorrentTaskProps): Promise<string[]> {
  const { torrent, uris, options } = requestBody.body;
  
  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }
  
  // 检测是否为磁力链接
  const isMagnetLink = torrent.startsWith('magnet:');

  // 种子文件解析 info hash 并写入缓存，磁力链接跳过
  if (!isMagnetLink) {
    try {
      const metadata = parseTorrentMetadata(torrent);
      getAria2TorrentStore().saveBase64(metadata.infoHash, torrent);
    } catch (err) {
      aria2Logger.warn(
        '[Aria2-Server] 缓存种子文件失败:',
        (err as Error).message,
      );
    }
  }

  let result: string[];
  
  if (isMagnetLink) {
    // 处理磁力链接 - 使用 addUri 方法
    aria2Logger.info('[Aria2-Server] 添加磁力链接任务:', { 
      torrent: torrent.substring(0, 50) + '...', 
      uris, 
      options 
    });
    
    const magnetUris = [torrent, ...(uris || [])];
    result = await Aria2Application.engineClient.addUri({
      uris: magnetUris,
      options,
    });

    // 缓存磁力链接，种子元数据缺失时仍可重新添加
    if (result.length > 0) {
      getAria2HistoryStore().upsertTaskUris(
        result.map((gid, index) => ({
          gid,
          uris: [magnetUris[index] ?? torrent],
        })),
      );
    }

    aria2Logger.info('[Aria2-Server] 磁力链接任务添加成功');
  } else {
    // 处理种子文件 - 使用 addTorrent 方法
    aria2Logger.info('[Aria2-Server] 添加种子文件任务:', { 
      torrent: '***', 
      uris, 
      options 
    });
    
    const torrentGid = await Aria2Application.engineClient.addTorrent({
      torrent,
      uris,
      options,
    });
    if (!torrentGid) {
      throw new Error('种子任务添加未返回有效GID');
    }
    result = [torrentGid];
    
    aria2Logger.info('[Aria2-Server] 种子文件任务添加成功');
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
  
  return result;
}
