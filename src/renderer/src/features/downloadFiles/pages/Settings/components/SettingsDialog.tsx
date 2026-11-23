import { t } from '../../../i18n';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Modal } from 'antd';
import styled from 'styled-components';
import { useDispatch } from 'react-redux';
import { useWindowWrapperConfigContext } from '../../../../../providers/windowWrapperConfig';
import { FolderSelectInput } from '../../../../../components/Form/FolderSelectInput';
import {
  useLoadPreferences,
  useSavePreference,
  useSaveRestartPreference,
} from '../../../../../apis/aria2/app';
import { useChangeGlobalOptions, useGetVersion, useRestartEngine } from '../../../../../apis/aria2/config';
import { useMessage } from '../../../../../hooks/useMessage';
import { DownloaderInput, DownloaderSelect, DownloaderSwitch } from '../../../components/ui/Form';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { DownloaderButton } from '../../../components/ui/Button';
import { Spinner } from '../../../components/ui/Feedback';
import { DownloaderTheme } from '../../../styles/tokens';
import { normalizeLocale, useI18n } from '../../../i18n';
import { DEFAULT_DOWNLOAD_LOCALE } from '../../../../../../../shared/download/locales';
import { useDownloadAppearancePreferences } from '../../../providers/DownloadAppearancePreferences';
import {
  normalizeThemeMode,
  resolveThemeScheme,
} from '../../../providers/appearancePreferences';
import type { SettingCardDef, SettingField } from '../constants';
import { RESTART_KEYS } from '../constants';
import { assessSettingsRisk, parseConfigNumber } from '../utils';
import { NatSettingsPanel } from './NatSettingsPanel';
import { NatDiagnosticsPanel } from './NatDiagnosticsPanel';
import { GeoIpPanel } from './GeoIpPanel';
import { MediaToolsPanel } from './MediaToolsPanel';
import { DirectorySettingsPanel } from './DirectorySettingsPanel';
import { ShortcutSettingsPanel } from './ShortcutSettingsPanel';
import { NetworkStatusPanel } from './NetworkStatusPanel';
import { SpeedLimitSettingsPanel } from './SpeedLimitSettingsPanel';
import { ProxySettingsPanel } from './ProxySettingsPanel';
import { AdvancedSettingsPanel } from './AdvancedSettingsPanel';
import { AboutContent } from './AboutContent';
import { SystemNotificationStatusCard } from './SystemNotificationStatusCard';

/** 主体 */
const Body = styled.div`
  display: flex;
  flex-direction: column;
  gap: 20px;
  max-height: 62vh;
  padding: 20px;
  overflow: auto;
`;

/** 分组 */
const Group = styled.section`
  display: flex;
  flex-direction: column;
  gap: 14px;
`;

/** 分组标题 */
const GroupTitle = styled.h3`
  margin: 0;
  font-size: ${DownloaderTheme.fontSize.form};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
  line-height: 1.4;
`;

/** 字段行 */
const FieldRow = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr) 220px;
  align-items: center;
  gap: 16px;
  padding: 8px 0;
  border-bottom: 1px solid color-mix(in srgb, var(--dl-border) 50%, transparent);

  &:last-child {
    border-bottom: none;
  }
`;

/** 字段文本 */
const FieldText = styled.div`
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 4px;
`;

/** 字段标签 */
const FieldLabel = styled.span`
  font-size: ${DownloaderTheme.fontSize.small};
  font-weight: ${DownloaderTheme.fontWeight.medium};
  line-height: 1.5;
`;

/** 字段说明 */
const FieldHint = styled.span`
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.6;
  color: var(--dl-muted-foreground);
`;

/** 底部 */
const Footer = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  padding: 16px 20px;
  border-top: 1px solid var(--dl-border);
`;

/** 值类型 */
type DraftValue = string | number | boolean;

/**
 * 将任意配置值归一化为布尔
 * @param raw 原始值
 * @returns 布尔值
 */
const toBoolean = (raw: unknown) =>
  raw === true || raw === 'true' || raw === 1 || raw === '1';

/** 设置对话框属性 */
export interface SettingsDialogProps {
  /** 卡片定义 */
  card: SettingCardDef | null;
  /** 关闭 */
  onClose: () => void;
}

/**
 * 设置对话框
 * @param props 对话框属性
 * @returns 设置对话框元素
 */
