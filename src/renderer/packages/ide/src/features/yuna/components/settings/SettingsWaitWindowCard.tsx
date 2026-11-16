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
  WAIT_WINDOW_MAX_MS,
} from '../../../../../../../../shared/ide/waitWindowSetting';
import { useI18n } from '../../i18n';

interface SettingsWaitWindowCardProps {
  /** 渲染进程 shell；缺省取当前窗口注入的 shell（便于测试注入替身） */
  shell?: NonNullable<Window['yunaShell']> | null;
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

  /** 读取设置并回填窗口值 */
  const reload = useCallback(async () => {
    if (!shell) {
      setLoading(false);
      return;
    }
    try {
      const snapshot = await shell.invoke('settings:get');
      setValue(String(readWaitWindowMsFromSettings(snapshot)));
    } catch {
      // info 读取失败保持默认 0，不阻断设置页
    } finally {
      setLoading(false);
    }
  }, [shell]);

  useEffect(() => {
    void reload();
  }, [reload]);

  /** 保存窗口值：非法值归一为 0，成功后回读确认 */
  const save = useCallback(async () => {
    if (!shell) {
      return;
    }
    const normalized = normalizeWaitWindowMs(Number(value));
    setSaving(true);
    try {
      await shell.invoke('settings:set', { wait: { windowMs: normalized } });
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
        </label>
        <Button loading={saving} disabled={loading} onClick={save}>
          {t('settings.waitWindow.save')}
        </Button>
      </div>
    </section>
  );
}
