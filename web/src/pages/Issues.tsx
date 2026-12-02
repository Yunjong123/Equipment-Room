import { useState, useRef, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Issue } from '../../../shared/types.ts';
import { request, post } from '../api';
import { useAuth } from '../auth';
import { Badge, Empty, ErrorNotice, Loading, PageHeading, Pager } from '../components/ui';
import { Photos } from '../components/Photos';

export function IssueComposer({ equipmentId, bookingId }: { equipmentId: string; bookingId?: string }) {
  const client = useQueryClient();
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [created, setCreated] = useState(false);
  const identity = useRef({ description: '', id: crypto.randomUUID() });
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setCreated(false);
    if (description.trim() !== identity.current.description) identity.current = { description: description.trim(), id: crypto.randomUUID() };
    try {
      await post(
        '/issues',
        {
          equipmentId,
          ...(bookingId ? { bookingId } : {}),
          description: description.trim(),
          requestId: identity.current.id
        }
      );
      setDescription('');
      setCreated(true);
      identity.current = { description: '', id: crypto.randomUUID() };
      await Promise.all([
        client.invalidateQueries({ queryKey: ['issues'] }),
        client.invalidateQueries({ queryKey: ['equipment'] }),
        client.invalidateQueries({ queryKey: ['bookings'] }),
        client.invalidateQueries({ queryKey: ['summary'] })
      ]);
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit}>
      <fieldset disabled={busy}>
        <label>
          What did you notice?
          <textarea
            required
            rows={3}
            maxLength={2000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
        <p className="muted small">Describe the problem. New reservations and checkout are paused until staff resolve the report.</p>
        <ErrorNotice error={error} />
        <button type="submit">{busy ? 'Saving...' : 'Submit condition report'}</button>
        {created && (
          <p className="success" role="status">Report saved. <Link to="/issues">Open condition reports to add photos.</Link></p>
        )}
      </fieldset>
    </form>
  );
}

export function IssuesPage() {
  const auth = useAuth();
  const [search, setSearch] = useSearchParams();
  const query = useQuery({
    queryKey: ['issues', search.toString()],
    queryFn: ({ signal }) => request<{ items: Issue[]; hasMore: boolean }>(`/issues?${search}`, { signal }),
  });
  return (
    <>
      <PageHeading
        eyebrow={auth.user?.role === 'staff' ? 'Staff desk' : 'Your reports'}
        title="Condition reports"
      />
      <p className="page-description">Review reported problems and their resolutions. Closing a report does not mark equipment as ready; staff update its condition separately.</p>
      <div className="filter-bar">
        <label>
          Status
          <select
            value={search.get('status') || ''}
            onChange={(e) => {
              const next = new URLSearchParams(search);
              next.delete('page');
              if (e.target.value) next.set('status', e.target.value); else next.delete('status');
              setSearch(next);
            }}
          >
            <option value="">All reports</option>
            <option value="open">Open</option>
            <option value="resolved">Resolved</option>
          </select>
        </label>
        {search.get('equipmentId') && <button onClick={() => setSearch({})}>Clear equipment filter</button>}
      </div>
      <ErrorNotice error={query.error} retry={() => void query.refetch()} />
      {query.isPending && <Loading />}
      {query.data && (!query.data.items.length ? (
        <Empty title="No condition reports">
          <p>Reports can be added from a loan. Staff can also add one from an equipment page.</p>
        </Empty>
      ) : (
        <>
          <div className="issues-list">
            {query.data.items.map((issue) => <IssueCard key={issue.id} issue={issue} staff={auth.user?.role === 'staff'} />)}
          </div>
          <Pager
            page={Number(search.get('page') || 1)}
            hasMore={query.data.hasMore}
            onChange={(page) => {
              const next = new URLSearchParams(search);
              next.set('page', String(page));
              setSearch(next);
            }}
          />
        </>
      ))}
    </>
  );
}

function IssueCard({ issue, staff }: { issue: Issue; staff: boolean }) {
  const client = useQueryClient();
  const [resolution, setResolution] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  async function resolve(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await post(`/issues/${issue.id}/resolve`, { expectedVersion: issue.version, resolution });
      setResolution('');
      await Promise.all([
        client.invalidateQueries({ queryKey: ['issues'] }),
        client.invalidateQueries({ queryKey: ['equipment'] }),
        client.invalidateQueries({ queryKey: ['bookings'] }),
        client.invalidateQueries({ queryKey: ['summary'] })
      ]);
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="panel">
      <div className="section-heading">
        <div>
          <p className="eyebrow">{issue.asset_tag}</p>
          <h2><Link to={`/equipment/${issue.equipment_id}`}>{issue.equipment_name}</Link></h2>
        </div>
        <Badge value={issue.status} />
      </div>
      <p className="muted">Reported by {issue.reporter_name}</p>
      <p className="preserve-text">{issue.description}</p>
      <Photos
        photos={issue.photos}
        equipmentId={issue.equipment_id}
        issueId={issue.id}
        canUpload={issue.status === 'open'}
      />
      {issue.status === 'resolved' && (
        <div className="resolution">
          <h3>Resolution</h3>
          <p className="preserve-text">{issue.resolution}</p>
        </div>
      )}
      {staff && issue.status === 'open' && (
        <form onSubmit={resolve}>
          <fieldset disabled={busy}>
            <label>
              Resolution
              <textarea
                required
                maxLength={2000}
                rows={3}
                value={resolution}
                onChange={(e) => setResolution(e.target.value)}
              />
            </label>
            <ErrorNotice error={error} />
            <button type="submit">{busy ? 'Saving...' : 'Resolve report'}</button>
          </fieldset>
        </form>
      )}
    </article>
  );
}
