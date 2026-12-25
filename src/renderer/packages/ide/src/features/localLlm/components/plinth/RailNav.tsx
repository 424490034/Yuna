/**
 * 左侧导航栏：品牌徽标 + 常用功能入口 + 底部「更多」收纳面板与固定组。
 */
import { useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import {
  ApiOutlined,
  AppstoreOutlined,
  BookOutlined,
  BugOutlined,
  CloudServerOutlined,
  CodeOutlined,
  CompassOutlined,
  DatabaseOutlined,
  ExperimentOutlined,
  EyeOutlined,
  FileSearchOutlined,
  HomeOutlined,
  HddOutlined,
  LineChartOutlined,
  SettingOutlined,
  DashboardOutlined,
} from '@ant-design/icons';
import styled from 'styled-components';
import localLlmLogo from '../../../../assets/local-llm.png';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import {
  Emblem,
  Rail,
  RailBrand,
  RailFoot,
  RailItem,
} from '../../theme/plinthShell.styles';
import { WindowActionsMenu } from './WindowActionsMenu';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';

// 导航模式
export type RailMode =
  | 'studio' | 'library' | 'vision' | 'monitor' | 'writing' | 'adventure' | 'coding'
  | 're' | 'dataset' | 'wbench' | 'rag' | 'voice' | 'developer' | 'openrouter' | 'vast' | 'settings';

// 导航项定义
interface RailEntry {
  id: RailMode;
  icon: ReactElement;
  // 导航文案的翻译键
  labelKey: string;
  // 固定在底部区域
  foot?: boolean;
  // 收纳进「更多」面板
  more?: boolean;
}

// 主栏 7 项 + 更多收纳 5 项 + 底部固定 4 项
const ENTRIES: RailEntry[] = [
  { id: 'studio', icon: <HomeOutlined />, labelKey: 'llm.工作台' },
  { id: 'library', icon: <HddOutlined />, labelKey: 'llm.模型库' },
  { id: 'vision', icon: <EyeOutlined />, labelKey: 'llm.视觉理解' },
  { id: 'coding', icon: <CodeOutlined />, labelKey: 'llm.编码' },
  { id: 'writing', icon: <BookOutlined />, labelKey: 'llm.写作' },
  { id: 'adventure', icon: <CompassOutlined />, labelKey: 'llm.冒险' },
  { id: 'monitor', icon: <DashboardOutlined />, labelKey: 'llm.监控' },
  { id: 're', icon: <BugOutlined />, labelKey: 'llm.逆向', more: true },
  { id: 'dataset', icon: <FileSearchOutlined />, labelKey: 'llm.数据集', more: true },
  { id: 'wbench', icon: <ExperimentOutlined />, labelKey: 'llm.基准', more: true },
  { id: 'rag', icon: <DatabaseOutlined />, labelKey: 'llm.文档', more: true },
  { id: 'developer', icon: <ApiOutlined />, labelKey: 'llm.开发者', foot: true },
  { id: 'openrouter', icon: <LineChartOutlined />, labelKey: 'llm.云端', foot: true },
  { id: 'vast', icon: <CloudServerOutlined />, labelKey: 'llm.租卡', foot: true },
  { id: 'settings', icon: <SettingOutlined />, labelKey: 'llm.设置', foot: true },
];

// 「更多」弹出面板（固定定位避免被 Rail 滚动容器裁剪）
const MorePanel = styled.div<{ $left: number; $top: number }>`
  position: fixed;
  left: ${({ $left }) => $left}px;
  top: ${({ $top }) => $top}px;
  z-index: 9000;
  min-width: 148px;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  border-radius: 18px;
  background: ${theme.background};
  border: 1px solid ${theme.border};
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.28);
`;

// 面板内条目按钮
const MoreMenuItem = styled.button<{ $active: boolean }>`
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 9px 12px;
  border: 1px solid ${({ $active }) => ($active ? theme.accent : 'transparent')};
  border-radius: 12px;
  background: ${({ $active }) => ($active ? theme.selected : 'transparent')};
  color: ${theme.textPrimary};
  font-size: 13px;
  cursor: pointer;

  &:hover {
    background: ${theme.overlay};
  }
`;

// 导航栏属性
interface RailNavProps {
  mode: RailMode;
  onMode: (mode: RailMode) => void;
}

// 左侧导航栏
export function RailNav({ mode, onMode }: RailNavProps): ReactElement {
  // 界面文案翻译函数
  const t = useLocalLlmT();
  // 「更多」面板开关
  const [moreOpen, setMoreOpen] = useState(false);
  // 面板弹出位置
  const [pos, setPos] = useState({ left: 90, top: 400 });
  // 更多按钮引用（用于计算位置与判断外部点击）
  const moreBtnRef = useRef<HTMLButtonElement | null>(null);
  // 面板容器引用
  const panelRef = useRef<HTMLDivElement | null>(null);

  // 监听点击外部关闭「更多」面板
  useEffect(() => {
    if (!moreOpen) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (moreBtnRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setMoreOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [moreOpen]);

  const head = ENTRIES.filter((e) => !e.foot && !e.more);
  const moreItems = ENTRIES.filter((e) => e.more);
  const foot = ENTRIES.filter((e) => e.foot);
  const moreActive = moreItems.some((e) => e.id === mode);

  // 切换「更多」面板并在打开时按按钮位置计算坐标
  const toggleMore = (): void => {
    if (!moreOpen && moreBtnRef.current) {
      const rect = moreBtnRef.current.getBoundingClientRect();
      setPos({
        left: Math.round(rect.right + 10),
        top: Math.max(80, Math.min(Math.round(rect.top - 210), window.innerHeight - 330)),
      });
    }
    setMoreOpen((prev) => !prev);
  };

  const renderItem = (entry: RailEntry): ReactElement => (
    <RailItem
      key={entry.id}
      type="button"
      $active={mode === entry.id}
      title={t(entry.labelKey)}
      aria-current={mode === entry.id ? 'page' : undefined}
      onClick={() => onMode(entry.id)}
    >
      {entry.icon}
      <span>{t(entry.labelKey)}</span>
    </RailItem>
  );

  return (
    <Rail aria-label={t('llm.本地模型功能导航')}>
      <RailBrand data-local-llm-drag-region>
        <Emblem>
          <img src={localLlmLogo} alt="" width={34} height={34} draggable={false} />
        </Emblem>
      </RailBrand>
      {head.map(renderItem)}
      <RailFoot>
        <RailItem
          ref={moreBtnRef}
          type="button"
          $active={moreActive || moreOpen}
          title={t('llm.更多功能')}
          aria-expanded={moreOpen}
          onClick={toggleMore}
        >
          <AppstoreOutlined />
          <span>{t('llm.更多')}</span>
        </RailItem>
        {foot.map(renderItem)}
        <WindowActionsMenu />
      </RailFoot>
      {moreOpen ? (
        <MorePanel ref={panelRef} $left={pos.left} $top={pos.top} role="menu" aria-label={t('llm.更多功能菜单')}>
          {moreItems.map((entry) => (
            <MoreMenuItem
              key={entry.id}
              type="button"
              $active={mode === entry.id}
              onClick={() => {
                onMode(entry.id);
                setMoreOpen(false);
              }}
            >
              {entry.icon}
              <span>{t(entry.labelKey)}</span>
            </MoreMenuItem>
          ))}
        </MorePanel>
      ) : null}
    </Rail>
  );
}
