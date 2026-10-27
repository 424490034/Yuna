// info 静态断言：终端入口链路（抽屉/面板/两个页面）不再引用旧内核发送与流式 hook
import fs from 'node:fs';
import path from 'node:path';

// info 旧内核符号（发送/首问建会/会话管理/流式接口）
const LEGACY_PATTERN =
  /useAiChat|useEnsureActiveSessionSend|useTerminalConversationSessions|fetchTerminalAiStream/;

// info 终端入口实际引用文件
const ENTRY_FILES = [
  path.resolve(__dirname, '..', 'index.tsx'),
  path.resolve(__dirname, '..', 'adapters', 'TerminalPanel.tsx'),
  path.resolve(__dirname, '..', '..', '..', '..', 'index.tsx'),
  path.resolve(__dirname, '..', '..', '..', '..', '..', 'terminalIntegration', 'index.tsx'),
];

describe('终端入口旧内核脱离', () => {
  it.each(ENTRY_FILES)('%s 不再引用旧内核 hook/接口', (file) => {
    const source = fs.readFileSync(file, 'utf8');
    expect(source).not.toMatch(LEGACY_PATTERN);
  });
});
