// info ErrorBlock 样式定义 - 错误卡片容器/头部/消息/操作/详情
import styled from 'styled-components';
// 字体大小常量
import { FontSize } from '../../../../../../styles/FontSize';
// 字重常量
import { FontWeight } from '../../../../../../styles/FontWeight';

/** 错误卡片容器 - 边框 + 背景 + 圆角 */
export const ErrorCard = styled.div`
  border: 0.5px solid var(--border-color);
  border-left: 3px solid var(--error);
  background: var(--error-bg, rgba(239, 68, 68, 0.04));
  border-radius: 10px;
  padding: 12px 16px;
  margin: 8px 0;
`;

/** 头部行 - 图标 + 分类标签 */
export const ErrorHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
`;

/** 头部图标 */
export const ErrorIcon = styled.span`
  color: var(--error);
  font-size: ${FontSize.Large};
  display: flex;
  align-items: center;
`;

/** 分类标签 */
export const ErrorLabel = styled.span`
  color: var(--error);
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
`;

/** 错误消息文本 */
export const ErrorMessage = styled.div`
  color: var(--text-primary);
  font-size: ${FontSize.Medium};
  line-height: 1.5;
  margin-bottom: 8px;
`;

/** 操作按钮容器 */
export const ErrorActions = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

/** 详情展开区域 */
export const ErrorDetail = styled.div`
  margin-top: 8px;
  padding: 8px 12px;
  background: var(--background-secondary);
  border-radius: 6px;
  font-size: ${FontSize.XSmall};
  color: var(--text-secondary);
  white-space: pre-wrap;
  word-break: break-all;
`;
