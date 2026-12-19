/** 客户端入口合并：同一安装目录只下发一次，保留已安装记录优先。 */

import path from 'node:path';

import {
  mergePluginClientEntries,
  type PluginClientEntryView,
} from '../pluginClientRuntime';

function entry(pluginId: string, installDir: string): PluginClientEntryView {
  return {
    pluginId,
    pluginName: pluginId,
    installDir,
    entryUrl: `http://127.0.0.1/plugin.js?plugin=${pluginId}`,
    declaredSlots: [],
  };
}

describe('mergePluginClientEntries', () => {
  it('主插件记录与 bundle 子行指向同目录时只保留主记录', () => {
    const installDir = path.resolve('plugins', 'demo');
    const installed = entry('user:demo', installDir);
    const mainRow = entry('bundle:demo', path.join(installDir, '.'));
    const skillRow = entry('bundle:demo-skill', installDir);
    expect(mergePluginClientEntries([installed], [mainRow, skillRow])).toEqual([installed]);
  });

  it('不同目录的 bundle 行全部保留且维持输入顺序', () => {
    const first = entry('bundle:first', path.resolve('plugins', 'first'));
    const second = entry('bundle:second', path.resolve('plugins', 'second'));
    expect(mergePluginClientEntries([], [first, second, first])).toEqual([first, second]);
  });
});
