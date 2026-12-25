// 40 server-side problems. Each is a stdin/stdout program. Hidden inputs are generated per attempt from a server seed,
// and expected outputs come from the reference solver, so tests never reach the browser.
// "Verified" means: the solver reproduces the hand-written examples (test/problems.test.js).

export function rng(seed) { // mulberry32
  let a = seed >>> 0
  const next = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  const int = (lo, hi) => lo + Math.floor(next() * (hi - lo + 1))
  return {
    int, arr: (n, lo, hi) => Array.from({ length: n }, () => int(lo, hi)),
    str: (n, abc = 'abcde') => Array.from({ length: n }, () => abc[int(0, abc.length - 1)]).join(''),
    pick: xs => xs[int(0, xs.length - 1)],
  }
}

const N = l => l.split(' ').filter(Boolean).map(Number)
const J = a => a.join(' ')
const arr = (r, big, lo = -100, hi = 100) => J(r.arr(big ? r.int(200, 400) : r.int(1, 8), lo, hi))
const sorted = a => [...a].sort((x, y) => x - y)
const yes = b => b ? 'YES' : 'NO'
const grid = (r, big, abc) => { const h = big ? r.int(15, 30) : r.int(1, 5), w = big ? r.int(15, 30) : r.int(1, 5); return [`${h} ${w}`, ...Array.from({ length: h }, () => r.str(w, abc))].join('\n') }
const intervals = (r, big) => { const n = big ? r.int(50, 100) : r.int(1, 6); return [n, ...Array.from({ length: n }, () => { const s = r.int(0, 200); return `${s} ${s + r.int(1, 20)}` })].join('\n') }
const graph = (r, big) => { const n = big ? r.int(50, 100) : r.int(2, 6), m = big ? r.int(40, 150) : r.int(0, 8); return [`${n} ${m}`, ...Array.from({ length: m }, () => `${r.int(1, n)} ${r.int(1, n)}`)].join('\n') }
function components([head, ...edges]) {
  const [n] = N(head), p = Array.from({ length: n + 1 }, (_, i) => i)
  const find = x => p[x] === x ? x : p[x] = find(p[x])
  let count = n, cycle = false
  for (const e of edges) { const [a, b] = N(e).map(find); if (a === b) cycle = true; else { p[a] = b; count-- } }
  return { count, cycle }
}
function flood(lines, fn) {
  const [h, w] = N(lines[0]), g = lines.slice(1, h + 1).map(x => [...x]), sizes = []
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (g[y][x] === '#') {
    let size = 0; const st = [[y, x]]; g[y][x] = '.'
    while (st.length) { const [a, b] = st.pop(); size++; for (const [c, d] of [[a + 1, b], [a - 1, b], [a, b + 1], [a, b - 1]]) if (g[c]?.[d] === '#') { g[c][d] = '.'; st.push([c, d]) } }
    sizes.push(size)
  }
  return fn(sizes)
}

const P = (id, title, level, statement, input, output, examples, gen, solve, twist) =>
  ({ id, title, level, statement, input, output, examples, gen, solve, twist })

