import React from 'react';
import styled from 'styled-components';
import { NUMBER_REGEX } from '../../../../../../../../consts/regex';
import { useLoadConfig } from '../../../../../../../../apis/aria2/app';
import { ConfigItem } from '../ConfigItem';
import { Color } from '../../../../../../../../styles/Color';
import { FontSize } from '../../../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../../../styles/FontWeight';

const normalizeText = (value: string | number | boolean) => {
  return String(value).trim();
};

const proxyUrlRegex = /^(https?|socks5h?|ftp):\/\/\S+/i;

const validateProxyUrl = (raw: string | number | boolean) => {
  const value = normalizeText(raw);
  if (!value) {
    return undefined;
  }
  if (!proxyUrlRegex.test(value)) {
    return '代理地址格式不正确，请填写带协议的地址（如 http://127.0.0.1:10809 或 socks5://127.0.0.1:10809）';
  }
  return undefined;
};

const validateProxyNoProxy = (raw: string | number | boolean) => {
  const value = normalizeText(raw);
  if (!value) {
    return undefined;
  }

  const items = value
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  if (items.length === 0) {
    return undefined;
  }

  const invalid = items.find((item) => item.includes('://'));
  if (invalid) {
    return 'No Proxy 不支持带协议的地址，请填写域名或IP（逗号分隔）';
  }

  return undefined;
};

