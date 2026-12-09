// 字体随依赖打包，不用 next/font/google：它构建时要连 Google Fonts，运行机常连不上
import '@fontsource-variable/rubik';
import '@fontsource-variable/noto-sans-sc';
import '@fontsource/silkscreen/400.css';
import '@fontsource/silkscreen/700.css';
import './globals.css';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { QueryProvider } from '@/components/query-provider';
import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';

export const metadata: Metadata = {
  metadataBase: new URL(process.env.SITE_URL || 'http://127.0.0.1:3000'),
  title: { default: '电子羊圈', template: '%s · 电子羊圈' },
  description: '个人资讯雷达：汇聚自己关注的各个领域的一手信息和讨论度',
  openGraph: { siteName: '电子羊圈', type: 'website', locale: 'zh_CN' },
  twitter: { card: 'summary_large_image' },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN">
      <body className="flex min-h-screen flex-col bg-background font-sans antialiased">
        <QueryProvider>
          <SiteHeader />
          <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 md:px-10">{children}</main>
          <SiteFooter />
        </QueryProvider>
      </body>
    </html>
  );
}
