import { Aria2Application } from '../Aria2Application';
import type {
  LegacyImportEngine,
  LegacyImportEngineProvider,
} from './types';

/** 默认引擎适配器 */
const createEngine = (): LegacyImportEngine => ({
  /**
   * 添加 HTTP 任务
   * @param input 任务参数
   * @returns 新任务 GID
   */
  async addHttp(input): Promise<string> {
    const client = Aria2Application.engineClient;
    if (!client) {
      throw new Error('legacyImport.engineUnavailable');
    }
    const gids = await client.addUri({
      uris: input.uris,
      options: input.options,
    });
    const gid = gids[0];
    if (!gid) {
      throw new Error('legacyImport.engineUnavailable');
    }
    return gid;
  },

  /**
   * 添加 BT 任务
   * @param input 任务参数
   * @returns 新任务 GID
   */
  async addTorrent(input): Promise<string> {
    const client = Aria2Application.engineClient;
    if (!client) {
      throw new Error('legacyImport.engineUnavailable');
    }
    return client.addTorrent({
      torrent: input.torrentBase64,
      options: input.options,
    });
  },

  /**
   * 激活已导入任务
   * @param gid 任务 GID
   */
  async activate(gid: string): Promise<void> {
    const client = Aria2Application.engineClient;
    if (!client) {
      throw new Error('legacyImport.engineUnavailable');
    }
    await client.resumeTask({ gid });
  },
});

/** 默认引擎提供者 */
export const defaultLegacyImportEngineProvider: LegacyImportEngineProvider =
  () => createEngine();
