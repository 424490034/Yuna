/**
 * 模型库的工具窗口集合：日志、适配器、发现、基准、量化、转换与构建等。
 */
import type { ReactElement } from 'react';
import type { LocalLlmSnapshot } from '../../../../../../../shared/localLlm/contracts';
import { ModelLogDialog } from './ModelLogDialog';
import { AdaptersDialog } from './AdaptersDialog';
import { DiscoverDialog } from './DiscoverDialog';
import { BenchmarkDialog } from './BenchmarkDialog';
import { QuantizeDialog } from './QuantizeDialog';
import { ImatrixDialog } from './ImatrixDialog';
import { HfConvertDialog } from './HfConvertDialog';
import { LlamaBuildDialog } from './LlamaBuildDialog';
import { GpuSweepDialog } from './GpuSweepDialog';
import { LoraConvertDialog } from './LoraConvertDialog';
import { ModeDefaultsDialog } from './ModeDefaultsDialog';

// 工具窗口集合属性
export interface ModelToolDialogsProps {
  snapshot: LocalLlmSnapshot;
  logsOpen: boolean;
  adaptersOpen: boolean;
  discoverOpen: boolean;
  benchmarkOpen: boolean;
  quantizeOpen: boolean;
  imatrixOpen: boolean;
  hfConvertOpen: boolean;
  llamaBuildOpen: boolean;
  gpuSweepOpen: boolean;
  loraConvertOpen: boolean;
  modeDefaultsOpen: boolean;
  onClose: (
    which:
      | 'logs'
      | 'adapters'
      | 'discover'
      | 'benchmark'
      | 'quantize'
      | 'imatrix'
      | 'hfConvert'
      | 'llamaBuild'
      | 'gpuSweep'
      | 'loraConvert'
      | 'modeDefaults',
  ) => void;
}

// 模型库工具窗口集合
export function ModelToolDialogs(props: ModelToolDialogsProps): ReactElement {
  return (
    <>
      <ModelLogDialog open={props.logsOpen} onClose={() => props.onClose('logs')} />
      <AdaptersDialog
        open={props.adaptersOpen}
        onClose={() => props.onClose('adapters')}
        models={props.snapshot.models}
      />
      <DiscoverDialog open={props.discoverOpen} onClose={() => props.onClose('discover')} />
      <BenchmarkDialog
        open={props.benchmarkOpen}
        onClose={() => props.onClose('benchmark')}
        snapshot={props.snapshot}
      />
      <QuantizeDialog
        open={props.quantizeOpen}
        onClose={() => props.onClose('quantize')}
        snapshot={props.snapshot}
      />
      <ImatrixDialog
        open={props.imatrixOpen}
        onClose={() => props.onClose('imatrix')}
        snapshot={props.snapshot}
      />
      <HfConvertDialog open={props.hfConvertOpen} onClose={() => props.onClose('hfConvert')} />
      <LlamaBuildDialog
        open={props.llamaBuildOpen}
        onClose={() => props.onClose('llamaBuild')}
        snapshot={props.snapshot}
      />
      <GpuSweepDialog
        open={props.gpuSweepOpen}
        onClose={() => props.onClose('gpuSweep')}
        snapshot={props.snapshot}
      />
      <LoraConvertDialog
        open={props.loraConvertOpen}
        onClose={() => props.onClose('loraConvert')}
      />
      <ModeDefaultsDialog
        open={props.modeDefaultsOpen}
        onClose={() => props.onClose('modeDefaults')}
        snapshot={props.snapshot}
      />
    </>
  );
}
