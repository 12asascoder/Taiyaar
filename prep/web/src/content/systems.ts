// System design content. Authored for this project (content only).
export const BLOCKS = [
  { name: 'Load balancer', icon: '⚖️', what: 'Spreads requests across several servers and stops sending to unhealthy ones.', when: 'More traffic than one server can take, or you need no single point of failure.' },
  { name: 'Cache', icon: '⚡', what: 'Keeps hot data in memory (e.g. Redis) so most reads skip the database.', when: 'Reads far outnumber writes and slightly stale data is acceptable.' },
  { name: 'Database', icon: '🗄️', what: 'Durable storage. SQL for relations and transactions; key-value stores for simple lookups at scale.', when: 'Always, for anything you cannot lose.' },
  { name: 'Read replicas', icon: '🪞', what: 'Copies of the database that serve reads; the primary takes writes.', when: 'Reads overload the primary; replicas may lag slightly.' },
  { name: 'Sharding', icon: '🧩', what: 'Splits data across databases by a key (e.g. short code), so each holds a part.', when: 'Data or writes outgrow one machine.' },
  { name: 'CDN', icon: '🌍', what: 'Servers close to users that cache static files and some responses.', when: 'Users are spread across regions and latency matters.' },
  { name: 'Message queue', icon: '📬', what: 'Holds work to be done later by background workers (e.g. analytics).', when: 'Slow work should not block the user’s request.' },
  { name: 'ID generator', icon: '🔢', what: 'Hands out unique IDs without collisions, e.g. by giving each server its own range.', when: 'Many servers create records at the same time.' },
]

export type Stage = { upTo: number; title: string; boxes: string[]; changes: string[] }

export const TINYURL = {
  title: 'Design TinyURL',
  intro: 'A service that turns a long URL into a short one (tiny.example/aZ3k9q) and redirects anyone who opens it. Drag the slider and see what changes as users grow.',
  assumptions: { urlsPerUserPerMonth: 2, readsPerWrite: 100, bytesPerUrl: 500 },
  stages: [
    { upTo: 1_000, title: 'One server', boxes: ['Users', 'App server', 'SQL database'], changes: [
      'One app server and one database are plenty.', 'Short code = base62 of an auto-increment id.', 'Redirect with 301 (cacheable) or 302 (if you need click counts).'] },
    { upTo: 100_000, title: 'Add a cache', boxes: ['Users', 'App server', 'Cache', 'SQL database'], changes: [
      'Redirects are ~100× more common than creates, and a few links get most clicks.', 'Cache code → URL in Redis; most redirects never touch the database.', 'Back up the database.'] },
    { upTo: 5_000_000, title: 'Scale out', boxes: ['Users', 'CDN', 'Load balancer', 'App servers ×N', 'Cache', 'Primary DB', 'Read replicas'], changes: [
      'A load balancer in front of several stateless app servers.', 'Read replicas take redirect misses; the primary takes creates.', 'A CDN serves the site and caches popular redirects near users.', 'Rate-limit link creation to stop abuse.'] },
    { upTo: 50_000_000, title: 'Shard and go async', boxes: ['Users', 'CDN', 'Load balancer', 'App servers ×N', 'ID generator', 'Cache cluster', 'Sharded KV store', 'Queue → analytics'], changes: [
      'Billions of links: shard a key-value store by short code.', 'An ID generator gives each app server a range, so codes never collide without a central counter.',
      'Click analytics go to a queue and are processed in the background, keeping redirects fast.', 'Several regions, each with its own cache.'] },
  ] as Stage[],
}

export function estimate(users: number) {
  const a = TINYURL.assumptions
  const writesPerSec = (users * a.urlsPerUserPerMonth) / (30 * 86400)
  const readsPerSec = writesPerSec * a.readsPerWrite
  const storagePerYearGB = (users * a.urlsPerUserPerMonth * 12 * a.bytesPerUrl) / 1e9
  return { writesPerSec, readsPerSec, storagePerYearGB }
}
