// 第3课专用互动：真实钢琴、连续谱表拖动、可见连线与琴键对应。
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { playLesson3Sequence, playLesson3Single, stopLesson3Audio } from './lesson3Audio'
import { SOLFEGE, shuffled } from './museMaryData'
import type { Midi } from './museMaryData'
import { SingleStaff, StaffNote, TaskFeedback, TaskHeading } from './MuseVisuals'
import { StaffHomes } from './MuseBasicTasks'
import type { ChoiceItem, TaskDone } from './MuseBasicTasks'

function SoundIcon() {
  return <svg className="muse-l3-sound-icon" viewBox="0 0 40 40" aria-hidden="true"><path d="M7 16h7l9-8v24l-9-8H7z" /><path d="M28 14c3 3 3 9 0 12M32 10c5 5 5 15 0 20" /></svg>
}

export function Lesson3ChoiceTask({ title, guide, items, seed, onDone, listenLabel = '再听一次' }: {
  title: string
  guide?: string
  items: ChoiceItem[]
  seed: number
  onDone: TaskDone
  listenLabel?: string
}) {
  const generated = useMemo(() => shuffled(items, seed).map((item, index) => ({ ...item, optionOrder: shuffled(item.options, seed + index * 97 + 11) })), [items, seed])
  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [correct, setCorrect] = useState(false)
  const [feedback, setFeedback] = useState('')
  const logs = useRef<Record<string, unknown>[]>([])
  const replayCounts = useRef<number[]>([])
  const startedAt = useRef(Date.now())
  const alive = useRef(true)
  const item = generated[index]

  useEffect(() => {
    alive.current = true
    return () => { alive.current = false; stopLesson3Audio() }
  }, [])

  const play = async () => {
    if (!item.audio || playing) return
    setPlaying(true)
    setFeedback('')
    try { await playLesson3Sequence(item.audio) }
    catch { if (alive.current) setFeedback('真实钢琴声音没有加载好，请再点一次播放。') }
    finally { if (alive.current) setPlaying(false) }
  }

  useEffect(() => {
    setSelected(null)
    setCorrect(false)
    setFeedback('')
    startedAt.current = Date.now()
    if (item.audio && item.requiresPlayback !== false) void play()
    else stopLesson3Audio()
    return () => stopLesson3Audio()
    // 每一小题只自动播放一次，重试不重新出题。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index])

  const answer = async (option: string) => {
    if (playing || correct) return
    const previous = logs.current[index]
    const attemptCount = Number(previous?.attemptCount ?? 0) + 1
    logs.current[index] = {
      itemId: item.id,
      firstAnswer: previous?.firstAnswer ?? option,
      firstAttemptCorrect: previous?.firstAttemptCorrect ?? option === item.answer,
      attemptCount,
      finalCorrect: option === item.answer,
      replayCount: replayCounts.current[index] ?? 0,
      optionOrder: item.optionOrder,
      correctIndex: item.optionOrder.indexOf(item.answer),
      durationMs: Date.now() - startedAt.current,
      data: item.data,
    }
    setSelected(option)
    if (option === item.answer) {
      setCorrect(true)
      setFeedback(item.correctFeedback ?? `答对了，是${item.answer}。`)
    } else {
      setFeedback(item.retryFeedback ?? '这次没有选对，卡片会弹回来。再听一听，在原题重试。')
    }
    if (item.audio) {
      setPlaying(true)
      try { await playLesson3Sequence(item.audio) }
      catch { if (alive.current) setFeedback('声音没有加载好，请再听一次。') }
      finally { if (alive.current) setPlaying(false) }
    }
  }

  const next = () => {
    stopLesson3Audio()
    if (index + 1 < generated.length) setIndex(index + 1)
    else onDone({ items: logs.current, completed: true })
  }

  return <section className="muse-task muse-l3-choice-task">
    <TaskHeading title={item.prompt ?? title} guide={item.guide ?? guide} />
    {item.display && <div className="muse-task-visual">{item.display}</div>}
    <div className="muse-choice-grid">
      {item.optionOrder.map(option => <button
        key={option}
        type="button"
        className={`muse-choice${selected === option ? ' selected' : ''}${correct && option === item.answer ? ' correct' : ''}${!correct && selected === option && feedback ? ' wrong' : ''}`}
        disabled={playing || correct}
        onClick={() => void answer(option)}
      >{option}</button>)}
    </div>
    <TaskFeedback type={correct ? 'correct' : feedback ? 'retry' : 'info'}>{playing ? '先听完整，再选择。' : feedback}</TaskFeedback>
    <div className="muse-actions">
      {item.audio && <button type="button" className="btn ghost" disabled={playing || correct} onClick={() => { replayCounts.current[index] = (replayCounts.current[index] ?? 0) + 1; void play() }}>{playing ? '正在播放…' : listenLabel}</button>}
      {correct && <button type="button" className="btn primary" disabled={playing} onClick={next}>{index + 1 < generated.length ? '下一题' : '完成这个任务'}</button>}
    </div>
  </section>
}

type Level = 'low' | 'middle' | 'high'
const LEVEL_MIDI: Record<Level, Midi> = { low: 60, middle: 62, high: 64 }
const LEVEL_NAME: Record<Level, string> = { low: '低', middle: '中', high: '高' }
type PlacementMethod = 'tap' | 'drag'

export function Lesson3OrderStairsTask({ mode, seed, onDone }: { mode: 'sound' | 'solfege'; seed: number; onDone: TaskDone }) {
  const cards = useMemo(() => shuffled<Midi>([60, 62, 64], seed), [seed])
  const [selected, setSelected] = useState<Midi | null>(null)
  const [placed, setPlaced] = useState<Partial<Record<Level, Midi>>>({})
  const [dragging, setDragging] = useState<Midi | null>(null)
  const [dragOver, setDragOver] = useState<Level | null>(null)
  const [lastPlaced, setLastPlaced] = useState<Midi | null>(null)
  const [wrongLevel, setWrongLevel] = useState<Level | null>(null)
  const [message, setMessage] = useState('')
  const [errors, setErrors] = useState(0)
  const [plays, setPlays] = useState(0)
  const [finishedAudio, setFinishedAudio] = useState(false)
  const names = useRef(new Map(cards.map((midi, index) => [midi, `声音卡${['①', '②', '③'][index]}`])))
  const placements = useRef<{ pitch: Midi; level: Level; correct: boolean; method: PlacementMethod }[]>([])
  const complete = Object.keys(placed).length === 3

  const play = (events: Parameters<typeof playLesson3Sequence>[0]) => {
    void playLesson3Sequence(events).catch(() => setMessage('真实钢琴声音没有加载好，请再点一次。'))
  }
  const playCard = (midi: Midi) => { play([{ at: 0, beats: 0.75, midi }]) }

  useEffect(() => {
    if (mode === 'sound') play([64, 62, 60].map((midi, at) => ({ at, beats: 0.7, midi: midi as Midi })))
    return () => stopLesson3Audio()
    // 仅在进入任务时播放完整示范。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode])

  useEffect(() => {
    if (lastPlaced === null) return
    const timer = window.setTimeout(() => setLastPlaced(null), 340)
    return () => window.clearTimeout(timer)
  }, [lastPlaced])

  const place = (level: Level, midi: Midi | null, method: PlacementMethod) => {
    if (midi === null || complete || placed[level]) return
    setDragging(null)
    setDragOver(null)
    const correct = LEVEL_MIDI[level] === midi
    placements.current.push({ pitch: midi, level, correct, method })
    if (!correct) {
      setErrors(value => value + 1)
      setWrongLevel(level)
      setLastPlaced(null)
      setMessage(`${mode === 'sound' ? names.current.get(midi) : SOLFEGE[midi]}没有放在这里，卡片已退回；放对的不会清空。`)
      window.setTimeout(() => setWrongLevel(null), 520)
      playCard(midi)
      return
    }
    const next = { ...placed, [level]: midi }
    setPlaced(next)
    setSelected(null)
    setWrongLevel(null)
    setLastPlaced(midi)
    setMessage(`${mode === 'sound' ? names.current.get(midi) : SOLFEGE[midi]}已落到${LEVEL_NAME[level]}台阶，放对了。`)
    playCard(midi)
  }

  const card = (midi: Midi, isPlaced: boolean) => <button
    key={midi}
    type="button"
    data-pitch={midi}
    draggable={!isPlaced}
    className={`muse-l3-order-card${selected === midi ? ' selected' : ''}${dragging === midi ? ' dragging' : ''}${lastPlaced === midi && isPlaced ? ' just-placed' : ''}`}
    aria-label={`${mode === 'sound' ? names.current.get(midi) : SOLFEGE[midi]}，${isPlaced ? `已放在${LEVEL_NAME[(Object.keys(placed) as Level[]).find(level => placed[level] === midi) ?? 'low']}台阶` : '点按选择并播放，或拖动'}`}
    onDragStart={event => {
      setSelected(midi)
      setDragging(midi)
      setDragOver(null)
      setMessage('拖到金色台阶，出现“松开，放在这里”再松手。')
      event.dataTransfer.setData('text/plain', String(midi))
      event.dataTransfer.effectAllowed = 'move'
    }}
    onDragEnd={() => { setDragging(null); setDragOver(null) }}
    onClick={() => {
      if (!isPlaced) { setSelected(midi); setPlays(value => value + 1); setMessage('已拿起这张卡，再点一个空台阶。') }
      playCard(midi)
    }}
  >
    {mode === 'sound' ? <><SoundIcon /><strong>{names.current.get(midi)}</strong><span>{isPlaced ? SOLFEGE[midi] : dragging === midi ? '找金色台阶' : '点按或拖动'}</span></> : <><strong className="muse-l3-solfege">{SOLFEGE[midi]}</strong><span>{isPlaced ? '已放好' : '点按或拖动'}</span></>}
  </button>

  return <section className="muse-task">
    <TaskHeading title={mode === 'sound' ? '把三个音送上声音台阶' : '把三个名字放到它们的位置'} guide={mode === 'sound' ? '点按卡片再点台阶，或直接拖动。每张卡都可以先听。' : '把 do、re、mi 送到低、中、高的家；放完后看看台阶变成什么。'} />
    <div className="muse-l3-step-board" aria-label="低、中、高三个台阶">
      {(['high', 'middle', 'low'] as Level[]).map(level => <div
        key={level}
        className={`muse-l3-step-slot ${level}${wrongLevel === level ? ' wrong' : ''}${dragOver === level && !placed[level] ? ' drag-target' : ''}`}
        onDragEnter={event => { if (!placed[level]) { event.preventDefault(); setDragOver(level) } }}
        onDragOver={event => { if (!placed[level]) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; setDragOver(level) } }}
        onDragLeave={event => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragOver(current => current === level ? null : current) }}
        onDrop={event => { event.preventDefault(); place(level, Number(event.dataTransfer.getData('text/plain')) as Midi || selected, 'drag') }}
      >
        <span className="muse-l3-step-label">{LEVEL_NAME[level]}</span>
        {placed[level] ? card(placed[level], true) : <button type="button" className="muse-l3-empty-slot" onClick={() => place(level, selected, 'tap')}>{dragOver === level ? '松开，放在这里' : selected !== null ? '点这里放下' : '放在这里'}</button>}
      </div>)}
    </div>
    {!complete && <div className="muse-l3-pending-cards">{cards.filter(midi => !Object.values(placed).includes(midi)).map(midi => card(midi, false))}</div>}
    <TaskFeedback type={complete ? 'correct' : errors ? 'retry' : 'info'}>{complete ? '三个位置都放好了。' : message || '点一张卡，再点目标位置；也可以直接拖动。'}</TaskFeedback>
    {complete && mode === 'solfege' && <div className="muse-reveal muse-l3-staff-reveal"><p>台阶变成了高音谱表上的三个家。</p><StaffHomes showNames /></div>}
    <div className="muse-actions wrap">
      {mode === 'sound' && !complete && <button type="button" className="btn ghost" onClick={() => play([64, 62, 60].map((midi, at) => ({ at, beats: 0.7, midi: midi as Midi })))}>从头听三个音</button>}
      {complete && <button type="button" className="btn ghost" onClick={() => { setFinishedAudio(true); play([60, 62, 64].map((midi, at) => ({ at, beats: 0.7, midi: midi as Midi }))) }}>从低到高听一遍</button>}
      {complete && <button type="button" className="btn primary" onClick={() => onDone({ sequence: [64, 62, 60], placements: placements.current, errorCount: errors, cardPlays: plays, replayed: finishedAudio, usedDrag: placements.current.some(item => item.method === 'drag'), completed: true })}>继续</button>}
    </div>
  </section>
}

export function Lesson3StaffRevealTask({ onDone }: { onDone: TaskDone }) {
  const [next, setNext] = useState(0)
  const [active, setActive] = useState<Midi | null>(null)
  const [plays, setPlays] = useState<Midi[]>([])
  const [feedback, setFeedback] = useState('')
  const expected: Midi[] = [60, 62, 64]
  useEffect(() => () => stopLesson3Audio(), [])
  const listen = async (midi: Midi) => {
    setActive(midi)
    setPlays(previous => [...previous, midi])
    try { await playLesson3Single(midi) }
    catch { setFeedback('真实钢琴声音没有加载好，请再点一次音符。') }
    if (midi === expected[next]) setNext(value => value + 1)
  }
  return <section className="muse-task">
    <TaskHeading title="它们在高音谱表上的家" guide="本单元先固定这三个家。按 do、re、mi 的顺序点一点。" />
    <StaffHomes active={active} onNoteClick={midi => void listen(midi)} />
    <TaskFeedback type={next === 3 ? 'correct' : feedback ? 'retry' : 'info'}>{feedback || (next === 3 ? 'do 在下加一线，re 在下加一间，mi 在第一线。' : `下一点：${expected[next] ? SOLFEGE[expected[next]] : ''}`)}</TaskFeedback>
    <div className="muse-actions">
      <button type="button" className="btn ghost" onClick={() => { void playLesson3Sequence(expected.map((midi, at) => ({ at, beats: 0.75, midi }))).catch(() => setFeedback('声音没有加载好，请再听一次。')) }}>全部听一遍</button>
      {next === 3 && <button type="button" className="btn primary" onClick={() => onDone({ notePlays: plays, revealOrder: expected, completed: true })}>继续</button>}
    </div>
  </section>
}

const STAFF_POSITION: Record<Midi, { y: number; name: string }> = {
  60: { y: 115, name: '下加一线' },
  62: { y: 107.5, name: '下加一间' },
  64: { y: 100, name: '第一线' },
}
const STAFF_MIDIS: Midi[] = [60, 62, 64]

function nearestStaffMidi(y: number): Midi {
  return STAFF_MIDIS.reduce((nearest, midi) => Math.abs(STAFF_POSITION[midi].y - y) < Math.abs(STAFF_POSITION[nearest].y - y) ? midi : nearest, 60)
}

export function Lesson3StaffPlaceTask({ seed, onDone }: { seed: number; onDone: TaskDone }) {
  const items = useMemo(() => shuffled<Midi>([62, 60, 64], seed), [seed])
  const [index, setIndex] = useState(0)
  const [phase, setPhase] = useState<'staff' | 'keys'>('staff')
  const [selected, setSelected] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [dragY, setDragY] = useState<number | null>(null)
  const [hoverMidi, setHoverMidi] = useState<Midi | null>(null)
  const hoverRef = useRef<Midi | null>(null)
  const [correct, setCorrect] = useState(false)
  const [wrongPlacement, setWrongPlacement] = useState<Midi | null>(null)
  const [feedback, setFeedback] = useState('')
  const [usedReference, setUsedReference] = useState(false)
  const logs = useRef<Record<string, unknown>[]>([])
  const boardRef = useRef<SVGSVGElement | null>(null)
  const pointer = useRef<{ id: number; startY: number; moved: boolean } | null>(null)
  const target = items[index]

  const play = (events: Parameters<typeof playLesson3Sequence>[0]) => {
    void playLesson3Sequence(events).catch(() => setFeedback('真实钢琴声音没有加载好，请再听一次。'))
  }

  useEffect(() => {
    if (phase !== 'staff') return
    setCorrect(false)
    setSelected(false)
    setDragging(false)
    setDragY(null)
    setHoverMidi(null)
    hoverRef.current = null
    setWrongPlacement(null)
    setFeedback('')
    play([{ at: 0, beats: 0.8, midi: target }])
    return () => stopLesson3Audio()
    // target 是唯一需要自动播放的新小题。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, phase])

  const updateDrag = (clientY: number) => {
    const rect = boardRef.current?.getBoundingClientRect()
    if (!rect) return
    const y = Math.max(91, Math.min(155, (clientY - rect.top) * 190 / rect.height))
    const nearest = nearestStaffMidi(y)
    setDragY(y)
    setHoverMidi(nearest)
    hoverRef.current = nearest
  }

  const place = async (midi: Midi, method: PlacementMethod) => {
    if (correct) return
    const previous = logs.current[index]
    const attemptCount = Number(previous?.attemptCount ?? 0) + 1
    logs.current[index] = {
      pitch: target,
      selectedPosition: STAFF_POSITION[midi].name,
      firstAttemptCorrect: previous?.firstAttemptCorrect ?? midi === target,
      attemptCount,
      finalCorrect: midi === target,
      method,
      usedReference,
    }
    setSelected(false)
    setHoverMidi(null)
    hoverRef.current = null
    if (midi === target) {
      setWrongPlacement(null)
      setCorrect(true)
      setFeedback(`吸附成功：${SOLFEGE[target]}在${STAFF_POSITION[target].name}。`)
      play([{ at: 0, beats: 0.8, midi: target }])
    } else {
      setWrongPlacement(midi)
      setFeedback(`刚才落在${STAFF_POSITION[midi].name}，不是这个声音的家。音符已退回，再听一听。`)
      play(([60, 62, 64, target] as Midi[]).map((pitch, at) => ({ at: at * 0.8, beats: 0.55, midi: pitch })))
      window.setTimeout(() => setWrongPlacement(null), 500)
    }
  }

  const startDrag = (event: ReactPointerEvent<SVGGElement>) => {
    if (correct || event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    pointer.current = { id: event.pointerId, startY: event.clientY, moved: false }
    setDragging(true)
    setSelected(true)
    setDragY(155)
    setWrongPlacement(null)
  }
  const moveDrag = (event: ReactPointerEvent<SVGGElement>) => {
    const current = pointer.current
    if (!current || current.id !== event.pointerId) return
    if (Math.abs(event.clientY - current.startY) > 3) current.moved = true
    if (current.moved) updateDrag(event.clientY)
  }
  const endDrag = (event: ReactPointerEvent<SVGGElement>) => {
    const current = pointer.current
    if (!current || current.id !== event.pointerId) return
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    pointer.current = null
    setDragging(false)
    setDragY(null)
    if (current.moved && hoverRef.current) void place(hoverRef.current, 'drag')
    else setSelected(true)
  }

  if (phase === 'keys') return <Lesson3SolfegeKeysTask seed={seed + 71} staffLogs={logs.current} onDone={onDone} />

  return <section className="muse-task">
    <TaskHeading title="听一听，把音符放到它的家" guide="按住圆形音符上下拖动，靠近线或间时会显示唱名；松手吸附。也可以点音符，再点位置。" />
    <div className="muse-l3-staff-board">
      <svg ref={boardRef} viewBox="0 0 320 190" role="img" aria-label="可拖动音符的高音谱表，包含下加一线、下加一间和第一线">
        {[40, 55, 70, 85, 100].map(y => <path key={y} d={`M18 ${y} H302`} className="muse-l3-staff-line" />)}
        <text x="22" y="103" className="muse-clef">𝄞</text>
        {STAFF_MIDIS.map(midi => {
          const position = STAFF_POSITION[midi]
          const highlighted = hoverMidi === midi || (correct && target === midi)
          return <g
            key={midi}
            className={`muse-l3-staff-target${highlighted ? ' highlighted' : ''}${selected || dragging ? ' available' : ''}`}
            role="button"
            tabIndex={0}
            aria-label={`选择${SOLFEGE[midi]}，${position.name}`}
            onClick={() => { if (selected && !dragging) void place(midi, 'tap') }}
            onKeyDown={event => { if ((event.key === 'Enter' || event.key === ' ') && selected) { event.preventDefault(); void place(midi, 'tap') } }}
          >
            <rect x="82" y={position.y - 7} width="168" height="14" rx="7" />
            {midi === 60 && <path d={`M135 ${position.y} H185`} className="muse-l3-ledger-line" />}
            {((dragging && hoverMidi === midi) || (correct && target === midi)) && <text x="258" y={position.y + 4} className="muse-l3-position-name">{SOLFEGE[midi]}</text>}
          </g>
        })}
        {correct && <g className="muse-l3-note-just-placed"><StaffNote midi={target} x={160} /><circle cx="160" cy={STAFF_POSITION[target].y} r="23" className="muse-l3-success-ring" /></g>}
        {wrongPlacement && !correct && <g className="muse-l3-note-wrong"><StaffNote midi={wrongPlacement} x={160} /></g>}
        {!correct && <g
          className={`muse-l3-note-handle${dragging ? ' dragging' : ''}${selected ? ' selected' : ''}`}
          transform={`translate(160 ${dragY ?? 155})`}
          role="button"
          tabIndex={0}
          aria-label="待放音符，按住上下拖动，或点按后选择位置"
          onPointerDown={startDrag}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onKeyDown={event => {
            if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelected(true) }
            if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
              event.preventDefault()
              const current = hoverRef.current ?? 60
              const next = STAFF_MIDIS[Math.max(0, Math.min(2, STAFF_MIDIS.indexOf(current) + (event.key === 'ArrowUp' ? 1 : -1)))]
              hoverRef.current = next
              setHoverMidi(next)
              setDragY(STAFF_POSITION[next].y)
              setSelected(true)
            }
          }}
        >
          <circle r="25" />
          <ellipse cx="0" cy="4" rx="10" ry="7" transform="rotate(-18)" />
          <path d="M9 1 V-29" />
          <text x="0" y="-36" textAnchor="middle">↕</text>
        </g>}
        <text x="160" y="187" textAnchor="middle" className="muse-l3-drag-hint">{dragging && hoverMidi ? `${SOLFEGE[hoverMidi]} · ${STAFF_POSITION[hoverMidi].name} · 松手放下` : correct ? '音符已经吸附到正确位置' : selected ? '再点一个金色位置' : '按住音符，上下拖动'}</text>
      </svg>
    </div>
    {selected && !dragging && !correct && <div className="muse-l3-staff-tap-options" aria-label="点按选择谱面位置">
      {STAFF_MIDIS.map(midi => <button key={midi} type="button" data-staff-choice={midi} onClick={() => void place(midi, 'tap')}><strong>{SOLFEGE[midi]}</strong><span>{STAFF_POSITION[midi].name}</span></button>)}
    </div>}
    <TaskFeedback type={correct ? 'correct' : feedback ? 'retry' : 'info'}>{feedback}</TaskFeedback>
    <div className="muse-actions wrap">
      <button type="button" className="btn ghost" onClick={() => play([{ at: 0, beats: 0.8, midi: target }])}>重听当前音</button>
      <button type="button" className="btn ghost" onClick={() => { setUsedReference(true); play([{ at: 0, beats: 0.6, midi: 60 }, { at: 0.9, beats: 0.6, midi: target }]) }}>听 do 参照</button>
      {correct && <button type="button" className="btn primary" onClick={() => { if (index === 2) setPhase('keys'); else setIndex(index + 1) }}>{index === 2 ? '接着找琴键' : '下一题'}</button>}
    </div>
  </section>
}

function Lesson3SolfegeKeysTask({ seed, staffLogs, onDone }: { seed: number; staffLogs: Record<string, unknown>[]; onDone: TaskDone }) {
  const cards = useMemo(() => shuffled<Midi>([60, 62, 64], seed), [seed])
  const [selected, setSelected] = useState<Midi | null>(null)
  const [placed, setPlaced] = useState<Partial<Record<Midi, Midi>>>({})
  const [dragOver, setDragOver] = useState<Midi | null>(null)
  const [lastPlaced, setLastPlaced] = useState<Midi | null>(null)
  const [wrongKey, setWrongKey] = useState<Midi | null>(null)
  const [errors, setErrors] = useState(0)
  const [message, setMessage] = useState('把 do、re、mi 圆片送到从左到右的三个琴键。')
  const placements = useRef<{ pitch: Midi; key: Midi; correct: boolean; method: PlacementMethod }[]>([])
  const complete = Object.keys(placed).length === 3
  useEffect(() => () => stopLesson3Audio(), [])

  const place = (pitch: Midi | null, key: Midi, method: PlacementMethod) => {
    if (pitch === null || placed[key]) return
    setDragOver(null)
    const correct = pitch === key
    placements.current.push({ pitch, key, correct, method })
    if (!correct) {
      setErrors(value => value + 1)
      setWrongKey(key)
      setMessage(`${SOLFEGE[pitch]}圆片已退回，再找找它的琴键。`)
      window.setTimeout(() => setWrongKey(null), 500)
    } else {
      setPlaced(previous => ({ ...previous, [key]: pitch }))
      setSelected(null)
      setLastPlaced(pitch)
      setMessage(`${SOLFEGE[pitch]}找到琴键了。`)
      window.setTimeout(() => setLastPlaced(null), 340)
    }
    void playLesson3Single(pitch).catch(() => setMessage('真实钢琴声音没有加载好，请再点一次圆片。'))
  }

  return <section className="muse-task">
    <TaskHeading title="再把三个名字送到琴键上" guide="参考刚才的谱面位置，把音名圆片拖到对应琴键；点圆片再点琴键也可以。" />
    <div className="muse-l3-key-board" aria-label="从左到右三个琴键">
      <div className="muse-l3-black-keys" aria-hidden="true"><span /><span /></div>
      {STAFF_MIDIS.map((key, index) => <div
        key={key}
        data-key={key}
        className={`muse-l3-key-target${dragOver === key && !placed[key] ? ' drag-target' : ''}${wrongKey === key ? ' wrong' : ''}`}
        onDragOver={event => { if (!placed[key]) { event.preventDefault(); setDragOver(key) } }}
        onDragLeave={() => setDragOver(current => current === key ? null : current)}
        onDrop={event => { event.preventDefault(); place(Number(event.dataTransfer.getData('text/plain')) as Midi || selected, key, 'drag') }}
      >
        <span className="muse-l3-key-index">{['左', '中', '右'][index]}</span>
        {placed[key] ? <span className={`muse-l3-name-disc placed${lastPlaced === key ? ' just-placed' : ''}`}>{SOLFEGE[key]}</span> : <button type="button" onClick={() => place(selected, key, 'tap')}>{dragOver === key ? '松手放下' : '放在这里'}</button>}
      </div>)}
    </div>
    <div className="muse-l3-disc-row">
      {cards.filter(midi => !Object.values(placed).includes(midi)).map(midi => <button
        key={midi}
        type="button"
        className={`muse-l3-name-disc${selected === midi ? ' selected' : ''}`}
        draggable
        onDragStart={event => { setSelected(midi); event.dataTransfer.setData('text/plain', String(midi)); event.dataTransfer.effectAllowed = 'move' }}
        onDragEnd={() => setDragOver(null)}
        onClick={() => { setSelected(midi); setMessage(`已拿起 ${SOLFEGE[midi]}，再点它的琴键。`); void playLesson3Single(midi).catch(() => setMessage('声音没有加载好，请再点一次圆片。')) }}
      >{SOLFEGE[midi]}</button>)}
    </div>
    <TaskFeedback type={complete ? 'correct' : errors ? 'retry' : 'info'}>{complete ? '三个唱名都找到了自己的琴键。' : message}</TaskFeedback>
    {complete && <div className="muse-actions"><button type="button" className="btn primary" onClick={() => onDone({ items: staffLogs, keyPlacements: placements.current, keyErrorCount: errors, usedDrag: placements.current.some(item => item.method === 'drag'), completed: true })}>完成这个任务</button></div>}
  </section>
}

type MatchKind = 'sound' | 'name' | 'staff'
type Point = { x: number; y: number }
type Line = { from: Point; to: Point; kind: 'matched' | 'pending' | 'wrong' }
type MatchDrag = { pointerId: number; kind: MatchKind; midi: Midi; startX: number; startY: number; moved: boolean }

export function Lesson3TripleMatchTask({ seed, onDone }: { seed: number; onDone: TaskDone }) {
  const columns = useMemo(() => ({
    sound: shuffled<Midi>([60, 62, 64], seed),
    name: shuffled<Midi>([60, 62, 64], seed + 19),
    staff: shuffled<Midi>([60, 62, 64], seed + 37),
  }), [seed])
  const [sound, setSound] = useState<Midi | null>(null)
  const [name, setName] = useState<Midi | null>(null)
  const [staff, setStaff] = useState<Midi | null>(null)
  const [matched, setMatched] = useState<Midi[]>([])
  const [wrongPair, setWrongPair] = useState<{ name: Midi; staff: Midi } | null>(null)
  const [errors, setErrors] = useState(0)
  const [plays, setPlays] = useState(0)
  const [message, setMessage] = useState('从声音卡拉到唱名卡，再从唱名卡拉到谱面卡；依次点三张卡也可以。')
  const [liveLine, setLiveLine] = useState<{ from: Point; to: Point } | null>(null)
  const [lines, setLines] = useState<Line[]>([])
  const [measureVersion, setMeasureVersion] = useState(0)
  const boardRef = useRef<HTMLDivElement | null>(null)
  const cardsRef = useRef(new Map<string, HTMLButtonElement>())
  const dragRef = useRef<MatchDrag | null>(null)
  const done = matched.length === 3

  useEffect(() => () => stopLesson3Audio(), [])
  useEffect(() => {
    const board = boardRef.current
    if (!board) return
    const observer = new ResizeObserver(() => setMeasureVersion(value => value + 1))
    observer.observe(board)
    return () => observer.disconnect()
  }, [])

  const center = (kind: MatchKind, midi: Midi, side: 'left' | 'right' | 'center' = 'center'): Point | null => {
    const board = boardRef.current?.getBoundingClientRect()
    const card = cardsRef.current.get(`${kind}-${midi}`)?.getBoundingClientRect()
    if (!board || !card) return null
    const offset = side === 'right' ? card.width : side === 'left' ? 0 : card.width / 2
    return { x: card.left + offset - board.left, y: card.top + card.height / 2 - board.top }
  }
  const connect = (fromKind: MatchKind, fromMidi: Midi, toKind: MatchKind, toMidi: Midi, kind: Line['kind']): Line | null => {
    const from = center(fromKind, fromMidi, 'right')
    const to = center(toKind, toMidi, 'left')
    return from && to ? { from, to, kind } : null
  }

  useLayoutEffect(() => {
    const frame = requestAnimationFrame(() => {
      const next: Line[] = []
      matched.forEach(midi => {
        const first = connect('sound', midi, 'name', midi, 'matched')
        const second = connect('name', midi, 'staff', midi, 'matched')
        if (first) next.push(first)
        if (second) next.push(second)
      })
      if (sound !== null && name !== null && !matched.includes(sound)) {
        const pending = connect('sound', sound, 'name', name, 'pending')
        if (pending) next.push(pending)
      }
      if (wrongPair) {
        const wrong = connect('name', wrongPair.name, 'staff', wrongPair.staff, 'wrong')
        if (wrong) next.push(wrong)
      }
      setLines(next)
    })
    return () => cancelAnimationFrame(frame)
    // 连线随配对与布局重新测量，不依赖固定像素位置。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matched, sound, name, staff, wrongPair, columns, measureVersion])

  const choose = (kind: MatchKind, midi: Midi) => {
    if (matched.includes(midi)) return
    setWrongPair(null)
    if (kind === 'sound') {
      setSound(midi)
      setName(null)
      setStaff(null)
      setPlays(value => value + 1)
      setMessage('声音卡已拿起。接着拉线或点一张唱名卡。')
      void playLesson3Single(midi).catch(() => setMessage('真实钢琴声音没有加载好，请再点一次声音卡。'))
      return
    }
    if (kind === 'name') {
      if (sound === null) { setMessage('先选一张声音卡，再连唱名。'); return }
      setName(midi)
      setStaff(null)
      setMessage('第一段线连好了。再从这张唱名卡拉到谱面卡。')
      return
    }
    if (sound === null || name === null) { setMessage('先依次连接声音卡和唱名卡。'); return }
    setStaff(midi)
    if (sound === name && name === midi) {
      setMatched(previous => [...previous, sound])
      setSound(null)
      setName(null)
      setStaff(null)
      setMessage(`${SOLFEGE[midi]}的三个朋友连好了，彩色线会保留。`)
      void playLesson3Single(sound).catch(() => setMessage('声音没有加载好，请再听一次。'))
    } else {
      setErrors(value => value + 1)
      setWrongPair({ name, staff: midi })
      setName(null)
      setStaff(null)
      setMessage('最后一条线退回来了，已经连对的其他组会保留。再核对当前声音。')
      window.setTimeout(() => setWrongPair(null), 520)
    }
  }

  const localPoint = (clientX: number, clientY: number): Point | null => {
    const board = boardRef.current?.getBoundingClientRect()
    return board ? { x: clientX - board.left, y: clientY - board.top } : null
  }
  const startLine = (event: ReactPointerEvent<HTMLButtonElement>, kind: MatchKind, midi: Midi) => {
    if (event.button !== 0 || matched.includes(midi)) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = { pointerId: event.pointerId, kind, midi, startX: event.clientX, startY: event.clientY, moved: false }
  }
  const moveLine = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    if (drag.kind === 'staff' || (drag.kind === 'name' && sound === null)) return
    if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 6) return
    if (!drag.moved) {
      drag.moved = true
      choose(drag.kind, drag.midi)
    }
    const from = center(drag.kind, drag.midi)
    const to = localPoint(event.clientX, event.clientY)
    if (from && to) setLiveLine({ from, to })
  }
  const endLine = (event: ReactPointerEvent<HTMLButtonElement>, kind: MatchKind, midi: Midi) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    dragRef.current = null
    setLiveLine(null)
    if (!drag.moved) { choose(kind, midi); return }
    const element = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLButtonElement>('[data-match-kind]')
    const targetKind = element?.dataset.matchKind as MatchKind | undefined
    const targetMidi = Number(element?.dataset.midi) as Midi
    const expected = drag.kind === 'sound' ? 'name' : 'staff'
    if (element && targetKind === expected && STAFF_MIDIS.includes(targetMidi)) choose(expected, targetMidi)
    else setMessage('线没有落到下一张卡上，已收回。可以从选中的卡继续。')
  }

  const card = (kind: MatchKind, midi: Midi) => {
    const selected = kind === 'sound' ? sound === midi : kind === 'name' ? name === midi : staff === midi
    const isMatched = matched.includes(midi)
    return <button
      key={`${kind}-${midi}`}
      ref={node => { if (node) cardsRef.current.set(`${kind}-${midi}`, node); else cardsRef.current.delete(`${kind}-${midi}`) }}
      type="button"
      data-match-kind={kind}
      data-midi={midi}
      disabled={isMatched}
      className={`muse-l3-match-card ${kind}${selected ? ' selected' : ''}${isMatched ? ' matched' : ''}`}
      aria-label={`${kind === 'sound' ? `声音卡${SOLFEGE[midi]}` : kind === 'name' ? `唱名${SOLFEGE[midi]}` : `${SOLFEGE[midi]}谱面卡`}，${isMatched ? '已连好' : '拖动连线或点按选择'}`}
      onPointerDown={event => startLine(event, kind, midi)}
      onPointerMove={moveLine}
      onPointerUp={event => endLine(event, kind, midi)}
      onPointerCancel={() => { dragRef.current = null; setLiveLine(null) }}
      onClick={event => { if (event.detail === 0) choose(kind, midi) }}
    >
      {kind === 'sound' && <><SoundIcon /><strong>声音卡</strong><span>{isMatched ? SOLFEGE[midi] : '点听并连线'}</span></>}
      {kind === 'name' && <strong className="muse-l3-solfege">{SOLFEGE[midi]}</strong>}
      {kind === 'staff' && <SingleStaff midi={midi} />}
      {isMatched && <span className="muse-l3-match-check">✓</span>}
    </button>
  }
  const path = (line: { from: Point; to: Point }) => {
    const bend = Math.max(24, Math.abs(line.to.x - line.from.x) * 0.42)
    return `M${line.from.x} ${line.from.y} C${line.from.x + bend} ${line.from.y},${line.to.x - bend} ${line.to.y},${line.to.x} ${line.to.y}`
  }

  return <section className="muse-task">
    <TaskHeading title="把同一个声音的三个朋友连起来" guide="从声音卡拉线到唱名，再从唱名拉到谱面。连错只退回当前线，正确的组会保留。" />
    <div className="muse-l3-match-board" ref={boardRef}>
      <svg className="muse-l3-match-lines" aria-hidden="true">
        {lines.map((line, index) => <g key={`${line.kind}-${index}`} className={line.kind}><path d={path(line)} /><circle cx={line.from.x} cy={line.from.y} r="5" /><circle cx={line.to.x} cy={line.to.y} r="5" /></g>)}
        {liveLine && <g className="drawing"><path d={path(liveLine)} /><circle cx={liveLine.from.x} cy={liveLine.from.y} r="6" /><circle cx={liveLine.to.x} cy={liveLine.to.y} r="7" /></g>}
      </svg>
      {(['sound', 'name', 'staff'] as MatchKind[]).map(kind => <div key={kind} className={`muse-l3-match-column ${kind}`}><h2>{kind === 'sound' ? '听声音' : kind === 'name' ? '唱名' : '谱面'}</h2>{columns[kind].map(midi => card(kind, midi))}</div>)}
    </div>
    <TaskFeedback type={done ? 'correct' : errors ? 'retry' : 'info'}>{done ? '三组三向对应都完成了。' : message}</TaskFeedback>
    <div className="muse-actions wrap">
      <button type="button" className="btn ghost" onClick={() => { setSound(null); setName(null); setStaff(null); setLiveLine(null); setMessage('当前连接已拆开，已完成的连线保留。') }}>拆开当前连接</button>
      {done && <button type="button" className="btn ghost" onClick={() => { void playLesson3Sequence([60, 62, 64].map((midi, at) => ({ at, beats: 0.7, midi: midi as Midi }))).catch(() => setMessage('声音没有加载好，请再听一次。')) }}>从低到高回放</button>}
      {done && <button type="button" className="btn primary" onClick={() => onDone({ matches: matched, errorCount: errors, replayCount: plays, completed: true })}>完成</button>}
    </div>
  </section>
}
