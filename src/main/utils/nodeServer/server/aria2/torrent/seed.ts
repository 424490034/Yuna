import path from 'node:path';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { updateDirectoryHistory } from '../../../../aria2/utils/directoryHistory';

/** 做种参数 */
export interface SeedTorrentParams {
  /** 种子文件字节 */
  bytes: Buffer;
  /** 来源绝对路径 */
  sourcePath: string;
}

/**
 * 使用现有种子添加流程开始做种
 * @param params 做种参数
 */
export const seedTorrent = async (params: SeedTorrentParams): Promise<void> => {
  const client = Aria2Application.engineClient;
  if (!client) {
    throw new Error('Aria2 引擎客户端未初始化');
  }
  const directory = path.dirname(params.sourcePath);
  await client.addTorrent({
    torrent: params.bytes.toString('base64'),
    options: { dir: directory },
  });
  const configManager = Aria2Application.configManager;
  if (configManager) {
    const history =
      (configManager.getUserConfig('history-directories') as
        | string[]
        | undefined) ?? [];
    configManager.setUserConfig(
      'history-directories',
      updateDirectoryHistory(history, directory),
    );
  }
};
