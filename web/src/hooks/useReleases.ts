import { useConfig } from '@/config/useConfig';
import { useQuery } from '@tanstack/react-query';

import { API } from '@/api/client';

export type Version = [number, number, number];

export const parseVersion = (version: string | undefined | null): Version => {
  const match =
    version &&
    version.match(/^v?([0-9]+)\.([0-9]+)\.([0-9]+)(?:-r?\d+(?:\.\d+)*)?$/);
  return match
    ? [Number(match[1]), Number(match[2]), Number(match[3])]
    : [0, 0, 0];
};

type Release = {
  tag_name: string;
  html_url: string;
  draft: boolean;
  prerelease: boolean;
};

export const useReleases = (target: 'nfqws' | 'web') => {
  const { data: status, isPending, isError } = API.status();
  const { updateUrl, webUpdateUrl } = useConfig(status?.nfqws2 ?? false);
  const url = target === 'web' ? webUpdateUrl : updateUrl;

  const query = useQuery({
    queryKey: ['releases', url],
    enabled: status?.status === 0 && !isPending && !isError,
    staleTime: 60 * 60 * 1000,
    gcTime: 60 * 60 * 1000,
    refetchOnMount: true,
    queryFn: async () => {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`GitHub releases: HTTP ${response.status}`);
      }

      const releases: Release[] = await response.json();
      return releases
        .filter(
          (release) =>
            !release.draft && /^v\d+\.\d+\.\d+$/.test(release.tag_name),
        )
        .map((release) => ({
          version: parseVersion(release.tag_name),
          prerelease: release.prerelease,
          url: release.html_url,
        }))
        .sort(
          (a, b) =>
            b.version[0] - a.version[0] ||
            b.version[1] - a.version[1] ||
            b.version[2] - a.version[2],
        );
    },
  });

  return {
    ...query,
    latest: query.data?.find((release) => !release.prerelease),
  };
};
