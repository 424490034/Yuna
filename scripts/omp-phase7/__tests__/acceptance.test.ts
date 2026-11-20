import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runAcceptance } from '../acceptance';
import type { AcceptanceArgs } from '../acceptance';
import {
  DOMAIN_TEST_ROOTS,
  KEY_SOURCE_DIRECTORIES,
  RESIDUAL_DOC_PATH,
} from '../acceptance-constants';
import { PHASE7_RESIDUALS, PHASE7_UNITS } from '../manifest';

/** 临时目录清单。 */
const TEMP_ROOTS: string[] = [];

/** 创建临时目录。 */
function createTempRoot(): string {
  /** 新建目录。 */
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'omp-phase7-acceptance-'));
  TEMP_ROOTS.push(root);
  return root;
}

/** 写入文件并创建父目录。 */
function writeFile(root: string, relativePath: string, content = 'x'): void {
  /** 目标路径。 */
  const target = path.join(root, relativePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content, 'utf8');
}

/** 创建目录。 */
function ensureDir(root: string, relativePath: string): void {
  fs.mkdirSync(path.join(root, relativePath), { recursive: true });
}

/** 递归删除文件或目录。 */
function removeTree(target: string): void {
  /** 目标状态。 */
  const stat = fs.statSync(target);
  if (stat.isDirectory()) {
    for (const entry of fs.readdirSync(target)) {
      removeTree(path.join(target, entry));
    }
    fs.rmdirSync(target);
    return;
  }
  fs.unlinkSync(target);
}

/** 写入残余登记文档。 */
function writeResidualDoc(root: string, ids: string[]): void {
  /** 文档行。 */
  const lines = ['# 42', '', '| ID | 类型 |', '|---|---|'];
  for (const id of ids) {
    lines.push(`| \`${id}\` | 测试 |`);
  }
  writeFile(root, RESIDUAL_DOC_PATH, `${lines.join('\n')}\n`);
}

/** 生成通过验收的临时仓库。 */
function seedRoot(): string {
  /** 临时仓库根。 */
  const root = createTempRoot();
  for (const unit of PHASE7_UNITS) {
    for (const candidate of unit.localCandidates) {
      if (path.extname(candidate)) {
        writeFile(root, candidate);
      } else {
        ensureDir(root, candidate);
      }
    }
    for (const evidence of unit.evidencePaths) {
      writeFile(root, evidence);
    }
  }
  for (const directories of Object.values(KEY_SOURCE_DIRECTORIES)) {
    for (const directory of directories) {
      ensureDir(root, directory);
    }
  }
  for (const roots of Object.values(DOMAIN_TEST_ROOTS)) {
    /** 域测试根目录。 */
    const domainRoot = roots[0];
    ensureDir(root, domainRoot);
    writeFile(root, path.join(domainRoot, '__tests__', 'fixture.test.ts'));
  }
  writeResidualDoc(
    root,
    PHASE7_RESIDUALS.map((item) => item.id),
  );
  return root;
}

/** 生成通过核验的外部源码目录。 */
function seedReference(): string {
  /** 外部源码根。 */
  const root = createTempRoot();
  for (const unit of PHASE7_UNITS) {
    if (unit.upstreamPath) {
      writeFile(root, unit.upstreamPath);
    }
  }
  return root;
}

/** 构造运行参数。 */
function makeArgs(root: string, overrides: Partial<AcceptanceArgs> = {}): AcceptanceArgs {
  return {
    root,
    outFile: path.join(root, 'out', 'acceptance.json'),
    reportFile: path.join(root, 'out', 'acceptance.md'),
    strict: false,
    requireTests: false,
    help: false,
    ...overrides,
  };
}

/** 查找首个带证据的单元。 */
function firstEvidenceUnit(): (typeof PHASE7_UNITS)[number] {
  /** 匹配单元。 */
  const unit = PHASE7_UNITS.find((item) => item.evidencePaths.length > 0);
  if (!unit) {
    throw new Error('测试数据缺少证据单元');
  }
  return unit;
}

/** 查找首个带本仓候选的单元。 */
function firstCandidateUnit(): (typeof PHASE7_UNITS)[number] {
  /** 匹配单元。 */
  const unit = PHASE7_UNITS.find((item) => item.localCandidates.length > 0);
  if (!unit) {
    throw new Error('测试数据缺少候选单元');
  }
  return unit;
}

