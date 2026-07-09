import { useState, useCallback } from 'react';
import { Modal } from 'antd';
import { useDreamingAction } from '../../../../../apis/dreaming';
import type { DreamAction } from '../../../../../apis/dreaming';
import {
  ActionsCard,
  ActionsCardTitle,
  ActionsGrid,
  ActionButton,
  ActionLabel,
  ActionDesc,
  ActionError,
  ActionSuccess,
} from '../DreamingSettingsStyles';

/* 梦境操作配置 */
const DREAM_ACTIONS: Array<{
  action: DreamAction;
  label: string;
  desc: string;
  danger?: boolean;
}> = [
  {
    action: 'backfill',
    label: '回填日记',
    desc: '扫描会话记录并补充缺失的梦境日记',
  },
  { action: 'dedupe', label: '去重日记', desc: '合并重复的梦境日记条目' },
  { action: 'repair', label: '修复产物', desc: '修复损坏的梦境产物文件' },
  {
    action: 'resetDiary',
    label: '重置日记',
    desc: '清空所有梦境日记（不可恢复）',
    danger: true,
  },
  {
    action: 'resetGrounded',
    label: '重置短期记忆',
    desc: '清空已落地的短期记忆（不可恢复）',
    danger: true,
  },
];

/* 梦境操作组件 */
export function DreamingActions() {
  /* 执行梦境操作的 hook */
  const [actionResponse, actionFetch] = useDreamingAction();
  /* 操作结果提示信息 */
  const [actionResult, setActionResult] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  /* 当前执行中的操作 */
  const [activeAction, setActiveAction] = useState<string | null>(null);

  /* 实际执行梦境操作 */
  const runAction = useCallback(
    async (action: DreamAction) => {
      setActiveAction(action);
      setActionResult(null);
      try {
        const result = await actionFetch({ data: { action } });
        if (result.data?.success) {
          setActionResult({
            type: 'success',
            message: `${DREAM_ACTIONS.find((a) => a.action === action)?.label ?? action} 执行成功`,
          });
        } else {
          setActionResult({
            type: 'error',
            message: result.data?.error || '操作失败，请稍后重试',
          });
        }
      } catch (error) {
        setActionResult({ type: 'error', message: String(error) });
      } finally {
        setActiveAction(null);
      }
    },
    [actionFetch],
  );

  /* 执行梦境操作 */
  const handleAction = useCallback(
    (action: DreamAction) => () => {
      const config = DREAM_ACTIONS.find((item) => item.action === action);
      if (config?.danger) {
        Modal.confirm({
          title: `确认执行“${config.label}”？`,
          content: '该操作不可恢复，请确认后继续。',
          okText: '确认执行',
          cancelText: '取消',
          okButtonProps: { danger: true },
          onOk: () => runAction(action),
        });
        return;
      }
      void runAction(action);
    },
    [runAction],
  );

  /* 是否正在加载 */
  const loading = actionResponse.loading;

  return (
    <ActionsCard>
      <ActionsCardTitle>梦境维护操作</ActionsCardTitle>
      <ActionsGrid>
        {DREAM_ACTIONS.map((item) => (
          <ActionButton
            key={item.action}
            type="button"
            $danger={item.danger}
            disabled={loading}
            aria-busy={loading && activeAction === item.action}
            aria-label={`${item.label}${loading && activeAction === item.action ? '，正在执行' : ''}`}
            onClick={handleAction(item.action)}
          >
            <ActionLabel>{item.label}</ActionLabel>
            <ActionDesc>{item.desc}</ActionDesc>
          </ActionButton>
        ))}
      </ActionsGrid>
      {actionResult?.type === 'error' && (
        <ActionError aria-live="polite">{actionResult.message}</ActionError>
      )}
      {actionResult?.type === 'success' && (
        <ActionSuccess aria-live="polite">{actionResult.message}</ActionSuccess>
      )}
    </ActionsCard>
  );
}
