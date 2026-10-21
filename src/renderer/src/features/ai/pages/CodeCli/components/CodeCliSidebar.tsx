// info 编码 CLI 工具侧边栏组件
// info 编码 CLI 工具侧栏（工具切换 + 安装状态标签）
// info 差异：无 toMeta 转换（CLI_TOOLS 自带中文 label/图标），无虚拟登录条目摘要
import type { ReactNode } from 'react';
import styled from 'styled-components';
import { LoadingOutlined, StarFilled, StarOutlined } from '@ant-design/icons';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import type { CliToolOption, VersionStatus } from '../types';

// info 侧边栏接口
export interface CodeCliSidebarProps {
  // info 工具选项列表
  tools: readonly CliToolOption[];
  // info 当前选中的工具
  selectedCliTool: string;
  // info 切换工具回调
  onSelectTool: (tool: string) => void;
  // info 已固定的工具 id 列表
  pinnedTools: readonly string[];
  // info 切换固定状态回调
  onTogglePin: (tool: string) => void;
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

// info 固定区标题
const PinnedTitle = styled.div`
  padding: 0 4px 8px;
  font-size: ${FontSize.XXSmall};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextSecondary};
  letter-spacing: 0.04em;
`;

// info 固定区与全部工具之间的分隔线
const SectionDivider = styled.div`
  height: 1px;
  margin: 6px 4px 12px;
  background: ${Color.BorderColorTwo};
`;

// info 固定开关按钮（阻止冒泡，避免触发工具切换）
const PinButton = styled.span<{ $active?: boolean }>`
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 20px;
  height: 20px;
  border-radius: 4px;
  color: ${({ $active }) => ($active ? Color.Primary : Color.TextSecondary)};
  font-size: ${FontSize.Small};
  opacity: ${({ $active }) => ($active ? 1 : 0.5)};

  &:hover {
    opacity: 1;
    background: ${Color.BackgroundSecondary};
  }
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
  pinnedTools,
  onTogglePin,
  statuses,
  installingTools,
  upgradingTools,
  providerSummaries,
}: CodeCliSidebarProps) {
  // info 固定项对应的工具（过滤已不存在的固定项，保持顺序与固定顺序一致）
  const pinnedToolOptions = pinnedTools
    .map((toolId) => tools.find((tool) => tool.value === toolId))
    .filter((tool): tool is CliToolOption => tool !== undefined);

  // info 渲染单个工具项（固定区与全部列表共用）
  const renderToolItem = (tool: CliToolOption) => {
    // info 当前工具选中态
    const isSelected = selectedCliTool === tool.value;
    // info 工具安装/升级忙态
    const isBusy = installingTools.has(tool.value) || upgradingTools.has(tool.value);
    // info 工具模型摘要
    const summary = providerSummaries[tool.value];
    // info 是否已固定
    const isPinned = pinnedTools.includes(tool.value);
    // info 工具图标组件
    const Icon = tool.icon;
    return (
      <ToolItem
        key={tool.value}
        type="button"
        data-tool-row={tool.value}
        $selected={isSelected}
        aria-selected={isSelected}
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
        <PinButton
          role="button"
          tabIndex={0}
          aria-label={isPinned ? '取消固定' : '固定到快捷入口'}
          aria-pressed={isPinned}
          $active={isPinned}
          onClick={(event) => {
            // info 阻止冒泡：固定操作不触发工具切换
            event.stopPropagation();
            onTogglePin(tool.value);
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            event.stopPropagation();
            onTogglePin(tool.value);
          }}
        >
          {isPinned ? <StarFilled /> : <StarOutlined />}
        </PinButton>
      </ToolItem>
    );
  };

  return (
    <SidebarWrapper>
      <ToolList>
        {tools.length === 0 ? (
          <EmptyText>暂无可用的 CLI 工具</EmptyText>
        ) : (
          <>
            {pinnedToolOptions.length > 0 && (
              <>
                <PinnedTitle>已固定</PinnedTitle>
                {pinnedToolOptions.map(renderToolItem)}
                <SectionDivider />
              </>
            )}
            {tools.map(renderToolItem)}
          </>
        )}
      </ToolList>
    </SidebarWrapper>
  );
}
