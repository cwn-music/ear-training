import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { playMuseSequence, playSingle, stopMuseAudio } from './museAudio'
import type { AudioEvent } from './museAudio'
import { DURATION_NAMES, SOLFEGE, shuffled } from './museMaryData'
import type { Duration, Midi } from './museMaryData'
import { DurationSymbol, SingleStaff, StaffNote, TaskFeedback, TaskHeading, ThreeKeyPiano } from './MuseVisuals'

export type TaskDone = (record: Record<string, unknown>) => void

export interface ChoiceItem {
  id: string
  options: string[]
  answer: string
  prompt?: string
  guide?: string
  audio?: AudioEvent[]
  supportAudio?: AudioEvent[]
  display?: ReactNode
  correctFeedback?: string
  retryFeedback?: string
  requiresPlayback?: boolean
  data?: Record<string, unknown>
}

interface ChoiceLog {
  itemId: string
  firstAnswer: string | null
  firstAttemptCorrect: boolean | null
  attemptCount: number
  finalCorrect: boolean
  replayCount: number
  optionOrder: string[]
  correctIndex: number
  durationMs: number
  data?: Record<string, unknown>
}

export function ChoiceTask({ title, guide, items, seed, onDone, listenLabel = '再听一次', supportLabel }: {
  title: string
  guide?: string
  items: ChoiceItem[]
  seed: number
  onDone: TaskDone
  listenLabel?: string
  supportLabel?: string
}) {
  const generated = useMemo(() => shuffled(items, seed).map((item, index) => ({
    ...item,
    optionOrder: shuffled(item.options, seed + index * 97 + 11),
  })), [items, seed])
  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [correct, setCorrect] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [usedSupport, setUsedSupport] = useState(false)
  const logs = useRef<ChoiceLog[]>([])
  const replayCounts = useRef<number[]>([])
  const startedAt = useRef(Date.now())
  const alive = useRef(true)
  const item = generated[index]

  useEffect(() => {
    alive.current = true
    return () => { alive.current = false; stopMuseAudio() }
  }, [])

  const play = async (support = false) => {
    const audio = support ? item.supportAudio ?? item.audio : item.audio
    if (!audio || playing) return
    setPlaying(true)
    setFeedback('')
    await playMuseSequence(audio)
    if (alive.current) setPlaying(false)
  }

  useEffect(() => {
    setSelected(null)
    setCorrect(false)
    setFeedback('')
    setUsedSupport(false)
    startedAt.current = Date.now()
    if (item.audio && item.requiresPlayback !== false) void play()
    else stopMuseAudio()
    return () => stopMuseAudio()
    // item is intentionally the unit of replay; retries never regenerate it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index])

  const answer = async (option: string) => {
    if (playing || correct) return
    const existing = logs.current[index] ?? {
      itemId: item.id,
      firstAnswer: null,
      firstAttemptCorrect: null,
      attemptCount: 0,
      finalCorrect: false,
      replayCount: replayCounts.current[index] ?? 0,
      optionOrder: item.optionOrder,
      correctIndex: item.optionOrder.indexOf(item.answer),
      durationMs: 0,
      data: item.data,
    }
    existing.attemptCount += 1
    if (existing.firstAnswer === null) {
      existing.firstAnswer = option
      existing.firstAttemptCorrect = option === item.answer
    }
    logs.current[index] = existing
    setSelected(option)
    if (option === item.answer) {
      existing.finalCorrect = true
      existing.durationMs = Date.now() - startedAt.current
      setCorrect(true)
      setFeedback(item.correctFeedback ?? `答对了，是${item.answer}。`)
      if (item.audio) {
        setPlaying(true)
        await playMuseSequence(item.audio)
        if (alive.current) setPlaying(false)
      }
    } else {
      setFeedback(item.retryFeedback ?? `再听一次，注意${item.answer}的特点，然后在原题再选。`)
      if (item.supportAudio ?? item.audio) {
        setPlaying(true)
        await playMuseSequence(item.supportAudio ?? item.audio ?? [])
        if (alive.current) setPlaying(false)
      }
    }
  }

  const next = () => {
    stopMuseAudio()
    if (index + 1 < generated.length) setIndex(index + 1)
    else onDone({ items: logs.current, completed: true })
  }

  return (
    <section className="muse-task">
      <TaskHeading title={item.prompt ?? title} guide={item.guide ?? guide} />
      {item.display && <div className="muse-task-visual">{item.display}</div>}
      <div className="muse-choice-grid">
        {item.optionOrder.map(option => (
          <button key={option} type="button" className={`muse-choice${selected === option ? ' selected' : ''}${correct && option === item.answer ? ' correct' : ''}`} disabled={playing || correct} onClick={() => void answer(option)}>
            {option}
          </button>
        ))}
      </div>
      <TaskFeedback type={correct ? 'correct' : feedback ? 'retry' : 'info'}>{playing ? '先听完整，再选择。' : feedback}</TaskFeedback>
      <div className="muse-actions">
        {item.audio && <button type="button" className="btn ghost" disabled={playing || correct} onClick={() => { replayCounts.current[index] = (replayCounts.current[index] ?? 0) + 1; if (logs.current[index]) logs.current[index].replayCount = replayCounts.current[index]; void play() }}>{playing ? '正在播放…' : listenLabel}</button>}
        {item.supportAudio && !correct && <button type="button" className="btn ghost" disabled={playing} onClick={() => { setUsedSupport(true); setFeedback('拍点和声音会一起出现，听完再选。'); void play(true) }}>{supportLabel ?? '显示拍点再听'}</button>}
        {correct && <button type="button" className="btn primary" disabled={playing} onClick={next}>{index + 1 < generated.length ? '下一题' : '完成这个任务'}</button>}
      </div>
      {usedSupport && <span className="muse-support-note">已使用拍点支持</span>}
    </section>
  )
}

export function StaffToKeysTask({ seed, onDone }: { seed: number; onDone: TaskDone }) {
  const items = useMemo(() => shuffled<Midi>([62, 60, 64], seed), [seed])
  const [index, setIndex] = useState(0)
  const [active, setActive] = useState<Midi | null>(null)
  const [feedback, setFeedback] = useState('')
  const [correct, setCorrect] = useState(false)
  const [usedHint, setUsedHint] = useState(false)
  const logs = useRef<Record<string, unknown>[]>([])
  const target = items[index]

  useEffect(() => () => stopMuseAudio(), [])

  const pick = async (midi: Midi) => {
    if (correct) return
    setActive(midi)
    const previous = logs.current[index]
    const attempts = Number(previous?.attemptCount ?? 0) + 1
    const log = {
      staffPosition: target === 60 ? '下加一线' : target === 62 ? '下加一间' : '第一线',
      selectedKey: SOLFEGE[midi],
      firstAttemptCorrect: attempts === 1 ? midi === target : previous?.firstAttemptCorrect ?? false,
      attemptCount: attempts,
      finalCorrect: midi === target,
      usedHint,
    }
    logs.current[index] = log
    if (midi === target) {
      setCorrect(true)
      setFeedback(`答对了，这个音符是 ${SOLFEGE[target]}。`)
      await playSingle(target)
    } else {
      setFeedback(`你弹的是 ${SOLFEGE[midi]}，再对照目标音；提示：目标是 ${SOLFEGE[target]}。`)
      setUsedHint(true)
      await playMuseSequence([{ at: 0, beats: 0.65, midi }, { at: 0.9, beats: 0.65, midi: target }])
    }
  }

  return (
    <section className="muse-task">
      <TaskHeading title="看着音符，找到它的琴键" guide="答题前不会高亮目标键；点键就能听声音。" />
      <SingleStaff midi={target} />
      <ThreeKeyPiano onPick={midi => void pick(midi)} activePitch={active} disabled={correct} />
      <TaskFeedback type={correct ? 'correct' : feedback ? 'retry' : 'info'}>{feedback}</TaskFeedback>
      <div className="muse-actions">
        <button type="button" className="btn ghost" onClick={() => { setUsedHint(true); void playSingle(target) }}>听这个音符</button>
        <button type="button" className="btn ghost" onClick={() => { setUsedHint(true); setFeedback(`唱名提示：${SOLFEGE[target]}。`) }}>听唱名提示</button>
        {correct && <button type="button" className="btn primary" onClick={() => { if (index === 2) onDone({ items: logs.current, completed: true }); else { setIndex(index + 1); setCorrect(false); setFeedback(''); setActive(null); setUsedHint(false) } }}>{index === 2 ? '完成这个任务' : '下一题'}</button>}
      </div>
    </section>
  )
}

type Level = 'low' | 'middle' | 'high'
const LEVEL_MIDI: Record<Level, Midi> = { low: 60, middle: 62, high: 64 }

export function OrderStairsTask({ mode, seed, onDone }: { mode: 'sound' | 'solfege'; seed: number; onDone: TaskDone }) {
  const cards = useMemo(() => shuffled<Midi>([60, 62, 64], seed), [seed])
  const [selected, setSelected] = useState<Midi | null>(null)
  const [placed, setPlaced] = useState<Partial<Record<Level, Midi>>({})
  const [errors, setErrors] = useState(0)
  const [plays, setPlays] = useState(0)
  const complete = Object.keys(placed).length === 3
  const [finishedAudio, setFinishedAudio] = useState(false)

  useEffect(() => {
    if (mode === 'sound') void playMuseSequence([{ at: 0, beats: 0.7, midi: 64 }, { at: 1, beats: 0.7, midi: 62 }, { at: 2, beats: 0.7, midi: 60 }])
    return () => stopMuseAudio()
  }, [mode])

  const place = (level: Level, midi = selected) => {
    if (midi === null || complete) return
    if (LEVEL_MIDI[level] === midi) {
      setPlaced(previous => ({ ...previous, [level]: midi }))
      setSelected(null)
      void playSingle(midi)
    } else {
      setErrors(value => value + 1)
      setSelected(null)
      if (mode === 'sound') void playSingle(midi)
    }
  }

  return (
    <section className="muse-task">
      <TaskHeading
        title={mode === 'sound' ? '把三个音送上声音台阶' : '把三个名字放到它们的位置'}
        guide={mode === 'sound' ? '先完整听，再点声音卡和低、中、高台阶；也可以拖动。' : '放完后，看看台阶会变成什么。'}
      />
      <div className="muse-card-row">
        {cards.filter(midi => !Object.values(placed).includes(midi)).map(midi => (
          <button
            key={midi}
            type="button"
            draggable
            onDragStart={event => event.dataTransfer.setData('text/plain', String(midi))}
            className={`muse-sound-card${selected === midi ? ' selected' : ''}`}
            onClick={() => { setSelected(midi); setPlays(value => value + 1); void playSingle(midi) }}
          >
            {mode === 'sound' ? `声音 ${SOLFEGE[midi]}` : SOLFEGE[midi]}
          </button>
        ))}
      </div>
      <div className="muse-stair-targets">
        {(['high', 'middle', 'low'] as Level[]).map(level => (
          <button
            key={level}
            type="button"
            className={`muse-stair-target ${level}${placed[level] ? ' filled' : ''}`}
            onClick={() => place(level)}
            onDragOver={event => event.preventDefault()}
            onDrop={event => { event.preventDefault(); place(level, Number(event.dataTransfer.getData('text/plain')) as Midi) }}
          >
            <span>{level === 'high' ? '高' : level === 'middle' ? '中' : '低'}</span>
            <strong>{placed[level] ? SOLFEGE[placed[level]!] : '放在这里'}</strong>
          </button>
        ))}
      </div>
      <TaskFeedback type={complete ? 'correct' : errors ? 'retry' : 'info'}>{complete ? '三个位置都放好了。' : errors ? '这个卡先回到待放区，已经放对的不会清空。' : selected ? '再点一个目标台阶。' : '点一张卡，再点目标位置。'}</TaskFeedback>
      {complete && mode === 'solfege' && (
        <div className="muse-reveal">
          <p>台阶变成了高音谱表上的三个家。</p>
          <StaffHomes showNames />
        </div>
      )}
      <div className="muse-actions">
        {mode === 'sound' && <button type="button" className="btn ghost" onClick={() => void playMuseSequence([{ at: 0, beats: 0.7, midi: 64 }, { at: 1, beats: 0.7, midi: 62 }, { at: 2, beats: 0.7, midi: 60 }])}>从头听三个音</button>}
        {complete && <button type="button" className="btn ghost" onClick={() => { setFinishedAudio(true); void playMuseSequence([{ at: 0, beats: 0.7, midi: 60 }, { at: 1, beats: 0.7, midi: 62 }, { at: 2, beats: 0.7, midi: 64 }]) }}>从低到高听一遍</button>}
        {complete && <button type="button" className="btn primary" onClick={() => onDone({ sequence: [64, 62, 60], placements: placed, errorCount: errors, cardPlays: plays, replayed: finishedAudio, completed: true })}>继续</button>}
      </div>
    </section>
  )
}

export function StaffHomes({ showNames = true, onNoteClick, active }: { showNames?: boolean; onNoteClick?: (midi: Midi) => void; active?: Midi | null }) {
  return (
    <svg className="muse-staff-homes" viewBox="0 0 320 150" role="img" aria-label="do下加一线、re下加一间、mi第一线">
      {[40, 55, 70, 85, 100].map(y => <path key={y} d={`M10 ${y} H310`} stroke="#22304A" strokeWidth="1.4" opacity="0.72" />)}
      <text x="18" y="103" className="muse-clef">𝄞</text>
      {([60, 62, 64] as Midi[]).map((midi, index) => (
        <g key={midi} role={onNoteClick ? 'button' : undefined} tabIndex={onNoteClick ? 0 : undefined} aria-label={onNoteClick ? `听 ${SOLFEGE[midi]}` : undefined} onClick={() => onNoteClick?.(midi)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') onNoteClick?.(midi) }} className={onNoteClick ? 'muse-clickable-note' : ''}>
          {onNoteClick && <rect x={105 + index * 72 - 27} y="25" width="54" height="120" fill="transparent" />}
          {active === midi && <circle cx={105 + index * 72} cy={midi === 60 ? 115 : midi === 62 ? 107.5 : 100} r="18" fill="none" stroke="#B9962F" strokeWidth="3" />}
          <StaffNote midi={midi} x={105 + index * 72} showName={showNames} />
        </g>
      ))}
    </svg>
  )
}

export function StaffRevealTask({ onDone }: { onDone: TaskDone }) {
  const [next, setNext] = useState(0)
  const [active, setActive] = useState<Midi | null>(null)
  const [plays, setPlays] = useState<Midi[]>([])
  const expected: Midi[] = [60, 62, 64]
  const listen = async (midi: Midi) => {
    setActive(midi)
    setPlays(previous => [...previous, midi])
    await playSingle(midi)
    if (midi === expected[next]) setNext(value => value + 1)
  }
  return (
    <section className="muse-task">
      <TaskHeading title="它们在高音谱表上的家" guide="本单元先固定这三个家。按 do、re、mi 的顺序点一点。" />
      <StaffHomes active={active} onNoteClick={midi => void listen(midi)} />
      <TaskFeedback type={next === 3 ? 'correct' : 'info'}>{next === 3 ? 'do 在下加一线，re 在下加一间，mi 在第一线。' : `下一点：${expected[next] ? SOLFEGE[expected[next]] : ''}`}</TaskFeedback>
      <div className="muse-actions">
        <button type="button" className="btn ghost" onClick={() => void playMuseSequence(expected.map((midi, at) => ({ at, beats: 0.75, midi })))}>全部听一遍</button>
        {next === 3 && <button type="button" className="btn primary" onClick={() => onDone({ notePlays: plays, revealOrder: expected, completed: true })}>继续</button>}
      </div>
    </section>
  )
}

export function StaffPlaceTask({ seed, onDone }: { seed: number; onDone: TaskDone }) {
  const items = useMemo(() => shuffled<Midi>([62, 60, 64], seed), [seed])
  const [index, setIndex] = useState(0)
  const [feedback, setFeedback] = useState('')
  const [correct, setCorrect] = useState(false)
  const [usedReference, setUsedReference] = useState(false)
  const logs = useRef<Record<string, unknown>[]>([])
  const target = items[index]

  useEffect(() => {
    setCorrect(false)
    setFeedback('')
    void playSingle(target)
    return () => stopMuseAudio()
  }, [target])

  const place = async (midi: Midi) => {
    if (correct) return
    const previous = logs.current[index]
    const attemptCount = Number(previous?.attemptCount ?? 0) + 1
    logs.current[index] = {
      pitch: target,
      selectedPosition: midi === 60 ? '下加一线' : midi === 62 ? '下加一间' : '第一线',
      firstAttemptCorrect: attemptCount === 1 ? midi === target : previous?.firstAttemptCorrect ?? false,
      attemptCount,
      finalCorrect: midi === target,
      usedReference,
    }
    if (midi === target) {
      setCorrect(true)
      setFeedback('音符回到了准确的位置。')
      await playSingle(target)
    } else {
      setFeedback('听一听三个位置，再把当前音符放回去。')
      await playMuseSequence([{ at: 0, beats: 0.55, midi: 60 }, { at: 0.8, beats: 0.55, midi: 62 }, { at: 1.6, beats: 0.55, midi: 64 }, { at: 2.5, beats: 0.65, midi: target }])
    }
  }

  return (
    <section className="muse-task">
      <TaskHeading title="听一听，把音符放到它的家" guide="点音符再点位置，或把音符拖到位置；只有这三个可答位置。" />
      <div className="muse-drag-note" draggable onDragStart={event => event.dataTransfer.setData('text/plain', String(target))}><svg viewBox="-20 -50 40 60"><DurationSymbol duration="q" /></svg><span>待放音符</span></div>
      <div className="muse-staff-slots">
        {([60, 62, 64] as Midi[]).map(midi => (
          <button key={midi} type="button" onClick={() => void place(midi)} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); void place(Number(event.dataTransfer.getData('text/plain')) as Midi) }}>
            <SingleStaff midi={correct && midi === target ? target : undefined} />
            <span>{midi === 60 ? '下加一线' : midi === 62 ? '下加一间' : '第一线'}</span>
          </button>
        ))}
      </div>
      <TaskFeedback type={correct ? 'correct' : feedback ? 'retry' : 'info'}>{feedback}</TaskFeedback>
      <div className="muse-actions">
        <button type="button" className="btn ghost" onClick={() => void place(target, 'tap')}>重听当前音</button>
        <button type="button" className="btn ghost" onClick={() => { setUsedReference(true); void playMuseSequence([{ at: 0, beats: 0.6, midi: 60 }, { at: 0.9, beats: 0.6, midi: target }]) }}>听 do 参照</button>
        {correct && <button type="button" className="btn primary" onClick={() => { if (index === 2) onDone({ items: logs.current, completed: true }); else setIndex(index + 1) }}>{index === 2 ? '完成这个任务' : '下一题'}</button>}
      </div>
    </section>
  )
}

