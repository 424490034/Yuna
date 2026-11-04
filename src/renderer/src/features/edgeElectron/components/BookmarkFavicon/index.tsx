import React, { memo, useMemo } from 'react';
import styled from 'styled-components';
import { LinkOutlined } from '@ant-design/icons';
import { Color } from '../../../../styles/Color';
import { useFaviconCache } from '../../hooks/useFaviconCache';

// info 组件属性
interface BookmarkFaviconProps {
  // info 书签 URL(用于查询 favicon 缓存)
  pageUrl: string;
  // info 书签自带的原始 icon(作为兜底显示)
  fallbackIcon?: string;
  // info 显示尺寸(像素)
  size?: number;
  // info 是否自动触发抓取
  autoRefresh?: boolean;
  // info 提示用的 favicon URL(抓取失败时使用)
  hintFaviconUrl?: string;
  // info 额外样式类
  className?: string;
}

// info 图标容器
const FaviconImage = styled.img<{ $size: number }>`
  width: ${({ $size }) => $size}px;
  height: ${({ $size }) => $size}px;
  object-fit: contain;
  display: block;
`;

// info 占位图标(无 favicon 时显示)
const PlaceholderIcon = styled(LinkOutlined)<{ $size: number }>`
  font-size: ${({ $size }) => Math.max($size - 1, 10)}px;
  color: ${Color.EdgeWhiteAlpha55};
  display: flex;
  align-items: center;
  justify-content: center;
`;

// info 占位首字母(无 favicon 时显示)
const PlaceholderInitial = styled.span<{ $size: number }>`
  width: ${({ $size }) => $size}px;
  height: ${({ $size }) => $size}px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: ${({ $size }) => Math.max(Math.floor($size * 0.6), 10)}px;
  color: ${Color.White};
  background: ${Color.EdgeWhiteAlpha10};
  border-radius: ${({ $size }) => Math.floor($size / 4)}px;
  text-transform: uppercase;
  font-weight: 500;
`;

// info 书签 Favicon 组件(支持缓存优先 + WebSocket 自动更新)
export const BookmarkFavicon = memo<BookmarkFaviconProps>(
  ({
    pageUrl,
    fallbackIcon,
    size = 14,
    autoRefresh = true,
    hintFaviconUrl,
    className,
  }) => {
    // info 订阅 favicon 缓存
    const { dataUrl, loading } = useFaviconCache(pageUrl, {
      autoRefresh,
      hintFaviconUrl,
    });

    // info 最终显示的图标 URL(优先级:缓存 > 原始 icon)
    const displayIcon = useMemo(() => {
      if (dataUrl) {
        return dataUrl;
      }

      if (fallbackIcon) {
        return fallbackIcon;
      }

      return null;
    }, [dataUrl, fallbackIcon]);

    // info 占位首字母(基于域名)
    const placeholderInitial = useMemo(() => {
      try {
        const hostname = new URL(pageUrl).hostname;

        return hostname.charAt(0).toUpperCase();
      } catch {
        return '•';
      }
    }, [pageUrl]);

    // info 加载中且无任何图标时显示占位
    if (loading && !displayIcon) {
      return (
        <PlaceholderIcon $size={size} className={className} aria-hidden="true" />
      );
    }

    // info 有图标则渲染
    if (displayIcon) {
      return (
        <FaviconImage
          src={displayIcon}
          alt=""
          $size={size}
          className={className}
          loading="lazy"
          decoding="async"
        />
      );
    }

    // info 兜底:显示首字母占位
    return (
      <PlaceholderInitial $size={size} className={className} aria-hidden="true">
        {placeholderInitial}
      </PlaceholderInitial>
    );
  },
);

BookmarkFavicon.displayName = 'BookmarkFavicon';

