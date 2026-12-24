import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import { useConfig } from '@/config/useConfig';
import {
  Alert,
  Box,
  Checkbox,
  FormControl,
  FormControlLabel,
  FormGroup,
  InputLabel,
  MenuItem,
  Select,
  TextField,
  type SelectChangeEvent,
} from '@mui/material';
import { createFileRoute } from '@tanstack/react-router';
import { shallow } from 'zustand/shallow';

import { API } from '@/api/client';

import { App } from '@/components/App';
import { Error404 } from '@/components/Error404';
import { FormEditor } from '@/components/FormEditor';
import { StrategyEditor } from '@/components/StrategyEditor';

import { useAppStore } from '@/store/useAppStore';

import { compareVersions, useStatus } from '@/hooks/useStatus';
import { useStrategyPresets } from '@/hooks/useStrategyPresets';
import { useTranslation } from '@/hooks/useTranslation';

import {
  formatConfig,
  parseConfig,
  type NfqwsConfig,
} from '@/utils/configParser';
import {
  applyStrategyPreset,
  exceedsPortLimit,
  strategyKeys,
} from '@/utils/strategyPresets';

export const Route = createFileRoute('/')({
  component: RouteComponent,
  notFoundComponent: Error404,
});

function RouteComponent() {
  const { nfqws2, version } = useStatus();
  const supportsPresets =
    nfqws2 && !!version && compareVersions([1, 5, 0], version);
  const { confFile } = useConfig(nfqws2);
  const { auth } = useAppStore();
  const { data: originalConfig, isPending } = API.fileContent(confFile, auth);
  const { setNeedSave, needSave, setOnSave } = useAppStore();
  const { presets, files, catalogError } = useStrategyPresets(
    supportsPresets && auth === true,
  );
  const { t } = useTranslation();
  const [saveError, setSaveError] = useState(false);
  const [originalConfigParsed, setOriginalConfigParsed] =
    useState<NfqwsConfig | null>(null);
  const [form, setForm] = useState<NfqwsConfig | null>(null);

  const originalConfigRef = useRef<string | null>(null);
  const formRef = useRef<NfqwsConfig | null>(null);
  const needSaveRef = useRef<boolean>(false);

  useEffect(() => {
    originalConfigRef.current = originalConfig?.content ?? null;
    formRef.current = form;
    needSaveRef.current = needSave;
  }, [originalConfig?.content, form, needSave]);

  const onSave = useCallback(async () => {
    if (!needSaveRef.current) {
      return;
    }

    const oc = originalConfigRef.current;
    const f = formRef.current;
    if (!oc || !f) {
      return;
    }

    if (nfqws2) {
      const invalid = (['TCP_PORTS', 'UDP_PORTS'] as const).find((key) =>
        exceedsPortLimit(f[key]),
      );
      if (invalid) {
        document.getElementById(invalid)?.focus();
        return;
      }
    }
    const newConfig = formatConfig(oc, f);
    if (oc !== newConfig) {
      setSaveError(false);
      let data;
      try {
        ({ data } = await API.saveFile(confFile, newConfig));
      } catch {
        setSaveError(true);
        return;
      }
      if (data?.status === 0) {
        void API.invalidateFileContent(confFile);
        setNeedSave(false);
      } else {
        setSaveError(true);
      }
    }
  }, [confFile, nfqws2, setNeedSave, setSaveError]);

  useEffect(() => {
    if (originalConfig?.content) {
      const parsed = parseConfig(originalConfig.content);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setOriginalConfigParsed(parsed);
      setForm(parsed);
    }
  }, [originalConfig?.content]);

  useEffect(() => {
    setNeedSave(false);
  }, [setNeedSave]);

  useEffect(() => {
    setOnSave(onSave);
  }, [onSave, setOnSave]);

  if (isPending || !originalConfigParsed || !form) {
    return <App />;
  }

  const updateForm = (next: NfqwsConfig) => {
    setForm(next);
    setNeedSave(!shallow(next, originalConfigParsed));
  };

  const changeHandler =
    (key: keyof NfqwsConfig, isCheckbox = false) =>
    (
      e:
        | ChangeEvent<HTMLTextAreaElement | HTMLInputElement>
        | SelectChangeEvent
        | string,
    ) => {
      let value: string | boolean;
      if (typeof e === 'string') {
        value = e;
      } else {
        const target = e.target as Omit<HTMLInputElement, 'checked'> & {
          checked?: boolean;
        };
        value = isCheckbox ? Boolean(target.checked) : target.value;
      }

      updateForm({ ...form, [key]: value });
    };

  return (
    <App>
      <Box
        flex={1}
        sx={{
          position: 'relative',
          display: 'flex',
          overflowY: 'auto',
        }}
      >
        <FormGroup
          sx={{
            px: 'max(15px, 1.6vh)',
            pt: 3,
            pb: 2,
            gap: 4,
            width: '100%',
            flex: 1,
            position: 'absolute',
            '& .MuiInputBase-root': {
              fontFamily: (theme) => theme.typography.mono.fontFamily,
              fontSize: 14,
            },
            '& .MuiInputBase-input': {
              fontFamily: (theme) => theme.typography.mono.fontFamily,
              fontSize: 13,
            },
            '& .MuiFormLabel-root': {
              fontSize: 13,
            },
            '& .MuiFormControlLabel-label': {
              fontSize: 14,
            },
            '& .MuiInputLabel-shrink': {
              transform: 'translate(14px, -9px) scale(0.95)',
            },
          }}
        >
          <TextField
            id="ISP_INTERFACE"
            label={t('form.ISP_INTERFACE')}
            fullWidth
            value={form.ISP_INTERFACE}
            onChange={changeHandler('ISP_INTERFACE')}
            spellCheck={false}
          />

          {nfqws2 && (
            <FormEditor
              label={t('form.NFQWS_BASE_ARGS')}
              value={form.NFQWS_BASE_ARGS}
              onChange={changeHandler('NFQWS_BASE_ARGS')}
            />
          )}

          {catalogError && (
            <Alert severity="error">{t('form.strategy_load_error')}</Alert>
          )}
          {presets && presets.length > 0 && (
            <Alert severity="info">{t('form.strategy_help')}</Alert>
          )}
          {saveError && <Alert severity="error">{t('form.save_error')}</Alert>}
          {strategyKeys.map((key) => (
            <StrategyEditor
              key={key}
              field={key}
              label={t(`form.${key}`)}
              value={form[key]}
              presets={presets}
              files={files}
              onChange={changeHandler(key)}
              onSelect={(preset) =>
                updateForm(applyStrategyPreset(form, key, preset))
              }
            />
          ))}

          <FormEditor
            label={t('form.NFQWS_ARGS_IPSET')}
            value={form.NFQWS_ARGS_IPSET}
            onChange={changeHandler('NFQWS_ARGS_IPSET')}
          />

          <FormControl fullWidth>
            <InputLabel>{t('form.NFQWS_EXTRA_ARGS')}</InputLabel>
            <Select
              id="NFQWS_EXTRA_ARGS"
              label={t('form.NFQWS_EXTRA_ARGS')}
              value={form.NFQWS_EXTRA_ARGS}
              fullWidth
              sx={{ minWidth: 120 }}
              onChange={changeHandler('NFQWS_EXTRA_ARGS')}
            >
              <MenuItem value="MODE_AUTO">Auto</MenuItem>
              <MenuItem value="MODE_LIST">List</MenuItem>
              <MenuItem value="MODE_ALL">All</MenuItem>
            </Select>
          </FormControl>
          <TextField
            id="TCP_PORTS"
            label={t('form.TCP_PORTS')}
            minRows={2}
            fullWidth
            error={nfqws2 && exceedsPortLimit(form.TCP_PORTS)}
            helperText={
              nfqws2 && exceedsPortLimit(form.TCP_PORTS) && t('form.port_limit')
            }
            value={form.TCP_PORTS}
            onChange={changeHandler('TCP_PORTS')}
            spellCheck={false}
          />
          <TextField
            id="UDP_PORTS"
            label={t('form.UDP_PORTS')}
            minRows={2}
            fullWidth
            error={nfqws2 && exceedsPortLimit(form.UDP_PORTS)}
            helperText={
              nfqws2 && exceedsPortLimit(form.UDP_PORTS) && t('form.port_limit')
            }
            value={form.UDP_PORTS}
            onChange={changeHandler('UDP_PORTS')}
            spellCheck={false}
          />
          <TextField
            id="POLICY_NAME"
            label={t('form.POLICY_NAME')}
            fullWidth
            value={form.POLICY_NAME}
            onChange={changeHandler('POLICY_NAME')}
            spellCheck={false}
          />
          <FormControlLabel
            label={t('form.POLICY_EXCLUDE')}
            control={
              <Checkbox
                id="POLICY_EXCLUDE"
                checked={form.POLICY_EXCLUDE}
                onChange={changeHandler('POLICY_EXCLUDE', true)}
              />
            }
            sx={{ mt: '-1em' }}
          />
          <FormControlLabel
            label={t('form.IPV6_ENABLED')}
            control={
              <Checkbox
                id="IPV6_ENABLED"
                checked={form.IPV6_ENABLED}
                onChange={changeHandler('IPV6_ENABLED', true)}
              />
            }
            sx={{ mt: '-1em' }}
          />
          <FormControlLabel
            label={t('form.LOG_LEVEL')}
            control={
              <Checkbox
                id="LOG_LEVEL"
                checked={form.LOG_LEVEL}
                onChange={changeHandler('LOG_LEVEL', true)}
              />
            }
            sx={{ mt: '-1em' }}
          />
        </FormGroup>
      </Box>
    </App>
  );
}