export function TripleMatchTask({ seed, onDone }: { seed: number; onDone: TaskDone }) {
  const columns = useMemo(() => ({
    sound: shuffled<Midi>([60, 62, 64], seed),
    name: shuffled<Midi>([60, 62, 64], seed + 19),
    staff: shuffled<Midi>([60, 62, 64], seed + 37),
  }), [seed])
  const [sound, setSound] = useState<Midi | null>(null)
  const [name, setName] = useState<Midi | null>(null)
  const [staff, setStaff] = useState<Midi | null>(null)
  const [matched, setMatched] = useState<Midi[]>([])
  const [errors, setErrors] = useState(0)
  const [plays, setPlays] = useState(0)

  useEffect(() => {
    if (sound === null || name === null || staff === null) return
    if (sound === name && name === staff) {
      setMatched(previous => [...previous, sound])
      void playSingle(sound)
    } else setErrors(value => value + 1)
    setName(null)
    setStaff(null)
  }, [sound, name, staff])

  const done = matched.length === 3
  return (
    <section className="muse-task">
      <TaskHeading title="把同一个声音的三个朋友连起来" guide="依次点声音卡、唱名卡、谱面卡。错配只解开当前连接。" />
      <div className="muse-match-grid three">
        <div>{columns.sound.map(midi => <button key={midi} type="button" disabled={matched.includes(midi)} className={sound === midi ? 'selected' : ''} onClick={() => { setSound(midi); setPlays(value => value + 1); void playSingle(midi) }}>▶ 声音 {SOLFEGE[midi]}</button>)}</div>
        <div>{columns.name.map(midi => <button key={midi} type="button" disabled={matched.includes(midi)} className={name === midi ? 'selected' : ''} onClick={() => setName(midi)}>{SOLFEGE[midi]}</button>)}</div>
        <div>{columns.staff.map(midi => <button key={midi} type="button" disabled={matched.includes(midi)} className={staff === midi ? 'selected' : ''} onClick={() => setStaff(midi)}><SingleStaff midi={midi} /></button>)}</div>
      </div>
      <TaskFeedback type={done ? 'correct' : errors ? 'retry' : 'info'}>{done ? '三组三向对应都完成了。' : errors ? '这一组先拆开，已连对的组会保留。' : `当前声音：${sound ? SOLFEGE[sound] : '还没有选择'}`}</TaskFeedback>
      <div className="muse-actions">
        <button type="button" className="btn ghost" onClick={() => { setSound(null); setName(null); setStaff(null) }}>拆开当前连接</button>
        {done && <button type="button" className="btn ghost" onClick={() => void playMuseSequence([{ at: 0, beats: 0.7, midi: 60 }, { at: 1, beats: 0.7, midi: 62 }, { at: 2, beats: 0.7, midi: 64 }])}>从低到高回放</button>}
        {done && <button type="button" className="btn primary" onClick={() => onDone({ matches: matched, errorCount: errors, replayCount: plays, completed: true })}>完成</button>}
      </div>
    </section>
  )
}

