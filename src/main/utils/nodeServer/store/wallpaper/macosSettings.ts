import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';
import {
  MacOSWallpaperSettingsModel,
  MacOSQuickDockModel,
  GLOBAL_WALLPAPER_ID,
} from '../../types/wallpaper/macosSettings';

class MacOSWallpaperStoreClass extends ListModel {
  modelSettingsKey = StoreStorageKey.MacOSWallpaperSettingsStore;
  modelDockKey = StoreStorageKey.MacOSQuickDockStore;

  constructor() {
    super();
    this.registerSqlCreate(async () => {
      await this.init();
    });
  }

  // info 初始化数据库表
  async init() {
    // info macOS壁纸设置表
    await this.create({
      name: this.modelSettingsKey,
      callback: (table) => {
        table.increments('id').primary();
        // info 显示器ID 唯一约束
        table.string('wallpaperId').notNullable().unique();
        // info 图标大小
        table.string('iconSize').defaultTo('medium');
        // info 显示桌面图标
        table.integer('showDesktopIcons').defaultTo(1);
        // info 性能监控开关
        table.integer('performanceMonitorEnabled').defaultTo(0);
        // info 主题
        table.string('theme').defaultTo('light');
        // info 亮度
        table.integer('brightness').defaultTo(100);
        // info 壁纸纯享模式
        table.integer('pureWallpaperMode').defaultTo(0);
        // info 音频可视化开关
        table.integer('audioVisualizationEnabled').defaultTo(0);
        // info 音频可视化样式
        table.string('audioVisualizationVariant').defaultTo('2d-2');
        // info 音频来源
        table
          .string('audioVisualizationAudioSource')
          .defaultTo('system-audio-and-microphone');
        // info 精灵球开关
        table.integer('kkOrbEnabled').defaultTo(0);
        // info 精灵球固定位置开关
        table.integer('kkOrbFixedPositionEnabled').defaultTo(0);
        // info 精灵球位置X
        table.integer('kkOrbPositionX').defaultTo(200);
        // info 精灵球位置Y
        table.integer('kkOrbPositionY').defaultTo(500);
        // info 精灵球语音开关
        table.integer('kkOrbVoiceEnabled').defaultTo(1);
        // info 精灵球语音引擎
        table.string('kkOrbVoiceEngine').defaultTo('edge');
        // info 快捷应用窗口同步开关 默认开启
        table.integer('quickDockSyncEnabled').defaultTo(1);
        // info Dock停靠位置
        table.string('dockPosition').defaultTo('bottom');
        // info 菜单栏位置
        table.string('menuBarPosition').defaultTo('top');
        // info 创建时间
        table.integer('createTime').nullable();
        // info 更新时间
        table.integer('updateTime').nullable();
      },
      columns: [
        {
          name: this.modelSettingsKey,
          columnName: 'dockPosition',
          type: 'varchar',
          nullable: true,
          definition: (table) => {
            table.string('dockPosition').defaultTo('bottom');
          },
        },
        {
          name: this.modelSettingsKey,
          columnName: 'menuBarPosition',
          type: 'varchar',
          nullable: true,
          definition: (table) => {
            table.string('menuBarPosition').defaultTo('top');
          },
        },
      ],
    });

    // info macOS快捷方式表
    await this.create({
      name: this.modelDockKey,
      callback: (table) => {
        table.increments('id').primary();
        // info 显示器ID __GLOBAL__表示全局同步数据
        table
          .string('wallpaperId')
          .notNullable()
          .defaultTo(GLOBAL_WALLPAPER_ID);
        // info 快捷方式路径
        table.string('lnkPath').notNullable();
        // info 应用名称
        table.string('name').notNullable();
        // info 图标路径
        table.string('iconPath').notNullable();
        // info 排序
        table.integer('sortOrder').notNullable();
        // info 创建时间
        table.integer('createTime').nullable();
        // info 更新时间
        table.integer('updateTime').nullable();
        // info 索引
        table.index(['wallpaperId'], 'idx_quick_dock_wallpaper_id');
        table.index(
          ['wallpaperId', 'sortOrder'],
          'idx_quick_dock_wallpaper_sort',
        );
      },
    });
  }

