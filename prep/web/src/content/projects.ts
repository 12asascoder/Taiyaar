// Course content. Authored for this project by the engineering assistant (Claude); used as content only.

export type FlowNode = { id: string; label: string; icon: string }
export type FlowOp = { name: string; path: string[]; captions: string[] }
export type CodeFile = { file: string; lang: string; note: string; code: string }
export type Step =
  | { kind: 'text'; title: string; body: string[]; build?: string[] }
  | { kind: 'checklist'; title: string; intro: string; items: string[] }
  | { kind: 'flow'; title: string; intro: string; nodes: FlowNode[]; ops: FlowOp[] }
  | { kind: 'hld'; title: string; intro: string; tree: string; parts: { name: string; does: string }[] }
  | { kind: 'lld'; title: string; intro: string; files: CodeFile[] }
  | { kind: 'setup'; title: string; intro: string; commands: { cmd: string; why: string }[] }
  | { kind: 'walkthrough'; title: string; intro: string; files: CodeFile[] }
  | { kind: 'live'; title: string; intro: string; demo: 'tasks-local' | 'tasks-api' }

export type Project = { id: string; title: string; blurb: string; level: string; steps: Step[] }
export type Stack = { id: string; title: string; blurb: string; frontend: string; backend: string; projects: Project[]; standards?: string }
export type Language = { id: string; title: string; icon: string; blurb: string; stacks: Stack[] }

const STEP_LABELS: Record<Step['kind'], string> = {
  text: 'What is it', checklist: 'Prerequisites', flow: 'How it flows', hld: 'HLD & components',
  lld: 'LLD', setup: 'Set up', walkthrough: 'Walkthrough', live: 'Try it live',
}
export const stepLabel = (s: Step) => STEP_LABELS[s.kind]

const reactFlow: Step = {
  kind: 'flow', title: 'How it flows',
  intro: 'Press play and watch how data moves for each operation. The flow is always the same: the user acts → the UI calls a function → state changes → it is saved → React re-renders the screen.',
  nodes: [
    { id: 'user', label: 'User', icon: '🧑' }, { id: 'form', label: 'TaskForm', icon: '📝' },
    { id: 'list', label: 'TaskList', icon: '📋' }, { id: 'hook', label: 'useTasks (state)', icon: '🔴' },
    { id: 'store', label: 'localStorage', icon: '💾' },
  ],
  ops: [
    { name: 'Create', path: ['user', 'form', 'hook', 'store', 'list'], captions: [
      'You type a title and press Add.', 'TaskForm calls addTask(title).', 'useTasks makes a new array with the new task and sets state.',
      'An effect saves the new array to localStorage.', 'React re-renders TaskList with the new task.'] },
    { name: 'Read', path: ['store', 'hook', 'list', 'user'], captions: [
      'On first load, useTasks reads the saved JSON from localStorage.', 'It parses it into the initial state.',
      'TaskList receives the tasks as props and renders one row each.', 'You see your tasks.'] },
    { name: 'Update', path: ['user', 'list', 'hook', 'store', 'list'], captions: [
      'You tick a task as done or edit its title.', 'TaskList calls updateTask(id, changes).',
      'useTasks maps over the array and replaces just that task.', 'The effect saves the new array.', 'Only the changed row looks different.'] },
    { name: 'Delete', path: ['user', 'list', 'hook', 'store', 'list'], captions: [
      'You press Delete on a row.', 'TaskList calls removeTask(id).', 'useTasks filters that task out into a new array.',
      'The effect saves it.', 'The row disappears.'] },
  ],
}

const reactTypes: CodeFile = { file: 'src/types.ts', lang: 'ts', note: 'One type for a task. Every component agrees on this shape.', code:
`export interface Task {
  id: string
  title: string
  done: boolean
  createdAt: number
}` }

