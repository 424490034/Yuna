/**
 * 本地模型简短速度测试窗口：对已加载模型发送一次非流式请求。
 */
import { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, InputNumber, Modal, Select } from 'antd';
import styled from 'styled-components';
import {
  LOCAL_LLM_UNAVAILABLE_MESSAGE,
  type LocalLlmBenchmarkResult,
  type LocalLlmSnapshot,
} from '../../../../../../../shared/localLlm/contracts';
import { localLlmApi } from '../apis/localLlmApi';
import { getYunaRootPopupContainer } from '../../../../../agent-chat/src/utils/yunaPopupContainer';
import { localLlmTheme as theme } from '../theme/localLlmTheme';
import {
  appendBenchmarkHistory,
  clearBenchmarkHistory,
  readBenchmarkHistory,
  type BenchmarkHistoryItem,
} from '../utils/benchmarkHistoryStore';
import { TermHint } from './TermHint';
import { useLocalLlmT } from '../i18n/useLocalLlmT';

// 表单行
const FieldRow = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 10px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-sm);
`;

// 结果或提示文字
const ResultText = styled.div`
  margin-top: 12px;
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-sm);
`;

// 提示文字
const Notice = styled.div`
  margin-top: 16px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-sm);
`;

// 历史区容器
const HistoryBox = styled.div`
  margin-top: 16px;
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

// 历史单行
const HistoryLine = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: var(--void-font-size-xs);
  color: ${theme.textSecondary};
  padding: 4px 8px;
  border-radius: var(--void-radius-sm);
  background: ${theme.overlay};
