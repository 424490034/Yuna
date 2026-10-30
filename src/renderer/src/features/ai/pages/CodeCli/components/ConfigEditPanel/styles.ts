// info 配置编辑面板样式（表单区域 / 字段标签 / 模式头部 / 参数编辑器 / 模型下拉）
import styled from 'styled-components';
import { Input, Select } from 'antd';
import { Color } from '../../../../../../styles/Color';
import { FontSize } from '../../../../../../styles/FontSize';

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

// info 工具参数锁定容器（foreign 模式：禁用原生表单控件 + 阻断 antd 非原生控件交互 + 视觉降透明度）
export const LockedFields = styled.fieldset`
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
  opacity: 0.6;
  pointer-events: none;
`;

// info foreign 提示条容器（与锁定字段保持间距）
export const ForeignAlertWrap = styled.div`
  margin-bottom: 12px;
`;

// info 能力行（字段名居左、开关居右，覆盖 FieldLabel 下边距保持行内垂直居中）
export const CapabilityRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;

  ${FieldLabel} {
    margin-bottom: 0;
  }
`;

// info 启动参数区域（位于能力开关行下方）
export const ParameterField = styled.div`
  margin-top: 4px;
`;
