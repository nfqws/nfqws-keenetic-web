import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Snackbar } from '@mui/material';
import { createFileRoute, notFound } from '@tanstack/react-router';

import { API } from '@/api/client';

import { mainTabsValues } from '@/types/types';

import { App } from '@/components/App';
import { Editor } from '@/components/Editor';
import { Error404 } from '@/components/Error404';

import { useAppStore } from '@/store/useAppStore';

import { useFileNames } from '@/hooks/useFileNames';
import { useTranslation } from '@/hooks/useTranslation';

import { getFileTypeForTab } from '@/utils/getFileTypeForTab';

export const Route = createFileRoute('/$tab/{-$filename}')({
  component: RouteComponent,
  notFoundComponent: Error404,
  params: {
    parse: (params) => {
      if (!mainTabsValues.includes(params.tab)) {
        throw notFound();
      }
      return params;
    },
  },
});

function RouteComponent() {
  const { tab, filename } = Route.useParams();

  const {
    findFile,
    isPending: isPendingNames,
    files,
  } = useFileNames(getFileTypeForTab(tab));

  const currentFile = !filename
    ? files[0]?.name
    : findFile(filename)
      ? filename
      : false;

  const { setNeedSave, setOnSave, needSave, auth } = useAppStore();

  const { data: originalContent, isPending } = API.fileContent(
    currentFile,
    auth && Boolean(currentFile),
  );

  const { t } = useTranslation();
  const [failedFile, setFailedFile] = useState<string>();
  const fileInfo = findFile(currentFile);

  const [content, setContent] = useState<string | undefined>();
  const contentRef = useRef<string | undefined>(undefined);

  const onSave = useCallback(async () => {
    if (!needSave || !currentFile) {
      return;
    }

    const text = contentRef.current;
    if (text === undefined) {
      return;
    }

    setFailedFile(undefined);
    try {
      const { data } = await API.saveFile(currentFile, text);
      if (data?.status === 0) {
        void API.invalidateFileContent(currentFile);
        setNeedSave(false);
        return;
      }
    } catch {
      // Keep the draft available for another save.
    }
    setFailedFile(currentFile);
  }, [currentFile, needSave, setNeedSave]);

  useEffect(() => {
    contentRef.current = content;
  }, [content]);

  useEffect(() => {
    setNeedSave(false);
  }, [currentFile, setNeedSave, tab]);

  useEffect(() => {
    setOnSave(onSave);
  }, [onSave, setOnSave]);

  return (
    <App>
      <Snackbar open={Boolean(failedFile && failedFile === currentFile)}>
        <Alert severity="error" onClose={() => setFailedFile(undefined)}>
          {t(
            currentFile === 'nfqws2.conf'
              ? 'form.save_error'
              : 'editor.save_error',
          )}
        </Alert>
      </Snackbar>
      {fileInfo && (
        <Editor
          value={originalContent?.content ?? ''}
          type={fileInfo.type}
          readonly={
            isPending ||
            isPendingNames ||
            fileInfo?.type === 'log' ||
            fileInfo?.type === 'lua'
          }
          onChange={(value, changed) => {
            setNeedSave(changed);
            setContent(value);
          }}
          onSave={onSave}
          sx={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
        />
      )}
    </App>
  );
}
