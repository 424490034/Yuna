module.exports = {
  "root": true,
  "ignorePatterns": ["ci/", "migrations/"],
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
    "project": './tsconfig.json',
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
  ],
}
