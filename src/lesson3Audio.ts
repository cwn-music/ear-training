// 第3课专用：所有旋律均使用真实钢琴采样，不经过电子振荡器。
import * as Tone from 'tone'
import type { AudioEvent } from './museAudio'

let piano: Tone.Sampler | null = null
let ready: Promise<void> | null = null
let playbackVersion = 0
let activeCancel: (() => void) | null = null

function disposePiano() {
  piano?.dispose()
  piano = null
}

export async function prepareLesson3Audio(): Promise<void> {
  if (Tone.getContext().state !== 'running') await Tone.start()
  if (!ready) {
    ready = (async () => {
      const filter = new Tone.Filter(1900, 'lowpass')
      const volume = new Tone.Volume(-3)
      piano = new Tone.Sampler({
        urls: { C4: 'C4.mp3' },
        baseUrl: '/audio/salamander/',
        release: 0.8,
      })
      piano.chain(filter, volume, Tone.getDestination())
      let timeout: ReturnType<typeof setTimeout> | null = null
      try {
        await Promise.race([
          Tone.loaded().then(() => undefined),
          new Promise<never>((_, reject) => {
            timeout = setTimeout(() => reject(new Error('真实钢琴采样加载超时')), 8000)
          }),
        ])
      } finally {
        if (timeout) clearTimeout(timeout)
      }
    })().catch(error => {
      ready = null
      disposePiano()
      throw error
    })
  }
  await ready
}

export function stopLesson3Audio(): void {
  playbackVersion += 1
  const cancel = activeCancel
  activeCancel = null
  cancel?.()
  try { piano?.releaseAll() } catch { /* 已经释放 */ }
}

/** 与第3课原音频接口一致，支持按拍定位、不同音长和同时出现的轻提示音。 */
export function playLesson3Sequence(events: AudioEvent[], quarterBpm = 60, durationBeats?: number): Promise<boolean> {
  stopLesson3Audio()
  const version = playbackVersion
  const beatSeconds = 60 / quarterBpm
  const safeEvents = events.length ? events : [{ at: 0, beats: 0.1, midi: 60 as const, kind: 'beat' as const }]

  return prepareLesson3Audio().then(() => {
    if (version !== playbackVersion) return false
    return new Promise<boolean>((resolve, reject) => {
      let settled = false
      const timers: ReturnType<typeof setTimeout>[] = []
      const finish = (completed: boolean, error?: unknown) => {
        if (settled) return
        settled = true
        timers.forEach(clearTimeout)
        if (activeCancel === cancel) activeCancel = null
        if (error) reject(error)
        else resolve(completed)
      }
      const cancel = () => finish(false)
      activeCancel = cancel

      safeEvents.forEach(event => {
        timers.push(setTimeout(() => {
          if (settled || version !== playbackVersion) return
          try {
            if (!piano) throw new Error('真实钢琴音色尚未加载')
            const midi = event.midi ?? 60
            const note = Tone.Frequency(midi, 'midi').toNote()
            const kind = event.kind ?? 'tone'
            const seconds = Math.max(0.06, event.beats * beatSeconds)
            const velocity = kind === 'tone' ? 0.72 : 0.18
            piano.triggerAttackRelease(note, seconds, undefined, velocity)
          } catch (error) {
            finish(false, error)
          }
        }, Math.max(0, event.at * beatSeconds * 1000)))
      })

      const totalBeats = Math.max(durationBeats ?? 0, ...safeEvents.map(event => event.at + event.beats))
      timers.push(setTimeout(() => finish(true), (totalBeats * beatSeconds + 0.14) * 1000))
    })
  }).catch(error => {
    if (version !== playbackVersion) return false
    throw error
  })
}

export function playLesson3Single(midi: 60 | 62 | 64, beats = 0.8, quarterBpm = 60) {
  return playLesson3Sequence([{ at: 0, beats, midi }], quarterBpm)
}

window.addEventListener('pagehide', () => {
  stopLesson3Audio()
  disposePiano()
  ready = null
})
