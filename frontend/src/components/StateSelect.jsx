import { STATE_OPTIONS } from '../utils/gstStates';

// GST state picker: value is the 2-digit state code. `locked` (e.g. set by a GSTIN) shows it but can't change it.
export default function StateSelect({ value, onChange, required, locked, className = '', placeholder = 'Select state' }) {
  return (
    <select className={`input ${className}`} value={value || ''} onChange={(e) => onChange(e.target.value)} required={required} disabled={locked}>
      <option value="">{placeholder}</option>
      {STATE_OPTIONS.map((s) => <option key={s.code} value={s.code}>{s.name} ({s.code})</option>)}
    </select>
  );
}
