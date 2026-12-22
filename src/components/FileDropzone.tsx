import React, { useRef, useState } from 'react';
import { FileImage, FileText, Plus, Upload, X } from 'lucide-react';
import {
  FILE_INPUT_ACCEPT,
  formatFileSize,
  MAX_TOTAL_UPLOAD_BYTES,
  MAX_UPLOAD_FILES,
  readUploadedFiles,
  UploadedSourceFile,
} from '../engine/fileUpload';

interface FileDropzoneProps {
  uploadedFiles: UploadedSourceFile[];
  disabled?: boolean;
  onFilesLoaded: (files: UploadedSourceFile[]) => void;
  onFileRemoved: (fileId: string) => void;
  onFileError: (message: string) => void;
}

export function FileDropzone({
  uploadedFiles,
  disabled = false,
  onFilesLoaded,
  onFileRemoved,
  onFileError,
}: FileDropzoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [reading, setReading] = useState(false);

  const processFiles = async (fileList: FileList | File[] | null | undefined) => {
    const files = fileList ? Array.from(fileList) : [];
    if (files.length === 0 || disabled) return;
    setReading(true);
    try {
      const loaded = await readUploadedFiles(files, uploadedFiles);
      onFilesLoaded(loaded);
    } catch (err) {
      onFileError(err instanceof Error ? err.message : 'Unable to read uploaded file(s).');
    } finally {
      setReading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    void processFiles(e.target.files);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (disabled) return;
    void processFiles(e.dataTransfer.files);
  };

  const totalSize = uploadedFiles.reduce((sum, f) => sum + f.sizeBytes, 0);
  const atLimit = uploadedFiles.length >= MAX_UPLOAD_FILES;

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled && !atLimit) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
      className="space-y-2"
    >
      <input
        ref={inputRef}
        id="report-file-upload"
        type="file"
        multiple
        accept={FILE_INPUT_ACCEPT}
        disabled={disabled || reading || atLimit}
        onChange={handleInputChange}
        className="sr-only"
        aria-label="Upload material datasheet files"
      />

      {uploadedFiles.length > 0 ? (
        <div
          className={`border transition-colors ${
            dragging ? 'border-blue-600 bg-blue-50/70' : 'border-blue-200 bg-blue-50/30'
          }`}
        >
          <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-blue-200/70 bg-blue-50/60">
            <span className="text-[11px] font-mono font-medium text-slate-700">
              {uploadedFiles.length} / {MAX_UPLOAD_FILES} file{uploadedFiles.length === 1 ? '' : 's'} attached ·{' '}
              {formatFileSize(totalSize)}
            </span>
            <button
              type="button"
              disabled={disabled || reading || atLimit}
              onClick={() => inputRef.current?.click()}
              className="text-[11px] font-medium text-blue-800 hover:underline disabled:text-slate-400 disabled:no-underline inline-flex items-center gap-1 whitespace-nowrap"
            >
              <Plus className="w-3 h-3" aria-hidden="true" />
              {reading ? 'Reading...' : atLimit ? 'Limit Reached' : 'Add Files'}
            </button>
          </div>

          <ul className="divide-y divide-blue-100 max-h-52 overflow-y-auto">
            {uploadedFiles.map((file) => (
              <li key={file.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  {file.kind === 'image' && file.previewDataUrl ? (
                    <img
                      src={file.previewDataUrl}
                      alt={`Preview of ${file.name}`}
                      className="w-8 h-8 object-cover border border-slate-300 shrink-0 bg-white"
                    />
                  ) : file.kind === 'image' ? (
                    <FileImage className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
                  ) : (
                    <FileText className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
                  )}

                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-900 truncate" title={file.name}>
                      {file.name}
                    </div>
                    <div className="text-[11px] font-mono text-slate-600 truncate">
                      {file.kind === 'document'
                        ? 'PDF attached'
                        : file.kind === 'image'
                          ? 'Image scan attached'
                          : 'Text loaded in editor'}{' '}
                      · {formatFileSize(file.sizeBytes)}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onFileRemoved(file.id)}
                  aria-label={`Remove uploaded file ${file.name}`}
                  className="p-1 text-slate-500 hover:text-rose-700 border border-transparent hover:border-rose-200 shrink-0"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div
          className={`flex items-center justify-between gap-3 px-3 py-2.5 border border-dashed transition-colors ${
            dragging
              ? 'border-blue-600 bg-blue-50/60'
              : 'border-slate-300 bg-slate-50/70 hover:border-slate-400'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Upload className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <div className="text-xs font-medium text-slate-800">
                {reading ? 'Reading files...' : 'Drop one or more datasheet or report files'}
              </div>
              <div className="text-[11px] font-mono text-slate-500 truncate">
                PDF, PNG/JPG/WebP scans, or TXT/MD/CSV/JSON · Up to {MAX_UPLOAD_FILES} files (
                {formatFileSize(MAX_TOTAL_UPLOAD_BYTES)} total)
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={disabled || reading}
            onClick={() => inputRef.current?.click()}
            className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 whitespace-nowrap shrink-0"
          >
            Upload Files
          </button>
        </div>
      )}
    </div>
  );
}
