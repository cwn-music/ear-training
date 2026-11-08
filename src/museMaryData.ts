export type Midi = 60 | 62 | 64
export type Duration = 'q' | 'h' | 'w'
export type Solfege = 'do' | 're' | 'mi'

export interface ScoreNote {
  midi: Midi
  duration: Duration
}

export interface TimedNote extends ScoreNote {
  bar: number
  noteIndex: number
  onset: number
  beats: number
}

export const PITCHES: Midi[] = [60, 62, 64]
export const SOLFEGE: Record<Midi, Solfege> = { 60: 'do', 62: 're', 64: 'mi' }
export const DURATION_BEATS: Record<Duration, number> = { q: 1, h: 2, w: 4 }
export const DURATION_NAMES: Record<Duration, string> = {
  q: '四分音符',
  h: '二分音符',
  w: '全音符',
}

const n = (midi: Midi, duration: Duration = 'q'): ScoreNote => ({ midi, duration })

// 唯一曲目数据源：小汤第一册《Mary Had a Little Lamb》右手旋律，原谱 4/4。
export const MARY_ORIGINAL: ScoreNote[][] = [
  [n(64), n(62), n(60), n(62)],
  [n(64), n(64), n(64, 'h')],
  [n(62), n(62), n(62, 'h')],
  [n(64), n(64), n(64, 'h')],
  [n(64), n(62), n(60), n(62)],
  [n(64), n(64), n(64), n(60)],
  [n(62), n(62), n(64), n(62)],
  [n(60, 'w')],
]

export const SINGLE_PITCH_RHYTHM: Record<number, ScoreNote[]> = Object.fromEntries(
  MARY_ORIGINAL.map((bar, index) => [index + 1, bar.map(note => ({ midi: 60, duration: note.duration }))]),
) as Record<number, ScoreNote[]>

export function timedNotes(bars: ScoreNote[][] = MARY_ORIGINAL): TimedNote[] {
  const result: TimedNote[] = []
  let barOnset = 0
  bars.forEach((bar, barIndex) => {
    let onset = barOnset
    bar.forEach((note, noteIndex) => {
      const beats = DURATION_BEATS[note.duration]
      result.push({ ...note, bar: barIndex + 1, noteIndex: noteIndex + 1, onset, beats })
      onset += beats
    })
    barOnset = onset
  })
  return result
}

export function selectBars(barNumbers: number[]): ScoreNote[][] {
  return barNumbers.map(number => MARY_ORIGINAL[number - 1].map(note => ({ ...note })))
}

export function validateMaryOriginal() {
  const notes = timedNotes()
  const counts = notes.reduce<Record<Duration, number>>((acc, note) => {
    acc[note.duration] += 1
    return acc
  }, { q: 0, h: 0, w: 0 })
  const barBeats = MARY_ORIGINAL.map(bar => bar.reduce((sum, note) => sum + DURATION_BEATS[note.duration], 0))
  const bar6 = MARY_ORIGINAL[5].map(note => note.midi)
  return {
    bars: MARY_ORIGINAL.length,
    notes: notes.length,
    beats: notes.reduce((sum, note) => sum + note.beats, 0),
    counts,
    barBeats,
    bar6,
    valid: MARY_ORIGINAL.length === 8
      && notes.length === 26
      && counts.q === 22 && counts.h === 3 && counts.w === 1
      && barBeats.every(beats => beats === 4)
      && bar6.join(',') === '64,64,64,60',
  }
}

export const MARY_VALIDATION = validateMaryOriginal()

export interface LessonMeta {
  lessonNumber: 3 | 4 | 5 | 6
  lessonId: string
  title: string
  goal: string
  intro: string
  completion: string[]
  next: string
}

export const LESSON_META: Record<3 | 4 | 5 | 6, LessonMeta> = {
  3: {
    lessonNumber: 3,
    lessonId: 'muse_u1_l03_staff_positions',
    title: '找到do、re、mi的谱面位置',
    goal: '把熟悉的声音和唱名迁移到高音谱表三个固定位置，建立声音、唱名、谱面三向对应。',
    intro: '先找回三个声音，再看看它们在高音谱表上的家。',
    completion: ['我能从声音找到唱名和谱面位置；', '我也能看着谱面位置说出唱名。'],
    next: '下一次：跟上均匀的步子。',
  },
  4: {
    lessonNumber: 4,
    lessonId: 'muse_u1_l04_beat_quarter',
    title: '跟上均匀的步子',
    goal: '先通过身体、脚步和钟摆建立稳定单位拍，再把“一拍一个音”对应到四分音符，并接入《玛丽》第1小节。',
    intro: '跟着钟摆和脚步，找到均匀、从容的拍子。',
    completion: ['我能跟上均匀的拍子；', '我知道一拍一个音可以写成四分音符；', '我能完成一小节四分音符节奏。'],
    next: '下一次：让一个声音延续几拍。',
  },
  5: {
    lessonNumber: 5,
    lessonId: 'muse_u1_l05_half_whole',
    title: '一个声音占几拍',
    goal: '感知声音延续而拍子继续，学习四拍小节中的二分音符与全音符，并完成《玛丽》原谱前半段及结尾长音准备。',
    intro: '声音留下来，拍子仍然继续走。',
    completion: ['我能让声音延续，同时保持拍子；', '我认识二分音符和全音符；', '我能完成带长音的原曲短句。'],
    next: '下一次：完整演奏原谱版《玛丽》。',
  },
  6: {
    lessonNumber: 6,
    lessonId: 'muse_u1_l06_mary_original',
    title: '完成原谱版《玛丽》',
    goal: '不再增加新音高或新节奏，通过先分后合完成原谱版《玛丽》的唱名阅读、节奏阅读、分句与完整钢琴弹线条演奏。',
    intro: '先分句，再连起来，完成第一首三音曲目。',
    completion: ['原谱版完成。我能先分句、再连起来；', '我能让短音和长音各守自己的时值；', '我完成了第一首三音曲目。'],
    next: '下一次：让同一首旋律变成一拍两个音。',
  },
}

export const TASK_IDS: Record<3 | 4 | 5 | 6, string[]> = {
  3: Array.from({ length: 8 }, (_, index) => `L03T0${index + 1}`),
  4: Array.from({ length: 8 }, (_, index) => `L04T0${index + 1}`),
  5: Array.from({ length: 8 }, (_, index) => `L05T0${index + 1}`),
  6: Array.from({ length: 8 }, (_, index) => `L06T0${index + 1}`),
}

export function shuffled<T>(items: T[], seed: number): T[] {
  const result = [...items]
  let state = seed >>> 0 || 1
  const random = () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 4294967296
  }
  for (let index = result.length - 1; index > 0; index -= 1) {
    const target = Math.floor(random() * (index + 1))
    ;[result[index], result[target]] = [result[target], result[index]]
  }
  return result
}
