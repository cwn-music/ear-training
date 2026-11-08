import { useEffect, useMemo, useRef, useState } from 'react'
import type { TaskDone } from './MuseBasicTasks'
import { playMuseSequence, playSingle, stopMuseAudio } from './museAudio'
import type { AudioEvent } from './museAudio'
import { SOLFEGE, selectBars, shuffled, timedNotes } from './museMaryData'
import type { Midi } from './museMaryData'
import { PerformanceTask, RhythmTask } from './MuseRhythmTasks'
import { ScoreView, TaskFeedback, TaskHeading } from './MuseVisuals'

function EchoParticipation({ onChange }: { onChange: (value: { participated: boolean; usedMic: boolean; micPermissionState: string; retryCount: number }) => void }) {
  const [participated, setParticipated] = useState(false)
  const [usedMic, setUsedMic] = useState(false)
  const [permission, setPermission] = useState('notRequested')
  const [recording, setRecording] = useState(false)
  const [audioUrl, setAudioUrl] = useState<string | null>(null)
  const [retryCount, setRetryCount] = useState(0)
  const recorder = useRef<MediaRecorder | null>(null)
  const stream = useRef<MediaStream | null>(null)
  const chunks = useRef<Blob[]>([])
  const released = useRef(false)

  const release = () => {
    if (recorder.current?.state === 'recording') recorder.current.stop()
    stream.current?.getTracks().forEach(track => track.stop())
    stream.current = null
    setRecording(false)
  }

  useEffect(() => {
    onChange({ participated, usedMic, micPermissionState: permission, retryCount })
  }, [participated, usedMic, permission, retryCount])

  useEffect(() => {
    const visibility = () => { if (document.hidden) release() }
    document.addEventListener('visibilitychange', visibility)
    return () => {
      document.removeEventListener('visibilitychange', visibility)
      release()
      if (audioUrl) URL.revokeObjectURL(audioUrl)
      released.current = true
    }
  }, [audioUrl])

  const toggleRecording = async () => {
    if (recording) { release(); setParticipated(true); return }
    stopMuseAudio()
    setPermission('requesting')
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') throw new Error('unsupported')
      const media = await navigator.mediaDevices.getUserMedia({ audio: true })
      stream.current = media
      const instance = new MediaRecorder(media)
      recorder.current = instance
      chunks.current = []
      instance.ondataavailable = event => { if (event.data.size) chunks.current.push(event.data) }
      instance.onstop = () => {
        if (audioUrl) URL.revokeObjectURL(audioUrl)
        const url = URL.createObjectURL(new Blob(chunks.current, { type: instance.mimeType }))
        setAudioUrl(url)
        setParticipated(true)
        media.getTracks().forEach(track => track.stop())
      }
      instance.start()
      setUsedMic(true)
      setPermission('granted')
      setRecording(true)
    } catch {
      setPermission('unavailable')
      setRecording(false)
    }
  }

  return (
    <div className="muse-echo-input">
      <div className="muse-actions wrap">
        <button type="button" className="btn ghost" onClick={() => { setRetryCount(value => value + 1); void toggleRecording() }}>{recording ? '唱完了，停止录音' : usedMic ? '再唱一次' : '开始唱回去'}</button>
        {audioUrl && <button type="button" className="btn ghost" onClick={() => { stopMuseAudio(); const audio = new Audio(audioUrl); void audio.play() }}>听我的录音</button>}
        <button type="button" className="btn ghost" onClick={() => { release(); setParticipated(true) }}>我已模仿</button>
      </div>
      <p className="muse-privacy">录音只在本机即时回放，不上传、不长期保存，也不判断人声音准。{permission === 'unavailable' ? ' 当前不能录音，选择“我已模仿”即可继续。' : ''}</p>
      {participated && <TaskFeedback type="correct">唱完了，可以再听一次；这里只记录参与。</TaskFeedback>}
      {released.current && null}
    </div>
  )
}

