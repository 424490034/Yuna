import { t } from '../../../i18n';
import React, { useCallback, useEffect, useState } from 'react';
import {
  useGetAppliedProxy,
  useImportSystemProxy,
  useValidateProxy,
} from '../../../../../apis/aria2/proxy';
import type { ProxySettings } from '../../../../../apis/aria2/proxy';
import { useSavePreference } from '../../../../../apis/aria2/app';
import { useMessage } from '../../../../../hooks/useMessage';
import { DownloaderButton } from '../../../components/ui/Button';
import { Spinner } from '../../../components/ui/Feedback';
import {
  Actions,
  PanelSection,
  PanelTitle,
  RowHint,
  StatusCard,
  StatusLine,
} from './PanelStyles';
import { ProxyStatusCard } from './ProxyStatusCard';
import { ProxySettingsFields } from './ProxySettingsFields';

/**
 * 代理设置面板
 * @returns 代理设置面板
 */
export const ProxySettingsPanel: React.FC = () => {
  const message = useMessage();
  const [appliedResult, refetch] = useGetAppliedProxy(true);
  const [importResult, importSystem] = useImportSystemProxy();
  const [validateResult, validate] = useValidateProxy();
  const [, savePreference] = useSavePreference({ preferences: {} }, true);
  const [draft, setDraft] = useState<ProxySettings | null>(null);
  const [saving, setSaving] = useState(false);

  // 首次读取
  useEffect(() => {
    void refetch();
  }, [refetch]);

  // 初始化草稿
  useEffect(() => {
    if (appliedResult.data?.settings && !draft) {
      setDraft(appliedResult.data.settings);
    }
  }, [appliedResult.data?.settings, draft]);

  // 导入系统代理
  const handleImport = useCallback(async () => {
    try {
      const response = await importSystem({ data: null });
      const result = response.data;
      if (!result?.ok) {
        message.info(result?.reason || t("No usable system proxy detected"));
        return;
      }
      setDraft(result.settings);
      await refetch();
      message.success(t("Imported and applied the system proxy"));
    } catch (error) {
      message.error((error as Error).message || t("Failed to import system proxy"));
    }
  }, [importSystem, message, refetch]);

  // 校验代理
  const handleValidate = useCallback(async () => {
    if (!draft) {
      return;
    }
    try {
      const response = await validate({ data: { settings: draft } });
      if (response.data?.ok) {
        message.success(t("Proxy configuration validated"));
      } else {
        message.error(response.data?.reason || t("Proxy configuration validation failed"));
      }
    } catch (error) {
      message.error((error as Error).message || t("Proxy validation failed"));
    }
  }, [draft, message, validate]);

  // 保存代理
  const handleSave = useCallback(async () => {
    if (!draft) {
      return;
    }
    setSaving(true);
    try {
      const validation = await validate({ data: { settings: draft } });
      if (!validation.data?.ok) {
        message.error(
          validation.data?.reason || t("Proxy configuration validation failed"),
        );
        return;
      }
      await savePreference({
        data: { preferences: { user: { proxy: draft } } },
      });
      await refetch();
      message.success(t("Proxy settings saved"));
    } catch (error) {
      message.error((error as Error).message || t("Failed to save proxy settings"));
    } finally {
      setSaving(false);
    }
  }, [draft, message, refetch, savePreference, validate]);

  if (appliedResult.loading && !draft) {
    return (
      <StatusCard>
        <StatusLine>
          <span>
            <Spinner $size={14} /> {t("Loading proxy status...")}
          </span>
        </StatusLine>
      </StatusCard>
    );
  }

  return (
    <PanelSection>
      <PanelTitle>{t("Proxy status")}</PanelTitle>
      <ProxyStatusCard applied={appliedResult.data} />
      <RowHint>
        {t(
          "Download Center proxy only affects Download Center tasks; configure IDE-internal downloads and app updates in Settings → General → IDE internal download proxy",
        )}
      </RowHint>
      {draft ? (
        <>
          <ProxySettingsFields draft={draft} onChange={setDraft} />
          <Actions>
            <DownloaderButton
              variant="outline"
              loading={importResult.loading}
              onClick={() => void handleImport()}
            >
              {t("Import system proxy")}
            </DownloaderButton>
            <DownloaderButton
              variant="outline"
              loading={validateResult.loading}
              onClick={() => void handleValidate()}
            >
              {t("Validate proxy")}
            </DownloaderButton>
            <DownloaderButton
              variant="primary"
              loading={saving}
              onClick={() => void handleSave()}
            >
              {t("Save proxy settings")}
            </DownloaderButton>
          </Actions>
        </>
      ) : null}
    </PanelSection>
  );
};
