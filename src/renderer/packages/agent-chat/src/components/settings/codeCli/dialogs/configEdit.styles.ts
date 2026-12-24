// info 统一弹窗外壳：全屏覆盖设置浮层 + 外部主题变量注入（其余弹窗复用同一外壳）
// info 配色与设置页完全一致（背景/文字/描边均读全局 CSS 变量，亮暗切换自动响应）
// info antd v6 结构：.ant-modal 自身即内容容器（无 .ant-modal-content 包装层）
import styled from 'styled-components';
import { Input, Modal, Select } from 'antd';
import { FontSize } from '../../../../vendor/renderer/packages/ide/src/styles/FontSize';
import { codeCliTheme } from '../codeCliTheme';

// info 统一弹窗外壳：覆盖整个设置浮层（含导航），无阴影，与页面同底色
// info destroyOnHidden：关闭即卸载 Dialog 内容——规避设置页 Activity 重连时 motion 回调重放
// info 命中 @rc-component/dialog「contentRef.current?.focus is not a function」上游竞态（内容卸载后 contentRef 为 null，崩溃点变无害）
export const ThemeModal = styled(Modal).attrs({ destroyOnHidden: true })`
  /* info 弹窗本体（styled 类挂于自身）：撑满视口、页面同底色、无阴影 */
  &.ant-modal {
    display: flex;
    flex-direction: column;
    inset: 0;
    top: 0 !important;
    left: 0 !important;
    width: 100% !important;
    max-width: none !important;
    margin: 0 !important;
    padding: 0 !important;
    min-height: 100vh;
    max-height: none;
    border-radius: 0;
    background: ${codeCliTheme.bgSurface};
    box-shadow: none;
  }

  /* info antd v6 容器层：撑满视口 */
  .ant-modal-container {
    display: flex;
    flex-direction: column;
    width: 100%;
    min-height: 100vh;
    background: ${codeCliTheme.bgSurface};
  }

  /* info 弹窗头部（标题 + 关闭钮）：与页面同底色，底部描边分隔 */
  .ant-modal-header {
    flex-shrink: 0;
    background: transparent;
    border-bottom: 1px solid ${codeCliTheme.borderDefault};
    padding: 16px 24px;
    margin: 0;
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

  /* info 弹窗主体内容区：居中限宽（与设置页内容栏同节奏），纵向撑满可滚 */
  .ant-modal-body {
    flex: 1;
    width: 100%;
    max-width: 880px;
    margin: 0 auto;
    padding: 24px 24px 32px;
    overflow-y: auto;
    color: ${codeCliTheme.textPrimary};
  }

  /* info 弹窗底部按钮条：与页面同底色，顶部描边分隔，贴底 */
  .ant-modal-footer {
    position: sticky;
    bottom: 0;
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin: 0;
    padding: 12px 24px;
    border-top: 1px solid ${codeCliTheme.borderDefault};
    background: ${codeCliTheme.bgSurface};
  }

  /* info 关闭按钮颜色（跟随主题文字色） */
  .ant-modal-close {
    top: 14px;
    color: ${codeCliTheme.textSecondary};
  }

  .ant-modal-close:hover {
    color: ${codeCliTheme.textPrimary};
    background: ${codeCliTheme.bgHover};
  }

  /* info 输入框/文本域：与设置页搜索框同范式（透明底 + 主题描边 + 聚焦强调色） */
  .ant-input,
  .ant-input-affix-wrapper,
  .ant-input-number,
  textarea.ant-input {
    background: transparent;
    border-color: ${codeCliTheme.borderDefault};
    color: ${codeCliTheme.textPrimary};
  }

  .ant-input::placeholder,
  textarea.ant-input::placeholder {
    color: ${codeCliTheme.textSecondary};
  }

  .ant-input:focus,
  .ant-input-focused,
  .ant-input-affix-wrapper:focus,
  .ant-input-affix-wrapper-focused,
  .ant-input-number:focus,
  .ant-input-number-focused {
    border-color: ${codeCliTheme.accent};
    box-shadow: none;
  }

  .ant-input:hover,
  .ant-input-affix-wrapper:hover,
  .ant-input-number:hover {
    border-color: ${codeCliTheme.accent};
  }

  /* info 下拉选择器：同输入框范式 */
  .ant-select .ant-select-selector {
    background: transparent !important;
    border-color: ${codeCliTheme.borderDefault} !important;
    color: ${codeCliTheme.textPrimary} !important;
  }

  .ant-select .ant-select-selector .ant-select-selection-placeholder {
    color: ${codeCliTheme.textSecondary} !important;
  }

  .ant-select-focused .ant-select-selector,
  .ant-select:hover .ant-select-selector {
    border-color: ${codeCliTheme.accent} !important;
  }

  .ant-select-dropdown {
    background: ${codeCliTheme.bgElevated};
    border: 1px solid ${codeCliTheme.borderDefault};
    box-shadow: none;
  }

  .ant-select-item {
    color: ${codeCliTheme.textPrimary};
  }

  .ant-select-item-option-selected:not(.ant-select-item-option-disabled) {
    background: ${codeCliTheme.tintSoft};
    color: ${codeCliTheme.accent};
  }

  .ant-select-item-option-active:not(.ant-select-item-option-disabled) {
    background: ${codeCliTheme.bgHover};
  }

  /* info 表单标签文字色 */
  .ant-form-item .ant-form-item-label > label {
    color: ${codeCliTheme.textSecondary};
  }

  /* info 开关选中色（强调色） */
  .ant-switch.ant-switch-checked {
    background: ${codeCliTheme.accent};
  }

  /* info 底部按钮条内主按钮/次按钮由 antd token（colorPrimary）驱动，无需覆写 */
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

// info 模型能力开关行（标签/说明 + 开关左右排布）
export const CapabilityRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
`;

// info 模型能力行文字区（标签 + 说明上下排布）
export const CapabilityText = styled.div`
  min-width: 0;

  ${FieldLabel} {
    margin-bottom: 0;
  }
`;

// info 模型能力说明文字
export const CapabilityHint = styled.div`
  margin-top: 2px;
  font-size: ${FontSize.XSmall};
  color: ${codeCliTheme.textSecondary};
  line-height: 1.5;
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
