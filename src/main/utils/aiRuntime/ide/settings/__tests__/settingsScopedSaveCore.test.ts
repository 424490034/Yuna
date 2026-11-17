// info 设置保存链路作用域补丁：嵌套补丁展开、已注册项过滤与写入参数透传
import { clearSettingsForTests, lookupSetting, registerSetting } from '../settingsRegistryCore';
import {
  collectScopedSettingsPatchEntries,
  persistScopedSettingsPatch,
  type ScopedSettingWriter,
} from '../settingsScopedSaveCore';

beforeEach(() => {
  clearSettingsForTests();
});

describe('settingsScopedSaveCore', () => {
  it('嵌套补丁展开为点分 id 并保留记录型设置整体值', () => {
    registerSetting({ id: 'agent.flag', type: 'boolean', default: false });
    registerSetting({ id: 'agent.budget', type: 'record', default: {} });
    const entries = collectScopedSettingsPatchEntries({
      agent: { flag: true, budget: { enabled: true } },
      ui: { colorMode: 'dark' },
    });
    expect(entries).toEqual([
      { id: 'agent.flag', value: true },
      { id: 'agent.budget', value: { enabled: true } },
    ]);
  });

  it('支持直接点分 id 并跳过空值', () => {
    registerSetting({ id: 'agent.flag', type: 'boolean', default: false });
    registerSetting({ id: 'agent.known', type: 'boolean', default: false });
    const entries = collectScopedSettingsPatchEntries({
      'agent.flag': null,
      'agent.other': true,
      'agent.known': false,
    });
    expect(entries).toEqual([{ id: 'agent.known', value: false }]);
  });

  it('仅向已注册设置项写入并透传目标层与路径', async () => {
    registerSetting({ id: 'agent.flag', type: 'boolean', default: false });
    const writes: Array<{ id: string; layer: string; paths?: readonly string[]; value: unknown }> = [];
    const writer: ScopedSettingWriter = async (input) => {
      writes.push({ id: input.handle.id, layer: input.layer, paths: input.paths, value: input.value });
    };
    await persistScopedSettingsPatch({
      workspaceRoot: '/ws',
      patch: { agent: { flag: true }, ui: { colorMode: 'dark' } },
      layer: 'path',
      paths: ['src'],
      write: writer,
    });
    expect(writes).toEqual([{ id: 'agent.flag', layer: 'path', paths: ['src'], value: true }]);
    expect(lookupSetting('agent.flag')).toBeDefined();
  });

  it('无工作区时不写入', async () => {
    registerSetting({ id: 'agent.flag', type: 'boolean', default: false });
    const writer = jest.fn();
    await persistScopedSettingsPatch({
      workspaceRoot: null,
      patch: { agent: { flag: true } },
      layer: 'project',
      write: writer,
    });
    expect(writer).not.toHaveBeenCalled();
  });
});
