// info 旧路由排序 Hook：yuna 无排序通道，继续走宿主 /mcp/reorder-servers
import { useCallback, useState } from 'react';
import { useMcpReorderServers } from '../../../../../apis/aiRuntime/mcp';

// info 旧路由排序 Hook
export const useMcpReorderLegacy = () => {
  // info 旧路由排序请求
  const [, reorderServers] = useMcpReorderServers();
  // info 排序加载态
  const [reorderLoading, setReorderLoading] = useState(false);

  // info 提交排序（成功返回 true，失败返回 false）
  const reorder = useCallback(
    async (orderedIds: string[]): Promise<boolean> => {
      setReorderLoading(true);
      try {
        await reorderServers({ data: { orderedIds } });
        return true;
      } catch {
        return false;
      } finally {
        setReorderLoading(false);
      }
    },
    [reorderServers],
  );

  return { reorderLoading, reorder };
};
