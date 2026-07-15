// info TranslationBlock 样式定义 - 翻译块容器/语言标签/切换控件
import styled from 'styled-components';
// 颜色常量
import { Color } from '../../../../../../styles/Color';
// 字体大小常量
import { FontSize } from '../../../../../../styles/FontSize';
// 字重常量
import { FontWeight } from '../../../../../../styles/FontWeight';

/** 翻译块容器 - 卡片样式 */
export const TranslationContainer = styled.div`
  border: 1px solid ${Color.BorderPrimary};
  border-radius: 8px;
  padding: 12px 16px;
  margin: 8px 0;
  background: ${Color.BackgroundSecondary};
`;

/** 头部行 - 语言标签 + 切换按钮 */
export const TranslationHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
`;

/** 语言标签容器 */
export const LanguageTags = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
`;

/** 源语言标签 */
export const SourceLanguageTag = styled.span`
  color: ${Color.TextSecondary};
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Regular};
`;

/** 箭头分隔符 */
export const ArrowSeparator = styled.span`
  color: ${Color.TextDesc};
  font-size: ${FontSize.XSmall};
`;

/** 目标语言标签 */
export const TargetLanguageTag = styled.span`
  color: ${Color.Primary};
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
`;

/** 切换按钮容器 */
export const ToggleGroup = styled.div`
  display: flex;
  gap: 4px;
`;

/** 切换按钮 - 译文/原文 */
export const ToggleButton = styled.button<{ $isActive: boolean }>`
  border: none;
  background: ${(props) => (props.$isActive ? Color.Primary : Color.Transparent)};
  color: ${(props) => (props.$isActive ? Color.TextOnPrimary : Color.TextSecondary)};
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  padding: 2px 10px;
  border-radius: 4px;
  cursor: pointer;
  transition: all 0.2s ease;

  &:hover {
    background: ${(props) => (props.$isActive ? Color.Primary : Color.PrimaryLight)};
  }
`;

/** 翻译文本内容区 */
export const TranslationText = styled.div`
  color: ${Color.TextPrimary};
  font-size: ${FontSize.Medium};
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
`;
