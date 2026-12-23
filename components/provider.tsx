'use client';
import dynamic from 'next/dynamic';
import { RootProvider } from 'fumadocs-ui/provider/next';
import { type ReactNode } from 'react';

const SearchDialog = dynamic(() => import('@/components/search'), { ssr: false });

export function Provider({ children }: { children: ReactNode }) {
  return (
    <RootProvider
      search={{ SearchDialog }}
      i18n={{
        translations: {
          'Search(search trigger)': 'Search',
          'Search(search dialog)': 'Search',
        },
      }}
    >
      {children}
    </RootProvider>
  );
}
