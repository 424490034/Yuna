/**
 * 克隆会话共享逻辑测试：提示段与首条消息。
 */
import { cloneFirstMessage, clonePrompt, CLONE_PIECES } from '../re';

describe('re clone', () => {
  it('克隆提示包含输出目录与方法', () => {
    const prompt = clonePrompt({
      scope: 'pieces',
      details: '',
      language: 'C',
      outputDir: 'D:\\clones\\a',
    });
    expect(prompt).toContain('D:\\clones\\a');
    expect(prompt).toContain('write_file');
    expect(prompt).toContain('C');
  });

  it('首条消息按范围与语言拼接', () => {
    expect(
      cloneFirstMessage({ scope: 'full', details: '保留设置', language: '', outputDir: 'D:\\o' }, 'app.exe'),
    ).toContain('完整克隆 app.exe');
    const pieces = cloneFirstMessage(
      { scope: 'pieces', details: CLONE_PIECES[0].text, language: 'Rust', outputDir: 'D:\\o' },
      'app.exe',
    );
    expect(pieces).toContain('克隆 app.exe 的以下部分');
    expect(pieces).toContain('Rust');
    expect(pieces).toContain(CLONE_PIECES[0].text);
  });
});
