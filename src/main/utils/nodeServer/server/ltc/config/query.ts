import { LTCConfigModel } from '../../../store/ltc/ltcConfig';
import type { LTCConfigType } from '../../../store/ltc/ltcConfig';

export type LTCConfigQueryResponse = LTCConfigType;

// 查询LTC配置
export default async function (): Promise<LTCConfigQueryResponse> {
  const data = await LTCConfigModel.query();
  return data;
}
