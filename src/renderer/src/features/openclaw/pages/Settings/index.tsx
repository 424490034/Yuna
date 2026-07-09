/**
 * Settings Page - Tab 切换架构
 * 基础配置 + 设备审批 + 命令行 + 图片生成 + 梦境系统
 */
import { useState } from 'react';
import { Tabs } from 'antd';
import { BasicSettings } from './components/BasicSettings';
import { DeviceApproval } from './components/DeviceApproval';
import { CommandTab } from './components/CommandTab';
import { ImageGenerationSettings } from './components/ImageGenerationSettings';
import DreamingSettings from './components/DreamingSettings/index';

/** 设置页面 Tab 配置 */
const SETTINGS_TABS = [
  {
    key: 'basic',
    label: '基础配置',
    children: <BasicSettings />,
  },
  {
    key: 'device-approval',
    label: '设备审批',
    children: <DeviceApproval />,
  },
  {
    key: 'command',
    label: '命令行',
    children: <CommandTab />,
  },
  {
    key: 'image-generation',
    label: '图片生成',
    children: <ImageGenerationSettings />,
  },
  {
    key: 'dreaming',
    label: '梦境系统',
    children: <DreamingSettings />,
  },
] as const;

/** Settings 页面主组件 */
export function Settings() {
  /** 当前激活的 Tab */
  const [activeTab, setActiveTab] = useState<string>('basic');

  return (
    <div className="flex flex-col -m-6 dark:bg-background h-full min-h-[600px] overflow-hidden">
      <div className="w-full mx-auto flex flex-col h-full p-6 pt-12 md:p-10 md:pt-16 overflow-x-hidden">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-start justify-between mb-12 shrink-0 gap-4">
          <div>
            <h1
              className="text-5xl md:text-6xl font-serif text-foreground mb-3 font-normal tracking-tight"
              style={{
                fontFamily: 'Georgia, Cambria, "Times New Roman", Times, serif',
              }}
            >
              设置
            </h1>
            <p className="text-[17px] text-foreground/70 font-medium">
              应用程序配置
            </p>
          </div>
        </div>

        {/* Tab 切换区域 */}
        <div className="flex-1 overflow-y-auto pr-2 pb-10 min-h-0 -mr-2">
          <Tabs
            activeKey={activeTab}
            onChange={setActiveTab}
            items={SETTINGS_TABS.map((tab) => ({
              key: tab.key,
              label: tab.label,
              children: tab.children,
            }))}
            size="middle"
            className="settings-tabs"
          />
        </div>
      </div>
    </div>
  );
}

export default Settings;
