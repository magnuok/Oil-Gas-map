import { EVENT_KIND_COLORS, HISTORY_EVENTS } from '../config/historyEvents';
import type { HistoryState } from '../types';

interface Props {
  from: number;
  to: number;
  state: HistoryState;
  activeEventId: string | null;
  onChange: (patch: Partial<HistoryState>) => void;
  onPickEvent: (id: string) => void;
  onClose: () => void;
}

const SPEEDS = [1, 2, 5, 10];

/** Bottom bar over the map: year slider with storyline ticks, play/pause and speed. */
export default function TimelineBar({ from, to, state, activeEventId, onChange, onPickEvent, onClose }: Props) {
  const span = to - from;
  const pct = (y: number) => `${((y - from) / span) * 100}%`;
  const decades: number[] = [];
  for (let y = Math.ceil(from / 20) * 20; y <= to; y += 20) decades.push(y);

  return (
    <div className="timeline" role="group" aria-label="History timeline">
      <button className="tl-play" onClick={() => onChange({ playing: !state.playing, ...(state.playing || state.year < to ? {} : { year: from, eventId: null }) })} aria-label={state.playing ? 'Pause' : 'Play'} title={state.playing ? 'Pause' : 'Play'}>
        {state.playing ? '❚❚' : '▶'}
      </button>
      <select className="tl-speed" value={state.speed} onChange={(e) => onChange({ speed: Number(e.target.value) })} title="Years per second">
        {SPEEDS.map((s) => <option key={s} value={s}>{s} yr/s</option>)}
      </select>
      <div className="tl-year">{state.year}</div>
      <div className="tl-track">
        <div className="tl-ticks" aria-hidden>
          {decades.map((y) => (
            <span key={y} className="tl-decade" style={{ left: pct(y) }}><i />{y}</span>
          ))}
        </div>
        <div className="tl-events">
          {HISTORY_EVENTS.map((e, i) => {
            const sameYearIndex = HISTORY_EVENTS.slice(0, i).filter((x) => x.year === e.year).length;
            return (
              <button
                key={e.id}
                className={`tl-event ${e.id === activeEventId ? 'on' : ''} ${e.year > state.year ? 'future' : ''}`}
                style={{ left: pct(e.year), background: EVENT_KIND_COLORS[e.kind], marginTop: sameYearIndex ? -(sameYearIndex * 7) : 0 }}
                title={`${e.year} · ${e.title}`}
                onClick={() => onPickEvent(e.id)}
                aria-label={`${e.year}: ${e.title}`}
              />
            );
          })}
        </div>
        <input
          type="range"
          min={from}
          max={to}
          step={1}
          value={state.year}
          onChange={(e) => onChange({ year: Number(e.target.value), eventId: null, playing: false })}
          aria-label="Year"
        />
      </div>
      <label className="tl-follow small" title="Fly to each event while playing">
        <input type="checkbox" checked={state.follow} onChange={() => onChange({ follow: !state.follow })} />
        Follow story
      </label>
      <button className="tl-close" onClick={onClose} aria-label="Close timeline" title="Back to today">✕</button>
    </div>
  );
}
