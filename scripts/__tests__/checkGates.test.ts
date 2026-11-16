/** 六期门禁矩阵脚本单测：清单可列出且包含必需门禁项。 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';

/** 仓库根目录 */
const root = path.resolve(__dirname, '..', '..');

describe('check-gates.mjs', () => {
  it('--list 输出类型、lint、jest、规则与文档门禁', () => {
    /** 脚本输出（只列清单，不执行门禁） */
    const output = execFileSync('node', ['scripts/check-gates.mjs', '--list'], {
      cwd: root,
      encoding: 'utf8',
      timeout: 30_000,
    });
    expect(output).toContain('- typecheck: pnpm run typecheck');
    expect(output).toContain('- lint:changed: pnpm run lint:changed');
    expect(output).toContain('- jest: npx jest src/main/utils/aiRuntime --runInBand --forceExit');
    expect(output).toContain('- rules:check: pnpm run rules:check');
    expect(output).toContain('- docs:lint: pnpm run docs:lint');
  });
});