export function SolfegeReadTask({ onDone }: { onDone: TaskDone }) {
  const bars = selectBars([1, 2])
  const notes = timedNotes(bars)
  const [pointIndex, setPointIndex] = useState(0)
  const [stage, setStage] = useState<'point' | 'continuous'>('point')
  const [feedback, setFeedback] = useState('先逐音点读，不管长短，只读名字。')
  const [notePlays, setNotePlays] = useState(0)
  const [echo, setEcho] = useState({ participated: false, usedMic: false, micPermissionState: 'notRequested', retryCount: 0 })
  const [playing, setPlaying] = useState(false)

  useEffect(() => () => stopMuseAudio(), [])

  const point = async (index: number) => {
    if (playing || stage !== 'point') return
    setPlaying(true)
    setNotePlays(value => value + 1)
    await playSingle(notes[index].midi, 0.7)
    setPlaying(false)
    if (index === pointIndex) {
      if (index + 1 === notes.length) {
        setStage('continuous')
        setFeedback('逐音点读完成。再按均匀时长连续读名，这不是原曲节奏演奏。')
      } else {
        setPointIndex(index + 1)
        setFeedback(`下一个是 ${SOLFEGE[notes[index + 1].midi]}。`)
      }
    } else setFeedback(`按顺序读，当前先点第 ${pointIndex + 1} 个音。`)
  }

  const continuous = async () => {
    stopMuseAudio()
    setPlaying(true)
    const events: AudioEvent[] = notes.map((note, index) => ({ at: index, beats: 0.75, midi: note.midi }))
    await playMuseSequence(events, 60)
    setPlaying(false)
    setFeedback('连续示范结束。可以唱 do、re、mi，也可以用“啦”参与。')
  }

  return (
    <section className="muse-task">
      <TaskHeading title="先不管长短，读出它们的名字" guide="mi—re—do—re｜mi—mi—mi。钢琴弹线条暂停，这里只读名字。" badge="只读唱名 · 不是原曲演奏" />
      <ScoreView bars={bars} barNumbers={[1, 2]} showNames onNoteClick={point} selectedNote={stage === 'point' ? pointIndex : null} />
      <div className="muse-solfege-text">mi—re—do—re｜mi—mi—mi</div>
      <TaskFeedback type={stage === 'continuous' ? 'correct' : 'info'}>{feedback}</TaskFeedback>
      {stage === 'continuous' && (
        <>
          <button type="button" className="btn ghost" disabled={playing} onClick={() => void continuous()}>{playing ? '正在示范…' : '连续示范（均匀读名）'}</button>
          <EchoParticipation onChange={setEcho} />
        </>
      )}
      <div className="muse-actions">
        {stage === 'continuous' && <button type="button" className="btn primary" disabled={!echo.participated || playing} onClick={() => onDone({ segment: [1, 2], notePlays, ...echo, strategy: 'evenSolfegeOnly', completed: true })}>完成这个任务</button>}
      </div>
    </section>
  )
}

type DetectiveItem = { id: string; type: 'pitch' | 'duration'; bar: number }