export const SettingsDialog: React.FC<SettingsDialogProps> = ({
  card,
  onClose,
}: SettingsDialogProps) => {
  const { containerId } = useWindowWrapperConfigContext();
  const message = useMessage();
  const dispatch = useDispatch();
  const { setLocale } = useI18n();
  const { refresh: refreshAppearance } = useDownloadAppearancePreferences();
  const [preferencesResult, refetchPreferences] = useLoadPreferences(true);
  const [, changeOptions] = useChangeGlobalOptions({ options: {} }, true);
  const [, savePreference] = useSavePreference({ preferences: {} }, true);
  const [, saveRestartPreference] = useSaveRestartPreference();
  const [, restartEngine] = useRestartEngine();
  const [versionResult] = useGetVersion();
  const [draft, setDraft] = useState<Record<string, DraftValue>>({});
  const [initial, setInitial] = useState<Record<string, DraftValue>>({});
  const [saving, setSaving] = useState(false);
  // 放弃未保存更改确认框
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false);
  // 危险设置确认框
  const [riskConfirmOpen, setRiskConfirmOpen] = useState(false);
  // 危险设置已确认标记
  const riskApprovedRef = useRef(false);
  const customCard = [
    'nat',
    'natDiagnostics',
    'geoip',
    'speedLimit',
    'proxy',
    'mediaTools',
    'directories',
    'shortcuts',
  ].includes(card?.id ?? '');

  // 打开时加载偏好
  useEffect(() => {
    if (card) {
      void refetchPreferences();
    }
  }, [card, refetchPreferences]);

  // 初始化草稿
  useEffect(() => {
    const data = preferencesResult.data;
    if (!card || !data) {
      return;
    }
    const next: Record<string, DraftValue> = {};
    card.groups.forEach((group) => {
      group.fields.forEach((field) => {
        const source = field.source === 'system' ? data.system : data.user;
        const raw = source[field.source === 'system' ? field.readKey : field.key];
        if (field.type === 'switch') {
          next[field.key] = toBoolean(raw);
        } else if (field.type === 'number') {
          next[field.key] = parseConfigNumber(raw);
        } else if (field.key === 'locale') {
          next[field.key] = normalizeLocale(raw) ?? DEFAULT_DOWNLOAD_LOCALE;
        } else {
          next[field.key] = raw === undefined ? '' : String(raw);
        }
      });
    });
    setDraft(next);
    setInitial(next);
  }, [card, preferencesResult.data]);

  // 修改字段
  const setField = useCallback((key: string, value: DraftValue) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  }, []);

  // 是否有变更
  const dirty = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(initial),
    [draft, initial],
  );

  // 当前设置变更风险
  const riskFlags = useMemo(
    () => (card ? assessSettingsRisk(card, draft, initial) : null),
    [card, draft, initial],
  );

  // 风险说明
  const riskReasons = useMemo(() => {
    if (!riskFlags) {
      return [];
    }
    const reasons: string[] = [];
    if (riskFlags.permanentDeletion) {
      reasons.push(
        t(
          'Deleting task files will now permanently delete them instead of moving them to the trash.',
        ),
      );
    }
    if (riskFlags.removeUnselectedFiles) {
      reasons.push(
        t(
          'Unselected files will be deleted automatically when downloads complete.',
        ),
      );
    }
    if (riskFlags.overwriteExisting) {
      reasons.push(
        t(
          'Existing files may be overwritten without an additional prompt.',
        ),
      );
    }
    if (riskFlags.restartEngine) {
      reasons.push(
        t(
          'Saving will restart the download engine and interrupt active downloads.',
        ),
      );
    }
    return reasons;
  }, [riskFlags]);

  // 保存设置
  const performSave = useCallback(async () => {
    if (!card) {
      return;
    }
    riskApprovedRef.current = false;
    setSaving(true);
    try {
      const systemOptions: Record<string, string> = {};
      const restartSystemOptions: Record<string, string> = {};
      const userUpdates: Record<string, unknown> = {};
      let needRestart = false;

      card.groups.forEach((group) => {
        group.fields.forEach((field) => {
          const value = draft[field.key];
          const previous = initial[field.key];

          // 仅提交发生变化的字段，避免未修改的开关被覆盖
          if (Object.is(value, previous)) {
            return;
          }
          // 空数字与空时间不写入，避免覆盖为无效配置
          if (
            (field.type === 'number' || field.type === 'time') &&
            (value === '' || value === undefined || value === null)
          ) {
            return;
          }

          if (field.source === 'system') {
            const serialized =
              typeof value === 'boolean'
                ? value
                  ? 'true'
                  : 'false'
                : String(value ?? '');
            if (RESTART_KEYS.includes(field.key)) {
              restartSystemOptions[field.key] = serialized;
            } else {
              systemOptions[field.key] = serialized;
            }
          } else {
            userUpdates[field.key] = value;
          }
          if (RESTART_KEYS.includes(field.key)) {
            needRestart = true;
          }
        });
      });

      // 手动填写代理时关闭自动检测，避免系统代理覆盖用户配置
      if (systemOptions['all-proxy']?.trim()) {
        userUpdates['auto-detect-proxy'] = false;
      }

      if (Object.keys(systemOptions).length > 0) {
        await changeOptions({ data: { options: systemOptions } });
      }
      if (Object.keys(restartSystemOptions).length > 0) {
        await saveRestartPreference({
          data: { system: restartSystemOptions },
        });
      }
      if (Object.keys(userUpdates).length > 0) {
        await savePreference({ data: { preferences: { user: userUpdates } } });
      }

      if (typeof userUpdates.theme === 'string') {
        // info 自动主题按系统偏好解析，避免宿主全局主题停留在 auto
        const systemDark =
          typeof window !== 'undefined' &&
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-color-scheme: dark)').matches;
        dispatch({
          type: 'STNGTHEME',
          payload: resolveThemeScheme(
            normalizeThemeMode(userUpdates.theme),
            systemDark,
          ),
        });
      }

      if (typeof userUpdates.locale === 'string') {
        const nextLocale = normalizeLocale(userUpdates.locale);
        if (nextLocale) {
          setLocale(nextLocale);
        }
      }

      await refreshAppearance();

      if (needRestart) {
        await restartEngine({ data: null });
      }

      message.success(t("Settings saved"));
      await refetchPreferences();
      onClose();
    } catch (err) {
      message.error((err as Error).message || t("Save failed"));
    } finally {
      setSaving(false);
    }
  }, [
    card,
    changeOptions,
    dispatch,
    draft,
    initial,
    message,
    onClose,
    refetchPreferences,
    refreshAppearance,
    restartEngine,
    savePreference,
    saveRestartPreference,
    setLocale,
  ]);

  // 保存前检查危险变更
  const handleSave = useCallback(async () => {
    if (!card || !dirty) {
      onClose();
      return;
    }
    if (
      riskFlags?.requiresConfirmation &&
      !riskApprovedRef.current
    ) {
      setRiskConfirmOpen(true);
      return;
    }
    await performSave();
  }, [card, dirty, onClose, performSave, riskFlags]);

  // 请求关闭设置
  const requestClose = useCallback(() => {
    if (saving) {
      return;
    }
    if (dirty) {
      setDiscardConfirmOpen(true);
      return;
    }
    onClose();
  }, [dirty, onClose, saving]);

  // 确认放弃更改
  const handleDiscardConfirm = useCallback(() => {
    setDiscardConfirmOpen(false);
    onClose();
  }, [onClose]);

  // 确认危险设置并保存
  const handleRiskConfirm = useCallback(() => {
    riskApprovedRef.current = true;
    setRiskConfirmOpen(false);
    void performSave();
  }, [performSave]);

  return (
    <>
      <Modal
        open={Boolean(card)}
        onCancel={requestClose}
        footer={null}
        title={card?.title ?? ''}
        width="min(640px, calc(100% - 24px))"
        centered
        destroyOnHidden
        className="dl-add-task-modal"
        mask={{ closable: !saving }}
        closable={!saving}
        keyboard={!saving}
        getContainer={() =>
          containerId
            ? (document.getElementById(containerId) as HTMLElement)
            : document.body
        }
      >
        <Body>
        {preferencesResult.loading && !customCard ? (
          <div>
            <Spinner $size={14} /> {t("Loading settings...")}
          </div>
        ) : null}
        {card?.id === 'general' ? <SystemNotificationStatusCard /> : null}
        {card?.id === 'about' ? (
          <AboutContent engineVersion={versionResult.data?.version ?? '—'} />
        ) : null}
        {card?.id === 'nat' ? <NatSettingsPanel /> : null}
        {card?.id === 'natDiagnostics' ? <NatDiagnosticsPanel /> : null}
        {card?.id === 'geoip' ? <GeoIpPanel /> : null}
        {card?.id === 'speedLimit' ? <SpeedLimitSettingsPanel /> : null}
        {card?.id === 'proxy' ? <ProxySettingsPanel /> : null}
        {card?.id === 'mediaTools' ? <MediaToolsPanel /> : null}
        {card?.id === 'directories' ? <DirectorySettingsPanel /> : null}
        {card?.id === 'shortcuts' ? <ShortcutSettingsPanel /> : null}
        {card?.id === 'network' ? <NetworkStatusPanel /> : null}
        {card?.id === 'advanced' ? <AdvancedSettingsPanel /> : null}
        {!customCard
          ? card?.groups.map((group) => (
              <Group key={group.title}>
                <GroupTitle>{group.title}</GroupTitle>
                {group.fields.map((field) => (
                  <FieldRow key={field.key}>
                     <FieldText>
                       <FieldLabel>{field.label}</FieldLabel>
                       {field.desc ? <FieldHint>{field.desc}</FieldHint> : null}
                       {field.disabledReason ? (
                         <FieldHint>{field.disabledReason}</FieldHint>
                       ) : null}
                     </FieldText>
                     <FieldControl
                       field={field}
                       value={draft[field.key]}
                       disabled={Boolean(field.disabledReason)}
                       onChange={(value) => setField(field.key, value)}
                     />
                  </FieldRow>
                ))}
              </Group>
            ))
          : null}
        </Body>
        <Footer>
          <DownloaderButton
            size="sm"
            variant="outline"
            onClick={requestClose}
          >
            {t("Close")}
          </DownloaderButton>
          {card?.id !== 'about' && !customCard ? (
            <DownloaderButton
              size="sm"
              variant="primary"
              loading={saving}
              disabled={!dirty}
              onClick={handleSave}
            >
              {t("Save")}
            </DownloaderButton>
          ) : null}
        </Footer>
      </Modal>
      <ConfirmDialog
        open={discardConfirmOpen}
        title={t("Discard unsaved changes?")}
        content={t("Your changes have not been saved and will be lost.")}
        danger
        onConfirm={handleDiscardConfirm}
        onCancel={() => setDiscardConfirmOpen(false)}
      />
      <ConfirmDialog
        open={riskConfirmOpen}
        title={t("Confirm risky settings")}
        content={riskReasons.join(' ')}
        danger
        onConfirm={handleRiskConfirm}
        onCancel={() => setRiskConfirmOpen(false)}
      />
    </>
  );
};

