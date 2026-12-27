import React from 'react';

interface WaveformBarProps {
  waveform: number[];
  progress: number; // 0 to 1
  barClassName?: string;
  inactiveClassName?: string;
  heightClassName?: string;
  onSeek?: (ratio: number) => void;
  interactive?: boolean;
}

export const WaveformBar: React.FC<WaveformBarProps> = ({
  waveform,
  progress,
  barClassName = 'bg-amber-400',
  inactiveClassName = 'bg-white/18',
  heightClassName = 'h-7',
  onSeek,
  interactive = false,
}) => {
  const safeWave =
    waveform && waveform.length > 0
      ? waveform
      : Array.from({ length: 32 }, (_, i) => 0.35 + Math.abs(Math.sin(i * 0.5)) * 0.45);

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!interactive || !onSeek) return;
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeek(ratio);
  };

  return (
    <div
      role={interactive ? 'slider' : undefined}
      aria-label={interactive ? 'Seek audio position' : undefined}
      aria-valuemin={interactive ? 0 : undefined}
      aria-valuemax={interactive ? 100 : undefined}
      aria-valuenow={interactive ? Math.round(progress * 100) : undefined}
      tabIndex={interactive ? 0 : undefined}
      onClick={handleClick}
      className={`flex w-full items-center gap-[2px] ${heightClassName} ${
        interactive ? 'cursor-pointer select-none' : 'pointer-events-none'
      }`}
    >
      {safeWave.map((amp, idx) => {
        const barRatio = (idx + 0.5) / safeWave.length;
        const active = barRatio <= progress;
        const pct = Math.max(16, Math.round(Math.min(1, amp) * 100));
        return (
          <div
            key={idx}
            className={`flex-1 rounded-[1.5px] transition-colors duration-100 ${
              active ? barClassName : inactiveClassName
            }`}
            style={{ height: `${pct}%` }}
          />
        );
      })}
    </div>
  );
};
