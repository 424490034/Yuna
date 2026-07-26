// info 翻译页面
// info 提供源语言/目标语言选择、源文本输入、流式译文展示与复制清空操作
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Select, Tooltip, message } from 'antd';
import {
  SwapOutlined,
  CopyOutlined,
  DeleteOutlined,
  TranslationOutlined,
  StopOutlined,
} from '@ant-design/icons';
import { useTranslate } from './hooks/useTranslate';
import { useDetectLang } from './hooks/useDetectLang';
import {
  Actions,
  DetectedLabel,
  ErrorBanner,
  LanguageBar,
  LanguageSelectWrapper,
  OutputContent,
  Pane,
  PaneActions,
  PaneBody,
  PaneHeader,
  PaneTitle,
  PageContainer,
  PanesWrapper,
  Placeholder,
  StyledTextarea,
  SwapButtonWrapper,
  Toolbar,
} from './styles';

// info 源语言选项（含自动检测）
const SOURCE_LANGUAGE_OPTIONS = [
  { label: '自动检测', value: 'auto' },
  { label: '中文（简体）', value: 'zh-cn' },
  { label: '中文（繁體）', value: 'zh-tw' },
  { label: 'English (US)', value: 'en-us' },
  { label: 'English (UK)', value: 'en-gb' },
  { label: '日本語', value: 'ja-jp' },
  { label: '한국어', value: 'ko-kr' },
  { label: 'Русский', value: 'ru-ru' },
  { label: 'Français', value: 'fr-fr' },
  { label: 'Deutsch', value: 'de-de' },
  { label: 'Español', value: 'es-es' },
  { label: 'Italiano', value: 'it-it' },
  { label: 'Português', value: 'pt-pt' },
  { label: 'العربية', value: 'ar-sa' },
  { label: 'ภาษาไทย', value: 'th-th' },
  { label: 'Tiếng Việt', value: 'vi-vn' },
];

// info 目标语言选项（不含自动检测）
const TARGET_LANGUAGE_OPTIONS = SOURCE_LANGUAGE_OPTIONS.filter(
  (option) => option.value !== 'auto',
);

