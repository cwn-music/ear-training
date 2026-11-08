import { useEffect, useRef, useState } from 'react'
import type { TaskDone } from './MuseBasicTasks'
import { endMuseLiveNote, playMuseSequence, playSingle, prepareMuseAudio, startMuseLiveNote, stopMuseAudio } from './museAudio'
import type { AudioEvent } from './museAudio'
import { DURATION_BEATS, SOLFEGE, selectBars, timedNotes } from './museMaryData'
import type { Midi, ScoreNote } from './museMaryData'
import { DurationSymbol, PianoLine, ScoreView, TaskFeedback, TaskHeading, ThreeKeyPiano } from './MuseVisuals'

interface TapEvent { time: number; midi?: Midi }
interface HoldEvent { noteIndex: number; start: number; duration: number; automatic: boolean }

export interface RhythmStep {
  label: string
  notes: ScoreNote[]
  showSymbols?: boolean
  fadeLastHalf?: boolean
  guideAudio?: boolean
  showPendulum?: boolean
}

function RhythmStrip({ notes, showSymbols = true, fadeLastHalf = false, showNumbers = true }: { notes: ScoreNote[]; showSymbols?: boolean; fadeLastHalf?: boolean; showNumbers?: boolean }) {
  let onset = 0
  const timed = notes.map(note => {
    const value = { ...note, onset }
    onset += DURATION_BEATS[note.duration]
    return value
  })
  return (
    <div className="muse-rhythm-strip">
      <div className="muse-rhythm-beats">
        {Array.from({ length: onset }, (_, beat) => <span key={beat} className={fadeLastHalf && beat >= onset / 2 ? 'faded' : ''}>{showNumbers ? beat + 1 : '•'}</span>)}
      </div>
      <div className="muse-rhythm-notes" style={{ minWidth: onset * 64 }}>
        {timed.map((note, index) => (
          <div key={index} className={`muse-rhythm-note${fadeLastHalf && note.onset >= onset / 2 ? ' faded' : ''}`} style={{ left: note.onset * 64 + 12, width: DURATION_BEATS[note.duration] * 64 - 16 }}>
            {showSymbols ? <svg viewBox="-18 -50 36 58"><DurationSymbol duration={note.duration} /></svg> : <span className="muse-hold-line" />}
            <small>{note.duration === 'q' ? '点按' : `${DURATION_BEATS[note.duration]} 拍长音`}</small>
          </div>
        ))}
      </div>
    </div>
  )
}

