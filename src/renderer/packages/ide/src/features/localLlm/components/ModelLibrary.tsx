/**
 * 模型库：顶部摘要、搜索筛选排序工具栏、模型表格与右侧详情栏。
 */
import type { ReactElement } from 'react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  LocalLlmLoadPreset,
  LocalLlmSnapshot,
} from '../../../../../../../shared/localLlm/contracts';
import type { LocalLlmController } from '../hooks/useLocalLlmController';
import {
  collectDistinctValues,
  selectVisibleModels,
  type ModelLibraryFilters,
  type ModelLibrarySort,
  type ModelStatusFilter,
} from '../utils/modelLibrary';
import {
  readModelLabels,
  readModelLibraryPreferences,
  writeModelLabels,
  writeModelLibraryPreferences,
} from '../utils/localLlmPreferences';
import { LibraryToolbar } from './LibraryToolbar';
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
import { ModelDetailPanel } from './ModelDetailPanel';
import { ModelTable } from './ModelTable';
import { SummaryBar } from './SummaryBar';
import { LibraryColumn, MainLayout } from './localLlm.styles';

// 模型库属性
interface ModelLibraryProps {
  // 页面控制器
  controller: LocalLlmController;
  // 当前就绪快照
  snapshot: LocalLlmSnapshot;
}

// 初始筛选条件
const INITIAL_FILTERS: ModelLibraryFilters = {
  query: '',
  family: 'all',
  quantization: 'all',
  status: 'all',
};

// 初始排序配置
const INITIAL_SORT: ModelLibrarySort = {
  key: 'name',
  direction: 'asc',
};

