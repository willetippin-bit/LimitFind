import {
  ClassFitResult,
  isSupportedMaterialClass,
  MATERIAL_CLASS_LABELS,
  MaterialClass,
  PropertyStatus,
  ScreeningStatus,
  VerificationStatus,
} from '../engine/types';

export function ClassFitBanner({
  materialClass,
  classFit,
  context,
  className = 'p-4 bg-amber-50 border border-amber-300 text-xs text-amber-950 space-y-1',
}: {
  materialClass: MaterialClass;
  classFit: ClassFitResult;
  context: 'extract' | 'screen' | 'simulate';
  className?: string;
}) {
  const unsupported = !isSupportedMaterialClass(materialClass);
  const title =
    context === 'extract'
      ? unsupported
        ? 'Unsupported Material Class — Assessment & Assumed Defaults Blocked'
        : `Material Class Physical Fit Rejected (${MATERIAL_CLASS_LABELS[materialClass]})`
      : context === 'screen'
        ? unsupported
          ? 'Unsupported Material — No Failure Tests Activated'
          : `Material Class Mismatch — ${MATERIAL_CLASS_LABELS[materialClass]} Rejected`
        : unsupported
          ? 'Unsupported Material — Simulations Disabled'
          : `Material Class Mismatch (${MATERIAL_CLASS_LABELS[materialClass]}) — Simulations Disabled`;

  return (
    <div role="status" className={className}>
      <div className={context === 'extract' ? 'font-semibold' : 'font-semibold text-sm text-amber-950'}>
        {title}
      </div>
      <p className="leading-relaxed max-w-3xl">
        {classFit.reason ??
          'No calibrated failure physics or assumed property ranges exist for an unclassified/unsupported material. LimitState will not borrow composite or structural alloy assumptions.'}
      </p>
    </div>
  );
}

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
    case 'not_assessed':
      return (
        <span className="font-mono text-xs font-semibold text-amber-800 whitespace-nowrap">
          ○ Not Assessed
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
  verificationStatus,
  sourceOrigin,
}: {
  status: PropertyStatus;
  verified?: boolean;
  verificationStatus?: VerificationStatus;
  sourceOrigin?: 'text' | 'file';
}) {
  if (status === 'extracted') {
    if (verificationStatus === 'mismatch') {
      return (
        <span className="font-mono text-xs font-semibold text-rose-700 whitespace-nowrap">
          ✖ Unverified (mismatch)
        </span>
      );
    }
    if (verified && verificationStatus !== 'unverified') {
      return (
        <span className="font-mono text-xs font-medium text-blue-800 whitespace-nowrap">
          ✓ Verified
        </span>
      );
    }
    return (
      <span className="font-mono text-xs font-medium text-amber-700 whitespace-nowrap">
        {sourceOrigin === 'file' ? '○ Unverified (PDF/image)' : '○ Unverified'}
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
