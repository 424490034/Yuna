import type { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import {
  DIRECTORY_FAVORITE_LIMIT,
  DIRECTORY_HISTORY_LIMIT,
  normalizeDirectoryList,
} from '../../../../aria2/utils/directoryHistory';
import type ConfigManager from '../../../../aria2/core/ConfigManager';
import { aria2Logger } from '../../../../logger';

/** 目录偏好响应 */
export interface DirectoryPreferencesResponse {
  /** 收藏目录 */
  favorites: string[];
  /** 历史目录 */
  history: string[];
}

/** 目录偏好读取来源 */
type DirectoryPreferenceStore = Pick<
  ConfigManager,
  'getUserConfigWithDefaults'
>;

type LoadDirectoryPreferencesProps = LogicFuncProps<
  Record<string, never>,
  DirectoryPreferencesResponse
>;

/**
 * 读取目录偏好
 * 仅访问用户配置，不依赖下载引擎状态
 * @param store 配置管理器
 * @returns 目录偏好
 */
export const readDirectoryPreferences = (
  store: DirectoryPreferenceStore,
): DirectoryPreferencesResponse => {
  const user = store.getUserConfigWithDefaults();
  return {
    favorites: normalizeDirectoryList(
      user['favorite-directories'],
      DIRECTORY_FAVORITE_LIMIT,
    ),
    history: normalizeDirectoryList(
      user['history-directories'],
      DIRECTORY_HISTORY_LIMIT,
    ),
  };
};

/**
 * 读取收藏与历史目录
 * @param _props 请求参数
 * @returns 目录偏好
 */
export default async function loadDirectoryPreferences(
  _props: LoadDirectoryPreferencesProps,
): Promise<DirectoryPreferencesResponse> {
  aria2Logger.info('[Aria2-Server] 读取目录偏好');
  const store = Aria2Application.configManager;
  if (!store) {
    throw new Error('Aria2配置管理器未初始化');
  }
  return readDirectoryPreferences(store);
}
