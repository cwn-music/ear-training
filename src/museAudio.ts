import type { Midi } from './museMaryData'

export interface AudioEvent {
  at: number
  beats: number
  midi?: Midi
  kind?: 'tone' | 'beat' | 'guide'
}

let context: AudioContext | null = null
let generation = 0
let activeNodes: AudioScheduledSourceNode[] = []
let activeTimer: number | null = null
let activeResolve: ((completed: boolean) => void) | null = null
let liveNote: { source: OscillatorNode; gain: GainNode } | null = null

function audioContext(): AudioContext {
  if (!context || context.state === 'closed') {
    const AudioContextClass = window.AudioContext || (window as typeof window & { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    context = new AudioContextClass()
  }
  return context
}

export async function prepareMuseAudio(): Promise<void> {
  const ctx = audioContext()
  if (ctx.state !== 'running') {
    let timer = 0
    try {
      await Promise.race([
        ctx.resume(),
        new Promise<never>((_, reject) => { timer = window.setTimeout(() => reject(new Error('Audio initialization timed out')), 6000) }),
      ])
    } finally { window.clearTimeout(timer) }
  }
  if (ctx.state !== 'running') throw new Error('Audio context could not start')
}

window.addEventListener('pagehide', () => {
  stopMuseAudio()
  if (context && context.state !== 'closed') void context.close()
  context = null
})

function stopLiveNote() {
  if (!liveNote || !context) return
  const { source, gain } = liveNote
  const now = context.currentTime
  gain.gain.cancelScheduledValues(now)
  gain.gain.setTargetAtTime(0.0001, now, 0.025)
  source.stop(now + 0.12)
  liveNote = null
}

export function stopMuseAudio() {
  generation += 1
  if (activeTimer !== null) window.clearTimeout(activeTimer)
  activeTimer = null
  if (activeResolve) activeResolve(false)
  activeResolve = null
  activeNodes.forEach(node => {
    try { node.stop() } catch { /* already stopped */ }
  })
  activeNodes = []
  stopLiveNote()
}

function scheduleTone(midi: Midi, start: number, seconds: number, kind: 'tone' | 'beat' | 'guide') {
  const ctx = audioContext()
  const oscillator = ctx.createOscillator()
  const gain = ctx.createGain()
  const frequency = 440 * 2 ** ((midi - 69) / 12)
  oscillator.type = kind === 'tone' ? 'triangle' : 'sine'
  oscillator.frequency.setValueAtTime(kind === 'tone' ? frequency : kind === 'guide' ? 740 : 880, start)
  const peak = kind === 'tone' ? 0.2 : 0.075
  const attack = kind === 'tone' ? 0.018 : 0.006
  gain.gain.setValueAtTime(0.0001, start)
  gain.gain.exponentialRampToValueAtTime(peak, start + attack)
  if (kind === 'tone') {
    gain.gain.setValueAtTime(peak * 0.82, Math.max(start + attack, start + seconds - 0.09))
    gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds)
  } else {
    gain.gain.exponentialRampToValueAtTime(0.0001, start + Math.min(0.13, seconds))
  }
  oscillator.connect(gain)
  gain.connect(ctx.destination)
  oscillator.start(start)
  oscillator.stop(start + seconds + 0.025)
  activeNodes.push(oscillator)
}

export async function playMuseSequence(events: AudioEvent[], quarterBpm = 60, durationBeats?: number): Promise<boolean> {
  stopMuseAudio()
  const ownGeneration = generation
  await prepareMuseAudio()
  // 初始化期间可能出现更新的播放请求；过期请求不得再调度任何音符。
  if (ownGeneration !== generation) return false
  const ctx = audioContext()
  const start = ctx.currentTime + 0.06
  const beatSeconds = 60 / quarterBpm
  const safeEvents = events.length ? events : [{ at: 0, beats: 0.1, kind: 'beat' as const }]
  safeEvents.forEach(event => {
    const seconds = Math.max(0.06, event.beats * beatSeconds)
    scheduleTone(event.midi ?? 60, start + event.at * beatSeconds, seconds, event.kind ?? 'tone')
  })
  // 交互演奏必须等待最后一个目标拍结束，而不只是最后一次拍点开始。
  const totalBeats = Math.max(durationBeats ?? 0, ...safeEvents.map(event => event.at + event.beats))
  return new Promise(resolve => {
    activeResolve = resolve
    activeTimer = window.setTimeout(() => {
      if (ownGeneration !== generation) return
      activeNodes = []
      activeTimer = null
      activeResolve = null
      resolve(true)
    }, (totalBeats * beatSeconds + 0.14) * 1000)
  })
}

export function playSingle(midi: Midi, beats = 0.8, quarterBpm = 60) {
  return playMuseSequence([{ at: 0, beats, midi }], quarterBpm)
}

export function startMuseLiveNote(midi: Midi) {
  if (!context || context.state !== 'running') return
  stopLiveNote()
  const oscillator = context.createOscillator()
  const gain = context.createGain()
  oscillator.type = 'triangle'
  oscillator.frequency.value = 440 * 2 ** ((midi - 69) / 12)
  gain.gain.setValueAtTime(0.0001, context.currentTime)
  gain.gain.exponentialRampToValueAtTime(0.2, context.currentTime + 0.018)
  oscillator.connect(gain)
  gain.connect(context.destination)
  oscillator.start()
  liveNote = { source: oscillator, gain }
}

export function endMuseLiveNote() {
  stopLiveNote()
}

export function notesToAudio(notes: { midi: Midi; beats?: number; onset?: number }[], options?: { even?: boolean; withBeats?: boolean }) {
  let cursor = 0
  const events: AudioEvent[] = []
  notes.forEach(note => {
    const beats = options?.even ? 0.8 : note.beats ?? 1
    const at = note.onset ?? cursor
    events.push({ at, beats, midi: note.midi })
    if (!note.onset && note.onset !== 0) cursor += beats
  })
  if (options?.withBeats) {
    const total = Math.max(...events.map(event => event.at + event.beats))
    for (let beat = 0; beat < total; beat += 1) events.push({ at: beat, beats: 0.12, kind: 'beat' })
  }
  return events
}