export function QuarterRevealTask({ onDone }: { onDone: TaskDone }) {
  const [placed, setPlaced] = useState<number[]>([])
  const [selected, setSelected] = useState<number | null>(null)
  const [notePlays, setNotePlays] = useState(0)
  const complete = placed.length === 4
  const listenAll = () => void playMuseSequence([0, 1, 2, 3].map(at => ({ at, beats: 0.75, midi: 60 as Midi })))
  useEffect(() => { listenAll(); return () => stopMuseAudio() }, [])
  return (
    <section className="muse-task">
      <TaskHeading title="每走一步，放进一个声音" guide={complete ? '这样均匀的每一步是一拍；一拍一个音，可以用四分音符记录下来。' : '先听四个声音，再把声音卡逐一放进拍格。'} />
      {!complete ? (
        <>
          <div className="muse-card-row">{[0, 1, 2, 3].filter(card => !placed.includes(card)).map(card => <button key={card} type="button" className={`muse-sound-card${selected === card ? ' selected' : ''}`} onClick={() => { setSelected(card); void playSingle(60, 0.7) }}>声音卡 {card + 1}</button>)}</div>
          <div className="muse-beat-grid">{[0, 1, 2, 3].map(beat => <button key={beat} type="button" disabled={placed.includes(beat) || beat !== placed.length} onClick={() => { if (selected === null) return; setPlaced(previous => [...previous, beat]); setSelected(null); void playSingle(60, 0.7) }}>{placed.includes(beat) ? '声音' : `第 ${beat + 1} 拍`}</button>)}</div>
        </>
      ) : (
        <div className="muse-quarter-reveal">
          <div className="muse-beat-grid">{[0, 1, 2, 3].map(beat => <button key={beat} type="button" onClick={() => { setNotePlays(value => value + 1); void playSingle(60) }}><svg viewBox="-20 -50 40 60"><DurationSymbol duration="q" /></svg><span>{beat + 1} 拍</span></button>)}</div>
          <p>四分音符＝一拍一个音；这个 4/4 小节有 4 拍。</p>
        </div>
      )}
      <TaskFeedback type={complete ? 'correct' : 'info'}>{selected !== null ? '再点下一个拍格。' : complete ? '先操作，再揭示：一拍一个音。' : '点一张声音卡，再按顺序点拍格。'}</TaskFeedback>
      <div className="muse-actions">
        <button type="button" className="btn ghost" onClick={listenAll}>重听四个声音</button>
        {complete && <button type="button" className="btn primary" onClick={() => onDone({ placements: placed, revealCompleted: true, notePlays, completed: true })}>继续</button>}
      </div>
    </section>
  )
}