const reactHook: CodeFile = { file: 'src/useTasks.ts', lang: 'ts', note: 'All the logic lives in one custom hook. Components only call these functions.', code:
`import { useEffect, useState } from 'react'
import type { Task } from './types'

const KEY = 'tasks'

function load(): Task[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') } catch { return [] }
}

export function useTasks() {
  const [tasks, setTasks] = useState<Task[]>(load)            // Read: initial state from storage

  useEffect(() => {                                           // Save after every change
    localStorage.setItem(KEY, JSON.stringify(tasks))
  }, [tasks])

  const addTask = (title: string) =>                          // Create
    setTasks(t => [...t, { id: crypto.randomUUID(), title, done: false, createdAt: Date.now() }])

  const updateTask = (id: string, changes: Partial<Task>) =>  // Update
    setTasks(t => t.map(x => (x.id === id ? { ...x, ...changes } : x)))

  const removeTask = (id: string) =>                          // Delete
    setTasks(t => t.filter(x => x.id !== id))

  return { tasks, addTask, updateTask, removeTask }
}` }

const reactForm: CodeFile = { file: 'src/TaskForm.tsx', lang: 'tsx', note: 'A controlled input: React state holds what you type. Empty titles are rejected.', code:
`import { useState, type FormEvent } from 'react'

interface TaskFormProps {
  onAdd: (title: string) => void
}

export function TaskForm({ onAdd }: TaskFormProps) {
  const [title, setTitle] = useState('')

  function submit(e: FormEvent) {
    e.preventDefault()
    const clean = title.trim()
    if (!clean) return
    onAdd(clean)
    setTitle('')
  }

  return (
    <form onSubmit={submit}>
      <label htmlFor="title">New task</label>
      <input id="title" value={title} onChange={e => setTitle(e.target.value)} />
      <button type="submit">Add</button>
    </form>
  )
}` }

const reactList: CodeFile = { file: 'src/TaskList.tsx', lang: 'tsx', note: 'Pure display: it gets tasks and callbacks as props. The key is the task id, never the array index.', code:
`import type { Task } from './types'

interface TaskListProps {
  tasks: Task[]
  onToggle: (id: string, done: boolean) => void
  onRemove: (id: string) => void
}

export function TaskList({ tasks, onToggle, onRemove }: TaskListProps) {
  if (tasks.length === 0) return <p>No tasks yet.</p>
  return (
    <ul>
      {tasks.map(t => (
        <li key={t.id}>
          <label>
            <input type="checkbox" checked={t.done} onChange={e => onToggle(t.id, e.target.checked)} />
            {t.title}
          </label>
          <button onClick={() => onRemove(t.id)} aria-label={'Delete ' + t.title}>Delete</button>
        </li>
      ))}
    </ul>
  )
}` }

const reactApp: CodeFile = { file: 'src/App.tsx', lang: 'tsx', note: 'App wires the hook to the two components. No logic here.', code:
`import { useTasks } from './useTasks'
import { TaskForm } from './TaskForm'
import { TaskList } from './TaskList'

export default function App() {
  const { tasks, addTask, updateTask, removeTask } = useTasks()
  return (
    <main>
      <h1>Tasks</h1>
      <TaskForm onAdd={addTask} />
      <TaskList
        tasks={tasks}
        onToggle={(id, done) => updateTask(id, { done })}
        onRemove={removeTask}
      />
    </main>
  )
}` }

