import Image from 'next/image';
import type { PokemonSet } from '@/types/box';

type PokemonSetCardProps = {
  set: PokemonSet;
};

export function PokemonSetCard({ set }: PokemonSetCardProps) {
  return (
    <article className="rounded-2xl border border-slate-800 bg-slate-900 p-4 transition hover:border-yellow-500/60">
      {set.images?.logo ? (
        <Image
          src={set.images.logo}
          alt={`Logo edice ${set.name}`}
          width={600}
          height={220}
          unoptimized
          className="h-36 w-full rounded-xl bg-slate-950 object-contain p-3"
        />
      ) : (
        <div className="flex h-36 items-center justify-center rounded-xl bg-slate-950 text-4xl">
          &#9733;
        </div>
      )}
      <span className="mt-4 block text-xs font-bold uppercase tracking-widest text-yellow-500">
        {set.series ?? 'Pokémon TCG'}
      </span>
      <h3 className="mt-1 text-lg font-bold">{set.name}</h3>
      {set.releaseDate && (
        <p className="mt-2 text-sm text-slate-400">Vydáno: {set.releaseDate}</p>
      )}
      {typeof set.printedTotal === 'number' && (
        <p className="mt-1 text-sm text-slate-400">{set.printedTotal} kart v základní sadě</p>
      )}
    </article>
  );
}
