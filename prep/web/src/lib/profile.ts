// What this learner has completed, from the progress saved in the browser and synced to their account.
import { PROBLEMS, QUIZ } from '../content/problems'
import { LANGUAGES } from '../content/projects'
import { load, save } from './progress'

export const TRACKS = [['frontend', 'Frontend developer'], ['backend', 'Backend developer'], ['behavioural', 'Behavioural and HR']]

export type Item = { label: string; done: boolean; note?: string; to: string }
export function completion(tracks = TRACKS): { title: string; items: Item[] }[] {
  const solved = load<Record<string, boolean>>('solved', {})
  const quiz = load<Record<number, number>>('quiz', {})
  const right = QUIZ.filter((q, k) => quiz[k] === q.answer).length
  const interviews = load<{ track: string }[]>('interviews', [])
  const repos = load<string[]>('repos', [])
  return [
    { title: 'Coding problems', items: PROBLEMS.map(p => ({ label: p.title, done: Boolean(solved[p.id]), to: '/technical/' + p.id })) },
    { title: 'Concepts quiz', items: [{ label: 'Answer every question correctly', done: right === QUIZ.length, note: `${right} of ${QUIZ.length}`, to: '/technical' }] },
    { title: 'Projects', items: LANGUAGES.flatMap(l => l.stacks.flatMap(s => s.projects.map(p => {
      const path = `${l.id}/${s.id}/${p.id}`, n = load<number[]>('lesson:' + path, []).length
      return { label: `${p.title} (${s.title})`, done: n >= p.steps.length, note: `${n} of ${p.steps.length} steps`, to: '/learn/' + path }
    }))) },
    { title: 'System design', items: [{ label: 'Design TinyURL', done: load('systems', false), to: '/systems' }] },
    { title: 'Mock interviews', items: tracks.map(([id, label]) => ({ label, done: interviews.some(i => i.track === id), to: '/interview' })) },
    { title: 'Your own project', items: [{ label: 'Answer all questions on a GitHub repository', done: repos.length > 0, note: repos.join(', '), to: '/projects' }] },
  ]
}

export const finishedRepo = (name: string) => save('repos', [...new Set([...load<string[]>('repos', []), name])].slice(-20))
