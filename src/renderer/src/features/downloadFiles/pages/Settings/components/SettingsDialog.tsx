import { t } from '../../../i18n';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
import { DownloaderButton } from '../../../components/ui/Button';
import { Spinner } from '../../../components/ui/Feedback';
import { DownloaderTheme } from '../../../styles/tokens';
import type { LoadPreferencesResponse } from '../../../../../apis/aria2/app';
import type { SettingCardDef, SettingField } from '../constants';
import { RESTART_KEYS } from '../constants';
import { parseConfigNumber } from '../utils';
import { NatSettingsPanel } from './NatSettingsPanel';
import { NatDiagnosticsPanel } from './NatDiagnosticsPanel';
import { GeoIpPanel } from './GeoIpPanel';
import { MediaToolsPanel } from './MediaToolsPanel';
import { NetworkStatusPanel } from './NetworkStatusPanel';
import { SpeedLimitSettingsPanel } from './SpeedLimitSettingsPanel';
import { ProxySettingsPanel } from './ProxySettingsPanel';

/** 主体 */
const Body = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
  max-height: 62vh;
  padding: 16px;
  overflow: auto;
`;

/** 分组 */
const Group = styled.section`
  display: flex;
  flex-direction: column;
  gap: 10px;
`;

/** 分组标题 */
const GroupTitle = styled.h3`
  margin: 0;
  font-size: ${DownloaderTheme.fontSize.form};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
`;

/** 字段行 */
const FieldRow = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr) 220px;
  align-items: center;
  gap: 16px;
  padding: 6px 0;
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
  gap: 2px;
`;

/** 字段标签 */
const FieldLabel = styled.span`
  font-size: ${DownloaderTheme.fontSize.small};
  font-weight: ${DownloaderTheme.fontWeight.medium};
`;

/** 字段说明 */
const FieldHint = styled.span`
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 底部 */
const Footer = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  padding: 12px 16px;
  border-top: 1px solid var(--dl-border);
`;

/** 关于信息 */
const AboutRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: ${DownloaderTheme.fontSize.small};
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
  const [preferencesResult, refetchPreferences] = useLoadPreferences(true);
  const [, changeOptions] = useChangeGlobalOptions({ options: {} }, true);
  const [, savePreference] = useSavePreference({ preferences: {} }, true);
  const [, saveRestartPreference] = useSaveRestartPreference();
  const [, restartEngine] = useRestartEngine();
  const [versionResult] = useGetVersion();
  const [draft, setDraft] = useState<Record<string, DraftValue>>({});
  const [initial, setInitial] = useState<Record<string, DraftValue>>({});
  const [saving, setSaving] = useState(false);
  const customCard = [
    'nat',
    'natDiagnostics',
    'geoip',
    'speedLimit',
    'proxy',
    'mediaTools',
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

  // 保存
  const handleSave = useCallback(async () => {
    if (!card || !dirty) {
      onClose();
      return;
    }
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
          // 空数字不写入，避免把引擎配置写成空字符串
          if (
            field.type === 'number' &&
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
        dispatch({ type: 'STNGTHEME', payload: userUpdates.theme });
      }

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
    dirty,
    dispatch,
    draft,
    initial,
    message,
    onClose,
    refetchPreferences,
    restartEngine,
    savePreference,
    saveRestartPreference,
  ]);

  return (
    <Modal
      open={Boolean(card)}
      onCancel={onClose}
      footer={null}
      title={card?.title ?? ''}
      width="min(640px, calc(100% - 24px))"
      centered
      destroyOnHidden
      className="dl-add-task-modal"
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
        {card?.id === 'about' ? (
          <AboutContent
            version={versionResult.data?.version ?? '—'}
            engineInfo={preferencesResult.data}
          />
        ) : null}
        {card?.id === 'nat' ? <NatSettingsPanel /> : null}
        {card?.id === 'natDiagnostics' ? <NatDiagnosticsPanel /> : null}
        {card?.id === 'geoip' ? <GeoIpPanel /> : null}
        {card?.id === 'speedLimit' ? <SpeedLimitSettingsPanel /> : null}
        {card?.id === 'proxy' ? <ProxySettingsPanel /> : null}
        {card?.id === 'mediaTools' ? <MediaToolsPanel /> : null}
        {card?.id === 'network' ? <NetworkStatusPanel /> : null}
        {!customCard
          ? card?.groups.map((group) => (
              <Group key={group.title}>
                <GroupTitle>{group.title}</GroupTitle>
                {group.fields.map((field) => (
                  <FieldRow key={field.key}>
                    <FieldText>
                      <FieldLabel>{field.label}</FieldLabel>
                      {field.desc ? <FieldHint>{field.desc}</FieldHint> : null}
                    </FieldText>
                    <FieldControl
                      field={field}
                      value={draft[field.key]}
                      onChange={(value) => setField(field.key, value)}
                    />
                  </FieldRow>
                ))}
              </Group>
            ))
          : null}
      </Body>
      <Footer>
        <DownloaderButton size="sm" variant="outline" onClick={onClose}>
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
  );
};

/** 字段控件属性 */
interface FieldControlProps {
  /** 字段 */
  field: SettingField;
  /** 当前值 */
  value?: DraftValue;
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
  onChange,
}: FieldControlProps) => {
  if (field.type === 'switch') {
    return (
      <DownloaderSwitch
        checked={Boolean(value)}
        ariaLabel={field.label}
        onChange={(checked) => onChange(checked)}
      />
    );
  }

  if (field.type === 'select') {
    return (
      <DownloaderSelect
        options={field.options ?? []}
        value={String(value ?? '')}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  }

  if (field.type === 'folder') {
    return (
      <FolderSelectInput
        value={String(value ?? '')}
        onChange={(next) => onChange(next ?? '')}
      />
    );
  }

  if (field.type === 'number') {
    return (
      <DownloaderInput
        type="number"
        min={field.min}
        max={field.max}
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
        value={String(value ?? '')}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  }

  return (
    <DownloaderInput
      value={String(value ?? '')}
      onChange={(event) => onChange(event.target.value)}
    />
  );
};

/** 关于内容属性 */
interface AboutContentProps {
  /** 应用版本 */
  version: string;
  /** 偏好数据 */
  engineInfo?: LoadPreferencesResponse;
}

/**
 * 关于信息
 * @param props 关于属性
 * @returns 关于内容
 */
const AboutContent: React.FC<AboutContentProps> = ({
  version,
  engineInfo,
}: AboutContentProps) => {
  return (
    <Group>
      <GroupTitle>{t("Download Center")}</GroupTitle>
      <AboutRow>
        <span>{t("Apply")}</span>
        <span>{t("Yuan Platform · Download Center")}</span>
      </AboutRow>
      <AboutRow>
        <span>{t("Engine version")}</span>
        <span>Aria2 {version}</span>
      </AboutRow>
      <AboutRow>
        <span>{t("RPC port")}</span>
        <span>{String(engineInfo?.system.rpcListenPort ?? '—')}</span>
      </AboutRow>
      <AboutRow>
        <span>{t("Local data")}</span>
        <span>{t("Activity and notifications are kept for 7 days / 50MB")}</span>
      </AboutRow>
    </Group>
  );
};
