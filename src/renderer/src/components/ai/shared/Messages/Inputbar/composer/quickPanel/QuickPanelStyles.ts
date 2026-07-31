// info QuickPanel 样式 — 浮动面板
import styled from 'styled-components';

export const PanelContainer = styled.div`
  min-width: 200px;
  max-width: 320px;
  max-height: 300px;
  overflow-y: auto;
  background: var(--card, #ffffff);
  border: 0.5px solid var(--border-color, #e5e7eb);
  border-radius: 10px;
  box-shadow: 0 8px 25px rgba(0, 0, 0, 0.12);
  padding: 4px;
  z-index: 1000;
  animation: panelSlideIn 0.15s ease;

  @keyframes panelSlideIn {
    from {
      opacity: 0;
      transform: translateY(-4px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }
`;

export const PanelTitle = styled.div`
  padding: 6px 12px 4px;
  font-size: 11px;
  font-weight: 600;
  color: var(--text-tertiary, #999);
  text-transform: uppercase;
  letter-spacing: 0.5px;
  border-bottom: 0.5px solid var(--border-color, #e5e7eb);
  margin-bottom: 2px;
`;

export const PanelItem = styled.div<{ $selected: boolean }>`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  cursor: pointer;
  border-radius: 6px;
  background: ${({ $selected }) => ($selected ? 'var(--hover-bg, rgba(0,0,0,0.06))' : 'transparent')};
  transition: background 0.15s ease;

  &:hover {
    background: var(--hover-bg, rgba(0, 0, 0, 0.06));
  }
`;

export const PanelIcon = styled.span`
  flex-shrink: 0;
  width: 20px;
  height: 20px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  color: var(--text-secondary, #666);
`;

export const PanelLabel = styled.span`
  font-size: 13px;
  font-weight: 500;
  color: var(--text-primary, #1a1a1a);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

export const PanelDesc = styled.span`
  font-size: 11px;
  color: var(--text-tertiary, #999);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  margin-left: auto;
`;

export const EmptyText = styled.div`
  padding: 16px;
  text-align: center;
  font-size: 12px;
  color: var(--text-tertiary, #999);
`;