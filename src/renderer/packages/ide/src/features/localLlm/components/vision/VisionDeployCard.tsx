/**
 * 视觉模型一键部署卡：解析主权重与 mmproj 投影，并行下载、重扫并自动加载。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, Select, message } from 'antd';
import { RocketOutlined } from '@ant-design/icons';
import { VISION_RECOMMENDED_REPOS, type VisionSource } from '../../../../../../../../shared/localLlm/vision';
import type { LocalLlmSnapshot } from '../../../../../../../../shared/localLlm/contracts';
import type { LocalLlmController } from '../../hooks/useLocalLlmController';
import { localLlmApi } from '../../apis/localLlmApi';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';
import { NoticeBar, MetaLine, PlinthCard, CardHead } from '../plinth/plinthPage.styles';
import { DeployRow } from './visionStyled';

// 视觉部署卡属性
interface VisionDeployCardProps {
  // 控制器
  controller: LocalLlmController;
  // 当前快照
  snapshot: LocalLlmSnapshot;
  // 部署并加载完成后回调选中该模型
  onDeployed: (modelId: string) => void;
}

// 视觉模型一键部署卡
export function VisionDeployCard({ controller, snapshot, onDeployed }: VisionDeployCardProps): ReactElement {
  // 读取界面翻译函数
  const t = useLocalLlmT();
  // 预置项键
  const [presetKey, setPresetKey] = useState(VISION_RECOMMENDED_REPOS[0].key);
  // 自定义仓库 ID（留空用预置）
  const [customRepo, setCustomRepo] = useState('');
  // 下载来源
  const [source, setSource] = useState<VisionSource>(VISION_RECOMMENDED_REPOS[0].source);
  // 部署中
  const [busy, setBusy] = useState(false);
  // 当前阶段文案
  const [stage, setStage] = useState<string | null>(null);
  // 错误提示
  const [error, setError] = useState<string | null>(null);
  // 互斥锁防重复点击
  const lockRef = useRef(false);
  // 组件是否仍挂载（切走页面后停止继续轮询与后续自动加载动作）
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  // 一键部署：解析文件对 → 并行下载 → 重扫 → 加载视觉模型
  const deploy = useCallback(async () => {
    if (lockRef.current) return;
    lockRef.current = true;
    setBusy(true);
    setError(null);
    const preset = VISION_RECOMMENDED_REPOS.find((p) => p.key === presetKey);
    const repoId = customRepo.trim() || preset?.repoId || '';
    const useSource: VisionSource = customRepo.trim() ? source : preset?.source ?? source;
    try {
      setStage(t('llm.正在解析仓库主权重与 mmproj 投影文件…'));
      const pair = await localLlmApi.visionResolveRepo({ repoId, source: useSource });
      if (!pair.mainFile || !pair.mmprojFile) {
        throw new Error(pair.message || t('llm.未找到完整的主权重或 mmproj 投影文件'));
      }

      // 尚未下载的文件并行启动下载（mmproj 与主权重同目录落盘便于自动配对）
      setStage(t('llm.正在下载模型与视觉投影（可在顶栏下载管理中查看或暂停）…'));
      const targets = [pair.mainFile, pair.mmprojFile].filter((f) => !f.downloaded);
      const tasks = await Promise.all(
        targets.map((f) =>
          localLlmApi.startDiscoverDownload({
            repoId,
            fileName: f.name,
            sha256: f.sha256,
            sizeBytes: f.sizeBytes,
            ...(useSource === 'modelscope' ? { source: 'modelscope' as const } : {}),
          }),
        ),
      );
      const beforeIds = new Set(snapshot.models.map((m) => m.id));
      const pendingIds = new Set(tasks.map((t) => t.taskId));
      const deadline = Date.now() + 20 * 60_000;
      while (mountedRef.current && pendingIds.size > 0 && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 2000));
        let loaded = 0;
        let total = 0;
        for (const tid of [...pendingIds]) {
          const st = await localLlmApi.getDiscoverDownloadStatus(tid);
          loaded += st.loadedBytes || 0;
          total += st.totalBytes || 0;
          if (st.state === 'done') pendingIds.delete(tid);
          if (st.state === 'failed' || st.state === 'cancelled') {
            throw new Error(t('llm.文件 {{p0}} 下载未完成：{{p1}}', { p0: st.fileName, p1: st.error ?? st.state }));
          }
        }
        if (total > 0) {
          setStage(t('llm.正在下载主模型与视觉投影（{{p0}}%）…', { p0: Math.round((loaded / total) * 100) }));
        }
      }
      if (!mountedRef.current) return;
      if (pendingIds.size > 0) throw new Error(t('llm.模型下载超时，请稍后重试'));

      setStage(t('llm.正在扫描模型库并配对视觉投影…'));
      await controller.scanModels();
      await new Promise((r) => setTimeout(r, 1500));
      const freshSnap = await localLlmApi.readSnapshot();
      const visionModels = freshSnap.models.filter((m) => m.loadable && m.resources?.hasMmproj);
      // 优先选本次新出现的视觉模型，其次匹配仓库名称
      const repoName = repoId.split('/').pop()?.replace(/-GGUF$/i, '').toLowerCase() ?? '';
      const target =
        visionModels.find((m) => !beforeIds.has(m.id) && (m.id.toLowerCase().includes('qwen') || m.id.toLowerCase().includes('smolvlm'))) ??
        visionModels.find((m) => m.id.toLowerCase().includes(repoName)) ??
        visionModels[0];
      if (!target) {
        throw new Error(t('llm.已下载文件但未识别到带 mmproj 的视觉模型，请检查模型目录'));
      }

      setStage(t('llm.正在加载视觉模型到显卡…'));
      await controller.loadInstance(target.id, { contextSize: 16384, gpuLayers: 999, useMmproj: true });
      const readyDeadline = Date.now() + 120_000;
      let ready = false;
      while (mountedRef.current && Date.now() < readyDeadline) {
        await new Promise((r) => setTimeout(r, 2000));
        const s = await localLlmApi.readSnapshot();
        if (s.instances.some((i) => i.modelId === target.id && (i.state === 'ready' || i.state === 'idle'))) {
          ready = true;
          break;
        }
      }
      if (!ready) throw new Error(t('llm.视觉模型加载超时，请检查显存与加载日志'));
      onDeployed(target.id);
      setStage(t('llm.部署完成：{{p0}} 已就绪，可以直接导入图片或视频提问。', { p0: target.displayName }));
      void message.success(t('llm.视觉模型部署并加载完成'));
    } catch (e) {
      const text = e instanceof Error ? e.message : t('llm.部署失败');
      setError(text);
      setStage(null);
    } finally {
      lockRef.current = false;
      setBusy(false);
    }
  }, [controller, customRepo, onDeployed, presetKey, snapshot.models, source, t]);

  const activePreset = VISION_RECOMMENDED_REPOS.find((p) => p.key === presetKey);
  return (
    <PlinthCard>
      <CardHead>
        <h2>{t('llm.部署本地视觉模型')}</h2>
      </CardHead>
      <MetaLine>{t('llm.自动下载主模型 GGUF 与配套 mmproj 视觉投影器并完成配对加载；选择预置仓库或直接填仓库 ID。')}</MetaLine>
      <DeployRow>
        <Select
          value={presetKey}
          options={VISION_RECOMMENDED_REPOS.map((p) => ({ value: p.key, label: t('llm.' + p.label) }))}
          onChange={(v: string) => {
            setPresetKey(v);
            setCustomRepo('');
            const p = VISION_RECOMMENDED_REPOS.find((x) => x.key === v);
            if (p) setSource(p.source);
          }}
          disabled={busy}
        />
        <Input
          value={customRepo}
          placeholder={t('llm.或输入仓库 ID，如 ggml-org/xxx-GGUF')}
          onChange={(e) => setCustomRepo(e.target.value)}
          disabled={busy}
        />
        <Select
          value={source}
          options={[
            { value: 'modelscope', label: t('llm.ModelScope 源') },
            { value: 'huggingface', label: t('llm.Hugging Face 源') },
          ]}
          onChange={(v: VisionSource) => setSource(v)}
          disabled={busy}
        />
        <Button type="primary" shape="round" icon={<RocketOutlined />} loading={busy} disabled={busy} onClick={() => void deploy()}>
          {busy ? t('llm.部署进行中…') : t('llm.一键部署视觉模型')}
        </Button>
      </DeployRow>
      {activePreset && !customRepo ? <MetaLine>{t('llm.' + activePreset.note)}</MetaLine> : null}
      {stage ? <NoticeBar>{stage}</NoticeBar> : null}
      {error ? <NoticeBar>{t('llm.部署失败：{{p0}}', { p0: error })}</NoticeBar> : null}
    </PlinthCard>
  );
}
