import { t } from '../../../i18n';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Form, Modal } from 'antd';
import { useWindowWrapperConfigContext } from '../../../../../providers/windowWrapperConfig';
import { useMessage } from '../../../../../hooks/useMessage';
import { DownloaderButton } from '../../../components/ui/Button';
import {
  EMPTY_RETRY_PARAM_VALUES,
  buildRetryOverrides,
  runRetryBatch,
  summarizeRetryOutcomes,
  toRetryParamValues,
} from '../utils/retryParams';
import {
  DialogBody,
  ErrorText,
  Footer,
  ProgressText,
} from './RetryWithParamsDialog.styles';
import { RetryParamsForm } from './RetryParamsForm';
import type { RetryParamValues } from '../utils/retryParams';
import type { ReAddTaskOverrides } from '../../../../../apis/aria2/task';
import type { RetryWithParamsDialogProps } from './RetryWithParamsDialog.types';

export type { RetryWithParamsDialogProps } from './RetryWithParamsDialog.types';

/**
 * 带参数重试对话框
 * 逐条加载任务参数，支持跳过、单条应用与应用到剩余
 * @param props 对话框属性
 * @returns 对话框元素
 */
export const RetryWithParamsDialog: React.FC<RetryWithParamsDialogProps> = ({
  open,
  tasks,
  initialIndex = 0,
  loadPrefill,
  retry,
  onRetried,
  onClose,
}: RetryWithParamsDialogProps) => {
  const { containerId } = useWindowWrapperConfigContext();
  const message = useMessage();
  const [form] = Form.useForm<RetryParamValues>();
  const [index, setIndex] = useState(initialIndex);
  const [loadingPrefill, setLoadingPrefill] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  // 已完成重试与已跳过数量
  const appliedRef = useRef(0);
  const skippedRef = useRef(0);
  // 回调引用
  const loadPrefillRef = useRef(loadPrefill);
  const retryRef = useRef(retry);
  const onRetriedRef = useRef(onRetried);
  const onCloseRef = useRef(onClose);
  // 同步最新回调
  loadPrefillRef.current = loadPrefill;
  retryRef.current = retry;
  onRetriedRef.current = onRetried;
  onCloseRef.current = onClose;
  // 当前任务与忙碌状态
  const currentTask = tasks[index];
  const busy = loadingPrefill || submitting;
  // 关闭或重新打开时重置进度
  useEffect(() => {
    if (!open) return;
    setIndex(Math.min(Math.max(initialIndex, 0), Math.max(tasks.length - 1, 0)));
    appliedRef.current = 0;
    skippedRef.current = 0;
    setError('');
  }, [initialIndex, open, tasks.length]);

  // 打开或切换任务时加载预填参数
  useEffect(() => {
    if (!open || !currentTask) return;
    let active = true;
    setLoadingPrefill(true);
    setError('');
    form.resetFields();
    loadPrefillRef
      .current(currentTask.id)
      .then((prefill) => {
        if (active) form.setFieldsValue(toRetryParamValues(prefill));
      })
      .catch((err: unknown) => {
        if (active) {
          setError((err as Error).message || t('Failed to load retry parameters'));
        }
      })
      .finally(() => {
        if (active) setLoadingPrefill(false);
      });
    return () => { active = false; };
  }, [currentTask, form, open]);

  // 完成队列并刷新任务列表
  const finish = useCallback(() => {
    if (appliedRef.current > 0) onRetriedRef.current();
    onCloseRef.current();
  }, []);
  // 切换到下一条任务或结束
  const advance = useCallback(() => {
    setError('');
    if (index + 1 >= tasks.length) { finish(); return; }
    setIndex(index + 1);
  }, [finish, index, tasks.length]);

  // 跳过当前任务
  const handleSkip = useCallback(() => {
    if (busy) return;
    skippedRef.current += 1;
    advance();
  }, [advance, busy]);

  // 应用当前参数并重试当前任务
  const handleFinish = useCallback(async () => {
    if (!currentTask || busy) return;
    setSubmitting(true); setError('');
    try {
      const overrides = buildRetryOverrides(
        form.getFieldsValue(true),
        Boolean(currentTask.isBitTorrent),
      );
      await retryRef.current(currentTask.id, overrides);
      appliedRef.current += 1;
      setSubmitting(false);
      advance();
    } catch (err) {
      setError((err as Error).message || t('Failed to retry')); setSubmitting(false);
    }
  }, [advance, busy, currentTask, form]);

  // 应用当前参数到当前及剩余任务
  const handleApplyRemaining = useCallback(async () => {
    if (!currentTask || busy) return;
    setSubmitting(true); setError('');
    const overrides = buildRetryOverrides(
      form.getFieldsValue(true),
      Boolean(currentTask.isBitTorrent),
    );
    // 剩余任务保留各自的原始 URL，仅复用当前表单参数
    const retryWithTaskUrl = async (
      gid: string,
      values: ReAddTaskOverrides,
    ) => {
      if (gid === currentTask.id) {
        return retryRef.current(gid, values);
      }
      const prefill = await loadPrefillRef.current(gid);
      return retryRef.current(gid, { ...values, uris: [prefill.url] });
    };
    const outcomes = await runRetryBatch({
      tasks,
      startIndex: index,
      overrides,
      retry: retryWithTaskUrl,
    });
    // 已跳过任务计入汇总
    for (let i = 0; i < skippedRef.current; i += 1) outcomes.push('skipped');
    outcomes.forEach((item) => {
      if (item === 'success') appliedRef.current += 1;
    });
    setSubmitting(false);
    const summary = summarizeRetryOutcomes(outcomes);
    const text = t('Retry finished: {0} succeeded, {1} failed, {2} skipped', {
      '0': summary.succeeded,
      '1': summary.failed,
      '2': summary.skipped,
    });
    if (summary.failed > 0) message.warning(text);
    else message.success(text);
    finish();
  }, [busy, currentTask, finish, form, index, message, tasks]);
  // 取消并保留未处理任务
  const handleCancel = useCallback(() => {
    if (submitting) return;
    onCloseRef.current();
  }, [submitting]);
  return (
    <Modal
      open={open}
      title={t('Retry with parameters')}
      width="min(640px, calc(100% - 24px))"
      footer={null}
      centered
      destroyOnHidden
      mask={{ closable: !submitting }}
      closable={!submitting}
      className="dl-retry-params-modal"
      getContainer={() =>
        containerId ? (document.getElementById(containerId) as HTMLElement) : document.body
      }
    >
      <DialogBody>
        <ProgressText>
          {t('Task {0}/{1}: {2}', {
            '0': index + 1, '1': tasks.length, '2': currentTask?.name ?? '',
          })}
        </ProgressText>
        {error ? <ErrorText role="alert">{error}</ErrorText> : null}
        <Form
          form={form}
          layout="vertical"
          initialValues={EMPTY_RETRY_PARAM_VALUES}
          onFinish={() => void handleFinish()}
        >
          <RetryParamsForm busy={busy} />
          <Footer>
            <DownloaderButton size="sm" variant="ghost" disabled={submitting} onClick={handleCancel}>
              {t('Cancel')}
            </DownloaderButton>
            <DownloaderButton size="sm" variant="outline" disabled={busy} onClick={handleSkip}>
              {t('Skip')}
            </DownloaderButton>
            <DownloaderButton
              size="sm"
              variant="outline"
              loading={submitting}
              disabled={busy && !submitting}
              onClick={() => void handleApplyRemaining()}
            >
              {t('Apply to remaining')}
            </DownloaderButton>
            <DownloaderButton
              size="sm"
              variant="primary"
              type="submit"
              loading={submitting}
              disabled={busy && !submitting}
            >
              {t('Apply and retry')}
            </DownloaderButton>
          </Footer>
        </Form>
      </DialogBody>
    </Modal>
  );
};
