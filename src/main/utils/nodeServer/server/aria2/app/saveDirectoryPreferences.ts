import type { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import {
  DIRECTORY_FAVORITE_LIMIT,
  DIRECTORY_HISTORY_LIMIT,
  normalizeDirectoryList,
} from '../../../../aria2/utils/directoryHistory';
import type ConfigManager from '../../../../aria2/core/ConfigManager';
import { aria2Logger } from '../../../../logger';
import { readDirectoryPreferences } from './loadDirectoryPreferences';
import type { DirectoryPreferencesResponse } from './loadDirectoryPreferences';

/** 保存目录偏好请求 */
export interface SaveDirectoryPreferencesRequest {
  /** 收藏目录 */
  favorites?: string[];
  /** 历史目录 */
  history?: string[];
}

/** 保存目录偏好响应 */
export type SaveDirectoryPreferencesResponse = DirectoryPreferencesResponse;

/** 目录偏好写入来源 */
type DirectoryPreferenceStore = Pick<
  ConfigManager,
  'getUserConfigWithDefaults' | 'setUserConfig'
>;

type SaveDirectoryPreferencesProps = LogicFuncProps<
  SaveDirectoryPreferencesRequest,
  SaveDirectoryPreferencesResponse
>;

/**
 * 校验列表字段类型
 * @param value 字段值
 * @param field 字段名
 */
const assertListField = (value: unknown, field: string): void => {
  if (value !== undefined && !Array.isArray(value)) {
    throw new Error(`${field} 必须为字符串数组`);
  }
};

/**
 * 保存收藏与历史目录
 * 未传入的字段保持原值，传入字段统一过滤空值与重复项
 * @param props 请求参数
 * @returns 保存后的目录偏好
 */
export default async function saveDirectoryPreferences({
  requestBody,
}: SaveDirectoryPreferencesProps): Promise<SaveDirectoryPreferencesResponse> {
  const store: DirectoryPreferenceStore | undefined =
    Aria2Application.configManager;
  if (!store) {
    throw new Error('Aria2配置管理器未初始化');
  }
  const body = requestBody.body ?? {};
  assertListField(body.favorites, 'favorites');
  assertListField(body.history, 'history');

  const current = readDirectoryPreferences(store);
  const favorites =
    body.favorites === undefined
      ? current.favorites
      : normalizeDirectoryList(body.favorites, DIRECTORY_FAVORITE_LIMIT);
  const history =
    body.history === undefined
      ? current.history
      : normalizeDirectoryList(body.history, DIRECTORY_HISTORY_LIMIT);

  if (body.favorites !== undefined) {
    store.setUserConfig('favorite-directories', favorites);
  }
  if (body.history !== undefined) {
    store.setUserConfig('history-directories', history);
  }

  aria2Logger.info('[Aria2-Server] 保存目录偏好:', {
    favorites: favorites.length,
    history: history.length,
  });
  return { favorites, history };
}
