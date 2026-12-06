import { useEffect, useMemo, useRef, useState } from 'react'
import { ChoiceTask, DurationMatchTask, QuarterRevealTask, StaffToKeysTask } from './MuseBasicTasks'
import type { ChoiceItem, TaskDone } from './MuseBasicTasks'
import { Lesson3ChoiceTask, Lesson3OrderStairsTask, Lesson3StaffPlaceTask, Lesson3StaffRevealTask, Lesson3TripleMatchTask } from './Lesson3InteractiveTasks'
import { prepareLesson3Audio, stopLesson3Audio } from './lesson3Audio'
import { PerformanceTask, RhythmTask } from './MuseRhythmTasks'
import { ErrorDetectiveTask, RhythmThenMelodyTask, SolfegeReadTask } from './MuseSpecialTasks'
import { playMuseSequence, prepareMuseAudio, stopMuseAudio } from './museAudio'
import type { AudioEvent } from './museAudio'
import { LESSON_META, MARY_VALIDATION, TASK_IDS, selectBars, timedNotes } from './museMaryData'
import type { Duration, Midi } from './museMaryData'
import { DurationSymbol, Stairs } from './MuseVisuals'
import './Unit1Lesson.css'
import './Unit1Lesson3.css'

interface Props {
  lessonNumber: 3 | 4 | 5 | 6
  onBack: () => void
  onLessonComplete: () => void
}

type Stage = 'intro' | 'tasks' | 'done'
interface LessonSession {
  unitId: 'muse_u1'
  unitVersion: '2.0.0'
  lessonId: string
  lessonVersion: '2.0.0'
  sessionId: string
  seed: number
  startedAt: string
  completedAt?: string
  currentTaskIndex: number
  status: 'inProgress' | 'completed'
  completedTaskIds: string[]
  records: Record<string, unknown>
}
interface LessonStore { current: LessonSession | null; history: LessonSession[] }

const storageKey = (lessonNumber: number) => `muse-u1-l0${lessonNumber}-v2`
const q = (midi: Midi, beats = 0.8, at = 0): AudioEvent => ({ at, beats, midi })
const blank = (): LessonStore => ({ current: null, history: [] })
function loadStore(lessonNumber: number): LessonStore {
  try {
    const raw = localStorage.getItem(storageKey(lessonNumber))
    return raw ? JSON.parse(raw) as LessonStore : blank()
  } catch { return blank() }
}
function saveStore(lessonNumber: number, store: LessonStore) {
  try { localStorage.setItem(storageKey(lessonNumber), JSON.stringify(store)) } catch { /* storage unavailable */ }
}
function requestedSeed(lessonNumber: number): number | undefined {
  const value = new URLSearchParams(location.search).get(`lesson${lessonNumber}Seed`)
  if (!value) return undefined
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed >>> 0 : undefined
}
function newSession(lessonNumber: 3 | 4 | 5 | 6): LessonSession {
  const meta = LESSON_META[lessonNumber]
  const random = new Uint32Array(1)
  crypto.getRandomValues(random)
  return {
    unitId: 'muse_u1', unitVersion: '2.0.0', lessonId: meta.lessonId, lessonVersion: '2.0.0',
    sessionId: `${meta.lessonId}-${Date.now()}-${random[0].toString(36)}`,
    seed: requestedSeed(lessonNumber) ?? random[0], startedAt: new Date().toISOString(),
    currentTaskIndex: 0, status: 'inProgress', completedTaskIds: [], records: {},
  }
}

function durationDisplay(duration: Duration) {
  return <svg className="muse-duration-choice" viewBox="-25 -55 50 70"><DurationSymbol duration={duration} /></svg>
}

function originalAudio(barNumbers: number[]): AudioEvent[] {
  return timedNotes(selectBars(barNumbers)).map(note => ({ at: note.onset, beats: note.beats, midi: note.midi }))
}

