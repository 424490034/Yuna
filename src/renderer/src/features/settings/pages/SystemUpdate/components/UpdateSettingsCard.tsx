import React from 'react';
import { Switch } from 'antd';
import type { AutoUpdateSettingField, AutoUpdateSettings } from '../types';
import {
  RowBody,
  RowDescription,
  RowDivider,
  RowTitle,
  SectionTitle,
  SettingRow,
  SettingsCard,
  SettingsError,
  SettingsSection,
} from '../detailStyles';

/** 更新偏好卡属性 */
interface UpdateSettingsCardProps {
  /** 已保存偏好 */
  settings: AutoUpdateSettings;
  /** 正在保存的字段 */
  savingField: AutoUpdateSettingField | null;
  /** 错误提示 */
  error: string;
  /** 切换自动更新 */
  onToggleEnabled: () => void;
  /** 切换差分下载 */
  onToggleDifferential: () => void;
}

/** 更新偏好卡：真实写入 IDE 共享设置 */
export const UpdateSettingsCard = ({
  settings,
  savingField,
  error,
  onToggleEnabled,
  onToggleDifferential,
}: UpdateSettingsCardProps) => {
  const saving = savingField !== null;
  return (
    <SettingsSection>
      <SectionTitle>更新设置</SectionTitle>
      <SettingsCard>
        <SettingRow>
          <RowBody>
            <RowTitle>启用自动更新</RowTitle>
            <RowDescription>
              打开后立即检查一次，之后每次启动自动检查；下载与安装由你确认
            </RowDescription>
          </RowBody>
          <Switch
            checked={settings.enabled}
            loading={savingField === 'enabled'}
            disabled={saving}
            aria-label="启用自动更新"
            aria-busy={savingField === 'enabled'}
            onChange={onToggleEnabled}
          />
        </SettingRow>
        <RowDivider />
        <SettingRow>
          <RowBody>
            <RowTitle>允许差分更新</RowTitle>
            <RowDescription>
              开启后由更新器下载变更部分；关闭后通过下载中心下载完整安装包，可在下载中心暂停、继续、取消或重试
            </RowDescription>
          </RowBody>
          <Switch
            checked={settings.allowDifferential}
            loading={savingField === 'allowDifferential'}
            disabled={saving || !settings.enabled}
            aria-label="允许差分更新"
            aria-busy={savingField === 'allowDifferential'}
            onChange={onToggleDifferential}
          />
        </SettingRow>
      </SettingsCard>
      {error && <SettingsError role="alert">{error}</SettingsError>}
    </SettingsSection>
  );
};
