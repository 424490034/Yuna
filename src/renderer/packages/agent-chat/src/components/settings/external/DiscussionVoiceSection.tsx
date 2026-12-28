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
} from '../../../vendor/shared/ide/discussionVoiceSettings';
import {
  DEFAULT_DISCUSSION_STT_SETTINGS,
  DEFAULT_DISCUSSION_TTS_SETTINGS,
  normalizeDiscussionVoiceSettings,
} from '../../../vendor/shared/ide/discussionVoiceSettings';
import { useI18n } from '../../../i18n';
import { SettingsOverlayDrawer } from '../SettingsOverlayShells';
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
  // info 在线配置抽屉是否打开（由「在线模型」入口触发）
  const [onlineOpen, setOnlineOpen] = useState(false);
  // info 抽屉挂载容器（上溯设置浮层根，避免弹层被裁剪）
  const [containerEl, setContainerEl] = useState<HTMLElement | null>(null);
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

  // info 每次渲染同步最新状态到 ref，供 debounce 回调读取
  latestRef.current = { stt, tts };

  /** 抽屉挂载容器回调：优先设置浮层根，测试环境回落当前节点 */
  const attachRoot = useCallback((node: HTMLElement | null) => {
    setContainerEl(node?.closest<HTMLElement>('.ref-settings-backdrop') ?? node);
  }, []);

  /** 立即写出当前域最新快照 */
  const persistNow = useCallback(() => {
    if (!shell) {
      return;
    }
    const latest = latestRef.current;
    const patch = kind === 'stt' ? { stt: latest.stt } : { tts: latest.tts };
    void shell
      .invoke('settings:set', { discussionVoice: patch })
      .catch(() => undefined);
  }, [shell, kind]);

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
      persistNow();
    }, PERSIST_DEBOUNCE_MS);
  }, [shell, persistNow]);

  // info 卸载时仍处于防抖窗口则立即补写，避免切换模式后马上关闭设置页丢失最后选择
  useEffect(
    () => () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
        persistNow();
      }
    },
    [persistNow],
  );

  /** stt 模式切换（切到在线时打开配置抽屉，切走时收起） */
  const handleSttMode = useCallback(
    (mode: DiscussionSttMode) => {
      setStt((prev) => {
        const next = { ...prev, mode };
        schedulePersist();
        return next;
      });
      setOnlineOpen(mode === 'online');
    },
    [schedulePersist],
  );

  /** tts 模式切换（切到在线时打开配置抽屉，切走时收起） */
  const handleTtsMode = useCallback(
    (mode: DiscussionTtsMode) => {
      setTts((prev) => {
        const next = { ...prev, mode };
        schedulePersist();
        return next;
      });
      setOnlineOpen(mode === 'online');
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

  /** 区块标题（同时用于抽屉标题） */
  const blockTitle =
    kind === 'stt'
      ? t('settings.externalCalls.discussionVoiceTitleStt')
      : t('settings.externalCalls.discussionVoiceTitleTts');

  /** 在线模式摘要（Base URL，空值以占位符呈现） */
  const onlineSummary = `${t('settings.externalCalls.discussionVoiceBaseUrl')}: ${
    (kind === 'stt' ? stt.baseUrl : tts.baseUrl) || '-'
  }`;

  /** 跳转本地模型管理页 */
  const openLocalModels = useCallback(() => {
    window.dispatchEvent(
      new CustomEvent('yuna-shell:openSettings', { detail: { nav: 'localModels' } }),
    );
  }, []);

  return (
    <section className="ref-discussion-voice-block" ref={attachRoot}>
      <h3 className="ref-discussion-voice-title">{blockTitle}</h3>
      <p className="ref-discussion-voice-desc">{t('settings.externalCalls.discussionVoiceHint')}</p>
      <div className="ref-discussion-voice-modes" role="radiogroup" aria-label={blockTitle}>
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
        <div className="ref-discussion-voice-actions">
          <span className="ref-discussion-voice-hint">{onlineSummary}</span>
          <button
            type="button"
            className="ref-discussion-voice-test-btn"
            onClick={() => setOnlineOpen(true)}
          >
            {t('common.edit')}
          </button>
        </div>
      ) : (
        <>
          <p className="ref-discussion-voice-hint">{idleHint}</p>
          {activeMode === 'local' ? (
            <div className="ref-discussion-voice-actions">
              <button
                type="button"
                className="ref-discussion-voice-test-btn"
                onClick={openLocalModels}
              >
                {t('settings.localModels.manageButton')}
              </button>
            </div>
          ) : null}
        </>
      )}
      {/* info 在线配置抽屉：沿用同一 onChange，保持即时落盘语义 */}
      <SettingsOverlayDrawer
        open={onlineOpen && activeMode === 'online'}
        title={`${blockTitle} · ${t('common.edit')}`}
        width={520}
        onClose={() => setOnlineOpen(false)}
        rootClassName="ref-discussion-voice-drawer"
        getContainer={containerEl ?? false}
      >
        <DiscussionVoiceOnlineForm
          kind={kind}
          stt={stt}
          tts={tts}
          onSttChange={handleSttChange}
          onTtsChange={handleTtsChange}
        />
      </SettingsOverlayDrawer>
    </section>
  );
}
