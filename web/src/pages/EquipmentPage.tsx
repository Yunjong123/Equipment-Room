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
        </div>
      </div>
    </>
  );
}
