import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { DURATION_BEATS, SOLFEGE, timedNotes } from './museMaryData'
import type { Duration, Midi, ScoreNote, Solfege } from './museMaryData'

export const STAFF_Y: Record<Midi, number> = { 60: 115, 62: 107.5, 64: 100 }

export function DurationSymbol({ duration, x = 0, y = 0, label }: { duration: Duration; x?: number; y?: number; label?: string }) {
  return (
    <g transform={`translate(${x} ${y})`} aria-label={label}>
      <ellipse cx="0" cy="0" rx="8" ry="5.5" transform="rotate(-18)" fill={duration === 'q' ? '#22304A' : '#FFFDF7'} stroke="#22304A" strokeWidth="2.4" />
      {duration !== 'w' && <path d="M7 -2 V-43" fill="none" stroke="#22304A" strokeWidth="2.4" strokeLinecap="round" />}
    </g>
  )
}

export function StaffNote({ midi, duration = 'q', x, showName = false }: { midi: Midi; duration?: Duration; x: number; showName?: boolean }) {
  const y = STAFF_Y[midi]
  return (
    <g>
      {midi === 60 && <path d={`M${x - 14} ${y} H${x + 14}`} stroke="#22304A" strokeWidth="1.7" />}
      <DurationSymbol duration={duration} x={x} y={y} />
      {showName && <text x={x} y={y + 24} textAnchor="middle" className="muse-staff-name">{SOLFEGE[midi]}</text>}
    </g>
  )
}

export function SingleStaff({ midi, duration = 'q', showName = false, marker }: { midi?: Midi; duration?: Duration; showName?: boolean; marker?: 'low' | 'middle' | 'high' }) {
  const markerMidi: Midi = marker === 'high' ? 64 : marker === 'middle' ? 62 : 60
  return (
    <svg className="muse-single-staff" viewBox="0 0 320 150" role="img" aria-label="高音谱表">
      {[40, 55, 70, 85, 100].map(y => <path key={y} d={`M12 ${y} H308`} stroke="#22304A" strokeWidth="1.4" opacity="0.72" />)}
      <text x="22" y="103" className="muse-clef">𝄞</text>
      {marker && <circle cx="160" cy={STAFF_Y[markerMidi]} r="17" fill="none" stroke="#B9962F" strokeWidth="3" strokeDasharray="4 3" />}
      {midi && <StaffNote midi={midi} duration={duration} x={160} showName={showName} />}
    </svg>
  )
}

function StaffBar({ notes, barNumber, showNames, current }: { notes: ScoreNote[]; barNumber: number; showNames: boolean; current: boolean }) {
  let onset = 0
  const placed = notes.map(note => {
    const result = { ...note, onset }
    onset += DURATION_BEATS[note.duration]
    return result
  })
  return (
    <div className={`muse-score-bar${current ? ' current' : ''}`} data-bar={barNumber}>
      <div className="muse-bar-label">第 {barNumber} 小节 · 4/4</div>
      <svg viewBox="0 0 270 150" width="270" height="150" role="img" aria-label={`第${barNumber}小节原谱`}>
        {[40, 55, 70, 85, 100].map(y => <path key={y} d={`M8 ${y} H260`} stroke="#22304A" strokeWidth="1.35" opacity="0.72" />)}
        <text x="10" y="102" className="muse-clef small">𝄞</text>
        <text x="43" y="57" className="muse-time-signature">4</text>
        <text x="43" y="79" className="muse-time-signature">4</text>
        {placed.map((note, index) => <StaffNote key={`${index}-${note.midi}`} midi={note.midi} duration={note.duration} x={72 + note.onset * 45} showName={showNames} />)}
        <path d="M258 35 V105" stroke="#22304A" strokeWidth="2" />
      </svg>
    </div>
  )
}

