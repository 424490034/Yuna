# Knex 常规列列举和demo

## demo

```js
(table) => {
        table.increments('id').primary();
        table.string('name').notNullable();
        table.string('type').nullable();
        table.string('tags').nullable();
        table.string('remark').nullable();
        table.string('videoPath').notNullable();
        table.string('videoPreviewPath').notNullable();
      }

 // info 创建表
  private async createTable(): Promise<void> {
  await this.create({
    name: 'tt-users' as StoreStorageKey,
    callback: (table) => {
      table.increments('id').primary();
      table.string('name').notNullable();
      table.string('email').notNullable();
    },
    columns: [
      {
        name: 'tt-users' as StoreStorageKey,
        columnName: 'age',
        definition: (table: knex.TableBuilder) => {
          table.integer('age').nullable();
        },
      },
        {
        name: 'tt-users' as StoreStorageKey,
        columnName: 'name',
        type: 'varchar',
        length: 255,
        definition: (table) => table.string('name', 255).notNullable(),
      },
      {
        name: 'tt-users' as StoreStorageKey,
        columnName: 'age',
        type: 'integer',
        definition: (table) => table.integer('age').nullable(),
      },
      {
        name: 'tt-users' as StoreStorageKey,
        columnName: 'email',
        type: 'varchar',
        length: 320,
        definition: (table) => table.string('email', 320).nullable(),
      },
    ]
  });

    await this.insertSql({
      name: 'tt-users' as StoreStorageKey,
      data: {
        name: `测试名称-41591`,
        email: 'test@example.com',
      },
    });

  // info 批量
    await this.insertSql({
      name: 'tt-users' as StoreStorageKey,
      data: [{
        name: `测试名称-41591`,
        email: 'test@example.com',
      },{
        name: `测试名称-415912`,
        email: 'another@example.com',
      }],
    });

  const list = await this.get({ name: 'tt-users' });
  }
```

### 1. **整数类型**

- **increments(column)**: 创建一个自增的整数列，通常用于主键。

  ```js
  table.increments('id').primary(); // 自增的主键
  ```

- **integer(column)**: 创建一个整数列。

  ```js
  table.integer('age');
  ```

- **bigInteger(column)**: 创建一个 64 位的大整数列。

  ```js
  table.bigInteger('big_id');
  ```

- **smallint(column)**: 创建一个小整数列。

  ```js
  table.smallint('small_number');
  ```

- **tinyint(column)**: 创建一个小范围整数列（支持的数据库）。

  ```js
  table.tinyint('tiny_number');
  ```

### 2. **字符串和文本类型**

- **string(column, [length])**: 创建一个可变长度的字符串（`VARCHAR`）。

  ```js
  table.string('name', 255); // 字符串长度为 255，默认长度为 255
  ```

- **text(column)**: 创建一个长文本字段。

  ```js
  table.text('description'); // 用于存储大段文本
  ```

- **json(column)**: 创建一个 `JSON` 类型列。

  ```js
  table.json('data'); // 存储 JSON 数据
  ```

- **jsonb(column)**: 创建一个 `JSONB` 类型列（PostgreSQL 支持）。

  ```js
  table.jsonb('metadata'); // 高效的 JSON 存储和查询
  ```

- **uuid(column)**: 创建一个 `UUID` 类型列（适用于数据库支持 UUID 的情况下）。

  ```js
  table.uuid('uuid');
  ```

### 3. **日期和时间类型**

- **date(column)**: 创建一个日期字段（不含时间）。

  ```js
  table.date('birthdate'); // 仅包含日期
  ```

- **datetime(column)**: 创建一个日期和时间字段。

  ```js
  table.datetime('created_at'); // 包含日期和时间
  ```

- **timestamp(column, [useTz])**: 创建一个时间戳字段。可以选择是否使用时区。

  ```js
  table.timestamp('updated_at', { useTz: true });
  ```

- **time(column)**: 创建一个仅包含时间的字段。

  ```js
  table.time('meeting_time'); // 仅包含时间部分
  ```

- **timestamps([useTz])**: 创建两个字段：`created_at` 和 `updated_at`，分别表示创建和更新的时间戳。

  ```js
  table.timestamps(true, true); // 创建时带有时区的时间戳
  ```

### 4. **布尔类型**

- `boolean(column)`

  : 创建一个布尔型字段。

  ```js
  table.boolean('is_active');
  ```

### 5. **浮点数和精确数**

- **float(column, [precision], [scale])**: 创建一个浮点数列。`precision` 表示总位数，`scale` 表示小数位数。

  ```js
  table.float('price', 8, 2); // 精度为 8，总共2位小数
  ```

- **decimal(column, [precision], [scale])**: 创建一个精确的小数列。

  ```js
  table.decimal('total_amount', 10, 2); // 总共10位，2位小数
  ```

### 6. **二进制数据**

- `binary(column)`

  : 创建一个二进制字段，存储大数据块（如文件、图片）。

  ```js
  table.binary('file_data');
  ```

### 7. **枚举类型**

- `enum(column, values)`

  : 创建一个枚举字段，限定值的范围。

  ```js
  table.enum('status', ['pending', 'completed', 'canceled']); // 枚举状态字段
  ```

### 8. **其他类型**

- `specificType(column, type)`

  : 定义一个自定义的 SQL 列类型，用于特殊场景。

  ```js
  table.specificType('custom_column', 'char(10)'); // 自定义 SQL 类型
  ```

### 9. **外键和索引**

- **foreign(column)**: 创建外键关联。

  ```js
  table.integer('user_id').unsigned().references('id').inTable('users');
  ```

- **index(columns, [indexName])**: 为列创建索引。

  ```js
  table.index(['name', 'email'], 'name_email_index');
  ```

- **unique(columns)**: 为列创建唯一索引。

  ```js
  table.unique('email'); // 邮箱唯一
  ```

- **primary(columns)**: 设置主键。

  ```js
  table.primary(['id', 'type']); // 联合主键
  ```

### 10. **其他选项**

- **nullable()**: 设置列可为空。

  ```js
  table.string('nickname').nullable(); // 允许为空
  ```

- **notNullable()**: 设置列不可为空。

  ```js
  table.string('email').notNullable(); // 不允许为空
  ```

- **defaultTo(value)**: 设置列的默认值。

  ```ts
  table.boolean('is_active').defaultTo(true); // 默认值为 true
  ```
