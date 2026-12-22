import { PropertyStatus, ScreeningStatus } from '../engine/types';

export function ScreeningStatusLabel({ status }: { status: ScreeningStatus }) {
  switch (status) {
    case 'critical':
      return (
        <span className="font-mono text-xs font-semibold text-rose-700 whitespace-nowrap">
          ✖ Critical
        </span>
      );
    case 'marginal':
      return (
        <span className="font-mono text-xs font-semibold text-amber-700 whitespace-nowrap">
          ▲ Marginal
        </span>
      );
    case 'nominal':
      return (
        <span className="font-mono text-xs font-medium text-emerald-700 whitespace-nowrap">
          ✓ Nominal
        </span>
      );
    case 'inactive':
      return (
        <span className="font-mono text-xs font-medium text-slate-500 whitespace-nowrap">
          — Inactive
        </span>
      );
    case 'unassessable':
      return (
        <span className="font-mono text-xs font-semibold text-slate-700 whitespace-nowrap">
          ○ Unassessable
        </span>
      );
    case 'excluded':
      return (
        <span className="font-mono text-xs text-slate-400 whitespace-nowrap">
          · Excluded
        </span>
      );
  }
}

export function PropertyStatusLabel({
  status,
  verified,
  sourceOrigin,
}: {
  status: PropertyStatus;
  verified?: boolean;
  sourceOrigin?: 'text' | 'file';
}) {
  if (status === 'extracted') {
    return (
      <span className="font-mono text-xs font-medium text-blue-800 whitespace-nowrap">
        {sourceOrigin === 'file'
          ? '✓ From File'
          : verified
            ? '✓ Extracted'
            : 'Extracted (unverified quote)'}
      </span>
    );
  }
  if (status === 'assumed') {
    return (
      <span className="font-mono text-xs font-semibold text-amber-700 whitespace-nowrap">
        ▲ Assumed Range
      </span>
    );
  }
  return (
    <span className="font-mono text-xs font-medium text-rose-700 whitespace-nowrap">
      ○ Missing
    </span>
  );
}
