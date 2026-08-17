// info 编码 CLI 工具侧边栏组件
// info 编码 CLI 工具侧栏（工具切换 + 安装状态标签）
// info 差异：无 toMeta 转换（CLI_TOOLS 自带中文 label/图标），无虚拟登录条目摘要
import type { ReactNode } from 'react';
import styled from 'styled-components';
import { LoadingOutlined } from '@ant-design/icons';
import { CodeCli } from '../../../../../../../../../shared/types/codeCli';
import { Color } from '../../../../../../../styles/Color';
import { FontSize } from '../../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../../styles/FontWeight';
import type { CliToolOption, VersionStatus } from '../types';

// info 侧边栏接口
export interface CodeCliSidebarProps {
  // info 工具选项列表
  tools: readonly CliToolOption[];
  // info 当前选中的工具
  selectedCliTool: CodeCli;
  // info 切换工具回调
  onSelectTool: (tool: CodeCli) => void;
  // info 工具版本状态表
  statuses: Record<string, VersionStatus>;
  // info 安装中的工具集合
  installingTools: Set<string>;
  // info 升级中的工具集合
  upgradingTools: Set<string>;
  // info 工具启用模型摘要（如 "anthropic / claude-sonnet-4"）
  providerSummaries: Record<string, string>;
}

// info 侧边栏容器（左侧固定宽度，右侧分隔线）
const SidebarWrapper = styled.div`
  display: flex;
  flex-direction: column;
  width: 240px;
  flex-shrink: 0;
  border-right: 1px solid ${Color.BorderColorTwo};
  overflow: hidden;
`;

// info 工具列表滚动容器
const ToolList = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 12px;
`;

// info 单个工具项按钮（选中态高亮；项间留白避免紧贴）
const ToolItem = styled.button<{ $selected?: boolean }>`
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  margin-bottom: 6px;
  padding: 10px 12px;
  border: none;
  border-radius: 10px;
  background: ${({ $selected }) => ($selected ? Color.PrimaryLight : Color.Transparent)};
  cursor: pointer;
  text-align: left;
  transition: background 0.2s;

  &:hover {
    background: ${({ $selected }) => ($selected ? Color.PrimaryLight : Color.BackgroundSecondary)};
  }
`;

// info 工具图标容器
const ToolIcon = styled.span`
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 32px;
  height: 32px;
  color: ${Color.Primary};
  font-size: ${FontSize.Large};
`;

// info 名称与摘要文本区
const ToolText = styled.span`
  flex: 1;
  min-width: 0;
`;

// info 工具名称
const ToolName = styled.span`
  display: block;
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

// info 状态文本（未安装 / 安装中）
const StatusText = styled.span`
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
  font-size: ${FontSize.XSmall};
  color: ${Color.TextSecondary};
  white-space: nowrap;
`;

// info 模型摘要文本
const ModelSummary = styled.span`
  display: block;
  margin-top: 4px;
  font-size: ${FontSize.XXSmall};
  font-family: monospace;
  color: ${Color.TextSecondary};
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

// info 空列表提示
const EmptyText = styled.div`
  padding: 32px 0;
  text-align: center;
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
`;

// info 渲染侧边栏状态标签（安装中 / 未安装）
function renderStatusTag(status: VersionStatus | undefined, isBusy: boolean): ReactNode | null {
  // info 安装/升级中显示加载提示
  if (isBusy) {
    return (
      <StatusText>
        <LoadingOutlined spin />
        安装中
      </StatusText>
    );
  }
  // info 未安装显示提示
  if (status && !status.installed) {
    return <StatusText>未安装</StatusText>;
  }
  return null;
}

/** 编码 CLI 工具侧边栏组件 */
export function CodeCliSidebar({
  tools,
  selectedCliTool,
  onSelectTool,
  statuses,
  installingTools,
  upgradingTools,
  providerSummaries,
}: CodeCliSidebarProps) {
  return (
    <SidebarWrapper>
      <ToolList>
        {tools.length === 0 ? (
          <EmptyText>暂无可用的 CLI 工具</EmptyText>
        ) : (
          tools.map((tool) => {
            // info 当前工具选中态
            const isSelected = selectedCliTool === tool.value;
            // info 工具安装/升级忙态
            const isBusy = installingTools.has(tool.value) || upgradingTools.has(tool.value);
            // info 工具模型摘要
            const summary = providerSummaries[tool.value];
            // info 工具图标组件
            const Icon = tool.icon;
            return (
              <ToolItem
                key={tool.value}
                type="button"
                $selected={isSelected}
                onClick={() => onSelectTool(tool.value)}
              >
                <ToolIcon>
                  <Icon />
                </ToolIcon>
                <ToolText>
                  <ToolName>{tool.label}</ToolName>
                  {summary && <ModelSummary>{summary}</ModelSummary>}
                </ToolText>
                {renderStatusTag(statuses[tool.value], isBusy)}
              </ToolItem>
            );
          })
        )}
      </ToolList>
    </SidebarWrapper>
  );
}
