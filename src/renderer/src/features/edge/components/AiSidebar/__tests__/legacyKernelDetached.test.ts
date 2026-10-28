// info 静态断言：Edge 侧栏目录内源码不得再回引旧对话内核、旧会话与旧传输模块
// info 待退场的旧会话接线文件暂不纳入扫描，随旧内核批次一并清理
import path from 'node:path';
import {
  LEGACY_CHAT_MODULES,
  LEGACY_SESSION_MODULES,
  LEGACY_STREAM_MODULES,
  LEGACY_TRANSPORT_MODULES,
  scanLegacyKernelImports,
} from '../../../../__tests__/helpers/legacyKernelScan';

// info Edge 侧栏根目录
const ROOT = path.resolve(__dirname, '..');

// info 待退场旧文件绝对路径
const SKIP_FILES = [
  path.resolve(ROOT, 'EdgeChatPanel.tsx'),
  path.resolve(ROOT, 'hooks', 'useEdgeAiPanel.ts'),
  path.resolve(ROOT, 'hooks', 'useEdgeConversationSessions.ts'),
];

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
  'createEdgeDispatchSend',
  'createEdgeRegenerateFrom',
  'projectHistoryMessages',
  'projectLegacyMessages',
];

describe('Edge 入口旧内核隔离', () => {
  it('目录内源码不得 import 旧内核模块', () => {
    // info 扫描结果
    const violations = scanLegacyKernelImports({
      root: ROOT,
      forbiddenModules: FORBIDDEN_MODULES,
      forbiddenNames: FORBIDDEN_NAMES,
      skipFiles: SKIP_FILES,
    });

    expect(violations).toEqual([]);
  });
});
