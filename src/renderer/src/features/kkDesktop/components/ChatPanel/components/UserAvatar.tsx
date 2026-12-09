/**
 * UserAvatar — 用户侧内联 Q 版小脸头像（用主题令牌着色，不额外取图）。
 */
import React from 'react';
import { AvatarSvg } from '../chatPanel.styles';

/** 用户头像 */
export const UserAvatar: React.FC = () => (
  <AvatarSvg viewBox="0 0 32 32" aria-hidden="true">
    <circle cx="16" cy="16" r="16" fill="var(--void-accent-soft)" />
    <circle cx="16" cy="17.5" r="9.5" fill="var(--void-bg-0)" />
    <path
      d="M6.8 15.5a9.2 9.2 0 0 1 18.4 0q-4.6-4.2-9.2-4.2t-9.2 4.2z"
      fill="var(--void-fg-2)"
      opacity="0.75"
    />
    <path
      d="M16 9.2q1.1-2.6 3.4-1.7"
      fill="none"
      stroke="var(--void-fg-2)"
      strokeWidth="1.3"
      strokeLinecap="round"
      opacity="0.75"
    />
    <ellipse cx="12.4" cy="17.6" rx="1.5" ry="2" fill="var(--void-fg-0)" />
    <ellipse cx="19.6" cy="17.6" rx="1.5" ry="2" fill="var(--void-fg-0)" />
    <circle cx="12.9" cy="16.8" r="0.5" fill="var(--void-bg-0)" />
    <circle cx="20.1" cy="16.8" r="0.5" fill="var(--void-bg-0)" />
    <ellipse cx="9.6" cy="21" rx="1.7" ry="1.1" fill="var(--void-status-error)" opacity="0.45" />
    <ellipse cx="22.4" cy="21" rx="1.7" ry="1.1" fill="var(--void-status-error)" opacity="0.45" />
    <path
      d="M14.6 21.6q1.4 1.5 2.8 0"
      fill="none"
      stroke="var(--void-fg-1)"
      strokeWidth="1"
      strokeLinecap="round"
    />
    <path
      d="M25.5 5.5v4M23.5 7.5h4"
      fill="none"
      stroke="var(--void-accent-cool)"
      strokeWidth="1.3"
      strokeLinecap="round"
      opacity="0.9"
    />
  </AvatarSvg>
);
