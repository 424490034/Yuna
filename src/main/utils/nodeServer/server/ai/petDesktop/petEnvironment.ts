/**
 * petEnvironment — 桌宠环境天气入口
 *
 * 薄壳：解析 fresh 参数 → 调 petWeather 拉取（含 30 分钟缓存）→ 回环境信息。
 */
import { LogicFuncProps } from '../../../router';
import { getEnvironment } from '../../../../petDesktop/petWeather';
import type { EnvInfo } from '../../../../petDesktop/petWeather';

/** 请求体：fresh 为真时跳过缓存 */
type PetEnvironmentProps = LogicFuncProps<EnvInfo, { fresh?: boolean }>;

/** /ai/petDesktop/environment 入口：返回城市与实况天气 */
export default async (requestData: PetEnvironmentProps): Promise<EnvInfo> => {
  const {
    requestBody: { body },
  } = requestData;
  return getEnvironment({ fresh: body?.fresh === true });
};
