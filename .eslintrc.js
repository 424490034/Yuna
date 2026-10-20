module.exports = {
  "root": true,
  "ignorePatterns": ["ci/", "migrations/", "scripts/"],
  "env": {
    "browser": true,
    "es2021": true,
    "node": true
  },
  "extends": [
    "eslint:recommended",
    "plugin:react/recommended",
    "plugin:@typescript-eslint/recommended",
    "prettier"
  ],
  "parser": "@typescript-eslint/parser",
  "parserOptions": {
    "ecmaFeatures": {
      "jsx": true
    },
    "ecmaVersion": "latest",
    "sourceType": "module",
    // 移除 project：当前规则集不依赖类型信息（type-aware），
    // 开启 project 会触发每次全量类型推导，严重拖慢 lint。如后续引入类型规则，按文件局部开启。
    "tsconfigRootDir": __dirname,
  },
  "plugins": ["react", "react-hooks", "@typescript-eslint"],
  "rules": {
    "no-console": "off",
    "@typescript-eslint/no-unused-vars": ["error", { "argsIgnorePattern": "^_", "varsIgnorePattern": "^_", "caughtErrorsIgnorePattern": "^_" }],
    "no-restricted-globals": [
      "error",
      {
        "name": "localStorage",
        "message": "since we already have a wrapper of localStorage, use Storage instead"
      }
    ],
    "react-hooks/rules-of-hooks": "error",
    "react-hooks/exhaustive-deps": "warn",
    "react/prop-types": "off",
    "react/react-in-jsx-scope": "off",
  },
  settings: {
    react: {
      version: 'detect',
    },
    'import/resolver': {
      node: {},
      typescript: {},
    },
    'import/parsers': {
      '@typescript-eslint/parser': ['.ts', '.tsx'],
    },
  },
  overrides: [
    {
      files: [
        '.erb/scripts/**/*.{js,ts}',
        'assets/node_worker/**/*.js',
        'assets/kkSkills/**/*.js',
        'public/**/*.js',
        'scripts/**/*.js',
        'scripts/**/*.ts',
        'src/renderer/index.tsx',
        '*.js',
        '*.jsx',
        '*.cjs',
        '*.mjs',
        '*.d.ts',
        'vite.config.ts',
        'tailwind.config.js',
        'postcss.config.js',
        'demo/**/*.{ts,tsx}',
        'stubs/**/*.js',
      ],
      parserOptions: {
        project: null,
      },
    },
    {
      // info Yuna 前端迁移曾对 rules-of-hooks / no-explicit-any / no-unescaped-entities 做目录级过渡豁免，
      // info 已于 core-shell verify 修复轮全部恢复并修复违规，本段保留说明，无生效规则
      files: [
        'src/renderer/packages/ide/src/features/yuna/**/*.{ts,tsx}',
      ],
      rules: {},
    },
  ],
}
