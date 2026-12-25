/**
 * 视觉理解工作台业务 hook：模型加载互斥、图片/视频媒体读取、多轮多模态问答。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LocalLlmSnapshot } from '../../../../../../../shared/localLlm/contracts';
import type { VisionInputImage } from '../../../../../../../shared/localLlm/vision';
import { isRemoteModelId } from '../../../../../../../shared/localLlm/remote';
import { localLlmApi } from '../apis/localLlmApi';
import { useLocalLlmT } from '../i18n/useLocalLlmT';

// 一条视觉对话记录
export interface VisionTurnItem {
  role: 'user' | 'assistant';
  text: string;
  thumbs?: string[];
}

// 视觉工作台 hook 入参
interface UseVisionWorkspaceInput {
  // 当前全量快照
  snapshot: LocalLlmSnapshot;
}

// 视觉工作台状态与操作
export function useVisionWorkspace({ snapshot }: UseVisionWorkspaceInput) {
  // 读取界面翻译函数
  const t = useLocalLlmT();
  // 本地可用视觉模型列表
  const visionModels = useMemo(
    () => snapshot.models.filter((m) => m.loadable && m.resources?.hasMmproj),
    [snapshot.models],
  );
  // 租卡远程模型列表（已连接隧道或已附着实例自动连隧道发现的远端模型）
  const [remoteModels, setRemoteModels] = useState<Array<{ id: string; label: string }>>([]);
  useEffect(() => {
    let alive = true;
    localLlmApi.adventureModels({ includeRemote: true })
      .then((items) => {
        if (!alive) return;
        setRemoteModels(
          items.filter((i) => isRemoteModelId(i.id)).map((i) => ({ id: i.id, label: i.name })),
        );
      })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [snapshot.models.length]);
  // 用户选择的模型 ID（空则用第一个可用视觉模型）
  const [chosenId, setChosenId] = useState('');
  const modelId = chosenId || visionModels[0]?.id || '';
  // 输入框文本
  const [prompt, setPrompt] = useState('');
  // 当前附加的参考图或视频帧（发送后保留供追问）
  const [images, setImages] = useState<VisionInputImage[]>([]);
  // 已选视频说明
  const [videoNote, setVideoNote] = useState<string | null>(null);
  // 对话历史
  const [turns, setTurns] = useState<VisionTurnItem[]>([]);
  // 抽帧数
  const [frameCount, setFrameCount] = useState(8);
  // 请求中标志
  const [sending, setSending] = useState(false);
  // 媒体读取中类型
  const [mediaBusy, setMediaBusy] = useState<'image' | 'video' | null>(null);
  // 模型加载中标志
  const [loadingModel, setLoadingModel] = useState(false);
  // 错误提示
  const [error, setError] = useState<string | null>(null);

  // 互斥引用防止闭包读取旧状态
  const busyRef = useRef(false);
  // 共享的模型加载 Promise（仅在同一 modelId 时复用，避免跨模型串用）
  const loadPromiseRef = useRef<{ modelId: string; promise: Promise<boolean> } | null>(null);

  // 目标模型是否已就绪
  const isReady = isRemoteModelId(modelId) || snapshot.instances.some(
    (i) => i.modelId === modelId && (i.state === 'ready' || i.state === 'idle' || i.state === 'busy'),
  );

  // 确保模型已加载到显卡：返回 true 才代表可推理
  const ensureLoaded = useCallback((targetId: string): Promise<boolean> => {
    // 租卡模型跑在远端实例，不经本地显卡加载直接视为就绪
    if (isRemoteModelId(targetId)) return Promise.resolve(true);
    if (loadPromiseRef.current?.modelId === targetId) return loadPromiseRef.current.promise;
    const task = (async (): Promise<boolean> => {
      setLoadingModel(true);
      setError(null);
      try {
        await localLlmApi.loadInstance({
          modelId: targetId,
          preset: { contextSize: 16384, gpuLayers: 999, useMmproj: true },
        });
        const deadline = Date.now() + 120_000;
        while (Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 2000));
          const s = await localLlmApi.readSnapshot();
          if (s.instances.some((i) => i.modelId === targetId && (i.state === 'ready' || i.state === 'idle'))) {
            return true;
          }
          // 若实例进入故障态立即报错返回，不再空等 120 秒
          if (s.instances.some((i) => i.modelId === targetId && i.state === 'faulted')) {
            setError(t('llm.模型加载失败（引擎报告故障），请检查显存或查看运行日志'));
            return false;
          }
        }
        setError(t('llm.模型加载超时，请检查显存占用后重试'));
        return false;
      } catch {
        setError(t('llm.模型加载失败，请查看运行日志确认模型与 mmproj 文件是否完整'));
        return false;
      } finally {
        setLoadingModel(false);
      }
    })();
    const entry: { modelId: string; promise: Promise<boolean> } = {
      modelId: targetId,
      promise: task.finally(() => {
        if (loadPromiseRef.current === entry) loadPromiseRef.current = null;
      }),
    };
    loadPromiseRef.current = entry;
    return entry.promise;
  }, [t]);

  // 手动点击加载模型按钮
  const handleLoadModel = useCallback(() => {
    if (!modelId || loadPromiseRef.current) return;
    void ensureLoaded(modelId);
  }, [ensureLoaded, modelId]);

  // 选择本地图片
  const pickImages = useCallback(async () => {
    if (mediaBusy) return;
    setMediaBusy('image');
    setError(null);
    try {
      const res = await localLlmApi.visionPickMedia({ kind: 'image' });
      if (!res.canceled) {
        if (res.images?.length) {
          setVideoNote(null);
          setImages((prev) => [...prev, ...(res.images ?? []).map((dataUrl) => ({ dataUrl }))].slice(0, 16));
        }
        if (res.message) setError(res.message);
      }
    } catch {
      setError(t('llm.读取图片失败，请确认文件未被占用且格式正确'));
    } finally {
      setMediaBusy(null);
    }
  }, [mediaBusy, t]);

  // 选择本地视频并抽帧
  const pickVideo = useCallback(async () => {
    if (mediaBusy) return;
    setMediaBusy('video');
    setError(null);
    try {
      const res = await localLlmApi.visionPickMedia({ kind: 'video' });
      if (res.canceled || !res.videoPath) return;
      setVideoNote(t('llm.正在抽取 {{p0}} 帧画面…', { p0: frameCount }));
      const out = await localLlmApi.visionExtractFrames({ videoPath: res.videoPath, frameCount });
      if (out.error || out.frames.length === 0) {
        throw new Error(out.error || t('llm.未抽取到视频画面帧'));
      }
      setImages(out.frames.map((f) => ({ dataUrl: f.dataUrl, label: f.timeLabel })));
      setVideoNote(t('llm.{{p0}} · 时长 {{p1}}s · 已抽 {{p2}} 帧', { p0: out.videoName, p1: out.durationSec, p2: out.frames.length }));
    } catch (e) {
      setVideoNote(null);
      setError(t('llm.视频抽帧失败：{{p0}}', { p0: e instanceof Error ? e.message : t('llm.请确认视频格式受支持') }));
    } finally {
      setMediaBusy(null);
    }
  }, [frameCount, mediaBusy, t]);

  // 粘贴图片入附件（过滤单张超过 10MB 的文件）
  const pasteImages = useCallback((files: File[]) => {
    const big = files.filter((f) => f.size > 10 * 1024 * 1024);
    const okFiles = files.filter((f) => f.size <= 10 * 1024 * 1024).slice(0, 16);
    if (big.length) {
      setError(t('llm.已跳过 {{p0}} 张超过 10MB 的大图，请压缩后再粘贴', { p0: big.length }));
    }
    for (const file of okFiles) {
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = typeof reader.result === 'string' ? reader.result : null;
        if (dataUrl && dataUrl.length <= 14_000_000) {
          setImages((prev) => [...prev, { dataUrl }].slice(0, 16));
        }
      };
      reader.readAsDataURL(file);
    }
  }, [t]);

  // 清除当前附加素材
  const clearImages = useCallback(() => {
    setImages([]);
    setVideoNote(null);
  }, []);

  // 发送视觉问答（支持带图追问与清附件后的文字追问历史）
  const send = useCallback(async () => {
    const text = prompt.trim();
    if (!text || sending || loadingModel || busyRef.current) return;
    if (!modelId) {
      setError(t('llm.请先在上方部署或选择本地视觉模型'));
      return;
    }
    if (images.length === 0 && turns.length === 0) {
      setError(t('llm.请先选择图片或视频抽帧后再提问'));
      return;
    }
    busyRef.current = true;
    setSending(true);
    setError(null);
    const thumbs = images.slice(0, 4).map((i) => i.dataUrl);
    try {
      if (!isReady) {
        const ok = await ensureLoaded(modelId);
        if (!ok) return;
      }
      const history = turns.slice(-8).map((t) => ({ role: t.role, text: t.text }));
      const result = await localLlmApi.visionChat({ modelId, prompt: text, images, maxTokens: 1024, history });
      if (!result.ok || !result.text) {
        setError(result.error || t('llm.视觉理解请求失败'));
        return;
      }
      setTurns((prev) => [...prev, { role: 'user', text, thumbs }, { role: 'assistant', text: result.text as string }]);
      setPrompt('');
      // 保留参考素材供继续追问（可在界面点击清除附件移除）
    } catch {
      setError(t('llm.视觉理解请求超时或网络中断，请稍后重试'));
    } finally {
      busyRef.current = false;
      setSending(false);
    }
  }, [ensureLoaded, images, isReady, loadingModel, modelId, prompt, sending, t, turns]);

  return {
    visionModels, modelId, setChosenId, prompt, setPrompt, images, videoNote, turns, frameCount, setFrameCount,
    sending, mediaBusy, loadingModel, error, isReady, ensureLoaded, handleLoadModel, pickImages, pickVideo,
    pasteImages, clearImages, send, remoteModels,
  };
}