// info 翻译页面组件
export const TranslatePage: React.FC = () => {
  // info 源文本与译文（局部状态，组件关闭后丢失）
  const [sourceText, setSourceText] = useState('');
  const [targetText, setTargetText] = useState('');
  // info 复制成功的临时标记
  const [copied, setCopied] = useState(false);

  // info useDetectLang：负责自动检测源语言
  const {
    detect,
    detectedLanguage,
    isDetecting,
    reset: resetDetect,
  } = useDetectLang();

  // info useTranslate：负责流式翻译；onResponse 增量更新译文
  const {
    sourceLanguage,
    setSourceLanguage,
    targetLanguage,
    setTargetLanguage,
    isTranslating,
    error: translateError,
    translate,
    cancel,
    reset: resetTranslate,
  } = useTranslate({
    onResponse: (text, _isComplete) => {
      setTargetText(text);
    },
  });

  // info 输入框内容变化
  const handleInputChange = useCallback(
    (event: React.ChangeEvent<HTMLTextAreaElement>) => {
      const value = event.target.value;
      setSourceText(value);
      // info 输入为空时清空译文
      if (!value) {
        setTargetText('');
      }
    },
    [],
  );

  // info 触发翻译
  const handleTranslate = useCallback(async () => {
    const trimmed = sourceText.trim();
    if (!trimmed || isTranslating || isDetecting) return;

    // info 源语言为 auto 时先检测
    let actualSource = sourceLanguage;
    if (sourceLanguage === 'auto') {
      const detected = await detect(trimmed);
      actualSource = detected ?? 'unknown';
    }

    // info 源语言与目标语言相同时给出提示
    if (actualSource === targetLanguage) {
      message.warning('源语言与目标语言相同，请选择不同的语言');
      return;
    }

    setTargetText('');
    const result = await translate(trimmed);
    if (result) {
      setTargetText(result);
      message.success('翻译完成');
    }
  }, [
    sourceText,
    sourceLanguage,
    targetLanguage,
    isTranslating,
    isDetecting,
    detect,
    translate,
  ]);

  // info 中止翻译
  const handleCancel = useCallback(() => {
    cancel();
    message.info('已停止翻译');
  }, [cancel]);

  // info 交换源语言与目标语言
  // info auto 不可被交换为目标
  const handleSwap = useCallback(() => {
    if (sourceLanguage === 'auto') {
      message.warning('自动检测模式无法交换，请先选择具体源语言');
      return;
    }
    if (isTranslating || isDetecting) return;
    setSourceLanguage(targetLanguage);
    setTargetLanguage(sourceLanguage);
    setSourceText(targetText);
    setTargetText(sourceText);
  }, [
    sourceLanguage,
    targetLanguage,
    sourceText,
    targetText,
    isTranslating,
    isDetecting,
    setSourceLanguage,
    setTargetLanguage,
  ]);

  // info 清空源文本与译文
  const handleClear = useCallback(() => {
    setSourceText('');
    setTargetText('');
    resetDetect();
    resetTranslate();
  }, [resetDetect, resetTranslate]);

  // info 复制译文到剪贴板
  const handleCopy = useCallback(async () => {
    if (!targetText) return;
    try {
      await navigator.clipboard.writeText(targetText);
      setCopied(true);
      message.success('已复制到剪贴板');
    } catch {
      message.error('复制失败');
    }
  }, [targetText]);

  // info copied 复位
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  // info 是否可触发翻译
  const canTranslate = useMemo(() => {
    return (
      sourceText.trim().length > 0 &&
      !isTranslating &&
      !isDetecting
    );
  }, [sourceText, isTranslating, isDetecting]);

  // info 是否可交换语言
  const canSwap = useMemo(() => {
    return (
      sourceLanguage !== 'auto' &&
      sourceLanguage !== targetLanguage &&
      !isTranslating &&
      !isDetecting
    );
  }, [sourceLanguage, targetLanguage, isTranslating, isDetecting]);

  // info 检测到的语言展示文本（仅 auto 模式且已检测时显示）
  const detectedLabel = useMemo(() => {
    if (sourceLanguage !== 'auto' || !detectedLanguage) return null;
    const option = TARGET_LANGUAGE_OPTIONS.find((o) => o.value === detectedLanguage);
    return option?.label ?? detectedLanguage;
  }, [sourceLanguage, detectedLanguage]);

  return (
    <PageContainer>
      <Toolbar>
        <LanguageBar>
          <LanguageSelectWrapper>
            <Select
              value={sourceLanguage}
              onChange={setSourceLanguage}
              options={SOURCE_LANGUAGE_OPTIONS}
              size="middle"
              style={{ width: '100%' }}
              showSearch
              optionFilterProp="label"
            />
          </LanguageSelectWrapper>
          <SwapButtonWrapper>
            <Tooltip title={canSwap ? '交换语言' : '当前不可交换'}>
              <Button
                shape="circle"
                icon={<SwapOutlined />}
                onClick={handleSwap}
                disabled={!canSwap}
              />
            </Tooltip>
          </SwapButtonWrapper>
          <LanguageSelectWrapper>
            <Select
              value={targetLanguage}
              onChange={setTargetLanguage}
              options={TARGET_LANGUAGE_OPTIONS}
              size="middle"
              style={{ width: '100%' }}
              showSearch
              optionFilterProp="label"
            />
          </LanguageSelectWrapper>
          {detectedLabel ? (
            <DetectedLabel>检测到：{detectedLabel}</DetectedLabel>
          ) : null}
        </LanguageBar>
        <Actions>
          {isTranslating ? (
            <Button
              danger
              icon={<StopOutlined />}
              onClick={handleCancel}
              loading={isTranslating}
            >
              停止
            </Button>
          ) : (
            <Button
              type="primary"
              icon={<TranslationOutlined />}
              onClick={handleTranslate}
              disabled={!canTranslate}
              loading={isDetecting}
            >
              翻译
            </Button>
          )}
        </Actions>
      </Toolbar>

      {translateError ? (
        <ErrorBanner>翻译出错：{translateError}</ErrorBanner>
      ) : null}

      <PanesWrapper>
        <Pane>
          <PaneHeader>
            <PaneTitle>源文本</PaneTitle>
            <PaneActions>
              <Tooltip title="清空">
                <Button
                  size="small"
                  type="text"
                  icon={<DeleteOutlined />}
                  onClick={handleClear}
                  disabled={isTranslating || isDetecting}
                />
              </Tooltip>
            </PaneActions>
          </PaneHeader>
          <PaneBody>
            <StyledTextarea
              value={sourceText}
              onChange={handleInputChange}
              placeholder="输入要翻译的文本，或按 Ctrl/⌘ + Enter 快速翻译"
              disabled={isTranslating}
              onKeyDown={(event) => {
                if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                  event.preventDefault();
                  void handleTranslate();
                }
              }}
            />
          </PaneBody>
        </Pane>

        <Pane>
          <PaneHeader>
            <PaneTitle>译文</PaneTitle>
            <PaneActions>
              <Tooltip title={copied ? '已复制' : '复制译文'}>
                <Button
                  size="small"
                  type="text"
                  icon={<CopyOutlined />}
                  onClick={handleCopy}
                  disabled={!targetText}
                />
              </Tooltip>
            </PaneActions>
          </PaneHeader>
          <PaneBody>
            <OutputContent>
              {targetText ? (
                targetText
              ) : (
                <Placeholder>
                  {isTranslating ? '翻译中...' : '译文将在这里展示'}
                </Placeholder>
              )}
            </OutputContent>
          </PaneBody>
        </Pane>
      </PanesWrapper>
    </PageContainer>
  );
};

export default TranslatePage;
