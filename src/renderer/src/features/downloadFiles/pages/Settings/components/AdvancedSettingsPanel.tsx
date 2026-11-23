import { t } from '../../../i18n';
import React, { useCallback } from 'react';
import { Spinner } from '../../../components/ui/Feedback';
import { useGetAdvancedInfo } from '../../../../../apis/aria2/advanced';
import { PanelBody, StatusLine } from './PanelStyles';
import { RpcSecretSection } from './RpcSecretSection';
import { EnginePersistenceSection } from './EnginePersistenceSection';
import { ConfigPathsSection } from './ConfigPathsSection';

/**
 * 高级设置面板
 * 汇集 RPC 密钥、引擎持久化与配置文件位置
 */
export const AdvancedSettingsPanel: React.FC = () => {
  const [infoResult, refetch] = useGetAdvancedInfo();
  const info = infoResult.data;

  /** 刷新高级设置信息 */
  const handleRefresh = useCallback(async (): Promise<void> => {
    await refetch();
  }, [refetch]);

  if (!info) {
    return (
      <PanelBody>
        <StatusLine>
          <span>
            <Spinner $size={14} /> {t('Loading advanced settings...')}
          </span>
        </StatusLine>
      </PanelBody>
    );
  }

  return (
    <PanelBody>
      <RpcSecretSection
        configured={info.rpcSecret.configured}
        masked={info.rpcSecret.masked}
        onChanged={handleRefresh}
      />
      <EnginePersistenceSection
        persistence={info.persistence}
        onSaved={handleRefresh}
      />
      <ConfigPathsSection paths={info.paths} />
    </PanelBody>
  );
};
