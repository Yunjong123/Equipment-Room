import { useState, useRef, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Photo } from '../../../shared/types.ts';
import { MAX_UPLOAD_BYTES } from '../../../shared/domain.ts';
import { request } from '../api';
import { useSettings } from '../hooks';
import { ErrorNotice } from './ui';

export function Photos(
  { photos, equipmentId, issueId, canUpload = false, canDelete = false }: {
    photos: Photo[];
    equipmentId: string;
    issueId?: string;
    canUpload?: boolean;
    canDelete?: boolean;
  }
) {
  const client = useQueryClient();
  const settings = useSettings();
  const uploadLimit = settings.data?.maxUploadBytes ?? MAX_UPLOAD_BYTES;
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState('');
  const uploadId = useRef(crypto.randomUUID());
  const fileInput = useRef<HTMLInputElement>(null);
  async function upload(event: FormEvent) {
    event.preventDefault();
    if (!file) return;
    setError(null);
    setNotice('');
    if (file.size > uploadLimit) {
      setError(new Error(`Photos must be no larger than ${uploadLimit / (1024 * 1024)} MiB.`));
      return;
    }
    setBusy(true);
    try {
      const body = new FormData();
      body.append('file', file);
      body.append('uploadId', uploadId.current);
      if (issueId) body.append('issueId', issueId);
      await request(`/equipment/${equipmentId}/photos`, { method: 'POST', body });
      setFile(null);
      uploadId.current = crypto.randomUUID();
      if (fileInput.current) fileInput.current.value = '';
      setNotice('Photo saved.');
      await client.invalidateQueries({ queryKey: issueId ? ['issues'] : ['equipment'] });
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }
  async function remove(id: string) {
    if (!window.confirm('Remove this catalog photo?')) return;
    setError(null);
    setBusy(true);
    try {
      await request(`/photos/${id}`, { method: 'DELETE' });
      await client.invalidateQueries({ queryKey: ['equipment'] });
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      {!!photos.length && (
        <div className="photo-grid">
          {photos.map((photo, index) => (
            <figure key={photo.id}>
              <a href={`/api/photos/${photo.id}`} target="_blank" rel="noreferrer">
                <img src={`/api/photos/${photo.id}`} alt={`Equipment photo ${index + 1}`} loading="lazy" />
              </a>
              <figcaption>Photo {index + 1}{canDelete && (
                <button
                  disabled={busy}
                  type="button"
                  className="text-button"
                  onClick={() => void remove(photo.id)}
                >Remove</button>
              )}</figcaption>
            </figure>
          ))}
        </div>
      )}
      {canUpload && photos.length < 3 && (
        <form onSubmit={upload} className="upload-form">
          <label>
            Add a photo
            <input
              ref={fileInput}
              disabled={busy}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(event) => {
                setFile(event.target.files?.[0] || null);
                uploadId.current = crypto.randomUUID();
                setError(null);
                setNotice('');
              }}
            />
          </label>
          <p className="muted small">JPEG, PNG, or WebP. Up to {uploadLimit / (1024 * 1024)} MiB each, 3 photos total. Location metadata is removed from the stored copy.</p>
          {file && (
            <button disabled={busy} type="submit">
              {busy ? 'Uploading...' : error ? 'Retry upload' : 'Upload photo'}
            </button>
          )}
        </form>
      )}
      <ErrorNotice error={error} />
      {notice && <p role="status" className="success">{notice}</p>}
    </div>
  );
}