const reactCrud: Project = {
  id: 'crud-task-manager', title: 'CRUD Task Manager', level: 'Beginner',
  blurb: 'Create, read, update and delete tasks. Your first full CRUD app: frontend only, data saved in the browser.',
  steps: [
    { kind: 'text', title: 'What is it', body: [
      'CRUD stands for Create, Read, Update and Delete: the four things almost every app does with data. A task manager is the smallest app that needs all four.',
      'You will build it in React with TypeScript. Data is saved in the browser with localStorage, so there is no server yet. The React + Node stack adds one later.',
      'Interviewers ask about exactly these ideas: state, props, re-rendering, keys, and separating logic from UI.'],
      build: ['Add a task with a title', 'See all tasks after a page reload', 'Tick a task as done', 'Delete a task'] },
    { kind: 'checklist', title: 'Prerequisites', intro: 'Tick what you already know. Anything unticked is worth 20 minutes before you start.', items: [
      'Node.js 20 or later installed (node -v)', 'HTML forms and buttons', 'JavaScript arrays: map, filter, spread (...)',
      'Arrow functions and destructuring', 'What a React component and props are', 'Basic TypeScript types and interfaces'] },
    reactFlow,
    { kind: 'hld', title: 'HLD & components', intro: 'High-level design: which parts exist and what each one is responsible for.',
      tree: 'App\n├── TaskForm      (input, calls addTask)\n├── TaskList      (rows, calls updateTask / removeTask)\n└── useTasks()    (state + localStorage; all the logic)',
      parts: [
        { name: 'App', does: 'Wires the hook to the components. Holds no logic of its own.' },
        { name: 'TaskForm', does: 'Controlled input; validates that the title is not empty; calls onAdd.' },
        { name: 'TaskList', does: 'Displays tasks; sends toggle and delete events up through props.' },
        { name: 'useTasks', does: 'Single source of truth: the tasks array, the four operations, persistence.' },
        { name: 'localStorage', does: 'Browser key-value storage. Survives reloads, about 5 MB, strings only (so JSON).' }] },
    { kind: 'lld', title: 'LLD', intro: 'Low-level design: the data type and the exact function signatures before writing any UI.', files: [reactTypes,
      { file: 'useTasks() returns', lang: 'ts', note: 'The contract between logic and UI.', code:
`{
  tasks: Task[]
  addTask(title: string): void
  updateTask(id: string, changes: Partial<Task>): void
  removeTask(id: string): void
}` }] },
    { kind: 'setup', title: 'Set up', intro: 'Create the project with Vite (a fast dev server and bundler).', commands: [
      { cmd: 'npm create vite@latest task-manager -- --template react-ts', why: 'New React + TypeScript project' },
      { cmd: 'cd task-manager', why: 'Go into it' }, { cmd: 'npm install', why: 'Install dependencies' },
      { cmd: 'npm run dev', why: 'Start the dev server, usually on http://localhost:5173' }] },
    { kind: 'walkthrough', title: 'Walkthrough', intro: 'Write the files in this order. Each one is small and does one job.', files: [reactTypes, reactHook, reactForm, reactList, reactApp] },
    { kind: 'live', title: 'Try it live', intro: 'This is the app from the walkthrough, running on this page. Add, tick and delete tasks, then reload the page: they are still there.', demo: 'tasks-local' },
  ],
}

const expressServer: CodeFile = { file: 'server.js', lang: 'js', note: 'An Express API with validation and correct status codes. Data lives in memory for now.', code:
`import express from 'express'
import { randomUUID } from 'node:crypto'

const app = express()
app.use(express.json())

let tasks = []                                   // in memory: resets when the server restarts

app.get('/api/tasks', (req, res) => res.json(tasks))

app.post('/api/tasks', (req, res) => {
  const title = String(req.body?.title ?? '').trim()
  if (!title) return res.status(400).json({ error: 'title is required' })
  const task = { id: randomUUID(), title, done: false }
  tasks.push(task)
  res.status(201).json(task)                     // 201 Created
})

app.patch('/api/tasks/:id', (req, res) => {
  const task = tasks.find(t => t.id === req.params.id)
  if (!task) return res.status(404).json({ error: 'not found' })
  if (typeof req.body?.done === 'boolean') task.done = req.body.done
  if (typeof req.body?.title === 'string' && req.body.title.trim()) task.title = req.body.title.trim()
  res.json(task)
})

app.delete('/api/tasks/:id', (req, res) => {
  tasks = tasks.filter(t => t.id !== req.params.id)
  res.status(204).end()                          // idempotent: deleting twice is fine
})

app.listen(3000, () => console.log('API on http://localhost:3000'))` }

