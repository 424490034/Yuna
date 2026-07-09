import { z } from 'zod';
import { StoreStorageKey } from '../../../../consts';
import { KnexQueryReturn } from '../../../sqlite3/knex';
import { PageTypeProps } from '../../types';
import { DesktopWallpaperModel } from '../../types/desktopWallpaper';
import { ListModel } from '../listModel';
import { DesktopVideoPlayList } from './desktopVideoPlayList';

type WallpaperQueryProps = PageTypeProps & {
  name?: string;
  type?: string;
};

// info 创建时字段校验
const fieldVerify = z.object({
  name: z.string(),
  type: z.string().optional(),
  tags: z.string().optional(),
  remark: z.string().optional(),
  wallpaperType: z.string(),
  videoPath: z.string().optional(),
  videoPreviewPath: z.string().optional(),
  imagePath: z.string().optional(),
  animateType: z.string().optional(),
  imageAnimateType: z.string().optional(),
  imageAudioType: z.string().optional(),
  imageAudioPath: z.string().optional(),
});

class DesktopWallpaperClass extends ListModel {
  modelKey = StoreStorageKey.WallpaperDataBase;

  constructor() {
    super();
    this.registerSqlCreate(() => {
      this.init();
    });
  }

  async init() {
    await this.create({
      name: this.modelKey,
      callback: (table) => {
        // info 自增id
        table.increments('id').primary();
        // info 壁纸名称
        table.string('name').notNullable();
        // info 壁纸类型 - 线上 or 本地
        table.string('type').nullable();
        // info 壁纸标签
        table.string('tags').nullable();
        // info 壁纸备注
        table.string('remark').nullable();
        // info 壁纸类型 - 图片 or 视频
        table.string('wallpaperType').notNullable();
        // info 乐享壁纸地址
        table.string('videoPath').nullable();
        // info 乐享壁纸封面地址
        table.string('videoPreviewPath').nullable();
        // info 图片壁纸地址
        table.string('imagePath').nullable();
        // info 图片壁纸动效类型
        table.string('animateType').nullable();
        // info 图片选择对应动效 - 静态壁纸 或 动效壁纸
        table.string('imageAnimateType').nullable();
        // info 音频可视化类型 - 音乐壁纸 桌面音频或者自定义音乐
        table.string('imageAudioType').nullable();
        // info 音频可视化指定音乐地址
        table.string('imageAudioPath').nullable();
      },
    });
  }

  async queryTop(): Promise<DesktopWallpaperModel[]> {
    const data = await this.querySql<DesktopWallpaperModel>({
      name: this.modelKey as StoreStorageKey,
      page: 1,
      pageSize: 1,
    });

    return data.list;
  }

  async queryAll(): Promise<DesktopWallpaperModel[]> {
    const data = await this.querySql<DesktopWallpaperModel>({
      name: this.modelKey as StoreStorageKey,
      page: 1,
      pageSize: 500,
    });

    return data.list;
  }

  async batchQuery(ids: number[]): Promise<DesktopWallpaperModel[]> {
    const data = await this.querySql<DesktopWallpaperModel>({
      name: this.modelKey as StoreStorageKey,
      where: ['id', 'IN', ids],
      page: 1,
      pageSize: 10000,
    });

    return data.list;
  }

  async detail(id: number): Promise<DesktopWallpaperModel | undefined> {
    const data = await this.getSqlById<DesktopWallpaperModel>({
      name: this.modelKey as StoreStorageKey,
      id,
    });

    return data;
  }

  async queryWallpaper({
    name,
    type,
    ...data
  }: WallpaperQueryProps): Promise<KnexQueryReturn<DesktopWallpaperModel>> {
    return await this.querySql<DesktopWallpaperModel>({
      ...data,
      name: this.modelKey as StoreStorageKey,
      where: name ? ['name', 'like', `%${name}%`] : undefined,
      andWhere: type ? [['type', type]] : undefined,
    });
  }

  async addWallpaper(data: Omit<DesktopWallpaperModel, 'id'>) {
    const verifyData = this.fieldVerify(fieldVerify, data);

    return await this.insertSql<Omit<DesktopWallpaperModel, 'id'>>({
      name: this.modelKey,
      data: verifyData,
    });
  }

  async delWallpaper(id: number) {
    await DesktopVideoPlayList.clearAssignVideoToBindList(id);

    const del = await this.deleteSql({
      name: this.modelKey,
      id,
    });

    return del;
  }

  async editWallpaper(data: DesktopWallpaperModel) {
    return await this.updateSql<DesktopWallpaperModel>({
      name: this.modelKey,
      data,
      id: data.id,
    });
  }
}

export const DesktopWallpaper = new DesktopWallpaperClass();
