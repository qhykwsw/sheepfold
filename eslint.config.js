import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTypescript from 'eslint-config-next/typescript';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const ONE_LIBRARY_PER_PURPOSE = [
  {
    group: [
      'react-icons',
      'react-icons/*',
      '@heroicons/*',
      '@tabler/icons-react',
      '@phosphor-icons/*',
      '@radix-ui/react-icons',
    ],
    message: '图标统一用 lucide-react。',
  },
  { group: ['framer-motion'], message: '动画统一用 motion（framer-motion 的新包名）。' },
  {
    group: ['redux', '@reduxjs/toolkit', 'jotai', 'recoil', 'mobx', 'valtio'],
    message: '客户端状态统一用 zustand。',
  },
  { group: ['moment', 'dayjs', 'luxon'], message: '日期处理统一用 date-fns。' },
  {
    group: ['clsx', 'classnames', 'tailwind-merge'],
    message: '类名合并统一用 @sheepfold/ui/lib/utils 的 cn。',
  },
  { group: ['axios', 'node-fetch', 'got', 'ky'], message: 'HTTP 请求统一用内置 fetch。' },
  {
    group: [
      'puppeteer',
      'puppeteer-core',
      'playwright',
      'playwright-core',
      'selenium-webdriver',
      'patchright',
      'patchright-core',
    ],
    message:
      '不引入浏览器自动化库：配件行情用截图式采价，经真实鼠标键盘操作 Chrome、不连调试端口。',
  },
  {
    group: ['react-vnc', 'novnc-core', 'vnc-rfb-client'],
    message: 'VNC 画面统一用 @novnc/novnc。',
  },
  {
    group: ['react-beautiful-dnd', '@hello-pangea/dnd', 'react-dnd'],
    message: '拖拽统一用 @dnd-kit/core。',
  },
  {
    group: ['chart.js', 'react-chartjs-2', 'echarts', 'echarts-for-react', '@nivo/*'],
    message: '图表统一用 recharts（shadcn Chart）。',
  },
  { group: ['react-toastify', 'react-hot-toast'], message: '通知统一用 sonner。' },
  { group: ['formik', 'react-final-form'], message: '表单统一用 react-hook-form。' },
  { group: ['yup', 'joi', 'valibot', 'superstruct'], message: '校验统一用 zod。' },
  { group: ['swr'], message: '客户端数据请求统一用 @tanstack/react-query。' },
  {
    group: ['react-resizable', 'allotment', 'react-split-pane'],
    message: '可调整布局统一用 react-resizable-panels。',
  },
];

export default defineConfig([
  globalIgnores([
    '**/node_modules/**',
    '**/.next/**',
    '**/dist/**',
    '**/next-env.d.ts',
    // Claude 桌面端给每个会话建的 worktree 各是一份完整的仓库
    '.claude/**',
    'packages/db/drizzle/**',
    // shadcn 组件源码由 CLI 生成，按上游原样保留
    'packages/ui/src/components/**',
    'packages/ui/src/hooks/**',
  ]),
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node } },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      'no-restricted-imports': ['error', { patterns: ONE_LIBRARY_PER_PURPOSE }],
    },
  },
  {
    // 演示站的进程在 UTC，直接用 date-fns 的 format 会差 8 小时
    files: ['apps/web/**/*.{ts,tsx}'],
    ignores: ['apps/web/lib/time.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: ONE_LIBRARY_PER_PURPOSE,
          paths: [
            {
              name: 'date-fns',
              importNames: ['format'],
              message: '前台的时刻经 apps/web/lib/time.ts 按北京时间格式化，需要新写法就加在那里。',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['apps/{admin,web}/**/*.{ts,tsx}'],
    extends: [nextVitals, nextTypescript],
    settings: { next: { rootDir: ['apps/admin', 'apps/web'] } },
    languageOptions: { globals: { ...globals.browser } },
  },
  prettier,
]);
