/**
 * GPU 层数扫描的结果表：逐档展示与设为默认。
 */
import type { ReactElement } from 'react';
import { Button } from 'antd';
import type { LocalLlmGpuSweepStatus } from '../../../../../../../shared/localLlm/contracts';
import { formatBytes } from '../utils/modelFormat';
import { useLocalLlmT } from '../i18n/useLocalLlmT';
import { ResultHead, ResultRow, ResultTable } from './gpuSweepDialogStyled';

// 结果表属性
interface GpuSweepResultTableProps {
  task: LocalLlmGpuSweepStatus;
  onUseRow: (row: LocalLlmGpuSweepStatus['rows'][number]) => void;
}

// 扫描结果表
export function GpuSweepResultTable(props: GpuSweepResultTableProps): ReactElement {
  const t = useLocalLlmT();
  return (
    <ResultTable aria-label={t('llm.GPU 层数扫描结果')}>
      <ResultHead>
        <span>{t('llm.GPU 层')}</span>
        <span>{t('llm.KV 缓存')}</span>
        <span>{t('llm.批次')}</span>
        <span>{t('llm.MoE')}</span>
        <span>{t('llm.状态')}</span>
        <span>{t('llm.耗时(ms)')}</span>
        <span>{t('llm.token/s')}</span>
        <span>{t('llm.显存')}</span>
        <span>{t('llm.错误')}</span>
        <span>{t('llm.操作')}</span>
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
                title={t('llm.设为默认 GPU 层数')}
                aria-label={
                  row.kvCacheType
                    ? t('llm.把 GPU 层数 {{p0}} 和 KV {{p1}} 设为默认', {
                        p0: row.gpuLayers,
                        p1: row.kvCacheType,
                      })
                    : t('llm.把 GPU 层数 {{p0}} 设为默认', { p0: row.gpuLayers })
                }
                onClick={() => props.onUseRow(row)}
              >
                {t('llm.设为默认')}
              </Button>
            ) : null}
          </span>
        </ResultRow>
      ))}
    </ResultTable>
  );
}
