// info 上下文项目栏：展示当前项目标签，提供切换入口与可见失败提示
import React, { useCallback, useState } from 'react';
import styled from 'styled-components';
import { Color } from '../../../styles/Color';
import { FontSize } from '../../../styles/FontSize';
import { FontWeight } from '../../../styles/FontWeight';
import { Spacing } from '../../../styles/Spacing';

// info 项目栏根容器：标签与按钮同行，错误换行占满
const ProjectBar = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: ${Spacing.XS} ${Spacing.SM};
  min-width: 0;
`;

// info 项目标签
const ProjectLabel = styled.span`
  overflow: hidden;
  flex: 1;
  min-width: 0;
  color: ${Color.EdgeWhiteAlpha55};
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// info 切换项目按钮
const SwitchButton = styled.button`
  flex-shrink: 0;
  height: 22px;
  padding: 0 ${Spacing.SM};
  border: 1px solid ${Color.EdgeWhiteAlpha15};
  border-radius: 4px;
  background: transparent;
  color: ${Color.EdgeWhiteAlpha45};
  cursor: pointer;
  font-size: ${FontSize.XSmall};
  white-space: nowrap;

  &:hover:not(:disabled) {
    border-color: ${Color.Primary};
    color: ${Color.White};
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.6;
  }
`;

// info 项目切换失败提示
const ProjectError = styled.span`
  width: 100%;
  color: ${Color.TextRed};
  font-size: ${FontSize.XSmall};
`;

// info 项目栏 Props
export interface ContextProjectBarProps {
  // info 当前项目标签（null 时显示未绑定）
  projectLabel: string | null;
  // info 外部切换进行中
  projectBusy?: boolean;
  // info 外部切换失败原因
  projectError?: string | null;
  // info 切换项目回调
  onSelectProject?: () => void | Promise<void>;
}

// info 项目栏：切换期间禁用按钮，失败就地展示
export const ContextProjectBar: React.FC<ContextProjectBarProps> = ({
  projectLabel,
  projectBusy = false,
  projectError = null,
  onSelectProject,
}) => {
  // info 本地切换进行中状态（防止连续点击）
  const [switching, setSwitching] = useState(false);
  // info 本地切换失败提示
  const [localError, setLocalError] = useState<string | null>(null);

  // info 触发切换：异步期间 loading + 禁用，失败给出可见提示
  const handleSelect = useCallback(async () => {
    if (!onSelectProject || switching || projectBusy) {
      return;
    }
    setLocalError(null);
    setSwitching(true);
    try {
      await onSelectProject();
    } catch {
      setLocalError('切换项目失败，请重试');
    } finally {
      setSwitching(false);
    }
  }, [onSelectProject, projectBusy, switching]);

  // info 本地与外部忙碌态取并集
  const busy = switching || projectBusy;
  // info 外部失败优先，其次本地失败
  const visibleError = projectError ?? localError;

  return (
    <ProjectBar>
      <ProjectLabel title={projectLabel ?? undefined}>
        项目：{projectLabel ?? '未绑定项目'}
      </ProjectLabel>
      <SwitchButton
        type="button"
        disabled={busy || !onSelectProject}
        aria-busy={busy}
        onClick={() => {
          void handleSelect();
        }}
      >
        {busy ? '切换中…' : '切换项目'}
      </SwitchButton>
      {visibleError ? <ProjectError role="alert">{visibleError}</ProjectError> : null}
    </ProjectBar>
  );
};