export default function Unit1Lesson({ lessonNumber, onBack, onLessonComplete }: Props) {
  const meta = LESSON_META[lessonNumber]
  const initialStore = useRef(loadStore(lessonNumber)).current
  const [store, setStore] = useState<LessonStore>(initialStore)
  const [session, setSession] = useState<LessonSession | null>(initialStore.current)
  const [stage, setStage] = useState<Stage>(initialStore.current?.status === 'completed' ? 'done' : 'intro')
  const [starting, setStarting] = useState(false)
  const [audioError, setAudioError] = useState(false)
  const [replayNonce, setReplayNonce] = useState(0)
  const completionNotified = useRef<string | null>(null)
  const taskIndex = Math.max(0, Math.min(7, session?.currentTaskIndex ?? 0))
  const taskIds = TASK_IDS[lessonNumber]

  useMemo(() => {
    if (!MARY_VALIDATION.valid) throw new Error('原谱数据校验失败')
    return MARY_VALIDATION
  }, [])

  const stopAudio = () => {
    stopMuseAudio()
    stopLesson3Audio()
  }

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) stopAudio()
      else if (stage === 'tasks') setReplayNonce(value => value + 1)
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      stopAudio()
    }
  }, [stage])

  const persist = (next: LessonSession | null) => {
    setSession(next)
    setStore(previous => {
      const updated = { ...previous, current: next }
      saveStore(lessonNumber, updated)
      return updated
    })
  }

  const start = async (fresh = false) => {
    if (starting) return
    stopAudio()
    setStarting(true)
    setAudioError(false)
    try {
      if (lessonNumber === 3) await prepareLesson3Audio()
      else await prepareMuseAudio()
      let next = session
      if (fresh || !next || next.status === 'completed') {
        if (next) {
          const updated = { ...store, history: [...store.history.slice(-9), next] }
          saveStore(lessonNumber, updated)
          setStore(updated)
        }
        next = newSession(lessonNumber)
        if (import.meta.env.DEV) {
          const previewTask = Number(new URLSearchParams(location.search).get('task'))
          if (Number.isInteger(previewTask) && previewTask >= 1 && previewTask <= 8) next.currentTaskIndex = previewTask - 1
        }
        completionNotified.current = null
      }
      persist(next)
      setStage('tasks')
    } catch {
      setAudioError(true)
    } finally {
      setStarting(false)
    }
  }

  const finishTask = (index: number, record: Record<string, unknown>) => {
    stopAudio()
    if (!session) return
    const taskId = taskIds[index]
    const isLast = index === 7
    const next: LessonSession = {
      ...session,
      records: { ...session.records, [taskId]: { taskId, ...record } },
      completedTaskIds: [...new Set([...session.completedTaskIds, taskId])],
      currentTaskIndex: isLast ? 7 : Math.max(session.currentTaskIndex, index + 1),
      status: isLast ? 'completed' : 'inProgress',
      completedAt: isLast ? new Date().toISOString() : session.completedAt,
    }
    persist(next)
    if (isLast) {
      setStage('done')
      if (completionNotified.current !== session.sessionId) {
        completionNotified.current = session.sessionId
        onLessonComplete()
      }
    }
  }

  const goBack = () => { stopAudio(); onBack() }
  const seed = (session?.seed ?? 1) + taskIndex * 1009

  const topBar = stage !== 'intro' && (
    <div className="l1-topbar muse-topbar">
      <div className="l1-brand"><img src="/muse-icon.png" alt="" /><span>第 {lessonNumber} 课</span></div>
      <div className="l1-progress-label">{stage === 'done' ? '本课完成' : `任务 ${taskIndex + 1} / 8`}</div>
      <div className="l1-progress" aria-label={`八段课程进度，已完成 ${session?.completedTaskIds.length ?? 0} 个任务`}>
        {taskIds.map((taskId, index) => <span key={taskId} className={(session?.completedTaskIds.includes(taskId) ? 'done ' : '') + (stage === 'tasks' && index === taskIndex ? 'now' : '')} />)}
      </div>
    </div>
  )

  if (stage === 'intro' || !session) {
    const canResume = session?.status === 'inProgress'
    return (
      <main className="lesson1Page muse-lesson-page l1-intro">
        <button className="backLink" onClick={goBack}>‹ 返回地图</button>
        <div className="muse-intro-mark" aria-hidden="true">𝄞</div>
        <p className="l1-kicker">第一单元 · 第 {lessonNumber} 课</p>
        <h1>{meta.title}</h1>
        <p className="muse-intro-goal">{meta.intro}</p>
        {canResume && <p className="l1-resume-note">上次已完成 {session.completedTaskIds.length} 个任务，可以从任务 {taskIndex + 1} 继续。</p>}
        {audioError && <div className="muse-feedback retry" role="alert">声音还没有准备好。请检查网络后重新加载；没有声音时不会开始计题。</div>}
        <button className="btn primary big" onClick={() => void start(false)} disabled={starting}>{starting ? '正在准备声音…' : canResume ? '继续这一课' : '开始这一课'}</button>
        {canResume && <button type="button" className="btn ghost" onClick={() => void start(true)} disabled={starting}>从头再练</button>}
        {audioError && <button type="button" className="btn ghost" onClick={() => void start(false)}>重新加载</button>}
      </main>
    )
  }

  if (stage === 'done') {
    return (
      <main className="lesson1Page muse-lesson-page l1-done">
        {topBar}
        <div className="muse-intro-mark" aria-hidden="true">𝄞</div>
        <h1>{lessonNumber === 6 ? '原谱版完成' : '本课完成'}</h1>
        <div className="muse-completion-copy">{meta.completion.map(line => <p key={line}>{line}</p>)}</div>
        <p className="l1-next-note">{meta.next}</p>
        <div className="l1-done-actions">
          <button type="button" className="btn primary" onClick={() => void start(true)} disabled={starting}>再练一次</button>
          <button type="button" className="btn ghost" onClick={goBack}>回学习地图</button>
        </div>
      </main>
    )
  }

  const choice = (title: string, guide: string, items: ChoiceItem[], done: TaskDone, listenLabel?: string) => lessonNumber === 3
    ? <Lesson3ChoiceTask title={title} guide={guide} items={items} seed={seed} onDone={done} listenLabel={listenLabel} />
    : <ChoiceTask title={title} guide={guide} items={items} seed={seed} onDone={done} listenLabel={listenLabel} />
  const done0: TaskDone = record => finishTask(0, record)
  const done1: TaskDone = record => finishTask(1, record)
  const done2: TaskDone = record => finishTask(2, record)
  const done3: TaskDone = record => finishTask(3, record)
  const done4: TaskDone = record => finishTask(4, record)
  const done5: TaskDone = record => finishTask(5, record)
  const done6: TaskDone = record => finishTask(6, record)
  const done7: TaskDone = record => finishTask(7, record)

  let task: React.ReactNode = null
  if (lessonNumber === 3) {
    if (taskIndex === 0) task = choice('你听到的是哪个名字？', '听单音，选出唱名；答题前不显示谱面或琴键高亮。', [
      { id: 'I01', options: ['do', 're', 'mi'], answer: 'mi', audio: [q(64)], data: { pitch: 64 } },
      { id: 'I02', options: ['do', 're', 'mi'], answer: 'do', audio: [q(60)], data: { pitch: 60 } },
      { id: 'I03', options: ['do', 're', 'mi'], answer: 're', audio: [q(62)], data: { pitch: 62 } },
    ], done0)
    if (taskIndex === 1) task = <Lesson3OrderStairsTask mode="sound" seed={seed} onDone={done1} />
    if (taskIndex === 2) task = choice('这个位置会发出哪个声音？', '先选唱名；也可以主动播放位置示范。', [
      { id: 'I01', options: ['do', 're', 'mi'], answer: 'mi', display: <Stairs marked="high" />, audio: [q(64)], requiresPlayback: false, data: { targetHeight: 'high' } },
      { id: 'I02', options: ['do', 're', 'mi'], answer: 're', display: <Stairs marked="middle" />, audio: [q(62)], requiresPlayback: false, data: { targetHeight: 'middle' } },
      { id: 'I03', options: ['do', 're', 'mi'], answer: 'do', display: <Stairs marked="low" />, audio: [q(60)], requiresPlayback: false, data: { targetHeight: 'low' } },
    ], done2, '播放位置示范')
    if (taskIndex === 3) task = <Lesson3OrderStairsTask mode="solfege" seed={seed} onDone={done3} />
    if (taskIndex === 4) task = <Lesson3StaffRevealTask onDone={done4} />
    if (taskIndex === 5) task = choice('这个音符叫什么名字？', '先看谱选名；点听是支持，不扣分。', [
      { id: 'I01', options: ['do', 're', 'mi'], answer: 're', display: <SingleStaffSafe midi={62} />, audio: [q(62)], requiresPlayback: false, data: { staffPosition: '下加一间' } },
      { id: 'I02', options: ['do', 're', 'mi'], answer: 'mi', display: <SingleStaffSafe midi={64} />, audio: [q(64)], requiresPlayback: false, data: { staffPosition: '第一线' } },
      { id: 'I03', options: ['do', 're', 'mi'], answer: 'do', display: <SingleStaffSafe midi={60} />, audio: [q(60)], requiresPlayback: false, data: { staffPosition: '下加一线' } },
    ], done5, '听这个音符')
    if (taskIndex === 6) task = <Lesson3StaffPlaceTask seed={seed} onDone={done6} />
    if (taskIndex === 7) task = <Lesson3TripleMatchTask seed={seed} onDone={done7} />
  }

  if (lessonNumber === 4) {
    if (taskIndex === 0) task = choice('这两个音符叫什么？', '复习 do 和 mi 的谱面位置；接下来只和拍子做游戏。', [
      { id: 'I01', options: ['do', 're', 'mi'], answer: 'do', display: <SingleStaffSafe midi={60} />, audio: [q(60)], requiresPlayback: false },
      { id: 'I02', options: ['do', 're', 'mi'], answer: 'mi', display: <SingleStaffSafe midi={64} />, audio: [q(64)], requiresPlayback: false },
    ], done0, '听这个音符')
    if (taskIndex === 1) task = choice('哪一组步子更均匀？', '两组都要听完整；不是更快就更好。', [
      { id: 'I01', options: ['A组', 'B组'], answer: 'A组', audio: [
        ...[0, 1, 2, 3].map(at => ({ at, beats: 0.16, kind: 'beat' as const })),
        ...[5, 5.7, 7.2, 7.7].map(at => ({ at, beats: 0.16, kind: 'beat' as const })),
      ], data: { steadySide: 'A', a: [0, 1000, 2000, 3000], b: [0, 700, 2200, 2700] } },
      { id: 'I02', options: ['A组', 'B组'], answer: 'B组', audio: [
        ...[0, 1.3, 1.9, 3.2].map(at => ({ at, beats: 0.16, kind: 'beat' as const })),
        ...[5, 6, 7, 8].map(at => ({ at, beats: 0.16, kind: 'beat' as const })),
      ], data: { steadySide: 'B', a: [0, 1300, 1900, 3200], b: [0, 6000, 7000, 8000] } },
    ], done1, '连续听 A、B')
    if (taskIndex === 2) task = <RhythmTask title="跟着它，轻轻走或拍" guide="每轮先听 4 拍预备，再跟 4 拍；只记录参与，不评动作对错。" participationOnly steps={[1, 2].map(round => ({ label: `第 ${round} 轮 · 4 拍`, notes: Array.from({ length: 4 }, () => ({ midi: 60 as Midi, duration: 'q' as const })), showSymbols: false, guideAudio: false, showPendulum: true }))} onDone={done2} />
    if (taskIndex === 3) task = <RhythmTask title="听着预备，再把八拍拍出来" guide="前四拍先听，后四拍一起拍；每段都有 4 拍预备。" steps={[1, 2].map(part => ({ label: `第 ${part} 段 · 4 拍`, notes: Array.from({ length: 4 }, () => ({ midi: 60 as Midi, duration: 'q' as const })), showSymbols: false }))} onDone={done3} />
    if (taskIndex === 4) task = <QuarterRevealTask onDone={done4} />
    if (taskIndex === 5) task = <RhythmTask title="看着四分音符，拍一小节" guide="两轮都是 4 拍 4 音；第二轮减少视觉提示。" steps={[1, 2].map(round => ({ label: round === 1 ? '第 1 轮 · 有钟摆' : '第 2 轮 · 只保留拍格', notes: Array.from({ length: 4 }, () => ({ midi: 60 as Midi, duration: 'q' as const })), showSymbols: true, showPendulum: round === 1 }))} onDone={done5} />
    if (taskIndex === 6) task = <RhythmTask title="小鼓来了，跟着拍点走" guide="前四拍有完整提示，后四拍提示减弱；漏拍不会结束游戏。" participationOnly steps={[{ label: '8 拍跟击', notes: Array.from({ length: 8 }, () => ({ midi: 60 as Midi, duration: 'q' as const })), showSymbols: false, fadeLastHalf: true, guideAudio: false }]} onDone={done6} />
    if (taskIndex === 7) task = <RhythmThenMelodyTask onDone={done7} />
  }

  if (lessonNumber === 5) {
    if (taskIndex === 0) task = <RhythmTask title="先把均匀的拍子找回来" guide="两轮都是 4 个四分音符；还没有二分或全音符。" steps={[1, 2].map(round => ({ label: `第 ${round} 轮 · 4 拍`, notes: Array.from({ length: 4 }, () => ({ midi: 60 as Midi, duration: 'q' as const })), showSymbols: false }))} onDone={done0} />
    if (taskIndex === 1) task = choice('第二个声音变得更长，还是更短？', '两条视觉线先保持等长；同音高、同音色，只靠耳朵比较。', [
      { id: 'I01', options: ['更长', '更短'], answer: '更长', audio: [q(64, 1, 0), q(64, 2, 2)], display: <div className="muse-equal-lines"><span /><span /></div>, data: { durationPair: [1, 2], pitch: 64 } },
      { id: 'I02', options: ['更长', '更短'], answer: '更短', audio: [q(62, 2, 0), q(62, 1, 3)], display: <div className="muse-equal-lines"><span /><span /></div>, data: { durationPair: [2, 1], pitch: 62 } },
    ], done1, '连续听')
    if (taskIndex === 2) task = <RhythmTask title="声音留下来，脚步继续走" guide="按住发声区，同时跟着拍点走；线条结束时再松开。" bodyHold steps={[{ label: '第 1 轮 · 延续 2 拍', notes: [{ midi: 60, duration: 'h' }], showSymbols: false, guideAudio: false }, { label: '第 2 轮 · 延续 4 拍', notes: [{ midi: 60, duration: 'w' }], showSymbols: false, guideAudio: false }]} onDone={done2} />
    if (taskIndex === 3) task = choice('这个声音经过了几拍？', '先听声音和均匀拍点，再选拍数；答题前不显示完整线长。', [
      { id: 'I01', options: ['1拍', '2拍', '4拍'], answer: '1拍', audio: [q(64, 1), { at: 0, beats: 0.1, kind: 'beat' }], data: { targetBeats: 1, pitch: 64 } },
      { id: 'I02', options: ['1拍', '2拍', '4拍'], answer: '2拍', audio: [q(62, 2), ...[0, 1].map(at => ({ at, beats: 0.1, kind: 'beat' as const }))], data: { targetBeats: 2, pitch: 62 } },
      { id: 'I03', options: ['1拍', '2拍', '4拍'], answer: '4拍', audio: [q(60, 4), ...[0, 1, 2, 3].map(at => ({ at, beats: 0.1, kind: 'beat' as const }))], data: { targetBeats: 4, pitch: 60 } },
    ], done3)
    if (taskIndex === 4) task = <DurationMatchTask seed={seed} onDone={done4} />
    if (taskIndex === 5) task = <PerformanceTask title="最后一个音，要多留一拍" guide="第 2、3 小节最后的二分音符都延续 2 拍；先单句，再连续回放。" steps={[{ label: '第 2 小节', bars: [2] }, { label: '第 3 小节', bars: [3] }, { label: '连续回放第 2—3 小节', bars: [2, 3], demoOnly: true }]} onDone={done5} />
    if (taskIndex === 6) task = <PerformanceTask title="最后一个音，陪拍子走四拍" guide="看见 4 拍都走完再松开；自动延音也保持完整 4 拍。" steps={[{ label: '第 8 小节 · do 全音符', bars: [8] }]} allowPitchWait={false} onDone={done6} />
    if (taskIndex === 7) task = <PerformanceTask title="完成《玛丽》的前半段" guide="先分两小段，再连起来；长音处让线条继续走。" steps={[{ label: '第 1—2 小节', bars: [1, 2] }, { label: '第 3—4 小节', bars: [3, 4] }, { label: '连续第 1—4 小节 · 16 拍', bars: [1, 2, 3, 4] }]} onDone={done7} />
  }

  if (lessonNumber === 6) {
    if (taskIndex === 0) task = <StaffToKeysTask seed={seed} onDone={done0} />
    if (taskIndex === 1) task = choice('这个音符表示声音留几拍？', '每题可点听 do 示例；答题前线长不按比例剧透。', [
      { id: 'I01', options: ['1拍', '2拍', '4拍'], answer: '1拍', display: durationDisplay('q'), audio: [q(60, 1), { at: 0, beats: 0.1, kind: 'beat' }], requiresPlayback: false, data: { symbol: 'q' } },
      { id: 'I02', options: ['1拍', '2拍', '4拍'], answer: '2拍', display: durationDisplay('h'), audio: [q(60, 2), ...[0, 1].map(at => ({ at, beats: 0.1, kind: 'beat' as const }))], requiresPlayback: false, data: { symbol: 'h' } },
      { id: 'I03', options: ['1拍', '2拍', '4拍'], answer: '4拍', display: durationDisplay('w'), audio: [q(60, 4), ...[0, 1, 2, 3].map(at => ({ at, beats: 0.1, kind: 'beat' as const }))], requiresPlayback: false, data: { symbol: 'w' } },
    ], done1, '点听示例')
    if (taskIndex === 2) task = <SolfegeReadTask onDone={done2} />
    if (taskIndex === 3) task = <RhythmTask title="现在不管高低，只把长短拍出来" guide="第 1 小节 q q q q；第 2 小节 q q h，最后保持 2 拍。" steps={[{ label: '第 1 小节 · 单一 do', notes: selectBars([1])[0].map(note => ({ ...note, midi: 60 as Midi })), showSymbols: false }, { label: '第 2 小节 · 单一 do', notes: selectBars([2])[0].map(note => ({ ...note, midi: 60 as Midi })), showSymbols: false }]} afterPlayback={() => <div className="muse-actions"><button type="button" className="btn ghost" onClick={() => { void playOriginalOneTwo() }}>连续听原音高</button><span className="muse-support-note">完成后可试听原音高，再进入下一任务。</span></div>} onDone={done3} />
    if (taskIndex === 4) task = <PerformanceTask title="先分句，再完成前半段" guide="提示默认开启，可逐层关闭；先音高等待，再节奏完成。" defaultHints allowPitchWait steps={[{ label: '第 1—2 小节', bars: [1, 2] }, { label: '第 3—4 小节', bars: [3, 4] }, { label: '连续第 1—4 小节 · 16 拍', bars: [1, 2, 3, 4] }]} onDone={done4} />
    if (taskIndex === 5) task = <PerformanceTask title="完成后半段" guide="第 6 小节最后回到 do；结尾的 do 延续 4 拍。" defaultHints allowPitchWait steps={[{ label: '第 5—6 小节', bars: [5, 6] }, { label: '第 7—8 小节', bars: [7, 8] }, { label: '连续第 5—8 小节 · 32 拍', bars: [5, 6, 7, 8] }]} onDone={done5} />
    if (taskIndex === 6) task = <ErrorDetectiveTask seed={seed} onDone={done6} />
    if (taskIndex === 7) task = <PerformanceTask title="完整演奏《玛丽有只小羊羔》" guide="需要时先分句；准备好后，从头完成 8 小节、26 音、32 拍。" allowPitchWait allowReview finalFull steps={[{ label: '完整原谱版 · 8 小节 · 32 拍', bars: [1, 2, 3, 4, 5, 6, 7, 8] }]} onDone={done7} />
  }

  return (
    <main className={`lesson1Page muse-lesson-page${lessonNumber === 3 ? ' muse-lesson3' : ''}`}>
      {topBar}
      <button className="backLink" onClick={goBack}>‹ 返回地图</button>
      <div className="l1-task-slot" key={`${session.sessionId}-${taskIndex}-${replayNonce}`}>{task}</div>
    </main>
  )
}

function SingleStaffSafe({ midi }: { midi: Midi }) {
  return <SingleStaffLazy midi={midi} />
}

import { SingleStaff as SingleStaffLazy } from './MuseVisuals'

function playOriginalOneTwo() {
  return playMuseSequence(originalAudio([1, 2]), 60)
}
