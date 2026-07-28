// info 翻译页面
// info 提供源语言/目标语言选择、模型选择、源文本输入、流式译文展示、历史记录、双向翻译、滚动同步、导出到笔记
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Dropdown, message, Tooltip } from 'antd';
import {
  SwapOutlined,
  CopyOutlined,
  TranslationOutlined,
  StopOutlined,
  HistoryOutlined,
  DownloadOutlined,
} from '@ant-design/icons';
import { useTranslate } from './hooks/useTranslate';
import { useDetectLang } from './hooks/useDetectLang';
import { useTranslateHistory } from './hooks/useTranslateHistory';
import { useModelSelection } from '../../../openclaw/hooks/useModelSelection';
import { TranslateLanguageBar } from './components/TranslateLanguageBar';
import { TranslateInputPane } from './components/TranslateInputPane';
import { TranslateOutputPane } from './components/TranslateOutputPane';
import { TranslateHistory } from './components/TranslateHistory';
import { useSmoothStream } from '../../../../components/ai/shared/virtualList/useSmoothStream';
import { createInputScrollHandler, createOutputScrollHandler } from './utils/scrollSync';
import type { TranslateHistoryItem } from './hooks/useTranslateHistory';
import {
  Actions,
  ErrorBanner,
  PageContainer,
  PanesWrapper,
  Toolbar,
} from './styles';

