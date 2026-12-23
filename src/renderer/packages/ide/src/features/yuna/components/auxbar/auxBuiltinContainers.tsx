/**
 * auxBuiltinContainers — auxbar 内置容器注册（仅 Problems）。
 *
 * 说明：Agent 对话栏是 yuna 的独立右栏，不迁入辅助侧栏（避免同一内容出现两份）；
 * 扩展 webview/tree 视图容器由视图服务运行期注册。
 */

import type { ReactNode } from 'react';
import { registerAuxViewContainer, type AuxViewProps } from '../../../../../../agent-chat/src/components/auxbar/auxViewContainerRegistry';
import { EditorProblemsSidebarSection } from '../../../../../../agent-chat/src/components/sidebar/EditorProblemsSidebarSection';
import type { EditorProblemsSidebarSectionProps } from '../../../../../../agent-chat/src/components/sidebar/EditorProblemsSidebarSection';

/** Problems 容器宿主持有的 props 注入器（宿主在挂载时安装） */
let problemsPropsProvider: (() => EditorProblemsSidebarSectionProps) | null = null;

/** 安装 Problems 容器 props 提供器（宿主装配时调用一次） */
export function installProblemsAuxPropsProvider(provider: () => EditorProblemsSidebarSectionProps): void {
  problemsPropsProvider = provider;
}

/** Problems 容器视图（复用侧栏问题分节，与侧栏数据同口径） */
function ProblemsAuxView(_props: AuxViewProps): ReactNode {
  const problemsProps = problemsPropsProvider?.();
  if (!problemsProps) {
    return null;
  }
  return <EditorProblemsSidebarSection {...problemsProps} />;
}

/** Problems 图标（主题化内联 SVG：警示三角，随 currentColor 取 --void-fg-2） */
function ProblemsIcon(): ReactNode {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
      <path d="M7.56 1.44a.5.5 0 0 1 .88 0l6.5 12.5A.5.5 0 0 1 14.5 15h-13a.5.5 0 0 1-.44-.56l6.5-12.5zM8 5.5a.5.5 0 0 0-.5.5v3a.5.5 0 0 0 1 0V6a.5.5 0 0 0-.5-.5zm0 7a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5z" />
    </svg>
  );
}

/** 内置容器是否已注册 */
let registered = false;

/** 注册内置 auxbar 容器（模块加载即生效；重复调用幂等） */
export function registerBuiltinAuxContainers(): void {
  if (registered) {
    return;
  }
  registered = true;
  registerAuxViewContainer({
    id: 'workbench.view.problems',
    title: '问题',
    icon: <ProblemsIcon />,
    render: ProblemsAuxView,
  });
}

registerBuiltinAuxContainers();
