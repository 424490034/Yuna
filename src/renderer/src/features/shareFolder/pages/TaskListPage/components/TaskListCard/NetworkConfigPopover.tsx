import { Button, QRCode, Space } from 'antd';
import React, { useMemo } from 'react';
import {
  CopyOutlined,
  CloudUploadOutlined,
  ChromeOutlined,
  QrcodeOutlined,
} from '@ant-design/icons';
import styled from 'styled-components';
import { ShareFolderModel } from '../../../../../../../../main/utils/nodeServer/types/shareFolder/taskList';
import { TaskStatusKeys } from '../../../../../../../../main/utils/nodeServer/types/shareFolder/taskStatus';
import { useSystemInfoConfigContext } from '../../../../../../providers/systemInfo';
import { OperateFolderType } from '../../../../consts/operateForm/operateFolderType';
import { copyText } from '../../../../../../utils/copy';
import { useMessage } from '../../../../../../hooks/useMessage';
import { Popover } from '../../../../../../components/Popover';
import LogoImg from '../../../../../../assets/logo.png';
import { getServePort } from '../../../../../../../setupAxios';

const ItemAction = styled(Button)`
  width: 28px;
  height: 28px;
  border: none;
  background: transparent;
  cursor: pointer;
  margin-left: 5px;
  border-radius: 4px;
  display: flex;
  align-items: center;
  justify-content: center;

  &:hover {
    background-color: #f0f0f0;
  }
`;

type NetworkConfigPopoverProps = {
  item: ShareFolderModel;
};

function getFileName(path: string) {
  // 匹配最后一个斜杠/反斜杠后的内容
  const match = path.match(/[^\\/]+$/);
  return match ? match[0] : '';
}

export const NetworkConfigPopover = ({ item }: NetworkConfigPopoverProps) => {
  const { networkInfo } = useSystemInfoConfigContext();

  const servePort = getServePort();

  const name =
    item.fileType === OperateFolderType.File ? getFileName(item.sharePath) : '';

  const { success } = useMessage();

  const configs = useMemo(() => {
    if (!networkInfo) {
      return [];
    }
    if (Array.isArray(networkInfo)) {
      return networkInfo.filter((item) => !!item.ip4);
    }
    return [networkInfo].filter((item) => !!item.ip4);
  }, [networkInfo]);

  const handleCopy = (ip: string, isUrl?: boolean) => {
    const url = `http://${ip}:${servePort}/${item.routePrefix}${name ? `/${name}` : ''}`;

    if (isUrl) {
      window.electron?.desktopApp.openInBrowser(url);
      return;
    }
    copyText(url);

    success('复制成功');
  };

  const handleCopyIpv6 = (ip: string, isUrl?: boolean) => {
    const url = `http://[${ip}]:${servePort}/${item.routePrefix}${name ? `/${name}` : ''}`;

    if (isUrl) {
      window.electron?.desktopApp.openInBrowser(url);
      return;
    }
    copyText(url);

    success('复制成功');
  };

  const popoverContent = (
    <div style={{ width: 400 }}>
      {configs.map((config, index) => {
        const ipv4Http = `http://${config.ip4}:${servePort}/${item.routePrefix}${name ? `/${name}` : ''}`;

        const ipv6Http = `http://[${config.ip6}]:${servePort}/${item.routePrefix}${name ? `/${name}` : ''}`;

        return (
          <div key={config.ifaceName}>
            <div style={{ marginBottom: 8 }}>
              <div style={{ fontWeight: 500, marginBottom: 4 }}>
                {config.ifaceName}
              </div>
              <Space
                align="center"
                style={{
                  justifyContent: 'space-between',
                  width: '100%',
                  marginBottom: 8,
                }}
              >
                <span>ipv4: {config.ip4}</span>
                <Space>
                  <Button
                    size="small"
                    icon={<CopyOutlined />}
                    onClick={() => handleCopy(config.ip4)}
                  />
                  <Button
                    size="small"
                    disabled
                    icon={<CloudUploadOutlined />}
                  />
                  <Button
                    size="small"
                    icon={<ChromeOutlined />}
                    title="浏览器打开"
                    type="primary"
                    onClick={() => handleCopy(config.ip4, true)}
                  />
                  <Popover
                    placement="left"
                    content={
                      <QRCode
                        value={ipv4Http || '-'}
                        errorLevel="H"
                        icon={LogoImg}
                      />
                    }
                  >
                    <Button
                      size="small"
                      icon={<QrcodeOutlined />}
                      title="二维码"
                      type="primary"
                    />
                  </Popover>
                </Space>
              </Space>
              <Space
                align="center"
                style={{
                  justifyContent: 'space-between',
                  width: '100%',
                  marginBottom: 8,
                }}
              >
                <span>ipv6: {config.ip6}</span>
                <Space>
                  <Button
                    size="small"
                    icon={<CopyOutlined />}
                    onClick={() => handleCopyIpv6(config.ip6)}
                  />
                  <Button
                    size="small"
                    disabled
                    icon={<CloudUploadOutlined />}
                  />
                  <Button
                    size="small"
                    type="primary"
                    icon={<ChromeOutlined />}
                    title="浏览器打开"
                    onClick={() => handleCopyIpv6(config.ip6, true)}
                  />
                  <Popover
                    placement="left"
                    content={
                      <QRCode
                        value={ipv6Http || '-'}
                        errorLevel="H"
                        icon={LogoImg}
                      />
                    }
                  >
                    <Button
                      size="small"
                      icon={<QrcodeOutlined />}
                      title="二维码"
                      type="primary"
                    />
                  </Popover>
                </Space>
              </Space>
            </div>
            {index < configs.length - 1 && (
              <div
                style={{ borderTop: '1px solid #f0f0f0', margin: '8px 0' }}
              />
            )}
          </div>
        );
      })}
    </div>
  );

  return (
    <Popover
      content={popoverContent}
      trigger="click"
      styles={{
        root: {
          paddingTop: 8,
        },
      }}
    >
      <ItemAction disabled={item.status !== TaskStatusKeys.Open}>🔗</ItemAction>
    </Popover>
  );
};
