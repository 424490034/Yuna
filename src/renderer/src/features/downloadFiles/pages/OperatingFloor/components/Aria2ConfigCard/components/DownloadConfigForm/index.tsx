import React from 'react';
import styled from 'styled-components';
import { NUMBER_REGEX } from '../../../../../../../../consts/regex';
import { useLoadConfig } from '../../../../../../../../apis/aria2/app';
import { ConfigItem } from '../ConfigItem';
import { Color } from '../../../../../../../../styles/Color';
import { FontSize } from '../../../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../../../styles/FontWeight';

export const DownloadConfigForm = () => {
  // API hooks
  const [{ data: configData, loading: configLoading }] = useLoadConfig();

  if (configLoading) {
    return <LoadingWrapper>正在加载配置...</LoadingWrapper>;
  }

  return (
    <FormWrapper>
      <Title>下载配置 (Download Configuration)</Title>

      <ConfigItem
        label="最大重试次数 (Max Tries) - 推荐值: 0，最大值: 100"
        name="max-tries"
        type="regex"
        placeholder="0-100"
        regex={NUMBER_REGEX.RETRY_COUNT}
        value={parseInt(String(configData?.maxTries || '0'))}
      />

      <ConfigItem
        label="重试等待时间 (Retry Wait) - 秒 - 推荐值: 10，最大值: 86400"
        name="retry-wait"
        type="regex"
        placeholder="0-86400"
        regex={NUMBER_REGEX.TIMEOUT_SECONDS}
        value={parseInt(String(configData?.retryWait || '10'))}
      />

      <ConfigItem
        label="连接超时时间 (Connect Timeout) - 秒 - 推荐值: 10，最大值: 86400"
        name="connect-timeout"
        type="regex"
        placeholder="1-86400"
        regex={NUMBER_REGEX.POSITIVE_INTEGER}
        value={parseInt(String(configData?.connectTimeout || '10'))}
      />

      <ConfigItem
        label="下载超时时间 (Timeout) - 秒 - 推荐值: 10，最大值: 86400"
        name="timeout"
        type="regex"
        placeholder="1-86400"
        regex={NUMBER_REGEX.POSITIVE_INTEGER}
        value={parseInt(String(configData?.timeout || '10'))}
      />

      <ConfigItem
        label="最低速度限制 (Lowest Speed Limit) - 推荐值: 0（不限制），最大值: 无限制"
        name="lowest-speed-limit"
        type="text"
        placeholder="0表示不限制，例如: 1K, 1M"
        value={(configData?.lowestSpeedLimit as string) || '0'}
      />

      <ConfigItem
        label="文件未找到最大次数 (Max File Not Found) - 推荐值: 10，最大值: 100"
        name="max-file-not-found"
        type="regex"
        placeholder="0-100"
        regex={NUMBER_REGEX.RETRY_COUNT}
        value={parseInt(String(configData?.maxFileNotFound || '10'))}
      />

      <ConfigItem
        label="断点续传失败最大次数 (Max Resume Failure Tries) - 推荐值: 0，最大值: 100"
        name="max-resume-failure-tries"
        type="regex"
        placeholder="0-100"
        regex={NUMBER_REGEX.RETRY_COUNT}
        value={parseInt(String(configData?.maxResumeFailureTries || '0'))}
      />

      <ConfigItem
        label="使用远程时间戳 (Remote Time)"
        name="remote-time"
        type="switch"
        value={configData?.remoteTime === 'true'}
      />

      <ConfigItem
        label="条件获取 (Conditional Get)"
        name="conditional-get"
        type="switch"
        value={configData?.conditionalGet === 'true'}
      />

      <ConfigItem
        label="重用URI (Reuse URI)"
        name="reuse-uri"
        type="switch"
        value={configData?.reuseUri === 'true'}
      />

      <ConfigItem
        label="用户代理 (User Agent)"
        name="user-agent"
        type="text"
        placeholder="自定义User-Agent字符串"
        value={
          (configData?.userAgent as string) ||
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/111.0.0.0 Safari/537.36'
        }
      />

      <ConfigItem
        label="引用页 (Referer)"
        name="referer"
        type="text"
        placeholder="设置HTTP引用页"
        value={(configData?.referer as string) || ''}
      />

      <ConfigItem
        label="检查完整性 (Check Integrity)"
        name="check-integrity"
        type="switch"
        value={configData?.checkIntegrity === 'true'}
      />

      <ConfigItem
        label="校验和 (Checksum)"
        name="checksum"
        type="text"
        placeholder="文件校验和，格式: algo=digest"
        value={(configData?.checksum as string) || ''}
      />

      <ConfigItem
        label="实时块校验 (Realtime Chunk Checksum)"
        name="realtime-chunk-checksum"
        type="switch"
        value={configData?.realtimeChunkChecksum === 'true'}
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

const LoadingWrapper = styled.div`
  display: flex;
  justify-content: center;
  align-items: center;
  height: 200px;
  font-size: ${FontSize.Large};
  color: ${Color.TextDesc};
`;
