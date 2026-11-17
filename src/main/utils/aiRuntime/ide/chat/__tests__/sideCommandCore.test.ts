// info 侧路命令内核测试：探针收紧、来源优先级与能力源启停门控
import {
  composeSideCommandCandidates,
  hasSideCommandProbe,
  resolveSideCommandFromSources,
} from '../sideCommandCore';
import type { AgentPrepCommand } from '../agentMessagePrepCore';

/** 构造 side 命令条目 */
function sideCommand(
  slash: string,
  body: string,
  source?: AgentPrepCommand['source'],
): AgentPrepCommand {
  return { name: slash, slash, body, side: true, ...(source ? { source } : {}) };
}

describe('hasSideCommandProbe', () => {
  it('消息起始或行首的 /name 触发扫描', () => {
    expect(hasSideCommandProbe('/ask 这段代码')).toBe(true);
    expect(hasSideCommandProbe('  /ask 缩进')).toBe(true);
    expect(hasSideCommandProbe('第一行说明\n/ask 第二行')).toBe(true);
  });

  it('普通文本中的路径斜杠不触发扫描', () => {
    expect(hasSideCommandProbe('看下 /tmp 目录')).toBe(false);
    expect(hasSideCommandProbe('请先 /ask 这段代码')).toBe(false);
    expect(hasSideCommandProbe('see https://example.com/ask')).toBe(false);
  });
});

describe('composeSideCommandCandidates', () => {
  const user = sideCommand('ask', '用户侧问 $ARGUMENTS', 'user');
  const disk = sideCommand('ask', '磁盘侧问 $ARGUMENTS');
  const plugin = sideCommand('ask', '插件侧问 $ARGUMENTS');

  it('同名命令优先级与普通轮一致：设置域 > 磁盘 > 插件', () => {
    const commands = composeSideCommandCandidates({
      userCommands: [user],
      diskCommands: [disk],
      pluginCommands: [plugin],
      pluginSourceEnabled: true,
      overrides: {},
    });
    expect(commands.map((command) => command.body)).toEqual([
      '用户侧问 $ARGUMENTS',
      '磁盘侧问 $ARGUMENTS',
      '插件侧问 $ARGUMENTS',
    ]);
  });

  it('磁盘命令先于插件命令命中同名 side 命令', () => {
    const hit = resolveSideCommandFromSources({
      text: '/ask x',
      userCommands: [],
      diskCommands: [disk],
      pluginCommands: [plugin],
      pluginSourceEnabled: true,
      overrides: {},
    });
    expect(hit?.question).toBe('磁盘侧问 x');
  });

  it('插件源禁用时插件命令不参与解析', () => {
    const hit = resolveSideCommandFromSources({
      text: '/ask x',
      userCommands: [],
      diskCommands: [],
      pluginCommands: [plugin],
      pluginSourceEnabled: false,
      overrides: {},
    });
    expect(hit).toBeNull();
  });

  it('用户来源禁用时设置域命令不参与解析', () => {
    const hit = resolveSideCommandFromSources({
      text: '/ask x',
      userCommands: [user],
      diskCommands: [],
      pluginCommands: [],
      pluginSourceEnabled: true,
      overrides: { user: false },
    });
    expect(hit).toBeNull();
  });

  it('用户来源禁用时同名磁盘命令补位命中', () => {
    const hit = resolveSideCommandFromSources({
      text: '/ask x',
      userCommands: [user],
      diskCommands: [disk],
      pluginCommands: [],
      pluginSourceEnabled: true,
      overrides: { user: false },
    });
    expect(hit?.question).toBe('磁盘侧问 x');
  });
});
