'use client';

import { useEffect, useMemo, useState } from 'react';

type GradedVariant = {
  id: string;
  type: 'raw' | 'graded';
  printing: string;
  grade: number | null;
  label: string;
  price: number | null;
  source?: string;
  currency?: string;
  sampleSize?: number | null;
};

type GradedPricesResponse = {
  variants: GradedVariant[];
  currency: string;
  source: string;
  warning?: string;
};

type UngradedPrice = {
  printing: string;
  price: number;
};

const commonGrades = [7, 8, 9, 9.5, 10];

function normalizePrinting(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function formatCurrency(value: number, currency: string) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    maximumFractionDigits: 2,
  }).format(value);
}

function getErrorMessage(payload: unknown) {
  if (payload && typeof payload === 'object' && 'error' in payload) {
    const error = payload.error;
    if (typeof error === 'string') return error;
  }

  return 'Ceny hodnocení PSA se nepodařilo načíst.';
}

function PriceTile({
  title,
  variant,
  fallbackPrice,
  fallbackSource,
  fallbackCurrency,
}: {
  title: string;
  variant?: GradedVariant;
  fallbackPrice?: number;
  fallbackSource?: string;
  fallbackCurrency?: string;
}) {
  const currentPrice = variant?.price ?? fallbackPrice ?? null;
  const hasVariantPrice = variant?.price !== null && variant?.price !== undefined;
  const currentSource = hasVariantPrice ? variant.source : fallbackSource ?? variant?.source;
  const currency = hasVariantPrice ? variant.currency ?? 'USD' : fallbackCurrency ?? 'USD';
  const sourceLabel = currentSource
    ? `${currentSource}${hasVariantPrice && variant.sampleSize !== null && variant.sampleSize !== undefined
      ? ` · n=${variant.sampleSize}`
      : ''}`
    : 'TCGGO';

  return (
    <article className="min-w-[150px] flex-1 rounded border border-slate-600 bg-slate-800 px-3 py-2">
      <h4 className="truncate text-sm font-bold text-slate-100" title={title}>{title}</h4>
      <p className={`mt-1 text-lg font-bold ${currentPrice !== null ? 'text-sky-400' : 'text-slate-500'}`}>
        {currentPrice !== null ? formatCurrency(currentPrice, currency) : '—'}
      </p>
      <p className="mt-1 truncate text-[11px] text-slate-300">
        {sourceLabel}
      </p>
    </article>
  );
}