export const NetworkConfigForm = () => {
  // API hooks
  const [{ data: configData, loading: configLoading }] = useLoadConfig();

  if (configLoading) {
    return <LoadingWrapper>正在加载配置...</LoadingWrapper>;
  }

  return (
    <FormWrapper>
      <Title>网络配置 (Network Configuration)</Title>

      <SectionTitle>代理设置 (Proxy Settings)</SectionTitle>

      <ConfigItem
        label="全局代理 (All Proxy)"
        name="all-proxy"
        type="text"
        placeholder="代理地址"
        value={(configData?.allProxy as string) || ''}
        validate={validateProxyUrl}
      />

      <ConfigItem
        label="全局代理用户名 (All Proxy User)"
        name="all-proxy-user"
        type="text"
        placeholder="代理用户名"
        value={(configData?.allProxyUser as string) || ''}
      />

      <ConfigItem
        label="全局代理密码 (All Proxy Password)"
        name="all-proxy-passwd"
        type="password"
        placeholder="代理密码"
        value={(configData?.allProxyPasswd as string) || ''}
      />

      <ConfigItem
        label="HTTP代理 (HTTP Proxy)"
        name="http-proxy"
        type="text"
        placeholder="http://127.0.0.1:10809"
        value={(configData?.httpProxy as string) || ''}
        validate={validateProxyUrl}
      />

      <ConfigItem
        label="HTTP代理用户名 (HTTP Proxy User)"
        name="http-proxy-user"
        type="text"
        placeholder="HTTP代理用户名"
        value={(configData?.httpProxyUser as string) || ''}
      />

      <ConfigItem
        label="HTTP代理密码 (HTTP Proxy Password)"
        name="http-proxy-passwd"
        type="password"
        placeholder="HTTP代理密码"
        value={(configData?.httpProxyPasswd as string) || ''}
      />

      <ConfigItem
        label="HTTPS代理 (HTTPS Proxy)"
        name="https-proxy"
        type="text"
        placeholder="https://127.0.0.1:10809"
        value={(configData?.httpsProxy as string) || ''}
        validate={validateProxyUrl}
      />

      <ConfigItem
        label="HTTPS代理用户名 (HTTPS Proxy User)"
        name="https-proxy-user"
        type="text"
        placeholder="HTTPS代理用户名"
        value={(configData?.httpsProxyUser as string) || ''}
      />

      <ConfigItem
        label="HTTPS代理密码 (HTTPS Proxy Password)"
        name="https-proxy-passwd"
        type="password"
        placeholder="HTTPS代理密码"
        value={(configData?.httpsProxyPasswd as string) || ''}
      />

      <ConfigItem
        label="FTP代理 (FTP Proxy)"
        name="ftp-proxy"
        type="text"
        placeholder="代理地址"
        value={(configData?.ftpProxy as string) || ''}
        validate={validateProxyUrl}
      />

      <ConfigItem
        label="FTP代理用户名 (FTP Proxy User)"
        name="ftp-proxy-user"
        type="text"
        placeholder="FTP代理用户名"
        value={(configData?.ftpProxyUser as string) || ''}
      />

      <ConfigItem
        label="FTP代理密码 (FTP Proxy Password)"
        name="ftp-proxy-passwd"
        type="password"
        placeholder="FTP代理密码"
        value={(configData?.ftpProxyPasswd as string) || ''}
      />

      <ConfigItem
        label="不使用代理 (No Proxy)"
        name="no-proxy"
        type="text"
        placeholder="逗号分隔的主机列表，例如: localhost,127.0.0.1"
        value={(configData?.noProxy as string) || ''}
        validate={validateProxyNoProxy}
      />

      <ConfigItem
        label="代理方法 (Proxy Method)"
        name="proxy-method"
        type="select"
        value={(configData?.proxyMethod as string) || 'get'}
        options={[
          { value: 'get', label: 'GET' },
          { value: 'tunnel', label: 'TUNNEL' },
        ]}
      />

      <SectionTitle>连接设置 (Connection Settings)</SectionTitle>

      <ConfigItem
        label="每服务器最大连接数 (Max Connection Per Server) - 推荐值: 64，最大值: 1000"
        name="max-connection-per-server"
        type="regex"
        placeholder="1-1000"
        regex={NUMBER_REGEX.CONNECTION_COUNT}
        value={parseInt(String(configData?.maxConnectionPerServer || '64'))}
      />

      <ConfigItem
        label="最小分片大小 (Min Split Size) - 推荐值: 1M，最大值: 无限制"
        name="min-split-size"
        type="text"
        placeholder="例如: 20M, 1024K"
        value={(configData?.minSplitSize as string) || '1048576'}
      />

      <ConfigItem
        label="分片数量 (Split) - 推荐值: 64，最大值: 1000"
        name="split"
        type="regex"
        placeholder="1-1000"
        regex={NUMBER_REGEX.SPLIT_COUNT}
        value={parseInt(String(configData?.split || '64'))}
      />

      <ConfigItem
        label="流片段选择器 (Stream Piece Selector)"
        name="stream-piece-selector"
        type="select"
        value={(configData?.streamPieceSelector as string) || 'default'}
        options={[
          { value: 'default', label: '默认 (Default)' },
          { value: 'inorder', label: '顺序 (In Order)' },
          { value: 'random', label: '随机 (Random)' },
          { value: 'geom', label: '几何 (Geometric)' },
        ]}
      />

      <ConfigItem
        label="URI选择器 (URI Selector)"
        name="uri-selector"
        type="select"
        value={(configData?.uriSelector as string) || 'feedback'}
        options={[
          { value: 'feedback', label: '反馈 (Feedback)' },
          { value: 'inorder', label: '顺序 (In Order)' },
          { value: 'adaptive', label: '自适应 (Adaptive)' },
        ]}
      />

      <SectionTitle>HTTP设置 (HTTP Settings)</SectionTitle>

      <ConfigItem
        label="启用HTTP Keep-Alive (Enable HTTP Keep-Alive)"
        name="enable-http-keep-alive"
        type="switch"
        value={configData?.enableHttpKeepAlive === 'true'}
      />

      <ConfigItem
        label="启用HTTP管道 (Enable HTTP Pipelining)"
        name="enable-http-pipelining"
        type="switch"
        value={configData?.enableHttpPipelining === 'true'}
      />

      <ConfigItem
        label="接受Gzip压缩 (HTTP Accept Gzip)"
        name="http-accept-gzip"
        type="switch"
        value={configData?.httpAcceptGzip === 'true'}
      />

      <ConfigItem
        label="禁用HTTP缓存 (HTTP No Cache)"
        name="http-no-cache"
        type="switch"
        value={configData?.httpNoCache === 'true'}
      />

      <SectionTitle>速度限制 (Speed Limits)</SectionTitle>

      <ConfigItem
        label="全局最大下载速度 (Max Overall Download Limit) - 推荐值: 0（不限制），最大值: 无限制"
        name="max-overall-download-limit"
        type="text"
        placeholder="0表示不限制，例如: 1M, 1024K"
        value={(configData?.maxOverallDownloadLimit as string) || '0'}
      />

      <ConfigItem
        label="单任务最大下载速度 (Max Download Limit) - 推荐值: 0（不限制），最大值: 无限制"
        name="max-download-limit"
        type="text"
        placeholder="0表示不限制，例如: 1M, 1024K"
        value={(configData?.maxDownloadLimit as string) || '0'}
      />

      <ConfigItem
        label="全局最大上传速度 (Max Overall Upload Limit) - 推荐值: 0（不限制），最大值: 无限制"
        name="max-overall-upload-limit"
        type="text"
        placeholder="0表示不限制，例如: 1M, 1024K"
        value={(configData?.maxOverallUploadLimit as string) || '0'}
      />

      <ConfigItem
        label="单任务最大上传速度 (Max Upload Limit) - 推荐值: 0（不限制），最大值: 无限制"
        name="max-upload-limit"
        type="text"
        placeholder="0表示不限制，例如: 1M, 1024K"
        value={(configData?.maxUploadLimit as string) || '0'}
      />
    </FormWrapper>
  );
};

const FormWrapper = styled.div`
  max-width: 800px;
  margin: 0 auto;
`;

const Title = styled.h2`
  color: ${Color.TextPrimary};
  margin-bottom: 24px;
  font-size: ${FontSize.XXLarge};
  font-weight: ${FontWeight.Bold};
`;

const SectionTitle = styled.h3`
  color: ${Color.TextDarkGray};
  margin: 32px 0 16px 0;
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Medium};
  border-bottom: 1px solid ${Color.BorderColor};
  padding-bottom: 8px;
`;

const LoadingWrapper = styled.div`
  display: flex;
  justify-content: center;
  align-items: center;
  height: 200px;
  font-size: ${FontSize.Large};
  color: ${Color.TextDesc};
`;