const apiClient: CodeFile = { file: 'src/api.ts', lang: 'ts', note: 'The React side now calls the API instead of localStorage. Only useTasks changes; the components stay the same.', code:
`import type { Task } from './types'

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch('/api' + path, { headers: { 'Content-Type': 'application/json' }, ...init })
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? res.statusText)
  return res.status === 204 ? (undefined as T) : res.json()
}

export const api = {
  list: () => call<Task[]>('/tasks'),
  add: (title: string) => call<Task>('/tasks', { method: 'POST', body: JSON.stringify({ title }) }),
  update: (id: string, changes: Partial<Task>) =>
    call<Task>('/tasks/' + id, { method: 'PATCH', body: JSON.stringify(changes) }),
  remove: (id: string) => call<void>('/tasks/' + id, { method: 'DELETE' }),
}` }

const fullstack: Project = {
  id: 'task-api', title: 'Task Manager with an Express API', level: 'Intermediate',
  blurb: 'Move the task manager’s data to a Node.js REST API: endpoints, status codes, validation and a fetch client.',
  steps: [
    { kind: 'text', title: 'What is it', body: [
      'The same task manager, but the data now lives on a server behind a REST API. Many users can share it, and the server enforces the rules.',
      'You will write an Express server with four endpoints and change only the useTasks hook on the React side. Components that only talk to the hook do not change: that is the payoff of the first project’s design.',
      'Backend interviews ask exactly this: verbs, status codes, validation, idempotency.'],
      build: ['GET /api/tasks lists tasks', 'POST /api/tasks creates one (201)', 'PATCH /api/tasks/:id updates (404 if missing)', 'DELETE /api/tasks/:id removes (204)'] },
    { kind: 'checklist', title: 'Prerequisites', intro: 'Finish the React CRUD Task Manager first.', items: [
      'Completed the CRUD Task Manager project', 'What HTTP methods and status codes are', 'async / await and fetch', 'JSON request and response bodies'] },
    { kind: 'flow', title: 'How it flows', intro: 'Now every operation crosses the network: the UI calls the hook → the hook sends an HTTP request → Express validates and changes the data → the response updates React state.',
      nodes: [{ id: 'user', label: 'User', icon: '🧑' }, { id: 'ui', label: 'React UI', icon: '⚛️' }, { id: 'client', label: 'api.ts (fetch)', icon: '📡' },
        { id: 'route', label: 'Express route', icon: '🛣️' }, { id: 'data', label: 'tasks array', icon: '🗃️' }],
      ops: [
        { name: 'Create', path: ['user', 'ui', 'client', 'route', 'data', 'ui'], captions: ['You add a task.', 'The hook calls api.add(title).',
          'POST /api/tasks with a JSON body.', 'The route checks the title is not empty, or answers 400.', 'It pushes the task and answers 201 with it.', 'The hook adds the returned task to state.'] },
        { name: 'Read', path: ['ui', 'client', 'route', 'data', 'ui'], captions: ['On load the hook calls api.list().', 'GET /api/tasks.', 'The route reads the array.', 'It answers 200 with JSON.', 'State is set and the list renders.'] },
        { name: 'Update', path: ['user', 'ui', 'client', 'route', 'data', 'ui'], captions: ['You tick a task.', 'The hook calls api.update(id, { done }).', 'PATCH /api/tasks/:id.', 'Unknown id? 404.', 'The route updates the task and returns it.', 'The hook replaces that task in state.'] },
        { name: 'Delete', path: ['user', 'ui', 'client', 'route', 'data', 'ui'], captions: ['You press Delete.', 'The hook calls api.remove(id).', 'DELETE /api/tasks/:id.', 'The route filters it out.', 'It answers 204 No Content.', 'The hook removes it from state.'] }] },
    { kind: 'hld', title: 'HLD & components', intro: 'Two processes talking over HTTP.',
      tree: 'Browser\n└── React app ──fetch──▶ Express server (port 3000)\n      useTasks ──api.ts      ├── GET    /api/tasks\n                             ├── POST   /api/tasks\n                             ├── PATCH  /api/tasks/:id\n                             └── DELETE /api/tasks/:id',
      parts: [{ name: 'api.ts', does: 'Turns function calls into HTTP requests and errors into exceptions.' },
        { name: 'Express routes', does: 'Validate input, change data, choose the status code.' },
        { name: 'tasks array', does: 'In-memory storage. A database replaces it in a later project.' }] },
    { kind: 'lld', title: 'LLD', intro: 'The API contract, written down before code.', files: [{ file: 'API contract', lang: 'text', note: 'Request → response for each endpoint.', code:
`GET    /api/tasks            → 200 Task[]
POST   /api/tasks  {title}   → 201 Task      | 400 {error}
PATCH  /api/tasks/:id {done?, title?} → 200 Task | 404 {error}
DELETE /api/tasks/:id        → 204           (also 204 if already gone)` }] },
    { kind: 'setup', title: 'Set up', intro: 'A server folder next to your React app.', commands: [
      { cmd: 'mkdir server && cd server && npm init -y', why: 'New Node project' }, { cmd: 'npm pkg set type=module', why: 'Use import syntax' },
      { cmd: 'npm install express', why: 'The web framework' }, { cmd: 'node server.js', why: 'Start the API on port 3000' },
      { cmd: "In vite.config.ts: server: { proxy: { '/api': 'http://localhost:3000' } }", why: 'Let the React dev server forward /api calls' }] },
    { kind: 'walkthrough', title: 'Walkthrough', intro: 'Server first, then the client.', files: [expressServer, apiClient] },
    { kind: 'live', title: 'Try it live', intro: 'These buttons send real HTTP requests to a demo API on this site’s server (data shared by everyone on this server, reset on restart). Watch the method, URL, status code and body of each request.', demo: 'tasks-api' },
  ],
}

