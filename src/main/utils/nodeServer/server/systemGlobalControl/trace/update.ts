// info 开启/关闭 OTel 链路追踪（生产构建也可启用）
import { z } from 'zod';
import { LogicFuncProps } from '../../../router';
import { fieldVerify } from '../../../utils/fieldVerify';
import { ElectronControlModel } from '../../../store/electron/control';
import { getNodeTraceService } from '../../../../aiRuntime/observability';

export type UpdateTraceRequest = {
  isTraceEnabled: boolean;
};

type UpdateTraceProps = LogicFuncProps<void, UpdateTraceRequest>;

// info 字段检验
const fieldTraceEnabled = z.object({
  isTraceEnabled: z.boolean(),
});

export default async function (requestData: UpdateTraceProps) {
  const {
    requestBody: { body },
  } = requestData;

  const verifyData = fieldVerify<UpdateTraceRequest>(fieldTraceEnabled, body);

  // info 更新偏好持久化
  await ElectronControlModel.update(verifyData);

  // info 即时生效：根据新偏好激活/停用 tracer
  // info 开启时调用 init（幂等，已初始化则 no-op）
  // info 关闭时调用 shutdown（flush 未写入的 span 并释放资源）
  const nodeTraceService = getNodeTraceService();
  if (verifyData.isTraceEnabled) {
    await nodeTraceService.init();
  } else {
    await nodeTraceService.shutdown();
  }

  return 'success';
}
