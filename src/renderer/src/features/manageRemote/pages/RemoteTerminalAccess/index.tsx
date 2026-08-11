import { useCallback } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { useRemoteTerminalAccessConfig } from './hooks/useRemoteTerminalAccessConfig';
import { EnabledSwitch } from './components/EnabledSwitch';
import { IpWhitelistEditor } from './components/IpWhitelistEditor';

/** 页面容器 */
const Wrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 24px;
`;

/** 页面标题 */
const PageTitle = styled.div`
  font-size: 18px;
  font-weight: 600;
  color: ${Color.TextPrimary};
`;

/** 页面说明 */
const PageDescription = styled.div`
  font-size: 13px;
  color: ${Color.TextSecondary};
`;

/** 外部终端访问配置页 */
export const RemoteTerminalAccessPage = () => {
  /** 配置状态与操作 */
  const { config, updateLoading, handleToggleEnabled, handleSaveWhitelist } =
    useRemoteTerminalAccessConfig();

  /** 开关切换 */
  const onToggle = useCallback(
    (enabled: boolean) => {
      handleToggleEnabled(enabled);
    },
    [handleToggleEnabled],
  );

  /** 白名单保存 */
  const onSaveWhitelist = useCallback(
    (whitelist: string[]) => {
      handleSaveWhitelist(whitelist);
    },
    [handleSaveWhitelist],
  );

  return (
    <Wrapper>
      <div>
        <PageTitle>外部终端连接</PageTitle>
        <PageDescription>管理外部浏览器访问本机命令行的权限与来源控制</PageDescription>
      </div>
      <EnabledSwitch enabled={config.enabled} loading={updateLoading} onChange={onToggle} />
      <IpWhitelistEditor
        whitelist={config.ipWhitelist}
        loading={updateLoading}
        onSave={onSaveWhitelist}
      />
    </Wrapper>
  );
};

export default RemoteTerminalAccessPage;
