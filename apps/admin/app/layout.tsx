import '@fontsource-variable/rubik';
import '@fontsource-variable/noto-sans-sc';
import '@fontsource/silkscreen/400.css';
import '@fontsource/silkscreen/700.css';
import '@sheepfold/ui/globals.css';
import { Toaster } from '@sheepfold/ui/components/sonner';
import { TooltipProvider } from '@sheepfold/ui/components/tooltip';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Nav } from '@/components/console/nav';

export const metadata: Metadata = {
  title: { default: '后台', template: '%s · 电子羊圈后台' },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN">
      <body className="font-sans antialiased">
        <TooltipProvider>
          <div className="flex min-h-svh bg-background max-md:flex-col">
            <Nav />
            <main className="min-w-0 flex-1 px-7 pt-6 pb-24 max-md:px-4 max-md:pt-4">
              {children}
            </main>
          </div>
          <Toaster theme="light" richColors position="top-center" />
        </TooltipProvider>
      </body>
    </html>
  );
}
