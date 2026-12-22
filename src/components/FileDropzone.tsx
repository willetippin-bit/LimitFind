import React, { useRef, useState } from 'react';
import { FileImage, FileText, Upload, X } from 'lucide-react';
import {
  FILE_INPUT_ACCEPT,
  formatFileSize,
  readUploadedFile,
  UploadedSourceFile,
} from '../engine/fileUpload';

interface FileDropzoneProps {
  uploadedFile: UploadedSourceFile | null;
  disabled?: boolean;
  onFileLoaded: (file: UploadedSourceFile, extractedText?: string) => void;
  onFileRemoved: () => void;
  onFileError: (message: string) => void;
}

export function FileDropzone({
  uploadedFile,
  disabled = false,
  onFileLoaded,
  onFileRemoved,
  onFileError,
}: FileDropzoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [reading, setReading] = useState(false);

  const processFile = async (file: File | undefined) => {
    if (!file || disabled) return;
    setReading(true);
    try {
      const result = await readUploadedFile(file);
      onFileLoaded(result.uploadedFile, result.extractedText);
    } catch (err) {
      onFileError(err instanceof Error ? err.message : 'Unable to read uploaded file.');
    } finally {
      setReading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    void processFile(e.target.files?.[0]);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (disabled) return;
    void processFile(e.dataTransfer.files?.[0]);
  };

  return (
    <div className="space-y-2">
      <input
        ref={inputRef}
        id="report-file-upload"
        type="file"
        accept={FILE_INPUT_ACCEPT}
        disabled={disabled || reading}
        onChange={handleInputChange}
        className="sr-only"
        aria-label="Upload material datasheet file"
      />

      {uploadedFile ? (
        <div className="flex items-center justify-between gap-3 px-3 py-2.5 border border-blue-200 bg-blue-50/40">
          <div className="flex items-center gap-2.5 min-w-0">
            {uploadedFile.kind === 'image' && uploadedFile.previewDataUrl ? (
              <img
                src={uploadedFile.previewDataUrl}
                alt={`Preview of ${uploadedFile.name}`}
                className="w-9 h-9 object-cover border border-slate-300 shrink-0 bg-white"
              />
            ) : uploadedFile.kind === 'image' ? (
              <FileImage className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
            ) : (
              <FileText className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
            )}

            <div className="min-w-0">
              <div className="text-xs font-medium text-slate-900 truncate" title={uploadedFile.name}>
                {uploadedFile.name}
              </div>
              <div className="text-[11px] font-mono text-slate-600 truncate">
                {uploadedFile.kind === 'document'
                  ? 'PDF attached for AI extraction'
                  : uploadedFile.kind === 'image'
                    ? 'Datasheet scan attached for AI extraction'
                    : 'Text file loaded into editor'}{' '}
                · {formatFileSize(uploadedFile.sizeBytes)}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={disabled || reading}
              onClick={() => inputRef.current?.click()}
              className="text-[11px] font-medium text-blue-800 hover:underline whitespace-nowrap"
            >
              Replace
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={onFileRemoved}
              aria-label={`Remove uploaded file ${uploadedFile.name}`}
              className="p-1 text-slate-500 hover:text-rose-700 border border-transparent hover:border-rose-200"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!disabled) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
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
                {reading ? 'Reading file...' : 'Drop a datasheet or report file'}
              </div>
              <div className="text-[11px] font-mono text-slate-500 truncate">
                PDF, PNG/JPG/WebP scan, or TXT/MD/CSV/JSON · Max 10 MB
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={disabled || reading}
            onClick={() => inputRef.current?.click()}
            className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 whitespace-nowrap shrink-0"
          >
            Upload File
          </button>
        </div>
      )}
    </div>
  );
}
