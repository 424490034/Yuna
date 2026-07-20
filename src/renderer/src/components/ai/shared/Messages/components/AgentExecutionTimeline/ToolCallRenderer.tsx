// info ToolCallRenderer — 工具调用渲染器
// info 在时间线中展示子智能体的工具调用事件，包含工具名称徽标、参数展示和加载状态
import React, { useMemo, useState } from 'react';
import styled from 'styled-components';
import { ToolOutlined, LoadingOutlined, DownOutlined, RightOutlined } from '@ant-design/icons';
// info 设计 token
import { Radius } from '../../../../../../styles/Radius';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';
import { FontFamily } from '../../../../../../styles/FontFamily';

// info ToolCallRenderer Props
export interface ToolCallRendererProps {
  // info 工具名称
  toolName: string;
  // info 工具参数
  args: Record<string, unknown>;
  // info 是否正在流式输出
  isStreaming?: boolean;
}

// info 工具调用行容器
const ToolCallRow = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 0;
`;

// info 工具名称行（图标 + 徽标 + 加载指示器）
const ToolHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
`;

// info 工具名称徽标
const ToolBadge = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  background: var(--primary);
  color: #fff;
  border-radius: ${Radius.Full};
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
`;

// info 展开/折叠按钮
const CollapseButton = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  background: transparent;
  border: none;
  color: var(--text-secondary);
  cursor: pointer;
  font-size: ${FontSize.XSmall};
  padding: 2px 4px;

  &:hover {
    color: var(--primary);
  }
`;

// info 参数区域容器
const ArgsContainer = styled.div`
  margin-left: 20px;
  padding: 6px 8px;
  background: var(--background-secondary);
  border-radius: ${Radius.Medium};
  border: 1px solid var(--border-color);
`;

// info 参数行
const ArgRow = styled.div`
  display: flex;
  gap: 6px;
  padding: 2px 0;
  font-size: ${FontSize.XSmall};
`;

// info 参数键名
const ArgKey = styled.span`
  color: var(--primary);
  font-weight: ${FontWeight.Medium};
  white-space: nowrap;
`;

// info 参数值
const ArgValue = styled.span`
  color: var(--text-primary);
  word-break: break-all;
  font-family: ${FontFamily.Mono};
`;

// info ToolCallRenderer 组件
// info 渲染工具调用信息：工具名称徽标 + 可折叠参数列表 + 流式加载指示
const ToolCallRendererComponent: React.FC<ToolCallRendererProps> = ({ toolName, args, isStreaming }) => {
  // info 参数展开/折叠状态
  const [expanded, setExpanded] = useState(false);

  // info 参数列表，转为可渲染的键值对数组
  const argEntries = useMemo(() => {
    return Object.entries(args).filter(([, v]) => v !== undefined && v !== null);
  }, [args]);

  // info 是否有参数需要展示
  const hasArgs = argEntries.length > 0;

  return (
    <ToolCallRow>
      {/* 工具名称行 */}
      <ToolHeader>
        <ToolBadge>
          <ToolOutlined />
          {toolName}
        </ToolBadge>
        {isStreaming && <LoadingOutlined style={{ color: 'var(--primary)', fontSize: 12 }} />}
        {hasArgs && (
          <CollapseButton onClick={() => setExpanded((prev) => !prev)}>
            {expanded ? <DownOutlined /> : <RightOutlined />}
            参数
          </CollapseButton>
        )}
      </ToolHeader>

      {/* 可折叠参数区域 */}
      {hasArgs && expanded && (
        <ArgsContainer>
          {argEntries.map(([key, value]) => (
            <ArgRow key={key}>
              <ArgKey>{key}:</ArgKey>
              <ArgValue>{String(value)}</ArgValue>
            </ArgRow>
          ))}
        </ArgsContainer>
      )}
    </ToolCallRow>
  );
};

ToolCallRendererComponent.displayName = 'ToolCallRenderer';

export const ToolCallRenderer = React.memo(ToolCallRendererComponent);

export default ToolCallRenderer;