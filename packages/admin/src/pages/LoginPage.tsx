import React, { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Button, Field, inputClass } from '../components/ui';

export default function LoginPage() {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from || '/';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    const ok = await login(password);
    setSubmitting(false);

    if (ok) {
      navigate(from, { replace: true });
    } else {
      setError('키가 올바르지 않거나 서버에 연결할 수 없습니다.');
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-blue-600">
            <span className="text-lg font-bold text-white">TS</span>
          </div>
          <h1 className="text-xl font-bold text-gray-900">TourStream Admin</h1>
          <p className="mt-1 text-sm text-gray-500">관리자 키로 로그인해 주세요</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
          <Field label="관리자 키" htmlFor="password" error={error || undefined}>
            <input
              type="password"
              id="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={inputClass(!!error)}
              placeholder="관리자 키를 입력하세요"
              autoComplete="current-password"
              autoFocus
              required
              disabled={submitting}
            />
          </Field>
          <Button type="submit" variant="primary" className="w-full" loading={submitting}>
            {submitting ? '확인 중…' : '로그인'}
          </Button>
        </form>
      </div>
    </div>
  );
}
