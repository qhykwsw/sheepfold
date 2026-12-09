'use client';

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@sheepfold/ui/components/tabs';
import type { ReactNode } from 'react';

export function BodyTabs({ translated, original }: { translated: ReactNode; original: ReactNode }) {
  return (
    <Tabs defaultValue="zh">
      <TabsList>
        <TabsTrigger value="zh">中文</TabsTrigger>
        <TabsTrigger value="original">原文</TabsTrigger>
      </TabsList>
      <TabsContent value="zh" className="pt-4">
        {translated}
      </TabsContent>
      <TabsContent value="original" className="pt-4">
        {original}
      </TabsContent>
    </Tabs>
  );
}
