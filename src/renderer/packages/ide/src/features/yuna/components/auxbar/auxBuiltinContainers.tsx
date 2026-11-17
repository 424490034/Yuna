/**
 * auxBuiltinContainers — auxbar 内置容器登记（Agent 迁入：包装接入，不改 AgentRightSidebar 原文件）。
 */

import type { ReactNode } from 'react';
import { registerAuxViewContainer, type AuxViewProps } from './auxViewContainerRegistry';
import { AgentRightSidebar } from '../sidebar/AgentRightSidebar';
import type { AgentRightSidebarProps } from '../sidebar/AgentRightSidebar';
import { EditorProblemsSidebarSection } from '../sidebar/EditorProblemsSidebarSection';
import type { EditorProblemsSidebarSectionProps } from '../sidebar/EditorProblemsSidebarSection';

/** Agent 容器宿主持有的 props 注入器（宿主在挂载时安装） */
let agentPropsProvider: (() => AgentRightSidebarProps) | null = null;

/** 安装 Agent 容器 props 提供器（宿主装配时调用一次） */
export function installAgentAuxPropsProvider(provider: () => AgentRightSidebarProps): void {
  agentPropsProvider = provider;
}

/** Problems 容器宿主持有的 props 注入器（宿主在挂载时安装） */
let problemsPropsProvider: (() => EditorProblemsSidebarSectionProps) | null = null;

/** 安装 Problems 容器 props 提供器（宿主装配时调用一次） */
export function installProblemsAuxPropsProvider(provider: () => EditorProblemsSidebarSectionProps): void {
  problemsPropsProvider = provider;
}

/** Agent 容器视图（转发宿主注入的 props 到原组件） */
function AgentAuxView(_props: AuxViewProps): ReactNode {
  const agentProps = agentPropsProvider?.();
  if (!agentProps) {
    return null;
  }
  return <AgentRightSidebar {...agentProps} />;
}

/** Problems 容器视图（复用侧栏问题分节，与侧栏数据同源） */
function ProblemsAuxView(_props: AuxViewProps): ReactNode {
  const problemsProps = problemsPropsProvider?.();
  if (!problemsProps) {
    return null;
  }
  return <EditorProblemsSidebarSection {...problemsProps} />;
}

/** 登记内置容器（Agent 首位；幂等） */
let registered = false;

/** 登记内置 auxbar 容器（模块加载即生效；重复调用幂等） */
export function registerBuiltinAuxContainers(): void {
  if (registered) {
    return;
  }
  registered = true;
  registerAuxViewContainer({
    id: 'workbench.view.agent',
    title: 'Agent',
    icon: '✳',
    render: AgentAuxView,
  });
  registerAuxViewContainer({
    id: 'workbench.view.problems',
    title: 'Problems',
    icon: '⚠',
    render: ProblemsAuxView,
  });
}

registerBuiltinAuxContainers();
