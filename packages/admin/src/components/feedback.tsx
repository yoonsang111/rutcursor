import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Button, cx } from './ui';

// 브라우저 alert()/confirm() 대신 쓰는 알림(토스트)과 확인 창.

type ToastTone = 'success' | 'error' | 'info';
interface ToastItem {
  id: number;
  tone: ToastTone;
  message: string;
  detail?: string;
}

interface ToastApi {
  success: (message: string, detail?: string) => void;
  error: (message: string, detail?: string) => void;
  info: (message: string, detail?: string) => void;
}

const ToastContext = createContext<ToastApi | undefined>(undefined);

const TOAST_TONE: Record<ToastTone, { box: string; icon: string; path: string }> = {
  success: { box: 'border-green-200', icon: 'text-green-600', path: 'M5 13l4 4L19 7' },
  error: { box: 'border-red-200', icon: 'text-red-600', path: 'M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z' },
  info: { box: 'border-blue-200', icon: 'text-blue-600', path: 'M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z' },
};

export interface ConfirmOptions {
  title: string;
  message?: React.ReactNode;
  details?: string[]; // 목록으로 보여 줄 항목 (예: 실패한 상품들)
  confirmLabel?: string;
  cancelLabel?: string | null; // null이면 확인 버튼만 (안내용)
  tone?: 'primary' | 'danger';
}

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;
const ConfirmContext = createContext<ConfirmFn | undefined>(undefined);

export const FeedbackProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => setToasts((list) => list.filter((t) => t.id !== id)), []);
  const push = useCallback(
    (tone: ToastTone, message: string, detail?: string) => {
      const id = nextId.current++;
      setToasts((list) => [...list.slice(-3), { id, tone, message, detail }]);
      window.setTimeout(() => dismiss(id), tone === 'error' ? 8000 : 4000);
    },
    [dismiss],
  );
  const toastApi = useRef<ToastApi>({
    success: (m, d) => push('success', m, d),
    error: (m, d) => push('error', m, d),
    info: (m, d) => push('info', m, d),
  }).current;

  const [dialog, setDialog] = useState<(ConfirmOptions & { resolve: (ok: boolean) => void }) | null>(null);
  const confirm = useCallback<ConfirmFn>(
    (options) => new Promise<boolean>((resolve) => setDialog({ ...options, resolve })),
    [],
  );
  const close = (ok: boolean) => {
    dialog?.resolve(ok);
    setDialog(null);
  };

  return (
    <ToastContext.Provider value={toastApi}>
      <ConfirmContext.Provider value={confirm}>
        {children}
        {dialog && <ConfirmDialog options={dialog} onClose={close} />}
        <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className={cx('pointer-events-auto flex gap-3 rounded-xl border bg-white px-4 py-3 shadow-lg', TOAST_TONE[t.tone].box)} role={t.tone === 'error' ? 'alert' : 'status'}>
              <svg className={cx('mt-0.5 h-5 w-5 flex-shrink-0', TOAST_TONE[t.tone].icon)} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={TOAST_TONE[t.tone].path} />
              </svg>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-gray-900">{t.message}</p>
                {t.detail && <p className="mt-0.5 whitespace-pre-line break-words text-xs text-gray-600">{t.detail}</p>}
              </div>
              <button type="button" onClick={() => dismiss(t.id)} className="-mr-1 h-6 w-6 flex-shrink-0 rounded text-gray-400 hover:bg-gray-100 hover:text-gray-600" aria-label="알림 닫기">
                ×
              </button>
            </div>
          ))}
        </div>
      </ConfirmContext.Provider>
    </ToastContext.Provider>
  );
};

const ConfirmDialog: React.FC<{ options: ConfirmOptions; onClose: (ok: boolean) => void }> = ({ options, onClose }) => {
  const confirmRef = useRef<HTMLButtonElement>(null);
  const { title, message, details, confirmLabel = '확인', cancelLabel = '취소', tone = 'primary' } = options;

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const cancelValue = cancelLabel === null; // 안내용 창은 Esc·바깥 누르기도 '확인'

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    confirmRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current(cancelValue);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      previous?.focus?.();
    };
  }, [cancelValue]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="presentation">
      <div className="absolute inset-0 bg-gray-900/40" onClick={() => onClose(cancelLabel === null)} />
      <div role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" className="relative w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
        <h2 id="confirm-title" className="text-base font-semibold text-gray-900">{title}</h2>
        {message && <div className="mt-2 whitespace-pre-line text-sm text-gray-600">{message}</div>}
        {details && details.length > 0 && (
          <ul className="mt-3 max-h-48 space-y-1 overflow-y-auto rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-700">
            {details.map((d, i) => (
              <li key={i} className="break-words">· {d}</li>
            ))}
          </ul>
        )}
        <div className="mt-6 flex justify-end gap-2">
          {cancelLabel !== null && (
            <Button variant="secondary" onClick={() => onClose(false)}>
              {cancelLabel}
            </Button>
          )}
          <Button ref={confirmRef} variant={tone === 'danger' ? 'danger' : 'primary'} onClick={() => onClose(true)}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
};

export const useToast = () => {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within FeedbackProvider');
  return ctx;
};

export const useConfirm = () => {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error('useConfirm must be used within FeedbackProvider');
  return ctx;
};

export const errorMessage = (error: unknown, fallback: string) =>
  error && typeof (error as any).message === 'string' && (error as any).message.trim() ? (error as any).message : fallback;
