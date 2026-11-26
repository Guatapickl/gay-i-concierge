import { Check, Star, X } from 'lucide-react';
import { DAY_STATE_LABEL, dayLabel, monthGrid, type DayState } from '@/lib/date-picking-days';

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Each state has its own icon and words, so the calendar never depends on color alone. */
export function DayStateIcon({ state, className = 'w-4 h-4' }: { state: DayState; className?: string }) {
  if (state === 'preferred') return <Star className={className} fill="currentColor" aria-hidden="true" />;
  if (state === 'unavailable') return <X className={className} aria-hidden="true" />;
  return <Check className={className} aria-hidden="true" />;
}

const SHORT_LABEL: Record<DayState, string> = { available: 'Available', preferred: 'Prefer', unavailable: 'Can’t' };

const CELL_STYLE: Record<DayState, string> = {
  available: 'bg-surface text-foreground hover:border-border-strong',
  preferred: 'bg-surface-soft text-primary border-primary',
  unavailable: 'bg-surface-elevated text-foreground-faint',
};

export type DatePickingCalendarProps = {
  /** `YYYY-MM` */
  month: string;
  /** Offered days: `YYYY-MM-DD` to the option it saves under. Days missing here are not offered. */
  optionByDate: Record<string, string>;
  /** Option ID to the member's current mark. */
  states: Record<string, DayState>;
  /** True when voting has closed or a save is in flight. */
  readOnly?: boolean;
  onTapDay?: (optionId: string) => void;
};

/** A month grid. Tapping an offered day moves it through available, I prefer this day, unavailable. */
export default function DatePickingCalendar({ month, optionByDate, states, readOnly = false, onTapDay }: DatePickingCalendarProps) {
  return (
    <div>
      <div className="grid grid-cols-7 gap-0.5 mb-1" aria-hidden="true">
        {DAY_NAMES.map(name => (
          <div key={name} className="text-center text-[11px] font-bold text-foreground-faint tracking-[0.08em] py-1 font-mono">{name}</div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1" data-testid="date-picking-grid">
        {monthGrid(month).map((date, index) => {
          if (!date) return <div key={`pad-${index}`} aria-hidden="true" className="min-h-[64px] sm:min-h-[84px]" />;
          const day = Number(date.slice(8));
          const optionId = optionByDate[date];
          if (!optionId) {
            return (
              <div
                key={date}
                role="img"
                aria-label={`${dayLabel(date)}: not offered, too soon to reserve a room`}
                data-date={date}
                data-offered="false"
                className="min-h-[64px] sm:min-h-[84px] rounded-lg border border-dashed border-border p-1.5 text-foreground-faint opacity-60"
              >
                <div className="text-xs text-right">{day}</div>
                <div className="mt-1 text-[10px] text-center leading-tight">Too soon</div>
              </div>
            );
          }
          const state = states[optionId] ?? 'available';
          return (
            <button
              key={date}
              type="button"
              disabled={readOnly}
              onClick={() => onTapDay?.(optionId)}
              aria-label={`${dayLabel(date)}: ${DAY_STATE_LABEL[state]}`}
              data-date={date}
              data-offered="true"
              data-state={state}
              className={`min-h-[64px] sm:min-h-[84px] rounded-lg border-[1.5px] border-border p-1.5 text-left transition-colors disabled:cursor-default ${CELL_STYLE[state]}`}
            >
              <div className={`text-xs text-right font-medium ${state === 'unavailable' ? 'line-through' : ''}`}>{day}</div>
              <div className="mt-1 flex flex-col items-center gap-0.5">
                <DayStateIcon state={state} />
                <span className="text-[10px] leading-tight text-center">{SHORT_LABEL[state]}</span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
