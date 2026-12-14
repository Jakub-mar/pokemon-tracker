import type { FormEvent } from 'react';

type SearchFormProps = {
  search: string;
  isLoading: boolean;
  onSearchChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
};

export function SearchForm({ search, isLoading, onSearchChange, onSubmit }: SearchFormProps) {
  return (
    <form onSubmit={onSubmit} className="mx-auto flex max-w-3xl gap-2">
      <label className="min-w-0 flex-1">
        <span className="sr-only">Hledat karty, sety nebo boxy</span>
        <input
          type="text"
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder="Jméno, číslo, TCG ID nebo edice (např. sv3-223)"
          aria-label="Jméno, číslo, TCG ID nebo edice karty či boxu"
          className="h-12 w-full rounded-xl border border-slate-800 bg-slate-900 px-4 text-sm text-white outline-none transition placeholder:text-slate-500 focus:border-yellow-400"
        />
      </label>
      <button
        type="submit"
        disabled={isLoading}
        className="h-12 rounded-xl bg-yellow-500 px-6 font-bold text-slate-950 transition hover:bg-yellow-400 disabled:cursor-wait disabled:opacity-60"
      >
        {isLoading ? 'Hledám...' : 'Hledat'}
      </button>
    </form>
  );
}
