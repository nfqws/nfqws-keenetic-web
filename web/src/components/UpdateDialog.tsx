import { useState } from 'react';
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  LinearProgress,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';

import { API } from '@/api/client';
import type { InstallPackageRequest } from '@/api/schema';

import { Editor } from '@/components/Editor';
import { Trans } from '@/components/Trans';

import { useReleases } from '@/hooks/useReleases';
import { useTranslation } from '@/hooks/useTranslation';

type PackageTarget = InstallPackageRequest['package'];

const PackageVersionSelect = ({
  target,
  name,
  current,
  installing,
  onInstall,
}: {
  target: PackageTarget;
  name: string;
  current: string;
  installing: boolean;
  onInstall: (target: PackageTarget, version: string) => void;
}) => {
  const { t } = useTranslation();
  const [selected, setSelected] = useState('');
  const {
    data: releases,
    latest: latestRelease,
    isPending,
    isError,
    refetch,
  } = useReleases(target);
  const versions = releases?.map((release) => release.version.join('.'));
  const latest = latestRelease?.version.join('.');
  const version = versions?.includes(selected)
    ? selected
    : (latest ?? versions?.[0] ?? '');

  return (
    <Stack spacing={1.5}>
      <Typography variant="subtitle1">{name}</Typography>
      <Typography variant="body2" color="text.secondary">
        {t('packages.current', { version: current })}
      </Typography>
      {isPending && <LinearProgress />}
      {isError && (
        <Alert
          severity="error"
          action={
            <Button disabled={installing} onClick={() => void refetch()}>
              {t('packages.retry')}
            </Button>
          }
        >
          {t('packages.load_error')}
        </Alert>
      )}
      {!isPending && !isError && versions?.length === 0 && (
        <Alert severity="info">{t('packages.empty')}</Alert>
      )}
      {!!versions?.length && (
        <Stack direction="row" spacing={1} alignItems="center">
          <TextField
            select
            fullWidth
            label={t('packages.version')}
            value={version}
            onChange={(event) => setSelected(event.target.value)}
            disabled={installing || isError}
          >
            {releases?.map((release) => {
              const value = release.version.join('.');
              return (
                <MenuItem key={value} value={value}>
                  {value}
                  {release.prerelease
                    ? ' (beta)'
                    : value === latest
                      ? ' (latest)'
                      : ''}
                </MenuItem>
              );
            })}
          </TextField>
          <Button
            variant="outlined"
            disabled={installing || isPending || isError || !version}
            onClick={() => onInstall(target, version)}
          >
            {t('packages.install')}
          </Button>
        </Stack>
      )}
      {target === 'nfqws' && !!version && version !== latest && (
        <Alert severity="warning">{t('packages.description')}</Alert>
      )}
    </Stack>
  );
};

export const UpdateDialog = ({ onClose }: { onClose: VoidFunction }) => {
  const { t } = useTranslation();
  const { data: status } = API.status();
  const [installing, setInstalling] = useState(false);
  const [output, setOutput] = useState<string | null>(null);
  const serviceName = status?.nfqws2 ? 'nfqws2-keenetic' : 'nfqws-keenetic';

  const install = async (target: PackageTarget, version: string) => {
    setInstalling(true);
    const title = `> ${target === 'web' ? 'nfqws-keenetic-web' : serviceName} ${version}`;
    try {
      const { data } = await API.installPackage(target, version);
      const interrupted = target === 'web' && !data;
      const lines = [...(data?.output ?? [])];
      if (data?.status !== 0) {
        lines.unshift(
          t(
            interrupted ? 'packages.web_interrupted' : 'packages.install_error',
          ),
        );
      } else if (lines.length === 0) {
        lines.push(t('packages.success'));
      }
      setOutput([title, ...lines].join('\n'));
    } catch {
      setOutput(
        `${title}\n${t(target === 'web' ? 'packages.web_interrupted' : 'packages.install_error')}`,
      );
    } finally {
      setInstalling(false);
    }
  };

  return (
    <Dialog
      open
      onClose={installing || output !== null ? undefined : onClose}
      maxWidth="sm"
      fullWidth
    >
      <DialogTitle>
        <Trans i18nKey="packages.title" />
      </DialogTitle>
      <DialogContent>
        {output !== null ? (
          <Paper
            variant="outlined"
            sx={{ display: 'flex', maxHeight: '70svh' }}
          >
            <Editor type="log" value={output} readonly />
          </Paper>
        ) : (
          <Stack spacing={2} sx={{ pt: 1 }}>
            <PackageVersionSelect
              target="nfqws"
              name={serviceName}
              current={status?.version ?? '—'}
              installing={installing}
              onInstall={install}
            />
            <Divider />
            <PackageVersionSelect
              target="web"
              name="nfqws-keenetic-web"
              current={process.env.APP_VERSION ?? '—'}
              installing={installing}
              onInstall={install}
            />
            {installing && <LinearProgress />}
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        {output !== null ? (
          <Button onClick={() => window.location.reload()}>
            {t('packages.reload')}
          </Button>
        ) : (
          <Button onClick={onClose} disabled={installing}>
            {t('common.close')}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
};
