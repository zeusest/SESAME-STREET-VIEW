import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

export interface ToastMessage {
  id: number;
  text: string;
  tone: 'ok' | 'error' | 'info';
}

interface ToastBarProps {
  toast: ToastMessage | null;
  onDismiss: () => void;
}

export function ToastBar({ toast, onDismiss }: ToastBarProps) {
  if (!toast) return null;

  const icon =
    toast.tone === 'ok' ? (
      <CheckCircle2 className="h-4 w-4 shrink-0 text-[#3A7A3A]" />
    ) : toast.tone === 'error' ? (
      <AlertCircle className="h-4 w-4 shrink-0 text-[#A62C2B]" />
    ) : (
      <Info className="h-4 w-4 shrink-0 text-[#B82924]" />
    );

  const surface =
    toast.tone === 'ok'
      ? 'border-[#3A7A3A] bg-[#E3EFE0] text-[#154A33]'
      : toast.tone === 'error'
      ? 'border-[#EAC2C1] bg-[#FBECEC] text-[#7D1E1D]'
      : 'border-[#BDD8D6] bg-[#E2ECEE] text-[#8E1F1B]';

  return (
    <div
      className="fixed bottom-20 left-1/2 z-50 w-[min(92vw,460px)] -translate-x-1/2 md:bottom-6"
      role="status"
      aria-live="polite"
    >
      <div
        className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm font-medium shadow-md ${surface}`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {icon}
          <span className="truncate">{toast.text}</span>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md hover:bg-black/5"
          aria-label="Dismiss notification"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
