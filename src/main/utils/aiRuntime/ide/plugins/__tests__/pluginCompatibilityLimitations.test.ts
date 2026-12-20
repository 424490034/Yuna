/**
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  findDshPluginCompatibilityLimitations,
  scanDshPluginCompatibilityLimitations,
} from '../pluginCompatibilityLimitations';

describe('findDshPluginCompatibilityLimitations', () => {
  it('按公开服务键/Hook/槽位识别明确的已知限制', () => {
    const limitations = findDshPluginCompatibilityLimitations([
      'const account = ctx.accountUi.getSnapshot()',
      'ctx.workspaceChanges.summary(sessionId, seq)',
      'ctx.webTerminals.list()',
      'slots.register("mnemon.source.page", Page)',
      'slots.register("settings.plugins.sectionIcon", Icon)',
      'slots.register("conversation.images.content", Factory)',
      'slots.register("conversation.header.left", Header)',
      'slots.register("sidebar.right.tab.preview", Tab)',
      'slots.register("deliverables.review.file.actions", Actions)',
      'slots.register("connectors.actions", ConnectorAction)',
      'slots.register("forge.review.conversation", ReviewChat)',
    ].join('\n'));
    expect(limitations.map((item) => item.id)).toEqual([
      'account-ui',
      'workspace-summary',
      'web-terminals',
      'slot-mnemon',
      'slot-settings-plugin-icon',
      'slot-conversation-images',
      'slot-approximate',
      'slot-missing-top-level',
    ]);
  });

  it('不把已完整支持的 sessionStatus 与 workspaceChanges.diff 误报为限制', () => {
    expect(findDshPluginCompatibilityLimitations([
      'ctx.sessionStatus.mark(id, false)',
      'ctx.useConversation(state => state.views.get("chat"))',
      'defineConversationView({ target: "chat" })',
      'ctx.workspaceChanges.diff(sessionId, seq, 0)',
      'ctx.remote.$stream(options)',
      'slots.register("sidebar.session.action", NewSessionHoc)',
      'children: { "app-cast.overlay": child, "conversation.chat.selection-actions": selection }',
    ].join('\n'))).toEqual([]);
  });

  it('扫描安装目录但跳过依赖目录，供 plugins:doctor 自动降级支持级别', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-compat-scan-'));
    fs.mkdirSync(path.join(root, 'lib'), { recursive: true });
    fs.mkdirSync(path.join(root, 'node_modules', 'ignored'), { recursive: true });
    fs.writeFileSync(path.join(root, 'lib', 'client.js'), 'ctx.accountUi.getSnapshot(); ctx.webTerminals.list();');
    fs.writeFileSync(path.join(root, 'node_modules', 'ignored', 'client.js'), 'ctx.useConversation();');
    try {
      expect(scanDshPluginCompatibilityLimitations(root).map((item) => item.id)).toEqual([
        'account-ui',
        'web-terminals',
      ]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});