// info 静态断言：壁纸入口链路（抽屉/面板/页面）不再引用旧内核对话与流式 hook
import fs from 'node:fs';
import path from 'node:path';

// info 旧内核符号（对话内核/首问建会/壁纸会话管理/壁纸流式接口）
const LEGACY_PATTERN =
  /useAiChat|useEnsureActiveSessionSend|useWallpaperConversationSessions|fetchWallpaperAiStream/;

// info 壁纸入口实际引用文件
const ENTRY_FILES = [
  path.resolve(__dirname, '..', 'index.tsx'),
  path.resolve(__dirname, '..', 'adapters', 'WallpaperPanel.tsx'),
  path.resolve(__dirname, '..', '..', '..', 'layout', 'index.tsx'),
];

describe('壁纸入口旧内核脱离', () => {
  it.each(ENTRY_FILES)('%s 不再引用旧内核 hook/接口', (file) => {
    const source = fs.readFileSync(file, 'utf8');
    expect(source).not.toMatch(LEGACY_PATTERN);
  });
});
