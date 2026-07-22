import styled from 'styled-components';
import { Select } from 'antd';
import { FontSize } from '../../styles/FontSize';

// info 弹窗内容容器
export const PopupWrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 4px 0;
`;

// info 知识库选择器容器
export const SelectWrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

// info 选择器标签
export const SelectLabel = styled.span`
  font-size: ${FontSize.Medium};
  color: var(--text-primary);
  font-weight: 500;
`;

// info 知识库选择器
export const StyledSelect = styled(Select)`
  width: 100%;
`;

// info 内容预览区域
export const PreviewArea = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

// info 预览区域标题
export const PreviewTitle = styled.span`
  font-size: ${FontSize.Medium};
  color: var(--text-primary);
  font-weight: 500;
`;

// info 预览内容
export const PreviewContent = styled.div`
  padding: 12px;
  background: var(--background-secondary);
  border: 0.5px solid var(--border-color);
  border-radius: 8px;
  font-size: ${FontSize.Small};
  color: var(--text-secondary);
  line-height: 1.6;
  max-height: 240px;
  overflow-y: auto;
  white-space: pre-wrap;
  word-break: break-all;
`;