/** 字段控件属性 */
interface FieldControlProps {
  /** 字段 */
  field: SettingField;
  /** 当前值 */
  value?: DraftValue;
  /** 是否禁用 */
  disabled: boolean;
  /** 变更 */
  onChange: (value: DraftValue) => void;
}

/**
 * 字段控件
 * @param props 控件属性
 * @returns 控件元素
 */
const FieldControl: React.FC<FieldControlProps> = ({
  field,
  value,
  disabled,
  onChange,
}: FieldControlProps) => {
  if (field.type === 'switch') {
    return (
      <DownloaderSwitch
        checked={Boolean(value)}
        ariaLabel={field.label}
        disabled={disabled}
        onChange={(checked) => onChange(checked)}
      />
    );
  }

  if (field.type === 'select') {
    return (
      <DownloaderSelect
        options={field.options ?? []}
        value={String(value ?? '')}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  }

  if (field.type === 'folder') {
    return (
      <FolderSelectInput
        value={String(value ?? '')}
        disabled={disabled}
        onChange={(next) => onChange(next ?? '')}
      />
    );
  }

  if (field.type === 'time') {
    return (
      <DownloaderInput
        type="time"
        disabled={disabled}
        value={String(value ?? '')}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  }

  if (field.type === 'number') {
    return (
      <DownloaderInput
        type="number"
        min={field.min}
        max={field.max}
        disabled={disabled}
        value={String(value ?? '')}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  }

  if (field.type === 'password') {
    return (
      <DownloaderInput
        type="password"
        autoComplete="new-password"
        disabled={disabled}
        value={String(value ?? '')}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  }

  return (
    <DownloaderInput
      disabled={disabled}
      value={String(value ?? '')}
      onChange={(event) => onChange(event.target.value)}
    />
  );
};
