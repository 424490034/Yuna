// info AgentStatusPanel — 智能体执行状态汇总面板
// info 展示所有子智能体执行的整体状态，包括完成/失败统计、产出物列表、上下文用量等
import React, { useMemo } from 'react';
import styled from 'styled-components';
import {
  CheckCircleFilled,
  CloseCircleFilled,
  LoadingOutlined,
  FileTextOutlined,
  CodeOutlined,
} from '@ant-design/icons';
// info 设计 token
import { Radius } from '../../../../../../styles/Radius';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';

// ─── 类型定义 ─────────────────────────────────────────────

/** AgentStatusPanel Props */
export interface AgentStatusPanelProps {
  /** 所有子智能体执行状态列表 */
  agents: Array<{
    agentId: string;
    agentName: string;
    status: 'running' | 'completed' | 'failed';
    task?: string;
    error?: string;
    parts?: Record<string, unknown>[];
  }>;
}

// ─── 样式组件 ─────────────────────────────────────────────

// info 面板容器
const PanelContainer = styled.div`
  background: var(--background-secondary);
  border: 1px solid var(--border-color);
  border-radius: ${Radius.Medium};
  padding: 10px 14px;
  margin: 8px 0;
`;

// info 面板标题
const PanelTitle = styled.div`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.SemiBold};
  color: var(--text-primary);
  margin-bottom: 8px;
  display: flex;
  align-items: center;
  gap: 6px;
`;

// info 统计行容器
const StatsRow = styled.div`
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
`;

// info 统计项
const StatItem = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: ${FontSize.XSmall};
  color: var(--text-secondary);
`;

// info 统计数值
const StatValue = styled.span<{ $color?: string }>`
  font-weight: ${FontWeight.SemiBold};
  color: ${({ $color }) => $color || 'var(--text-primary)'};
`;

// info 分隔线
const Divider = styled.div`
  height: 1px;
  background: var(--border-color);
  margin: 8px 0;
`;

// info 产出物列表
const ArtifactList = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
`;

// info 产出物标签
const ArtifactTag = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 8px;
  background: var(--primary-light);
  color: var(--primary);
  border-radius: ${Radius.Full};
  font-size: ${FontSize.XXSmall};
  font-weight: ${FontWeight.Medium};
`;

// info 空状态提示
const EmptyHint = styled.div`
  font-size: ${FontSize.XSmall};
  color: var(--text-secondary);
  font-style: italic;
`;

// ─── 组件 ─────────────────────────────────────────────────

/** AgentStatusPanel — 智能体执行状态汇总面板 */
const AgentStatusPanelComponent: React.FC<AgentStatusPanelProps> = ({ agents }) => {
  // info 统计信息
  const stats = useMemo(() => {
    const total = agents.length;
    const completed = agents.filter((a) => a.status === 'completed').length;
    const failed = agents.filter((a) => a.status === 'failed').length;
    const running = agents.filter((a) => a.status === 'running').length;
    return { total, completed, failed, running };
  }, [agents]);

  // info 收集所有产出物（从 parts 中提取 text 内容）
  const artifacts = useMemo(() => {
    const items: string[] = [];
    for (const agent of agents) {
      if (agent.parts) {
        for (const part of agent.parts) {
          if (part.type === 'text') {
            const text = String((part as Record<string, unknown>).text ?? '');
            if (text.length > 0) {
              // info 提取第一行作为产出物摘要
              const firstLine = text.split('\n')[0].trim();
              if (firstLine) {
                items.push(firstLine.slice(0, 60));
              }
            }
          }
        }
      }
    }
    return items;
  }, [agents]);

  // info 没有数据时显示空状态
  if (agents.length === 0) return null;

  return (
    <PanelContainer>
      {/* 面板标题 */}
      <PanelTitle>
        <CodeOutlined style={{ fontSize: 14, color: 'var(--primary)' }} />
        执行汇总
      </PanelTitle>

      {/* 统计信息 */}
      <StatsRow>
        <StatItem>
          总计: <StatValue>{stats.total}</StatValue>
        </StatItem>
        {stats.completed > 0 && (
          <StatItem>
            <CheckCircleFilled style={{ color: 'var(--success)', fontSize: 12 }} />
            完成: <StatValue $color="var(--success)">{stats.completed}</StatValue>
          </StatItem>
        )}
        {stats.failed > 0 && (
          <StatItem>
            <CloseCircleFilled style={{ color: 'var(--error)', fontSize: 12 }} />
            失败: <StatValue $color="var(--error)">{stats.failed}</StatValue>
          </StatItem>
        )}
        {stats.running > 0 && (
          <StatItem>
            <LoadingOutlined style={{ color: 'var(--primary)', fontSize: 12 }} />
            运行中: <StatValue $color="var(--primary)">{stats.running}</StatValue>
          </StatItem>
        )}
      </StatsRow>

      {/* 产出物列表 */}
      {artifacts.length > 0 && (
        <>
          <Divider />
          <ArtifactList>
            {artifacts.map((artifact, index) => (
              <ArtifactTag key={`artifact-${index}`}>
                <FileTextOutlined style={{ fontSize: 10 }} />
                {artifact}
              </ArtifactTag>
            ))}
          </ArtifactList>
        </>
      )}

      {/* 空产出物提示 */}
      {artifacts.length === 0 && stats.completed + stats.failed === stats.total && (
        <>
          <Divider />
          <EmptyHint>暂无产出物</EmptyHint>
        </>
      )}
    </PanelContainer>
  );
};

AgentStatusPanelComponent.displayName = 'AgentStatusPanel';

export const AgentStatusPanel = React.memo(AgentStatusPanelComponent);

export default AgentStatusPanel;