// info trace 偏好读取模块
// info Y11 修复：提取 NodeTraceService 和 buildTelemetry 的重复偏好读取逻辑到共享模块
// info 优先级：用户显式设置（isTraceEnabled 字段） > isDevelopment 构建常量
// info 偏好未初始化时（首次启动 store 为空），fallback 为 isDevelopment
// info 这样开发环境默认开启，生产构建默认关闭，用户可显式覆盖

import { isDevelopment } from '../../../../config/config';
import { ElectronControlModel } from '../../../nodeServer/store/electron/control';
import { ElectronControlKey } from '../../../nodeServer/types/electron/control';

// info 读取 trace 启用偏好
// info getElectronControl 在 store 为空时返回 {} as ElectronControlType
// info 此时 isTraceEnabled 字段运行时为 undefined/null/空字符串，类型断言为 boolean | undefined 反映真实状态
// info Y15 修复：仅 boolean 视为用户显式设置，其他类型（undefined/null/空字符串等）fallback 为 isDevelopment
// info 原 `preference ?? isDevelopment` 用 ?? 只过滤 null/undefined，空字符串会被当成有效值返回
export function isTracePreferenceEnabled(): boolean {
  const preference = ElectronControlModel.query(
    ElectronControlKey.IsTraceEnabled,
  ) as boolean | undefined;

  // info 用户显式 true → 开启
  if (preference === true) {
    return true;
  }

  // info 用户显式 false → 关闭
  if (preference === false) {
    return false;
  }

  // info 其他值（undefined/null/空字符串等）→ fallback 为 isDevelopment
  return isDevelopment;
}
