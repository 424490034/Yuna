// info yuna 面板 props 公共空值与派生工具
import type { YunaPanelProps } from './types';

// info 嵌入面板不支持的模式（计划审批/专家团会话 UI 未承载，切过去会卡住无出口）
export const EMBEDDED_DISABLED_MODES: NonNullable<
  YunaPanelProps['composerOverlays']
>['disabledModes'] = ['plan', 'team'];

// info 空实现：宿主未承载的交互回调
export const NOOP = (): void => undefined;

// info 异步空实现：审批/输入类回调需要 Promise
export const NOOP_ASYNC = async (): Promise<void> => undefined;

// info 共享只读空集合，避免每次渲染创建新引用
export const EMPTY_STRING_SET: ReadonlySet<string> = new Set<string>();

// info 派生工作区目录名（兼容 Windows 与 POSIX 分隔符）
export function workspaceBasenameOf(pathValue: string | undefined): string {
  const normalized = (pathValue ?? '').trim().replace(/[\\/]+$/, '');
  if (!normalized) {
    return '';
  }
  const parts = normalized.split(/[\\/]/);
  return parts[parts.length - 1] ?? '';
}
