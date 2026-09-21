// info 壁纸 AI 快捷操作常量（与终端 terminalPrompts.ts 模式保持一致）

// info 快捷操作定义
export interface WallpaperQuickAction {
  // info 操作唯一标识
  key: string;
  // info 操作标签
  label: string;
  // info 操作描述
  description: string;
}

// info 快捷操作分组
export interface WallpaperQuickActionsGroup {
  // info 分组唯一标识
  key: string;
  // info 分组标签
  label: string;
  // info 分组操作列表
  children: WallpaperQuickAction[];
}

// info 壁纸 AI 快捷操作
export const WALLPAPER_QUICK_ACTIONS: WallpaperQuickActionsGroup = {
  key: 'wallpaper-quick-actions',
  label: '快捷操作',
  children: [
    {
      key: 'batch-add-folder',
      label: '📁 批量添加壁纸',
      description: '帮我添加这个文件夹里的所有视频作为壁纸',
    },
    {
      key: 'adjust-volume',
      label: '🔊 调整音量',
      description: '把当前壁纸音量调到 50%',
    },
    {
      key: 'performance-mode',
      label: '⚡ 性能模式',
      description: '开启性能模式',
    },
    {
      key: 'create-collection',
      label: '🗂️ 创建合辑',
      description: "创建一个叫'风景'的壁纸合辑",
    },
    {
      key: 'query-settings',
      label: '⚙️ 查询设置',
      description: '当前壁纸设置是什么？',
    },
    {
      key: 'next-wallpaper',
      label: '🔄 切换壁纸',
      description: '切换到下一个壁纸',
    },
  ],
};
