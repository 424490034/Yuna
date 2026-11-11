/**
 * GPT-SoVITS 启动锁读写测试
 * @jest-environment node
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/** 临时数据目录 */
let dataDir = ''

jest.mock('../gptsovitsSettings', () => ({
  resolveGptSovitsDataDir: () => dataDir,
}))

import {
  clearGptSovitsStartupLock,
  isGptSovitsStartupLockStale,
  isProcessAlive,
  readGptSovitsStartupLock,
  STARTUP_LOCK_STALE_MS,
  writeGptSovitsStartupLock,
} from '../gptsovitsStartupLock'

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gptsovits-lock-'))
})

afterEach(() => {
  fs.rmSync(dataDir, { recursive: true, force: true })
})

describe('gptsovitsStartupLock', () => {
  it('写入后可读取完整锁信息', () => {
    const written = writeGptSovitsStartupLock({
      pid: process.pid,
      port: 9866,
      serverScript: '/tmp/server.py',
    })
    expect(written).toBe(true)
    expect(readGptSovitsStartupLock()).toMatchObject({
      pid: process.pid,
      port: 9866,
      serverScript: '/tmp/server.py',
    })
    expect(isProcessAlive(process.pid)).toBe(true)
  })

  it('仅清理归属指定 PID 的锁', () => {
    writeGptSovitsStartupLock({
      pid: process.pid,
      port: 9866,
      serverScript: '/tmp/server.py',
    })
    clearGptSovitsStartupLock(process.pid + 1)
    expect(readGptSovitsStartupLock()).not.toBeNull()
    clearGptSovitsStartupLock(process.pid)
    expect(readGptSovitsStartupLock()).toBeNull()
  })

  it('按写入时间判断锁是否过期', () => {
    const now = Date.now()
    const lock = {
      pid: process.pid,
      startedAt: now,
      port: 9866,
      serverScript: '/tmp/server.py',
    }
    expect(isGptSovitsStartupLockStale(lock, now)).toBe(false)
    expect(isGptSovitsStartupLockStale(lock, now + STARTUP_LOCK_STALE_MS + 1)).toBe(true)
  })

  it('损坏的锁文件读取为 null', () => {
    fs.writeFileSync(path.join(dataDir, 'server.starting.json'), '{broken', 'utf8')
    expect(readGptSovitsStartupLock()).toBeNull()
  })
})