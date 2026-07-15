import styled from 'styled-components';
import { FontSize } from '../../../../styles/FontSize';

export const PanelWrapper = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
  background: var(--background);
`;

export const PanelHeader = styled.div`
  flex-shrink: 0;
`;

export const ApprovalBar = styled.div`
  flex-shrink: 0;
  padding: 8px 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

export const ApprovalItem = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-direction: column;
  gap: 8px;
  padding: 8px 12px;
  background: rgba(250, 173, 20, 0.12);
  border: 1px solid rgba(250, 173, 20, 0.3);
  border-radius: 8px;
`;

export const ApprovalToolName = styled.span`
  font-size: ${FontSize.Small};
  color: var(--text-primary);
  strong {
    color: #faad14;
  }
`;