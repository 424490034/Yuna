import { useCallback, useMemo } from 'react';
import {
  useRemoteTerminalAccessQuery,
  useRemoteTerminalAccessUpdate,
  type RemoteTerminalAccessConfigDto,
} from '../../../apis/remoteTerminalAccess';

/** 澶栭儴缁堢璁块棶閰嶇疆绠＄悊 hook */
export const useRemoteTerminalAccessConfig = () => {
  /** 鏌ヨ閰嶇疆 */
  const [{ data: config, loading: queryLoading }, refresh] = useRemoteTerminalAccessQuery();
  /** 鏇存柊閰嶇疆 */
  const [{ loading: updateLoading }, update] = useRemoteTerminalAccessUpdate();

  /** 鍒囨崲寮€鍏?*/
  const handleToggleEnabled = useCallback(
    (enabled: boolean) => {
      update({ data: { enabled } }).then(() => refresh());
    },
    [update, refresh],
  );

  /** 淇濆瓨鐧藉悕鍗?*/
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

