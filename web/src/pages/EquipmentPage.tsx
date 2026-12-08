import { useState, useRef, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { EquipmentDetails, Equipment, ClubSettings } from '../../../shared/types.ts';
import { addDays, label } from '../../../shared/domain.ts';
import { request, post } from '../api';
import { useAuth } from '../auth';
import { useSettings, useUnsaved } from '../hooks';
import { Badge, ErrorNotice, Loading, PageHeading, History, DisplayDate } from '../components/ui';
import { Photos } from '../components/Photos';
import { IssueComposer } from './Issues';

export function EquipmentPage() {
  const { id } = useParams();
  const auth = useAuth();
  const settings = useSettings();
  const query = useQuery({
    queryKey: ['equipment', id],
    queryFn: ({ signal }) => request<EquipmentDetails>(`/equipment/${id}`, { signal })
  });
  if (!query.data) return query.isPending ? <Loading /> : <ErrorNotice error={query.error} retry={() => void query.refetch()} />;
  const { equipment, photos, reservedDates, events } = query.data;
  const staff = auth.user?.role === 'staff';
  return (
    <>
      <Link className="back-link" to="/">Back to equipment</Link>
      <PageHeading
        eyebrow={`${label(equipment.category)} / ${equipment.asset_tag}`}
        title={equipment.name}
      >
        {staff && <Link className="button" to={`/staff/equipment/${id}/edit`}>Edit equipment</Link>}
      </PageHeading>
      <ErrorNotice error={query.error} retry={() => void query.refetch()} />
      <div className="detail-layout">
        <div>
          <section className="panel">
            <div className="section-heading">
              <h2>Equipment details</h2>
              <Badge value={equipment.condition} />
            </div>
            <p className="preserve-text">{equipment.description}</p>
            <dl className="facts">
              <div>
                <dt>Asset tag</dt>
                <dd>{equipment.asset_tag}</dd>
              </div>
              <div>
                <dt>Pickup location</dt>
                <dd>{equipment.location}</dd>
              </div>
              <div>
                <dt>Current loan</dt>
                <dd>
                  {equipment.overdue ? 'Overdue' : equipment.checked_out ? 'Checked out' : 'At the club'}
                </dd>
              </div>
            </dl>
            {equipment.condition_notes && <p className="notice">{equipment.condition_notes}</p>}
            {!!equipment.open_issues && (
              <p className="notice">{equipment.open_issues} open condition report(s). New reservations and checkout are paused.</p>
            )}
            <Photos equipmentId={equipment.id} photos={photos} canUpload={staff} canDelete={staff} />
          </section>
          <section className="panel">
            <h2>Reserved dates</h2>
            <p className="muted">The item is unavailable on these dates. Borrower details are not shown.</p>
            {!reservedDates.length ? (
              <p>No upcoming reservations.</p>
            ) : (
              <div className="date-chips">
                {reservedDates.map((day) => (
                  <span key={day.start_date}><DisplayDate value={day.start_date} /></span>
                ))}
              </div>
            )}
          </section>
          {staff && (
            <section className="panel">
              <h2>Report a condition issue</h2>
              <IssueComposer equipmentId={equipment.id} />
            </section>
          )}
          {staff && <section className="panel">
            <h2>Activity</h2>
            <History events={events} />
          </section>}
        </div>
        <aside>
          {settings.data ? <ReservationForm equipment={equipment} settings={settings.data} /> : <Loading />}
        </aside>
      </div>
    </>
  );
}

function ReservationForm({ equipment, settings }: { equipment: Equipment; settings: ClubSettings }) {
  const navigate = useNavigate();
  const client = useQueryClient();
  const [start, setStart] = useState(settings.today);
  const [end, setEnd] = useState(settings.today);
  const [purpose, setPurpose] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [dirty, setDirty] = useState(false);
  const requestIdentity = useRef({ payload: '', id: crypto.randomUUID() });
  useUnsaved(dirty && !busy);
  const blocked = equipment.condition !== 'ready' || equipment.overdue || equipment.open_issues > 0;
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const input = { equipmentId: equipment.id, startDate: start, endDate: end, purpose: purpose.trim() };
    const payload = JSON.stringify(input);
    if (requestIdentity.current.payload !== payload) requestIdentity.current = { payload, id: crypto.randomUUID() };
    try {
      const result = await post<{ id: string }>('/bookings', { ...input, requestId: requestIdentity.current.id });
      setDirty(false);
      await client.invalidateQueries({ queryKey: ['equipment'] });
      await client.invalidateQueries({ queryKey: ['bookings'] });
      navigate(`/bookings/${result.id}`);
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel reservation-panel">
      <h2>Reserve this item</h2>
      {blocked ? (
        <p className="notice">This item cannot be reserved right now. Ask the club staff about its availability.</p>
      ) : (
        <form onSubmit={submit} onChange={() => setDirty(true)}>
          <fieldset disabled={busy}>
            <label>
              Pickup date
              <input
                required
                type="date"
                min={settings.today}
                max={addDays(settings.today, settings.bookingHorizonDays)}
                value={start}
                onChange={(e) => {
                  setStart(e.target.value);
                  if (e.target.value > end) setEnd(e.target.value);
                }}
              />
            </label>
            <label>
              Return date
              <input
                required
                type="date"
                min={start || settings.today}
                max={start ? addDays(start, settings.maxLoanDays - 1) : undefined}
                value={end}
                onChange={(e) => setEnd(e.target.value)}
              />
            </label>
            <label>
              What is it for?
              <textarea
                required
                maxLength={500}
                rows={3}
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                placeholder="For example, filming an interview for class"
              />
            </label>
            <p className="muted small">Collect on the pickup date and return by the end of the return date. Dates use {settings.timeZone}.</p>
            <ErrorNotice error={error} />
            <button className="primary full-width" type="submit">
              {busy ? 'Reserving...' : 'Reserve equipment'}
            </button>
          </fieldset>
        </form>
      )}
    </section>
  );
}
