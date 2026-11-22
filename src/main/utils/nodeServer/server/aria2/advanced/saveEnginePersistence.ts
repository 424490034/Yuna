import type { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';
import { validateHistoryLimit } from '../../../../aria2/advanced/historyRetention';

/** 保存持久化设置请求 */
export interface SaveEnginePersistenceRequest {
  /** 是否启用 sqlite3 持久化 */
  enabled: boolean;
  /** 历史记录上限 */
  historyLimit: number;
}

/** 保存持久化设置响应 */
export interface SaveEnginePersistenceResponse {
  /** 是否启用 sqlite3 持久化 */
  enabled: boolean;
  /** 历史记录上限 */
  historyLimit: number;
  /** 是否已立即应用到运行中的引擎 */
  applied: boolean;
}

type SaveEnginePersistenceProps = LogicFuncProps<
  SaveEnginePersistenceRequest,
  SaveEnginePersistenceResponse
>;

/**
 * 保存引擎持久化设置
 * 写入用户配置后重启引擎，使启动参数与历史清理上限生效
 */
export default async function saveEnginePersistence({
  requestBody,
}: SaveEnginePersistenceProps): Promise<SaveEnginePersistenceResponse> {
  const configManager = Aria2Application.configManager;
  if (!configManager) {
    throw new Error('Aria2配置管理器未初始化');
  }

  const { enabled, historyLimit } = requestBody.body;
  if (typeof enabled !== 'boolean') {
    throw new Error('持久化开关必须为布尔值');
  }
  const validation = validateHistoryLimit(historyLimit);
  if (!validation.ok || validation.value === undefined) {
    throw new Error(validation.error ?? '历史记录上限无效');
  }

  const supported =
    Aria2Application.engine?.getCapabilities().hasSqlitePersistence ?? true;
  if (enabled && !supported) {
    throw new Error('当前引擎不支持 SQLite 持久化');
  }

  configManager.setUserConfig({
    'engine-sqlite3-persistence': enabled,
    'engine-sqlite3-history-limit': validation.value,
  });
  Aria2Application.engine?.setPersistenceSettings({
    ...Aria2Application.getEnginePersistenceSettings(),
    sqlite3Persistence: enabled,
    sqlite3HistoryLimit: validation.value,
  });

  const running = Aria2Application.isRunning();
  if (running) {
    await Aria2Application.restartEngine();
  }

  aria2Logger.info('[Aria2-Server] 保存引擎持久化设置:', {
    enabled,
    historyLimit: validation.value,
    applied: running,
  });

  return {
    enabled,
    historyLimit: validation.value,
    applied: running,
  };
}
