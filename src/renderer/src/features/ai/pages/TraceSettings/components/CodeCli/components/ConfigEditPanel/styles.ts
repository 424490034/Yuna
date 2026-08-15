// info 配置编辑面板样式（表单区域 / 字段标签 / 模式头部 / 参数编辑器 / 模型下拉）
import styled from 'styled-components';
import { Input, Select } from 'antd';
import { Color } from '../../../../../../../../styles/Color';
import { FontSize } from '../../../../../../../../styles/FontSize';

// info 表单区域容器
export const FormSection = styled.div`
  margin-bottom: 16px;
`;

// info 字段标签
export const FieldLabel = styled.div`
  margin-bottom: 6px;
  font-size: ${FontSize.XSmall};
  color: ${Color.TextSecondary};
`;

// info 模型区域头部（标题 + 模式切换）
export const ModeHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;

  ${FieldLabel} {
    margin-bottom: 0;
  }
`;

// info 参数编辑文本框
export const ConfigEditor = styled(Input.TextArea)`
  font-family: monospace;
  font-size: ${FontSize.XSmall};
`;

// info 模型下拉（占满整行，显式 string 泛型保持 onChange 推断）
export const StyledSelect = styled(Select<string>)`
  width: 100%;
`;