export function RhythmTask({ title, guide, steps, onDone, participationOnly = false, bodyHold = false, afterPlayback }: {
  title: string
  guide?: string
  steps: RhythmStep[]
  onDone: TaskDone
  participationOnly?: boolean
  bodyHold?: boolean
  afterPlayback?: (onComplete: () => void) => React.ReactNode
}) {
  const [stepIndex, setStepIndex] = useState(0)
  const [bpm, setBpm] = useState(60)
  const [phase, setPhase] = useState<'ready' | 'countIn' | 'performing' | 'success' | 'retry'>('ready')
  const [feedback, setFeedback] = useState('')
  const [autoSustain, setAutoSustain] = useState(false)
  const [usedAuto, setUsedAuto] = useState(false)
  const [retryCounts, setRetryCounts] = useState<Record<number, number>>({})
  const [supportUsed, setSupportUsed] = useState(false)
  const [pendulumOverride, setPendulumOverride] = useState(false)
  const taps = useRef<TapEvent[]>([])
  const holds = useRef<HoldEvent[]>([])
  const holdStart = useRef<{ time: number; noteIndex: number } | null>(null)
  const targetTimes = useRef<number[]>([])
  const performanceEpoch = useRef(0)
  const records = useRef<Record<string, unknown>[]>([])
  const timers = useRef<number[]>([])
  const alive = useRef(true)
  const step = steps[stepIndex]
  const timed = timedNotes([step.notes])
  const hasLong = step.notes.some(note => note.duration !== 'q')
  const beatMs = 60000 / bpm
  const windowMs = bpm === 50 ? 260 : 180

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      timers.current.forEach(timer => window.clearTimeout(timer))
      stopMuseAudio()
    }
  }, [])

  const nearestNote = (time: number) => {
    let best = 0
    let distance = Number.POSITIVE_INFINITY
    targetTimes.current.forEach((target, index) => {
      const current = Math.abs(time - target)
      if (current < distance) { best = index; distance = current }
    })
    return { noteIndex: best, distance }
  }

  const evaluate = () => {
    if (holdStart.current) {
      const info = holdStart.current
      const actualDuration = performance.now() - performanceEpoch.current - info.time
      const targetDuration = timed[info.noteIndex].beats * beatMs
      holds.current.push({ noteIndex: info.noteIndex, start: info.time, duration: autoSustain ? Math.max(actualDuration, targetDuration) : actualDuration, automatic: autoSustain })
      holdStart.current = null
      endMuseLiveNote()
    }
    const results = timed.map((note, index) => {
      const candidates = taps.current.map(tap => ({ ...tap, distance: Math.abs(tap.time - targetTimes.current[index]) })).filter(tap => tap.distance <= windowMs)
      const hit = candidates.length > 0
      const hold = holds.current.find(item => item.noteIndex === index && Math.abs(item.start - targetTimes.current[index]) <= windowMs)
      const longEnough = note.duration === 'q' || Boolean(hold && (hold.automatic || hold.duration >= note.beats * beatMs - 260))
      return hit && longEnough
    })
    const hitCount = results.filter(Boolean).length
    const record = {
      segment: step.label,
      targetTimes: [...targetTimes.current],
      tapTimes: taps.current.map(tap => tap.time),
      holdDurations: holds.current,
      hitCount,
      earlyLateCounts: {
        early: taps.current.filter(tap => timed.some((_, index) => tap.time < targetTimes.current[index] - windowMs)).length,
        late: taps.current.filter(tap => timed.some((_, index) => tap.time > targetTimes.current[index] + windowMs)).length,
      },
      supportBpm: bpm,
      supportUsed,
      usedAutoSustain: usedAuto,
      retryCount: retryCounts[stepIndex] ?? 0,
      completed: participationOnly || results.every(Boolean),
    }
    records.current[stepIndex] = record
    if (participationOnly || results.every(Boolean)) {
      setPhase('success')
      setFeedback(participationOnly ? '这一整段都跟下来了，没有按速度或毫秒评分。' : '这一段的到达和长音都完成了。')
    } else {
      setPhase('retry')
      setFeedback(hasLong ? '有声音提前结束或漏掉了。拍子还没走完时再留一会儿；只重试当前段。' : '还有拍点漏掉了，可以恢复钟摆或用更慢速度，只重试当前段。')
    }
  }

  const start = async () => {
    stopMuseAudio()
    timers.current.forEach(timer => window.clearTimeout(timer))
    timers.current = []
    taps.current = []
    holds.current = []
    holdStart.current = null
    setFeedback('')
    setPhase('countIn')
    await prepareMuseAudio()
    const countInBeats = 4
    const totalBeats = timed.reduce((sum, note) => sum + note.beats, 0)
    performanceEpoch.current = performance.now() + countInBeats * beatMs + 60
    targetTimes.current = timed.map(note => note.onset * beatMs)
    const events: AudioEvent[] = []
    for (let beat = 0; beat < countInBeats; beat += 1) events.push({ at: beat, beats: 0.12, kind: 'guide' })
    for (let beat = 0; beat < totalBeats; beat += 1) events.push({ at: countInBeats + beat, beats: 0.1, kind: 'beat' })
    if (step.guideAudio !== false) {
      timed.forEach(note => {
        if (note.duration === 'q' || !hasLong || !autoSustain) events.push({ at: countInBeats + note.onset, beats: note.duration === 'q' ? 0.28 : note.beats, midi: note.midi, kind: 'tone' })
      })
    }
    const countTimer = window.setTimeout(() => { if (alive.current) setPhase('performing') }, countInBeats * beatMs)
    timers.current.push(countTimer)
    const completed = await playMuseSequence(events, bpm, countInBeats + totalBeats)
    if (completed && alive.current) evaluate()
  }

  const pointerDown = () => {
    if (phase !== 'performing') return
    const time = performance.now() - performanceEpoch.current
    const nearest = nearestNote(time)
    taps.current.push({ time })
    if (timed[nearest.noteIndex]?.duration !== 'q') {
      holdStart.current = { time, noteIndex: nearest.noteIndex }
      if (!autoSustain) startMuseLiveNote(60)
      else {
        setUsedAuto(true)
        startMuseLiveNote(60)
      }
    } else {
      startMuseLiveNote(60)
      const timer = window.setTimeout(() => endMuseLiveNote(), 130)
      timers.current.push(timer)
    }
  }

  const pointerUp = () => {
    if (!holdStart.current) { endMuseLiveNote(); return }
    const startInfo = holdStart.current
    holdStart.current = null
    const actualDuration = performance.now() - performanceEpoch.current - startInfo.time
    const targetDuration = timed[startInfo.noteIndex].beats * beatMs
    const automatic = autoSustain
    holds.current.push({ noteIndex: startInfo.noteIndex, start: startInfo.time, duration: automatic ? Math.max(actualDuration, targetDuration) : actualDuration, automatic })
    if (automatic) {
      setUsedAuto(true)
      const remaining = Math.max(0, targetDuration - actualDuration)
      const timer = window.setTimeout(() => endMuseLiveNote(), remaining)
      timers.current.push(timer)
    } else {
      endMuseLiveNote()
      if (actualDuration < targetDuration - 260) setFeedback('拍子还没走完，再留一会儿。')
    }
  }

  const next = () => {
    stopMuseAudio()
    if (stepIndex + 1 < steps.length) {
      setStepIndex(stepIndex + 1)
      setPhase('ready')
      setFeedback('')
      taps.current = []
      holds.current = []
    } else onDone({ steps: records.current, completed: true })
  }

  return (
    <section className="muse-task" data-rhythm-phase={phase}>
      <TaskHeading title={title} guide={guide ?? '每段先听 4 拍预备，再开始；只反馈稍早、稍晚或接近。'} badge={bodyHold ? '长音时拍子继续走' : undefined} />
      <h2 className="muse-segment-title">{step.label}</h2>
      <RhythmStrip notes={step.notes} showSymbols={step.showSymbols} fadeLastHalf={step.fadeLastHalf} />
      {(step.showPendulum || pendulumOverride) && (phase === 'countIn' || phase === 'performing') && <div className="muse-pendulum" aria-label="匀速钟摆"><span /></div>}
      {step.showPendulum === false && <button type="button" className="btn ghost small" disabled={phase === 'countIn' || phase === 'performing'} onClick={() => { setPendulumOverride(!pendulumOverride); setSupportUsed(true) }}>{pendulumOverride ? '关闭钟摆' : '打开钟摆'}</button>}
      <div className={`muse-beat-status ${phase}`}>{phase === 'countIn' ? '预备拍：先听 4 拍' : phase === 'performing' ? '目标拍开始，跟着拍点' : '准备好后开始'}</div>
      <button
        type="button"
        className={`muse-tap-pad${bodyHold ? ' hold' : ''}`}
        disabled={phase !== 'performing'}
        onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); pointerDown() }}
        onPointerUp={pointerUp}
        onPointerCancel={pointerUp}
      >
        {bodyHold || hasLong ? '按住发声，线条结束再松开' : '跟着拍点，轻点这里'}
      </button>
      <TaskFeedback type={phase === 'success' ? 'correct' : phase === 'retry' ? 'retry' : 'info'}>{feedback}</TaskFeedback>
      <div className="muse-actions wrap">
        {(phase === 'ready' || phase === 'retry') && <button type="button" className="btn primary" onClick={() => { if (phase === 'retry') setRetryCounts(previous => ({ ...previous, [stepIndex]: (previous[stepIndex] ?? 0) + 1 })); void start() }}>{phase === 'retry' ? '重试本段' : '开始'}</button>}
        <button type="button" className="btn ghost" disabled={phase === 'countIn' || phase === 'performing'} onClick={() => { const slower = bpm === 60; setBpm(slower ? 50 : 60); setSupportUsed(slower || supportUsed) }}>{bpm === 60 ? '使用更慢 50 BPM' : '恢复 60 BPM'}</button>
        {hasLong && <button type="button" className={`btn ghost${autoSustain ? ' selected' : ''}`} disabled={phase === 'countIn' || phase === 'performing'} onClick={() => { setAutoSustain(!autoSustain); setUsedAuto(true) }}>{autoSustain ? '已开自动延音' : '自动延音辅助'}</button>}
        {phase === 'success' && <button type="button" className="btn primary" onClick={next}>{stepIndex + 1 < steps.length ? '下一段' : '完成这个任务'}</button>}
      </div>
      {afterPlayback?.(next)}
    </section>
  )
}

