import { API } from '@/api/client';
import type { CheckDetails } from '@/api/schema';

const FETCH_TIMEOUT = 3000;
const IMAGE_TIMEOUT = 2000;
const MAX_REQUESTS = 3;

export type RouterCheckResult = {
  ok: boolean;
  details: CheckDetails | null;
  requestFailed: boolean;
};

export type BrowserCheckResult = {
  ok: boolean;
  ms: number;
  method: 'fetch' | 'image' | null;
};

export type DomainCheckResult = {
  router: RouterCheckResult;
  browser: BrowserCheckResult;
};

const checkWithProxy = async (domain: string): Promise<RouterCheckResult> => {
  const { data, error } = await API.check(`https://${domain}`);
  if (error || data?.status !== 0) {
    return { ok: false, details: null, requestFailed: true };
  }
  if (!data.check) {
    return { ok: Boolean(data.result), details: null, requestFailed: false };
  }
  return { ok: data.result, details: data.check, requestFailed: false };
};

const checkWithFetch = async (domain: string) => {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort();
  }, FETCH_TIMEOUT);

  try {
    await fetch(`https://${domain}`, {
      method: 'HEAD',
      mode: 'no-cors',
      cache: 'no-store',
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
    });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timeoutId);
  }
};

const checkWithImage = async (domain: string) => {
  return new Promise<boolean>((resolve) => {
    const img = new Image();

    const timeoutId = setTimeout(() => {
      img.onerror = null;
      img.onload = null;
      resolve(false);
    }, IMAGE_TIMEOUT);

    img.onload = () => {
      clearTimeout(timeoutId);
      resolve(true);
    };

    img.onerror = () => {
      clearTimeout(timeoutId);
      resolve(false);
    };

    img.src = `https://${domain}/favicon.ico?t=${Date.now()}`;
  });
};

const checkWithBrowser = async (
  domain: string,
): Promise<BrowserCheckResult> => {
  const started = performance.now();
  if (await checkWithFetch(domain)) {
    return {
      ok: true,
      ms: Math.round(performance.now() - started),
      method: 'fetch',
    };
  }
  if (await checkWithImage(domain)) {
    return {
      ok: true,
      ms: Math.round(performance.now() - started),
      method: 'image',
    };
  }
  return {
    ok: false,
    ms: Math.round(performance.now() - started),
    method: null,
  };
};

export const checkDomain = async (
  domain: string,
): Promise<DomainCheckResult> => {
  const [router, browser] = await Promise.all([
    checkWithProxy(domain).catch(() => ({
      ok: false,
      details: null,
      requestFailed: true,
    })),
    checkWithBrowser(domain).catch(() => ({
      ok: false,
      ms: 0,
      method: null,
    })),
  ]);

  return { router, browser };
};

const domainPattern = /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

const parseDomain = (value: string) => {
  let domain = value.trim();
  if (!domain || domain.startsWith('#') || domain.startsWith('//')) {
    return null;
  }

  domain = domain
    .replace(/^(https?:\/\/)/i, '')
    .split('#')[0]
    .trim()
    .split('/')[0]
    .split(':')[0]
    .trim();

  if (domain && domainPattern.test(domain)) {
    return domain;
  }
  return null;
};

// List files keep treating www.example.com and example.com as one host,
// but only when stripping www. leaves a valid domain (www.com stays as is).
const stripWww = (domain: string) => {
  const stripped = domain.replace(/^www\./i, '');
  return stripped !== domain && domainPattern.test(stripped) ? stripped : domain;
};

export const parseListFile = (list: string) => {
  const lines = list.split('\n');
  const domains = new Set<string>();

  for (const line of lines) {
    const domain = parseDomain(line);
    if (domain) {
      domains.add(stripWww(domain));
    }
  }

  return Array.from(domains);
};

export const parseDomainsInput = (input: string) => {
  const domains = new Set<string>();

  for (const line of input.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//')) {
      continue;
    }
    const withoutComment = trimmed.split('#')[0].trim();
    for (const token of withoutComment.split(/[\s,;]+/)) {
      const domain = parseDomain(token);
      if (domain) {
        domains.add(domain);
      }
    }
  }

  return Array.from(domains);
};

export const checkDomains = (
  urls: string[],
  callback: (data: {
    url: string;
    result: DomainCheckResult;
    done: boolean;
  }) => void,
) => {
  let current = 0;
  let done = 0;
  let abort = false;

  const request = async () => {
    if (abort) {
      return;
    }
    const index = current++;
    if (index >= urls.length) {
      return;
    }
    const result = await checkDomain(urls[index]);
    if (abort) {
      return;
    }
    done++;

    callback({
      url: urls[index],
      result,
      done: done === urls.length,
    });

    if (!abort && current < urls.length) {
      void request();
    }
  };

  for (let i = 0; i < Math.min(MAX_REQUESTS, urls.length); i++) {
    void request();
  }

  return () => {
    abort = true;
  };
};
