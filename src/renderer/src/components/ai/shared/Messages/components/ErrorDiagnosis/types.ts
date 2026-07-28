// info 错误诊断类型定义

import type { ErrorCategoryInfo } from '../ErrorBlock/ErrorBlock.types';
import type { ErrorPart } from '../../../types/parts';

// info 解决方案项
export interface Solution {
  /** 方案描述 */
  description: string;
  /** 操作按钮文本 */
  actionLabel: string;
  /** 操作类型（用于区分不同操作） */
  actionType: 'retry' | 'settings' | 'network' | 'switch_model' | 'upgrade' | 'custom';
  /** 可选的二次确认提示 */
  confirmText?: string;
}

// info 诊断结果
export interface ErrorDiagnosis {
  /** 错误分类信息 */
  category: ErrorCategoryInfo;
  /** 原始错误消息 */
  message: string;
  /** 错误码 */
  code?: string;
  /** 建议解决方案列表 */
  solutions: Solution[];
  /** 排查步骤 */
  troubleshootingSteps: string[];
  /** 时间戳 */
  timestamp: number;
}

// info 诊断面板 Props
export interface ErrorDiagnosisPanelProps {
  /** 错误 part 数据 */
  part: ErrorPart;
  /** 面板是否可见 */
  visible: boolean;
  /** 关闭面板回调 */
  onClose: () => void;
  /** 重试回调 */
  onRetry?: () => void;
}