export function ScoreView({ bars, barNumbers, showNames = false, currentBarIndex = 0, onNoteClick, selectedNote }: {
  bars: ScoreNote[][]
  barNumbers?: number[]
  showNames?: boolean
  currentBarIndex?: number
  onNoteClick?: (globalNoteIndex: number) => void
  selectedNote?: number | null
}) {
  const allNumbers = barNumbers ?? bars.map((_, index) => index + 1)
  const windowStart = bars.length > 2 ? Math.min(bars.length - 2, Math.floor(Math.max(0, currentBarIndex) / 2) * 2) : 0
  const visibleBars = bars.slice(windowStart, windowStart + 2)
  const numbers = allNumbers.slice(windowStart, windowStart + 2)
  let globalIndex = bars.slice(0, windowStart).reduce((sum, bar) => sum + bar.length, 0)
  return (
    <div className="muse-score-scroll" tabIndex={0} aria-label={`原谱两小节窗口，第${numbers.join('、')}小节`}>
      <div className="muse-score-bars">
        {visibleBars.map((bar, barIndex) => {
          const start = globalIndex
          globalIndex += bar.length
          return (
            <div key={numbers[barIndex]} className="muse-score-bar-wrap">
              <StaffBar notes={bar} barNumber={numbers[barIndex]} showNames={showNames} current={currentBarIndex === windowStart + barIndex} />
              {onNoteClick && (
                <div className="muse-note-hotspots">
                  {bar.map((_, noteIndex) => {
                    const index = start + noteIndex
                    const onset = bar.slice(0, noteIndex).reduce((sum, item) => sum + DURATION_BEATS[item.duration], 0)
                    return <button key={index} type="button" className={selectedNote === index ? 'selected' : ''} style={{ left: `${(72 + onset * 45) / 270 * 100}%` }} onClick={() => onNoteClick(index)} aria-label={`选择第${numbers[barIndex]}小节第${noteIndex + 1}个音`} />
                  })}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function PianoLine({ bars, currentNote = -1 }: { bars: ScoreNote[][]; currentNote?: number }) {
  const notes = timedNotes(bars)
  const pixelsPerBeat = 34
  return (
    <div className="muse-line-scroll" aria-label="钢琴弹线条">
      <svg className="muse-piano-line" width={Math.max(280, notes.reduce((sum, note) => sum + note.beats, 0) * pixelsPerBeat + 44)} height="112" role="img">
        <path d="M20 92 H280" stroke="#DCC9A3" strokeWidth="2" />
        {notes.map((note, index) => {
          const x = 20 + note.onset * pixelsPerBeat
          const y = note.midi === 64 ? 22 : note.midi === 62 ? 48 : 74
          const width = note.beats * pixelsPerBeat
          return (
            <g key={index} className={currentNote === index ? 'current' : ''}>
              <circle cx={x} cy={y} r="6" fill={currentNote === index ? '#B9962F' : '#22304A'} />
              <path d={`M${x} ${y} H${x + width}`} stroke={currentNote === index ? '#B9962F' : '#708A83'} strokeWidth="7" strokeLinecap="round" />
              <text x={x + 4} y={y - 10} className="muse-line-name">{SOLFEGE[note.midi]}</text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}

export function ThreeKeyPiano({ onPick, onHoldStart, onHoldEnd, activePitch, disabled = false }: {
  onPick?: (midi: Midi) => void
  onHoldStart?: (midi: Midi, event: ReactPointerEvent<HTMLButtonElement>) => void
  onHoldEnd?: (midi: Midi, event: ReactPointerEvent<HTMLButtonElement>) => void
  activePitch?: Midi | null
  disabled?: boolean
  /** 唱名固定标注，额外提示由谱面单独控制。 */
  hints?: boolean
}) {
  return (
    <div className="muse-piano" role="group" aria-label="do re mi 三键钢琴">
      {([60, 62, 64] as Midi[]).map(midi => (
        <button
          key={midi}
          type="button"
          data-midi={midi}
          className={`muse-key ${SOLFEGE[midi]}${activePitch === midi ? ' active' : ''}`}
          disabled={disabled}
          onClick={onPick ? () => onPick(midi) : undefined}
          onPointerDown={onHoldStart ? event => { event.currentTarget.setPointerCapture(event.pointerId); onHoldStart(midi, event) } : undefined}
          onPointerUp={onHoldEnd ? event => onHoldEnd(midi, event) : undefined}
          onPointerCancel={onHoldEnd ? event => onHoldEnd(midi, event) : undefined}
          aria-label={`${SOLFEGE[midi]}琴键`}
        >
          <span className="muse-key-mark" aria-hidden="true" />
          <span>{SOLFEGE[midi]}</span>
        </button>
      ))}
    </div>
  )
}

export function Stairs({ marked, children }: { marked?: 'low' | 'middle' | 'high'; children?: ReactNode }) {
  return (
    <div className="muse-stairs" aria-label="低中高声音台阶">
      {(['high', 'middle', 'low'] as const).map(level => (
        <div key={level} className={`muse-stair ${level}${marked === level ? ' marked' : ''}`}>
          <span>{level === 'high' ? '高' : level === 'middle' ? '中' : '低'}</span>
          {children}
        </div>
      ))}
    </div>
  )
}

export function SolfegeCard({ name, onClick, disabled = false }: { name: Solfege; onClick?: () => void; disabled?: boolean }) {
  return <button type="button" className="muse-solfege-card" onClick={onClick} disabled={disabled}>{name}</button>
}

export function TaskHeading({ title, guide, badge }: { title: string; guide?: string; badge?: string }) {
  return (
    <header className="muse-task-heading">
      {badge && <span className="muse-strategy-badge">{badge}</span>}
      <h1>{title}</h1>
      {guide && <p>{guide}</p>}
    </header>
  )
}

export function TaskFeedback({ type = 'info', children }: { type?: 'info' | 'correct' | 'retry'; children: ReactNode }) {
  if (!children) return null
  return <div className={`muse-feedback ${type}`} role={type === 'retry' ? 'alert' : 'status'}>{children}</div>
}
