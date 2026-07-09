// info Span 详情面板 — 顶部展示基本信息行，下方 tab 切换 inputs/outputs/raw
// info 对齐 cherry-studio SpanDetail.tsx
// info 差异：用 antd Tabs + styled-components 替换 cherry-studio/ui + tailwind；用 SpanCodeViewer 替换 CodeViewer
import React, { useMemo, useState } from 'react';
import styled from 'styled-components';
import { Button, Tabs } from 'antd';
import { ArrowLeftOutlined } from '@ant-design/icons';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import { SpanCodeViewer } from './SpanCodeViewer';
import { buildSpanView, type SpanDetailRow, type SpanTab } from '../utils/presenters';
import type { TraceNode } from '../types/traceNode';
import { convertTime, formatDate } from '../utils/formatTime';

export interface SpanDetailProps {
  // info 当前选中的节点
  node: TraceNode;
  // info 返回列表回调
  onShowList: (input: boolean) => void;
}

const Wrapper = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  min-width: 0;
  overflow: hidden;
  padding: 12px;
  font-size: ${FontSize.Small};
`;

const Header = styled.div`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
  flex-shrink: 0;
`;

const HeaderInfo = styled.div`
  min-width: 0;
`;

const HeaderTitle = styled.div`
  font-weight: ${FontWeight.Bold};
  color: ${Color.TextColor};
  font-size: ${FontSize.Medium};
`;

const HeaderSubtitle = styled.div`
  margin-top: 4px;
  color: ${Color.TextSecondary};
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

const FieldGroup = styled.div`
  margin-bottom: 12px;
  flex-shrink: 0;
  overflow: hidden;
  border-radius: 6px;
  border: 1px solid ${Color.BorderColorTwo};
  background: ${Color.BackgroundSecondary};
`;

const FieldRow = styled.div`
  display: flex;
  align-items: flex-start;
  padding: 8px 12px;
  border-top: 1px solid ${Color.BorderColorTwo};

  &:first-child {
    border-top: none;
  }
`;

const FieldLabel = styled.div`
  min-width: 96px;
  max-width: 128px;
  flex-shrink: 0;
  font-weight: ${FontWeight.Regular};
  color: ${Color.TextSecondary};
  font-size: ${FontSize.Small};
`;

const FieldValue = styled.div`
  min-width: 0;
  flex: 1;
  word-break: break-word;
  color: ${Color.TextColor};
  font-size: ${FontSize.Small};
`;

const TabsWrapper = styled.div`
  display: flex;
  flex-direction: column;
  min-height: 0;
  flex: 1;
  overflow: hidden;
  gap: 8px;
`;

const TabContentWrapper = styled.div`
  min-height: 0;
  flex: 1;
  overflow: hidden;
  border-radius: 6px;
  border: 1px solid ${Color.BorderColorTwo};
  background: ${Color.BackgroundPrimary};
`;

const SpanDetail: React.FC<SpanDetailProps> = ({ node, onShowList }) => {
  const [activeTab, setActiveTab] = useState<string>('inputs');

  // info 派发到对应 presenter 构建视图
  const view = useMemo(() => buildSpanView(node), [node]);
  const { tabs } = view;

  // info 切换 span 时若当前 tab 不存在则回退到第一个
  const safeTab = tabs.some((tab) => tab.value === activeTab)
    ? activeTab
    : (tabs[0]?.value ?? 'inputs');

  // info 同步派生 tab 内容（避免上次 tab 内容残留）
  const { content, contentLanguage } = useMemo(
    () => formatTabData(node, tabs, safeTab),
    [node, tabs, safeTab],
  );

  const usedTime = convertTime((node.endTime || Date.now()) - node.startTime);

  const rows: SpanDetailRow[] = [
    { label: 'ID', value: node.id },
    { label: '名称', value: node.name },
    { label: '标签', value: String(node.attributes?.tags || '') },
    { label: '开始时间', value: formatDate(node.startTime) },
    { label: '结束时间', value: formatDate(node.endTime) },
    { label: '耗时', value: usedTime },
    ...view.rows,
  ];

  const tabItems = tabs.map((tab) => ({
    key: tab.value,
    label: tab.label,
  }));

  return (
    <Wrapper>
      <Header>
        <HeaderInfo>
          <HeaderTitle>Span 详情</HeaderTitle>
          <HeaderSubtitle>{node.name}</HeaderSubtitle>
        </HeaderInfo>
        <Button
          type="text"
          size="small"
          icon={<ArrowLeftOutlined />}
          onClick={() => onShowList(true)}
        >
          返回列表
        </Button>
      </Header>

      <FieldGroup>
        {rows.map((row) => (
          <DetailField key={row.label} row={row} />
        ))}
      </FieldGroup>

      <TabsWrapper>
        <Tabs
          activeKey={safeTab}
          onChange={setActiveTab}
          items={tabItems}
          size="small"
          style={{ minHeight: 0, flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}
        />
        <TabContentWrapper>
          {/* info key 强制 remount，避免上一个 tab 内容残留 */}
          <SpanCodeViewer
            key={safeTab}
            value={content}
            language={contentLanguage}
          />
        </TabContentWrapper>
      </TabsWrapper>
    </Wrapper>
  );
};

/** 单行详情 — label + value 或 content */
function DetailField({ row }: { row: SpanDetailRow }) {
  return (
    <FieldRow>
      <FieldLabel>{row.label}</FieldLabel>
      {row.content ?? <FieldValue>{row.value}</FieldValue>}
    </FieldRow>
  );
}

/** 解析当前 tab 的数据，格式化为 JSON 或文本 */
function formatTabData(
  node: TraceNode,
  tabs: SpanTab[],
  activeTab: string,
): { content: string; contentLanguage: 'json' | 'text' } {
  let data: unknown = tabs.find((tab) => tab.value === activeTab)?.data;
  // info outputs tab + ERROR 状态时优先展示 exception 事件
  if (activeTab === 'outputs' && node.status === 'ERROR') {
    const exception = Array.isArray(node.events)
      ? node.events.find((e) => e.name === 'exception')
      : undefined;
    if (exception) data = exception;
  }
  if (typeof data === 'string' && (data.startsWith('{') || data.startsWith('['))) {
    try {
      return { content: JSON.stringify(JSON.parse(data), null, 2), contentLanguage: 'json' };
    } catch {
      // info 不是 JSON，按文本渲染
    }
  } else if (data && typeof data === 'object') {
    return { content: JSON.stringify(data, null, 2), contentLanguage: 'json' };
  }
  return { content: String(data ?? ''), contentLanguage: 'text' };
}

export default SpanDetail;
