import React from 'react';
import { Keyboard, X } from 'lucide-react';
import { getSubcategoryLabel } from '../data/categories';
import { SoundTrack } from '../types/sound';

interface ShortcutsModalProps {
  tracks: SoundTrack[];
  onClose: () => void;
}

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ tracks, onClose }) => {
  const assigned = tracks
    .filter((t) => Boolean(t.shortcutKey))
    .sort((a, b) => (a.shortcutKey ?? '').localeCompare(b.shortcutKey ?? ''));

  const globals = [
    { key: 'Space', label: 'Pause or resume last active deck' },
    { key: 'Esc', label: 'Stop all playing sounds immediately' },
    { key: 'R', label: 'Play a random sound from the current view' },
    { key: 'M', label: 'Mute or unmute master volume' },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-xl border border-white/12 bg-[#13161F] p-6 text-white shadow-2xl"
      >
        <div className="flex items-center justify-between gap-4 border-b border-white/8 pb-4">
          <div className="flex items-center gap-2.5">
            <Keyboard className="h-5 w-5 text-amber-400" />
            <h2 id="shortcuts-title" className="font-display text-xl font-bold tracking-tight">
              Keyboard Shortcuts
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1.5 text-white/55 transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 space-y-5">
          <div>
            <h3 className="mb-2.5 text-xs font-semibold text-white/55">
              Live Controls
            </h3>
            <div className="divide-y divide-white/6 rounded-lg border border-white/8 bg-[#0B0D12]">
              {globals.map((g) => (
                <div key={g.key} className="flex items-center justify-between gap-4 px-3.5 py-2.5">
                  <span className="text-sm text-white/80">{g.label}</span>
                  <kbd className="rounded-md border border-white/15 bg-white/8 px-2.5 py-1 font-mono text-xs font-semibold text-white">
                    {g.key}
                  </kbd>
                </div>
              ))}
            </div>
          </div>

          <div>
            <h3 className="mb-2.5 text-xs font-semibold text-white/55">
              Assigned Sound Keys ({assigned.length})
            </h3>
            {assigned.length > 0 ? (
              <div className="max-h-56 divide-y divide-white/6 overflow-y-auto rounded-lg border border-white/8 bg-[#0B0D12]">
                {assigned.map((track) => (
                  <div key={track.id} className="flex items-center justify-between gap-4 px-3.5 py-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm text-white">{track.name}</p>
                      <p className="text-[11px] text-white/45">{getSubcategoryLabel(track.subcategory)}</p>
                    </div>
                    <kbd className="shrink-0 rounded-md border border-amber-400/35 bg-amber-500/15 px-2.5 py-0.5 font-mono text-xs font-semibold text-amber-300">
                      {track.shortcutKey}
                    </kbd>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-white/50">
                Edit any sound pad to assign a single key (A–Z or 0–9).
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