describe('acceptance runner', () => {
  afterAll(() => {
    for (const root of TEMP_ROOTS) {
      removeTree(root);
    }
  });

  it('完整夹具通过并输出 JSON 与 Markdown', () => {
    /** 临时仓库。 */
    const root = seedRoot();
    /** 外部源码。 */
    const reference = seedReference();
    /** 验收结果。 */
    const result = runAcceptance(makeArgs(root, { referenceRoot: reference, requireTests: true }));
    expect(result.exitCode).toBe(0);
    expect(result.report.ok).toBe(true);
    expect(result.report.summary.failed).toBe(0);
    expect(result.report.checks.every((check) => check.status === 'pass')).toBe(true);
    /** JSON 内容。 */
    const parsed = JSON.parse(fs.readFileSync(result.outFile, 'utf8')) as { schemaVersion: number };
    expect(parsed.schemaVersion).toBe(1);
    expect(fs.readFileSync(result.reportFile, 'utf8')).toContain('七期 WS-79 验收报告');
  });

  it('缺失证据时失败并定位路径', () => {
    /** 临时仓库。 */
    const root = seedRoot();
    /** 证据单元。 */
    const unit = firstEvidenceUnit();
    /** 被删除的证据。 */
    const evidence = unit.evidencePaths[0];
    fs.unlinkSync(path.join(root, evidence));
    /** 验收结果。 */
    const result = runAcceptance(makeArgs(root, { referenceRoot: seedReference() }));
    /** 证据检查。 */
    const check = result.report.checks.find((item) => item.id === 'evidence');
    expect(result.exitCode).toBe(1);
    expect(result.report.ok).toBe(false);
    expect(check?.status).toBe('fail');
    expect(check?.details.join(' ')).toContain(evidence.split('\\').join('/'));
  });

  it('缺失本仓候选时失败', () => {
    /** 临时仓库。 */
    const root = seedRoot();
    /** 候选单元。 */
    const unit = firstCandidateUnit();
    /** 被删除的候选。 */
    const candidate = unit.localCandidates[0];
    removeTree(path.join(root, candidate));
    /** 验收结果。 */
    const result = runAcceptance(makeArgs(root, { referenceRoot: seedReference() }));
    /** 候选检查。 */
    const check = result.report.checks.find((item) => item.id === 'local-candidates');
    expect(result.exitCode).toBe(1);
    expect(check?.status).toBe('fail');
    expect(check?.details.join(' ')).toContain(candidate.split('\\').join('/'));
  });

  it('残余文档与清单不一致时失败', () => {
    /** 临时仓库。 */
    const root = seedRoot();
    writeResidualDoc(root, [...PHASE7_RESIDUALS.map((item) => item.id), 'R-EXTRA-01']);
    /** 验收结果。 */
    const result = runAcceptance(makeArgs(root, { referenceRoot: seedReference() }));
    /** 残余检查。 */
    const check = result.report.checks.find((item) => item.id === 'residual-doc');
    expect(result.exitCode).toBe(1);
    expect(check?.status).toBe('fail');
    expect(check?.details).toContain('文档多出 R-EXTRA-01');
  });

  it('strict 将缺少参考源码的警告升级为失败', () => {
    /** 临时仓库。 */
    const root = seedRoot();
    /** 普通模式结果。 */
    const normal = runAcceptance(makeArgs(root));
    expect(normal.exitCode).toBe(0);
    expect(normal.report.summary.warnings).toBe(1);
    /** 严格模式结果。 */
    const strict = runAcceptance(makeArgs(root, { strict: true }));
    expect(strict.report.ok).toBe(true);
    expect(strict.exitCode).toBe(1);
    /** 补齐参考源码后的严格结果。 */
    const complete = runAcceptance(
      makeArgs(root, { strict: true, referenceRoot: seedReference() }),
    );
    expect(complete.exitCode).toBe(0);
  });

  it('require-tests 缺少域测试文件时失败', () => {
    /** 临时仓库。 */
    const root = seedRoot();
    /** 浏览器域测试目录。 */
    const browserRoot = path.join(root, DOMAIN_TEST_ROOTS.browser[0]);
    removeTree(browserRoot);
    /** 验收结果。 */
    const result = runAcceptance(
      makeArgs(root, { referenceRoot: seedReference(), requireTests: true }),
    );
    /** 测试检查。 */
    const check = result.report.checks.find((item) => item.id === 'domain-tests');
    expect(result.exitCode).toBe(1);
    expect(check?.status).toBe('fail');
    expect(check?.details.join(' ')).toContain('browser');
  });
});
