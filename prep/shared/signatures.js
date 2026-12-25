// Types of each practice problem, [argument types, return type], in Java spelling.
export const SIGNATURES = {
  'two-sum': [['int[]', 'int'], 'int[]'],
  'valid-parens': [['String'], 'boolean'],
  palindrome: [['String'], 'boolean'],
  'max-subarray': [['int[]'], 'int'],
  'merge-intervals': [['int[][]'], 'int[][]'],
  'group-anagrams': [['String[]'], 'String[][]'],
  'binary-search': [['int[]', 'int'], 'int'],
  lru: [['int', 'String[][]'], 'int[]'],
}

const cpp = t => t.endsWith('[]') ? `vector<${cpp(t.slice(0, -2))}>` : t === 'String' ? 'string' : t === 'boolean' ? 'bool' : t
const PARAMS = { 'two-sum': ['nums', 'target'], 'valid-parens': ['s'], palindrome: ['s'], 'max-subarray': ['nums'], 'merge-intervals': ['intervals'], 'group-anagrams': ['words'], 'binary-search': ['nums', 'target'], lru: ['capacity', 'ops'] }
const snake = s => s.replace(/[A-Z]+/g, m => '_' + m.toLowerCase())

/** The empty function a learner starts from. Function names match the problem's, so one harness fits all. */
export function starter(problem, lang) {
  if (lang === 'javascript') return problem.starter
  const [args, ret] = SIGNATURES[problem.id], names = PARAMS[problem.id]
  const note = problem.id === 'lru' ? (lang === 'python' ? '# ops look like ["put", 1, 1] or ["get", 1]\n' : '// ops are strings: {"put","1","1"} or {"get","1"}\n') : ''
  if (lang === 'python') return `def ${problem.fn}(${names.map(snake).join(', ')}):\n    pass\n`
  if (lang === 'java') return `${note}class Solution {\n    static ${ret} ${problem.fn}(${args.map((t, i) => `${t} ${names[i]}`).join(', ')}) {\n        \n    }\n}\n`
  return `${note}${cpp(ret)} ${problem.fn}(${args.map((t, i) => `${cpp(t)} ${names[i]}`).join(', ')}) {\n    \n}\n`
}
