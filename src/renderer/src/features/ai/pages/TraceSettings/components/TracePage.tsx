// info Trace 主入口 — 轮询拉取 spans 数据，构建树形结构并展示
// info 对齐 cherry-studio TracePage.tsx
// info 差异：
// info   - 用 useGetTraceData hook 替代 window.api.trace.getData（适配 yuan-platform nodeServer）
// info   - 用 styled-components 替换 tailwind className
// info S3 修复：轮询逻辑拆分到 hooks/useTracePolling.ts，纯函数拆分到 utils/traceTreeBuilder.ts
import React, { useCallback, useEffect, useState } from 'react';
import styled from 'styled-components';
import { Empty } from 'antd';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { useTracePolling } from '../hooks/useTracePolling';
import { findNodeById } from '../utils/traceTreeBuilder';
import SpanDetail from './SpanDetail';
import TraceTree from './TraceTree';
import type { TraceNode } from '../types/traceNode';

export interface TracePageProps {
  // info 会话 ID
  topicId: string;
  // info 链路 ID
  traceId: string;
  /**
   * 不透明重启 token — 每次值变化时，销毁当前轮询循环并启动新的
   * 调用方必须传一个会变化的东西（如 turn counter 或 last-message id），
   * 否则轮询停止后无法重启
   */
  reload?: string | number | boolean;
}

const Wrapper = styled.div`
  display: flex;
  min-height: 0;
  width: 100%;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  overflow: hidden;
  background: ${Color.BackgroundPrimary};
  color: ${Color.TextColor};
`;

const Inner = styled.div`
  display: flex;
  min-height: 0;
  width: 100%;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  overflow: hidden;
`;

const ScrollArea = styled.div`
  min-height: 0;
  width: 100%;
  min-width: 0;
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 12px;
`;

const CenteredMessage = styled.div<{ $isError?: boolean }>`
  display: flex;
  min-height: 160px;
  height: 100%;
  align-items: center;
  justify-content: center;
  color: ${(props) => (props.$isError ? Color.TextRed : Color.TextSecondary)};
  font-size: ${FontSize.Small};
`;

const TableWrapper = styled.div`
  min-width: 0;
  overflow: hidden;
  border-radius: 6px;
  border: 1px solid ${Color.BorderColorTwo};
  background: ${Color.BackgroundPrimary};
`;

const HeaderRow = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 2.4fr) minmax(3.5rem, 0.7fr) minmax(4rem, 1fr);
  position: sticky;
  top: 0;
  z-index: 2;
  width: 100%;
  border-bottom: 1px solid ${Color.BorderColorTwo};
  background: ${Color.BackgroundPrimary};
  align-items: center;
  gap: 1px;
`;

const HeaderCell = styled.div<{ $align?: 'left' | 'center' }>`
  display: flex;
  height: 32px;
  min-width: 0;
  align-items: center;
  justify-content: ${(props) =>
    props.$align === 'center' ? 'center' : 'flex-start'};
  background: ${Color.BackgroundSecondary};
  padding: 0 8px;
  text-align: ${(props) => (props.$align === 'center' ? 'center' : 'left')};
  font-weight: 500;
  color: ${Color.TextSecondary};
  font-size: ${FontSize.Small};

  & > span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`;

export const TracePage: React.FC<TracePageProps> = ({
  topicId,
  traceId,
  reload = false,
}) => {
  const { spans, setSpans, pollError } = useTracePolling({ topicId, traceId, reload });
  const [selectedNode, setSelectedNode] = useState<TraceNode | null>(null);
  const [showList, setShowList] = useState(true);

  const handleNodeClick = useCallback(
    (nodeId: string) => {
      const latestNode = findNodeById(spans, nodeId);
      if (latestNode) {
        setSelectedNode(latestNode);
        setShowList(false);
      }
    },
    [spans],
  );

  const handleShowList = useCallback(() => {
    setShowList(true);
    setSelectedNode(null);
  }, []);

  // info topicId/traceId 变化时重置 state（spans 由 hook 自动重启轮询，selectedNode/showList 需手动重置）
  useEffect(() => {
    setSpans([]);
    setSelectedNode(null);
    setShowList(true);
  }, [topicId, traceId, setSpans]);

  // info 选中节点后，spans 更新时同步更新 selectedNode（被删除则回到列表）
  useEffect(() => {
    if (selectedNode) {
      const latest = findNodeById(spans, selectedNode.id);
      if (!latest) {
        setShowList(true);
        setSelectedNode(null);
      } else if (latest !== selectedNode) {
        setSelectedNode(latest);
      }
    }
  }, [spans, selectedNode]);

  return (
    <Wrapper>
      <Inner>
        {showList ? (
          <ScrollArea data-testid="trace-list-scroll">
            {pollError ? (
              <CenteredMessage $isError>
                轮询失败: {pollError}
              </CenteredMessage>
            ) : spans.length === 0 ? (
              <CenteredMessage>
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description="暂无 trace 数据"
                  style={{ margin: '0 auto' }}
                />
              </CenteredMessage>
            ) : (
              <TableWrapper data-testid="trace-table">
                <HeaderRow>
                  <HeaderCell $align="left">
                    <span tabIndex={0}>名称</span>
                  </HeaderCell>
                  <HeaderCell $align="center">
                    <span>耗时</span>
                  </HeaderCell>
                  <HeaderCell $align="center" />
                </HeaderRow>
                {spans.map((node: TraceNode) => (
                  <TraceTree
                    key={node.id}
                    node={node}
                    handleClick={handleNodeClick}
                  />
                ))}
              </TableWrapper>
            )}
          </ScrollArea>
        ) : (
          selectedNode && <SpanDetail node={selectedNode} onShowList={handleShowList} />
        )}
      </Inner>
    </Wrapper>
  );
};

export default TracePage;
