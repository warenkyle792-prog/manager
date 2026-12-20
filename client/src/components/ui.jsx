import { useEffect } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight } from 'lucide-react';

export function Spinner({ label = 'Loading…' }) {
  return <div className="empty"><span className="spinner"/> {label}</div>;
}

export function Empty({ message, action }) {
  return <div className="empty">{message}{action ? <div style={{ marginTop: 10 }}>{action}</div> : null}</div>;
}

export function ErrorBox({ message, onRetry }) {
  return (
    <div className="card" style={{ borderColor: '#5B1F24' }}>
      <div className="empty" style={{ color: '#FCA5A5' }}>⚠️ {message}</div>
      {onRetry && <div style={{ textAlign: 'center' }}><button className="btn btn-sm" onClick={onRetry}>Retry</button></div>}
    </div>
  );
}

export function StatusPill({ value }) {
  if (value === null || value === undefined || value === '') return <span className="status-pill">—</span>;
  const v = String(value);
  const cls =
    ['Active','Online','Paid','Completed','Confirmed'].includes(v) ? '' :
    ['Pending','Trial','Processing','Ready for Pickup','requested','Low Stock'].includes(v) ? 'pending' :
    ['Suspended','Cancelled','Failed','Out of Stock','refunded'].includes(v) ? 'suspended' :
    ['Refunded','refunded'].includes(v) ? 'suspended' : 'processing';
  return <span className={`status-pill ${cls}`}>{v}</span>;
}

export function ConfirmDialog({ open, title, message, confirmLabel = 'Confirm', danger = true, onConfirm, onCancel }) {
  if (!open) return null;
  return (
    <div className="modal-back" onClick={onCancel}>
      <div className="modal" style={{ maxWidth: 420 }} onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
          <div style={{ width: 40, height: 40, borderRadius: 10, background: danger ? '#2A1215' : '#1E2A1F', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
            <AlertTriangle size={20} color={danger ? '#FCA5A5' : '#86EFAC'}/>
          </div>
          <div>
            <h3 style={{ margin: '0 0 6px' }}>{title}</h3>
            <p style={{ margin: 0, color: 'var(--muted)', fontSize: 13.5, lineHeight: 1.6 }}>{message}</p>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 18 }}>
          <button className="btn" onClick={onCancel}>Cancel</button>
          <button className={`btn ${danger ? 'btn-danger' : 'btn-gold'}`} onClick={onConfirm}>{confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}

export function Pagination({ page, limit, total, onPage }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  if (pages <= 1) return null;
  return (
    <div className="pagination">
      <button className="btn btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft size={14}/> Prev</button>
      <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>Page {page} of {pages} · {total} records</span>
      <button className="btn btn-sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next <ChevronRight size={14}/></button>
    </div>
  );
}

export function Avatar({ name, color, size = 34 }) {
  const initials = String(name || '?').split(' ').map(s => s[0]).join('').slice(0, 2).toUpperCase();
  return (
    <div className="client-ico" style={{ background: color || '#2E2E35', width: size, height: size, fontSize: size * 0.36, fontWeight: 800, display: 'grid', placeItems: 'center', borderRadius: 9, flexShrink: 0 }}>
      {initials}
    </div>
  );
}

export function useToast() {
  // simple hook-less helper: pages manage their own toast state
  return null;
}

export function Toast({ message }) {
  if (!message) return null;
  return <div className="toast">✅ {message}</div>;
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="tabs">
      {tabs.map(t => (
        <button key={t.id} className={`tab ${value === t.id ? 'active' : ''}`} onClick={() => onChange(t.id)}>
          {t.label}{t.count !== undefined ? <span className="tab-count">{t.count}</span> : null}
        </button>
      ))}
    </div>
  );
}