`;

// 速度测试窗口属性
interface BenchmarkDialogProps {
  // 是否打开
  open: boolean;
  // 关闭
  onClose: () => void;
  // 当前快照
  snapshot: LocalLlmSnapshot;
}

// 本地模型简短速度测试窗口
export function BenchmarkDialog(props: BenchmarkDialogProps): ReactElement {
  // 界面翻译
  const t = useLocalLlmT();
  // 已加载模型选项
  const loadedOptions = useMemo(() => {
    const ids = [
      ...new Set(
        props.snapshot.instances
          .filter((instance) => instance.state === 'ready' || instance.state === 'idle')
          .map((instance) => instance.modelId),
      ),
    ];
    return ids.map((id) => ({
      value: id,
      label: props.snapshot.models.find((model) => model.id === id)?.displayName ?? id,
    }));
  }, [props.snapshot]);
  // 选中的模型
  const [modelId, setModelId] = useState('');
  // 提示词
  const [prompt, setPrompt] = useState('');
  // 最多生成 token 数
  const [maxTokens, setMaxTokens] = useState<number | null>(64);
  // 重复运行次数
  const [runs, setRuns] = useState<number | null>(1);
  // 结果
  const [result, setResult] = useState<LocalLlmBenchmarkResult | null>(null);
  // 运行中
  const [loading, setLoading] = useState(false);
  // 运行失败
  const [failed, setFailed] = useState(false);
  // 历史记录
  const [history, setHistory] = useState<BenchmarkHistoryItem[]>(() => readBenchmarkHistory());

  // 当前模型 ID
  const selectedModelId = modelId || loadedOptions[0]?.value || '';

  // 窗口上一次打开状态（只在刚打开时清结果，测速中快照更新不清空结果）
  const prevOpenRef = useRef(false);
  // 窗口打开时重置结果并选择第一个已加载模型
  useEffect(() => {
    if (!props.open) {
      prevOpenRef.current = false;
      return;
    }
    if (prevOpenRef.current) return;
    prevOpenRef.current = true;
    setResult(null);
    setFailed(false);
    setModelId((prev) => (prev && loadedOptions.some((o) => o.value === prev) ? prev : (loadedOptions[0]?.value ?? '')));
  }, [loadedOptions, props.open]);

  // 运行一次速度测试
  const handleRun = useCallback(async () => {
    if (!selectedModelId || loading) {
      return;
    }
    setLoading(true);
    setFailed(false);
    try {
      const next = await localLlmApi.benchmarkModel({
          modelId: selectedModelId,
          ...(prompt.trim() ? { prompt: prompt.trim() } : {}),
          ...(maxTokens !== null ? { maxTokens } : {}),
          ...(runs !== null ? { runs } : {}),
      });
      setResult(next);
      setHistory(appendBenchmarkHistory(selectedModelId, next));
    } catch {
      setFailed(true);
      setResult(null);
    } finally {
      setLoading(false);
    }
  }, [loading, maxTokens, prompt, runs, selectedModelId]);

  return (
    <Modal
      rootClassName="local-llm-modal"
      open={props.open}
      title={
        <span>
          {t('llm.运行速度测试')} <TermHint termId="context" />
        </span>
      }
      footer={null}
      width={680}
      destroyOnHidden
      onCancel={props.onClose}
      getContainer={getYunaRootPopupContainer}
    >
      {loadedOptions.length === 0 ? (
        <Notice>{t('llm.请先加载一个本地模型，再进行速度测试。')}</Notice>
      ) : (
        <>
          <FieldRow>
            <span>{t('llm.模型')}</span>
            <Select
              value={selectedModelId}
              options={loadedOptions}
              onChange={setModelId}
              disabled={loading}
            />
          </FieldRow>
          <FieldRow>
            <span>{t('llm.提示词（留空使用默认）')}</span>
            <Input.TextArea
              value={prompt}
              autoSize={{ minRows: 2, maxRows: 6 }}
              disabled={loading}
              onChange={(event) => setPrompt(event.target.value)}
            />
          </FieldRow>
          <FieldRow>
            <span>{t('llm.最多生成 token')}</span>
            <InputNumber
              min={1}
              max={512}
              value={maxTokens}
              disabled={loading}
              onChange={setMaxTokens}
            />
          </FieldRow>
          <FieldRow>
            <span>{t('llm.重复次数（1–5）')}</span>
            <InputNumber
              min={1}
              max={5}
              value={runs}
              disabled={loading}
              onChange={setRuns}
            />
          </FieldRow>
          <Button
            type="primary"
            loading={loading}
            disabled={loading || !selectedModelId}
            onClick={() => {
              void handleRun();
            }}
          >
            {t('llm.开始测试')}
          </Button>
          {failed ? <ResultText>{t('llm.' + LOCAL_LLM_UNAVAILABLE_MESSAGE)}</ResultText> : null}
          {result ? (
            <ResultText>
              {t(
                'llm.{{p0}} 次中位：耗时 {{p1}} ms · 输出 {{p2}} tokens · 速度 {{p3}} token/s · 输入 {{p4}} tokens',
                {
                  p0: result.runs,
                  p1: result.medianElapsedMs,
                  p2: result.completionTokens ?? t('llm.未知'),
                  p3: result.medianTokensPerSecond ?? t('llm.未知'),
                  p4: result.promptTokens ?? t('llm.未知'),
                },
              )}
            </ResultText>
          ) : null}
          {history.length > 0 ? (
            <HistoryBox>
              <div>
                <strong>{t('llm.历史测速（最近 {{p0}} 次）', { p0: history.length })}</strong>{' '}
                <Button
                  type="link"
                  size="small"
                  onClick={() => {
                    clearBenchmarkHistory();
                    setHistory([]);
                  }}
                >
                  {t('llm.清空')}
                </Button>
              </div>
              {history.slice(0, 8).map((item) => {
                const label =
                  props.snapshot.models.find((m) => m.id === item.modelId)?.displayName ?? item.modelId;
                return (
                  <HistoryLine key={item.id}>
                    <span>{label}</span>
                    <span>
                      {item.medianTokensPerSecond ?? '—'} token/s · {item.medianElapsedMs} ms ·{' '}
                      {new Date(item.at).toLocaleTimeString('zh-CN', { hour12: false })}
                    </span>
                  </HistoryLine>
                );
              })}
            </HistoryBox>
          ) : null}
        </>
      )}
    </Modal>
  );
}
