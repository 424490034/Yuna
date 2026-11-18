/**
 * CL6 验收：真实检查器多语言路径
 * 覆盖：目录表五语言覆盖；临时工程真实发现；可执行存在时实跑并解析诊断，
 * 缺失时进入 skipped 且原因明确（不静默丢弃）。
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CLEANSE_CHECKER_CATALOG } from '../checkersCatalog';
import { discoverCleanseCatalog } from '../checkersCore';
import { collectCheckerDiagnostics } from '../streamRunnerCore';
import type { DiscoveredChecker } from '../cleanseTypes';

/** 单语言验收夹具 */
interface LanguageFixture {
  /** 目录表语言名 */
  language: string;
  /** 工程内文件（相对路径 → 内容） */
  files: Record<string, string>;
  /** 是否要求在发现后必须实跑出诊断（轻量检查器） */
  requireDiagnostics: boolean;
}

/** 五语言验收夹具（真实语法错误/可诊断问题） */
const FIXTURES: readonly LanguageFixture[] = [
  {
    language: 'TypeScript',
    requireDiagnostics: true,
    files: {
      'tsconfig.json': '{"compilerOptions":{"strict":true,"noEmit":true}}\n',
      'bad.ts': 'const value: number = "text";\n',
    },
  },
  {
    language: 'Python',
    requireDiagnostics: true,
    files: {
      'ruff.toml': 'line-length = 100\n',
      'bad.py': 'import os\n\n\ndef run() -> None:\n    pass\n',
    },
  },
  {
    language: 'Go',
    requireDiagnostics: false,
    files: {
      'go.mod': 'module fixture\n\ngo 1.20\n',
      'main.go': 'package main\n\nimport "fmt"\n\nfunc main() {\n\tfmt.Printf("%d", "text")\n}\n',
    },
  },
  {
    language: 'Rust',
    requireDiagnostics: false,
    files: {
      'Cargo.toml': '[package]\nname = "fixture"\nversion = "0.1.0"\nedition = "2021"\n',
      'src/main.rs': 'fn main() {\n    let unused = 1;\n}\n',
    },
  },
  {
    language: 'JVM',
    requireDiagnostics: false,
    files: {
      'build.gradle': "plugins { id 'java' }\n",
      'src/main/java/Main.java':
        'public class Main {\n    public static void main(String[] args) {\n        int value = "text";\n    }\n}\n',
    },
  },
];

/** 写入夹具工程并返回根目录 */
async function createFixture(fixture: LanguageFixture): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'cleanse-accept-'));
  for (const [relative, content] of Object.entries(fixture.files)) {
    const absolute = path.join(root, relative);
    await mkdir(path.dirname(absolute), { recursive: true });
    await writeFile(absolute, content, 'utf8');
  }
  return root;
}

/** 从发现结果中挑出目标语言的首个检查器 */
function pickChecker(checkers: readonly DiscoveredChecker[], language: string): DiscoveredChecker | undefined {
  return checkers.find((checker) => checker.language === language);
}

describe('CL6 检查器目录覆盖', () => {
  it('TS/Python/Go/Rust/Java 各至少一个真实检查器定义', () => {
    const languages = new Set(CLEANSE_CHECKER_CATALOG.map((entry) => entry.language));
    for (const language of ['TypeScript', 'Python', 'Go', 'Rust', 'JVM']) {
      expect(languages.has(language)).toBe(true);
    }
    for (const entry of CLEANSE_CHECKER_CATALOG) {
      expect(entry.binaries.length).toBeGreaterThan(0);
      expect(entry.args.length).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('CL6 真实检查器发现与执行', () => {
  for (const fixture of FIXTURES) {
    it(
      `${fixture.language}：可用则实跑，缺失明确 skipped`,
      async () => {
        const root = await createFixture(fixture);
        try {
          const discovery = await discoverCleanseCatalog(root);
          const checker = pickChecker(discovery.checkers, fixture.language);
          if (!checker) {
            const skipped = discovery.skipped.filter((item) => item.language === fixture.language);
            expect(skipped.length).toBeGreaterThan(0);
            expect(skipped[0].reason).toContain('executable not found');
            return;
          }
          const summary = await collectCheckerDiagnostics({
            projectCwd: root,
            discovered: [checker],
            onDiagnostics: () => undefined,
          });
          expect(summary.checks).toHaveLength(1);
          expect(summary.checks[0].command.length).toBeGreaterThan(0);
          if (fixture.requireDiagnostics) {
            expect(summary.checks[0].diagnostics.length).toBeGreaterThan(0);
            expect(summary.checks[0].diagnostics.some((item) => item.file !== undefined)).toBe(true);
          } else {
            // info 重型检查器只要求真实进程路径可跑通：有诊断或带退出码/错误均可
            expect(
              summary.checks[0].diagnostics.length > 0 ||
                summary.checks[0].exitCode !== 0 ||
                summary.checks[0].error !== undefined,
            ).toBe(true);
          }
        } finally {
          await rm(root, { recursive: true, force: true });
        }
      },
      180_000,
    );
  }
});
