// info MessagePartsRenderer 样式
import styled from 'styled-components';

export const PartGroupContainer = styled.div<{ $type: string }>`
  display: flex;
  flex-direction: ${({ $type }) => ($type === 'image' ? 'row' : 'column')};
  flex-wrap: ${({ $type }) => ($type === 'image' ? 'wrap' : 'nowrap')};
  gap: 8px;
  margin-bottom: 8px;
`;

export const ToolGroupContainer = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px;
  border-radius: 8px;
  background: var(--background-secondary);
  border: 0.5px solid var(--border-color);
`;