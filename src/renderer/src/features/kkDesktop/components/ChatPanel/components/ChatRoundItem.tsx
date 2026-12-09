/**
 * ChatRoundItem — 单轮对话（勾选卡片 + 问/答消息 + 时间行 + 朗读/动作）。
 */
import React from 'react';
import { resolvePetAssetUrl } from '../../WhalePet/utils/assetUrl';
import { resolveMemeImageUrl } from '../../WhalePet/hooks/packRegistry';
import type { ChatPanelRound, ChatPanelSpeaking } from '../types';
import { formatStamp } from '../utils/stamp';
import {
  ActionIcon,
  Bubble,
  BubbleImg,
  BubbleText,
  ImgButton,
  InlineIconButton,
  Msg,
  Pick,
  Round,
  RoundBody,
  TimeRow,
} from '../chatPanel.styles';
import { UserAvatar } from './UserAvatar';
import { PetAvatar } from './PetAvatar';
import { HistoryAttachmentImage } from './HistoryAttachmentImage';
import { useTooltip } from './Tooltip';

/** 组件入参 */
export interface ChatRoundItemProps {
  /** 本轮数据 */
  round: ChatPanelRound;
  /** 实例素材包根（助手配图按包取） */
  packRoot: string;
  /** 宠物头像地址（空=内置兜底） */
  avatarSrc?: string;
  /** 多选模式 */
  selecting: boolean;
  /** 是否已勾选 */
  selected: boolean;
  /** 勾选切换 */
  onToggleSelect: (ts: number) => void;
  /** 放大图片 */
  onOpenImage: (url: string) => void;
  /** 朗读该轮 */
  onSpeak: (ts: number, text: string) => void;
  /** 重演该轮动作 */
  onPlayAction: (name: string) => void;
  /** 正在朗读的轮 */
  speaking: ChatPanelSpeaking | null;
}

/** 单轮对话 */
export const ChatRoundItem: React.FC<ChatRoundItemProps> = ({
  round,
  packRoot,
  avatarSrc,
  selecting,
  selected,
  onToggleSelect,
  onOpenImage,
  onSpeak,
  onPlayAction,
  speaking,
}) => {
  /** 助手配图相对/绝对地址（面板里图排在文字之后） */
  const memeRelative = round.assistant?.meme
    ? resolveMemeImageUrl(packRoot, round.assistant.meme)
    : null;
  const memeUrl = memeRelative ? resolvePetAssetUrl(memeRelative) : '';
  /** 助手正文 */
  const assistantText = round.assistant?.text ?? '';
  /** 用户正文 */
  const userText = round.user?.text ?? '';
  /** 该轮朗读阶段 */
  const phase = speaking?.ts === round.ts ? speaking.phase : 'idle';
  /** 朗读按钮提示文案（随阶段变化） */
  const speakLabel =
    phase === 'failed'
      ? '播放失败，点击重试'
      : phase === 'loading'
        ? '正在生成语音…'
        : phase === 'playing'
          ? '正在播放'
          : '播放这句';
  /** 自绘悬浮提示（朗读 / 动作 / 图片） */
  const speakTip = useTooltip(speakLabel);
  const actionTip = useTooltip(round.assistant?.action ?? '');
  const imageTip = useTooltip('点开看大图');

  /** 多选模式下整轮可点：点勾选框/按钮/图片交给它们自己处理 */
  const handleRoundClick = selecting
    ? (event: React.MouseEvent<HTMLDivElement>) => {
        const target = event.target;
        if (target instanceof Element && target.closest('input,button,a,[role="button"]')) {
          return;
        }
        onToggleSelect(round.ts);
      }
    : undefined;

  return (
    <Round $selecting={selecting} $selected={selected} onClick={handleRoundClick}>
      {selecting ? (
        <Pick title="选中这一轮（问 + 答一起删）">
          <input
            type="checkbox"
            checked={selected}
            aria-label="选中这一轮"
            onChange={() => onToggleSelect(round.ts)}
          />
        </Pick>
      ) : null}
      <RoundBody>
        {round.user ? (
          <Msg $mine>
            <UserAvatar />
            <Bubble $mine>
              <BubbleText>{userText}</BubbleText>
              {round.user.attachmentId ? (
                <HistoryAttachmentImage
                  attachmentId={round.user.attachmentId}
                  alt="对话图片"
                  onOpen={onOpenImage}
                />
              ) : null}
            </Bubble>
          </Msg>
        ) : null}
        {round.assistant ? (
          <Msg $mine={false}>
            <PetAvatar src={avatarSrc} alt="" />
            <Bubble $mine={false}>
              <BubbleText>{assistantText}</BubbleText>
              {memeUrl ? (
                <ImgButton
                  type="button"
                  aria-label="点开看大图"
                  {...imageTip.handlers}
                  onClick={() => onOpenImage(memeUrl)}
                >
                  <BubbleImg src={memeUrl} alt="对话图片" loading="lazy" />
                </ImgButton>
              ) : null}
            </Bubble>
          </Msg>
        ) : null}
        {round.ts > 0 ? (
          <TimeRow $mine={!round.assistant}>
            {formatStamp(round.ts)}
            {round.assistant ? (
              <InlineIconButton
                type="button"
                aria-label={speakLabel}
                {...speakTip.handlers}
                $phase={phase}
                onClick={(event) => {
                  event.stopPropagation();
                  if (phase === 'idle' || phase === 'failed') {
                    onSpeak(round.ts, assistantText);
                  }
                }}
              >
                {phase === 'loading' ? null : phase === 'failed' ? '🔇' : '🔊'}
              </InlineIconButton>
            ) : null}
            {round.assistant?.action ? (
              <InlineIconButton
                type="button"
                aria-label={`播放动作：${round.assistant.action}`}
                {...actionTip.handlers}
                onClick={(event) => {
                  event.stopPropagation();
                  onPlayAction(round.assistant?.action ?? '');
                }}
              >
                <ActionIcon viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M4.5 2.5v11l9-5.5z" fill="currentColor" />
                </ActionIcon>
              </InlineIconButton>
            ) : null}
          </TimeRow>
        ) : null}
      </RoundBody>
      {speakTip.node}
      {actionTip.node}
      {imageTip.node}
    </Round>
  );
};
