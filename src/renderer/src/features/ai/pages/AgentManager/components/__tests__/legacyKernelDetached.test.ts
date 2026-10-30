// info 静态断言：AgentManager 目录内源码不得再回引旧对话内核、旧会话与旧传输模块
import path from 'node:path';
import {
  LEGACY_CHAT_MODULES,
  LEGACY_SESSION_MODULES,
  LEGACY_STREAM_MODULES,
  LEGACY_TRANSPORT_MODULES,
  scanLegacyKernelImports,
} from '../../../../../__tests__/helpers/legacyKernelScan';

// info AgentManager 根目录
const ROOT = path.resolve(__dirname, '..', '..');

// info 禁止导入的旧内核模块
const FORBIDDEN_MODULES = [
  ...LEGACY_CHAT_MODULES,
  ...LEGACY_SESSION_MODULES,
  ...LEGACY_STREAM_MODULES,
  ...LEGACY_TRANSPORT_MODULES,
];

// info 禁止导入的旧内核标识符
const FORBIDDEN_NAMES = [
  'useAgentChatSource',
  'useAgentSessionInit',
  'useAiChat',
  'useChatWithHistory',
  'useTopicMessages',
  'useConversationSessions',
  'projectHistoryMessages',
  'projectLegacyMessages',
];

describe('AgentManager 旧内核隔离', () => {
  it('目录内源码不得 import 旧内核模块', () => {
    // info 扫描结果
    const violations = scanLegacyKernelImports({
      root: ROOT,
      forbiddenModules: FORBIDDEN_MODULES,
      forbiddenNames: FORBIDDEN_NAMES,
    });

    expect(violations).toEqual([]);
  });
});
