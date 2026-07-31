import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, QRCode, Space, Switch, message } from 'antd';
import { ChromeOutlined, CopyOutlined, QrcodeOutlined, ReloadOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import { getServePort } from '../../../../../setupAxios';
import {
  useDLNAGetServerIP,
  useDLNARemoteEditConnectionCode,
  useDLNARemoteEditConfig,
  useDLNARemoteQueryConfig,
  useDLNARemoteQueryConnectionCode,
  useDLNARemoteRegenerateConnectionCode,
} from '../../../../apis/dlna';
import { Popover } from '../../../../components/Popover';
import { copyText } from '../../../../utils/copy';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';

export type MobileRemoteEntryProps = Record<string, never>;

/** 连接码格式 */
const CONNECTION_CODE_PATTERN = /^\d{6}$/;

/** DLNA 手机遥控器连接码入口 */
export const MobileRemoteEntry: React.FC<MobileRemoteEntryProps> = () => {
  /** 是否打开连接码弹层 */
  const [open, setOpen] = useState(false);

  /** 当前连接码 */
  const [connectionCode, setConnectionCode] = useState('');

  /** 当前服务器地址 */
  const [serverIP, setServerIP] = useState('');

  /** 重新拉取二维码数据的触发器 */
  const [reloadSeed, setReloadSeed] = useState(0);

  /** 查询连接码请求 */
  const [queryState, queryConnectionCode] = useDLNARemoteQueryConnectionCode();

  /** 编辑连接码请求 */
  const [editState, editConnectionCode] = useDLNARemoteEditConnectionCode();

  /** 重置连接码请求 */
  const [regenerateState, regenerateConnectionCode] = useDLNARemoteRegenerateConnectionCode();

  /** 查询服务器 IP 请求 */
  const [, getServerIP] = useDLNAGetServerIP();

  /** 查询远程配置请求 */
  const [, queryConfig] = useDLNARemoteQueryConfig();

  /** 编辑远程配置请求 */
  const [editConfigState, editConfig] = useDLNARemoteEditConfig();

  /** 是否允许系统打开 */
  const [allowSystemOpen, setAllowSystemOpen] = useState(false);

  /** 打开弹层 */
  const handleOpenChange = useCallback((nextOpen: boolean) => {
    setOpen(nextOpen);
  }, []);

  /** 拉取当前连接码与服务器地址 */
  useEffect(() => {
    if (!open) {
      return;
    }

    const run = async () => {
      try {
        const [connectionResponse, serverResponse, configResponse] = await Promise.all([
          queryConnectionCode(),
          getServerIP(),
          queryConfig(),
        ]);
        setConnectionCode(connectionResponse.data.connectionCode);
        setServerIP(serverResponse.data);
        setAllowSystemOpen(configResponse.data.allowSystemOpen);
      } catch {
        message.error('读取连接码失败');
      }
    };

    void run();
  }, [getServerIP, open, queryConfig, queryConnectionCode, reloadSeed]);

  /** 远程访问地址 */
  const remoteUrl = useMemo(() => {
    if (!connectionCode || !serverIP) {
      return '';
    }

    const servePort = getServePort();
    const apiOrigin = `http://${serverIP}:${servePort}`;

    if (process.env.NODE_ENV === 'development') {
      return `http://${serverIP}:3000/dlna-remote.html?apiOrigin=${encodeURIComponent(apiOrigin)}&connectionCode=${encodeURIComponent(connectionCode)}`;
    }

    return `${apiOrigin}/dlna-remote.html#connectionCode=${encodeURIComponent(connectionCode)}`;
  }, [connectionCode, serverIP]);

  /** 保存连接码 */
  const handleSave = useCallback(async () => {
    const nextCode = connectionCode.trim();
    if (!CONNECTION_CODE_PATTERN.test(nextCode)) {
      message.warning('请输入 6 位数字连接码');
      return;
    }

    try {
      const response = await editConnectionCode({ data: { connectionCode: nextCode } });
      setConnectionCode(response.data.connectionCode);
      message.success('连接码已保存');
    } catch {
      message.error('保存连接码失败');
    }
  }, [connectionCode, editConnectionCode]);

  /** 重置连接码 */
  const handleRegenerate = useCallback(async () => {
    try {
      const response = await regenerateConnectionCode();
      setConnectionCode(response.data.connectionCode);
      setReloadSeed((value) => value + 1);
      message.success('已重新生成连接码');
    } catch {
      message.error('重置连接码失败');
    }
  }, [regenerateConnectionCode]);

  /** 复制远程链接 */
  const handleCopyUrl = useCallback(() => {
    if (!remoteUrl) {
      return;
    }

    copyText(remoteUrl);
    message.success('已复制手机遥控器地址');
  }, [remoteUrl]);

  /** 复制连接码 */
  const handleCopyCode = useCallback(() => {
    if (!connectionCode) {
      return;
    }

    copyText(connectionCode);
    message.success('已复制连接码');
  }, [connectionCode]);

  /** 切换允许系统打开 */
  const handleAllowSystemOpenChange = useCallback(
    async (checked: boolean) => {
      try {
        await editConfig({ data: { allowSystemOpen: checked } });
        setAllowSystemOpen(checked);
        message.success(checked ? '已开启系统打开' : '已关闭系统打开');
      } catch {
        message.error('更新配置失败');
      }
    },
    [editConfig],
  );

  /** 浏览器打开 */
  const handleOpenBrowser = useCallback(() => {
    if (!remoteUrl) {
      return;
    }

    window.electron?.desktopApp.openInBrowser(remoteUrl);
  }, [remoteUrl]);

  /** 连接码状态文本 */
  const statusText = useMemo(() => {
    if (!connectionCode) {
      return '当前尚未配置连接码';
    }

    if (!CONNECTION_CODE_PATTERN.test(connectionCode)) {
      return '连接码需要是 6 位数字';
    }

    if (!remoteUrl) {
      return '正在生成扫码链接';
    }

    return '二维码可直接扫码进入手机遥控器';
  }, [connectionCode, remoteUrl]);

  return (
    <Popover
      content={
        <Content>
          <Header>
            <Title>手机连接码</Title>
            <Description>手机端既支持扫码进入，也支持手动输入 6 位连接码完成连接。</Description>
          </Header>
          <QrWrapper>
            <QRCode value={remoteUrl || '-'} size={220} errorLevel="H" />
          </QrWrapper>
          <StatusText>{statusText}</StatusText>
          <Space wrap>
            <Button size="small" icon={<CopyOutlined />} disabled={!remoteUrl} onClick={handleCopyUrl}>
              复制链接
            </Button>
            <Button size="small" icon={<ChromeOutlined />} disabled={!remoteUrl} onClick={handleOpenBrowser}>
              浏览器打开
            </Button>
            <Button
              size="small"
              icon={<ReloadOutlined />}
              loading={queryState.loading || regenerateState.loading}
              onClick={() => setReloadSeed((value) => value + 1)}
            >
              刷新二维码
            </Button>
            <Button size="small" icon={<CopyOutlined />} disabled={!connectionCode} onClick={handleCopyCode}>
              复制连接码
            </Button>
            <Button size="small" loading={queryState.loading || editState.loading} onClick={() => void handleSave()}>
              保存
            </Button>
            <Button size="small" loading={regenerateState.loading} onClick={() => void handleRegenerate()}>
              随机生成
            </Button>
          </Space>
          <SwitchRow>
            <SwitchLabel>允许系统打开</SwitchLabel>
            <Switch
              size="small"
              checked={allowSystemOpen}
              loading={editConfigState.loading}
              onChange={(checked) => void handleAllowSystemOpenChange(checked)}
            />
          </SwitchRow>
        </Content>
      }
      trigger="click"
      open={open}
      onOpenChange={handleOpenChange}
      placement="rightTop"
    >
      <Button size="small" icon={<QrcodeOutlined />} loading={queryState.loading || regenerateState.loading}>
        手机连接码
      </Button>
    </Popover>
  );
};

/** 弹层内容容器 */
const Content = styled.div`
  width: 360px;
  display: flex;
  flex-direction: column;
  gap: 12px;
`;

/** 弹层头部 */
const Header = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

/** 弹层标题 */
const Title = styled.div`
  color: ${Color.TextColor};
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Bold};
`;

/** 弹层说明 */
const Description = styled.div`
  color: ${Color.TextSecondary};
  font-size: ${FontSize.Small};
`;

/** 二维码区域 */
const QrWrapper = styled.div`
  display: flex;
  justify-content: center;
  padding: 8px 0;
`;

/** 连接码状态 */
const StatusText = styled.div`
  color: ${Color.TextSecondary};
  font-size: ${FontSize.XSmall};
`;

/** 开关行容器 */
const SwitchRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 0;
`;

/** 开关标签 */
const SwitchLabel = styled.span`
  color: ${Color.TextColor};
  font-size: ${FontSize.Small};
`;
