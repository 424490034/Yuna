import { StoreStorageKey } from '../../../../consts';
import { PageTypeProps } from '../../types';
import { ListModel } from '../listModel';

export type VideoCollectionInsert = {
  name: string;
  sort?: number;
};

export type VideoCollectionType = {
  id: number;
  name: string;
  sort: number | null;
  updateTime: number | null;
  createTime: number | null;
};

export type VideoAssetType = {
  id: number;
  name: string;
  videoPath: string;
  createTime: number | null;
  updateTime: number | null;
};

export type VideoToCollectionType = {
  id: number;
  collectionId: number;
  videoId: number; // asset id
  updateTime: number | null;
  createTime: number | null;
};

export type VideoToBindInsert = {
  collectionId: number;
  videoId: number; // asset id
};

export type VideoCollectionTypeResponse = VideoCollectionType & {
  videos: Array<{
    id: number; // asset id
    name: string;
    videoPath: string;
    collectionId: number;
    videoId: number; // asset id
  }>;
  videoIds: number[]; // asset ids
};

class VideoCollectionStoreClass extends ListModel {
  modelKey = StoreStorageKey.VideoCollectionStore;
  modelBindKey = StoreStorageKey.VideoToCollectionStore;
  modelAssetKey = StoreStorageKey.VideoToCollectionAssetStore;

  constructor() {
    super();
    this.registerSqlCreate(async () => {
      await this.init();
    });
  }

  async init() {
    await this.create({
      name: this.modelKey,
      callback: (table) => {
        table.increments('id').primary();
        table.string('name').notNullable();
        table.integer('sort').nullable();
        table.integer('updateTime').nullable();
        table.integer('createTime').nullable();
      },
      // info 集合列表按 sort 升序分页，补索引避免全表排序
      indexes: [{ name: 'idx_video_collection_sort', columns: ['sort'] }],
    });

    await this.create({
      name: this.modelBindKey,
      callback: (table) => {
        table.increments('id').primary();
        table.integer('collectionId').notNullable();
        table.integer('videoId').notNullable();
        table.integer('updateTime').nullable();
        table.integer('createTime').nullable();
      },
      // info 绑定关系按集合/视频双向查询，补索引避免全表扫描
      indexes: [
        { name: 'idx_video_bind_collection', columns: ['collectionId'] },
        { name: 'idx_video_bind_video', columns: ['videoId'] },
      ],
    });

    await this.create({
      name: this.modelAssetKey,
      callback: (table) => {
        table.increments('id').primary();
        table.string('name').notNullable();
        table.string('videoPath').notNullable();
        table.integer('updateTime').nullable();
        table.integer('createTime').nullable();
      },
      // info 资产按视频路径幂等查找，补索引避免全表扫描
      indexes: [{ name: 'idx_video_asset_path', columns: ['videoPath'] }],
    });
  }

  public async insertCollection({ name, sort }: VideoCollectionInsert) {
    let initSort: number | undefined;
    if (sort === undefined) {
      initSort = (await this.maxSql({
        name: this.modelKey,
        max: 'sort as maxSort',
        maxKey: 'maxSort',
      })) as number | undefined;
    }
    return await this.insertSql<Omit<VideoCollectionType, 'id'>>({
      name: this.modelKey,
      data: {
        name,
        sort: sort ?? (initSort ?? 0) + 1,
        createTime: +new Date(),
        updateTime: +new Date(),
      },
    });
  }

  public async adjustSortCollection(
    id: number,
    editData: Partial<VideoCollectionInsert>,
  ) {
    const detail = await this.detail(id);
    if (!detail) {
      throw '未查询到需修改的数据';
    }
    if (editData.sort === undefined) {
      if (editData.name) await this.editCollection(id, editData);
      return;
    }
    const currentSort = detail.sort ?? 0;
    const targetSort = editData.sort;
    if (currentSort === targetSort) {
      return;
    }
    if (currentSort < targetSort) {
      await this.decrementSql({
        name: this.modelKey,
        whereBetween: ['sort', [currentSort + 1, targetSort]],
        sort: ['sort', 1],
      });
    } else {
      await this.incrementSql({
        name: this.modelKey,
        whereBetween: ['sort', [targetSort, currentSort - 1]],
        sort: ['sort', 1],
      });
    }
    await this.editCollection(id, editData);
  }

  public async editCollection(
    id: number,
    editData: Partial<VideoCollectionInsert>,
  ) {
    await this.updateSql<Partial<Omit<VideoCollectionType, 'id'>>>({
      name: this.modelKey,
      data: {
        ...editData,
        updateTime: +new Date(),
      },
      id,
    });
    return id;
  }

  public async delCollection(id: number) {
    await this.clearCollectionRecord(id);
    await this.deleteSql({ name: this.modelKey, id });
  }

  private async clearCollectionRecord(collectionId: number) {
    await this.deleteSql({
      name: this.modelBindKey,
      where: ['collectionId', collectionId],
    });
  }

