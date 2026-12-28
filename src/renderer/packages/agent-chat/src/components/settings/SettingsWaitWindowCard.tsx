/**
 * 等待窗口设置卡：读取根域 wait.windowMs 并在「行为」分区回写。
 *
 * 0 表示沿用默认等待行为；保存期间按钮进入 loading，失败给出反馈。
 */

import { useCallback, useEffect, useState } from 'react';
import { Button, message } from 'antd';

import {
  normalizeWaitWindowMs,
  readWaitWindowMsFromSettings,
  WAIT_WINDOW_DEFAULT_MS,
  WAIT_WINDOW_MAX_MS,
  WAIT_WINDOW_SETTING_ID,
} from '../../vendor/shared/ide/waitWindowSetting';
import { useI18n } from '../../i18n';
import { useSettingsProvenance } from '../../hooks/useSettingsProvenance';
import { SettingsFieldAuxFromProvenance } from './SettingsFieldAux';

interface SettingsWaitWindowCardProps {
  /** 渲染传入 shell；缺省取当前窗口注册的 shell，便于测试注入 */
  shell?: NonNullable<Window['yunaShell']> | null;
}

/** 等待窗口来源键清单（模块级固定，避免 Hook 依赖每次渲染重建） */
const WAIT_WINDOW_PROVENANCE_KEYS = [WAIT_WINDOW_SETTING_ID];

/** 读取持久化等待窗口（无 shell 时返回默认值） */
async function loadWaitWindowValue(
  shell: NonNullable<Window['yunaShell']> | null | undefined,
): Promise<number> {
  if (!shell) {
    return WAIT_WINDOW_DEFAULT_MS;
  }
  const snapshot = await shell.invoke('settings:get');
  return readWaitWindowMsFromSettings(snapshot);
}

/** 等待窗口设置卡 */
export function SettingsWaitWindowCard({ shell: shellProp }: SettingsWaitWindowCardProps) {
  const { t } = useI18n();
  // info 优先使用显式注入的 shell（测试），否则取当前窗口注入的 shell
  const shell =
    shellProp !== undefined ? shellProp : typeof window === 'undefined' ? undefined : window.yunaShell;
  // info 输入框保留字符串便于编辑，保存时再归一为数字
  const [value, setValue] = useState('0');
  // info 首次读取期间禁用输入，避免覆盖尚未回显的持久化值
  const [loading, setLoading] = useState(Boolean(shell));
  // info 保存请求期间进入 loading，防止重复提交
  const [saving, setSaving] = useState(false);
  // info 运行设置来源快照：展示默认值与来源层辅助信息
  const provenance = useSettingsProvenance({
    keys: WAIT_WINDOW_PROVENANCE_KEYS,
    revision: value,
  });

  /** 读取设置并回填窗口值 */
  const reload = useCallback(async () => {
    if (!shell) {
      setLoading(false);
      return;
    }
    try {
      setValue(String(await loadWaitWindowValue(shell)));
    } catch {
      // info 读取失败保持默认 0，不阻断设置页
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
    loadWaitWindowValue(shell)
      .then((windowMs) => {
        if (!cancelled) {
          setValue(String(windowMs));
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

  /** 保存窗口值：非法值归一为 0，成功后回读确认 */
  const save = useCallback(async () => {
    if (!shell) {
      return;
    }
    const normalized = normalizeWaitWindowMs(Number(value));
    setSaving(true);
    try {
      const result = (await shell.invoke('settings:set', { wait: { windowMs: normalized } })) as
        | { ok?: boolean; error?: string }
        | undefined;
      if (result && result.ok === false) {
        throw new Error(result.error ?? 'settings-set-failed');
      }
      setValue(String(normalized));
      message.success(t('settings.waitWindow.saved'));
      await reload();
    } catch {
      message.error(t('settings.waitWindow.saveFailed'));
    } finally {
      setSaving(false);
    }
  }, [reload, shell, t, value]);

  return (
    <section className="ref-settings-section">
      <div className="ref-settings-agent-card">
        <div className="ref-settings-agent-card-title">{t('settings.waitWindow.title')}</div>
        <p className="ref-settings-agent-card-desc ref-settings-a-desc-top">
          {t('settings.waitWindow.desc')}
        </p>
        <label className="ref-settings-field">
          <span>{t('settings.waitWindow.valueLabel')}</span>
          <input
            type="number"
            min={0}
            max={WAIT_WINDOW_MAX_MS}
            step={1000}
            className="ref-settings-agent-number"
            aria-label={t('settings.waitWindow.valueLabel')}
            value={value}
            disabled={loading || saving}
            onChange={(event) => setValue(event.target.value)}
          />
          <span className="ref-settings-field-hint">{t('settings.waitWindow.valueHint')}</span>
          <SettingsFieldAuxFromProvenance
            settingId={WAIT_WINDOW_SETTING_ID}
            entry={provenance.entries[WAIT_WINDOW_SETTING_ID]}
          />
        </label>
        <Button loading={saving} disabled={loading} onClick={save}>
          {t('settings.waitWindow.save')}
        </Button>
      </div>
    </section>
  );
}
