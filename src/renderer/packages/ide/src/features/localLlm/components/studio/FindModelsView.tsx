/**
 * 找模型整页视图：搜索 + 显存档位 + 本机可运行判断 + 三列模型卡墙。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, Spin } from 'antd';
import {
  CheckCircleOutlined,
  DownloadOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import {
  type LocalLlmDiscoverFile,
  type LocalLlmDiscoverModel,
  type LocalLlmModelDownloadStatus,
} from '../../../../../../../../shared/localLlm/contracts';
import { localLlmApi } from '../../apis/localLlmApi';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';
import { formatBytes } from '../../utils/modelFormat';
import { ChipPill, TabPill } from '../../theme/plinthShell.styles';
import {
  VRAM_TIERS_GB,
  defaultTierGb,
  fitLabel,
  formatCount,
  isActiveDownload,
  pickRecommendedFile,
  repoFitBadge,
} from '../discoverHelpers';
import {
  CardActions,
  CardEyebrow,
  CardGrid,
  CardTitle,
  FileBox,
  FileLine,
  FileName,
  FindWrap,
  HintBox,
  HardwareLine,
  KvGrid,
  RepoCard,
  SearchRow,
  SortRow,
} from './findModelsStyled';

// 排序模式
type SortMode = 'recommend' | 'trend' | 'downloads';

// 模型源
type ModelSource = 'huggingface' | 'modelscope';

// 自动探测文件详情的仓库数
const PROBE_COUNT = 9;

// 链接直达提示（只存键与参数，渲染时翻译）
interface DirectHint {
  key: string;
  p0?: string;
  p1?: string;
}

// 找模型整页视图
export function FindModelsView(): ReactElement {
  // 读取当前界面语言的翻译函数
  const t = useLocalLlmT();
  // 搜索关键词
  const [query, setQuery] = useState('');
  // 搜索结果
  const [models, setModels] = useState<LocalLlmDiscoverModel[] | null>(null);
  // 搜索中
  const [loading, setLoading] = useState(false);
  // 失败态
  const [failed, setFailed] = useState(false);
  // 探测的文件详情
  const [probeMap, setProbeMap] = useState<Record<string, LocalLlmDiscoverFile[]>>({});
  // 展开详情的仓库
  const [openId, setOpenId] = useState<string | null>(null);
  // 显存档位 GB
  const [tierGb, setTierGb] = useState(12);
  // 显卡信息（名称与显存容量）
  const [gpuInfo, setGpuInfo] = useState<{ name: string; memoryGb: number } | null>(null);
  // 排序模式
  const [sortMode, setSortMode] = useState<SortMode>('recommend');
  // 当前下载任务
  const [task, setTask] = useState<LocalLlmModelDownloadStatus | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);
  // 当前选择的模型源
  const [source, setSource] = useState<ModelSource>('huggingface');
  // 链接直达解析提示
  const [directHint, setDirectHint] = useState<DirectHint | null>(null);

  // 初始化本机显存档位
  useEffect(() => {
    let active = true;
    void localLlmApi
      .readSnapshot()
      .then((snap) => {
        if (!active) return;
        const gpus = snap.capabilities?.hardware?.gpus ?? [];
        const top = [...gpus].sort((a, b) => b.memoryBytes - a.memoryBytes)[0] ?? null;
        if (top) {
          setGpuInfo({ name: top.name, memoryGb: Math.round(top.memoryBytes / 1024 ** 3) });
          setTierGb(defaultTierGb(top.memoryBytes));
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  // 下载任务轮询
  useEffect(() => {
    if (!task || !isActiveDownload(task.state)) {
      return;
    }
    const timer = setInterval(() => {
      void localLlmApi
        .getDiscoverDownloadStatus(task.taskId)
        .then(setTask)
        .catch(() => undefined);
    }, 1000);
    return () => clearInterval(timer);
  }, [task]);

  // 搜索仓库并自动探测文件大小
  const runSearch = useCallback(
    async (keyword: string) => {
      const q = keyword.trim();
      if (!q || loading) return;
      // 先判断是否属于直达链接 / modelscope: / owner/repo 格式，命中则直接解析文件无需搜索
      const looksLikeRepo = /^https?:\/\//i.test(q) || /^modelscope:/i.test(q) || /^[^\s/]+\/[^\s/]+$/.test(q);
      if (looksLikeRepo) {
        setLoading(true);
        setDirectHint(null);
        try {
          const res = await localLlmApi.discoverResolve(q);
          if (res.resolved && res.repoId && res.files) {
            const repoId = res.repoId;
            setSource(res.source ?? 'huggingface');
            setProbeMap({ [repoId]: res.files });
            setModels([
              {
                id: repoId,
                downloads: 0,
                likes: 0,
                gated: false,
                lastModified: null,
                ggufFiles: res.files.map((f) => f.name),
              },
            ]);
            setOpenId(repoId);
            setDirectHint({
              key: 'llm.已直接定位仓库：{{p0}}（来源：{{p1}}），可直接挑选下载。',
              p0: repoId,
              p1: res.source === 'modelscope' ? 'ModelScope' : 'Hugging Face',
            });
            return;
          }
          setDirectHint({ key: 'llm.该链接暂时无法读取文件列表，已按关键词尝试搜索。' });
        } catch {
          // 解析失败回落普通关键词搜索
        } finally {
          setLoading(false);
        }
      }
      setLoading(true);
      setFailed(false);
      try {
        const found =
          source === 'modelscope'
            ? await localLlmApi.modelscopeSearch({ query: q, limit: 24 })
            : await localLlmApi.discoverModels(q, 24);
        setModels(found);
        setProbeMap({});
        setOpenId(null);
        const results = await Promise.allSettled(
          found.slice(0, PROBE_COUNT).map(async (m) => ({
            id: m.id,
            files:
              source === 'modelscope'
                ? await localLlmApi.modelscopeFiles(m.id)
                : await localLlmApi.discoverModelFiles(m.id),
          })),
        );
        const next: Record<string, LocalLlmDiscoverFile[]> = {};
        for (const item of results) {
          if (item.status === 'fulfilled') {
            next[item.value.id] = item.value.files;
          }
        }
        setProbeMap(next);
      } catch {
        setFailed(true);
        setModels(null);
      } finally {
        setLoading(false);
      }
    },
    [loading, source],
  );

  // 下载指定文件
  const startDownload = useCallback(
    async (repoId: string, file: LocalLlmDiscoverFile) => {
      if (isActiveDownload(task?.state)) return;
      try {
        setTask(
          await localLlmApi.startDiscoverDownload({
            repoId,
            fileName: file.name,
            sha256: file.sha256,
            sizeBytes: file.sizeBytes,
            ...(source === 'modelscope' ? { source: 'modelscope' as const } : {}),
          }),
        );
      } catch {
        setFailed(true);
      }
    },
    [source, task?.state],
  );

  // 按排序模式整理展示
  const ordered = useMemo(() => {
    if (!models) return [];
    const tierBytes = tierGb * 1024 ** 3;
    const list = [...models];
    if (sortMode === 'downloads') {
      return list.sort((a, b) => b.downloads - a.downloads);
    }
    if (sortMode === 'trend') {
      return list.sort((a, b) => b.likes - a.likes || b.downloads - a.downloads);
    }
    const rank = (m: LocalLlmDiscoverModel): number => {
      const rec = pickRecommendedFile(probeMap[m.id] ?? [], tierBytes);
      return rec ? (rec.fit === 'fits' ? 2 : 1) : 0;
    };
    return list.sort((a, b) => rank(b) - rank(a) || b.downloads - a.downloads);
  }, [models, probeMap, sortMode, tierGb]);

  // 下载完成后列表高亮
  const downloadedOf = (repoId: string, fileName: string): boolean =>
    task?.repoId === repoId && task.fileName === fileName && task.state === 'done';

  return (
    <FindWrap>
      <SortRow>
        <TabPill type="button" $active={source === 'huggingface'} onClick={() => { setSource('huggingface'); setModels(null); setProbeMap({}); }}>
          Hugging Face
        </TabPill>
        <TabPill type="button" $active={source === 'modelscope'} onClick={() => { setSource('modelscope'); setModels(null); setProbeMap({}); }}>
          ModelScope
        </TabPill>
      </SortRow>
      <SearchRow>
        <Input
          value={query}
          placeholder={t('llm.输入关键词搜索，或直接粘贴 HF / ModelScope 链接、owner/repo')}
          prefix={<SearchOutlined />}
          allowClear
          onChange={(event) => setQuery(event.target.value)}
          onPressEnter={() => void runSearch(query)}
        />
        <Button type="primary" loading={loading} disabled={loading || !query.trim()} onClick={() => void runSearch(query)}>
          {t('llm.搜索')}
        </Button>
      </SearchRow>

      <SortRow>
        <TabPill type="button" $active={sortMode === 'recommend'} onClick={() => setSortMode('recommend')}>
          {t('llm.为这台电脑推荐')}
        </TabPill>
        <TabPill type="button" $active={sortMode === 'trend'} onClick={() => setSortMode('trend')}>
          {t('llm.热门趋势')}
        </TabPill>
        <TabPill type="button" $active={sortMode === 'downloads'} onClick={() => setSortMode('downloads')}>
          {t('llm.下载最多')}
        </TabPill>
      </SortRow>
      {directHint ? (
        <HardwareLine>{t(directHint.key, { p0: directHint.p0, p1: directHint.p1 })}</HardwareLine>
      ) : null}

      <HardwareLine>
        <span>
          {t('llm.这台电脑：{{p0}} ?', {
            p0: gpuInfo
              ? t('llm.{{p0}} · {{p1}} GB 显存', { p0: gpuInfo.name, p1: gpuInfo.memoryGb })
              : t('llm.本机'),
          })}
        </span>
        <span>{t('llm.换个显存档位看看：')}</span>
        {VRAM_TIERS_GB.map((gb) => (
          <TabPill key={gb} type="button" $active={gb === tierGb} onClick={() => setTierGb(gb)}>
            {gb >= 24 ? t('llm.{{p0}} GB 以上', { p0: gb }) : `${gb} GB`}
          </TabPill>
        ))}
        <ChipPill>{t('llm.已选 {{p0}} GB 档位', { p0: tierGb })}</ChipPill>
      </HardwareLine>

      {task ? (
        <HardwareLine>
          <span>
            {t('llm.{{p0}}：{{p1}}', {
              p0: task.fileName,
              p1:
                task.state === 'done'
                  ? t('llm.下载完成（模型库已可加载）')
                  : task.state === 'failed'
                    ? t('llm.下载失败 {{p0}}', { p0: task.error ?? '' })
                    : t('llm.下载中 {{p0}}%', {
                        p0: task.totalBytes
                          ? Math.round((task.loadedBytes / task.totalBytes) * 100)
                          : 0,
                      }),
            })}
          </span>
          {isActiveDownload(task.state) ? (
            <Button size="small" shape="round" loading={cancelBusy} disabled={cancelBusy} onClick={() => { setCancelBusy(true); void localLlmApi.cancelDiscoverDownload(task.taskId).then(setTask).finally(() => setCancelBusy(false)); }}>
              {t('llm.取消下载')}
            </Button>
          ) : null}
        </HardwareLine>
      ) : null}

      {loading ? (
        <HintBox>
          <Spin size="small" /> {t('llm.正在搜索仓库并判断本机适配…')}
        </HintBox>
      ) : failed ? (
        <HintBox>{t('llm.搜索失败：主源与镜像暂时都无法访问，稍后重试。')}</HintBox>
      ) : models === null ? (
        <HintBox>{t('llm.输入关键词搜索 Hugging Face GGUF 模型；也可以试试 qwen2.5、smollm2、llama-3.2。')}</HintBox>
      ) : ordered.length === 0 ? (
        <HintBox>{t('llm.没有找到匹配的 GGUF 仓库。')}</HintBox>
      ) : (
        <CardGrid>
          {ordered.slice(0, 12).map((model) => {
            const tierBytes = tierGb * 1024 ** 3;
            const files = probeMap[model.id] ?? [];
            const rec = pickRecommendedFile(files, tierBytes);
            const badge = repoFitBadge(files, tierBytes, t);
            const quants = [...new Set(files.map((f) => f.quantization).filter(Boolean))].slice(0, 3).join(' / ');
            const isDone = rec ? downloadedOf(model.id, rec.name) : false;
            return (
              <RepoCard key={model.id}>
                <CardEyebrow>
                  {t('llm.GGUF · {{p0}} 个文件{{p1}}', {
                    p0: model.ggufFiles.length,
                    p1: quants ? ` · ${quants}` : '',
                  })}
                </CardEyebrow>
                <CardTitle>{model.id}</CardTitle>
                <div>
                  {badge ? (
                    <ChipPill $tone={badge.tone}>{badge.label}</ChipPill>
                  ) : (
                    <ChipPill>{t('llm.适配判断中')}</ChipPill>
                  )}
                </div>
                <KvGrid>
                  <dt>{t('llm.推荐权重')}</dt>
                  <dd>
                    {rec
                      ? `${rec.quantization ?? ''} · ${formatBytes(rec.sizeBytes)}`
                      : t('llm.查看详情挑选')}
                  </dd>
                  <dt>{t('llm.下载次数')}</dt>
                  <dd>{formatCount(model.downloads)}</dd>
                  <dt>{t('llm.点赞')}</dt>
                  <dd>
                    {formatCount(model.likes)} · {model.gated ? t('llm.需授权') : t('llm.公开')}
                  </dd>
                </KvGrid>
                <CardActions>
                  <Button size="small" onClick={() => setOpenId(openId === model.id ? null : model.id)}>
                    {openId === model.id ? t('llm.收起详情') : t('llm.详情和文件')}
                  </Button>
                  {isDone ? (
                    <Button type="primary" size="small" icon={<CheckCircleOutlined />}>
                      {t('llm.已下载')}
                    </Button>
                  ) : (
                    <Button
                      type="primary"
                      size="small"
                      icon={<DownloadOutlined />}
                      disabled={!rec || rec.downloaded || isActiveDownload(task?.state)}
                      loading={task?.repoId === model.id && rec ? task.fileName === rec.name && isActiveDownload(task.state) : false}
                      onClick={() => rec && void startDownload(model.id, rec)}
                    >
                      {rec?.downloaded || isDone ? t('llm.已在模型库') : t('llm.下载这个')}
                    </Button>
                  )}
                </CardActions>
                {openId === model.id ? (
                  <FileBox>
                    {files.length === 0 ? (
                      <FileLine>{t('llm.未读取到文件列表，或仓库暂无 GGUF')}</FileLine>
                    ) : (
                      files.slice(0, 8).map((f) => (
                        <FileLine key={f.name} title={fitLabel(f.fit, t)}>
                          <FileName>{f.name}</FileName>
                          <span>{f.sizeBytes ? formatBytes(f.sizeBytes) : '?'}</span>
                          <Button
                            size="small"
                            type="text"
                            icon={<DownloadOutlined />}
                            aria-label={t('llm.下载 {{p0}}', { p0: f.name })}
                            disabled={f.downloaded || isActiveDownload(task?.state)}
                            onClick={() => void startDownload(model.id, f)}
                          />
                        </FileLine>
                      ))
                    )}
                  </FileBox>
                ) : null}
              </RepoCard>
            );
          })}
        </CardGrid>
      )}
    </FindWrap>
  );
}
