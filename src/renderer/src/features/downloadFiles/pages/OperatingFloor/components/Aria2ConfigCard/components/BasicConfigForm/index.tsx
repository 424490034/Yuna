import React from 'react';
import styled from 'styled-components';
import { NUMBER_REGEX } from '../../../../../../../../consts/regex';
import { useLoadConfig } from '../../../../../../../../apis/aria2/app';
import { ConfigItem } from '../ConfigItem';
import { Color } from '../../../../../../../../styles/Color';
import { FontSize } from '../../../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../../../styles/FontWeight';

export const BasicConfigForm = () => {
  // API hooks
  const [{ data: configData, loading: configLoading }] = useLoadConfig();

  if (configLoading) {
    return <LoadingWrapper>正在加载配置...</LoadingWrapper>;
  }

  return (
    <FormWrapper>
      <Title>基础配置 (Basic Configuration)</Title>

      <ConfigItem
        label="下载目录 (Download Directory)"
        name="dir"
        type="text"
        placeholder="请输入下载目录路径"
        value={(configData?.dir as string) || ''}
      />

      <ConfigItem
        label="最大同时下载数 (Max Concurrent Downloads) - 推荐值: 5，最大值: 1000"
        name="max-concurrent-downloads"
        type="regex"
        placeholder="1-1000"
        regex={NUMBER_REGEX.CONNECTION_COUNT}
        value={parseInt(String(configData?.maxConcurrentDownloads || '5'))}
      />

      <ConfigItem
        label="单服务器最大连接数 (Max Connections Per Server) - 推荐值: 64，最大值: 1000"
        name="max-connection-per-server"
        type="regex"
        placeholder="1-1000"
        regex={NUMBER_REGEX.CONNECTION_COUNT}
        value={parseInt(String(configData?.maxConnectionPerServer || '64'))}
      />

      <ConfigItem
        label="最小分片大小 (Min Split Size)"
        name="min-split-size"
        type="text"
        placeholder="例如: 20M, 1G"
        value={(configData?.minSplitSize as string) || '1048576'}
      />

      <ConfigItem
        label="分片数 (Split) - 推荐值: 64，最大值: 1000"
        name="split"
        type="regex"
        placeholder="1-1000"
        regex={NUMBER_REGEX.SPLIT_COUNT}
        value={parseInt(String(configData?.split || '64'))}
      />

      <ConfigItem
        label="断点续传 (Continue)"
        name="continue"
        type="switch"
        value={configData?.continue === 'true'}
      />

      <ConfigItem
        label="全局最大下载速度 (Max Overall Download Limit) - 推荐值: 0（不限制），最大值: 无限制"
        name="max-overall-download-limit"
        type="text"
        placeholder="0表示不限制，例如: 1M, 1K"
        value={(configData?.maxOverallDownloadLimit as string) || '0'}
      />

      <ConfigItem
        label="单任务最大下载速度 (Max Download Limit) - 推荐值: 0（不限制），最大值: 无限制"
        name="max-download-limit"
        type="text"
        placeholder="0表示不限制，例如: 1M, 1K"
        value={(configData?.maxDownloadLimit as string) || '0'}
      />

      <ConfigItem
        label="文件分配方式 (File Allocation)"
        name="file-allocation"
        type="select"
        value={(configData?.fileAllocation as string) || 'falloc'}
        options={[
          { value: 'none', label: 'none - 不预分配' },
          { value: 'prealloc', label: 'prealloc - 预分配' },
          { value: 'trunc', label: 'trunc - 截断分配' },
          { value: 'falloc', label: 'falloc - 快速分配' },
        ]}
      />

      <ConfigItem
        label="磁盘缓存 (Disk Cache)"
        name="disk-cache"
        type="text"
        placeholder="例如: 16M, 32M"
        value={(configData?.diskCache as string) || '67108864'}
      />

      <ConfigItem
        label="启用内存映射 (Enable Memory Map)"
        name="enable-mmap"
        type="switch"
        value={configData?.enableMmap === 'true'}
      />

      <ConfigItem
        label="自动文件重命名 (Auto File Renaming)"
        name="auto-file-renaming"
        type="switch"
        value={configData?.autoFileRenaming === 'true'}
      />

      <ConfigItem
        label="允许覆盖 (Allow Overwrite)"
        name="allow-overwrite"
        type="switch"
        value={configData?.allowOverwrite === 'true'}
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
