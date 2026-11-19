// info ACP elicitation 内联卡：表单字段渲染 + 输入同步 + 提交/取消
// info 数据源 acpStreamStore 可见草稿 pendingElicitations（elicitation_pending 推送 + STATE 恢复）

import { memo, useCallback, useMemo, useState } from 'react';
import { App } from 'antd';
import { getAcpVisibleThreadId, useAcpVisibleDraft } from '../../utils/acpStreamStore';
import type {
  AcpElicitationField,
  AcpElicitationValue,
  PendingElicitation,
} from '../../../../../../../../shared/types/codeCliAcp';
import { useCodeCliAcpElicitation } from '../../apis/codeCliAcp';
import { useI18n } from '../../i18n';
import {
  ActionButton,
  ActionRow,
  CardHead,
  CardTitle,
  CheckRow,
  DeadlineHint,
  ElicitationCard,
  FieldDescription,
  FieldLabel,
  FieldList,
  FieldRow,
  MessageText,
  RequiredMark,
  SelectInput,
  StatusHint,
  TextInput,
} from './agentChatAcpElicitationCard.styles';

// info 字段当前值（缺省回退字段默认值）
function readFieldValue(field: AcpElicitationField, values: Record<string, AcpElicitationValue>): AcpElicitationValue {
  const value = values[field.name];
  if (value !== undefined) {
    return value;
  }
  if (field.type === 'array') {
    return [];
  }
  if (field.type === 'boolean') {
    return false;
  }
  if (field.type === 'number' || field.type === 'integer') {
    return typeof field.defaultValue === 'number' ? field.defaultValue : 0;
  }
  return typeof field.defaultValue === 'string' ? field.defaultValue : '';
}

// info 数值输入归一（非法值保留 0，避免 NaN 进入配置）
function parseNumberInput(raw: string): number {
  const value = Number(raw);
  return Number.isFinite(value) ? value : 0;
}

// info 复选框组当前选中项
function readArrayValue(field: AcpElicitationField, values: Record<string, AcpElicitationValue>): string[] {
  const value = values[field.name];
  return Array.isArray(value) ? value : [];
}

