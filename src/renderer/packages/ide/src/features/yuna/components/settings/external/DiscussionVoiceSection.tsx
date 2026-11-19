/**
 * 「外部调用」设置页语音讨论「生效配置」区块。
 * 读写链：本组件 → yunaShell settings:get/set → /ide/settings/rpc → ide-yuna-settings discussionVoice 域。
 * stt：本地/在线；tts：系统/本地/在线；在线表单见 DiscussionVoiceOnlineForm。
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import type {
  DiscussionSttSettings,
  DiscussionSttMode,
  DiscussionTtsSettings,
  DiscussionTtsMode,
} from '../../../../../../../../../shared/ide/discussionVoiceSettings';
import {
  DEFAULT_DISCUSSION_STT_SETTINGS,
  DEFAULT_DISCUSSION_TTS_SETTINGS,
  normalizeDiscussionVoiceSettings,
} from '../../../../../../../../../shared/ide/discussionVoiceSettings';
import { useI18n } from '../../../i18n';
import { DiscussionVoiceOnlineForm } from './DiscussionVoiceOnlineForm';

/** settings:get 响应中与本区块相关的形状 */
type SettingsSnapshot = {
  discussionVoice?: unknown;
} & Record<string, unknown>;

/** 落盘防抖时长（ms） */
const PERSIST_DEBOUNCE_MS = 400;

/** 生效配置区块属性 */
interface Props {
  /** 配置种类（stt=语音识别 / tts=语音生成） */
  kind: 'stt' | 'tts';
  /** 渲染进程 shell（null 时仅本地编辑不落盘） */
  shell: NonNullable<Window['yunaShell']> | null;
}

/**
 * 「生效配置」区块
 */
export function DiscussionVoiceSection({ kind, shell }: Props) {
  const { t } = useI18n();
  // info 整域状态：stt/tts 双侧持有，先以默认值渲染，settings:get 回读后覆盖回显
  const [stt, setStt] = useState<DiscussionSttSettings>(DEFAULT_DISCUSSION_STT_SETTINGS);
  const [tts, setTts] = useState<DiscussionTtsSettings>(DEFAULT_DISCUSSION_TTS_SETTINGS);
  // info 落盘定时器句柄（卸载时清理）
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // info 落盘快照引用：debounce 触发时读取最新整域值
  const latestRef = useRef<{ stt: DiscussionSttSettings; tts: DiscussionTtsSettings }>({
    stt: DEFAULT_DISCUSSION_STT_SETTINGS,
    tts: DEFAULT_DISCUSSION_TTS_SETTINGS,
  });

  // info 挂载时经 settings:get 读取 discussionVoice 域并规范化回显
  useEffect(() => {
    let cancelled = false;
    if (!shell) {
      return undefined;
    }
    shell
      .invoke('settings:get')
      .then((snapshot) => {
        if (cancelled) {
          return;
        }
        const snap = snapshot as SettingsSnapshot | undefined;
        const normalized = normalizeDiscussionVoiceSettings(snap?.discussionVoice);
        setStt(normalized.stt);
        setTts(normalized.tts);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [shell]);

  // info 卸载时清理防抖定时器
  useEffect(
    () => () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    },
    [],
  );

  // info 每次渲染同步最新状态到 ref，供 debounce 回调读取
  latestRef.current = { stt, tts };

  /** 单域落盘（debounce 400ms；只写本区块 kind 域，settingsRpc 二级合并保留另一域，防 stt/tts 双区块交叉覆盖；shell 缺省时跳过） */
  const schedulePersist = useCallback(() => {
    if (!shell) {
      return;
    }
    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      const latest = latestRef.current;
      const patch = kind === 'stt' ? { stt: latest.stt } : { tts: latest.tts };
      void shell
        .invoke('settings:set', { discussionVoice: patch })
        .catch(() => undefined);
    }, PERSIST_DEBOUNCE_MS);
  }, [shell, kind]);

  /** stt 模式切换 */
  const handleSttMode = useCallback(
    (mode: DiscussionSttMode) => {
      setStt((prev) => {
        const next = { ...prev, mode };
        schedulePersist();
        return next;
      });
    },
    [schedulePersist],
  );

  /** tts 模式切换 */
  const handleTtsMode = useCallback(
    (mode: DiscussionTtsMode) => {
      setTts((prev) => {
        const next = { ...prev, mode };
        schedulePersist();
        return next;
      });
    },
    [schedulePersist],
  );

  /** stt 字段变更（含模式） */
  const handleSttChange = useCallback(
    (next: DiscussionSttSettings) => {
      setStt(next);
      schedulePersist();
    },
    [schedulePersist],
  );

  /** tts 字段变更（含模式） */
  const handleTtsChange = useCallback(
    (next: DiscussionTtsSettings) => {
      setTts(next);
      schedulePersist();
    },
    [schedulePersist],
  );

  /** 当前区块模式选项（stt 两档 / tts 三档） */
  const modeOptions =
    kind === 'stt'
      ? [
          { value: 'local' as const, label: t('settings.externalCalls.discussionVoiceModeLocal') },
          { value: 'online' as const, label: t('settings.externalCalls.discussionVoiceModeOnline') },
        ]
      : [
          { value: 'system' as const, label: t('settings.externalCalls.discussionVoiceModeSystem') },
          { value: 'local' as const, label: t('settings.externalCalls.discussionVoiceModeLocal') },
          { value: 'online' as const, label: t('settings.externalCalls.discussionVoiceModeOnline') },
        ];

  /** 当前生效模式 */
  const activeMode = kind === 'stt' ? stt.mode : tts.mode;

  /** 非在线模式说明文案 */
  const idleHint =
    kind === 'stt'
      ? t('settings.externalCalls.discussionVoiceLocalHintStt')
      : tts.mode === 'system'
        ? t('settings.externalCalls.discussionVoiceSystemHintTts')
        : t('settings.externalCalls.discussionVoiceLocalHintTts');

  return (
    <section className="ref-discussion-voice-block">
      <h3 className="ref-discussion-voice-title">
        {kind === 'stt'
          ? t('settings.externalCalls.discussionVoiceTitleStt')
          : t('settings.externalCalls.discussionVoiceTitleTts')}
      </h3>
      <p className="ref-discussion-voice-desc">{t('settings.externalCalls.discussionVoiceHint')}</p>
      <div className="ref-discussion-voice-modes" role="radiogroup" aria-label={t('settings.externalCalls.discussionVoiceTitleStt')}>
        {modeOptions.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={activeMode === option.value}
            className={`ref-discussion-voice-mode-btn ${activeMode === option.value ? 'is-selected' : ''}`}
            onClick={() => {
              if (kind === 'stt') {
                handleSttMode(option.value as DiscussionSttMode);
              } else {
                handleTtsMode(option.value as DiscussionTtsMode);
              }
            }}
          >
            {option.label}
          </button>
        ))}
      </div>
      {activeMode === 'online' ? (
        <DiscussionVoiceOnlineForm
          kind={kind}
          stt={stt}
          tts={tts}
          onSttChange={handleSttChange}
          onTtsChange={handleTtsChange}
        />
      ) : (
        <p className="ref-discussion-voice-hint">{idleHint}</p>
      )}
    </section>
  );
}
