import { useState, type FormEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Booking, BookingDetails } from '../../../shared/types.ts';
import { label } from '../../../shared/domain.ts';
import { request, post } from '../api';
import { useAuth } from '../auth';
import { useSettings } from '../hooks';
import {
  Badge,
  DisplayDate,
  Empty,
  ErrorNotice,
  History,
  Loading,
  PageHeading,
  Pager
} from '../components/ui';
import { IssueComposer } from './Issues';

export function BookingsPage({ staff = false }: { staff?: boolean }) {
  const auth = useAuth();
  const [search, setSearch] = useSearchParams();
  const allowed = !staff || auth.user?.role === 'staff';
  const query = useQuery({
    queryKey: ['bookings', staff ? 'staff' : 'mine', search.toString()],
    enabled: allowed,
    queryFn: ({ signal }) => request<{ items: Booking[]; hasMore: boolean }>(
      `${staff ? '/staff' : ''}/bookings?${search}`,
      { signal }
    ),
  });
  if (!allowed) return <Empty title="Staff access is required" />;
  function filter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const next = new URLSearchParams();
    for (const key of ['status', 'date', 'overdue']) if (form.get(key)) next.set(key, String(form.get(key)));
    setSearch(next);
  }
  return (
    <>
      <PageHeading
        eyebrow={staff ? 'Staff desk' : 'Your activity'}
        title={staff ? 'Reservations and loans' : 'My reservations'}
      />
      <form className="filter-bar" onSubmit={filter} key={search.toString()}>
        <label>
          Status
          <select name="status" defaultValue={search.get('status') || ''}>
            <option value="">All statuses</option>
            {['reserved', 'checked_out', 'returned', 'cancelled', 'no_show'].map((status) => (
              <option value={status} key={status}>{label(status)}</option>
            ))}
          </select>
        </label>
        <label>
          Covers date
          <input type="date" name="date" defaultValue={search.get('date') || ''} />
        </label>
        <label className="check-label">
          <input
            type="checkbox"
            name="overdue"
            value="true"
            defaultChecked={search.get('overdue') === 'true'}
          />
          Overdue only
        </label>
        <div className="filter-actions">
          <button className="primary">Apply</button>
          <button type="button" onClick={() => setSearch({})}>Clear</button>
        </div>
      </form>
      <ErrorNotice error={query.error} retry={() => void query.refetch()} />
      {query.isPending && <Loading />}
      {query.data && (!query.data.items.length ? (
        <Empty title="No reservations found">
          <p>Try a different filter or browse the equipment catalog.</p>
          <Link to="/">Browse equipment</Link>
        </Empty>
      ) : (
        <>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Equipment</th>
                  {staff && <th>Borrower</th>}
                  <th>Dates</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {query.data.items.map((booking) => (
                  <tr key={booking.id}>
                    <td>
                      <strong>{booking.equipment_name}</strong>
                      <span className="table-sub">{booking.asset_tag}</span>
                    </td>
                    {staff && <td>
                      {booking.borrower_name}
                      <span className="table-sub">{booking.borrower_email}</span>
                    </td>}
                    <td>
                      <DisplayDate value={booking.start_date} />
                      <span className="table-sub">through <DisplayDate value={booking.end_date} /></span>
                    </td>
                    <td>
                      <Badge value={booking.status} />
                      {booking.overdue && <span className="status-warning">Overdue</span>}
                      {booking.blocked && <span className="status-warning">Checkout blocked</span>}
                    </td>
                    <td><Link to={`/bookings/${booking.id}`}>Open reservation</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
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

export function BookingPage() {
  const { id } = useParams();
  const auth = useAuth();
  const settings = useSettings();
  const query = useQuery({
    queryKey: ['bookings', id],
    queryFn: ({ signal }) => request<BookingDetails>(`/bookings/${id}`, { signal })
  });
  if (!query.data) return query.isPending ? <Loading /> : <ErrorNotice error={query.error} retry={() => void query.refetch()} />;
  const { booking, events } = query.data;
  return (
    <>
      <Link className="back-link" to={auth.user?.role === 'staff' ? '/staff/bookings' : '/bookings'}>Back to reservations</Link>
      <PageHeading eyebrow={booking.asset_tag} title={booking.equipment_name}>
        <Badge value={booking.status} />
      </PageHeading>
      <ErrorNotice error={query.error} retry={() => void query.refetch()} />
      {booking.overdue && <p className="notice">This item is overdue. Contact the club desk to arrange its return.</p>}
      {booking.blocked && (
        <p className="notice">This item cannot be checked out yet. Staff need to check its current loan, condition, and open reports.</p>
      )}
      <div className="detail-layout">
        <div>
          <section className="panel">
            <h2>Reservation</h2>
            <dl className="facts">
              <div>
                <dt>Borrower</dt>
                <dd>{booking.borrower_name}</dd>
              </div>
              <div>
                <dt>Pickup date</dt>
                <dd><DisplayDate value={booking.start_date} /></dd>
              </div>
              <div>
                <dt>Return date</dt>
                <dd><DisplayDate value={booking.end_date} /></dd>
              </div>
              <div>
                <dt>Purpose</dt>
                <dd className="preserve-text">{booking.purpose}</dd>
              </div>
            </dl>
            {booking.cancellation_reason && <p className="notice">{booking.cancellation_reason}</p>}
            <Link to={`/equipment/${booking.equipment_id}`}>View equipment</Link>
          </section>
          {['checked_out', 'returned'].includes(booking.status) && (
            <section className="panel">
              <h2>Report a condition issue</h2>
              <IssueComposer equipmentId={booking.equipment_id} bookingId={booking.id} />
            </section>
          )}
          <section className="panel">
            <h2>Activity</h2>
            <History events={events} />
          </section>
        </div>
        <aside>
          {settings.data && <BookingActions booking={booking} today={settings.data.today} />}
        </aside>
      </div>
    </>
  );
}

function BookingActions({ booking, today }: { booking: Booking; today: string }) {
  const auth = useAuth();
  const client = useQueryClient();
  const [notes, setNotes] = useState('');
  const [condition, setCondition] = useState<'ready' | 'maintenance'>('ready');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const staff = auth.user?.role === 'staff';
  async function act(action: string) {
    const question: Record<string, string> = {
      cancel: 'Cancel this reservation and release its dates?',
      checkout: 'Has the borrower collected this item?',
      return: 'Has this item been returned to the desk?',
      'no-show': 'Mark this pickup as missed and release its dates?',
    };
    if (!window.confirm(question[action])) return;
    setBusy(true);
    setError(null);
    try {
      await post(
        `/bookings/${booking.id}/${action}`,
        {
          expectedVersion: booking.version,
          notes,
          ...(action === 'return' ? { returnCondition: condition } : {})
        }
      );
      setNotes('');
      await Promise.all([
        client.invalidateQueries({ queryKey: ['bookings'] }),
        client.invalidateQueries({ queryKey: ['equipment'] }),
        client.invalidateQueries({ queryKey: ['summary'] }),
        client.invalidateQueries({ queryKey: ['issues'] })
      ]);
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }
  const finished = !['reserved', 'checked_out'].includes(booking.status);
  return (
    <section className="panel">
      <h2>{staff ? 'Desk actions' : 'Manage reservation'}</h2>
      {finished ? (
        <p>This reservation is closed.</p>
      ) : (
        <fieldset disabled={busy}>
          {staff && (
            <label>
              Desk notes
              <textarea rows={3} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </label>
          )}
          {staff && booking.status === 'checked_out' && (
            <>
              <label>
                Condition at return
                <select value={condition} onChange={(e) => setCondition(e.target.value as typeof condition)}>
                  <option value="ready">Ready for use</option>
                  <option value="maintenance">Needs maintenance</option>
                </select>
              </label>
              {condition === 'maintenance' && (
                <p className="muted small">Describe the issue in the desk notes. A condition report will be created.</p>
              )}
              <button className="primary full-width" onClick={() => void act('return')}>Confirm return</button>
            </>
          )}
          {booking.status === 'reserved' && (
            <div className="button-stack">
              {staff && (
                <button
                  className="primary"
                  disabled={booking.start_date !== today || booking.blocked}
                  onClick={() => void act('checkout')}
                >Check out equipment</button>
              )}
              {(staff || booking.start_date >= today) && <button onClick={() => void act('cancel')}>Cancel reservation</button>}
              {staff && booking.start_date <= today && <button onClick={() => void act('no-show')}>Mark missed pickup</button>}
              {!staff && booking.start_date < today && <p>Contact staff about this missed pickup.</p>}
              {staff && (
                <p className="muted small">Cancellations and missed pickups require a desk note. Checkout is allowed only on the pickup date.</p>
              )}
            </div>
          )}
          {!staff && booking.status === 'checked_out' && <p>Return the item to the club desk. Staff will confirm the return.</p>}
        </fieldset>
      )}
      <ErrorNotice
        error={error}
        retry={() => void client.invalidateQueries({ queryKey: ['bookings', booking.id] })}
      />
    </section>
  );
}
