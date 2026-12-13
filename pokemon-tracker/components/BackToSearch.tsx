'use client';

import { useRouter } from 'next/navigation';

export function BackToSearch() {
  const router = useRouter();

  function handleClick() {
    if (window.history.length > 1) {
      router.back();
      return;
    }

    router.push('/');
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      className="text-sm font-medium text-yellow-400 hover:text-yellow-300"
    >
      ← Zpět na výsledky hledání
    </button>
  );
}
