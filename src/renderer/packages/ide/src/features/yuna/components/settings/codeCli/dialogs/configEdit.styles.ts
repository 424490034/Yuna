// info 配置编辑弹窗样式（统一弹窗外壳 + 表单区域 / 字段标签 / 模式头部 / 参数编辑器 / 模型下拉）
import styled from 'styled-components';
import { Input, Modal, Select } from 'antd';
import { FontSize } from '../../../../../../styles/FontSize';
import { codeCliTheme } from '../codeCliTheme';

// info 统一弹窗外壳：居中 Modal + 主题变量注入（其余弹窗复用同一外壳）
export const ThemeModal = styled(Modal)`
  /* info 弹窗主体圆角与描边（主题变量） */
  .ant-modal-content {
    border-radius: 12px;
    border: 1px solid ${codeCliTheme.borderDefault};
    background: ${codeCliTheme.bgElevated};
    box-shadow: ${codeCliTheme.shadowModal};
  }

  /* info 弹窗标题文字色 */
  .ant-modal-title,
  .ant-modal-confirm-title {
    color: ${codeCliTheme.textPrimary};
  }

  /* info 确认弹窗正文文字色 */
  .ant-modal-confirm-content {
    color: ${codeCliTheme.textSecondary};
  }
`;

// info 表单区域容器
export const FormSection = styled.div`
  margin-bottom: 16px;
`;

// info 字段标签
export const FieldLabel = styled.div`
  margin-bottom: 6px;
  font-size: ${FontSize.XSmall};
  color: ${codeCliTheme.textSecondary};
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

// info 参数编辑文本框（等宽字体展示 JSON）
export const ConfigEditor = styled(Input.TextArea)`
  font-family: ${codeCliTheme.fontMono};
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
