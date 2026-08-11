import { useCallback, useMemo } from 'react';
import {
  useRemoteTerminalAccessQuery,
  useRemoteTerminalAccessUpdate,
  type RemoteTerminalAccessConfigDto,
} from '../../../apis/remoteTerminalAccess';

/** 外部终端访问配置管理 hook */
export const useRemoteTerminalAccessConfig = () => {
  /** 查询配置 */
  const [{ data: config, loading: queryLoading }, refresh] = useRemoteTerminalAccessQuery();
  /** 更新配置 */
  const [{ loading: updateLoading }, update] = useRemoteTerminalAccessUpdate();

  /** 切换开关 */
  const handleToggleEnabled = useCallback(
    (enabled: boolean) => {
      update({ data: { enabled } }).then(() => refresh());
    },
    [update, refresh],
  );

  /** 保存白名单 */
  const handleSaveWhitelist = useCallback(
    (ipWhitelist: string[]) => {
      update({ data: { ipWhitelist } }).then(() => refresh());
    },
    [update, refresh],
  );

  return useMemo(
    () => ({
      config: config ?? ({ enabled: false, ipWhitelist: [] } as RemoteTerminalAccessConfigDto),
      queryLoading,
      updateLoading,
      handleToggleEnabled,
      handleSaveWhitelist,
    }),
    [config, queryLoading, updateLoading, handleToggleEnabled, handleSaveWhitelist],
  );
};
