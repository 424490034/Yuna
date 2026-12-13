// info eval 写入日志采集测试：解析去重、仓库相对换算与排除目录过滤
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  collectEvalTouchedFiles,
  parseEvalTouchLog,
  toRepoRelativeTouched,
} from '../evalTouchCollector';

describe('evalTouchCollector', () => {
  it('解析去重并跳过空行', () => {
    const parsed = parseEvalTouchLog('C:/a.txt\n\nC:/a.txt\nC:/b.txt\n');
    expect(parsed).toHaveLength(2);
  });

  it('换算仓库相对路径并过滤外部与排除目录', () => {
    const root = path.resolve('/repo');
    const relatives = toRepoRelativeTouched(root, [
      path.join(root, 'src', 'a.ts'),
      path.join(root, 'node_modules', 'lib.js'),
      path.resolve('/other/b.ts'),
      path.join(root, 'src', 'a.ts'),
    ]);
    expect(relatives).toEqual(['src/a.ts']);
  });

  it('读取日志文件并采集相对路径', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-touch-root-'));
    const logFile = path.join(root, 'touch.jsonl');
    fs.writeFileSync(logFile, `${path.join(root, 'src', 'x.ts')}\n`, 'utf-8');
    try {
      expect(await collectEvalTouchedFiles(root, logFile)).toEqual(['src/x.ts']);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('日志缺失返回空', async () => {
    expect(await collectEvalTouchedFiles(path.resolve('/repo'), path.resolve('/repo/missing.jsonl'))).toEqual([]);
  });
});
