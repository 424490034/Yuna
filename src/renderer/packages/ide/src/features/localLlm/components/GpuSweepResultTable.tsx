/**
 * GPU 层数扫描的结果表：逐档展示与设为默认。
 */
import type { ReactElement } from 'react';
import { Button } from 'antd';
import type { LocalLlmGpuSweepStatus } from '../../../../../../../shared/localLlm/contracts';
import { formatBytes } from '../utils/modelFormat';
import { ResultHead, ResultRow, ResultTable } from './gpuSweepDialogStyled';

// 结果表属性
interface GpuSweepResultTableProps {
  task: LocalLlmGpuSweepStatus;
  onUseRow: (row: LocalLlmGpuSweepStatus['rows'][number]) => void;
}

// 扫描结果表
export function GpuSweepResultTable(props: GpuSweepResultTableProps): ReactElement {
  return (
    <ResultTable aria-label="GPU 层数扫描结果">
      <ResultHead>
        <span>GPU 层</span>
        <span>KV 缓存</span>
        <span>批次</span>
        <span>MoE</span>
        <span>状态</span>
        <span>耗时(ms)</span>
        <span>token/s</span>
        <span>显存</span>
        <span>错误</span>
        <span>操作</span>
      </ResultHead>
      {props.task.rows.map((row) => (
        <ResultRow
          key={`${row.gpuLayers}-${row.kvCacheType ?? 'base'}-${row.batchSize ?? 'base'}-${row.cpuMoeMode ?? 'base'}`}
        >
          <span>{row.gpuLayers}</span>
          <span>{row.kvCacheType ?? '-'}</span>
          <span>{row.batchSize ?? '-'}</span>
          <span>{row.cpuMoeMode ?? '-'}</span>
          <span>{row.state}</span>
          <span>{row.elapsedMs ?? '-'}</span>
          <span>{row.tokensPerSecond ?? '-'}</span>
          <span>{row.measuredVramBytes === null ? '-' : formatBytes(row.measuredVramBytes)}</span>
          <span>{row.error ?? ''}</span>
          <span>
            {row.state === 'done' ? (
              <Button
                type="text"
                size="small"
                title="设为默认 GPU 层数"
                aria-label={`把 GPU 层数 ${row.gpuLayers}${row.kvCacheType ? ` 和 KV ${row.kvCacheType}` : ''} 设为默认`}
                onClick={() => props.onUseRow(row)}
              >
                设为默认
              </Button>
            ) : null}
          </span>
        </ResultRow>
      ))}
    </ResultTable>
  );
}