  // info 查询配置 不存在则创建默认
  async queryOrCreate(
    wallpaperId: string,
  ): Promise<MacOSWallpaperSettingsModel> {
    const existing = await this.querySql<MacOSWallpaperSettingsModel>({
      name: this.modelSettingsKey as StoreStorageKey,
      where: ['wallpaperId', wallpaperId],
      page: 1,
      pageSize: 1,
    });

    if (existing.list.length > 0) {
      return existing.list[0];
    }

    // info 不存在则创建默认配置
    const now = +new Date();
    try {
      await this.insertSql<Omit<MacOSWallpaperSettingsModel, 'id'>>({
        name: this.modelSettingsKey,
        data: {
          wallpaperId,
          iconSize: 'medium',
          showDesktopIcons: 1,
          performanceMonitorEnabled: 0,
          theme: 'light',
          brightness: 100,
          pureWallpaperMode: 0,
          audioVisualizationEnabled: 0,
          audioVisualizationVariant: '2d-2',
          audioVisualizationAudioSource: 'system-audio-and-microphone',
          kkOrbEnabled: 0,
          kkOrbFixedPositionEnabled: 0,
          kkOrbPositionX: 200,
          kkOrbPositionY: 500,
          kkOrbVoiceEnabled: 1,
          kkOrbVoiceEngine: 'edge',
          quickDockSyncEnabled: 1,
          dockPosition: 'bottom',
          menuBarPosition: 'top',
          createTime: now,
          updateTime: now,
        },
      });
    } catch {
      // info 并发插入冲突 重新查询
    }

    const result = await this.querySql<MacOSWallpaperSettingsModel>({
      name: this.modelSettingsKey as StoreStorageKey,
      where: ['wallpaperId', wallpaperId],
      page: 1,
      pageSize: 1,
    });

    return result.list[0];
  }

  // info 批量更新所有窗口的快捷应用同步开关
  async updateSyncForAllWallpapers(syncEnabled: boolean): Promise<void> {
    const allSettings = await this.querySql<MacOSWallpaperSettingsModel>({
      name: this.modelSettingsKey as StoreStorageKey,
      page: 1,
      pageSize: 10000,
    });

    const now = +new Date();
    for (const setting of allSettings.list) {
      await this.updateSql<Partial<Omit<MacOSWallpaperSettingsModel, 'id'>>>({
        name: this.modelSettingsKey,
        data: {
          quickDockSyncEnabled: syncEnabled ? 1 : 0,
          updateTime: now,
        },
        id: setting.id,
      });
    }
  }

  // info 更新配置
  async updateSettings(
    wallpaperId: string,
    data: Partial<
      Omit<MacOSWallpaperSettingsModel, 'id' | 'wallpaperId' | 'createTime'>
    >,
  ): Promise<MacOSWallpaperSettingsModel> {
    const existing = await this.queryOrCreate(wallpaperId);

    await this.updateSql<Partial<Omit<MacOSWallpaperSettingsModel, 'id'>>>({
      name: this.modelSettingsKey,
      data: {
        ...data,
        updateTime: +new Date(),
      },
      id: existing.id,
    });

    return this.queryOrCreate(wallpaperId);
  }

  // info 重置配置
  async resetSettings(
    wallpaperId: string,
  ): Promise<MacOSWallpaperSettingsModel> {
    const existing = await this.querySql<MacOSWallpaperSettingsModel>({
      name: this.modelSettingsKey as StoreStorageKey,
      where: ['wallpaperId', wallpaperId],
      page: 1,
      pageSize: 1,
    });

    if (existing.list.length > 0) {
      await this.deleteSql({
        name: this.modelSettingsKey,
        id: existing.list[0].id,
      });
    }

    return this.queryOrCreate(wallpaperId);
  }