  public async insertVideoBind(insertData: VideoToBindInsert) {
    const isHave = await this.checkIsHaveBind(
      insertData.collectionId,
      insertData.videoId,
    );
    if (isHave) {
      throw '该视频已绑定';
    }
    return await this.insertSql<Omit<VideoToCollectionType, 'id'>>({
      name: this.modelBindKey,
      data: {
        ...insertData,
        createTime: +new Date(),
        updateTime: +new Date(),
      },
    });
  }

  public async delVideoBind(collectionId: number, videoId: number) {
    return await this.deleteSql({
      name: this.modelBindKey,
      where: ['collectionId', collectionId],
      andWhere: [['videoId', videoId]],
    });
  }

  public async clearAssignVideoBind(videoId: number) {
    return await this.deleteSql({
      name: this.modelBindKey,
      where: ['videoId', videoId],
    });
  }

  public async query({
    page,
    pageSize,
    name,
  }: PageTypeProps & { name?: string }) {
    const data = await this.querySql<VideoCollectionType>({
      name: this.modelKey,
      where: name ? ['name', 'like', `%${name}%`] : undefined,
      page,
      pageSize,
      orderBy: ['sort', 'asc'],
    });

    const listIds = data.list.map((e) => e.id);
    const [binds] = await Promise.all([
      this.querySql<VideoToCollectionType>({
        name: this.modelBindKey as StoreStorageKey,
        where: ['collectionId', 'IN', listIds],
        page: 1,
        pageSize: 1000,
      }),
    ]);

    const list = await Promise.all(
      data.list.map(async (element) => {
        const lists = binds.list.filter(
          (b) => (b as VideoToCollectionType).collectionId === element.id,
        );
        const assetIds = lists.map((item) => item.videoId);
        const assets = await this.querySql<VideoAssetType>({
          name: this.modelAssetKey as StoreStorageKey,
          where: ['id', 'IN', assetIds],
          page: 1,
          pageSize: 1000,
        });
        const videoInfos = assets.list.map((res) => ({
          id: res.id,
          name: res.name,
          videoPath: res.videoPath,
          collectionId: element.id,
          videoId: res.id,
        }));
        return {
          ...element,
          videos: videoInfos,
          videoIds: lists.map((item) => item.videoId),
        } as VideoCollectionTypeResponse;
      }),
    );

    return {
      list,
      page,
      pageSize,
      total: data.total,
    };
  }

  async detail(id: number): Promise<VideoCollectionTypeResponse | undefined> {
    const data =
      (await this.getSqlById<VideoCollectionType>({
        name: this.modelKey as StoreStorageKey,
        id,
      })) || ({} as VideoCollectionType);

    const lists = await this.querySql<VideoToCollectionType>({
      name: this.modelBindKey as StoreStorageKey,
      where: ['collectionId', 'IN', [id]],
      page: 1,
      pageSize: 1000,
    });

    const assetIds = lists.list.map((item) => item.videoId);
    const assets = await this.querySql<VideoAssetType>({
      name: this.modelAssetKey as StoreStorageKey,
      where: ['id', 'IN', assetIds],
      page: 1,
      pageSize: 1000,
    });
    const videoInfos = assets.list.map((res) => ({
      id: res.id,
      name: res.name,
      videoPath: res.videoPath,
      collectionId: id,
      videoId: res.id,
    }));

    return {
      ...data,
      videos: videoInfos,
      videoIds: lists.list.map((item) => item.videoId),
    } as VideoCollectionTypeResponse;
  }

  async checkIsHaveBind(collectionId: number, videoId: number) {
    const lists = await this.querySql<VideoToCollectionType>({
      name: this.modelBindKey as StoreStorageKey,
      where: ['collectionId', 'IN', [collectionId]],
      andWhere: [['videoId', 'IN', [videoId]]],
      page: 1,
      pageSize: 1000,
    });
    return lists.list.length !== 0;
  }

  public async upsertAssetByPath(path: string, name?: string): Promise<number> {
    const data = await this.querySql<VideoAssetType>({
      name: this.modelAssetKey as StoreStorageKey,
      where: ['videoPath', path],
      page: 1,
      pageSize: 1,
    });
    if (data.list.length > 0) {
      const asset = data.list[0] as VideoAssetType;
      if (name && name !== asset.name) {
        await this.updateSql<Partial<Omit<VideoAssetType, 'id'>>>({
          name: this.modelAssetKey,
          data: { name, updateTime: +new Date() },
          id: asset.id,
        });
      }
      return asset.id;
    }
    const insertId = await this.insertSql<Omit<VideoAssetType, 'id'>>({
      name: this.modelAssetKey,
      data: {
        name: name ?? this.getFileBaseName(path),
        videoPath: path,
        createTime: +new Date(),
        updateTime: +new Date(),
      },
    });
    if (Array.isArray(insertId)) return insertId[0] as number;
    return insertId as number;
  }

  private getFileBaseName(p: string): string {
    const idx = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
    return idx >= 0 ? p.slice(idx + 1) : p;
  }
}

export const VideoCollectionStore = new VideoCollectionStoreClass();