export interface PerformanceStep {
  label: string
  bars: number[]
  demoOnly?: boolean
}

export function PerformanceTask({ title, guide, steps, onDone, allowPitchWait = true, defaultHints = false, allowReview = false, finalFull = false }: {
  title: string
  guide?: string
  steps: PerformanceStep[]
  onDone: TaskDone
  allowPitchWait?: boolean
  defaultHints?: boolean
  allowReview?: boolean
  finalFull?: boolean
}) {
  const [stepIndex, setStepIndex] = useState(0)
  const [reviewBars, setReviewBars] = useState<number[] | null>(null)
  const [phase, setPhase] = useState<'idle' | 'pitchWait' | 'countIn' | 'performing' | 'success' | 'retry' | 'demo'>('idle')
  const [bpm, setBpm] = useState(60)
  const [autoSustain, setAutoSustain] = useState(false)
  const [hints, setHints] = useState(defaultHints)
  const [feedback, setFeedback] = useState('')
  const [pitchIndex, setPitchIndex] = useState(0)
  const [performanceNote, setPerformanceNote] = useState(0)
  const [activePitch, setActivePitch] = useState<Midi | null>(null)
  const [usedPitchWait, setUsedPitchWait] = useState(false)
  const [usedAuto, setUsedAuto] = useState(false)
  const [errorBars, setErrorBars] = useState<number[]>([])
  const [retryCount, setRetryCount] = useState(0)
  const [records, setRecords] = useState<Record<string, unknown>[]>([])
  const taps = useRef<TapEvent[]>([])
  const holds = useRef<HoldEvent[]>([])
  const holdStart = useRef<{ time: number; noteIndex: number; midi: Midi } | null>(null)
  const targetTimes = useRef<number[]>([])
  const performanceEpoch = useRef(0)
  const timers = useRef<number[]>([])
  const alive = useRef(true)
  const step = steps[stepIndex]
  const currentBars = reviewBars ?? step.bars
  const bars = selectBars(currentBars)
  const notes = timedNotes(bars)
  const beatMs = 60000 / bpm
  const windowMs = bpm === 50 ? 260 : 180

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      timers.current.forEach(timer => window.clearTimeout(timer))
      stopMuseAudio()
    }
  }, [])

  const demo = async () => {
    stopMuseAudio()
    setPhase('demo')
    setFeedback(reviewBars ? '正在听当前分句。' : '先听完整示范，注意每个长音。')
    const events: AudioEvent[] = []
    for (let beat = 0; beat < 4; beat += 1) events.push({ at: beat, beats: 0.12, kind: 'guide' })
    notes.forEach(note => events.push({ at: 4 + note.onset, beats: note.beats, midi: note.midi }))
    const completed = await playMuseSequence(events, bpm)
    if (!completed || !alive.current) return
    if (step.demoOnly && !reviewBars) {
      const record = { segment: step.label, bars: currentBars, demoReplayed: true, version: 'original', completed: true }
      setRecords(previous => [...previous.filter((_, index) => index !== stepIndex), record])
      setPhase('success')
      setFeedback('已经连续回放，音高和时值都来自同一份原谱。')
    } else {
      setPhase('idle')
      setFeedback('示范结束，可以用音高等待或节奏模式演奏。')
    }
  }

  const beginPitchWait = () => {
    stopMuseAudio()
    setPitchIndex(0)
    setUsedPitchWait(true)
    setPhase('pitchWait')
    setFeedback('音高等待模式：线条暂停，弹对当前键才前进。')
  }

  const pitchPick = async (midi: Midi) => {
    if (phase !== 'pitchWait') return
    setActivePitch(midi)
    const target = notes[pitchIndex]
    if (midi === target.midi) {
      await playSingle(midi, target.duration === 'q' ? 0.65 : Math.min(1.2, target.beats))
      if (pitchIndex + 1 === notes.length) {
        setPhase('idle')
        setFeedback('音高顺序完成了。现在切换到带 4 拍预备的节奏模式。')
      } else {
        setPitchIndex(pitchIndex + 1)
        setFeedback(`弹对了，下一个是 ${SOLFEGE[notes[pitchIndex + 1].midi]}。`)
      }
    } else {
      setFeedback(`刚才弹的是 ${SOLFEGE[midi]}，当前应找 ${SOLFEGE[target.midi]}；线条仍暂停。`)
      await playSingle(midi, 0.5)
    }
  }

  const nearestNote = (time: number) => {
    let best = 0
    let distance = Number.POSITIVE_INFINITY
    targetTimes.current.forEach((target, index) => {
      const current = Math.abs(time - target)
      if (current < distance) { best = index; distance = current }
    })
    return { noteIndex: best, distance }
  }

  const evaluate = () => {
    if (holdStart.current) {
      const info = holdStart.current
      const actualDuration = performance.now() - performanceEpoch.current - info.time
      const targetDuration = notes[info.noteIndex].beats * beatMs
      holds.current.push({ noteIndex: info.noteIndex, start: info.time, duration: autoSustain ? Math.max(actualDuration, targetDuration) : actualDuration, automatic: autoSustain })
      holdStart.current = null
      endMuseLiveNote()
    }
    const noteHits = notes.map((note, index) => {
      const hits = taps.current.map(tap => ({ ...tap, distance: Math.abs(tap.time - targetTimes.current[index]) })).filter(tap => tap.distance <= windowMs)
      const correctHit = hits.find(tap => tap.midi === note.midi)
      const hold = holds.current.find(item => item.noteIndex === index && Math.abs(item.start - targetTimes.current[index]) <= windowMs)
      const longEnough = note.duration === 'q' || Boolean(hold && (hold.automatic || hold.duration >= note.beats * beatMs - 260))
      return { bar: currentBars[note.bar - 1], noteIndex: note.noteIndex, target: note.midi, hit: Boolean(correctHit), longEnough, correct: Boolean(correctHit) && longEnough }
    })
    const wrongExtra = taps.current.filter(tap => {
      const nearest = nearestNote(tap.time)
      return nearest.distance > windowMs || notes[nearest.noteIndex].midi !== tap.midi
    }).length
    const failedBars = [...new Set(noteHits.filter(hit => !hit.correct).map(hit => hit.bar))]
    if (wrongExtra > 0 && failedBars.length === 0 && currentBars.length) failedBars.push(currentBars[0])
    const success = noteHits.every(hit => hit.correct) && wrongExtra === 0
    const record = {
      version: 'original',
      segment: step.label,
      bars: currentBars,
      noteHits,
      rhythmEvents: taps.current,
      holdDurations: holds.current,
      completedBars: success ? currentBars : [],
      usedPitchWaitMode: usedPitchWait,
      usedAutoSustain: usedAuto,
      usedHints: hints,
      supportBpm: bpm,
      wrongExtra,
      retryCount,
      reviewSegment: Boolean(reviewBars),
      completed: success,
    }
    if (!reviewBars) setRecords(previous => [...previous.filter((_, index) => index !== stepIndex), record])
    if (success) {
      if (reviewBars) {
        setReviewBars(null)
        setPhase('idle')
        setFeedback('出错分句已完成，再从头演奏整首。')
      } else {
        setPhase('success')
        setFeedback(step.demoOnly ? '连续回放完成。' : '这一段的音高、到达和长音都完成了。')
      }
    } else {
      setPhase('retry')
      setErrorBars(failedBars)
      setFeedback(finalFull ? '整首没有中断。结束后先重试出错分句，再从头顶完整演奏。' : '有错音或长音提前结束，只回到当前分句；不会扣生命。')
    }
  }

  const startPerformance = async () => {
    stopMuseAudio()
    timers.current.forEach(timer => window.clearTimeout(timer))
    timers.current = []
    taps.current = []
    holds.current = []
    holdStart.current = null
    setPhase('countIn')
    setFeedback('先听 4 拍预备，再从第一个音开始。')
    await prepareMuseAudio()
    const totalBeats = notes.reduce((sum, note) => sum + note.beats, 0)
    performanceEpoch.current = performance.now() + 4 * beatMs + 60
    targetTimes.current = notes.map(note => note.onset * beatMs)
    const events: AudioEvent[] = []
    for (let beat = 0; beat < 4; beat += 1) events.push({ at: beat, beats: 0.12, kind: 'guide' })
    for (let beat = 0; beat < totalBeats; beat += 1) events.push({ at: 4 + beat, beats: 0.1, kind: 'beat' })
    const timer = window.setTimeout(() => { if (alive.current) setPhase('performing') }, 4 * beatMs)
    timers.current.push(timer)
    const completed = await playMuseSequence(events, bpm, 4 + totalBeats)
    if (completed && alive.current) evaluate()
  }

  const keyDown = (midi: Midi) => {
    if (phase !== 'performing') return
    const time = performance.now() - performanceEpoch.current
    const nearest = nearestNote(time)
    taps.current.push({ time, midi })
    setPerformanceNote(nearest.noteIndex)
    setActivePitch(midi)
    if (notes[nearest.noteIndex]?.duration !== 'q') {
      holdStart.current = { time, noteIndex: nearest.noteIndex, midi }
      startMuseLiveNote(midi)
    } else {
      startMuseLiveNote(midi)
    }
  }

  const keyUp = (midi: Midi) => {
    setActivePitch(null)
    if (phase !== 'performing') { endMuseLiveNote(); return }
    if (!holdStart.current) { endMuseLiveNote(); return }
    const startInfo = holdStart.current
    holdStart.current = null
    const actualDuration = performance.now() - performanceEpoch.current - startInfo.time
    const targetDuration = notes[startInfo.noteIndex].beats * beatMs
    const automatic = autoSustain
    holds.current.push({ noteIndex: startInfo.noteIndex, start: startInfo.time, duration: automatic ? Math.max(actualDuration, targetDuration) : actualDuration, automatic })
    if (automatic) {
      setUsedAuto(true)
      const remaining = Math.max(0, targetDuration - actualDuration)
      const timer = window.setTimeout(() => { endMuseLiveNote(); setActivePitch(null) }, remaining)
      timers.current.push(timer)
    } else {
      endMuseLiveNote()
      if (actualDuration < targetDuration - 260) setFeedback('长音提前结束了，再留到线条终点。')
    }
    void midi
  }

  const next = () => {
    stopMuseAudio()
    if (stepIndex + 1 < steps.length) {
      setStepIndex(stepIndex + 1)
      setPhase('idle')
      setFeedback('')
      setPitchIndex(0)
      setRetryCount(0)
    } else onDone({ steps: records, version: 'original', usedSupports: { autoSustain: usedAuto, pitchWait: usedPitchWait, hints }, completed: true })
  }

  const beginReview = (barNumbers: number[]) => {
    stopMuseAudio()
    setReviewBars(barNumbers)
    setPhase('idle')
    setFeedback(`先复习第 ${barNumbers.join('、')} 小节，完成后回到整首。`)
  }

  return (
    <section className="muse-task" data-performance-phase={phase} data-bars={currentBars.join(',')} data-dev-record={import.meta.env.DEV ? JSON.stringify(records[stepIndex] ?? null) : undefined}>
      <TaskHeading title={title} guide={guide ?? '短音点按，长音持续到线条终点；每步都有 4 拍预备。'} badge={phase === 'pitchWait' ? '音高等待模式' : '原谱版 · 4/4'} />
      <h2 className="muse-segment-title">{reviewBars ? `复习第 ${reviewBars.join('、')} 小节` : step.label}</h2>
      <ScoreView bars={bars} barNumbers={currentBars} showNames={hints} currentBarIndex={notes[phase === 'pitchWait' ? pitchIndex : performanceNote]?.bar - 1} />
      <PianoLine bars={bars} currentNote={phase === 'pitchWait' ? pitchIndex : phase === 'performing' ? performanceNote : -1} />
      <div className={`muse-beat-status ${phase}`}>{phase === 'countIn' ? '预备拍 4 拍' : phase === 'performing' ? '节奏模式：正在演奏' : phase === 'pitchWait' ? `音高等待：第 ${pitchIndex + 1} / ${notes.length} 音` : '先分句，再连起来'}</div>
      {phase !== 'demo' && !step.demoOnly && <ThreeKeyPiano onPick={phase === 'pitchWait' ? midi => void pitchPick(midi) : undefined} onHoldStart={phase === 'performing' ? keyDown : undefined} onHoldEnd={phase === 'performing' ? keyUp : undefined} activePitch={activePitch} hints={hints} />}
      <TaskFeedback type={phase === 'success' ? 'correct' : phase === 'retry' ? 'retry' : 'info'}>{feedback}</TaskFeedback>
      <div className="muse-actions wrap">
        {(phase === 'idle' || phase === 'retry' || phase === 'demo') && <button type="button" className="btn ghost" disabled={phase === 'demo'} onClick={() => void demo()}>{step.demoOnly ? '连续回放' : '重听示范'}</button>}
        {allowPitchWait && phase === 'idle' && !step.demoOnly && <button type="button" className="btn ghost" onClick={beginPitchWait}>先练音高（等待模式）</button>}
        {(phase === 'idle' || phase === 'retry') && !step.demoOnly && <button type="button" className="btn primary" onClick={() => { if (phase === 'retry') setRetryCount(value => value + 1); void startPerformance() }}>{phase === 'retry' ? '重试当前分句' : finalFull && !reviewBars ? '开始整首' : '开始节奏演奏'}</button>}
        {step.demoOnly && phase === 'idle' && <button type="button" className="btn primary" onClick={() => void demo()}>连续回放</button>}
        <button type="button" className="btn ghost" disabled={phase === 'countIn' || phase === 'performing' || phase === 'demo'} onClick={() => setBpm(bpm === 60 ? 50 : 60)}>{bpm === 60 ? '更慢 50 BPM' : '恢复 60 BPM'}</button>
        <button type="button" className={`btn ghost${autoSustain ? ' selected' : ''}`} disabled={phase === 'countIn' || phase === 'performing' || phase === 'demo'} onClick={() => { setAutoSustain(!autoSustain); setUsedAuto(true) }}>{autoSustain ? '已开自动延音' : '自动延音'}</button>
        <button type="button" className="btn ghost" disabled={phase === 'countIn' || phase === 'performing'} onClick={() => setHints(!hints)}>{hints ? '关闭唱名提示' : '唱名提示'}</button>
        {phase === 'success' && <button type="button" className="btn primary" onClick={next}>{stepIndex + 1 < steps.length ? '下一步' : '完成'}</button>}
      </div>
      {allowReview && (phase === 'idle' || phase === 'retry') && !reviewBars && (
        <div className="muse-review-row">
          <span>分句复习：</span>
          {[[1, 2], [3, 4], [5, 6], [7, 8]].map(pair => <button key={pair.join('-')} type="button" className="btn ghost small" onClick={() => beginReview(pair)}>第 {pair.join('—')} 小节</button>)}
        </div>
      )}
      {phase === 'retry' && finalFull && errorBars.length > 0 && !reviewBars && <button type="button" className="btn primary" onClick={() => { const bar = errorBars[0]; beginReview(bar === 8 ? [7, 8] : [bar, Math.min(8, bar + 1)]) }}>先重试出错分句</button>}
    </section>
  )
}
