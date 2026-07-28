// info 语言选择栏组件
// info 提供源语言/目标语言选择、语言交换、双向翻译模式、检测结果展示
import React, { useMemo } from 'react';
import { Button, Select, Tooltip } from 'antd';
import { SwapOutlined } from '@ant-design/icons';
import { SOURCE_LANGUAGE_OPTIONS, TARGET_LANGUAGE_OPTIONS, getLanguageLabel } from '../utils/language';
import {
  LanguageBar,
  LanguageSelectWrapper,
  SwapButtonWrapper,
  DetectedLabel,
} from '../styles';

// info 组件 Props
interface TranslateLanguageBarProps {
  sourceLanguage: string;
  targetLanguage: string;
  onSourceLanguageChange: (lang: string) => void;
  onTargetLanguageChange: (lang: string) => void;
  onSwap: () => void;
  canSwap: boolean;
  detectedLanguage: string | null;
  isTranslating: boolean;
  isDetecting: boolean;
}

// info 语言选择栏组件
export const TranslateLanguageBar: React.FC<TranslateLanguageBarProps> = ({
  sourceLanguage,
  targetLanguage,
  onSourceLanguageChange,
  onTargetLanguageChange,
  onSwap,
  canSwap,
  detectedLanguage,
  isTranslating,
  isDetecting,
}) => {
  // info 检测到的语言展示文本（仅 auto 模式且已检测时显示）
  const detectedLabel = useMemo(() => {
    if (sourceLanguage !== 'auto' || !detectedLanguage) return null;
    return getLanguageLabel(detectedLanguage);
  }, [sourceLanguage, detectedLanguage]);

  return (
    <LanguageBar>
      <LanguageSelectWrapper>
        <Select
          value={sourceLanguage}
          onChange={onSourceLanguageChange}
          options={SOURCE_LANGUAGE_OPTIONS}
          size="middle"
          style={{ width: '100%' }}
          showSearch
          optionFilterProp="label"
          disabled={isTranslating || isDetecting}
        />
      </LanguageSelectWrapper>
      <SwapButtonWrapper>
        <Tooltip title={canSwap ? '交换语言' : '当前不可交换'}>
          <Button
            shape="circle"
            icon={<SwapOutlined />}
            onClick={onSwap}
            disabled={!canSwap}
          />
        </Tooltip>
      </SwapButtonWrapper>
      <LanguageSelectWrapper>
        <Select
          value={targetLanguage}
          onChange={onTargetLanguageChange}
          options={TARGET_LANGUAGE_OPTIONS}
          size="middle"
          style={{ width: '100%' }}
          showSearch
          optionFilterProp="label"
          disabled={isTranslating || isDetecting}
        />
      </LanguageSelectWrapper>
      {detectedLabel ? (
        <DetectedLabel>检测到：{detectedLabel}</DetectedLabel>
      ) : null}
    </LanguageBar>
  );
};