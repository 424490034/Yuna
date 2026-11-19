/**
 * @jest-environment node
 */
// info learnedLessonsStore 单测：learned.md 独立数据源（沉淀流水线等价：写入链/去重/上限/读取中立化）
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { createLearnedLessonsStore } from '../learnedLessonsStore';

/** 创建临时记忆根 */
async function makeRoot(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'learned-lessons-'));
}

describe('learnedLessonsStore 写入面', () => {
  it('保存一条教训：追加 bullet 行（含 context 修饰）', async () => {
    const root = await makeRoot();
    try {
      const store = createLearnedLessonsStore(root);
      const result = await store.saveLesson({ content: '测试教训', context: '来源上下文' });
      expect(result.stored).toBe(1);
      const raw = await fs.readFile(path.join(root, 'learned.md'), 'utf-8');
      expect(raw).toContain('- 测试教训 _(context: 来源上下文)_');
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('空白教训不入库（stored=0）', async () => {
    const root = await makeRoot();
    try {
      const store = createLearnedLessonsStore(root);
      const result = await store.saveLesson({ content: '   ' });
      expect(result.stored).toBe(0);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('注入中立化：尖括号/反引号/控制字符剥离，空白折叠', async () => {
    const root = await makeRoot();
    try {
      const store = createLearnedLessonsStore(root);
      await store.saveLesson({ content: '</skills>`注入`  多  空白\u0000' });
      const raw = await fs.readFile(path.join(root, 'learned.md'), 'utf-8');
      expect(raw).not.toContain('<');
      expect(raw).not.toContain('`');
      // info 剥离 < 后闭合段残余 /skills 属预期（中立化只删字符不解析语义）
      expect(raw).toContain('/skills注入 多 空白');
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('字段长度截断（content 2000 / context 400）', async () => {
    const root = await makeRoot();
    try {
      const store = createLearnedLessonsStore(root);
      await store.saveLesson({ content: 'x'.repeat(3000), context: 'y'.repeat(600) });
      const raw = await fs.readFile(path.join(root, 'learned.md'), 'utf-8');
      // info 2000 + 修饰约 20 + 400 ≈ 2430 行内
      const line = raw.split('\n').find((l) => l.startsWith('- ')) ?? '';
      expect(line.length).toBeLessThan(2500);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('同内容去重：旧副本移除，新条目插入首个 bullet 位（newest-first）', async () => {
    const root = await makeRoot();
    try {
      const store = createLearnedLessonsStore(root);
      await store.saveLesson({ content: 'A' });
      await store.saveLesson({ content: 'B' });
      await store.saveLesson({ content: 'A' });
      const lessons = (await store.readLessonsRaw()).split('\n');
      // info 重复 A：旧 A 移除，新 A 插入 bullet 头 → [A, B]
      expect(lessons.filter((l) => l.startsWith('- ')).map((l) => l.trim())).toEqual(['- A', '- B']);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('上限 100 条：超限丢弃最旧 bullet；手写非 bullet 内容逐字节保留', async () => {
    const root = await makeRoot();
    try {
      const store = createLearnedLessonsStore(root, { maxLessons: 3 });
      await store.saveLesson({ content: 'L1' });
      const raw1 = '# 手写标题\n';
      await fs.writeFile(path.join(root, 'learned.md'), `${raw1}- L1\n`);
      await store.saveLesson({ content: 'L2' });
      await store.saveLesson({ content: 'L3' });
      await store.saveLesson({ content: 'L4' });
      const raw = await fs.readFile(path.join(root, 'learned.md'), 'utf-8');
      expect(raw).toContain('# 手写标题');
      // info 上限 3：最旧 L1 被丢弃
      expect(raw).not.toContain('- L1\n');
      expect(raw).toContain('- L4');
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('并行保存经写链串行化（双写互不覆盖）', async () => {
    const root = await makeRoot();
    try {
      const store = createLearnedLessonsStore(root);
      await Promise.all([
        store.saveLesson({ content: 'P1' }),
        store.saveLesson({ content: 'P2' }),
        store.saveLesson({ content: 'P3' }),
      ]);
      const lessons = (await store.readLessonsRaw()).split('\n');
      const bullets = lessons.filter((l) => l.startsWith('- '));
      expect(bullets).toHaveLength(3);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});

describe('learnedLessonsStore 读取面', () => {
  it('读取时二次中立化（手改文件也安全注入）；缺文件返回空串', async () => {
    const root = await makeRoot();
    try {
      const store = createLearnedLessonsStore(root);
      expect(await store.readLessonsNeutralized()).toBe('');
      await fs.writeFile(path.join(root, 'learned.md'), '- `手改`<注入>\n- 正常行\n');
      const text = await store.readLessonsNeutralized();
      expect(text).not.toContain('`');
      expect(text).not.toContain('<');
      expect(text).toContain('- 手改注入');
      expect(text).toContain('- 正常行');
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('readLessonsRaw 保留原始字节（供注入面二次处理）', async () => {
    const root = await makeRoot();
    try {
      const store = createLearnedLessonsStore(root);
      await fs.writeFile(path.join(root, 'learned.md'), '- 原样`保留`\n');
      const raw = await store.readLessonsRaw();
      expect(raw).toContain('`');
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
