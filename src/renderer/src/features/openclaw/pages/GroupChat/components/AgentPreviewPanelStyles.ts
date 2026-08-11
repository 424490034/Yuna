/**
 * Agent预览编辑面板样式
 */
import styled from 'styled-components';
import { ThemeColor as WhiteColor } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';

/* 面板容器 */
export const PreviewPanelWrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 4px 0;
  max-height: calc(var(--ocw-h) * 0.6);
  overflow-y: auto;
`;

/* 字段组 */
export const FieldGroup = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

/* 字段标签 */
export const FieldLabel = styled.label`
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  color: ${WhiteColor.TextDesc};
`;

/* 字段输入框 */
export const FieldInput = styled.input`
  width: 100%;
  padding: 6px 10px;
  border: 1px solid ${WhiteColor.BorderColorTwo};
  border-radius: 6px;
  font-size: ${FontSize.Small};
  color: ${WhiteColor.TextPrimary};
  background: ${WhiteColor.WhiteBg};
  outline: none;
  transition: border-color 150ms ease-out;

  &:focus {
    border-color: ${WhiteColor.Primary};
  }

  &:disabled {
    background: ${WhiteColor.DisableBackground};
    cursor: not-allowed;
  }
`;

/* 字段文本域 */
export const FieldTextarea = styled.textarea`
  width: 100%;
  padding: 6px 10px;
  border: 1px solid ${WhiteColor.BorderColorTwo};
  border-radius: 6px;
  font-size: ${FontSize.Small};
  color: ${WhiteColor.TextPrimary};
  background: ${WhiteColor.WhiteBg};
  outline: none;
  resize: vertical;
  min-height: 60px;
  max-height: 120px;
  line-height: 1.5;
  transition: border-color 150ms ease-out;

  &:focus {
    border-color: ${WhiteColor.Primary};
  }
`;

/* 能力标签区域 */
export const CapabilitiesArea = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
`;

/* 能力标签 */
export const CapabilityTag = styled.span<{ $active: boolean }>`
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px 8px;
  border-radius: 4px;
  font-size: ${FontSize.XSmall};
  cursor: pointer;
  user-select: none;
  transition: all 150ms ease-out;
  border: 1px solid ${props => props.$active ? WhiteColor.Primary : WhiteColor.BorderColorTwo};
  background: ${props => props.$active ? WhiteColor.PrimaryLight : WhiteColor.WhiteBg};
  color: ${props => props.$active ? WhiteColor.Primary : WhiteColor.TextDesc};

  &:hover {
    border-color: ${WhiteColor.Primary};
  }
`;

/* 来源文件信息 */
export const SourceInfo = styled.div`
  font-size: ${FontSize.XSmall};
  color: ${WhiteColor.TextDesc};
  padding: 4px 0;
  border-bottom: 1px solid ${WhiteColor.BorderColorTwo};
  margin-bottom: 4px;
`;

/* 编辑提示 */
export const EditHint = styled.div`
  font-size: ${FontSize.XSmall};
  color: ${WhiteColor.TextDesc};
  text-align: center;
  padding: 4px 0;
`;
