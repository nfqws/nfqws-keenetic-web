import { useCallback, useMemo, useRef, useState } from 'react';
import BlockIcon from '@mui/icons-material/Block';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  LinearProgress,
  Link,
  Paper,
  Tab,
  Tabs,
  TextField,
  Typography,
  type DialogProps,
} from '@mui/material';

import { API } from '@/api/client';
import type { CheckDetails } from '@/api/schema';

import { useAppStore } from '@/store/useAppStore';

import { useTranslation } from '@/hooks/useTranslation';

import {
  checkDomains,
  parseDomainsInput,
  parseListFile,
  type DomainCheckResult,
} from '@/utils/checkDomain';

type CheckSource = 'list' | 'custom';
type StepState = 'ok' | 'fail' | 'skip' | 'na';

const stageRank: Record<CheckDetails['stage'], number> = {
  invalid: -1,
  dns: 0,
  tcp: 1,
  tls: 2,
  http: 3,
  done: 4,
};

const formatBytes = (bytes: number, truncated: boolean) => {
  const value =
    bytes >= 1024
      ? `${(bytes / 1024).toFixed(bytes >= 10240 ? 0 : 1)} KB`
      : `${bytes} B`;
  return truncated ? `${value}+` : value;
};

const StepBadge = ({
  label,
  state,
  text,
}: {
  label: string;
  state: StepState;
  text?: string;
}) => {
  const mark = state === 'ok' ? '✓' : state === 'fail' ? '✗' : '—';
  return (
    <Box
      component="span"
      sx={(theme) => {
        const tone =
          state === 'ok'
            ? theme.palette.success.main
            : state === 'fail'
              ? theme.palette.error.main
              : theme.palette.divider;
        return {
          display: 'inline-flex',
          alignItems: 'center',
          px: 0.75,
          py: 0.25,
          borderRadius: 1,
          border: '1px solid',
          borderColor:
            state === 'ok' || state === 'fail'
              ? `color-mix(in srgb, ${tone} 45%, ${theme.palette.background.default})`
              : theme.palette.divider,
          color: state === 'ok' || state === 'fail' ? tone : 'text.disabled',
          fontFamily: theme.typography.mono.fontFamily,
          fontSize: 11,
          lineHeight: 1.4,
          whiteSpace: 'nowrap',
        };
      }}
    >
      {label} {mark}
      {text ? ` ${text}` : ''}
    </Box>
  );
};

const RouterDetails = ({ details }: { details: CheckDetails }) => {
  const { t } = useTranslation();
  const rank = stageRank[details.stage];
  const state = (order: number): StepState =>
    rank > order ? 'ok' : rank === order ? 'fail' : 'skip';

  if (details.stage === 'invalid') {
    return (
      <Typography
        sx={{
          fontSize: 12,
          color: 'error.main',
          overflowWrap: 'anywhere',
        }}
      >
        {details.error || t('check_domains.error')}
      </Typography>
    );
  }

  const dnsState = state(0);
  const tcpState = state(1);
  const tlsState: StepState = details.tls_ok === null ? 'na' : state(2);
  const httpState = state(3);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
      <Box
        sx={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 0.5,
        }}
      >
        <StepBadge
          label="DNS"
          state={dnsState}
          text={dnsState === 'ok' ? `${details.timings.dns_ms} ms` : undefined}
        />
        <StepBadge
          label="TCP"
          state={tcpState}
          text={tcpState === 'ok' ? `${details.timings.tcp_ms} ms` : undefined}
        />
        <StepBadge
          label="TLS"
          state={tlsState}
          text={
            tlsState === 'ok' && details.timings.tls_ms !== null
              ? `${details.timings.tls_ms} ms`
              : undefined
          }
        />
        <StepBadge
          label="HTTP"
          state={httpState}
          text={
            httpState === 'ok'
              ? `${details.http_code ?? ''} ${details.timings.http_ms} ms`.trim()
              : httpState === 'fail' && details.http_code !== null
                ? String(details.http_code)
                : undefined
          }
        />
      </Box>

      <Box
        sx={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 1,
          fontFamily: (theme) => theme.typography.mono.fontFamily,
          fontSize: 11,
          color: 'text.secondary',
        }}
      >
        {details.ip && <span>IP {details.ip}</span>}
        <span>{formatBytes(details.bytes, details.truncated)}</span>
        <span>{details.timings.total_ms} ms</span>
      </Box>

      {details.error && (
        <Typography
          sx={{
            fontSize: 12,
            color: 'error.main',
            overflowWrap: 'anywhere',
          }}
        >
          {t('check_domains.error')}: {details.error}
        </Typography>
      )}
    </Box>
  );
};

