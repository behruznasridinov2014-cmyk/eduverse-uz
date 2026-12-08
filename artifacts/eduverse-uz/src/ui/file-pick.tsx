import { forwardRef } from 'react';
import { Upload } from 'lucide-react';

/** A file field in EDUVERSE style instead of the browser's «Выберите файл · Файл не выбран». */
export const FilePick = forwardRef<HTMLInputElement, {
  accept?: string;
  file: File | null;
  onPick: (file: File | null) => void;
  title: string;
  hint: string;
  disabled?: boolean;
}>(function FilePick({ accept, file, onPick, title, hint, disabled }, ref) {
  return (
    <label className="ev-file">
      <span className="ev-file-icon"><Upload size={18} /></span>
      <span className="ev-file-text">
        <b>{file ? file.name : title}</b>
        <small>{file ? `${(file.size / 1024 / 1024).toFixed(1)} MB` : hint}</small>
      </span>
      <input ref={ref} type="file" accept={accept} disabled={disabled} onChange={(event) => onPick(event.target.files?.[0] ?? null)} />
    </label>
  );
});
