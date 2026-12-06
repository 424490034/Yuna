// info 下载批次通知构造函数测试

import type { Aria2MonitorTask } from '../../types/monitor'
import {
  buildGroupStartNotification,
  buildGroupTerminalNotification,
} from '../groupNotification'

/** 测试批次 */
const group = {
  id: 'dlg_1',
  kind: 'filee.engine' as const,
  source: 'ide.filee.engine' as const,
  title: '转换引擎安装',
  createdAt: 1,
}

/**
 * 构造监控任务
 * @param overrides 覆盖字段
 * @returns 监控任务
 */
const task = (overrides: Partial<Aria2MonitorTask>): Aria2MonitorTask => ({
  gid: 'g1',
  group,
  name: 'a.bin',
  status: 'active',
  totalLength: 1,
  completedLength: 0,
  downloadSpeed: 1,
  uploadSpeed: 0,
  connections: 1,
  dir: '/tmp',
  errorCode: '0',
  errorMessage: '',
  isBitTorrent: false,
  createdAt: 1,
  ...overrides,
})

describe('groupNotification', () => {
  it('构造批次开始通知', () => {
    const record = buildGroupStartNotification(task({}))
    expect(record?.sourceKey).toBe('group:dlg_1:start')
    expect(record?.group?.id).toBe('dlg_1')
  })

  it('全部终态时构造一条批次总结', () => {
    const record = buildGroupTerminalNotification([
      task({ gid: 'g1', status: 'complete', completedLength: 1 }),
      task({ gid: 'g2', status: 'error', errorCode: '1', errorMessage: 'failed' }),
    ])
    expect(record?.category).toBe('task-error')
    expect(record?.title).toContain('1 个成功，1 个失败')
  })

  it('仍有活动任务时不发终态通知', () => {
    expect(
      buildGroupTerminalNotification([
        task({ gid: 'g1', status: 'complete' }),
        task({ gid: 'g2', status: 'active' }),
      ]),
    ).toBeNull()
  })
})
