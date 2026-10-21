// info mise tool spec 扩展选项测试（npm 生命周期脚本白名单）

import { addNpmAllowBuildsOption } from '../miseAllowBuilds';

describe('addNpmAllowBuildsOption', () => {
  it('白名单为空时原样返回 spec', () => {
    expect(addNpmAllowBuildsOption('npm:@scope/pkg')).toBe('npm:@scope/pkg');
    expect(addNpmAllowBuildsOption('npm:@scope/pkg', [])).toBe('npm:@scope/pkg');
    expect(addNpmAllowBuildsOption('npm:@scope/pkg', undefined)).toBe(
      'npm:@scope/pkg',
    );
  });

  it('普通包名以 allow_builds 选项追加到方括号', () => {
    expect(addNpmAllowBuildsOption('npm:pkg', ['better-sqlite3'])).toBe(
      'npm:pkg[allow_builds=["better-sqlite3"]]',
    );
  });

  it('作用域包名的 @ 做 TOML Unicode 转义', () => {
    expect(
      addNpmAllowBuildsOption('npm:@scope/pkg', ['@scope/pkg', 'better-sqlite3']),
    ).toBe(
      'npm:@scope/pkg[allow_builds=["\\u0040scope/pkg","better-sqlite3"]]',
    );
  });

  it('spec 已带方括号选项时追加进同一括号内', () => {
    expect(
      addNpmAllowBuildsOption('pipx:pkg[extras=web]', ['@scope/pkg']),
    ).toBe('pipx:pkg[extras=web,allow_builds=["\\u0040scope/pkg"]]');
  });

  it('多包白名单按声明顺序输出', () => {
    expect(addNpmAllowBuildsOption('npm:pkg', ['a', 'b'])).toBe(
      'npm:pkg[allow_builds=["a","b"]]',
    );
  });
});
