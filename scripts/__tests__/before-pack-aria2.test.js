const path = require('node:path');
const { existsSync } = require('node:fs');
const { buildAria2ExtraResources } = require('../package-target.cjs');

// 仓库根目录，用于解析真实 Aria2 引擎资源
const ROOT = path.resolve(__dirname, '..', '..');

// 创建包含旧 Aria2 资源的最小 extraResources 配置
function createEntries() {
  return [
    { from: './assets/', to: 'assets', filter: ['!aria2/**'] },
    { from: './assets/aria2/linux/x64/engine', to: 'assets/aria2/linux/x64/engine' },
  ];
}

// 注入目标平台引擎后应清理旧平台条目
describe('buildAria2ExtraResources', () => {
  test('Windows x64 只保留目标引擎资源', () => {
    const entries = buildAria2ExtraResources(createEntries(), 'win32', 'x64', ROOT);
    const aria2Entries = entries.filter((entry) => String(entry.to).includes('assets/aria2'));

    expect(aria2Entries).toHaveLength(1);
    expect(aria2Entries[0].to).toBe('assets/aria2/win32/x64/engine');
    expect(existsSync(path.join(aria2Entries[0].from, 'aria2c.exe'))).toBe(true);
  });

  test('Windows arm64 复用 x64 引擎目录', () => {
    const entries = buildAria2ExtraResources(createEntries(), 'win32', 'arm64', ROOT);
    const aria2Entries = entries.filter((entry) => String(entry.to).includes('assets/aria2'));

    expect(aria2Entries).toHaveLength(1);
    expect(aria2Entries[0].to).toBe('assets/aria2/win32/x64/engine');
  });

  test('目标引擎缺失时直接失败', () => {
    expect(() => buildAria2ExtraResources(createEntries(), 'darwin', 'arm64', ROOT)).toThrow(
      '缺少 Aria2 引擎',
    );
  });
});
