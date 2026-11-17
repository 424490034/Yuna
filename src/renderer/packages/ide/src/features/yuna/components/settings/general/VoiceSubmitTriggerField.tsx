/**
 * 「语音输入提交策略」字段：读取 stt.submitTrigger 并写回设置。
 */

import { useCallback, useEffect, useState } from 'react';
import {
  DEFAULT_STT_SUBMIT_TRIGGER,
  normalizeSttSubmitTrigger,
  type SttSubmitTrigger,
} from '../../../../../../../../../shared/ide/sttSubmitTrigger';
import { useI18n } from '../../../i18n';
import { VoidSelect } from '../../common/VoidSelect';
import { FieldRow, FieldLabel, FieldHint } from './generalVoiceSection.styles';

interface VoiceSubmitTriggerFieldProps {
  /** 渲染进程 shell（null 时不落盘，仅本地编辑） */
  shell: NonNullable<Window['yunaShell']> | null;
}

/** settings:get 响应中与本字段相关的形状 */
type SettingsSnapshot = { stt?: unknown } & Record<string, unknown>;

/** 提交策略字段 */
export function VoiceSubmitTriggerField({ shell }: VoiceSubmitTriggerFieldProps) {
  const { t } = useI18n();
  const [value, setValue] = useState<SttSubmitTrigger>(DEFAULT_STT_SUBMIT_TRIGGER);
  const [loading, setLoading] = useState(Boolean(shell));
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  // info 挂载时读取 stt 域回显，避免与其它语音字段重复加载 voice 域
  useEffect(() => {
    let cancelled = false;
    if (!shell) {
      return undefined;
    }
    shell
      .invoke('settings:get')
      .then((snapshot) => {
        if (!cancelled) {
          const stt = (snapshot as SettingsSnapshot | undefined)?.stt;
          const raw =
            stt && typeof stt === 'object' && !Array.isArray(stt)
              ? (stt as Record<string, unknown>).submitTrigger
              : undefined;
          setValue(normalizeSttSubmitTrigger(raw));
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [shell]);

  /** 切换提交策略并写回 stt.submitTrigger，保存期间禁用避免重复写入 */
  const handleChange = useCallback(
    (raw: string) => {
      const next = normalizeSttSubmitTrigger(raw);
      if (next === value) {
        return;
      }
      const previous = value;
      setValue(next);
      setSaveFailed(false);
      if (!shell) {
        return;
      }
      setSaving(true);
      void shell
        .invoke('settings:set', { stt: { submitTrigger: next } })
        .catch(() => {
          // info 保存失败回滚到原值并提示，避免界面与持久化不一致
          setValue(previous);
          setSaveFailed(true);
        })
        .finally(() => {
          setSaving(false);
        });
    },
    [shell, value],
  );

  return (
    <FieldRow>
      <FieldLabel htmlFor="ref-settings-stt-submit-trigger">
        {t('settings.general.voiceInputSubmitTrigger')}
      </FieldLabel>
      <VoidSelect
        id="ref-settings-stt-submit-trigger"
        ariaLabel={t('settings.general.voiceInputSubmitTrigger')}
        value={value}
        disabled={loading || saving}
        onChange={handleChange}
        options={[
          { value: 'never', label: t('settings.general.voiceInputSubmitNever') },
          { value: 'release', label: t('settings.general.voiceInputSubmitRelease') },
          {
            value: 'release-complete',
            label: t('settings.general.voiceInputSubmitComplete'),
          },
          { value: 'say-submit', label: t('settings.general.voiceInputSubmitSay') },
        ]}
      />
      <FieldHint>{t('settings.general.voiceInputSubmitTriggerHint')}</FieldHint>
      {saveFailed ? (
        <FieldHint role="alert">{t('settings.general.voiceInputSubmitSaveFailed')}</FieldHint>
      ) : null}
    </FieldRow>
  );
}
