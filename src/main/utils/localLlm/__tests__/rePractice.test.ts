/**
 * RE 练习测试：读取 tasks.jsonl 与 exact / keyword 评分。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkAnswer, gradeTask, listPractice, readKitTasks } from '../rePractice';

describe('rePractice', () => {
  it('读取 tasks.jsonl 并按 exact / keyword 评分', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 're-practice-'));
    try {
      const build = path.join(root, 'build');
      await fs.promises.mkdir(build, { recursive: true });
      const tasks = [
        {
          id: 't1',
          family: 'exact',
          tier: 'easy',
          binary: 't1.exe',
          prompt: 'What is the key?',
          answer: 'secret',
          check: { type: 'exact', value: 'secret' },
        },
        {
          id: 't2',
          family: 'keyword',
          tier: 'easy',
          binary: 't2.exe',
          prompt: 'What does it do?',
          answer: 'checks the license',
          check: { type: 'keyword', accept: 'license', reject: ['nothing'] },
        },
      ];
      await fs.promises.writeFile(
        path.join(build, 'tasks.jsonl'),
        tasks.map((task) => JSON.stringify(task)).join('\n'),
      );
      const list = await listPractice(root);
      expect(list.error).toBeNull();
      expect(list.tasks).toHaveLength(2);
      expect(list.sets[0]).toMatchObject({ id: 'original', count: 2 });
      const loaded = await readKitTasks(root);
      expect(await checkAnswer(loaded[0], 'secret', 'x')).toBe(true);
      expect(await checkAnswer(loaded[0], 'wrong', 'x')).toBe(false);
      expect(await checkAnswer(loaded[1], 'It checks the LICENSE key', 'x')).toBe(true);
      expect(await checkAnswer(loaded[1], 'nothing happens', 'x')).toBe(false);
      expect(await gradeTask(root, loaded[0], 'secret')).toEqual({
        taskId: 't1',
        passed: true,
        expected: 'secret',
      });
      expect(await listPractice('')).toMatchObject({ tasks: [], error: expect.any(String) });
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
