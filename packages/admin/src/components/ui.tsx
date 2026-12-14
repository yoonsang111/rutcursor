import React from 'react';
import { Link, LinkProps } from 'react-router-dom';

// 어드민 화면 공통 부품. 화면마다 Tailwind 클래스를 복사하지 않고 여기 것을 쓴다.

export const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(' ');

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'dangerGhost';
type ButtonSize = 'xs' | 'sm' | 'md';

const BUTTON_VARIANT: Record<ButtonVariant, string> = {
  primary: 'bg-blue-600 text-white hover:bg-blue-700 border border-blue-600 shadow-sm',
  secondary: 'bg-white text-gray-700 hover:bg-gray-50 border border-gray-300 shadow-sm',
  danger: 'bg-red-600 text-white hover:bg-red-700 border border-red-600 shadow-sm',
  ghost: 'bg-transparent text-gray-600 hover:bg-gray-100 border border-transparent',
  dangerGhost: 'bg-transparent text-red-600 hover:bg-red-50 border border-transparent',
};
const BUTTON_SIZE: Record<ButtonSize, string> = {
  xs: 'h-7 px-2 text-xs gap-1',
  sm: 'h-8 px-3 text-xs gap-1.5',
  md: 'h-10 px-4 text-sm gap-2',
};

export const buttonClass = (variant: ButtonVariant = 'secondary', size: ButtonSize = 'md', extra?: string) =>
  cx(
    'inline-flex items-center justify-center rounded-lg font-medium whitespace-nowrap transition-colors',
    'focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1',
    'disabled:opacity-50 disabled:cursor-not-allowed',
    BUTTON_VARIANT[variant],
    BUTTON_SIZE[size],
    extra,
  );

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = 'secondary', size = 'md', loading, className, children, disabled, type = 'button', ...rest }, ref) => (
    <button ref={ref} type={type} className={buttonClass(variant, size, className)} disabled={disabled || loading} {...rest}>
      {loading && <Spinner />}
      {children}
    </button>
  ),
);
Button.displayName = 'Button';

export const ButtonLink: React.FC<LinkProps & { variant?: ButtonVariant; size?: ButtonSize }> = ({
  variant = 'secondary',
  size = 'md',
  className,
  ...rest
}) => <Link className={buttonClass(variant, size, typeof className === 'string' ? className : undefined)} {...rest} />;

export const Spinner: React.FC<{ className?: string }> = ({ className }) => (
  <svg className={cx('animate-spin h-3.5 w-3.5', className)} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" className="opacity-25" />
    <path d="M22 12a10 10 0 0 0-10-10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
  </svg>
);

export type BadgeTone = 'gray' | 'green' | 'blue' | 'amber' | 'orange' | 'red' | 'cyan' | 'yellow' | 'violet';
const BADGE_TONE: Record<BadgeTone, string> = {
  gray: 'bg-gray-100 text-gray-700 ring-gray-200',
  green: 'bg-green-50 text-green-700 ring-green-200',
  blue: 'bg-blue-50 text-blue-700 ring-blue-200',
  amber: 'bg-amber-50 text-amber-800 ring-amber-200',
  orange: 'bg-orange-50 text-orange-700 ring-orange-200',
  red: 'bg-red-50 text-red-700 ring-red-200',
  cyan: 'bg-cyan-50 text-cyan-700 ring-cyan-200',
  yellow: 'bg-yellow-50 text-yellow-800 ring-yellow-200',
  violet: 'bg-violet-50 text-violet-700 ring-violet-200',
};

export const Badge: React.FC<{ tone?: BadgeTone; title?: string; className?: string; children: React.ReactNode }> = ({
  tone = 'gray',
  title,
  className,
  children,
}) => (
  <span
    title={title}
    className={cx('inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium ring-1 ring-inset whitespace-nowrap', BADGE_TONE[tone], className)}
  >
    {children}
  </span>
);

export const inputClass = (error?: boolean, extra?: string) =>
  cx(
    'block w-full rounded-lg border bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400',
    'focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500',
    'disabled:bg-gray-50 disabled:text-gray-500',
    error ? 'border-red-400' : 'border-gray-300',
    extra,
  );

export const selectClass = (extra?: string) =>
  cx(
    'block rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900',
    'focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500',
    extra,
  );

interface FieldProps {
  label: React.ReactNode;
  htmlFor?: string;
  required?: boolean;
  hint?: React.ReactNode;
  error?: string;
  id?: string;
  className?: string;
  children: React.ReactNode;
}

// 라벨 + 입력칸 + 안내/오류 글씨 묶음. htmlFor로 라벨을 누르면 입력칸에 커서가 간다.
export const Field: React.FC<FieldProps> = ({ label, htmlFor, required, hint, error, id, className, children }) => (
  <div id={id} className={className}>
    <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-medium text-gray-800">
      {label}
      {required && <span className="ml-0.5 text-red-500" aria-hidden="true">*</span>}
    </label>
    {children}
    {error ? (
      <p className="mt-1.5 text-xs text-red-600" role="alert">{error}</p>
    ) : (
      hint && <p className="mt-1.5 text-xs text-gray-500">{hint}</p>
    )}
  </div>
);

interface CardProps {
  id?: string;
  title?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  children: React.ReactNode;
}

export const Card: React.FC<CardProps> = ({ id, title, description, actions, className, bodyClassName, children }) => (
  <section id={id} className={cx('rounded-xl border border-gray-200 bg-white shadow-sm scroll-mt-20', className)}>
    {(title || actions) && (
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-gray-100 px-5 py-4">
        <div className="min-w-0">
          {title && <h2 className="text-base font-semibold text-gray-900">{title}</h2>}
          {description && <p className="mt-0.5 text-xs text-gray-500">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
    )}
    <div className={cx('px-5 py-5', bodyClassName)}>{children}</div>
  </section>
);

export const PageHeader: React.FC<{ title: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; back?: React.ReactNode }> = ({
  title,
  description,
  actions,
  back,
}) => (
  <div className="mb-6">
    {back && <div className="mb-2">{back}</div>}
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight text-gray-900">{title}</h1>
        {description && <p className="mt-1 text-sm text-gray-500">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  </div>
);

export const EmptyState: React.FC<{ title: React.ReactNode; description?: React.ReactNode; action?: React.ReactNode }> = ({ title, description, action }) => (
  <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
    <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-gray-100 text-gray-400">
      <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M21 21l-4.35-4.35M11 18a7 7 0 100-14 7 7 0 000 14z" />
      </svg>
    </div>
    <p className="text-sm font-medium text-gray-900">{title}</p>
    {description && <p className="mt-1 text-sm text-gray-500">{description}</p>}
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export const Chevron: React.FC<{ open?: boolean; className?: string }> = ({ open, className }) => (
  <svg className={cx('h-4 w-4 text-gray-400 transition-transform', open && 'rotate-90', className)} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
  </svg>
);
