// info AgentToolCallCard — 通用工具调用外壳
import React from 'react';
import styled from 'styled-components';
import { FontSize } from '../../../../../../styles/FontSize';
import { AgentToolDisclosure } from './AgentToolDisclosure';

const CardHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  font-size: ${FontSize.Small};
  color: var(--text-primary);
  border-bottom: 1px solid var(--border-color);
  background: var(--background-secondary);
`;

const ToolIcon = styled.span`
  font-size: 14px;
`;

const ToolName = styled.span`
  font-weight: 600;
  color: var(--primary);
`;

const CardBody = styled.div`
  padding: 8px 12px;
`;

interface AgentToolCallCardProps {
  toolName: string;
  icon?: string;
  description?: string;
  args?: Record<string, unknown>;
  result?: React.ReactNode;
  defaultOpen?: boolean;
  children?: React.ReactNode;
}

export const AgentToolCallCard: React.FC<AgentToolCallCardProps> = ({
  toolName,
  icon = '🔧',
  description,
  args,
  result,
  defaultOpen = false,
  children,
}) => {
  const header = (
    <CardHeader>
      <ToolIcon>{icon}</ToolIcon>
      <ToolName>{toolName}</ToolName>
      {description && <span style={{ color: 'var(--text-secondary)', marginLeft: 4 }}>{description}</span>}
    </CardHeader>
  );

  const body = (
    <CardBody>
      {args && Object.keys(args).length > 0 && (
        <div style={{ marginBottom: 8 }}>
          {Object.entries(args).map(([key, value]) => (
            <div key={key} style={{ fontSize: FontSize.XSmall, color: 'var(--text-secondary)', marginBottom: 2 }}>
              <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{key}:</span>{' '}
              {typeof value === 'string' ? value : JSON.stringify(value)}
            </div>
          ))}
        </div>
      )}
      {result && (
        <AgentToolDisclosure title="执行结果" defaultOpen={defaultOpen}>
          {result}
        </AgentToolDisclosure>
      )}
      {children}
    </CardBody>
  );

  return (
    <AgentToolDisclosure title={header} defaultOpen>
      {body}
    </AgentToolDisclosure>
  );
};