/**
 * @jest-environment node
 */
// info 渠道旧链路清理守卫：入口不得回引旧会话映射、旧会话运行时与旧域 Agent
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

// info 渠道目录根路径
const CHANNELS_DIR = path.join(__dirname, '..');

// info 渠道入口文件（入站分发与接口导出）
const ENTRY_FILES = [
  'ChannelAdapterRegistry.ts',
  'ChannelMessageHandler.ts',
  'index.ts',
];

// info 旧域 Agent 标识（运行时拼接，避免断言文件自身命中）
const LEGACY_AGENT = ['System', 'AiAgent'].join('');

// info 旧会话映射标识（运行时拼接，避免断言文件自身命中）
const LEGACY_SESSION_MAPPER = ['Channel', 'SessionMapper'].join('');

// info 旧会话映射实例标识（运行时拼接，避免断言文件自身命中）
const LEGACY_SESSION_MAPPER_INSTANCE = ['channel', 'SessionMapper'].join('');

// info 旧会话运行时服务标识（运行时拼接，避免断言文件自身命中）
const LEGACY_SESSION_RUNTIME = ['agentSession', 'RuntimeService'].join('');

// info 线程模式分叉标识（运行时拼接，避免断言文件自身命中）
const LEGACY_THREAD_MODE = ['thread', 'Mode'].join('');

// info 读取渠道目录内的指定文件
function readChannelFile(fileName: string): string {
  return readFileSync(path.join(CHANNELS_DIR, fileName), 'utf8');
}

describe('渠道旧链路清理守卫', () => {
  // info 渠道入口不再引用旧会话映射、旧会话运行时与旧域 Agent
  it('渠道入口不再引用旧链路符号', () => {
    const banned = [
      LEGACY_AGENT,
      LEGACY_SESSION_MAPPER,
      LEGACY_SESSION_MAPPER_INSTANCE,
      LEGACY_SESSION_RUNTIME,
    ];
    const offenders: string[] = [];

    for (const fileName of ENTRY_FILES) {
      const source = readChannelFile(fileName);
      for (const token of banned) {
        if (source.includes(token)) {
          offenders.push(`${fileName}:${token}`);
        }
      }
    }

    expect(offenders).toEqual([]);
  });

  // info 渠道提示词核心与配置类型不再保留线程模式分叉
  it('渠道配置与提示词核心不再保留线程模式分叉', () => {
    const files = ['channelTurnPromptCore.ts', 'types.ts', 'ChannelAdapterRegistry.ts'];
    const offenders = files.filter((fileName) =>
      readChannelFile(fileName).includes(LEGACY_THREAD_MODE),
    );

    expect(offenders).toEqual([]);
  });

  // info 旧会话映射、旧会话运行时与旧域 Agent 文件均已移除
  it('旧链路文件已移除', () => {
    expect(
      existsSync(path.join(CHANNELS_DIR, `${LEGACY_SESSION_MAPPER}.ts`)),
    ).toBe(false);
    expect(
      existsSync(
        path.join(CHANNELS_DIR, '..', '..', 'services', `${LEGACY_SESSION_RUNTIME}.ts`),
      ),
    ).toBe(false);
    expect(
      existsSync(path.join(CHANNELS_DIR, '..', '..', '..', 'aiRuntime', 'agents', `${LEGACY_AGENT}.ts`)),
    ).toBe(false);
  });
});
