import { useMemo } from 'react';

import { API } from '@/api/client';

import { parseVersion, useReleases, type Version } from '@/hooks/useReleases';

export function compareVersions(current: Version, latest: Version) {
  const v1 = latest[0] - current[0];
  const v2 = latest[1] - current[1];
  const v3 = latest[2] - current[2];
  if (v1) return v1 > 0;
  if (v2) return v2 > 0;
  if (v3) return v3 > 0;
  return false;
}

type UseStatusResult = {
  status: boolean;
  nfqws2: boolean;
  service: boolean;
  version?: Version;
  anonym: boolean;
  webVersion?: Version;
  latest?: Version;
  webLatest?: Version;
  url?: string;
  webUrl?: string;
  isPending: boolean;
};

export const useStatus = (): UseStatusResult => {
  const { data: status, isPending, isError } = API.status();

  const { latest } = useReleases('nfqws');
  const { latest: latestWeb } = useReleases('web');

  return useMemo(() => {
    if (!isError && !isPending && status?.status === 0) {
      const current = parseVersion(status.version);
      const currentWeb = parseVersion(process.env.APP_VERSION);

      return {
        status: true,
        nfqws2: status.nfqws2,
        service: status.service,
        version: current,
        anonym: status.anonym,
        webVersion: currentWeb,
        latest: latest?.version,
        webLatest: latestWeb?.version,
        url: latest?.url,
        webUrl: latestWeb?.url,
        isPending,
      };
    }

    return {
      status: isError || isPending,
      nfqws2: true,
      service: false,
      anonym: true,
      isPending,
    };
  }, [isError, isPending, latest, latestWeb, status]);
};
