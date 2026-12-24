import { Box, MenuItem, TextField } from '@mui/material';

import { FormEditor } from '@/components/FormEditor';

import { useTranslation } from '@/hooks/useTranslation';

import { strategyBaseOptions } from '@/utils/strategyOptions';
import {
  normalizeStrategy,
  type StrategyKey,
  type StrategyPreset,
} from '@/utils/strategyPresets';

export const StrategyEditor = ({
  field,
  label,
  value,
  presets,
  files,
  onChange,
  onSelect,
}: {
  field: StrategyKey;
  label: string;
  value: string;
  presets?: StrategyPreset[];
  files: string[];
  onChange: (value: string) => void;
  onSelect: (preset: StrategyPreset) => void;
}) => {
  const { t } = useTranslation();
  const groups = new Map<string, { preset: StrategyPreset; names: string[] }>();
  for (const preset of presets ?? []) {
    const args = normalizeStrategy(preset.args[field]);
    const name =
      preset.id === 'default' ? t('form.strategy_default') : preset.name;
    const group = groups.get(args);
    if (group) {
      group.names.push(name);
    } else {
      groups.set(args, { preset, names: [name] });
    }
  }
  const selected = groups.get(normalizeStrategy(value))?.preset;
  return (
    <Box
      sx={{ display: 'flex', flexDirection: 'column', width: '100%', gap: 2 }}
    >
      {presets && (
        <TextField
          select
          slotProps={{
            select: { displayEmpty: true },
            inputLabel: { shrink: true },
          }}
          fullWidth
          label={label}
          value={selected?.id ?? ''}
          onChange={(event) => {
            const preset = presets.find(
              (item) => item.id === event.target.value,
            );
            if (preset) {
              onSelect(preset);
            }
          }}
        >
          <MenuItem value="" disabled>
            {t('form.strategy_manual')}
          </MenuItem>
          {!presets.some((preset) => preset.id === 'default') && (
            <MenuItem value="default" disabled>
              {t('form.strategy_default')}
            </MenuItem>
          )}
          {[...groups.values()].map(({ preset, names }) => {
            const missing = strategyBaseOptions(preset.base, preset.args[field])
              .map(
                (option) => option.match(/@.*\/([\w.-]+\.(?:bin|lua))$/)?.[1],
              )
              .filter((name) => name && !files.includes(name));
            return (
              <MenuItem
                key={preset.id}
                value={preset.id}
                disabled={missing.length > 0}
                sx={{ whiteSpace: 'normal' }}
              >
                {names.join(', ')}
                {missing.length > 0 &&
                  t('form.strategy_missing', { files: missing.join(', ') })}
              </MenuItem>
            );
          })}
        </TextField>
      )}
      <FormEditor label={label} value={value} onChange={onChange} />
    </Box>
  );
};
