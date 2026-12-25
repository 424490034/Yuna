/**
 * 一键快速体验卡：自动选模型（必要时下载）→ 加载 → 真实测速 → 给出对话入口。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, message } from 'antd';
import { ThunderboltOutlined } from '@ant-design/icons';
import type { LocalLlmSnapshot } from '../../../../../../../../shared/localLlm/contracts';
import type { LocalLlmController } from '../../hooks/useLocalLlmController';
import { localLlmApi } from '../../apis/localLlmApi';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';
import { pickRecommendedFile } from '../discoverHelpers';
import { CardHint, PebbleCard, StepHead, StepTitle } from './studioStyled';
import { ChipPill } from '../../theme/plinthShell.styles';

// 体验阶段文案键（渲染时按当前语言翻译）
const STAGE_LABEL: Record<string, string> = {
  finding: 'llm.正在挑选适合本机的小模型…',
  downloading: 'llm.本地无可用模型，正在自动下载推荐小模型…',
  loading: 'llm.正在加载模型到显卡…',
  benching: 'llm.正在跑一次真实测速…',
};

// 一键体验结果（只存数据，文案渲染时翻译）
type QuickstartResult =
  | { kind: 'done'; speed: number | null; elapsedMs: number }
  | { kind: 'error' };

// 属性
interface QuickstartCardProps {
  // 控制器
  controller: LocalLlmController;
  // 完成后去对话
  onGoChat: () => void;
}

// 读取最新快照辅助
async function fetchSnapshot(): Promise<LocalLlmSnapshot> {
  return localLlmApi.readSnapshot();
}

// 轮询等待指定模型就绪
async function waitModelReady(modelId: string, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const snap = await fetchSnapshot().catch(() => null);
    if (snap?.instances.some((i) => i.modelId === modelId && (i.state === 'ready' || i.state === 'idle'))) {
      return true;
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  return false;
}

// 一键快速体验卡
export function QuickstartCard({ controller, onGoChat }: QuickstartCardProps): ReactElement {
  // 读取当前界面语言的翻译函数
  const t = useLocalLlmT();
  // 当前阶段
  const [stage, setStage] = useState<string>('idle');
  // 运行中互斥 ref
  const runningRef = useRef(false);
  // 组件挂载标记（切走页面后中止后续自动下载轮询、加载与测速动作）
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  // 结果数据
  const [result, setResult] = useState<QuickstartResult | null>(null);
  // 完成后目标模型名
  const [doneModel, setDoneModel] = useState<string | null>(null);

  // 执行一键跑通流程
  const run = useCallback(async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    setStage('finding');
    setResult(null);
    setDoneModel(null);
    try {
      const initial = await fetchSnapshot();
      // 1. 选目标模型：已有运行实例优先，其次最小可加载本地模型，没有则自动下载推荐小模型
      const runningInst = initial.instances.find((i) => i.state === 'ready' || i.state === 'idle');
      let targetModelId = runningInst?.modelId ?? null;

      if (!targetModelId) {
        const localCandidates = initial.models
          .filter((m) => m.loadable)
          .sort((a, b) => (a.sizeBytes ?? 0) - (b.sizeBytes ?? 0));
        if (localCandidates.length > 0) {
          targetModelId = localCandidates[0].id;
        } else {
          setStage('downloading');
          // 无本地模型时从 ModelScope（国内可达优先）挑一个小模型下载
          try {
            const list = await localLlmApi.modelscopeSearch({ query: 'SmolLM2-135M GGUF', limit: 5 });
            for (const repo of list.slice(0, 4)) {
              const files = await localLlmApi.modelscopeFiles(repo.id);
              const rec = pickRecommendedFile(files, 12 * 1024 ** 3) ?? files[0] ?? null;
              if (rec) {
                const task = await localLlmApi.startDiscoverDownload({
                  repoId: repo.id,
                  fileName: rec.name,
                  sha256: rec.sha256,
                  sizeBytes: rec.sizeBytes,
                  source: 'modelscope',
                });
                const deadline = Date.now() + 10 * 60_000;
                let finished = false;
                while (mountedRef.current && Date.now() < deadline) {
                  await new Promise((r) => setTimeout(r, 3000));
                  const st = await localLlmApi.getDiscoverDownloadStatus(task.taskId);
                  if (st.state === 'done') { finished = true; break; }
                  if (st.state === 'failed' || st.state === 'cancelled') break;
                }
                if (finished) break;
              }
            }
          } catch {
            // 下载源失败交给下方重扫与判断
          }
          if (!mountedRef.current) return;
          await controller.scanModels();
          const after = await fetchSnapshot();
          const afterLocal = after.models.filter((m) => m.loadable).sort((a, b) => (a.sizeBytes ?? 0) - (b.sizeBytes ?? 0));
          targetModelId = afterLocal[0]?.id ?? null;
          if (!targetModelId) {
            throw new Error('no_model_after_download');
          }
        }
      }

      // 2. 加载到就绪
      if (!mountedRef.current) return;
      setStage('loading');
      const afterLoad = await fetchSnapshot();
      const alreadyReady = afterLoad.instances.some((i) => i.modelId === targetModelId && (i.state === 'ready' || i.state === 'idle'));
      if (!alreadyReady) {
        await controller.loadInstance(targetModelId, { contextSize: 4096, gpuLayers: 999 });
      }
      const okReady = await waitModelReady(targetModelId, 120_000);
      if (!okReady) {
        throw new Error('model_not_ready');
      }

      // 3. 真实测速
      if (!mountedRef.current) return;
      setStage('benching');
      const bench = await localLlmApi.benchmarkModel({ modelId: targetModelId, maxTokens: 32, runs: 1 });
      const modelName = afterLoad.models.find((m) => m.id === targetModelId)?.displayName ?? targetModelId;
      setDoneModel(modelName);
      setResult({
        kind: 'done',
        speed: bench.medianTokensPerSecond ?? null,
        elapsedMs: bench.medianElapsedMs,
      });
      setStage('done');
      void message.success(t('llm.一键跑通完成，可以直接对话了'));
    } catch {
      if (mountedRef.current) {
        setResult({ kind: 'error' });
        setStage('error');
      }
    } finally {
      runningRef.current = false;
    }
  }, [controller, t]);

  const running = stage === 'finding' || stage === 'downloading' || stage === 'loading' || stage === 'benching';

  return (
    <PebbleCard>
      <StepHead>
        <StepTitle>{t('llm.一键快速跑通')}</StepTitle>
      </StepHead>
      <CardHint>{t('llm.自动完成选模型（必要时下载）→ 显卡加载 → 真实测速，跑通即可对话。')}</CardHint>
      <div>
        <Button type="primary" shape="round" icon={<ThunderboltOutlined />} loading={running} disabled={running} onClick={() => void run()}>
          {running ? t('llm.跑通中…') : t('llm.一键跑通')}
        </Button>
      </div>
      {running ? (
        <ChipPill $tone="accent">{STAGE_LABEL[stage] ? t(STAGE_LABEL[stage]) : ''}</ChipPill>
      ) : null}
      {result ? (
        <CardHint>
          {result.kind === 'done'
            ? t('llm.已就绪！实测速度 {{p0}} token/s（中位耗时 {{p1}} ms）', {
                p0: result.speed ?? '—',
                p1: result.elapsedMs,
              })
            : t('llm.自动流程未完成（可能是下载源或显存受限），可手动去模型库或找模型操作。')}
        </CardHint>
      ) : null}
      {stage === 'done' && doneModel ? (
        <div>
          <Button shape="round" onClick={onGoChat}>
            {t('llm.去和 {{p0}} 对话', { p0: doneModel })}
          </Button>
        </div>
      ) : null}
    </PebbleCard>
  );
}
