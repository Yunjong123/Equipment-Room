import type { ReactNode } from 'react';
import type { AuditEvent } from '../../../shared/types.ts';
import { label } from '../../../shared/domain.ts';
import { useSettings } from '../hooks';

export function ErrorNotice({ error, retry }: { error: unknown; retry?: () => void }) {
  if (!error) return null;
  return (
    <div className="error" role="alert">
      {error instanceof Error ? error.message : String(error)}
      {retry && <button type="button" className="text-button" onClick={retry}>Reload latest</button>}
    </div>
  );
}
export function Loading() {
  return (
    <p className="muted" role="status">Loading...</p>
  );
}
export function Badge({ value }: { value: string }) {
  return (
    <span className={`badge badge-${value}`}>{label(value)}</span>
  );
}
export function PageHeading(
  { eyebrow, title, children }: { eyebrow?: string; title: string; children?: ReactNode }
) {
  return (
    <header className="page-heading">
      <div>
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
      </div>
      {children}
    </header>
  );
}
export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <h2>{title}</h2>
      {children}
    </div>
  );
}
export function Pager(
  { page, hasMore, onChange }: { page: number; hasMore: boolean; onChange: (page: number) => void }
) {
  if (page === 1 && !hasMore) return null;
  return (
    <nav className="pager" aria-label="Pagination">
      <button disabled={page === 1} onClick={() => onChange(page - 1)}>Previous</button>
      <span>Page {page}</span>
      <button disabled={!hasMore} onClick={() => onChange(page + 1)}>Next</button>
    </nav>
  );
}
export function DisplayDate({ value }: { value: string }) {
  const parts = value.slice(0, 10).split('-').map(Number);
  const display = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12)));
  return (
    <time dateTime={value}>{display}</time>
  );
}
export function History({ events }: { events: AuditEvent[] }) {
  const settings = useSettings();
  if (!events.length) return (
    <p className="muted">No activity recorded yet.</p>
  );
  return (
    <ol className="history">
      {events.map((event) => (
        <li key={event.id}>
          <div>
            <strong>{label(event.action)}</strong>
            <span>{event.actor_name}</span>
          </div>
          <time dateTime={event.created_at}>
            {new Intl.DateTimeFormat(
              'en-US',
              {
                dateStyle: 'medium',
                timeStyle: 'short',
                timeZone: settings.data?.timeZone || 'America/New_York',
              }
            ).format(new Date(event.created_at))}
          </time>
          {typeof event.details.notes === 'string' && event.details.notes && <p>{event.details.notes}</p>}
          {typeof event.details.resolution === 'string' && <p>{event.details.resolution}</p>}
        </li>
      ))}
    </ol>
  );
}
