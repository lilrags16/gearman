import { Wrench } from 'lucide-react';

export default function Logo({ compact = false }) {
  return (
    <div className={`brand ${compact ? 'brand--compact' : ''}`} aria-label="Gearman">
      <span className="brand__mark" aria-hidden="true">
        <Wrench size={21} strokeWidth={2.4} />
      </span>
      {!compact && (
        <span className="brand__wordmark">
          Gear<span>man</span>
        </span>
      )}
    </div>
  );
}
