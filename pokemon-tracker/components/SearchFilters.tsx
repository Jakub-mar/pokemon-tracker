import type { FormEvent } from 'react';

type SearchFiltersProps = {
  setName: string;
  cardNumber: string;
  series: string;
  cardSort: 'default' | 'price-asc' | 'price-desc';
  availableSets: string[];
  availableSeries: string[];
  availableCardNumbers: string[];
  isLoading: boolean;
  onSetNameChange: (value: string) => void;
  onCardNumberChange: (value: string) => void;
  onSeriesChange: (value: string) => void;
  onCardSortChange: (value: 'default' | 'price-asc' | 'price-desc') => void;
  onClearFilters: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
};

export function SearchFilters({
  setName,
  cardNumber,
  series,
  cardSort,
  availableSets,
  availableSeries,
  availableCardNumbers,
  isLoading,
  onSetNameChange,
  onCardNumberChange,
  onSeriesChange,
  onCardSortChange,
  onClearFilters,
  onSubmit,
}: SearchFiltersProps) {
  const filterCount = [setName, cardNumber, series].filter(Boolean).length;
  const filterClass =
    'h-10 rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm text-slate-200 outline-none transition hover:border-slate-500 focus:border-yellow-400';

  return (
    <form
      onSubmit={onSubmit}
      className="mt-5 flex flex-wrap items-center gap-2 border-y border-slate-800 py-3"
    >
      <span className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm font-semibold">
        Filtry
        {filterCount > 0 && (
          <span className="flex size-6 items-center justify-center rounded-full bg-blue-600 text-xs text-white">
            {filterCount}
          </span>
        )}
      </span>
      <select
        value={setName}
        onChange={(event) => onSetNameChange(event.target.value)}
        aria-label="Filtrovat podle setu"
        className={`${filterClass} min-w-44`}
      >
        <option value="">Všechny sety</option>
        {availableSets.map((set) => <option key={set} value={set}>{set}</option>)}
      </select>
      <select
        value={series}
        onChange={(event) => onSeriesChange(event.target.value)}
        aria-label="Filtrovat podle série"
        className={`${filterClass} min-w-40`}
      >
        <option value="">Všechny série</option>
        {availableSeries.map((item) => <option key={item} value={item}>{item}</option>)}
      </select>
      <select
        value={cardNumber}
        onChange={(event) => onCardNumberChange(event.target.value)}
        aria-label="Filtrovat podle čísla karty"
        className={`${filterClass} min-w-36`}
      >
        <option value="">Všechna čísla</option>
        {availableCardNumbers.map((number) => (
          <option key={number} value={number}>#{number}</option>
        ))}
      </select>
      <label className="flex items-center gap-2 text-sm text-slate-300">
        Řadit cenu
        <select
          value={cardSort}
          onChange={(event) => onCardSortChange(event.target.value as SearchFiltersProps['cardSort'])}
          aria-label="Řadit karty podle ceny"
          className={filterClass}
        >
          <option value="default">Výchozí</option>
          <option value="price-asc">Od nejnižší</option>
          <option value="price-desc">Od nejvyšší</option>
        </select>
      </label>
      {filterCount > 0 && (
        <button
          type="button"
          onClick={onClearFilters}
          className="h-10 rounded-lg px-3 text-sm font-semibold text-slate-300 transition hover:bg-slate-800 hover:text-white"
        >
          Vymazat filtry
        </button>
      )}
      <button
        type="submit"
        disabled={isLoading}
        className="h-10 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white transition hover:bg-blue-500 disabled:cursor-wait disabled:opacity-60"
      >
        {isLoading ? 'Načítám...' : 'Použít filtry'}
      </button>
    </form>
  );
}
