import { LogicFuncProps } from '../../../router';
import { LTCConfigModel } from '../../../store/ltc/ltcConfig';
import type { LTCConfigType } from '../../../store/ltc/ltcConfig';

export type EditLTCConfigRequest = Omit<LTCConfigType, 'input'>;

// 编辑LTC配置（仅支持全量/部分字段更新）
type EditLTCConfigProps = LogicFuncProps<EditLTCConfigRequest, string>;

export default async function (requestData: EditLTCConfigProps) {
  const {
    requestBody: { body },
  } = requestData;

  await LTCConfigModel.update(body);

  return 'success';
}
