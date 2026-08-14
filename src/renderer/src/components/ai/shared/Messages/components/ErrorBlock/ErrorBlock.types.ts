// info ErrorBlock 类型定义 - 错误分类与组件 Props
import type { ErrorPart } from '../../../types/parts';

/** 错误分类枚举 - 网络/超时/模型/配额/审核/中断/认证/服务端/未知 */
export type ErrorCategory = 'network' | 'timeout' | 'model' | 'quota' | 'moderation' | 'interrupt' | 'auth' | 'server' | 'unknown';

/** 错误分类信息 - 分类标识、标签、图标、是否可重试 */
export interface ErrorCategoryInfo {
  /** 分类标识 */
  category: ErrorCategory;
  /** 分类中文名称 */
  label: string;
  /** 分类图标名称（antd 图标映射键） */
  icon: 'wifi' | 'clock' | 'robot' | 'stop' | 'safety' | 'pause' | 'warning';
  /** 是否可重试 */
  retryable: boolean;
}

/** ErrorBlock Props */
export interface ErrorBlockProps {
  /** 错误 part 数据 */
  part: ErrorPart;
  /** 重试回调 */
  onRetry?: () => void;
}

/** MessageErrorBoundary Props */
export interface MessageErrorBoundaryProps {
  /** 子组件 */
  children: React.ReactNode;
  /** 消息 ID（用于日志追踪） */
  messageId?: string;
  /** 重试回调 */
  onRetry?: () => void;
}

/** MessageErrorBoundary State */
export interface MessageErrorBoundaryState {
  /** 是否捕获到错误 */
  hasError: boolean;
  /** 错误对象 */
  error: Error | null;
}
