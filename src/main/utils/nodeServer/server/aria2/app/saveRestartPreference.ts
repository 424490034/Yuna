import type { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';
import { sanitizeRestartSettings } from '../../../../aria2/utils/restartSettings';

/** 保存重启配置请求 */
export interface SaveRestartPreferenceRequest {
  /** 系统配置 */
  system: Record<string, unknown>;
}

/** 保存重启配置响应 */
export interface SaveRestartPreferenceResponse {
  /** 是否需要重启引擎 */
  restartRequired: boolean;
}

type SaveRestartPreferenceProps = LogicFuncProps<
  SaveRestartPreferenceRequest,
  SaveRestartPreferenceResponse
>;

/**
 * 保存需要重启引擎才能生效的系统配置
 * 仅允许端口类配置，避免绕过运行时安全限制
 * @param props 请求参数
 * @returns 保存结果
 */
export default async function saveRestartPreference({
  requestBody,
}: SaveRestartPreferenceProps): Promise<SaveRestartPreferenceResponse> {
  if (!Aria2Application.configManager) {
    throw new Error('Aria2配置管理器未初始化');
  }
  const updates = sanitizeRestartSettings(
    requestBody.body.system ?? {},
  );
  if (Object.keys(updates).length === 0) {
    throw new Error('没有可保存的重启配置');
  }
  Aria2Application.configManager.setSystemConfig(updates);
  aria2Logger.info('[Aria2-Server] 保存重启配置:', updates);
  return { restartRequired: true };
}
