/** 命令行参数解析测试。 */
import path from 'node:path';
import { parseArgs } from '../cli';

describe('parseArgs', () => {
  it('使用默认值', () => {
    const options = parseArgs([]);
    expect(options.mode).toBe('directory');
    expect(options.shardCount).toBe(4);
    expect(options.outDir).toBe(path.join('node_modules', '.cache', 'omp-test-shards'));
    expect(options.dryRun).toBe(false);
    expect(options.runInBand).toBe(false);
    expect(options.jobs).toBe(1);
    expect(options.failOn).toEqual([]);
    expect(options.help).toBe(false);
  });

  it('解析模式、分片数、过滤与输出目录', () => {
    const options = parseArgs([
      '--mode',
      'count',
      '--shards',
      '6',
      '--match',
      'src/main',
      '--out-dir',
      'tmp/report',
      '--max-files',
      '12',
      '--jobs',
      '4',
      '--dry-run',
      '--run-in-band',
    ]);
    expect(options.mode).toBe('count');
    expect(options.shardCount).toBe(6);
    expect(options.match).toBe('src/main');
    expect(options.outDir).toBe('tmp/report');
    expect(options.maxFiles).toBe(12);
    expect(options.jobs).toBe(4);
    expect(options.dryRun).toBe(true);
    expect(options.runInBand).toBe(true);
  });

  it('解析历史耗时与失败归类', () => {
    const options = parseArgs([
      '--mode',
      'time',
      '--durations',
      'report.json',
      '--fail-on',
      'environment,transpile',
      '--chunk-timeout',
      '2000',
    ]);
    expect(options.mode).toBe('time');
    expect(options.durations).toBe('report.json');
    expect(options.failOn).toEqual(['environment', 'transpile']);
    expect(options.chunkTimeoutMs).toBe(2000);
  });

  it('拒绝非法取值', () => {
    expect(() => parseArgs(['--mode', 'weekly'])).toThrow('未知分片模式');
    expect(() => parseArgs(['--shards', '0'])).toThrow('必须是正整数');
    expect(() => parseArgs(['--jobs', '0'])).toThrow('必须是正整数');
    expect(() => parseArgs(['--chunk-timeout', '10'])).toThrow('不小于 1000');
    expect(() => parseArgs(['--fail-on', 'unknown'])).toThrow('未知失败归类');
    expect(() => parseArgs(['--match'])).toThrow('缺少取值');
    expect(() => parseArgs(['--unknown'])).toThrow('未知参数');
  });

  it('识别帮助参数', () => {
    expect(parseArgs(['--help']).help).toBe(true);
    expect(parseArgs(['-h']).help).toBe(true);
  });
});