export const CheckDomainsDialog = ({
  open,
  onClose,
}: {
  open: boolean;
  onClose: VoidFunction;
}) => {
  const { checkDomainsList, auth } = useAppStore();
  const { t } = useTranslation();
  const { data: list } = API.fileContent(checkDomainsList, auth);

  const [source, setSource] = useState<CheckSource>('list');
  const [customInput, setCustomInput] = useState('');
  const [result, setResult] = useState<
    Record<string, DomainCheckResult | null>
  >({});
  const [checking, setChecking] = useState(false);

  const checkDomainsRef = useRef<VoidFunction | null>(null);

  const listDomains = useMemo(
    () => parseListFile(list?.content ?? ''),
    [list?.content],
  );
  const customDomains = useMemo(
    () => parseDomainsInput(customInput),
    [customInput],
  );
  const domains = source === 'list' ? listDomains : customDomains;

  let available = 0;
  let blocked = 0;
  for (const domain of domains) {
    const entry = result[domain];
    if (!entry) {
      continue;
    }
    if (entry.router.ok || entry.browser.ok) {
      available++;
    } else {
      blocked++;
    }
  }
  const completed = available + blocked;

  const progress = domains.length
    ? Math.round((completed / domains.length) * 100)
    : 0;
  const customInputInvalid =
    source === 'custom' &&
    customInput.trim().length > 0 &&
    !customDomains.length;

  const startCheck = useCallback(() => {
    if (!domains.length) {
      return;
    }
    checkDomainsRef.current?.();
    const initial: Record<string, DomainCheckResult | null> = {};
    for (const domain of domains) {
      initial[domain] = null;
    }
    setResult(initial);
    setChecking(true);

    checkDomainsRef.current = checkDomains(
      domains,
      ({ url, result: domainResult, done }) => {
        setResult((prev) => ({ ...prev, [url]: domainResult }));
        if (done) {
          checkDomainsRef.current = null;
          setChecking(false);
        }
      },
    );
  }, [domains]);

  const stopCheck = useCallback(() => {
    checkDomainsRef.current?.();
    checkDomainsRef.current = null;
    setChecking(false);
  }, []);

  const closeDialog = useCallback(() => {
    stopCheck();
    onClose();
  }, [onClose, stopCheck]);

  const handleClose: DialogProps['onClose'] = useCallback(
    (_: unknown, reason: string) => {
      if (reason === 'backdropClick') {
        return;
      }
      closeDialog();
    },
    [closeDialog],
  );

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      maxWidth="sm"
      fullWidth
      scroll="paper"
      disableEscapeKeyDown
    >
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        {t('check_domains.title')}
        <IconButton onClick={closeDialog} sx={{ ml: 'auto' }}>
          <CloseIcon />
        </IconButton>
      </DialogTitle>

      <DialogContent
        sx={{
          p: 2,
          display: 'flex',
          flexDirection: 'column',
          maxHeight: '70svh',
        }}
      >
        <Tabs
          value={source}
          onChange={(_, value: CheckSource) => {
            if (checking) {
              return;
            }
            setSource(value);
            setResult({});
          }}
          variant="fullWidth"
          sx={{ mb: 1.5, minHeight: 36 }}
        >
          <Tab
            value="list"
            disabled={checking}
            label={t('check_domains.source_list', { name: checkDomainsList })}
            sx={{ minHeight: 36, fontSize: 13 }}
          />
          <Tab
            value="custom"
            disabled={checking}
            label={t('check_domains.source_custom')}
            sx={{ minHeight: 36, fontSize: 13 }}
          />
        </Tabs>

        {source === 'custom' && (
          <TextField
            label={t('check_domains.custom_label')}
            placeholder={t('check_domains.custom_placeholder')}
            helperText={
              customInputInvalid
                ? t('check_domains.custom_empty')
                : t('check_domains.custom_helper')
            }
            error={customInputInvalid}
            value={customInput}
            onChange={(event) => {
              setCustomInput(event.target.value);
              setResult({});
            }}
            disabled={checking}
            multiline
            minRows={3}
            maxRows={6}
            fullWidth
            size="small"
            sx={{
              mb: 1.5,
              '& textarea': {
                fontFamily: (theme) => theme.typography.mono.fontFamily,
                fontSize: 13,
              },
            }}
          />
        )}

        <Paper
          variant="outlined"
          sx={{
            p: 2,
            borderRadius: 2,
            bgcolor: 'background.default',
            backgroundImage: 'none',
          }}
        >
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: '1fr auto',
              rowGap: 0.75,
              columnGap: 2,
              fontFamily: (theme) => theme.typography.mono.fontFamily,
              fontSize: 13,
              lineHeight: 1.5,
            }}
          >
            <Typography
              component="div"
              sx={{ color: 'text.secondary', fontSize: 13 }}
            >
              {t('check_domains.list')}
            </Typography>
            <Typography
              component="div"
              sx={{ fontWeight: 700, fontSize: 13 }}
              textAlign="right"
            >
              {source === 'list'
                ? checkDomainsList
                : t('check_domains.source_custom')}
            </Typography>

            <Typography
              component="div"
              sx={{ color: 'text.secondary', fontSize: 13 }}
            >
              {t('check_domains.total')}
            </Typography>
            <Typography
              component="div"
              sx={{ fontWeight: 700, fontSize: 13 }}
              textAlign="right"
            >
              {domains.length}
            </Typography>

            <Typography
              component="div"
              sx={{ color: 'text.secondary', fontSize: 13 }}
            >
              {t('check_domains.available')}
            </Typography>
            <Typography
              component="div"
              sx={{ fontWeight: 700, fontSize: 13, color: 'success.main' }}
              textAlign="right"
            >
              {available}
            </Typography>

            <Typography
              component="div"
              sx={{ color: 'text.secondary', fontSize: 13 }}
            >
              {t('check_domains.blocked')}
            </Typography>
            <Typography
              component="div"
              sx={{ fontWeight: 700, fontSize: 13, color: 'error.main' }}
              textAlign="right"
            >
              {blocked}
            </Typography>
          </Box>

          <Box sx={{ display: 'flex', alignItems: 'center', mt: 0.8 }}>
            <Box sx={{ width: '100%', mr: 1 }}>
              <LinearProgress
                variant="determinate"
                value={progress}
                color="inherit"
              />
            </Box>
            <Box sx={{ minWidth: 35 }}>
              <Typography
                variant="body2"
                sx={{ color: 'text.primary', fontWeight: 700, fontSize: 13 }}
                textAlign="right"
              >
                {progress}%
              </Typography>
            </Box>
          </Box>
        </Paper>

        <Box
          sx={{
            mt: 1,
            overflow: 'auto',
          }}
        >
          {domains.map((domain) => {
            const entry = result[domain] ?? null;
            const accessible = entry
              ? entry.router.ok || entry.browser.ok
              : null;

            return (
              <Paper
                key={domain}
                variant="outlined"
                sx={(theme) => ({
                  mb: 1,
                  borderRadius: 2,
                  backgroundColor:
                    accessible === true
                      ? `color-mix(in srgb, ${theme.palette.success.main} 5%, ${theme.palette.background.default})`
                      : accessible === false
                        ? `color-mix(in srgb, ${theme.palette.error.main} 5%, ${theme.palette.background.default})`
                        : theme.palette.background.default,
                  borderColor:
                    accessible === true
                      ? `color-mix(in srgb, ${theme.palette.success.main} 50%, ${theme.palette.background.default})`
                      : accessible === false
                        ? `color-mix(in srgb, ${theme.palette.error.main} 50%, ${theme.palette.background.default})`
                        : theme.palette.divider,
                })}
              >
                <Box
                  sx={{
                    px: 1.5,
                    py: 1,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 2,
                  }}
                >
                  <Link
                    href={`https://${domain}/`}
                    target="_blank"
                    underline="none"
                    color="text.primary"
                    sx={{
                      fontFamily: (theme) => theme.typography.mono.fontFamily,
                      fontSize: 13,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      '&:hover': {
                        color: 'primary.main',
                      },
                    }}
                  >
                    {domain}
                  </Link>

                  <Box
                    sx={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 0.75,
                    }}
                  >
                    {accessible === true && (
                      <CheckIcon fontSize="small" color="success" />
                    )}
                    {accessible === false && (
                      <BlockIcon fontSize="small" color="error" />
                    )}
                  </Box>
                </Box>

                {entry && (
                  <Box
                    sx={{
                      px: 1.5,
                      pb: 1.25,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 0.75,
                    }}
                  >
                    <Box
                      sx={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: 1,
                      }}
                    >
                      <Typography
                        component="span"
                        sx={{
                          minWidth: 60,
                          fontSize: 12,
                          lineHeight: '22px',
                          color: 'text.secondary',
                        }}
                      >
                        {t('check_domains.router')}
                      </Typography>
                      <Box sx={{ flex: 1, minWidth: 0 }}>
                        {entry.router.details ? (
                          <RouterDetails details={entry.router.details} />
                        ) : (
                          <Typography
                            sx={{
                              fontSize: 12,
                              lineHeight: '22px',
                              color: entry.router.ok
                                ? 'success.main'
                                : 'error.main',
                            }}
                          >
                            {entry.router.requestFailed
                              ? t('check_domains.request_failed')
                              : entry.router.ok
                                ? '✓'
                                : '✗'}
                          </Typography>
                        )}
                      </Box>
                    </Box>

                    <Box
                      sx={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 1,
                      }}
                    >
                      <Typography
                        component="span"
                        sx={{
                          minWidth: 60,
                          fontSize: 12,
                          color: 'text.secondary',
                        }}
                      >
                        {t('check_domains.browser')}
                      </Typography>
                      <Typography
                        component="span"
                        sx={{
                          fontFamily: (theme) =>
                            theme.typography.mono.fontFamily,
                          fontSize: 12,
                          color: entry.browser.ok
                            ? 'success.main'
                            : 'error.main',
                        }}
                      >
                        {entry.browser.ok ? '✓' : '✗'} {entry.browser.ms} ms
                      </Typography>
                    </Box>
                  </Box>
                )}
              </Paper>
            );
          })}
        </Box>
      </DialogContent>

      <DialogActions sx={{ p: 2, pb: 2 }}>
        {!checking ? (
          <Button
            onClick={startCheck}
            variant="contained"
            fullWidth
            disabled={!domains.length}
          >
            {t('common.start')}
          </Button>
        ) : (
          <Button
            onClick={stopCheck}
            color="error"
            variant="contained"
            fullWidth
          >
            {t('common.stop')}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
};
