import React from 'react';
import { PanelShell } from '../../../components/Shell/PanelShell';
import { DownloaderButton } from '../../../components/ui/Button';
import { BridgeStatusCard } from './BridgeStatusCard';
import { PairingCard } from './PairingCard';
import { RevokeDialog } from './RevokeDialog';
import { TrustedClientsCard } from './TrustedClientsCard';
import type { IntegrationViewProps } from '../types';
import {
  Card,
  CardDescription,
  CardTitle,
  Hint,
  PageScroll,
  Steps,
} from '../styles';

/**
 * 扩展集成视图
 * @param props 组件属性
 * @returns 页面内容
 */
export const IntegrationView: React.FC<IntegrationViewProps> = (
  props: IntegrationViewProps,
) => {
  const {
    health,
    clients,
    loading,
    pairLoading,
    pairActionLoading,
    revokeLoading,
    pair,
    revokeTarget,
    message,
    messageError,
    onRefresh,
    onStartPair,
    onApprove,
    onDeny,
    onRequestRevoke,
    onCancelRevoke,
    onConfirmRevoke,
    containerId,
  } = props;

  return (
    <PanelShell
      title="扩展集成"
      actions={
        <DownloaderButton loading={loading} onClick={onRefresh}>
          刷新
        </DownloaderButton>
      }
    >
      <PageScroll>
        <Card>
          <CardTitle>浏览器下载接管</CardTitle>
          <CardDescription>
            安装浏览器扩展后，右键链接或浏览器原生下载会转交给下载中心创建任务。
            扩展只持有本机回环令牌，Cookie 与令牌不会写入日志。
          </CardDescription>
          <Steps>
            <li>加载 resources/download-extension 中的对应浏览器清单。</li>
            <li>在下方生成配对码，并在扩展弹窗中输入。</li>
            <li>核对扩展信息后点击“允许”，完成信任。</li>
            <li>在扩展中按需授权 Cookie 读取，并开启自动接管。</li>
          </Steps>
        </Card>

        <BridgeStatusCard health={health} />

        <PairingCard
          pair={pair}
          pairLoading={pairLoading}
          actionLoading={pairActionLoading}
          onStart={onStartPair}
          onApprove={onApprove}
          onDeny={onDeny}
        />

        <TrustedClientsCard
          clients={clients}
          revokeLoading={revokeLoading}
          onRevoke={onRequestRevoke}
        />

        {message ? <Hint $error={messageError}>{message}</Hint> : null}
      </PageScroll>

      <RevokeDialog
        client={revokeTarget}
        loading={revokeLoading}
        containerId={containerId}
        onCancel={onCancelRevoke}
        onConfirm={onConfirmRevoke}
      />
    </PanelShell>
  );
};
