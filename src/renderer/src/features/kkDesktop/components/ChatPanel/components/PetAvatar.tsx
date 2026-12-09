/**
 * PetAvatar — 宠物侧头像（有素材包头像用图片，否则用应用 logo 兜底）。
 */
import React from 'react';
import logoUrl from '../../../assets/logo.png';
import { PetAvatar as PetAvatarImg } from '../chatPanel.styles';

/** 组件入参 */
export interface PetAvatarProps {
  /** 头像地址（空=用应用 logo 兜底） */
  src?: string;
  /** 说明文本 */
  alt: string;
}

/** 宠物头像 */
export const PetAvatar: React.FC<PetAvatarProps> = ({ src, alt }) => (
  <PetAvatarImg
    src={src || logoUrl}
    alt={alt || '宠物头像'}
    loading="lazy"
    draggable={false}
  />
);
