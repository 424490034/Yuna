/**
 * 辅助服务策略设置卡：judge / 辅助角色模型可限定为仅当前会话 provider，或整体关闭。
 *
 * 读取 agent.auxiliaryModelPolicy 并在「智能体行为」分区回写；
 * 保存期间按钮进入 loading，失败给出反馈。
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, message } from 'antd';

import {
  DEFAULT_IDE_AUXILIARY_MODEL_POLICY,
  normalizeIdeAuxiliaryModelPolicy,
  readIdeAuxiliaryModelPolicyFromSettings,
  type IdeAuxiliaryModelPolicy,
} from '../../vendor/shared/ide/auxiliaryModelPolicy';
import { useI18n } from '../../i18n';
import { VoidSelect } from '../common/VoidSelect';

interface SettingsAuxiliaryModelPolicyCardProps {
  /** 渲染传入 shell；缺省取当前窗口注册的 shell，便于测试注入 */
  shell?: NonNullable<Window['yunaShell']> | null;
}

/** 策略类别键 */
type PolicyKind = 'judge' | 'auxiliary';

/** 读取持久化辅助服务策略（无 shell 时返回缺省） */
async function loadAuxiliaryPolicy(
  shell: NonNullable<Window['yunaShell']> | null | undefined,
): Promise<IdeAuxiliaryModelPolicy> {
  if (!shell) {
    return { ...DEFAULT_IDE_AUXILIARY_MODEL_POLICY };
  }
  const snapshot = await shell.invoke('settings:get');
  return readIdeAuxiliaryModelPolicyFromSettings(snapshot);
}

/** 辅助服务策略设置卡 */
export function SettingsAuxiliaryModelPolicyCard({
  shell: shellProp,
}: SettingsAuxiliaryModelPolicyCardProps) {
  const { t } = useI18n();
  // info 优先使用显式注入的 shell（测试），否则取当前窗口注入的 shell
  const shell =
    shellProp !== undefined ? shellProp : typeof window === 'undefined' ? undefined : window.yunaShell;
  const [policy, setPolicy] = useState<IdeAuxiliaryModelPolicy>({
    ...DEFAULT_IDE_AUXILIARY_MODEL_POLICY,
  });
  // info 首次读取期间禁用输入，避免覆盖尚未回显的持久化值
  const [loading, setLoading] = useState(Boolean(shell));
  // info 保存请求期间进入 loading，防止重复提交
  const [saving, setSaving] = useState(false);

  /** 读取设置并回填策略 */
  const reload = useCallback(async () => {
    if (!shell) {
      setLoading(false);
      return;
    }
    try {
      setPolicy(await loadAuxiliaryPolicy(shell));
    } catch {
      // info 读取失败保持缺省，不阻断设置页
    } finally {
      setLoading(false);
    }
  }, [shell]);

  // info 仅随 shell 变化触发首次读取，避免依赖 useCallback 造成重复执行
  useEffect(() => {
    let cancelled = false;
    if (!shell) {
      setLoading(false);
      return undefined;
    }
    setLoading(true);
    loadAuxiliaryPolicy(shell)
      .then((next) => {
        if (!cancelled) {
          setPolicy(next);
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

  /** 保存策略：写入前归一，成功后回读确认 */
  const save = useCallback(async () => {
    if (!shell) {
      return;
    }
    const normalized = normalizeIdeAuxiliaryModelPolicy(policy);
    setSaving(true);
    try {
      const result = (await shell.invoke('settings:set', {
        agent: { auxiliaryModelPolicy: normalized },
      })) as { ok?: boolean; error?: string } | undefined;
      if (result && result.ok === false) {
        throw new Error(result.error ?? 'settings-set-failed');
      }
      setPolicy(normalized);
      message.success(t('settings.auxiliaryPolicy.saved'));
      await reload();
    } catch {
      message.error(t('settings.auxiliaryPolicy.saveFailed'));
    } finally {
      setSaving(false);
    }
  }, [policy, reload, shell, t]);

  /** 模式下拉选项 */
  const modeOptions = useMemo(
    () => [
      { value: 'allow', label: t('settings.auxiliaryPolicy.modeAllow') },
      { value: 'session-provider', label: t('settings.auxiliaryPolicy.modeSessionProvider') },
      { value: 'off', label: t('settings.auxiliaryPolicy.modeOff') },
    ],
    [t],
  );

  /** 更新单个策略类别（写入前归一，非法值回落 allow） */
  const patchMode = useCallback((kind: PolicyKind, next: string) => {
    setPolicy((prev) => normalizeIdeAuxiliaryModelPolicy({ ...prev, [kind]: next }));
  }, []);

  return (
    <section className="ref-settings-section">
      <div className="ref-settings-agent-card">
        <div className="ref-settings-agent-card-title">{t('settings.auxiliaryPolicy.title')}</div>
        <p className="ref-settings-agent-card-desc ref-settings-a-desc-top">
          {t('settings.auxiliaryPolicy.desc')}
        </p>
        <div className="ref-settings-field">
          <span>{t('settings.auxiliaryPolicy.judgeLabel')}</span>
          <VoidSelect
            ariaLabel={t('settings.auxiliaryPolicy.judgeLabel')}
            value={policy.judge}
            disabled={loading || saving}
            onChange={(next) => patchMode('judge', next)}
            options={modeOptions}
          />
          <span className="ref-settings-field-hint">{t('settings.auxiliaryPolicy.judgeHint')}</span>
        </div>
        <div className="ref-settings-field">
          <span>{t('settings.auxiliaryPolicy.auxiliaryLabel')}</span>
          <VoidSelect
            ariaLabel={t('settings.auxiliaryPolicy.auxiliaryLabel')}
            value={policy.auxiliary}
            disabled={loading || saving}
            onChange={(next) => patchMode('auxiliary', next)}
            options={modeOptions}
          />
          <span className="ref-settings-field-hint">
            {t('settings.auxiliaryPolicy.auxiliaryHint')}
          </span>
        </div>
        <Button loading={saving} disabled={loading} onClick={save}>
          {t('settings.auxiliaryPolicy.save')}
        </Button>
      </div>
    </section>
  );
}
