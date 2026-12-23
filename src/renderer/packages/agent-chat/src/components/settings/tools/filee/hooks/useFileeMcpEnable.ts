// info Filee Agent 工具（builtin.filee MCP）启停
// info 复用既有 MCP 列表与内置启停接口，connected 视为已启用

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useBuiltinMcpSetEnabled, useMcpServerList } from '../../../../../apis/builtinTools'

// info Filee 内置 MCP server id
export const FILEE_MCP_SERVER_ID = 'builtin.filee'

// info MCP 控制器
export interface FileeMcpController {
  /** 是否已启用 */
  enabled: boolean
  /** 已挂载工具数 */
  toolCount?: number
  /** 首次列表加载中 */
  loading: boolean
  /** 是否切换中 */
  toggling: boolean
  /** 切换启用状态 */
  toggle: (next: boolean) => Promise<void>
}

// info Filee MCP 启停 Hook
export function useFileeMcpEnable(active: boolean): FileeMcpController {
  const [listRes, refetchList] = useMcpServerList()
  const [, setEnabled] = useBuiltinMcpSetEnabled()
  const [override, setOverride] = useState<{ status: string; toolCount?: number } | null>(null)
  const [toggling, setToggling] = useState(false)

  // info 运行时状态（以 MCP 列表为准）
  const runtime = useMemo(
    () => listRes.data?.data?.runtimes?.[FILEE_MCP_SERVER_ID] ?? null,
    [listRes.data],
  )

  // info 已启用判定（本地覆盖优先，避免切换后列表刷新延迟）
  const enabled = (override?.status ?? runtime?.status) === 'connected'
  const toolCount = override?.toolCount ?? runtime?.toolCount

  // info 最新列表刷新函数引用，供 effect 持有
  const refetchRef = useRef(refetchList)
  refetchRef.current = refetchList

  // info 面板可见时刷新一次列表
  useEffect(() => {
    if (!active) return
    void refetchRef.current().catch(() => undefined)
  }, [active])

  // info 切换启用状态
  const toggle = useCallback(
    async (next: boolean): Promise<void> => {
      setToggling(true)
      try {
        const result = await setEnabled({ data: { serverId: FILEE_MCP_SERVER_ID, enabled: next } })
        const state = result.data?.data
        if (state) setOverride({ status: state.status, toolCount: state.toolCount })
        refetchRef.current().catch(() => undefined)
      } finally {
        setToggling(false)
      }
    },
    [setEnabled],
  )

  return { enabled, toolCount, loading: listRes.loading, toggling, toggle }
}
