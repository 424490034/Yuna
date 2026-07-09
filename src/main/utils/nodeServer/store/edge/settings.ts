import { StoreStorageKey } from '../../../../consts';
import {
  EDGE_ELECTRON_DEFAULT_SETTINGS,
  EDGE_ELECTRON_SETTINGS_ID,
  EdgeElectronSettingsDTO,
  EdgeElectronSettingsModel,
} from '../../types/edge/settings';
import { ListModel } from '../listModel';

// info 转换布尔值为数据库数字
const toDbBoolean = (value: boolean) => (value ? 1 : 0);

// info 转换数据库数字为布尔值
const fromDbBoolean = (value: number) => value === 1;

class EdgeElectronSettingsStoreClass extends ListModel {
  // info Edge Electron 设置表名
  modelKey = StoreStorageKey.EdgeElectronSettingsStore;

  constructor() {
    super();
    this.registerSqlCreate(async () => {
      await this.init();
    });
  }

  // info 初始化Edge Electron设置表
  async init() {
    await this.create({
      name: this.modelKey,
      callback: (table) => {
        table.string('id').primary();
        table.text('homeUrl').notNullable();
        table.integer('enableBookmarkSuggestions').notNullable().defaultTo(1);
        table.integer('enableHistorySuggestions').notNullable().defaultTo(1);
        table.integer('enableTabSuggestions').notNullable().defaultTo(1);
        table.integer('enableUrlCompletion').notNullable().defaultTo(1);
        table.integer('enableSearchSuggestions').notNullable().defaultTo(0);
        table.string('defaultSearchProvider').notNullable().defaultTo('bing');
        table.integer('suggestionLimit').notNullable().defaultTo(8);
        table.integer('createTime').notNullable();
        table.integer('updateTime').notNullable();
      },
      columns: [
        {
          name: this.modelKey,
          columnName: 'enableSearchSuggestions',
          type: 'integer',
          nullable: false,
          definition: (table) => {
            table.integer('enableSearchSuggestions').notNullable().defaultTo(0);
          },
        },
        {
          name: this.modelKey,
          columnName: 'suggestionLimit',
          type: 'integer',
          nullable: false,
          definition: (table) => {
            table.integer('suggestionLimit').notNullable().defaultTo(8);
          },
        },
      ],
    });
  }

  // info 转换数据库模型为传输模型
  toDTO(model: EdgeElectronSettingsModel): EdgeElectronSettingsDTO {
    return {
      homeUrl: model.homeUrl,
      enableBookmarkSuggestions: fromDbBoolean(model.enableBookmarkSuggestions),
      enableHistorySuggestions: fromDbBoolean(model.enableHistorySuggestions),
      enableTabSuggestions: fromDbBoolean(model.enableTabSuggestions),
      enableUrlCompletion: fromDbBoolean(model.enableUrlCompletion),
      enableSearchSuggestions: fromDbBoolean(model.enableSearchSuggestions),
      defaultSearchProvider: model.defaultSearchProvider,
      suggestionLimit: model.suggestionLimit,
    };
  }

  // info 查询设置 不存在则创建默认
  async queryOrCreate(): Promise<EdgeElectronSettingsModel> {
    const existing = await this.getSqlById<EdgeElectronSettingsModel>({
      name: this.modelKey,
      id: EDGE_ELECTRON_SETTINGS_ID,
    });

    if (existing) {
      return existing;
    }

    const now = Date.now();

    try {
      await this.insertSql<EdgeElectronSettingsModel>({
        name: this.modelKey,
        data: {
          id: EDGE_ELECTRON_SETTINGS_ID,
          homeUrl: EDGE_ELECTRON_DEFAULT_SETTINGS.homeUrl,
          enableBookmarkSuggestions: toDbBoolean(
            EDGE_ELECTRON_DEFAULT_SETTINGS.enableBookmarkSuggestions,
          ),
          enableHistorySuggestions: toDbBoolean(
            EDGE_ELECTRON_DEFAULT_SETTINGS.enableHistorySuggestions,
          ),
          enableTabSuggestions: toDbBoolean(
            EDGE_ELECTRON_DEFAULT_SETTINGS.enableTabSuggestions,
          ),
          enableUrlCompletion: toDbBoolean(
            EDGE_ELECTRON_DEFAULT_SETTINGS.enableUrlCompletion,
          ),
          enableSearchSuggestions: toDbBoolean(
            EDGE_ELECTRON_DEFAULT_SETTINGS.enableSearchSuggestions,
          ),
          defaultSearchProvider: EDGE_ELECTRON_DEFAULT_SETTINGS.defaultSearchProvider,
          suggestionLimit: EDGE_ELECTRON_DEFAULT_SETTINGS.suggestionLimit,
          createTime: now,
          updateTime: now,
        },
      });
    } catch {
      // info 并发插入冲突后重新查询
    }

    const created = await this.getSqlById<EdgeElectronSettingsModel>({
      name: this.modelKey,
      id: EDGE_ELECTRON_SETTINGS_ID,
    });

    if (!created) {
      throw new Error('Edge Electron设置初始化失败');
    }

    return created;
  }

  // info 更新设置
  async updateSettings(
    data: Partial<EdgeElectronSettingsDTO>,
  ): Promise<EdgeElectronSettingsModel> {
    await this.queryOrCreate();

    const modelPatch: Partial<EdgeElectronSettingsModel> = {
      updateTime: Date.now(),
    };

    if (data.homeUrl !== undefined) {
      modelPatch.homeUrl = data.homeUrl;
    }

    if (data.enableBookmarkSuggestions !== undefined) {
      modelPatch.enableBookmarkSuggestions = toDbBoolean(
        data.enableBookmarkSuggestions,
      );
    }

    if (data.enableHistorySuggestions !== undefined) {
      modelPatch.enableHistorySuggestions = toDbBoolean(
        data.enableHistorySuggestions,
      );
    }

    if (data.enableTabSuggestions !== undefined) {
      modelPatch.enableTabSuggestions = toDbBoolean(data.enableTabSuggestions);
    }

    if (data.enableUrlCompletion !== undefined) {
      modelPatch.enableUrlCompletion = toDbBoolean(data.enableUrlCompletion);
    }

    if (data.enableSearchSuggestions !== undefined) {
      modelPatch.enableSearchSuggestions = toDbBoolean(
        data.enableSearchSuggestions,
      );
    }

    if (data.defaultSearchProvider !== undefined) {
      modelPatch.defaultSearchProvider = data.defaultSearchProvider;
    }

    if (data.suggestionLimit !== undefined) {
      modelPatch.suggestionLimit = data.suggestionLimit;
    }

    await this.updateSql<Partial<EdgeElectronSettingsModel>>({
      name: this.modelKey,
      id: EDGE_ELECTRON_SETTINGS_ID,
      data: modelPatch,
    });

    return this.queryOrCreate();
  }

  // info 重置设置
  async resetSettings(): Promise<EdgeElectronSettingsModel> {
    await this.deleteSql({
      name: this.modelKey,
      where: ['id', '=', EDGE_ELECTRON_SETTINGS_ID],
    });

    return this.queryOrCreate();
  }
}

export const EdgeElectronSettingsStore = new EdgeElectronSettingsStoreClass();
