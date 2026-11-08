/**
 * Filee 面板样式令牌测试
 * 覆盖：转换内核分区存在且不使用硬编码颜色
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// info 硬编码颜色匹配（与项目样式令牌守卫口径一致）
const RAW_COLOR_PATTERN = /#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(/g

describe('Filee 面板样式', () => {
  it('存在转换内核分区且只使用 --void-* 令牌', () => {
    const css = readFileSync(
      join(process.cwd(), 'src/renderer/packages/ide/src/features/yuna/styles/index.css'),
      'utf8',
    )
    const start = css.indexOf('/* ===== Filee 转换内核面板 ===== */')
    expect(start).toBeGreaterThanOrEqual(0)
    const partition = css.slice(start)
    expect(partition).toContain('.ref-filee-panel')
    expect(partition).not.toMatch(RAW_COLOR_PATTERN)
  })
})
