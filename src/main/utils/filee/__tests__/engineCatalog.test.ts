// info Filee 引擎清单测试
// info 校验运行时组件、包定义与未知引擎处理

import { resolveEngineCatalog, resolveEnginePackage } from '../engineCatalog'

describe('engineCatalog', () => {
  it('解析当前平台组件与包定义', () => {
    const catalog = resolveEngineCatalog()
    expect(catalog.runtimeId).toMatch(/^(win|osx|linux)-/)
    expect(catalog.packages.length).toBeGreaterThan(0)
    expect(catalog.components.has('ghostscript')).toBe(true)
  })

  it('按标识返回包定义', () => {
    const pkg = resolveEnginePackage('tesseract')
    expect(pkg.id).toBe('tesseract')
    expect(pkg.components).toContain('tesseract')
  })

  it('未知引擎抛错', () => {
    expect(() => resolveEnginePackage('not-exists')).toThrow('未知的转换引擎')
  })
})
