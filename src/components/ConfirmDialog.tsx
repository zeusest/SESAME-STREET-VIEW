import { AlertTriangle, X } from 'lucide-react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Keep It',
  tone = 'primary',
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#141311]/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full max-w-md rounded-2xl bg-[#FBF8EE] p-6 shadow-xl border border-[#2A2722]">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            {tone === 'danger' && (
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FBECEC] text-[#A62C2B]">
                <AlertTriangle className="h-5 w-5" />
              </div>
            )}
            <div>
              <h3
                id="confirm-dialog-title"
                className="font-display text-xl font-semibold text-[#141311]"
              >
                {title}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#4D4739]">{description}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[#4D4739] hover:bg-[#E5DBC0] hover:text-[#141311]"
            aria-label="Close dialog"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] rounded-xl border border-[#2A2722] bg-[#FBF8EE] px-5 py-2.5 text-sm font-medium text-[#141311] transition-colors hover:bg-[#E5DBC0] whitespace-nowrap"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`min-h-[44px] rounded-xl px-5 py-2.5 text-sm font-semibold text-white transition-colors whitespace-nowrap ${
              tone === 'danger'
                ? 'bg-[#A62C2B] hover:bg-[#8B2322]'
                : 'bg-[#B82924] hover:bg-[#8E1F1B]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
