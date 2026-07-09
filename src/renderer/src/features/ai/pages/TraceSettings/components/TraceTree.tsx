// info Trace 树形展示组件 — 递归渲染 span 节点，支持折叠/展开和点击进入详情
// info 对齐 cherry-studio TraceTree.tsx
// info 差异：用 antd Button + styled-components 替换 cherry-studio/ui + tailwind
import React, { useCallback, useEffect, useState } from 'react';
import styled from 'styled-components';
import { Button } from 'antd';
import { DownOutlined, RightOutlined } from '@ant-design/icons';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { ProgressBar } from './ProgressBar';
import type { TraceNode } from '../types/traceNode';
import { convertTime } from '../utils/formatTime';

export interface TraceTreeProps {
  // info 当前节点
  node: TraceNode;
  // info 节点点击回调（进入详情）
  handleClick: (nodeId: string) => void;
  // info 左侧缩进（像素）
  paddingLeft?: number;
}

const Row = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 2.4fr) minmax(3.5rem, 0.7fr) minmax(4rem, 1fr);
  min-height: 32px;
  width: 100%;
  padding: 0 8px;
  align-items: center;
  gap: 1px;
  cursor: pointer;

  &:hover {
    background: ${Color.BorderColorTwo};
  }
`;

const NameCell = styled.div<{ $paddingLeft: number }>`
  min-width: 0;
  text-align: left;
  padding-left: ${(props) => props.$paddingLeft}px;
`;

const NameRow = styled.div`
  display: flex;
  min-width: 0;
  flex-direction: row;
  align-items: center;
  gap: 6px;
`;

const ToggleButton = styled(Button)`
  height: 24px;
  width: 16px;
  shrink-0;
  padding: 0;
  flex-shrink: 0;
`;

const NameText = styled.span<{ $isError: boolean }>`
  min-width: 0;
  flex: 1;
  cursor: pointer;
  user-select: none;
  overflow-wrap: anywhere;
  color: ${(props) => (props.$isError ? Color.TextRed : Color.TextColor)};
`;

const TimeCell = styled.div`
  min-width: 0;
  white-space: nowrap;
  text-align: center;
  color: ${Color.TextSecondary};
`;

const ProgressCell = styled.div`
  min-width: 0;
  padding: 8px 4px;
  text-align: center;
`;

const Divider = styled.div`
  height: 0.5px;
  width: 100%;
  background: ${Color.BorderColorTwo};
`;

const ChildrenWrapper = styled.div`
  width: 100%;
`;

const Container = styled.div`
  width: 100%;
  min-width: 0;
  font-size: ${FontSize.Small};
`;

const TraceTree: React.FC<TraceTreeProps> = ({
  node,
  handleClick,
  paddingLeft = 2,
}) => {
  const [isOpen, setIsOpen] = useState(true);
  const hasChildren = node.children && node.children.length > 0;
  const [usedTime, setUsedTime] = useState('--');

  // info span 未结束时持续重算耗时（实时刷新）
  useEffect(() => {
    const endTime = node.endTime || Date.now();
    setUsedTime(convertTime(endTime - node.startTime));
  }, [node]);

  const handleToggleClick = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsOpen((prev) => !prev);
    },
    [],
  );

  const handleRowClick = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      handleClick(node.id);
    },
    [handleClick, node.id],
  );

  return (
    <Container>
      <Row onClick={handleRowClick}>
        <NameCell $paddingLeft={paddingLeft}>
          <NameRow>
            <ToggleButton
              type="text"
              size="small"
              aria-label="Toggle"
              aria-expanded={isOpen}
              onClick={handleToggleClick}
              style={{ visibility: hasChildren ? 'visible' : 'hidden' }}
            >
              {isOpen ? <DownOutlined /> : <RightOutlined />}
            </ToggleButton>
            <NameText role="button" tabIndex={0} $isError={node.status === 'ERROR'}>
              {node.name}
            </NameText>
          </NameRow>
        </NameCell>
        <TimeCell>
          <span>{usedTime}</span>
        </TimeCell>
        <ProgressCell>
          <ProgressBar progress={Math.max(node.percent, 5)} start={node.start} />
        </ProgressCell>
      </Row>
      <Divider />
      {hasChildren && isOpen && (
        <ChildrenWrapper>
          {/* info S6 修复：用 [...arr].sort() 避免原地修改 node.children 数组 */}
          {[...node.children]
            .sort((a, b) => a.startTime - b.startTime)
            .map((childNode) => (
              <TraceTree
                key={childNode.id}
                node={childNode}
                handleClick={handleClick}
                paddingLeft={paddingLeft + 4}
              />
            ))}
        </ChildrenWrapper>
      )}
    </Container>
  );
};

export default TraceTree;
