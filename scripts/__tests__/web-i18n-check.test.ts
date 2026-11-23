import path from 'node:path';
import {
  loadWebMessages,
  validateWebI18n,
  validateWebMarkup,
  validateWebScript,
} from '../lib/i18nCheck/web';

/** 真实 Web 静态目录 */
const webDir = path.join(process.cwd(), 'src/server/web');
/** 真实 Web 文案资源包 */
const messages = loadWebMessages(path.join(webDir, 'i18n.messages.js'));
/** 测试文件路径 */
const fixturePath = path.join(webDir, 'fixture.js');

describe('Web i18n 检查器', () => {
  it('捕获 Web 脚本中的硬编码中文', () => {
    const errors = validateWebScript({
      filePath: fixturePath,
      source: "var label = '未登记的中文文案';",
      messages,
    });
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('未登记的中文文案');
  });

  it('捕获动态拼接的未完整翻译文案', () => {
    const errors = validateWebScript({
      filePath: fixturePath,
      source:
        "var message = '将停止所选 ' + count + ' 个任务的做种，任务记录与本地文件会保留，是否继续？';",
      messages,
    });
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('动态拼接文案未完整翻译');
  });

  it('接受完整模板且忽略技术标识', () => {
    const source = [
      "var id = 'application/x-bittorrent';",
      "var status = 'active';",
      "var task = window.YunaI18n.t('将停止所选 {count} 个任务的做种，任务记录与本地文件会保留，是否继续？', { count: 2 });",
      "var media = window.YunaI18n.t('将清理已完成、失败和已取消的媒体任务记录，不删除输出文件，是否继续？');",
      "var title = window.YunaI18n.t('任务详情 · {gid}', { gid: 'abc' });",
    ].join('\n');
    expect(validateWebScript({ filePath: fixturePath, source, messages })).toEqual(
      [],
    );
  });

  it('检查 HTML 文本与可访问属性', () => {
    const errors = validateWebMarkup({
      filePath: path.join(webDir, 'fixture.html'),
      source:
        '<div data-id="task-1" data-status="active"><button aria-label="未登记属性">未登记文本</button></div>',
      messages,
    });
    expect(errors).toHaveLength(2);
    expect(errors.some((item) => item.includes('未登记文本'))).toBe(true);
    expect(errors.some((item) => item.includes('未登记属性'))).toBe(true);
  });

  it('当前 Web 目录没有未翻译文案', () => {
    expect(validateWebI18n({ rootDir: webDir })).toEqual([]);
  });
});