export function GradedPrices({
  name,
  setName,
  number,
  tcgId,
  ungradedPrices,
}: {
  name: string;
  setName: string;
  number: string;
  tcgId?: string;
  ungradedPrices: UngradedPrice[];
}) {
  const [variants, setVariants] = useState<GradedVariant[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [source, setSource] = useState('TCGGO eBay prodané nabídky – medián');
  const [currency, setCurrency] = useState('USD');
  const [selectedPrinting, setSelectedPrinting] = useState<string | null>(null);
  const [showMoreGrades, setShowMoreGrades] = useState(false);

  const query = useMemo(() => new URLSearchParams({
    name,
    set: setName,
    number,
    tcgId: tcgId ?? '',
  }), [name, number, setName, tcgId]);

  useEffect(() => {
    const controller = new AbortController();

    async function loadPrices() {
      setLoading(true);
      setError(null);
      setWarning(null);
      setVariants([]);
      setSource('TCGGO eBay prodané nabídky – medián');
      setCurrency('USD');
      try {
        const response = await fetch(`/api/graded-prices?${query}`, { signal: controller.signal });
        const payload: unknown = await response.json();
        if (!response.ok) throw new Error(getErrorMessage(payload));
        const prices = payload as GradedPricesResponse;
        setVariants(prices.variants);
        setSource(prices.source);
        setCurrency(prices.currency);
        setWarning(prices.warning ?? null);
      } catch (requestError) {
        if (controller.signal.aborted) return;
        setError(requestError instanceof Error ? requestError.message : 'Ceny hodnocení PSA se nepodařilo načíst.');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    void loadPrices();
    return () => controller.abort();
  }, [query]);

  const printings = useMemo(() => {
    const values = [
      ...variants.map((variant) => variant.printing),
      ...ungradedPrices.map((price) => price.printing),
    ];
    return Array.from(new Set(values));
  }, [ungradedPrices, variants]);

  const activePrinting = printings.includes(selectedPrinting ?? '')
    ? selectedPrinting!
    : ungradedPrices.reduce<UngradedPrice | null>((best, item) => (
      !best || item.price > best.price ? item : best
    ), null)?.printing ?? printings[0] ?? 'Normal';

  const printingKey = normalizePrinting(activePrinting);
  const rawVariant = variants.find((variant) => (
    variant.type === 'raw' && normalizePrinting(variant.printing) === printingKey
  ));
  const fallbackRawPrice = ungradedPrices.find((item) => normalizePrinting(item.printing) === printingKey)?.price;
  const psaVariants = variants.filter((variant) => variant.type === 'graded');
  const additionalGrades = Array.from(new Set(
    psaVariants
      .map((variant) => variant.grade)
      .filter((grade): grade is number => grade !== null && !commonGrades.includes(grade)),
  )).sort((a, b) => a - b);
  const visibleGrades = showMoreGrades
    ? [...commonGrades, ...additionalGrades].sort((a, b) => a - b)
    : commonGrades;

  return (
    <section className="overflow-hidden rounded-md border border-slate-700 bg-slate-900" aria-label="Ceny podle PSA hodnocení">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-700 px-4 py-3">
        <div>
          <h2 className="font-semibold text-slate-100">Ceny podle PSA hodnocení</h2>
          <p className="mt-1 text-xs text-slate-400">{source} · {currency}</p>
        </div>
        {loading && <span className="text-xs text-slate-400" role="status">Načítám PSA ceny…</span>}
      </header>

      {printings.length > 1 && (
        <>
          <div className="flex flex-wrap gap-2 border-b border-slate-700 px-4 py-3">
            {printings.map((printing) => (
              <button
                key={printing}
                type="button"
                onClick={() => setSelectedPrinting(printing)}
                aria-pressed={activePrinting === printing}
                className={`rounded-full border px-3 py-1 text-xs ${
                  activePrinting === printing
                    ? 'border-sky-500 bg-sky-500/15 text-sky-200'
                    : 'border-slate-600 text-slate-400 hover:text-slate-100'
                }`}
              >
                {printing}
              </button>
            ))}
          </div>
          <p className="border-b border-slate-700 px-4 py-2 text-[11px] text-slate-400">
            Volba varianty mění neohodnocenou cenu; mediány PSA z eBay jsou pro kartu jako celek.
          </p>
        </>
      )}

      <div className="flex items-stretch gap-2 overflow-x-auto bg-slate-950/50 p-3">
        <PriceTile
          title="Neohodnocená"
          variant={rawVariant}
          fallbackPrice={fallbackRawPrice}
          fallbackSource="TCGplayer"
          fallbackCurrency="USD"
        />
        {visibleGrades.flatMap((grade) => {
          const matchingVariants = psaVariants.filter((variant) => variant.grade === grade);
          if (matchingVariants.length) {
            return matchingVariants.map((variant) => (
              <PriceTile
                key={variant.id}
                title={variant.label}
                variant={variant}
              />
            ));
          }

          return (
            <PriceTile
              key={`missing-psa-${grade}`}
              title={`PSA ${grade}`}
              fallbackSource="TCGGO eBay"
            />
          );
        })}
        {additionalGrades.length > 0 && (
          <button
            type="button"
            onClick={() => setShowMoreGrades((visible) => !visible)}
            aria-label={showMoreGrades ? 'Skrýt další PSA hodnocení' : 'Zobrazit další PSA hodnocení'}
            aria-expanded={showMoreGrades}
            className="min-w-12 rounded border border-slate-600 bg-sky-700 px-3 text-xl font-bold text-white hover:bg-sky-600"
          >
            {showMoreGrades ? '−' : '+'}
          </button>
        )}
      </div>

      {error && (
        <p className="border-t border-slate-700 px-4 py-2 text-xs text-amber-300">
          PSA ceny nejsou dostupné: {error}
        </p>
      )}
      {warning && (
        <p className="border-t border-slate-700 px-4 py-2 text-xs text-amber-300">
          Neohodnocenou cenu se nepodařilo načíst: {warning}
        </p>
      )}
      {!loading && !error && psaVariants.length === 0 && (
        <p className="border-t border-slate-700 px-4 py-2 text-xs text-slate-400">
          TCGGO zatím nemá pro tuto kartu dostupné prodané nabídky PSA.
        </p>
      )}
    </section>
  );
}
