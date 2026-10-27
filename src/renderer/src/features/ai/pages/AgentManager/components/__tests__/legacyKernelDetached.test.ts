// info 静态断言：AgentManager 入口链路不再引用旧对话内核与旧会话解析
import fs from 'node:fs';
import path from 'node:path';

// info 旧内核符号（发送/历史/会话解析/旧投影）
const LEGACY_PATTERN =
  /useChatWithHistory|useTopicMessages|useAgentChatSource|useAgentSessionInit|projectLegacyMessages|agent-session:/;

// info 入口链路真实生产文件
const ENTRY_FILES = [
  path.resolve(__dirname, '..', '..', 'index.tsx'),
  path.resolve(__dirname, '..', 'AgentChatContent.tsx'),
  path.resolve(__dirname, '..', '..', 'hooks', 'useAgentYunaChat.ts'),
  path.resolve(__dirname, '..', '..', 'hooks', 'useAgentThreadBinding.ts'),
  path.resolve(__dirname, '..', '..', 'utils', 'agentThreadBinding.ts'),
  path.resolve(__dirname, '..', '..', 'utils', 'appFeatureEnvelope.ts'),
];

describe('AgentManager 旧内核脱离', () => {
  it.each(ENTRY_FILES)('%s 不再引用旧内核符号', (file) => {
    const source = fs.readFileSync(file, 'utf8');
    expect(source).not.toMatch(LEGACY_PATTERN);
  });
});
