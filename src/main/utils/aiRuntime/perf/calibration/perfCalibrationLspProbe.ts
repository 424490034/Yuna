/**
 * perfCalibrationLspProbe — 进程内 LSP 路由与协议换算链路采样。
 *
 * 口径：
 * - 复用真实扩展名路由选择主 server，不启动语言服务器子进程；
 * - 悬停与引用两类操作分别覆盖位置换算与批量位置换算；
 * - 多根工作区经真实根数量分桶生成维度键；
 * - 迭代次数有界，预热样本不计入统计。
 */

import { routeLspServers, routeLspServer } from '../../ide/lsp/lspDocumentRouting';
import {
  markupToMarkdown,
  toMonacoLocation,
  toMonacoRangeFromPositionOrRange,
  type LspLocation,
} from '../../ide/lsp/lspProtocolMapping';
import type { ScopedLspServerConfig } from '../../ide/plugins/pluginLspTypes';
import { measurePerfSync } from '../perfBudgetCore';
import {
  bucketRootScaleByRootCount,
  buildLspPerfDimensions,
  formatDimensionKey,
} from '../perfDimensions';
import type { WorkspaceFixture } from './perfCalibrationFixture';
import type { CalibrationProbeResult } from './perfCalibrationTypes';

/** 预热次数 */
const LSP_WARMUP = 10;

/** 引用探针每次换算的位置数 */
const REFERENCE_LOCATIONS = 40;

/** 探针参数 */
export interface LspProbeOptions {
  /** 工作区夹具 */
  fixture: WorkspaceFixture;
  /** 采样次数 */
  iterations: number;
}

/** LSP 操作定义 */
interface LspOperationSpec {
  /** 探针标识 */
  probe: string;
  /** LSP 方法名 */
  method: string;
  /** 单次执行 */
  run: (file: string) => number;
}

/** 构造带来源层的 server 配置 */
function buildServers(): Record<string, ScopedLspServerConfig> {
  return {
    typescript: {
      command: 'typescript-language-server',
      args: ['--stdio'],
      extensionToLanguage: { '.ts': 'typescript', '.tsx': 'typescript' },
      scope: 'builtin',
      source: 'builtin',
    },
    eslint: {
      command: 'eslint',
      extensionToLanguage: { '.ts': 'typescript' },
      isLinter: true,
      scope: 'settings',
      source: 'settings',
    },
  };
}

/** 构造引用位置集合 */
function buildLocations(file: string): LspLocation[] {
  return Array.from({ length: REFERENCE_LOCATIONS }, (_, index) => ({
    uri: `${file}?ref=${index}`,
    range: {
      start: { line: index, character: 0 },
      end: { line: index, character: 8 },
    },
  }));
}

/** 构造操作定义 */
function buildOperations(): LspOperationSpec[] {
  return [
    {
      probe: 'lsp.hover',
      method: 'textDocument/hover',
      run: (file) => {
        const routes = routeLspServers(buildServers(), file);
        const primary = routeLspServer(buildServers(), file);
        if (routes.length === 0 || !primary) {
          throw new Error(`[perf-calibration] LSP 路由未命中：${file}`);
        }
        const range = toMonacoRangeFromPositionOrRange({ line: 2, character: 4 });
        const markdown = markupToMarkdown([
          { value: `const value: string = "${primary.languageId}";`, language: 'typescript' },
        ]);
        return range.startLineNumber + markdown.length;
      },
    },
    {
      probe: 'lsp.references',
      method: 'textDocument/references',
      run: (file) => {
        const routes = routeLspServers(buildServers(), file);
        const primary = routeLspServer(buildServers(), file);
        if (routes.length === 0 || !primary) {
          throw new Error(`[perf-calibration] LSP 路由未命中：${file}`);
        }
        const locations = buildLocations(file);
        const mapped = locations.map((location) => toMonacoLocation(location));
        const markdown = markupToMarkdown(
          mapped.map((item) => ({ value: `${item.uri}:${item.range.startLineNumber}`, language: 'typescript' })),
        );
        return mapped.length + markdown.length;
      },
    },
  ];
}

/** 采样单个操作 */
function sampleOperation(
  operation: LspOperationSpec,
  fixture: WorkspaceFixture,
  iterations: number,
): number[] {
  const runOnce = (): number => {
    const file = fixture.files[0] ?? 'unknown.ts';
    return operation.run(file);
  };
  for (let index = 0; index < LSP_WARMUP; index += 1) {
    runOnce();
  }
  const samples: number[] = [];
  for (let index = 0; index < iterations; index += 1) {
    const file = fixture.files[index % fixture.files.length] ?? 'unknown.ts';
    const measured = measurePerfSync(() => operation.run(file));
    samples.push(measured.durationMs);
  }
  return samples;
}

/**
 * 执行 LSP 路由与协议换算探针。
 * @param options 探针参数
 * @returns 悬停与引用两组探针结果
 */
export function runLspProbes(options: LspProbeOptions): CalibrationProbeResult[] {
  const { fixture } = options;
  const iterations = Math.max(1, Math.floor(options.iterations));
  const rootScale = bucketRootScaleByRootCount(fixture.roots.length);
  const results: CalibrationProbeResult[] = [];
  for (const operation of buildOperations()) {
    const labels = buildLspPerfDimensions({
      serverId: 'typescript-language-server',
      method: operation.method,
      rootScale,
    });
    const dimensionKey = formatDimensionKey('lsp', labels);
    if (!dimensionKey) {
      throw new Error(`[perf-calibration] LSP 维度键缺失：${operation.method}`);
    }
    results.push({
      probe: operation.probe,
      metric: 'lsp',
      labels,
      dimensionKey,
      samples: sampleOperation(operation, fixture, iterations),
      note: '仅覆盖进程内路由与协议换算，不含语言服务器往返',
    });
  }
  return results;
}