export const PROBLEMS = [
  P('sum', 'Sum of numbers', 'Easy', 'Add the numbers.', 'One line of integers.', 'Their sum.', [['1 2 3', '6'], ['-5 5', '0']],
    (r, b) => arr(r, b), l => String(N(l[0]).reduce((a, x) => a + x, 0)), 'Now add only the numbers at even positions.'),
  P('max-min', 'Spread', 'Easy', 'Find the difference between the largest and smallest number.', 'One line of integers.', 'The difference.', [['3 9 1', '8'], ['4', '0']],
    (r, b) => arr(r, b), l => { const a = N(l[0]); return String(Math.max(...a) - Math.min(...a)) }, 'Now find the second largest distinct number.'),
  P('second', 'Second largest', 'Easy', 'Print the second largest distinct value, or NONE.', 'One line of integers.', 'The value or NONE.', [['3 9 9 1', '3'], ['7 7', 'NONE']],
    (r, b) => arr(r, b), l => { const s = sorted([...new Set(N(l[0]))]); return s.length < 2 ? 'NONE' : String(s.at(-2)) }, 'Now print the k-th largest, with k on a second line.'),
  P('reverse-words', 'Reverse words', 'Easy', 'Reverse the order of the words.', 'One line of lowercase words separated by single spaces.', 'The words in reverse order.', [['one two three', 'three two one'], ['solo', 'solo']],
    (r, b) => J(Array.from({ length: b ? 100 : r.int(1, 6) }, () => r.str(r.int(1, 6)))), l => l[0].split(' ').reverse().join(' '), 'Now also reverse the letters of every second word.'),
  P('palindrome', 'Palindrome', 'Easy', 'Is the text a palindrome, ignoring case and anything that is not a letter or digit?', 'One line of text.', 'YES or NO.', [['A man, a plan, a canal: Panama', 'YES'], ['race a car', 'NO']],
    (r, b) => { const h = r.str(b ? 200 : r.int(1, 5), 'abAB1'); return r.int(0, 1) ? h + ', ' + [...h].reverse().join('') : h + 'x' + r.str(3) }, l => { const s = l[0].toLowerCase().replace(/[^a-z0-9]/g, ''); return yes(s === [...s].reverse().join('')) }, 'Now allow removing at most one character.'),
  P('vowels', 'Count vowels', 'Easy', 'Count the vowels (a e i o u).', 'One line of lowercase letters.', 'The count.', [['banana', '3'], ['sky', '0']],
    (r, b) => r.str(b ? 500 : r.int(1, 10), 'aeioubcdxyz'), l => String((l[0].match(/[aeiou]/g) ?? []).length), 'Now print the most frequent vowel.'),
  P('anagram', 'Anagram', 'Easy', 'Are the two words anagrams of each other?', 'Two lines, each a lowercase word.', 'YES or NO.', [['listen\nsilent', 'YES'], ['ab\naab', 'NO']],
    (r, b) => { const a = r.str(b ? 300 : r.int(1, 6)); return a + '\n' + (r.int(0, 1) ? [...a].reverse().join('') : r.str(a.length)) }, l => yes([...l[0]].sort().join('') === [...l[1]].sort().join('')), 'Now group many words into anagram sets.'),
  P('two-sum', 'Two Sum', 'Easy', 'Find two different positions whose values add to the target. Print the pair with the smallest second position, then smallest first. Positions start at 0.', 'Line 1: integers. Line 2: the target.', 'Two positions, or NONE.', [['2 7 11 15\n9', '0 1'], ['1 2\n10', 'NONE']],
    (r, b) => { const a = r.arr(b ? 300 : r.int(2, 8), -50, 50); return J(a) + '\n' + (a[0] + a[r.int(1, a.length - 1)]) }, l => { const a = N(l[0]), t = Number(l[1]); for (let j = 1; j < a.length; j++) for (let i = 0; i < j; i++) if (a[i] + a[j] === t) return `${i} ${j}`; return 'NONE' }, 'Now count all such pairs.'),
  P('brackets', 'Balanced brackets', 'Easy', 'Are the brackets ()[]{} correctly nested?', 'One line of bracket characters.', 'YES or NO.', [['{[()]}', 'YES'], ['([)]', 'NO']],
    (r, b) => { let s = '', st = []; const n = b ? 200 : r.int(1, 5); for (let i = 0; i < n; i++) { const k = r.int(0, 2); s += '([{'[k]; st.push(')]}'[k]); while (st.length && r.int(0, 1)) s += st.pop() } s += st.reverse().join(''); return r.int(0, 2) ? s : s + r.pick([')', '(', ']']) }, l => { const st = []; for (const c of l[0]) { const i = '([{'.indexOf(c); if (i >= 0) st.push(')]}'[i]); else if (st.pop() !== c) return 'NO' } return yes(!st.length) }, 'Now print the longest correctly nested prefix length.'),
  P('search', 'Binary search', 'Easy', 'Print the position (from 0) of the target in a sorted list of distinct integers, or -1. Aim for O(log n).', 'Line 1: sorted integers. Line 2: the target.', 'A position or -1.', [['1 3 5 9\n5', '2'], ['1 3\n2', '-1']],
    (r, b) => { const a = sorted([...new Set(r.arr(b ? 400 : r.int(1, 8), -500, 500))]); return J(a) + '\n' + (r.int(0, 1) ? r.pick(a) : r.int(-500, 500)) }, l => String(N(l[0]).indexOf(Number(l[1]))), 'Now the list has been rotated by an unknown amount.'),
  P('move-zeroes', 'Move zeroes', 'Easy', 'Move all zeroes to the end, keeping the order of the rest.', 'One line of integers.', 'The new list.', [['0 1 0 3', '1 3 0 0'], ['2', '2']],
    (r, b) => arr(r, b, -2, 2), l => { const a = N(l[0]); return J([...a.filter(x => x), ...a.filter(x => !x)]) }, 'Now move negative numbers to the front as well.'),
  P('dedupe', 'Remove duplicates', 'Easy', 'Keep the first occurrence of each value.', 'One line of integers.', 'The list without repeats.', [['3 1 3 2 1', '3 1 2'], ['5 5 5', '5']],
    (r, b) => arr(r, b, -5, 20), l => J([...new Set(N(l[0]))]), 'Now keep only values that appear exactly once.'),
  P('majority', 'Majority value', 'Easy', 'Print the value that appears more than half the time, or NONE.', 'One line of integers.', 'The value or NONE.', [['2 2 1', '2'], ['1 2', 'NONE']],
    (r, b) => arr(r, b, 0, 2), l => { const a = N(l[0]), m = new Map(); for (const x of a) m.set(x, (m.get(x) ?? 0) + 1); const hit = [...m].find(([, n]) => n * 2 > a.length); return hit ? String(hit[0]) : 'NONE' }, 'Now do it with constant extra memory.'),
  P('prefix', 'Common prefix', 'Easy', 'Find the longest prefix shared by all words.', 'One line of lowercase words.', 'The prefix, or NONE.', [['flower flow flight', 'fl'], ['dog cat', 'NONE']],
    (r, b) => { const p = r.str(r.int(0, 4), 'ab'); return J(Array.from({ length: b ? 100 : r.int(1, 4) }, () => p + r.str(r.int(1, 5), 'ab'))) }, l => { const w = l[0].split(' '); let p = w[0]; for (const x of w) while (!x.startsWith(p)) p = p.slice(0, -1); return p || 'NONE' }, 'Now find the longest common suffix.'),
  P('fizz', 'Fizz and buzz', 'Easy', 'For 1 to n print Fizz for multiples of a, Buzz for multiples of b, FizzBuzz for both, else the number.', 'One line: n a b.', 'One item per line.', [['5 2 3', '1\nFizz\nBuzz\nFizz\n5'], ['2 1 2', 'Fizz\nFizzBuzz']],
    (r, b) => `${b ? 200 : r.int(1, 15)} ${r.int(1, 5)} ${r.int(1, 7)}`, l => { const [n, a, b] = N(l[0]); return Array.from({ length: n }, (_, i) => { const x = i + 1; return (x % a ? '' : 'Fizz') + (x % b ? '' : 'Buzz') || String(x) }).join('\n') }, 'Now add a third word for multiples of c.'),
  P('primes', 'Count primes', 'Easy', 'Count the primes up to and including n.', 'One integer n.', 'The count.', [['10', '4'], ['1', '0']],
    (r, b) => String(b ? r.int(50000, 100000) : r.int(1, 100)), l => { const n = Number(l[0]), c = new Uint8Array(n + 1); let k = 0; for (let i = 2; i <= n; i++) if (!c[i]) { k++; for (let j = i * i; j <= n; j += i) c[j] = 1 } return String(k) }, 'Now print the largest prime gap up to n.'),
  P('gcd', 'Greatest common divisor', 'Easy', 'Find the greatest common divisor of all numbers.', 'One line of positive integers.', 'The divisor.', [['12 18 30', '6'], ['7 13', '1']],
    (r, b) => { const g = r.int(1, 20); return J(r.arr(b ? 100 : r.int(1, 5), 1, 1000).map(x => x * g)) }, l => String(N(l[0]).reduce((a, x) => { while (x) [a, x] = [x, a % x]; return a })), 'Now find the least common multiple of the first three.'),
  P('roman', 'Roman to integer', 'Easy', 'Convert a Roman numeral (1 to 3999).', 'One Roman numeral.', 'The integer.', [['XIV', '14'], ['MCMXC', '1990']],
    r => { let n = r.int(1, 3999), s = ''; for (const [v, c] of [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]) while (n >= v) { s += c; n -= v } return s }, l => { const v = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 }, s = l[0]; return String([...s].reduce((a, c, i) => a + (v[c] < v[s[i + 1]] ? -v[c] : v[c]), 0)) }, 'Now convert an integer to a Roman numeral.'),
  P('rle', 'Run-length encoding', 'Easy', 'Encode runs of equal letters as count then letter.', 'One line of lowercase letters.', 'The encoding.', [['aaabcc', '3a1b2c'], ['z', '1z']],
    (r, b) => r.str(b ? 400 : r.int(1, 12), 'aab'), l => l[0].match(/(.)\1*/g).map(g => g.length + g[0]).join(''), 'Now decode an encoded string.'),
  P('rotate', 'Rotate list', 'Easy', 'Rotate the list right by k places.', 'Line 1: integers. Line 2: k (0 or more).', 'The rotated list.', [['1 2 3 4 5\n2', '4 5 1 2 3'], ['1 2\n4', '1 2']],
    (r, b) => arr(r, b) + '\n' + r.int(0, 1000), l => { const a = N(l[0]), k = Number(l[1]) % a.length; return J([...a.slice(a.length - k), ...a.slice(0, a.length - k)]) }, 'Now do it in place.'),
  P('kadane', 'Maximum subarray', 'Medium', 'Find the largest sum of a non-empty contiguous part.', 'One line of integers.', 'The sum.', [['-2 1 -3 4 -1 2 1 -5 4', '6'], ['-3 -1', '-1']],
    (r, b) => arr(r, b), l => { let cur = -Infinity, best = -Infinity; for (const x of N(l[0])) { cur = Math.max(x, cur + x); best = Math.max(best, cur) } return String(best) }, 'Now also print where the best part starts and ends.'),
  P('merge', 'Merge intervals', 'Medium', 'Merge overlapping or touching intervals.', 'Line 1: n. Then n lines: start end.', 'Merged intervals, one per line, by start.', [['3\n1 3\n2 6\n8 10', '1 6\n8 10'], ['2\n4 5\n1 4', '1 5']],
    intervals, l => { const a = l.slice(1, Number(l[0]) + 1).map(N).sort((x, y) => x[0] - y[0]), out = []; for (const [s, e] of a) { const t = out.at(-1); if (t && s <= t[1]) t[1] = Math.max(t[1], e); else out.push([s, e]) } return out.map(J).join('\n') }, 'Now print the total uncovered length between them.'),
  P('rooms', 'Meeting rooms', 'Medium', 'Find the fewest rooms for all meetings. A meeting ending at t frees its room for one starting at t.', 'Line 1: n. Then n lines: start end.', 'The number of rooms.', [['3\n0 30\n5 10\n15 20', '2'], ['2\n1 2\n2 3', '1']],
    intervals, l => { const ev = l.slice(1, Number(l[0]) + 1).flatMap(x => { const [s, e] = N(x); return [[s, 1], [e, -1]] }).sort((a, b) => a[0] - b[0] || a[1] - b[1]); let c = 0, m = 0; for (const [, d] of ev) m = Math.max(m, c += d); return String(m) }, 'Now print which room each meeting gets.'),
  P('longest-unique', 'Longest unique run', 'Medium', 'Length of the longest substring without a repeated letter.', 'One line of lowercase letters.', 'The length.', [['abcabcbb', '3'], ['bbbb', '1']],
    (r, b) => r.str(b ? 500 : r.int(1, 12), b ? 'abcdefghij' : 'abc'), l => { const seen = new Map(); let s = 0, best = 0; [...l[0]].forEach((c, i) => { if (seen.has(c)) s = Math.max(s, seen.get(c) + 1); seen.set(c, i); best = Math.max(best, i - s + 1) }); return String(best) }, 'Now allow at most one repeated letter.'),
  P('coins', 'Fewest coins', 'Medium', 'Make the amount with the fewest coins (unlimited of each), or -1.', 'Line 1: coin values. Line 2: the amount.', 'The count or -1.', [['1 2 5\n11', '3'], ['2\n3', '-1']],
    (r, b) => J([...new Set(r.arr(r.int(1, 4), 1, 25))]) + '\n' + (b ? r.int(500, 2000) : r.int(0, 30)), l => { const c = N(l[0]), n = Number(l[1]), d = [0]; for (let i = 1; i <= n; i++) d[i] = Math.min(...c.map(x => x <= i ? d[i - x] + 1 : Infinity)); return String(d[n] === Infinity ? -1 : d[n]) }, 'Now count the number of different ways.'),
  P('stairs', 'Climbing stairs', 'Easy', 'Count the ways to climb n steps taking 1, 2 or 3 at a time, modulo 1000000007.', 'One integer n.', 'The count.', [['3', '4'], ['4', '7']],
    (r, b) => String(b ? r.int(1000, 100000) : r.int(1, 20)), l => { let a = 1, b = 0, c = 0; for (let i = 0; i < Number(l[0]); i++) [a, b, c] = [(a + b + c) % 1000000007, a, b]; return String(a) }, 'Now some steps are broken and cannot be used.'),
  P('lis', 'Longest increasing subsequence', 'Medium', 'Length of the longest strictly increasing subsequence.', 'One line of integers.', 'The length.', [['10 9 2 5 3 7 101 18', '4'], ['7 7', '1']],
    (r, b) => arr(r, b), l => { const t = []; for (const x of N(l[0])) { let lo = 0, hi = t.length; while (lo < hi) { const m = (lo + hi) >> 1; if (t[m] < x) lo = m + 1; else hi = m } t[lo] = x } return String(t.length) }, 'Now print one such subsequence.'),
  P('lcs', 'Longest common subsequence', 'Medium', 'Length of the longest subsequence common to both words.', 'Two lines, each a lowercase word.', 'The length.', [['abcde\nace', '3'], ['abc\ndef', '0']],
    (r, b) => r.str(b ? 300 : r.int(1, 8)) + '\n' + r.str(b ? 300 : r.int(1, 8)), l => { let p = new Array(l[1].length + 1).fill(0); for (const c of l[0]) { const q = [0]; for (let j = 1; j <= l[1].length; j++) q[j] = c === l[1][j - 1] ? p[j - 1] + 1 : Math.max(p[j], q[j - 1]); p = q } return String(p.at(-1)) }, 'Now print the edit distance instead.'),
  P('edit', 'Edit distance', 'Medium', 'Fewest insertions, deletions or replacements to turn the first word into the second.', 'Two lines, each a lowercase word.', 'The distance.', [['horse\nros', '3'], ['abc\nabc', '0']],
    (r, b) => r.str(b ? 300 : r.int(1, 8)) + '\n' + r.str(b ? 300 : r.int(1, 8)), l => { let p = Array.from({ length: l[1].length + 1 }, (_, i) => i); [...l[0]].forEach((c, i) => { const q = [i + 1]; for (let j = 1; j <= l[1].length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (c === l[1][j - 1] ? 0 : 1)); p = q }); return String(p.at(-1)) }, 'Now a replacement costs 2.'),
  P('knapsack', 'Knapsack', 'Medium', 'Choose items within the weight limit for the greatest value. Each item at most once.', 'Line 1: limit. Line 2: weights. Line 3: values.', 'The greatest value.', [['5\n2 3 4\n3 4 5', '7'], ['1\n2\n10', '0']],
    (r, b) => { const n = b ? 100 : r.int(1, 6); return `${b ? r.int(200, 1000) : r.int(1, 20)}\n${J(r.arr(n, 1, 20))}\n${J(r.arr(n, 1, 50))}` }, l => { const W = Number(l[0]), w = N(l[1]), v = N(l[2]), d = new Array(W + 1).fill(0); w.forEach((x, i) => { for (let c = W; c >= x; c--) d[c] = Math.max(d[c], d[c - x] + v[i]) }); return String(d[W]) }, 'Now each item can be taken any number of times.'),
  P('islands', 'Count islands', 'Medium', 'Count groups of # connected up, down, left or right.', 'Line 1: rows cols. Then the grid of # and .', 'The number of groups.', [['2 3\n#.#\n#..', '2'], ['1 1\n.', '0']],
    (r, b) => grid(r, b, '#..'), l => flood(l, s => String(s.length)), 'Now diagonal neighbours also connect.'),
  P('largest-island', 'Largest island', 'Medium', 'Size of the largest group of # connected up, down, left or right.', 'Line 1: rows cols. Then the grid of # and .', 'The size.', [['2 3\n##.\n#.#', '3'], ['1 2\n..', '0']],
    (r, b) => grid(r, b, '##.'), l => flood(l, s => String(Math.max(0, ...s))), 'Now you may turn one . into #.'),
  P('grid-path', 'Shortest grid path', 'Medium', 'Fewest moves from the top-left to the bottom-right cell, moving through . only; -1 if impossible.', 'Line 1: rows cols. Then the grid of # and .', 'The number of moves.', [['2 2\n..\n#.', '2'], ['1 3\n.#.', '-1']],
    (r, b) => grid(r, b, '...#'), l => { const [h, w] = N(l[0]), g = l.slice(1, h + 1); if (g[0][0] !== '.') return '-1'; const d = new Map([['0,0', 0]]), q = [[0, 0]]; for (const [y, x] of q) for (const [a, b] of [[y + 1, x], [y - 1, x], [y, x + 1], [y, x - 1]]) if (g[a]?.[b] === '.' && !d.has(`${a},${b}`)) { d.set(`${a},${b}`, d.get(`${y},${x}`) + 1); q.push([a, b]) } return String(d.get(`${h - 1},${w - 1}`) ?? -1) }, 'Now you may break through one wall.'),
  P('components', 'Connected components', 'Medium', 'Count the connected components of an undirected graph.', 'Line 1: n m. Then m lines: a b (nodes 1 to n).', 'The count.', [['4 2\n1 2\n3 4', '2'], ['3 0', '3']],
    graph, l => String(components(l.slice(0, N(l[0])[1] + 1)).count), 'Now print the size of the largest component.'),
  P('cycle', 'Cycle detection', 'Medium', 'Does the undirected graph contain a cycle? A self-loop or a repeated edge counts.', 'Line 1: n m. Then m lines: a b.', 'YES or NO.', [['3 3\n1 2\n2 3\n3 1', 'YES'], ['3 2\n1 2\n2 3', 'NO']],
    graph, l => yes(components(l.slice(0, N(l[0])[1] + 1)).cycle), 'Now the graph is directed.'),
  P('top-k', 'Most frequent', 'Medium', 'Print the k most frequent values, most frequent first, ties by smaller value.', 'Line 1: integers. Line 2: k.', 'The values.', [['1 1 1 2 2 3\n2', '1 2'], ['5 4\n1', '4']],
    (r, b) => { const a = r.arr(b ? 300 : r.int(1, 8), 0, 9); return J(a) + '\n' + r.int(1, new Set(a).size) }, l => { const m = new Map(); for (const x of N(l[0])) m.set(x, (m.get(x) ?? 0) + 1); return J([...m].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, Number(l[1])).map(x => x[0])) }, 'Now the numbers arrive one at a time as a stream.'),
  P('product', 'Product of others', 'Medium', 'For each position print the product of all other values modulo 1000000007. No division.', 'One line of non-negative integers (at least two).', 'The products.', [['1 2 3 4', '24 12 8 6'], ['0 5', '5 0']],
    (r, b) => J(r.arr(b ? 300 : r.int(2, 7), 0, 30)), l => { const a = N(l[0]).map(BigInt), M = 1000000007n, out = []; let p = 1n; for (let i = 0; i < a.length; i++) { out[i] = p; p = p * a[i] % M } p = 1n; for (let i = a.length - 1; i >= 0; i--) { out[i] = out[i] * p % M; p = p * a[i] % M } return J(out) }, 'Now the values can be changed between queries.'),
  P('subarray-k', 'Subarrays with sum k', 'Medium', 'Count contiguous parts whose sum is k.', 'Line 1: integers. Line 2: k.', 'The count.', [['1 1 1\n2', '2'], ['1 -1 0\n0', '3']],
    (r, b) => arr(r, b, -5, 5) + '\n' + r.int(-5, 5), l => { const k = Number(l[1]), m = new Map([[0, 1]]); let s = 0, c = 0; for (const x of N(l[0])) { s += x; c += m.get(s - k) ?? 0; m.set(s, (m.get(s) ?? 0) + 1) } return String(c) }, 'Now find the longest such part.'),
  P('next-greater', 'Next greater value', 'Medium', 'For each value print the next larger value to its right, or -1.', 'One line of non-negative integers.', 'One value per position.', [['2 1 3', '3 3 -1'], ['4 4', '-1 -1']],
    (r, b) => arr(r, b, 0, 50), l => { const a = N(l[0]), out = a.map(() => -1), st = []; a.forEach((x, i) => { while (st.length && a[st.at(-1)] < x) out[st.pop()] = x; st.push(i) }); return J(out) }, 'Now the list is circular.'),
  P('lru', 'LRU cache', 'Medium', 'Simulate a least-recently-used cache. get prints the value or -1; get and put both count as use.', 'Line 1: capacity q. Then q lines: "put k v" or "get k".', 'One line per get.', [['1 3\nput 1 5\nput 2 6\nget 1', '-1'], ['2 4\nput 1 1\nput 2 2\nget 1\nget 2', '1\n2']],
    (r, b) => { const q = b ? 300 : r.int(3, 10); return [`${r.int(1, b ? 10 : 3)} ${q}`, ...Array.from({ length: q }, (_, i) => i === q - 1 || r.int(0, 1) ? `get ${r.int(1, 6)}` : `put ${r.int(1, 6)} ${r.int(1, 99)}`)].join('\n') }, l => { const [cap, q] = N(l[0]), m = new Map(), out = []; for (const line of l.slice(1, q + 1)) { const [op, ...x] = line.split(' '), [k, v] = x.map(Number); if (op === 'put') { m.delete(k); m.set(k, v); if (m.size > cap) m.delete(m.keys().next().value) } else if (m.has(k)) { const y = m.get(k); m.delete(k); m.set(k, y); out.push(y) } else out.push(-1) } return out.join('\n') }, 'Now entries also expire after t operations.'),
]
export const byId = new Map(PROBLEMS.map(p => [p.id, p]))

export const solve = (p, input) => p.solve(input.split('\n'))

/** Eight hidden tests for one attempt: five small, three large. Deterministic in the seed. */
export function hiddenTests(p, seed) {
  const r = rng(seed)
  return Array.from({ length: 8 }, (_, i) => { const input = p.gen(r, i >= 5); return { input: input + '\n', expected: solve(p, input) } })
}

export const sameOutput = (got, expected) => {
  const n = s => s.replace(/\r/g, '').split('\n').map(x => x.trimEnd()).join('\n').trimEnd()
  return n(got) === n(expected)
}
