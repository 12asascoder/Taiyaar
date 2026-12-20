// Coding standards as Do / Don't pairs. Authored for this project (content only).
export type Rule = { title: string; why: string; lang: string; doCode: string; dontCode: string }
export type Standards = { id: string; title: string; intro: string; rules: Rule[] }

export const STANDARDS: Standards[] = [
  { id: 'react', title: 'React + TypeScript standards', intro: 'Small rules that interviewers and code reviewers notice. Each one has a reason.', rules: [
    { title: 'Name components in PascalCase and hooks with "use"', why: 'React treats lower-case tags as HTML, and the rules of hooks rely on the "use" prefix.', lang: 'tsx',
      doCode: 'function TaskList() { ... }\nfunction useTasks() { ... }', dontCode: 'function taskList() { ... }   // treated as <tasklist> HTML\nfunction getTasks() { ... }   // a hook without the "use" prefix' },
    { title: 'Type props with an interface', why: 'The editor autocompletes props and shows an error when a required prop is missing.', lang: 'tsx',
      doCode: 'interface TaskFormProps {\n  submitLabel: string\n  onSubmit: (title: string) => void\n}\n\nexport function TaskForm({ submitLabel, onSubmit }: TaskFormProps) {', dontCode: 'export function TaskForm(props: any) { ... }' },
    { title: 'Keep components small: move logic into custom hooks', why: 'Components describe the UI, hooks hold the logic. Each one is easier to read, reuse and test.', lang: 'tsx',
      doCode: 'function TaskApp() {\n  const { tasks, addTask } = useTasks()\n  return <TaskList tasks={tasks} onAdd={addTask} />\n}', dontCode: 'function TaskApp() {\n  const [tasks, setTasks] = useState([])\n  useEffect(() => { /* 40 lines of loading, saving, sorting */ }, [])\n  return ( /* 120 lines of JSX */ )\n}' },
    { title: 'Never mutate state', why: 'React compares references. A mutated array is the same reference, so nothing re-renders.', lang: 'ts',
      doCode: 'setTasks(t => [...t, newTask])\nsetTasks(t => t.map(x => x.id === id ? { ...x, done: true } : x))', dontCode: 'tasks.push(newTask)\nsetTasks(tasks)' },
    { title: 'Use a stable id as the key', why: 'Index keys break when items are inserted, removed or reordered (wrong row keeps its input state).', lang: 'tsx',
      doCode: '{tasks.map(t => <TaskRow key={t.id} task={t} />)}', dontCode: '{tasks.map((t, i) => <TaskRow key={i} task={t} />)}' },
    { title: 'Compute derived values during render', why: 'An effect that copies props into state adds an extra render and can go out of sync.', lang: 'tsx',
      doCode: 'const visible = tasks.filter(t => !t.done)', dontCode: 'const [visible, setVisible] = useState([])\nuseEffect(() => setVisible(tasks.filter(t => !t.done)), [tasks])' },
  ] },
  { id: 'node', title: 'Node.js + Express standards', intro: 'API habits that keep servers correct and secure.', rules: [
    { title: 'Validate input at the boundary', why: 'Everything in req.body comes from outside and may be missing or the wrong type.', lang: 'js',
      doCode: "const title = String(req.body?.title ?? '').trim()\nif (!title) return res.status(400).json({ error: 'title is required' })", dontCode: 'tasks.push({ title: req.body.title })' },
    { title: 'Return the right status code', why: 'Clients and monitoring rely on codes: 201 created, 204 no content, 400 bad input, 404 not found.', lang: 'js',
      doCode: 'res.status(201).json(task)', dontCode: "res.json({ success: true, status: 'created' })   // always 200" },
    { title: 'Never build SQL from strings', why: 'String concatenation allows SQL injection. Parameters are escaped by the driver.', lang: 'js',
      doCode: "db.query('SELECT * FROM tasks WHERE id = $1', [id])", dontCode: "db.query('SELECT * FROM tasks WHERE id = ' + id)" },
    { title: 'Keep secrets out of code', why: 'Code is shared and committed; secrets belong in the environment.', lang: 'js',
      doCode: 'const dbUrl = process.env.DATABASE_URL', dontCode: "const dbUrl = 'postgres://admin:hunter2@prod-db/app'" },
    { title: 'Handle async errors', why: 'An unhandled rejection can crash the process or leave the request hanging.', lang: 'js',
      doCode: "app.get('/api/tasks', async (req, res, next) => {\n  try { res.json(await repo.list()) } catch (err) { next(err) }\n})", dontCode: "app.get('/api/tasks', async (req, res) => {\n  res.json(await repo.list())   // a rejection goes nowhere\n})" },
  ] },
]
