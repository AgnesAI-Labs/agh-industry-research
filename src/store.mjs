import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { TIMELINE_CAP, normalizeUrl, safeSegment, sha256, timestampForPath } from './model.mjs'

/** Workspace root of the running session, falling back to the process cwd. */
export function workspaceOf(context) {
  const root = context?.session?.workspaceRoot
  return typeof root === 'string' && root.length > 0 ? root : process.cwd()
}

/** `<workspace>/industry-research/<industry>/` layout. */
export function industryLayout(context, industry) {
  const workspace = resolve(workspaceOf(context))
  const root = join(workspace, 'industry-research')
  const name = safeSegment(industry)
  const dir = join(root, name)
  return {
    workspace,
    root,
    name,
    dir,
    notesDir: join(dir, 'notes'),
    reportsDir: join(dir, 'reports'),
    companiesDir: join(dir, 'companies'),
    chainPath: join(dir, 'chain.json'),
    chainMdPath: join(dir, 'chain.md'),
    chainSvgPath: join(dir, 'chain.svg'),
    sourcesPath: join(dir, 'sources.json'),
    timelinePath: join(dir, 'timeline.jsonl'),
    versionsPath: join(root, 'versions.jsonl'),
  }
}

/** Workspace-level layout shared by company cards and the root source registry. */
export function rootLayout(context) {
  const workspace = resolve(workspaceOf(context))
  const root = join(workspace, 'industry-research')
  return {
    workspace,
    root,
    companiesDir: join(root, 'companies'),
    sourcesPath: join(root, 'sources.json'),
    versionsPath: join(root, 'versions.jsonl'),
  }
}

/** Relative artifact label used in receipts. */
export function rootRelative(workspace, file) {
  return relative(workspace, file).split(sep).join('/')
}

/** Resolve a workspace-relative file and refuse paths outside the workspace. */
export function resolveWorkspaceFile(context, input) {
  const workspace = resolve(workspaceOf(context))
  const target = isAbsolute(input) ? resolve(input) : resolve(workspace, input)
  const rel = relative(workspace, target)
  if (rel.startsWith('..') || isAbsolute(rel)) {
    throw new Error(`路径越界：${input} 不在会话工作区内`)
  }
  return target
}

export function ensureDir(dir) {
  mkdirSync(dir, { recursive: true })
}

export function readJson(file, fallback = null) {
  if (!existsSync(file)) return fallback
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}

export function writeJson(file, value) {
  ensureDir(dirname(file))
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
}

export function writeText(file, text) {
  ensureDir(dirname(file))
  writeFileSync(file, text, 'utf8')
}

/** Record an artifact version (path, sha256, byte count) in versions.jsonl. */
export function recordVersion(versionsPath, label, content, at) {
  ensureDir(dirname(versionsPath))
  const row = { at, path: label, sha256: sha256(content), bytes: Buffer.byteLength(content, 'utf8') }
  writeFileSync(versionsPath, `${JSON.stringify(row)}\n`, { encoding: 'utf8', flag: 'a' })
  return row
}

/** Load the per-industry source registry (`sources.json`). */
export function loadSources(sourcesPath) {
  const parsed = readJson(sourcesPath, { schemaVersion: 1, nextRef: 1, sources: [] })
  const sources = Array.isArray(parsed?.sources) ? parsed.sources : []
  const nextRef = Number.isInteger(parsed?.nextRef) && parsed.nextRef > 0 ? parsed.nextRef : sources.length + 1
  return { schemaVersion: 1, nextRef, sources }
}

export function saveSources(sourcesPath, registry) {
  writeJson(sourcesPath, registry)
}

/** Register a source and return its stable `S<n>` reference. */
export function registerSource(registry, { origin, title, kind, content, contentPath = null, note = null }, at) {
  const existing = registry.sources.find(source => source.origin === origin && source.sha256 === sha256(content))
  if (existing !== undefined) return existing.ref
  const ref = `S${registry.nextRef}`
  registry.nextRef += 1
  registry.sources.push({
    ref,
    kind,
    origin,
    title,
    sha256: sha256(content),
    bytes: Buffer.byteLength(content, 'utf8'),
    contentPath,
    ...(note !== null ? { note } : {}),
    registeredAt: at,
  })
  return ref
}

/** Read timeline.jsonl tolerating corrupt lines; report how many were skipped. */
export function readTimeline(timelinePath) {
  if (!existsSync(timelinePath)) return { entries: [], corrupt: 0 }
  const raw = readFileSync(timelinePath, 'utf8')
  const entries = []
  let corrupt = 0
  for (const line of raw.split(/\r?\n/)) {
    if (line.trim().length === 0) continue
    try {
      const parsed = JSON.parse(line)
      if (parsed !== null && typeof parsed === 'object' && typeof parsed.id === 'string') entries.push(parsed)
      else corrupt += 1
    } catch {
      corrupt += 1
    }
  }
  return { entries, corrupt }
}

export function writeTimeline(timelinePath, entries) {
  ensureDir(dirname(timelinePath))
  writeFileSync(timelinePath, entries.map(entry => JSON.stringify(entry)).join('\n') + (entries.length > 0 ? '\n' : ''), 'utf8')
}

/** Stable entry id from the dedupe key. */
export function entryId(entry) {
  const key = entry.url !== undefined && entry.url !== '' ? `url:${normalizeUrl(entry.url)}` : `title:${entry.title}:${entry.date ?? ''}`
  return sha256(key).slice(7, 23)
}

/** Dedupe key: normalized URL, or title plus its publication date. */
export function dedupeKey(entry) {
  return entry.url !== undefined && entry.url !== '' ? `url:${normalizeUrl(entry.url)}` : `title:${entry.title}|${entry.date ?? ''}`
}

/** Trim the timeline to the retention cap, newest first. */
export function capTimeline(entries, cap = TIMELINE_CAP) {
  const sorted = [...entries].sort((a, b) => String(b.date ?? b.recordedAt ?? '').localeCompare(String(a.date ?? a.recordedAt ?? '')))
  return { entries: sorted.slice(0, cap), truncated: sorted.length > cap }
}

/** List company cards under companies/, skipping unusable rows. */
export function listCompanyCards(companiesDir) {
  if (!existsSync(companiesDir)) return []
  const cards = []
  for (const entry of readdirSync(companiesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const card = readJson(join(companiesDir, entry.name, 'card.json'), null)
    if (card !== null && typeof card.name === 'string' && typeof card.slug === 'string') cards.push(card)
  }
  return cards.sort((a, b) => a.slug.localeCompare(b.slug))
}

/** Current UTC timestamp for receipts. */
export function nowIso() {
  return new Date().toISOString()
}

/** Report directory name for one generated report. */
export function reportDirName(at) {
  return `report-${timestampForPath(new Date(at))}`
}