const pyCli: Project = {
  id: 'cli-todo', title: 'Command-line To-do', level: 'Beginner',
  blurb: 'A to-do app in the terminal with only the Python standard library: argparse, JSON files and functions.',
  steps: [
    { kind: 'text', title: 'What is it', body: [
      'A to-do list you run from the terminal: python todo.py add "Buy milk", python todo.py list, python todo.py done 1.',
      'It teaches the same CRUD ideas as the React project with no framework at all: parsing arguments, reading and writing a JSON file, and keeping functions small.'],
      build: ['add, list, done and remove commands', 'Tasks saved to tasks.json', 'Clear error messages'] },
    { kind: 'checklist', title: 'Prerequisites', intro: 'Python basics.', items: ['Python 3.10+ installed (python3 --version)', 'Lists, dicts and functions', 'Running a script from the terminal'] },
    { kind: 'flow', title: 'How it flows', intro: 'Every command: parse arguments → load the file → change the list → save the file → print.',
      nodes: [{ id: 'user', label: 'Terminal', icon: '⌨️' }, { id: 'parse', label: 'argparse', icon: '🔀' }, { id: 'fn', label: 'command function', icon: '⚙️' }, { id: 'file', label: 'tasks.json', icon: '📄' }],
      ops: [
        { name: 'Create', path: ['user', 'parse', 'fn', 'file', 'user'], captions: ['python todo.py add "Buy milk"', 'argparse picks the add command and its text.', 'add() appends a new dict.', 'save() writes the list as JSON.', 'It prints "Added 3: Buy milk".'] },
        { name: 'Read', path: ['user', 'parse', 'fn', 'file', 'user'], captions: ['python todo.py list', 'argparse picks list.', 'list_tasks() loads the file.', 'It reads tasks.json (or starts empty).', 'It prints numbered tasks with [x] for done.'] },
        { name: 'Update', path: ['user', 'parse', 'fn', 'file', 'user'], captions: ['python todo.py done 2', 'argparse reads the number.', 'done() marks task 2 done, or reports that it doesn’t exist.', 'save() writes the change.', 'It prints confirmation.'] },
        { name: 'Delete', path: ['user', 'parse', 'fn', 'file', 'user'], captions: ['python todo.py remove 2', 'argparse reads the number.', 'remove() deletes it from the list.', 'save() writes the list.', 'It prints confirmation.'] }] },
    { kind: 'hld', title: 'HLD & components', intro: 'One file, small functions.', tree: 'todo.py\n├── load() / save()       (tasks.json)\n├── add / list / done / remove\n└── main()                (argparse → command)',
      parts: [{ name: 'load / save', does: 'The only code that touches the file.' }, { name: 'commands', does: 'One function per command; each changes the list and returns a message.' }, { name: 'main', does: 'Parses arguments and calls the right command.' }] },
    { kind: 'lld', title: 'LLD', intro: 'Data shape.', files: [{ file: 'tasks.json', lang: 'json', note: 'A list of objects.', code: '[\n  {"id": 1, "title": "Buy milk", "done": false}\n]' }] },
    { kind: 'setup', title: 'Set up', intro: 'No installs needed.', commands: [{ cmd: 'mkdir todo && cd todo', why: 'New folder' }, { cmd: 'python3 todo.py add "First task"', why: 'Run it after writing the file below' }] },
    { kind: 'walkthrough', title: 'Walkthrough', intro: 'The whole program.', files: [{ file: 'todo.py', lang: 'python', note: 'About 50 lines, standard library only.', code:
`import argparse
import json
from pathlib import Path

FILE = Path("tasks.json")


def load():
    return json.loads(FILE.read_text()) if FILE.exists() else []


def save(tasks):
    FILE.write_text(json.dumps(tasks, indent=1))


def add(tasks, title):
    new_id = max((t["id"] for t in tasks), default=0) + 1
    tasks.append({"id": new_id, "title": title, "done": False})
    return f"Added {new_id}: {title}"


def find(tasks, task_id):
    for t in tasks:
        if t["id"] == task_id:
            return t
    raise SystemExit(f"No task {task_id}")


def main():
    p = argparse.ArgumentParser(description="To-do list")
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("add").add_argument("title")
    sub.add_parser("list")
    sub.add_parser("done").add_argument("id", type=int)
    sub.add_parser("remove").add_argument("id", type=int)
    args = p.parse_args()

    tasks = load()
    if args.cmd == "add":
        print(add(tasks, args.title))
    elif args.cmd == "list":
        for t in tasks:
            print(f'{t["id"]}. [{"x" if t["done"] else " "}] {t["title"]}')
        return
    elif args.cmd == "done":
        find(tasks, args.id)["done"] = True
        print(f"Done {args.id}")
    elif args.cmd == "remove":
        tasks.remove(find(tasks, args.id))
        print(f"Removed {args.id}")
    save(tasks)


if __name__ == "__main__":
    main()` }] },
  ],
}

export const LANGUAGES: Language[] = [
  { id: 'javascript', title: 'JavaScript / TypeScript', icon: '🟨', blurb: 'The language of the web: React on the frontend, Node.js on the backend.', stacks: [
    { id: 'react', title: 'React (frontend only)', blurb: 'Start here: React on its own, data saved in the browser.', frontend: 'React', backend: 'none', projects: [reactCrud], standards: 'react' },
    { id: 'react-node', title: 'React + Node.js (Express)', blurb: 'Full-stack JavaScript: React UI with an Express API.', frontend: 'React', backend: 'Node.js (Express)', projects: [fullstack], standards: 'node' },
  ] },
  { id: 'python', title: 'Python', icon: '🐍', blurb: 'Readable and everywhere: scripts, backends and data.', stacks: [
    { id: 'stdlib', title: 'Python (standard library)', blurb: 'No frameworks: learn the language itself.', frontend: 'Terminal', backend: 'none', projects: [pyCli] },
  ] },
]

export function findProject(lang?: string, stack?: string, project?: string) {
  const l = LANGUAGES.find(x => x.id === lang)
  const s = l?.stacks.find(x => x.id === stack)
  const p = s?.projects.find(x => x.id === project)
  return { l, s, p }
}
