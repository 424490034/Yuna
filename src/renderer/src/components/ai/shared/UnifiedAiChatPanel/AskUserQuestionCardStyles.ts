import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';

export const CardWrapper = styled.div`
  flex-shrink: 0;
  padding: 12px;
  background: rgba(22, 119, 255, 0.06);
  border: 1px solid rgba(22, 119, 255, 0.2);
  border-radius: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

export const CardHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  .title { font-size: ${FontSize.Medium}; font-weight: 600; color: ${Color.TextPrimary}; }
  .progress { font-size: ${FontSize.Small}; color: ${Color.TextDesc}; }
`;

export const QuestionText = styled.div`
  font-size: ${FontSize.Medium};
  color: ${Color.TextPrimary};
  line-height: 1.6;
`;

export const OptionsList = styled.div`
  display: flex; flex-direction: column; gap: 6px;
  max-height: 220px; overflow-y: auto;
  &::-webkit-scrollbar { width: 4px; }
  &::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.15); border-radius: 2px; }
`;

export const OptionItem = styled.div<{ $selected: boolean }>`
  display: flex; align-items: flex-start; gap: 8px;
  padding: 8px 10px; border-radius: 8px;
  border: 1px solid ${({ $selected }) => ($selected ? '#1677ff' : 'rgba(255,255,255,0.1)')};
  background: ${({ $selected }) => ($selected ? 'rgba(22,119,255,0.1)' : 'rgba(255,255,255,0.03)')};
  cursor: pointer; transition: all 0.15s ease;
  &:hover { border-color: #1677ff; background: rgba(22,119,255,0.08); }
  .text { flex: 1; min-width: 0; }
  .label { font-size: ${FontSize.Medium}; color: ${Color.TextPrimary}; }
  .desc { font-size: ${FontSize.Small}; color: ${Color.TextDesc}; margin-top: 2px; }
`;

export const Navigation = styled.div`
  display: flex; align-items: center; justify-content: space-between;
  padding-top: 8px; border-top: 1px solid rgba(255,255,255,0.08);
`;

export const CustomInput = styled.div` margin-top: 4px; `;
