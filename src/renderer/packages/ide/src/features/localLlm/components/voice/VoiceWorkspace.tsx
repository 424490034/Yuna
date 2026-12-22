/**
 * 语音页：语音输入 / 朗读设置、资源状态与下载、朗读测试。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, InputNumber, Select, Switch } from 'antd';
import styled from 'styled-components';
import {
  DEFAULT_VOICE_SETTINGS,
  encodeWav,
  WHISPER_MODELS,
  type VoiceSettings,
  type VoiceStatus,
} from '../../../../../../../../shared/localLlm/voice';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import { localLlmApi } from '../../apis/localLlmApi';

// 把浏览器录制的音频转成 16 kHz 单声道 WAV 的 base64
async function blobToWavBase64(blob: Blob): Promise<string> {
  const decoded = await new AudioContext().decodeAudioData(await blob.arrayBuffer());
  const rate = 16000;
  const ratio = decoded.sampleRate / rate;
  const length = Math.floor(decoded.length / ratio);
  const channel = decoded.getChannelData(0);
  const samples = new Float32Array(length);
  for (let i = 0; i < length; i += 1) samples[i] = channel[Math.floor(i * ratio)] ?? 0;
  const wav = encodeWav(samples, rate);
  let binary = '';
  for (let i = 0; i < wav.length; i += 1) binary += String.fromCharCode(wav[i]);
  return btoa(binary);
}

// 页面
const Wrap = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 24px;
`;

// 居中列
const Column = styled.div`
  max-width: 760px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
`;

// 标题
const Title = styled.h1`
  margin: 0;
  font-size: var(--void-font-size-lg);
  font-weight: var(--void-font-weight-semibold);
  color: ${theme.textPrimary};
`;

// 卡片
const Card = styled.section`
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-md);
  background: ${theme.panel};
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

// 字段
const Field = styled.label`
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 行
const Row = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
`;

// 提示
const Hint = styled.div`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
  line-height: 1.6;
`;

// 语音页
export function VoiceWorkspace(): ReactElement {
  // 设置
  const [settings, setSettings] = useState<VoiceSettings>(DEFAULT_VOICE_SETTINGS);
  // 状态
  const [status, setStatus] = useState<VoiceStatus | null>(null);
  // 朗读测试文本
  const [speakText, setSpeakText] = useState('');
  // 忙碌
  const [busy, setBusy] = useState(false);
  // 提示
  const [message, setMessage] = useState<string | null>(null);
  // 下载的语音模型
  const [whisperFile, setWhisperFile] = useState<string>(WHISPER_MODELS[0].file);
  // 播放中的音频
  const audioRef = useRef<HTMLAudioElement | null>(null);
  // 录音中
  const [recording, setRecording] = useState(false);
  // 开始录音请求中（麦克风授权等待）
  const [starting, setStarting] = useState(false);
  // 停止朗读请求中
  const [stoppingSpeak, setStoppingSpeak] = useState(false);
  // 识别请求中
  const [transcribing, setTranscribing] = useState(false);
  // 录音器
  const recorderRef = useRef<MediaRecorder | null>(null);
  // 录音数据块
  const chunksRef = useRef<Blob[]>([]);
  // 语音识别结果
  const [transcript, setTranscript] = useState('');

  // 读取状态
  const refresh = useCallback(async () => {
    try {
      setStatus(await localLlmApi.voiceStatus());
    } catch {
      setMessage('无法读取语音状态');
    }
  }, []);

  // 打开时读取
  useEffect(() => {
    void localLlmApi
      .voiceSettingsGet()
      .then(setSettings)
      .catch(() => undefined);
    void refresh();
  }, [refresh]);

  // 保存设置
  const save = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      setSettings(await localLlmApi.voiceSettingsSave(settings));
      setMessage('语音设置已保存');
      await refresh();
    } catch {
      setMessage('保存失败');
    } finally {
      setBusy(false);
    }
  }, [busy, refresh, settings]);

  // 下载资源
  const download = useCallback(
    async (what: Parameters<typeof localLlmApi.voiceGet>[0], label: string) => {
      if (busy) return;
      setBusy(true);
      setMessage(`正在下载 ${label}…`);
      try {
        const result = await localLlmApi.voiceGet(what);
        setMessage(result.ok ? `${label} 下载完成` : result.error);
        await refresh();
      } catch {
        setMessage(`${label} 下载失败`);
      } finally {
        setBusy(false);
      }
    },
    [busy, refresh],
  );

  // 朗读测试
  const speak = useCallback(async () => {
    if (busy || !speakText.trim()) return;
    setBusy(true);
    setMessage('正在生成语音…');
    try {
      const result = await localLlmApi.voiceSpeak(`test-${Date.now()}`, speakText);
      if (!result.ok) {
        setMessage(result.error);
        return;
      }
      setMessage(`已生成 ${result.parts.length} 段语音`);
      // 顺序播放各段
      const play = (index: number): void => {
        const part = result.parts[index];
        if (!part) return;
        const audio = new Audio(`data:audio/wav;base64,${part.wavBase64}`);
        audioRef.current = audio;
        audio.onended = () => play(index + 1);
        void audio.play().catch(() => undefined);
      };
      play(0);
    } catch {
      setMessage('朗读失败');
    } finally {
      setBusy(false);
    }
  }, [busy, speakText]);

  // 停止朗读
  const stopSpeaking = useCallback(async () => {
    if (stoppingSpeak) return;
    setStoppingSpeak(true);
    audioRef.current?.pause();
    audioRef.current = null;
    await localLlmApi.voiceStopSpeaking().catch(() => undefined);
    setStoppingSpeak(false);
  }, [stoppingSpeak]);

  // 开始录音
  const startRecording = useCallback(async () => {
    if (recording) return;
    if (starting) return;
    setStarting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        void (async () => {
          setTranscribing(true);
          setMessage('正在识别…');
          try {
            const wavBase64 = await blobToWavBase64(
              new Blob(chunksRef.current, { type: recorder.mimeType }),
            );
            const result = await localLlmApi.voiceTranscribe(wavBase64);
            if (result.ok) {
              setTranscript(result.text);
              setMessage('识别完成');
            } else {
              setMessage(result.error);
            }
          } catch {
            setMessage('语音识别失败');
          } finally {
            setTranscribing(false);
          }
        })();
      };
      recorder.start();
      setRecording(true);
      setTranscript('');
    } catch {
      setMessage('无法访问麦克风');
    } finally {
      setStarting(false);
    }
  }, [recording, starting]);

  // 停止录音并识别
  const stopRecording = useCallback(() => {
    recorderRef.current?.stop();
    setRecording(false);
  }, []);

  return (
    <Wrap>
      <Column>
        <Title>语音</Title>
        <Hint>语音转写（whisper.cpp）与朗读（llama-tts + OuteTTS）都在本机运行，需要先下载模型或指定已有的文件。</Hint>
        {message ? <Hint>{message}</Hint> : null}
        <Card>
          <strong>资源状态</strong>
          <Hint>whisper-server：{status?.whisperServer ?? '未安装'}</Hint>
          <Hint>语音识别模型：{status?.whisperModel ?? '未安装'}</Hint>
          <Hint>llama-tts：{status?.ttsTool ?? '未找到（需与 llama-server 同目录）'}</Hint>
          <Hint>TTS 模型：{status?.ttsModel ?? '未安装'}</Hint>
          <Hint>WavTokenizer：{status?.ttsVocoder ?? '未安装'}</Hint>
          <Row>
            <Button size="small" loading={busy} disabled={busy} onClick={() => void refresh()}>
              刷新状态
            </Button>
          </Row>
        </Card>
        <Card>
          <strong>下载</strong>
          <Row>
            <Button size="small" loading={busy} disabled={busy} onClick={() => void download({ kind: 'whisper-build', gpu: false }, 'whisper.cpp（CPU）')}>
              下载 whisper.cpp（CPU）
            </Button>
            <Button size="small" loading={busy} disabled={busy} onClick={() => void download({ kind: 'whisper-build', gpu: true }, 'whisper.cpp（CUDA）')}>
              下载 whisper.cpp（CUDA）
            </Button>
          </Row>
          <Row>
            <Select
              size="small"
              value={whisperFile}
              options={WHISPER_MODELS.map((model) => ({ value: model.file, label: model.label }))}
              onChange={(value: string) => setWhisperFile(value)}
            />
            <Button size="small" loading={busy} disabled={busy} onClick={() => void download({ kind: 'whisper-model', file: whisperFile }, '语音识别模型')}>
              下载语音识别模型
            </Button>
          </Row>
          <Row>
            <Button size="small" loading={busy} disabled={busy} onClick={() => void download({ kind: 'tts' }, '朗读模型')}>
              下载朗读模型（OuteTTS + WavTokenizer）
            </Button>
          </Row>
        </Card>
        <Card>
          <strong>语音设置</strong>
          <Field>
            <span>whisper-server 路径（留空 = 使用下载的那份）</span>
            <Input value={settings.whisperServer} onChange={(event) => setSettings((p) => ({ ...p, whisperServer: event.target.value }))} />
          </Field>
          <Field>
            <span>语音识别模型路径（.bin；留空 = 使用下载的那份）</span>
            <Input value={settings.whisperModel} onChange={(event) => setSettings((p) => ({ ...p, whisperModel: event.target.value }))} />
          </Field>
          <Field>
            <span>语言（auto 或 en / de / zh 等）</span>
            <Input value={settings.language} onChange={(event) => setSettings((p) => ({ ...p, language: event.target.value }))} />
          </Field>
          <Row>
            <span>让 whisper 使用 GPU</span>
            <Switch checked={settings.whisperGpu} onChange={(checked) => setSettings((p) => ({ ...p, whisperGpu: checked }))} />
          </Row>
          <Field>
            <span>TTS 模型路径（.gguf）</span>
            <Input value={settings.ttsModel} onChange={(event) => setSettings((p) => ({ ...p, ttsModel: event.target.value }))} />
          </Field>
          <Field>
            <span>WavTokenizer 路径（.gguf）</span>
            <Input value={settings.ttsVocoder} onChange={(event) => setSettings((p) => ({ ...p, ttsVocoder: event.target.value }))} />
          </Field>
          <Field>
            <span>朗读 GPU 层数（0 = CPU）</span>
            <InputNumber
              min={0}
              max={999}
              value={settings.ttsGpuLayers}
              onChange={(value) => setSettings((p) => ({ ...p, ttsGpuLayers: typeof value === 'number' ? value : p.ttsGpuLayers }))}
            />
          </Field>
          <Row>
            <span>新的回复完成后自动朗读</span>
            <Switch checked={settings.autoRead} onChange={(checked) => setSettings((p) => ({ ...p, autoRead: checked }))} />
          </Row>
          <Row>
            <Button type="primary" size="small" loading={busy} disabled={busy} onClick={() => void save()}>
              保存语音设置
            </Button>
          </Row>
        </Card>
        <Card>
          <strong>朗读测试</strong>
          <Input.TextArea rows={2} value={speakText} onChange={(event) => setSpeakText(event.target.value)} placeholder="输入要朗读的文本" />
          <Row>
            <Button size="small" type="primary" loading={busy} disabled={busy || !speakText.trim()} onClick={() => void speak()}>
              朗读
            </Button>
              <Button size="small" loading={stoppingSpeak} disabled={stoppingSpeak} onClick={() => void stopSpeaking()}>
              停止
            </Button>
          </Row>
        </Card>
        <Card>
          <strong>语音识别测试</strong>
          <Hint>用麦克风录一段话，松开后由 whisper-server 转写。</Hint>
          <Row>
            {recording ? (
              <Button size="small" danger disabled={transcribing} onClick={stopRecording}>
                停止并识别
              </Button>
            ) : (
              <Button size="small" type="primary" loading={starting} disabled={starting} onClick={() => void startRecording()}>
                开始录音
              </Button>
            )}
          </Row>
          {transcript ? (
            <>
              <Hint>识别结果：{transcript}</Hint>
              <Row>
                <Button size="small" onClick={() => setSpeakText(transcript)}>
                  填入朗读文本
                </Button>
              </Row>
            </>
          ) : null}
        </Card>
      </Column>
    </Wrap>
  );
}