export function DurationMatchTask({ seed, onDone }: { seed: number; onDone: TaskDone }) {
  const durations: Duration[] = ['q', 'h', 'w']
  const columns = useMemo(() => ({
    symbol: shuffled(durations, seed),
    beats: shuffled(durations, seed + 17),
    line: shuffled(durations, seed + 31),
  }), [seed])
  const [symbol, setSymbol] = useState<Duration | null>(null)
  const [beats, setBeats] = useState<Duration | null>(null)
  const [line, setLine] = useState<Duration | null>(null)
  const [matched, setMatched] = useState<Duration[]>([])
  const [errors, setErrors] = useState(0)
  const [notePlays, setNotePlays] = useState(0)
  const value: Record<Duration, number> = { q: 1, h: 2, w: 4 }

  useEffect(() => {
    if (!symbol || !beats || !line) return
    if (symbol === beats && beats === line) {
      setMatched(previous => [...previous, symbol])
      setNotePlays(previous => previous + 1)
      void playMuseSequence([{ at: 0, beats: value[symbol], midi: 60, kind: 'tone' }], 60)
    } else setErrors(previous => previous + 1)
    setBeats(null)
    setLine(null)
  }, [symbol, beats, line])

  return (
    <section className="muse-task">
      <TaskHeading title="这些声音的长短，有自己的记法" guide="把音符、拍数和线条连起来。全音符的 4 拍限定在本课 4/4 中。" />
      <div className="muse-match-grid three duration">
        <div>{columns.symbol.map(duration => <button key={duration} type="button" disabled={matched.includes(duration)} className={symbol === duration ? 'selected' : ''} onClick={() => setSymbol(duration)}><svg viewBox="-20 -50 40 60"><DurationSymbol duration={duration} /></svg><span>{DURATION_NAMES[duration]}</span></button>)}</div>
        <div>{columns.beats.map(duration => <button key={duration} type="button" disabled={matched.includes(duration)} className={beats === duration ? 'selected' : ''} onClick={() => setBeats(duration)}>{value[duration]} 拍</button>)}</div>
        <div>{columns.line.map(duration => <button key={duration} type="button" disabled={matched.includes(duration)} className={line === duration ? 'selected' : ''} onClick={() => setLine(duration)}><span className="muse-duration-line" style={{ width: value[duration] * 28 }} aria-label={`${value[duration]}拍线条`} /></button>)}</div>
      </div>
      <TaskFeedback type={matched.length === 3 ? 'correct' : errors ? 'retry' : 'info'}>{matched.length === 3 ? '三组时值正确，线长比例是 1∶2∶4。' : errors ? '只解开当前组，正确的组会保留。' : '每列各选一张。'}</TaskFeedback>
      <div className="muse-actions">
        <button type="button" className="btn ghost" onClick={() => { setSymbol(null); setBeats(null); setLine(null) }}>重新配对当前组</button>
        {matched.length === 3 && <button type="button" className="btn primary" onClick={() => onDone({ matches: matched, errorCount: errors, notePlays, completed: true })}>继续</button>}
      </div>
    </section>
  )
}
