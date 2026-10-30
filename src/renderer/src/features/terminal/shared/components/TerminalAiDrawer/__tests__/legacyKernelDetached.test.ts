// info 静态断言：终端目录内源码不得再回引旧对话内核、旧会话与旧传输模块
import path from 'node:path';
import {
  LEGACY_CHAT_MODULES,
  LEGACY_SESSION_MODULES,
  LEGACY_STREAM_MODULES,
  LEGACY_TRANSPORT_MODULES,
  scanLegacyKernelImports,
} from '../../../../../__tests__/helpers/legacyKernelScan';

// info 终端功能根目录
const TERMINAL_ROOT = path.resolve(__dirname, '..', '..', '..', '..');

// info 终端集成功能根目录
const INTEGRATION_ROOT = path.resolve(TERMINAL_ROOT, '..', 'terminalIntegration');

// info 禁止导入的旧内核模块
const FORBIDDEN_MODULES = [
  ...LEGACY_CHAT_MODULES,
  ...LEGACY_SESSION_MODULES,
  ...LEGACY_STREAM_MODULES,
  ...LEGACY_TRANSPORT_MODULES,
];

// info 禁止导入的旧内核标识符
const FORBIDDEN_NAMES = [
  'useAiChat',
  'useChatWithHistory',
  'useTopicMessages',
  'useConversationSessions',
  'useTerminalConversationSessions',
  'useEnsureActiveSessionSend',
  'fetchTerminalAiStream',
];

describe('终端入口旧内核隔离', () => {
  it.each([TERMINAL_ROOT, INTEGRATION_ROOT])(
    '%s 目录内源码不得 import 旧内核模块',
    (root) => {
      // info 扫描结果
      const violations = scanLegacyKernelImports({
        root,
        forbiddenModules: FORBIDDEN_MODULES,
        forbiddenNames: FORBIDDEN_NAMES,
      });

      expect(violations).toEqual([]);
    },
  );
});