// info 翻译页面组件
export const TranslatePage: React.FC = () => {
  // info 源文本与译文
  const [sourceText, setSourceText] = useState('');
  const [targetText, setTargetText] = useState('');
  // info 复制成功的临时标记
  const [copied, setCopied] = useState(false);
  // info 历史记录侧边栏显隐
  const [historyOpen, setHistoryOpen] = useState(false);
  // info 滚动同步开关
  const [scrollSyncEnabled, setScrollSyncEnabled] = useState(true);
  // info 内容滚动 ref
  const inputScrollRef = useRef<HTMLDivElement>(null);
  const outputScrollRef = useRef<HTMLDivElement>(null);

  // info 模型选择
  const {
    modelMenuItems,
    selectedModelId,
    selectedModelLabel,
    handleModelChange,
  } = useModelSelection();

  // info 平滑流式渲染
  const [displayText, setDisplayText] = useState('');
  const smoothStream = useSmoothStream({
    onUpdate: (text) => setDisplayText(text),
    initialText: '',
  });

  // info 语言检测
  const {
    detect,
    detectedLanguage,
    isDetecting,
    reset: resetDetect,
  } = useDetectLang();

  // info 翻译
  const {
    sourceLanguage,
    setSourceLanguage,
    targetLanguage,
    setTargetLanguage,
    isTranslating,
    error: translateError,
    translate,
    cancel,
  } = useTranslate({
    onResponse: (text, isComplete) => {
      smoothStream.update(text, isComplete);
    },
  });

  // info 翻译历史
  const {
    items: historyItems,
    loading: historyLoading,
    add: addHistory,
    remove: removeHistory,
    clear: clearHistory,
    refresh: refreshHistory,
  } = useTranslateHistory();

  // info 输入框内容变化
  const handleInputChange = useCallback(
    (value: string) => {
      setSourceText(value);
      if (!value) {
        setTargetText('');
        smoothStream.reset('');
        setDisplayText('');
      }
    },
    [smoothStream],
  );

  // info 触发翻译
  const handleTranslate = useCallback(async () => {
    const trimmed = sourceText.trim();
    if (!trimmed || isTranslating || isDetecting) return;

    // info 源语言为 auto 时先检测
    let actualSource = sourceLanguage;
    if (sourceLanguage === 'auto') {
      const detected = await detect(trimmed, selectedModelId);
      actualSource = detected ?? 'unknown';
    }

    // info 源语言与目标语言相同时给出提示
    if (actualSource === targetLanguage) {
      message.warning('源语言与目标语言相同，请选择不同的语言');
      return;
    }

    // info 重置流式渲染
    smoothStream.reset('');
    setDisplayText('');
    setTargetText('');

    // info 执行翻译
    const result = await translate(trimmed, selectedModelId);
    if (result) {
      setTargetText(result);
      message.success('翻译完成');

      // info 保存到历史记录
      await addHistory({
        sourceText: trimmed,
        targetText: result,
        sourceLanguage: actualSource,
        targetLanguage: targetLanguage,
      });
    }
  }, [
    sourceText,
    sourceLanguage,
    targetLanguage,
    selectedModelId,
    isTranslating,
    isDetecting,
    detect,
    translate,
    smoothStream,
    addHistory,
  ]);

  // info 中止翻译
  const handleCancel = useCallback(() => {
    cancel();
    message.info('已停止翻译');
  }, [cancel]);

  // info 交换源语言与目标语言
  const handleSwap = useCallback(() => {
    if (sourceLanguage === 'auto') {
      message.warning('自动检测模式无法交换，请先选择具体源语言');
      return;
    }
    if (isTranslating || isDetecting) return;
    setSourceLanguage(targetLanguage);
    setTargetLanguage(sourceLanguage);
    setSourceText(targetText);
    smoothStream.reset('');
    setDisplayText('');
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
    smoothStream,
  ]);

  // info 清空源文本与译文（保留语言选择）
  const handleClear = useCallback(() => {
    setSourceText('');
    smoothStream.reset('');
    setDisplayText('');
    setTargetText('');
    resetDetect();
    cancel();
  }, [resetDetect, cancel, smoothStream]);

  // info 复制译文到剪贴板
  const handleCopy = useCallback(async () => {
    if (!displayText && !targetText) return;
    const textToCopy = displayText || targetText;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopied(true);
      message.success('已复制到剪贴板');
    } catch {
      message.error('复制失败');
    }
  }, [displayText, targetText]);

  // info 导出到笔记
  const handleExport = useCallback(async () => {
    const textToExport = displayText || targetText;
    if (!textToExport) return;
    try {
      // info 通过后端接口导出翻译结果到笔记文件
      const { NodeIPCServerUrl } = await import('../../../../consts/request');
      const { getServePort } = await import('../../../../../setupAxios');
      const port = getServePort();
      const response = await fetch(
        `http://localhost:${port}/api${NodeIPCServerUrl.TranslateExport}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            content: textToExport,
            sourceText: sourceText,
            sourceLanguage: sourceLanguage,
            targetLanguage: targetLanguage,
          }),
        },
      );
      const result = await response.json();
      if (result?.data?.success) {
        message.success('已导出到笔记');
      } else {
        message.error(result?.data?.error || '导出失败');
      }
    } catch {
      message.error('导出失败，请手动复制');
    }
  }, [displayText, targetText, sourceText, sourceLanguage, targetLanguage]);

  // info copied 复位
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  // info 是否可触发翻译
  const canTranslate = useMemo(() => {
    return sourceText.trim().length > 0 && !isTranslating && !isDetecting;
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

  // info 选择历史记录
  const handleHistorySelect = useCallback(
    (item: TranslateHistoryItem) => {
      setSourceText(item.sourceText);
      setTargetText(item.targetText);
      smoothStream.reset(item.targetText);
      setDisplayText(item.targetText);
      setSourceLanguage(item.sourceLanguage);
      setTargetLanguage(item.targetLanguage);
    },
    [smoothStream, setSourceLanguage, setTargetLanguage],
  );

  // info 滚动同步
  const handleInputScroll = useMemo(
    () =>
      scrollSyncEnabled
        ? createInputScrollHandler(inputScrollRef, outputScrollRef)
        : undefined,
    [scrollSyncEnabled],
  );

  const handleOutputScroll = useMemo(
    () =>
      scrollSyncEnabled
        ? createOutputScrollHandler(outputScrollRef, inputScrollRef)
        : undefined,
    [scrollSyncEnabled],
  );

  return (
    <PageContainer>
      <Toolbar>
        <TranslateLanguageBar
          sourceLanguage={sourceLanguage}
          targetLanguage={targetLanguage}
          onSourceLanguageChange={setSourceLanguage}
          onTargetLanguageChange={setTargetLanguage}
          onSwap={handleSwap}
          canSwap={canSwap}
          detectedLanguage={detectedLanguage}
          isTranslating={isTranslating}
          isDetecting={isDetecting}
        />
        <Actions>
          {/* info 模型选择 */}
          {modelMenuItems.length > 0 && (
            <Dropdown
              menu={{
                items: modelMenuItems,
                onClick: handleModelChange,
                selectedKeys: selectedModelId ? [selectedModelId] : [],
              }}
              trigger={['click']}
            >
              <Button size="small" style={{ fontSize: 12 }}>
                {selectedModelLabel || '选择模型'}
              </Button>
            </Dropdown>
          )}
          {/* info 翻译/停止按钮 */}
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
          {/* info 历史记录按钮 */}
          <Tooltip title="翻译历史">
            <Button
              icon={<HistoryOutlined />}
              onClick={() => setHistoryOpen(true)}
              disabled={isTranslating}
            />
          </Tooltip>
        </Actions>
      </Toolbar>

      {translateError ? (
        <ErrorBanner>翻译出错：{translateError}</ErrorBanner>
      ) : null}

      <PanesWrapper>
        <div ref={inputScrollRef} onScroll={handleInputScroll} style={{ flex: 1, display: 'flex', overflow: 'auto' }}>
          <TranslateInputPane
            value={sourceText}
            onChange={handleInputChange}
            onTranslate={handleTranslate}
            onClear={handleClear}
            disabled={isTranslating || isDetecting}
            isTranslating={isTranslating}
          />
        </div>
        <div ref={outputScrollRef} onScroll={handleOutputScroll} style={{ flex: 1, display: 'flex', overflow: 'auto' }}>
          <TranslateOutputPane
            value={displayText || targetText}
            isTranslating={isTranslating}
            copied={copied}
            onCopy={handleCopy}
            onExport={handleExport}
          />
        </div>
      </PanesWrapper>

      {/* info 翻译历史侧边栏 */}
      <TranslateHistory
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        items={historyItems}
        loading={historyLoading}
        onSelect={handleHistorySelect}
        onDelete={removeHistory}
        onClear={clearHistory}
        onRefresh={refreshHistory}
      />
    </PageContainer>
  );
};

export default TranslatePage;