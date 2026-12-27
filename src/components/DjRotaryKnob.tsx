import React, { useRef } from 'react';

interface DjRotaryKnobProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  displayValue: string;
  accentColor: string; // hex e.g. #F59E0B or #22D3EE
  killed?: boolean;
  onChange: (value: number) => void;
  onReset?: () => void;
  onLabelClick?: () => void;
  title?: string;
  size?: 'sm' | 'md';
}

/**
 * Hardware-style DJ rotary EQ / filter potentiometer knob.
 * Drag vertically to adjust, double-click to reset to center, click label to kill/restore.
 */
export const DjRotaryKnob: React.FC<DjRotaryKnobProps> = ({
  label,
  value,
  min,
  max,
  step = 1,
  displayValue,
  accentColor,
  killed = false,
  onChange,
  onReset,
  onLabelClick,
  title,
  size = 'md',
}) => {
  const dragRef = useRef<{ startY: number; startVal: number } | null>(null);

  const range = max - min;
  const normalized = range > 0 ? Math.max(0, Math.min(1, (value - min) / range)) : 0.5;
  // Sweep -135 deg to +135 deg
  const angle = -135 + normalized * 270;

  // Arc math for LED ring around knob (center = 32, 32, r = 25)
  const cx = 32;
  const cy = 32;
  const r = 25;
  const startDeg = -135;
  const centerDeg = 0;

  const degToPoint = (deg: number) => {
    const rad = ((deg - 90) * Math.PI) / 180;
    return {
      x: cx + r * Math.cos(rad),
      y: cy + r * Math.sin(rad),
    };
  };

  const describeArc = (a1: number, a2: number) => {
    const low = Math.min(a1, a2);
    const high = Math.max(a1, a2);
    if (high - low < 1) return '';
    const p1 = degToPoint(low);
    const p2 = degToPoint(high);
    const largeArc = high - low > 180 ? 1 : 0;
    return `M ${p1.x} ${p1.y} A ${r} ${r} 0 ${largeArc} 1 ${p2.x} ${p2.y}`;
  };

  const trackArc = describeArc(startDeg, 135);
  const valueArc = describeArc(centerDeg, angle);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { startY: e.clientY, startVal: value };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const dy = dragRef.current.startY - e.clientY;
    const raw = dragRef.current.startVal + (dy / 110) * range;
    const snapped = Math.round(raw / step) * step;
    const clamped = Math.max(min, Math.min(max, Number(snapped.toFixed(3))));
    if (clamped !== value) onChange(clamped);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current) {
      dragRef.current = null;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
  };

  const isSm = size === 'sm';

  return (
    <div
      className={`flex flex-col items-center select-none ${isSm ? 'gap-0.5' : 'gap-1'}`}
      title={title ?? 'Drag up/down to adjust · Double-click to reset'}
    >
      <div
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={() => onReset?.()}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
            e.preventDefault();
            onChange(Math.min(max, Number((value + step).toFixed(3))));
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
            e.preventDefault();
            onChange(Math.max(min, Number((value - step).toFixed(3))));
          }
        }}
        className={`relative flex cursor-ns-resize items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/50 ${
          isSm ? 'h-10 w-10' : 'h-14 w-14'
        }`}
      >
        <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 64 64">
          <path
            d={trackArc}
            fill="none"
            stroke="rgba(255,255,255,0.12)"
            strokeWidth={isSm ? '4' : '3.5'}
            strokeLinecap="round"
          />
          {valueArc && (
            <path
              d={valueArc}
              fill="none"
              stroke={killed ? '#EF4444' : accentColor}
              strokeWidth={isSm ? '4' : '3.5'}
              strokeLinecap="round"
            />
          )}
          <circle cx="32" cy="4.5" r="1.5" fill="rgba(255,255,255,0.45)" />
        </svg>

        <div
          className={`relative flex items-center justify-center rounded-full border border-white/20 shadow-[0_2px_6px_rgba(0,0,0,0.9),inset_0_1px_1px_rgba(255,255,255,0.15)] ${
            isSm ? 'h-6 w-6' : 'h-9 w-9'
          }`}
          style={{
            background:
              'radial-gradient(circle at 35% 30%, #2A2F3A 0%, #16181F 60%, #0A0B0E 100%)',
            transform: `rotate(${angle}deg)`,
          }}
        >
          <span
            className={`absolute rounded-full ${isSm ? 'top-[2px] h-2 w-[2px]' : 'top-1 h-2.5 w-[2.5px]'}`}
            style={{ backgroundColor: killed ? '#EF4444' : accentColor }}
          />
        </div>
      </div>

      <button
        type="button"
        onClick={() => (onLabelClick ? onLabelClick() : onReset?.())}
        className={`text-[9px] font-bold uppercase tracking-wider transition ${
          killed ? 'text-red-400 line-through' : 'text-white/65 hover:text-white'
        }`}
      >
        {label}
      </button>
      <span className="font-mono text-[9px] tabular-nums leading-none text-white/40">
        {displayValue}
      </span>
    </div>
  );
};
