// info TranslationBlock 组件 - 翻译块渲染器，显示译文/原文切换
import React, { useState, useCallback } from 'react';
// 类型定义
import type { TranslationBlockProps } from './TranslationBlock.types';
// 样式组件
import {
  TranslationContainer,
  TranslationHeader,
  LanguageTags,
  SourceLanguageTag,
  ArrowSeparator,
  TargetLanguageTag,
  ToggleGroup,
  ToggleButton,
  TranslationText,
} from './TranslationBlock.styles';

/** TranslationBlock 组件 - 翻译块渲染器 */
export const TranslationBlock: React.FC<TranslationBlockProps> = ({ part }) => {
  // info 当前显示模式 - 默认显示译文
  const [showSource, setShowSource] = useState(false);

  // info 切换为显示原文
  const handleShowSource = useCallback(() => {
    setShowSource(true);
  }, []);

  // info 切换为显示译文
  const handleShowTranslated = useCallback(() => {
    setShowSource(false);
  }, []);

  // info 当前显示的文本（新格式载荷位于 data 字段）
  const displayText = showSource ? part.data.sourceText : part.data.translatedText;

  return (
    <TranslationContainer>
      {/* 头部 - 语言标签 + 切换按钮 */}
      <TranslationHeader>
        <LanguageTags>
          {part.data.sourceLanguage && <SourceLanguageTag>{part.data.sourceLanguage}</SourceLanguageTag>}
          {part.data.sourceLanguage && <ArrowSeparator>→</ArrowSeparator>}
          <TargetLanguageTag>{part.data.targetLanguage}</TargetLanguageTag>
        </LanguageTags>
        <ToggleGroup role="tablist" aria-label="翻译文本切换">
          <ToggleButton
            $isActive={!showSource}
            onClick={handleShowTranslated}
            role="tab"
            aria-selected={!showSource}
          >
            译文
          </ToggleButton>
          <ToggleButton
            $isActive={showSource}
            onClick={handleShowSource}
            role="tab"
            aria-selected={showSource}
          >
            原文
          </ToggleButton>
        </ToggleGroup>
      </TranslationHeader>

      {/* 翻译/原文文本内容 */}
      <TranslationText
        role="tabpanel"
        aria-label={showSource ? '原文内容' : '译文内容'}
      >
        {displayText}
      </TranslationText>
    </TranslationContainer>
  );
};
