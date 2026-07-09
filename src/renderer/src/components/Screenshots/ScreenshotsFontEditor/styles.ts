import styled from 'styled-components';

export const FontEditorContainer = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px 12px;
  background-color: rgba(0, 0, 0, 0.8);
  border-radius: 4px;
  margin-top: 4px;
  min-width: 200px;
`;

export const FontSizeSection = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

export const FontColorSection = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

export const FontLabel = styled.label`
  color: #ffffff;
  font-size: 12px;
  white-space: nowrap;
  min-width: 60px;
`;

export const FontSizeSelect = styled.select`
  background-color: rgba(255, 255, 255, 0.1);
  border: 1px solid rgba(255, 255, 255, 0.3);
  border-radius: 3px;
  color: #ffffff;
  padding: 4px 8px;
  font-size: 12px;
  outline: none;
  cursor: pointer;

  &:hover {
    background-color: rgba(255, 255, 255, 0.2);
  }

  &:focus {
    border-color: #51c0fa;
  }

  option {
    background-color: #333333;
    color: #ffffff;
  }
`;

export const FontColors = styled.div`
  display: flex;
  gap: 4px;
  align-items: center;
`;

interface FontColorItemProps {
  active?: boolean;
}

export const FontColorItem = styled.div<FontColorItemProps>`
  width: 16px;
  height: 16px;
  border-radius: 2px;
  cursor: pointer;
  border: 2px solid ${props => props.active ? '#ffffff' : 'transparent'};
  transition: all 0.2s ease;
  box-shadow: ${props => props.active ? '0 0 0 1px rgba(255, 255, 255, 0.5)' : 'none'};

  &:hover {
    transform: scale(1.1);
  }
`;