// 模型库
export function ModelLibrary({ controller, snapshot }: ModelLibraryProps): ReactElement {
  // 页面首次打开时读取的持久化偏好
  const [initialPreferences] = useState(() => readModelLibraryPreferences());
  // 搜索与筛选条件
  const [filters, setFilters] = useState<ModelLibraryFilters>(
    () => initialPreferences?.filters ?? INITIAL_FILTERS,
  );
  // 排序配置
  const [sort, setSort] = useState<ModelLibrarySort>(
    () => initialPreferences?.sort ?? INITIAL_SORT,
  );
  // 当前选中的模型 ID
  const [selectedId, setSelectedId] = useState<string | null>(
    () => initialPreferences?.selectedId ?? null,
  );
  // 模型自定义标签；空值表示回落到模型默认名
  const [labels, setLabels] = useState<Record<string, string>>(() => readModelLabels());
  // 运行日志窗口是否打开
  const [logsOpen, setLogsOpen] = useState(false);
  // LoRA 适配器窗口是否打开
  const [adaptersOpen, setAdaptersOpen] = useState(false);
  // Hugging Face 模型发现窗口是否打开
  const [discoverOpen, setDiscoverOpen] = useState(false);
  // 速度测试窗口是否打开
  const [benchmarkOpen, setBenchmarkOpen] = useState(false);
  // 量化任务窗口是否打开
  const [quantizeOpen, setQuantizeOpen] = useState(false);
  // imatrix 生成窗口是否打开
  const [imatrixOpen, setImatrixOpen] = useState(false);
  // HF 转 GGUF 窗口是否打开
  const [hfConvertOpen, setHfConvertOpen] = useState(false);
  // llama.cpp 构建目录窗口是否打开
  const [llamaBuildOpen, setLlamaBuildOpen] = useState(false);
  // GPU 层数扫描窗口是否打开
  const [gpuSweepOpen, setGpuSweepOpen] = useState(false);
  // PEFT LoRA 转换窗口是否打开
  const [loraConvertOpen, setLoraConvertOpen] = useState(false);
  // 按模式设置窗口是否打开
  const [modeDefaultsOpen, setModeDefaultsOpen] = useState(false);

  // 偏好变化后写入本地存储，重启后恢复筛选、排序与上次模型
  useEffect(() => {
    writeModelLibraryPreferences({ filters, sort, selectedId });
  }, [filters, sort, selectedId]);

  // 标签变化后写入本地存储
  useEffect(() => {
    writeModelLabels(labels);
  }, [labels]);

  // 修改搜索关键词
  const handleQuery = useCallback((query: string) => {
    setFilters((prev) => ({ ...prev, query }));
  }, []);
  // 修改系列筛选
  const handleFamily = useCallback((family: string) => {
    setFilters((prev) => ({ ...prev, family }));
  }, []);
  // 修改量化筛选
  const handleQuantization = useCallback((quantization: string) => {
    setFilters((prev) => ({ ...prev, quantization }));
  }, []);
  // 修改状态筛选
  const handleStatus = useCallback((status: ModelStatusFilter) => {
    setFilters((prev) => ({ ...prev, status }));
  }, []);
  // 触发重新扫描
  const handleScan = useCallback(() => {
    void controller.scanModels();
  }, [controller]);
  // 请求加载模型
  const handleLoad = useCallback(
    (modelId: string, preset: LocalLlmLoadPreset) => controller.loadInstance(modelId, preset),
    [controller],
  );
  // 请求卸载实例，强卸载始终关闭
  const handleUnload = useCallback(
    (instanceId: string) => controller.unloadInstance(instanceId, false),
    [controller],
  );
  // 选中模型
  const handleSelect = useCallback((modelId: string) => {
    setSelectedId(modelId);
  }, []);
  // 关闭详情
  const handleCloseDetail = useCallback(() => {
    setSelectedId(null);
  }, []);
  // 保存模型自定义标签；空值表示清除标签
  const handleRenameModel = useCallback((modelId: string, label: string) => {
    setLabels((prev) => {
      const next = { ...prev };
      const trimmed = label.trim();
      if (trimmed.length > 0) {
        next[modelId] = trimmed;
      } else {
        delete next[modelId];
      }
      return next;
    });
  }, []);
  // 打开运行日志窗口
  const handleOpenLogs = useCallback(() => setLogsOpen(true), []);
  // 关闭运行日志窗口
  const handleCloseLogs = useCallback(() => setLogsOpen(false), []);
  // 打开 LoRA 适配器窗口
  const handleOpenAdapters = useCallback(() => setAdaptersOpen(true), []);
  // 关闭 LoRA 适配器窗口
  const handleCloseAdapters = useCallback(() => setAdaptersOpen(false), []);
  // 打开 Hugging Face 模型发现窗口
  const handleOpenDiscover = useCallback(() => setDiscoverOpen(true), []);
  // 关闭 Hugging Face 模型发现窗口
  const handleCloseDiscover = useCallback(() => setDiscoverOpen(false), []);
  // 打开速度测试窗口
  const handleOpenBenchmark = useCallback(() => setBenchmarkOpen(true), []);
  // 关闭速度测试窗口
  const handleCloseBenchmark = useCallback(() => setBenchmarkOpen(false), []);
  // 打开量化任务窗口
  const handleOpenQuantize = useCallback(() => setQuantizeOpen(true), []);
  // 关闭量化任务窗口
  const handleCloseQuantize = useCallback(() => setQuantizeOpen(false), []);
  // 打开 imatrix 生成窗口
  const handleOpenImatrix = useCallback(() => setImatrixOpen(true), []);
  // 关闭 imatrix 生成窗口
  const handleCloseImatrix = useCallback(() => setImatrixOpen(false), []);
  // 打开 HF 转 GGUF 窗口
  const handleOpenHfConvert = useCallback(() => setHfConvertOpen(true), []);
  // 关闭 HF 转 GGUF 窗口
  const handleCloseHfConvert = useCallback(() => setHfConvertOpen(false), []);
  // 打开 llama.cpp 构建目录窗口
  const handleOpenLlamaBuild = useCallback(() => setLlamaBuildOpen(true), []);
  // 关闭 llama.cpp 构建目录窗口
  const handleCloseLlamaBuild = useCallback(() => setLlamaBuildOpen(false), []);
  // 打开 GPU 层数扫描窗口
  const handleOpenGpuSweep = useCallback(() => setGpuSweepOpen(true), []);
  // 关闭 GPU 层数扫描窗口
  const handleCloseGpuSweep = useCallback(() => setGpuSweepOpen(false), []);
  // 打开 PEFT LoRA 转换窗口
  const handleOpenLoraConvert = useCallback(() => setLoraConvertOpen(true), []);
  // 关闭 PEFT LoRA 转换窗口
  const handleCloseLoraConvert = useCallback(() => setLoraConvertOpen(false), []);
  // 打开按模式设置窗口
  const handleOpenModeDefaults = useCallback(() => setModeDefaultsOpen(true), []);
  // 关闭按模式设置窗口
  const handleCloseModeDefaults = useCallback(() => setModeDefaultsOpen(false), []);

  // 可选系列
  const familyOptions = useMemo(
    () => collectDistinctValues(snapshot.models.map((model) => model.family)),
    [snapshot.models],
  );
  // 可选量化
  const quantizationOptions = useMemo(
    () => collectDistinctValues(snapshot.models.map((model) => model.quantization)),
    [snapshot.models],
  );
  // 最终展示的模型列表
  const visibleModels = useMemo(
    () => selectVisibleModels(snapshot.models, filters, sort),
    [snapshot.models, filters, sort],
  );
  // 带自定义标签的可见模型
  const labeledModels = useMemo(
    () =>
      visibleModels.map((model) => {
        const label = labels[model.id]?.trim();
        return label ? { ...model, displayName: label } : model;
      }),
    [visibleModels, labels],
  );
  // 当前选中模型
  const selectedModel = useMemo(
    () => {
      const matched = snapshot.models.find((model) => model.id === selectedId) ?? null;
      if (!matched) {
        return null;
      }
      const label = labels[matched.id]?.trim();
      return label ? { ...matched, displayName: label } : matched;
    },
    [snapshot.models, selectedId, labels],
  );
  // 当前选中模型的实例
  const selectedInstances = useMemo(
    () =>
      selectedModel
        ? snapshot.instances.filter((instance) => instance.modelId === selectedModel.id)
        : [],
    [snapshot.instances, selectedModel],
  );

  return (
    <>
      <SummaryBar
        snapshot={snapshot}
        pending={controller.pending}
        onSelectFolder={controller.selectFolder}
        onSelectFile={controller.selectFile}
        onClearModule={controller.clearModule}
        onRefresh={controller.refresh}
        onOpenLogs={handleOpenLogs}
        onOpenAdapters={handleOpenAdapters}
        onOpenDiscover={handleOpenDiscover}
        onOpenBenchmark={handleOpenBenchmark}
        onOpenQuantize={handleOpenQuantize}
        onOpenImatrix={handleOpenImatrix}
        onOpenHfConvert={handleOpenHfConvert}
        onOpenLlamaBuild={handleOpenLlamaBuild}
        onOpenGpuSweep={handleOpenGpuSweep}
        onOpenLoraConvert={handleOpenLoraConvert}
        onOpenModeDefaults={handleOpenModeDefaults}
      />
      <MainLayout>
        <LibraryColumn>
          <LibraryToolbar
            query={filters.query}
            family={filters.family}
            quantization={filters.quantization}
            status={filters.status}
            sort={sort}
            familyOptions={familyOptions}
            quantizationOptions={quantizationOptions}
            visibleCount={labeledModels.length}
            totalCount={snapshot.models.length}
            canScan={snapshot.canScanModels}
            scanning={controller.pending.has('scanModels')}
            onChangeQuery={handleQuery}
            onChangeFamily={handleFamily}
            onChangeQuantization={handleQuantization}
            onChangeStatus={handleStatus}
            onChangeSort={setSort}
            onScan={handleScan}
          />
          <ModelTable
            models={labeledModels}
            selectedId={selectedId}
            loading={controller.pending.has('scanModels')}
            onSelect={handleSelect}
          />
        </LibraryColumn>
        <ModelDetailPanel
          model={selectedModel}
          instances={selectedInstances}
          activities={snapshot.activities}
          capabilities={snapshot.capabilities}
          pending={controller.pending}
          onClose={handleCloseDetail}
          onLoad={handleLoad}
          onUnload={handleUnload}
          label={selectedId ? (labels[selectedId] ?? '') : ''}
          onRenameModel={handleRenameModel}
        />
      </MainLayout>
      <ModelLogDialog open={logsOpen} onClose={handleCloseLogs} />
      <AdaptersDialog
        open={adaptersOpen}
        onClose={handleCloseAdapters}
        models={snapshot.models}
      />
      <DiscoverDialog open={discoverOpen} onClose={handleCloseDiscover} />
      <BenchmarkDialog
        open={benchmarkOpen}
        onClose={handleCloseBenchmark}
        snapshot={snapshot}
      />
      <QuantizeDialog
        open={quantizeOpen}
        onClose={handleCloseQuantize}
        snapshot={snapshot}
      />
      <ImatrixDialog
        open={imatrixOpen}
        onClose={handleCloseImatrix}
        snapshot={snapshot}
      />
      <HfConvertDialog open={hfConvertOpen} onClose={handleCloseHfConvert} />
      <LlamaBuildDialog
        open={llamaBuildOpen}
        onClose={handleCloseLlamaBuild}
        snapshot={snapshot}
      />
      <GpuSweepDialog
        open={gpuSweepOpen}
        onClose={handleCloseGpuSweep}
        snapshot={snapshot}
      />
      <LoraConvertDialog open={loraConvertOpen} onClose={handleCloseLoraConvert} />
      <ModeDefaultsDialog
        open={modeDefaultsOpen}
        onClose={handleCloseModeDefaults}
        snapshot={snapshot}
      />
    </>
  );
}
