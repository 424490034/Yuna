/**
 * 左侧导航栏：品牌徽标 + 功能入口 + 底部固定组。
 */
import type { ReactElement } from 'react';
import {
  ApiOutlined,
  BookOutlined,
  BugOutlined,
  CloudServerOutlined,
  CodeOutlined,
  CompassOutlined,
  DatabaseOutlined,
  ExperimentOutlined,
  FileSearchOutlined,
  HomeOutlined,
  HddOutlined,
  LineChartOutlined,
  SoundOutlined,
  SettingOutlined,
  DashboardOutlined,
  EyeOutlined,
} from '@ant-design/icons';
import localLlmLogo from '../../../../assets/local-llm.png';
import {
  Emblem,
  Rail,
  RailBrand,
  RailFoot,
  RailItem,
} from '../../theme/plinthShell.styles';

// 导航模式
export type RailMode =
  | 'studio'
  | 'library'
  | 'vision'
  | 'monitor'
  | 'writing'
  | 'adventure'
  | 'coding'
  | 're'
  | 'dataset'
  | 'wbench'
  | 'rag'
  | 'voice'
  | 'developer'
  | 'openrouter'
  | 'vast'
  | 'settings';

// 导航项定义
interface RailEntry {
  // 模式标识
  id: RailMode;
  // 图标
  icon: ReactElement;
  // 短标签
  label: string;
  // 是否固定在底部
  foot?: boolean;
}

// 导航清单
const ENTRIES: RailEntry[] = [
  { id: 'studio', icon: <HomeOutlined />, label: '工作台' },
  { id: 'library', icon: <HddOutlined />, label: '模型库' },
  { id: 'vision', icon: <EyeOutlined />, label: '视觉理解' },
  { id: 'monitor', icon: <DashboardOutlined />, label: '监控' },
  { id: 'writing', icon: <BookOutlined />, label: '写作' },
  { id: 'adventure', icon: <CompassOutlined />, label: '冒险' },
  { id: 'coding', icon: <CodeOutlined />, label: '编码' },
  { id: 're', icon: <BugOutlined />, label: '逆向' },
  { id: 'dataset', icon: <FileSearchOutlined />, label: '数据集' },
  { id: 'wbench', icon: <ExperimentOutlined />, label: '基准' },
  { id: 'rag', icon: <DatabaseOutlined />, label: '文档' },
  { id: 'voice', icon: <SoundOutlined />, label: '语音' },
  { id: 'developer', icon: <ApiOutlined />, label: '开发者', foot: true },
  { id: 'openrouter', icon: <LineChartOutlined />, label: '云端', foot: true },
  { id: 'vast', icon: <CloudServerOutlined />, label: '租卡', foot: true },
  { id: 'settings', icon: <SettingOutlined />, label: '设置', foot: true },
];

// 导航栏属性
interface RailNavProps {
  // 当前模式
  mode: RailMode;
  // 切换模式
  onMode: (mode: RailMode) => void;
}

// 左侧导航栏
export function RailNav({ mode, onMode }: RailNavProps): ReactElement {
  const head = ENTRIES.filter((entry) => !entry.foot);
  const foot = ENTRIES.filter((entry) => entry.foot);
  return (
    <Rail aria-label="本地模型功能导航">
      <RailBrand>
        <Emblem>
          <img src={localLlmLogo} alt="" width={34} height={34} draggable={false} />
        </Emblem>
      </RailBrand>
      {head.map((entry) => (
        <RailItem
          key={entry.id}
          type="button"
          $active={mode === entry.id}
          title={entry.label}
          aria-current={mode === entry.id ? 'page' : undefined}
          onClick={() => onMode(entry.id)}
        >
          {entry.icon}
          <span>{entry.label}</span>
        </RailItem>
      ))}
      <RailFoot>
        {foot.map((entry) => (
          <RailItem
            key={entry.id}
            type="button"
            $active={mode === entry.id}
            title={entry.label}
            aria-current={mode === entry.id ? 'page' : undefined}
            onClick={() => onMode(entry.id)}
          >
            {entry.icon}
            <span>{entry.label}</span>
          </RailItem>
        ))}
      </RailFoot>
    </Rail>
  );
}
