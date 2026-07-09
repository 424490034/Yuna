import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/**
 * 保存偏好设置请求参数
 */
export interface SavePreferenceRequest {
  preferences: Record<string, unknown>;
}

type SavePreferenceProps = LogicFuncProps<
  SavePreferenceRequest,
  void
>;

/**
 * 保存用户偏好设置
 * 保存用户的Aria2偏好配置到本地存储
 */
export default async function savePreference({
  source: _source,
  requestBody,
  responseBody: _responseBody,
}: SavePreferenceProps): Promise<void> {
  const { preferences } = requestBody.body;
  aria2Logger.info('[Aria2-Server] 开始保存Aria2偏好设置:', preferences);

  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }

  await Aria2Application.savePreference(preferences);

  aria2Logger.info('[Aria2-Server] Aria2偏好设置保存成功');
}
