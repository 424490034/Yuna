import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs, runProbe } from '../probe';

/** 创建临时目录。 */
function createTempRoot(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'omp-phase7-probe-'));
}

describe('parseArgs', () => {
  it('提供默认路径和参数', () => {
    const args = parseArgs([], 'D:/repo');
    expect(args.root).toBe('D:/repo');
    expect(args.strict).toBe(false);
    expect(args.help).toBe(false);
    expect(args.outFile).toContain('omp-phase7-wave0-baseline.json');
    expect(args.reportFile).toContain('omp-phase7-wave0-baseline.md');
    expect(args.residualReportFile).toContain('omp-phase7-residuals.md');
  });

  it('解析全部显式参数', () => {
    const args = parseArgs(
      [
        '--root',
        'D:/repo',
        '--reference',
        'D:/omp',
        '--out',
        'out.json',
        '--report',
        'out.md',
        '--residual-report',
        '42.md',
        '--strict',
      ],
      'D:/cwd',
    );
    expect(args.root).toBe('D:/repo');
    expect(args.referenceRoot).toBe('D:/omp');
    expect(args.outFile).toBe(path.resolve('D:/cwd', 'out.json'));
    expect(args.reportFile).toBe(path.resolve('D:/cwd', 'out.md'));
    expect(args.residualReportFile).toBe(path.resolve('D:/cwd', '42.md'));
    expect(args.strict).toBe(true);
  });

  it('支持 --help', () => {
    expect(parseArgs(['--help'], 'D:/repo').help).toBe(true);
  });

  it('未知参数直接报错', () => {
    expect(() => parseArgs(['--unknown'], 'D:/repo')).toThrow('未知参数');
  });
});

describe('runProbe', () => {
  let root = '';

  afterEach(() => {
    if (root) {
      fs.rmSync(root, { recursive: true, force: true });
      root = '';
    }
  });

  it('写出 JSON、Markdown 和残余登记', () => {
    root = createTempRoot();
    const result = runProbe({
      root,
      outFile: path.join(root, 'out', 'baseline.json'),
      reportFile: path.join(root, 'out', 'baseline.md'),
      residualReportFile: path.join(root, 'out', '42.md'),
      strict: false,
      help: false,
    });
    expect(result.exitCode).toBe(0);
    expect(fs.existsSync(path.join(root, 'out', 'baseline.json'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'out', 'baseline.md'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'out', '42.md'))).toBe(true);
    const parsed = JSON.parse(fs.readFileSync(path.join(root, 'out', 'baseline.json'), 'utf8')) as {
      units: unknown[];
      performance: { rerunRequired: boolean };
    };
    expect(parsed.units).toHaveLength(61);
    expect(parsed.performance.rerunRequired).toBe(true);
  });

  it('strict 模式在未交付时返回 1', () => {
    root = createTempRoot();
    const result = runProbe({
      root,
      outFile: path.join(root, 'out', 'baseline.json'),
      reportFile: path.join(root, 'out', 'baseline.md'),
      residualReportFile: path.join(root, 'out', '42.md'),
      strict: true,
      help: false,
    });
    expect(result.exitCode).toBe(1);
  });
});