export function ErrorDetectiveTask({ seed, onDone }: { seed: number; onDone: TaskDone }) {
  const items = useMemo(() => shuffled<DetectiveItem>([{ id: 'I01', type: 'pitch', bar: 6 }, { id: 'I02', type: 'duration', bar: 2 }], seed), [seed])
  const [index, setIndex] = useState(0)
  const [selected, setSelected] = useState<number | null>(null)
  const [fix, setFix] = useState<string | null>(null)
  const [playing, setPlaying] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [correct, setCorrect] = useState(false)
  const [compare, setCompare] = useState(false)
  const logs = useRef<Record<string, unknown>[]>([])
  const item = items[index]
  const bars = selectBars([item.bar])
  const notes = timedNotes(bars)
  const errorNoteIndex = item.type === 'pitch' ? 3 : 2
  const expectedFix = item.type === 'pitch' ? 'do' : '2拍'

  const wrongEvents = (): AudioEvent[] => notes.map(note => ({
    at: note.onset,
    beats: item.type === 'duration' && note.noteIndex === 3 ? 1 : note.beats,
    midi: item.type === 'pitch' && note.noteIndex === 4 ? 64 : note.midi,
  }))
  const correctEvents = (): AudioEvent[] => notes.map(note => ({ at: note.onset, beats: note.beats, midi: note.midi }))

  const play = async (corrected = false) => {
    if (playing) return
    setPlaying(true)
    setFeedback(corrected ? '正在播放修正后的版本。' : '先听完整，错误位置不会预先标红。')
    const completed = await playMuseSequence(corrected ? correctEvents() : wrongEvents(), 60)
    if (completed) setPlaying(false)
  }

  useEffect(() => {
    setSelected(null)
    setFix(null)
    setCorrect(false)
    setCompare(false)
    setFeedback('')
    void play()
    return () => stopMuseAudio()
    // Each new item has one fixed wrong version.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index])

  const submit = async () => {
    if (selected === null || !fix || playing || correct) return
    const previous = logs.current[index]
    const attemptCount = Number(previous?.attemptCount ?? 0) + 1
    const success = selected === errorNoteIndex && fix === expectedFix
    logs.current[index] = {
      errorType: item.type,
      errorNoteIndex: errorNoteIndex + 1,
      selectedNoteIndex: selected + 1,
      fixValue: fix,
      firstAttemptCorrect: attemptCount === 1 ? success : previous?.firstAttemptCorrect ?? false,
      attemptCount,
      finalCorrect: success,
    }
    if (success) {
      setCorrect(true)
      setFeedback(item.type === 'pitch' ? '修好了：第 6 小节最后回到 do。' : '修好了：最后的 mi 是二分音符，要延续 2 拍；只是声音提前结束，不涉及休止符。')
      await play(true)
    } else {
      setFeedback('还没有修好。保留这个错误版本，逐音对照后再选位置和修正。')
      setCompare(true)
    }
  }

  const compareNotes = async () => {
    setCompare(true)
    setPlaying(true)
    const events: AudioEvent[] = []
    let cursor = 0
    notes.forEach((note, noteIndex) => {
      const wrongMidi = item.type === 'pitch' && noteIndex === errorNoteIndex ? 64 : note.midi
      const correctBeats = item.type === 'duration' ? note.beats : 0.65
      const wrongBeats = item.type === 'duration' && noteIndex === errorNoteIndex ? 1 : correctBeats
      events.push({ at: cursor, beats: correctBeats, midi: note.midi })
      events.push({ at: cursor + correctBeats + 0.25, beats: wrongBeats, midi: wrongMidi })
      cursor += correctBeats + wrongBeats + 0.5
    })
    await playMuseSequence(events, 60)
    setPlaying(false)
    setFeedback('每个位置先听谱面音，再听错误演奏音；时值比较也会按实际拍长播放。')
  }

  return (
    <section className="muse-task">
      <TaskHeading title="哪里和谱面不一样？" guide="先听完整，再点出位置，最后修正。" badge={item.type === 'pitch' ? '这一题找音高错误' : '这一题找时值错误'} />
      <fieldset disabled={playing || correct} className="muse-detective-field">
        <ScoreView bars={bars} barNumbers={[item.bar]} onNoteClick={setSelected} selectedNote={selected} />
        <div className="muse-fix-row">
          <span>修正为：</span>
          {(item.type === 'pitch' ? ['do', 're', 'mi'] : ['1拍', '2拍', '4拍']).map(option => <button key={option} type="button" className={`muse-choice small${fix === option ? ' selected' : ''}`} onClick={() => setFix(option)}>{option}</button>)}
        </div>
      </fieldset>
      <TaskFeedback type={correct ? 'correct' : feedback && !playing ? 'retry' : 'info'}>{feedback}</TaskFeedback>
      <div className="muse-actions wrap">
        <button type="button" className="btn ghost" disabled={playing || correct} onClick={() => void play()}>重听演奏</button>
        <button type="button" className="btn ghost" disabled={playing || correct} onClick={() => void compareNotes()}>逐音对照</button>
        {!correct && <button type="button" className="btn primary" disabled={selected === null || !fix || playing} onClick={() => void submit()}>检查并播放我的修正</button>}
        {correct && <button type="button" className="btn primary" disabled={playing} onClick={() => { if (index === 1) onDone({ items: logs.current, compareUsed: compare, completed: true }); else setIndex(index + 1) }}>{index === 1 ? '完成这个任务' : '下一题'}</button>}
      </div>
    </section>
  )
}

export function RhythmThenMelodyTask({ onDone }: { onDone: TaskDone }) {
  const [stage, setStage] = useState<'rhythm' | 'melody'>('rhythm')
  const [rhythmRecord, setRhythmRecord] = useState<Record<string, unknown> | null>(null)
  if (stage === 'rhythm') {
    return <RhythmTask title="《玛丽》的第一小节" guide="先不管高低，在单一 do 上拍出四个均匀的四分音符。" steps={[{ label: '阶段 A · 先练节奏', notes: Array.from({ length: 4 }, () => ({ midi: 60 as Midi, duration: 'q' as const })), showSymbols: true }]} onDone={record => { setRhythmRecord(record); setStage('melody') }} />
  }
  return <PerformanceTask title="《玛丽》的第一小节" guide="阶段 B：让 mi、re、do、re 回到自己的位置，再用节奏模式完成。" steps={[{ label: '阶段 B · 再练旋律', bars: [1] }]} allowPitchWait onDone={record => onDone({ stageA: rhythmRecord, stageB: record, completed: true })} />
}