/** 单条 elicitation 表单卡 */
const ElicitationEntry = memo(function ElicitationEntry(props: { pending: PendingElicitation }) {
  const { t } = useI18n();
  const { message } = App.useApp();
  const { pending } = props;
  const [values, setValues] = useState<Record<string, AcpElicitationValue>>(() => ({ ...pending.initialValues }));
  const [submitting, setSubmitting] = useState(false);
  const [answered, setAnswered] = useState(false);
  const [failed, setFailed] = useState(false);
  const [, submitElicitation] = useCodeCliAcpElicitation();
  // info 截止时间展示（渲染期只做时间格式化，无耗时计算）
  const deadlineLabel = useMemo(() => new Date(pending.deadline).toLocaleTimeString(), [pending.deadline]);

  /** 同步当前值到主进程（超时提交当前值的依据） */
  const syncValues = useCallback(
    (next: Record<string, AcpElicitationValue>) => {
      const threadId = getAcpVisibleThreadId();
      if (!threadId) {
        return;
      }
      void submitElicitation({ data: { threadId, requestId: pending.requestId, action: 'update', values: next } }).catch(
        () => {
          // info 同步失败不阻断本地编辑；提交时仍会带全量值
        },
      );
    },
    [submitElicitation, pending.requestId],
  );

  /** 更新单字段并同步当前值 */
  const updateField = useCallback(
    (name: string, value: AcpElicitationValue) => {
      setValues((prev) => {
        const next = { ...prev, [name]: value };
        syncValues(next);
        return next;
      });
    },
    [syncValues],
  );

  /** 提交表单 */
  const handleSubmit = useCallback(() => {
    if (submitting || answered) {
      return;
    }
    const threadId = getAcpVisibleThreadId();
    if (!threadId) {
      return;
    }
    setSubmitting(true);
    setFailed(false);
    submitElicitation({ data: { threadId, requestId: pending.requestId, action: 'accept', values } })
      .then((res) => {
        if (res.data?.data?.error) {
          setFailed(true);
          message.error(res.data.data.error.message || t('agent.acp.elicitation.submitFailed'));
          return;
        }
        setAnswered(true);
      })
      .catch(() => {
        setFailed(true);
        message.error(t('agent.acp.elicitation.submitFailed'));
      })
      .finally(() => setSubmitting(false));
  }, [submitting, answered, submitElicitation, pending.requestId, values, message, t]);

  /** 取消表单 */
  const handleCancel = useCallback(() => {
    if (submitting || answered) {
      return;
    }
    const threadId = getAcpVisibleThreadId();
    if (!threadId) {
      return;
    }
    setSubmitting(true);
    submitElicitation({ data: { threadId, requestId: pending.requestId, action: 'cancel' } })
      .catch(() => {
        // info 取消失败：主进程超时兜底会继续收敛
      })
      .finally(() => setSubmitting(false));
  }, [submitting, answered, submitElicitation, pending.requestId]);

  return (
    <ElicitationCard>
      <CardHead>
        <CardTitle>{t('agent.acp.elicitation.title')}</CardTitle>
        <DeadlineHint>{deadlineLabel}</DeadlineHint>
      </CardHead>
      {pending.form.message ? <MessageText>{pending.form.message}</MessageText> : null}
      <FieldList>
        {pending.form.fields.map((field) => {
          const value = readFieldValue(field, values);
          return (
            <FieldRow key={field.name}>
              <FieldLabel>
                {field.title}
                {field.required ? <RequiredMark>*</RequiredMark> : null}
              </FieldLabel>
              {field.description ? <FieldDescription>{field.description}</FieldDescription> : null}
              {field.type === 'boolean' ? (
                <CheckRow>
                  <input
                    type="checkbox"
                    checked={value === true}
                    disabled={submitting || answered}
                    onChange={(event) => updateField(field.name, event.target.checked)}
                  />
                  {field.title}
                </CheckRow>
              ) : field.options && field.type === 'array' ? (
                field.options.map((option) => {
                  const list = readArrayValue(field, values);
                  return (
                    <CheckRow key={option.value}>
                      <input
                        type="checkbox"
                        checked={list.includes(option.value)}
                        disabled={submitting || answered}
                        onChange={(event) => {
                          const next = event.target.checked
                            ? [...list, option.value]
                            : list.filter((item) => item !== option.value);
                          updateField(field.name, next);
                        }}
                      />
                      {option.title}
                    </CheckRow>
                  );
                })
              ) : field.options ? (
                <SelectInput
                  value={typeof value === 'string' ? value : ''}
                  disabled={submitting || answered}
                  onChange={(event) => updateField(field.name, event.target.value)}
                >
                  <option value="">{t('agent.acp.elicitation.choose')}</option>
                  {field.options.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.title}
                    </option>
                  ))}
                </SelectInput>
              ) : field.type === 'number' || field.type === 'integer' ? (
                <TextInput
                  type="number"
                  value={typeof value === 'number' ? value : 0}
                  disabled={submitting || answered}
                  onChange={(event) => updateField(field.name, parseNumberInput(event.target.value))}
                />
              ) : (
                <TextInput
                  type="text"
                  value={typeof value === 'string' ? value : ''}
                  disabled={submitting || answered}
                  onChange={(event) => updateField(field.name, event.target.value)}
                />
              )}
            </FieldRow>
          );
        })}
      </FieldList>
      <ActionRow>
        <ActionButton type="button" $tone="primary" $disabled={submitting || answered} disabled={submitting || answered} onClick={handleSubmit}>
          {t('agent.acp.elicitation.submit')}
        </ActionButton>
        <ActionButton type="button" $tone="neutral" $disabled={submitting || answered} disabled={submitting || answered} onClick={handleCancel}>
          {t('agent.acp.elicitation.cancel')}
        </ActionButton>
        {answered ? <StatusHint $tone="success">{t('agent.acp.elicitation.answered')}</StatusHint> : null}
        {failed ? <StatusHint $tone="error">{t('agent.acp.elicitation.submitFailed')}</StatusHint> : null}
      </ActionRow>
    </ElicitationCard>
  );
});

/** ACP elicitation 卡组：无待填写表单不渲染；多条排队纵列展示 */
export const AgentChatAcpElicitationCard = memo(function AgentChatAcpElicitationCard() {
  const draft = useAcpVisibleDraft();
  const pending = draft?.pendingElicitations ?? [];
  if (pending.length === 0) {
    return null;
  }
  return (
    <>
      {pending.map((item) => (
        <ElicitationEntry key={item.requestId} pending={item} />
      ))}
    </>
  );
});
