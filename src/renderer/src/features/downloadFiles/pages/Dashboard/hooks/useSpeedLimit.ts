import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLoadConfig } from '../../../../../apis/aria2/app';
import { useChangeGlobalOptions } from '../../../../../apis/aria2/config';
import { useMessage } from '../../../../../hooks/useMessage';
import { parseConfigNumber } from '../../Settings/utils';
import { DEFAULT_SPEED_LIMIT_BYTES } from '../constants';

/**
 * 解析限速配置
 * @param value 原始配置值
 * @returns 字节数
 */
const toLimit = (value: unknown): number => {
  const parsed = parseConfigNumber(value);
  return typeof parsed === 'number' ? parsed : 0;
};

/**
 * 限速设置 Hook
 * 复用全局配置读写，保存后同步到引擎
 * @returns 限速状态与切换方法
 */
export const useSpeedLimit = () => {
  const [configResult, fetchConfig] = useLoadConfig();
  const [, changeOptions] = useChangeGlobalOptions({ options: {} }, true);
  const [limited, setLimited] = useState(false);
  const message = useMessage();
  const messageRef = useRef(message);
  messageRef.current = message;

  // 当前配置限速
  const limits = useMemo(
    () => ({
      download: toLimit(configResult.data?.maxOverallDownloadLimit),
      upload: toLimit(configResult.data?.maxOverallUploadLimit),
    }),
    [
      configResult.data?.maxOverallDownloadLimit,
      configResult.data?.maxOverallUploadLimit,
    ],
  );

  // 根据当前配置初始化限速状态
  useEffect(() => {
    setLimited(limits.download > 0 || limits.upload > 0);
  }, [limits.download, limits.upload]);

  // 切换限速
  const toggle = useCallback(
    async (nextLimited: boolean) => {
      const download = nextLimited
        ? String(limits.download || DEFAULT_SPEED_LIMIT_BYTES)
        : '0';
      const upload = nextLimited
        ? String(limits.upload || DEFAULT_SPEED_LIMIT_BYTES)
        : '0';
      try {
        await changeOptions({
          data: {
            options: {
              'max-overall-download-limit': download,
              'max-overall-upload-limit': upload,
            },
          },
        });
        setLimited(nextLimited);
        await fetchConfig();
      } catch (err) {
        messageRef.current.error((err as Error).message || '限速设置失败');
      }
    },
    [changeOptions, fetchConfig, limits.download, limits.upload],
  );

  return {
    limited,
    toggle,
    config: configResult.data,
    downloadLimit: limits.download,
    uploadLimit: limits.upload,
  };
};
