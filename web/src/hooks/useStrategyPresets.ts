import { useQuery } from '@tanstack/react-query';

import { API } from '@/api/client';

import {
  defaultStrategyPreset,
  type StrategyPreset,
} from '@/utils/strategyPresets';

export function useStrategyPresets(enabled: boolean) {
  const { data: dependencies, isError: filesError } = API.listFiles(
    'strategy',
    enabled,
  );
  const { data: opkgConfig, isPending: opkgPending } = API.fileContent(
    'nfqws2.conf-opkg',
    enabled,
  );
  const { data: catalog, isError: catalogError } = useQuery({
    queryKey: ['strategy-presets'],
    enabled,
    queryFn: async () => {
      const response = await fetch('/strategies/catalog.json');
      if (!response.ok) throw new Error('Failed to load strategies');
      return response.json() as Promise<{
        defaultPreset: StrategyPreset;
        presets: StrategyPreset[];
      }>;
    },
    staleTime: Infinity,
  });
  const defaultPreset = opkgPending
    ? undefined
    : (defaultStrategyPreset(opkgConfig?.content ?? '') ??
      catalog?.defaultPreset);
  const presets = catalog?.presets ?? [];

  return {
    files: dependencies?.files ?? [],
    presets:
      enabled && dependencies
        ? defaultPreset
          ? [defaultPreset, ...presets]
          : presets
        : undefined,
    catalogError: enabled && (catalogError || filesError),
  };
}
