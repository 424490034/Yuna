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
import { ModelDetailPanel } from './ModelDetailPanel';
import { ModelTable } from './ModelTable';
import { SummaryBar } from './SummaryBar';
import { ModelToolDialogs } from './ModelToolDialogs';
import { RunningSlab } from './plinth/RunningSlab';
import { LibraryColumn, MainLayout } from './localLlm.styles';

// 模型库属性
interface ModelLibraryProps {
  // 页面控制器
  controller: LocalLlmController;
  // 当前就绪快照
  snapshot: LocalLlmSnapshot;
  // 前往对话页
  onGoChat?: () => void;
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
export function ModelLibrary({ controller, snapshot, onGoChat }: ModelLibraryProps): ReactElement {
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
  const handleOpenAdapters = useCallback(() => setAdaptersOpen(true), []);
  const handleOpenDiscover = useCallback(() => setDiscoverOpen(true), []);
  const handleOpenBenchmark = useCallback(() => setBenchmarkOpen(true), []);
  const handleOpenQuantize = useCallback(() => setQuantizeOpen(true), []);
  const handleOpenImatrix = useCallback(() => setImatrixOpen(true), []);
  const handleOpenHfConvert = useCallback(() => setHfConvertOpen(true), []);
  const handleOpenLlamaBuild = useCallback(() => setLlamaBuildOpen(true), []);
  const handleOpenGpuSweep = useCallback(() => setGpuSweepOpen(true), []);
  const handleOpenLoraConvert = useCallback(() => setLoraConvertOpen(true), []);
  const handleOpenModeDefaults = useCallback(() => setModeDefaultsOpen(true), []);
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
      <RunningSlab snapshot={snapshot} onUnload={handleUnload} onGoChat={onGoChat} />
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
      <ModelToolDialogs
        snapshot={snapshot}
        logsOpen={logsOpen}
        adaptersOpen={adaptersOpen}
        discoverOpen={discoverOpen}
        benchmarkOpen={benchmarkOpen}
        quantizeOpen={quantizeOpen}
        imatrixOpen={imatrixOpen}
        hfConvertOpen={hfConvertOpen}
        llamaBuildOpen={llamaBuildOpen}
        gpuSweepOpen={gpuSweepOpen}
        loraConvertOpen={loraConvertOpen}
        modeDefaultsOpen={modeDefaultsOpen}
        onClose={(which) => {
          if (which === 'logs') setLogsOpen(false);
          if (which === 'adapters') setAdaptersOpen(false);
          if (which === 'discover') setDiscoverOpen(false);
          if (which === 'benchmark') setBenchmarkOpen(false);
          if (which === 'quantize') setQuantizeOpen(false);
          if (which === 'imatrix') setImatrixOpen(false);
          if (which === 'hfConvert') setHfConvertOpen(false);
          if (which === 'llamaBuild') setLlamaBuildOpen(false);
          if (which === 'gpuSweep') setGpuSweepOpen(false);
          if (which === 'loraConvert') setLoraConvertOpen(false);
          if (which === 'modeDefaults') setModeDefaultsOpen(false);
        }}
      />
    </>
  );
}
