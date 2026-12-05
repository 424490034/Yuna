/**
 * 入站还原与流式半截脱敏接线：显示链与流式链必须真实消费对应核心。
 */
import fs from 'node:fs';
import path from 'node:path';

/** 读取仓库源文件 */
function readSource(relative: string): string {
  return fs.readFileSync(path.resolve(__dirname, relative), 'utf8');
}

describe('secrets inbound restore wiring', () => {
  it('聊天显示链按角色边界入站还原', () => {
    const source = readSource('../../../../nodeServer/server/ideAsync/chatRpc.ts');
    expect(source).toContain('createRuntimeSecretRestorer');
    expect(source).toContain('restoreInboundMessages(messages, secretRestorer)');
  });

  it('流式适配器提供增量文本变换钩子并用于正文/思考帧', () => {
    const source = readSource('../../../core/chatStreamAdapter.ts');
    expect(source).toContain('transformDeltaText?:');
    expect(source).toContain('transformDeltaText(rawText)');
  });

  it('发送链为每条流装配半截前缀脱敏', () => {
    const source = readSource('../ideChatService.ts');
    expect(source).toContain('createStreamingPrefixRedactor');
    expect(source).toContain('transformDeltaText: createDeltaTextTransform');
  });
});