  // info 查询快捷方式
  async queryQuickDock(
    wallpaperId: string,
    syncEnabled: boolean,
  ): Promise<MacOSQuickDockModel[]> {
    // info 同步模式使用全局数据 独立模式使用当前窗口数据
    const targetWallpaperId = syncEnabled ? GLOBAL_WALLPAPER_ID : wallpaperId;

    const result = await this.querySql<MacOSQuickDockModel>({
      name: this.modelDockKey as StoreStorageKey,
      where: ['wallpaperId', targetWallpaperId],
      page: 1,
      pageSize: 1000,
    });

    return result.list.sort((a, b) => a.sortOrder - b.sortOrder);
  }

  // info 添加快捷方式
  async addQuickDock(
    wallpaperId: string,
    lnkPath: string,
    name: string,
    iconPath: string,
    syncEnabled: boolean,
  ): Promise<MacOSQuickDockModel[]> {
    const targetWallpaperId = syncEnabled ? GLOBAL_WALLPAPER_ID : wallpaperId;
    const now = +new Date();

    // info 获取当前最大排序值
    const existing = await this.querySql<MacOSQuickDockModel>({
      name: this.modelDockKey as StoreStorageKey,
      where: ['wallpaperId', targetWallpaperId],
      page: 1,
      pageSize: 1000,
    });

    // info 检查同一wallpaperId下lnkPath是否已存在 避免重复添加
    const isDuplicate = existing.list.some((item) => item.lnkPath === lnkPath);
    if (isDuplicate) {
      return this.queryQuickDock(wallpaperId, syncEnabled);
    }

    const maxOrder = existing.list.reduce(
      (max, item) => Math.max(max, item.sortOrder),
      -1,
    );

    await this.insertSql<Omit<MacOSQuickDockModel, 'id'>>({
      name: this.modelDockKey,
      data: {
        wallpaperId: targetWallpaperId,
        lnkPath,
        name,
        iconPath,
        sortOrder: maxOrder + 1,
        createTime: now,
        updateTime: now,
      },
    });

    return this.queryQuickDock(wallpaperId, syncEnabled);
  }

  // info 移除快捷方式
  async removeQuickDock(
    wallpaperId: string,
    lnkPath: string,
    syncEnabled: boolean,
  ): Promise<MacOSQuickDockModel[]> {
    const targetWallpaperId = syncEnabled ? GLOBAL_WALLPAPER_ID : wallpaperId;

    // info 查找要删除的记录
    const existing = await this.querySql<MacOSQuickDockModel>({
      name: this.modelDockKey as StoreStorageKey,
      where: ['wallpaperId', targetWallpaperId],
      page: 1,
      pageSize: 1000,
    });

    const target = existing.list.find((item) => item.lnkPath === lnkPath);
    if (target) {
      await this.deleteSql({
        name: this.modelDockKey,
        id: target.id,
      });
    }

    return this.queryQuickDock(wallpaperId, syncEnabled);
  }

  // info 重新排序快捷方式
  async reorderQuickDock(
    wallpaperId: string,
    items: Array<{ lnkPath: string; sortOrder: number }>,
    syncEnabled: boolean,
  ): Promise<MacOSQuickDockModel[]> {
    const targetWallpaperId = syncEnabled ? GLOBAL_WALLPAPER_ID : wallpaperId;

    // info 查找所有记录
    const existing = await this.querySql<MacOSQuickDockModel>({
      name: this.modelDockKey as StoreStorageKey,
      where: ['wallpaperId', targetWallpaperId],
      page: 1,
      pageSize: 1000,
    });

    const now = +new Date();
    try {
      for (const item of items) {
        const target = existing.list.find((e) => e.lnkPath === item.lnkPath);
        if (target) {
          await this.updateSql<Partial<MacOSQuickDockModel>>({
            name: this.modelDockKey,
            data: {
              sortOrder: item.sortOrder,
              updateTime: now,
            },
            id: target.id,
          });
        }
      }
    } catch (error) {
      // info 排序更新失败时抛出异常 避免数据不一致
      throw new Error(`快捷方式排序更新失败: ${(error as Error).message}`);
    }

    return this.queryQuickDock(wallpaperId, syncEnabled);
  }
}

export const MacOSWallpaperStore = new MacOSWallpaperStoreClass();
