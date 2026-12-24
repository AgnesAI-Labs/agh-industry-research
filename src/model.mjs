import { createHash } from 'node:crypto'

/** Allowed chain tiers: upstream / midstream / downstream. */
export const CHAIN_TIERS = ['upstream', 'midstream', 'downstream']
/** Allowed evidence categories for timeline entries. */
export const EVIDENCE_CATEGORIES = ['policy', 'industry-news', 'company-filing', 'market-data', 'other']
/** Retention cap for timeline.jsonl. */
export const TIMELINE_CAP = 500
/** Research-only compliance line carried by every artifact. */
export const DISCLAIMER = '仅供研究，不构成投资建议'
export const DISCLAIMER_EN = 'Research only; not investment advice'

/** Validate one industry/company directory segment. */
export function safeSegment(name) {
  if (typeof name !== 'string') throw new Error('名称必须是非空字符串')
  const trimmed = name.trim()
  if (trimmed.length === 0 || trimmed.length > 64) throw new Error('名称长度必须在 1 到 64 个字符之间')
  if (/[/\\\u0000-\u001f]/.test(trimmed)) throw new Error('名称不能包含路径分隔符或控制字符')
  if (trimmed === '.' || trimmed === '..') throw new Error('名称不能是 . 或 ..')
  return trimmed
}

/** URL normalization used to dedupe timeline entries. */
export function normalizeUrl(url) {
  if (typeof url !== 'string') return ''
  const text = url.trim()
  if (text.length === 0) return ''
  try {
    const parsed = new URL(text)
    parsed.hash = ''
    const host = parsed.host.replace(/^www\./i, '').toLowerCase()
    const path = parsed.pathname.replace(/\/+$/, '') || '/'
    return `${parsed.protocol}//${host}${path}${parsed.search}`
  } catch {
    return text
  }
}

export function sha256(text) {
  return `sha256:${createHash('sha256').update(text, 'utf8').digest('hex')}`
}

export function isIsoDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.test(value) && !Number.isNaN(Date.parse(value))
}

export function timestampForPath(date = new Date()) {
  return date.toISOString().replace(/[:.]/g, '-')
}

/**
 * Validate a model-authored chain map. Values without a source are refused;
 * value-less metric slots stay as explicit gaps.
 */
export function validateChain(chain) {
  const problems = []
  if (chain === null || typeof chain !== 'object' || Array.isArray(chain)) {
    return { problems: ['chain 必须是对象'], gaps: [], chain: null }
  }
  const nodes = Array.isArray(chain.nodes) ? chain.nodes : []
  const edges = Array.isArray(chain.edges) ? chain.edges : []
  if (nodes.length === 0) problems.push('chain.nodes 至少需要一个节点')
  if (nodes.length > 200) problems.push('chain.nodes 超过 200 个节点上限')
  const ids = new Set()
  const gaps = []
  const cleanNodes = []
  for (const [index, node] of nodes.entries()) {
    if (node === null || typeof node !== 'object') {
      problems.push(`nodes[${index}] 必须是对象`)
      continue
    }
    const id = typeof node.id === 'string' ? node.id.trim() : ''
    const name = typeof node.name === 'string' ? node.name.trim() : ''
    if (id.length === 0) problems.push(`nodes[${index}].id 不能为空`)
    else if (ids.has(id)) problems.push(`节点 id 重复：${id}`)
    else ids.add(id)
    if (name.length === 0) problems.push(`nodes[${index}].name 不能为空`)
    if (!CHAIN_TIERS.includes(node.tier)) problems.push(`nodes[${index}].tier 必须是 ${CHAIN_TIERS.join('/')} 之一`)
    const metrics = []
    for (const [mIndex, metric] of (Array.isArray(node.metrics) ? node.metrics : []).entries()) {
      const key = typeof metric?.key === 'string' ? metric.key.trim() : ''
      if (key.length === 0) {
        problems.push(`nodes[${index}].metrics[${mIndex}].key 不能为空`)
        continue
      }
      const hasValue = metric.value !== undefined && metric.value !== null && `${metric.value}`.trim() !== ''
      const sourceRef = typeof metric.sourceRef === 'string' ? metric.sourceRef.trim() : ''
      if (hasValue && sourceRef.length === 0) problems.push(`节点 ${id || index} 的指标 ${key} 有数值但缺少 sourceRef（禁止无来源数字）`)
      if (hasValue && metric.asOf !== undefined && !isIsoDate(metric.asOf)) problems.push(`节点 ${id || index} 的指标 ${key} 的 asOf 不是 ISO 日期`)
      if (!hasValue) gaps.push(`${name || id || `节点${index}`}：${key} 待补来源与数值`)
      metrics.push({
        key,
        ...(hasValue ? { value: typeof metric.value === 'number' ? metric.value : String(metric.value).trim() } : {}),
        ...(typeof metric.unit === 'string' && metric.unit.trim() !== '' ? { unit: metric.unit.trim() } : {}),
        ...(hasValue && metric.asOf !== undefined ? { asOf: metric.asOf } : {}),
        ...(hasValue ? { sourceRef } : {}),
        ...(typeof metric.note === 'string' && metric.note.trim() !== '' ? { note: metric.note.trim() } : {}),
      })
    }
    cleanNodes.push({
      id,
      name,
      tier: node.tier,
      ...(typeof node.role === 'string' && node.role.trim() !== '' ? { role: node.role.trim() } : {}),
      metrics,
    })
  }
  const seenEdges = new Set()
  const cleanEdges = []
  for (const [index, edge] of edges.entries()) {
    const from = typeof edge?.from === 'string' ? edge.from.trim() : ''
    const to = typeof edge?.to === 'string' ? edge.to.trim() : ''
    if (!ids.has(from)) problems.push(`edges[${index}].from 指向未知节点：${from || '(空)'}`)
    if (!ids.has(to)) problems.push(`edges[${index}].to 指向未知节点：${to || '(空)'}`)
    if (from.length > 0 && from === to) problems.push(`edges[${index}] 不能是自环：${from}`)
    const edgeKey = `${from}->${to}`
    if (seenEdges.has(edgeKey)) problems.push(`重复的边：${edgeKey}`)
    seenEdges.add(edgeKey)
    cleanEdges.push({ from, to, ...(typeof edge?.note === 'string' && edge.note.trim() !== '' ? { note: edge.note.trim() } : {}) })
  }
  return {
    problems,
    gaps,
    chain: problems.length === 0 ? { nodes: cleanNodes, edges: cleanEdges } : null,
  }
}

/** Deterministic Markdown rendering of a validated chain map. */
export function chainMarkdown(industry, chain, generatedAt) {
  const tierLabel = { upstream: '上游', midstream: '中游', downstream: '下游' }
  const lines = [`# ${industry} 产业链结构图`, '', `生成时间：${generatedAt}`, '', `> ${DISCLAIMER}`, '']
  for (const tier of CHAIN_TIERS) {
    const nodes = chain.nodes.filter(node => node.tier === tier)
    lines.push(`## ${tierLabel[tier]}（${tier}）`, '')
    if (nodes.length === 0) lines.push('_本层暂无节点_', '')
    for (const node of nodes) {
      lines.push(`### ${node.name}（${node.id}）${node.role !== undefined ? ` — ${node.role}` : ''}`)
      if (node.metrics.length === 0) lines.push('- 指标：待补')
      for (const metric of node.metrics) {
        const value = metric.value !== undefined ? `${metric.value}${metric.unit !== undefined ? ` ${metric.unit}` : ''}` : '待补'
        const source = metric.sourceRef !== undefined ? `，来源 ${metric.sourceRef}${metric.asOf !== undefined ? `（截至 ${metric.asOf}）` : ''}` : ''
        lines.push(`- ${metric.key}：${value}${source}`)
      }
      lines.push('')
    }
  }
  lines.push('## 边（投入 → 产出）', '')
  for (const edge of chain.edges) lines.push(`- ${edge.from} → ${edge.to}${edge.note !== undefined ? `（${edge.note}）` : ''}`)
  lines.push('')
  return `${lines.join('\n')}\n`
}

function xmlEscape(text) {
  return String(text).replace(/[<>&"']/g, ch => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[ch])
}

/** Deterministic three-column SVG rendering of the chain tiers. */
export function chainSvg(industry, chain) {
  const columnX = { upstream: 40, midstream: 340, downstream: 640 }
  const width = 960
  const height = 60 + Math.max(1, ...CHAIN_TIERS.map(tier => chain.nodes.filter(node => node.tier === tier).length)) * 70
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${xmlEscape(`${industry} 产业链图`)}">`]
  parts.push(`<text x="20" y="28" font-size="18">${xmlEscape(industry)} 产业链图 — ${DISCLAIMER}</text>`)
  const positions = new Map()
  for (const tier of CHAIN_TIERS) {
    chain.nodes.filter(node => node.tier === tier).forEach((node, index) => {
      const y = 60 + index * 70
      positions.set(node.id, { x: columnX[tier], y })
      parts.push(`<rect x="${columnX[tier]}" y="${y}" width="260" height="46" rx="6" fill="#eef2ff" stroke="#4f46e5"/>`)
      parts.push(`<text x="${columnX[tier] + 12}" y="${y + 29}" font-size="14">${xmlEscape(node.name)}</text>`)
    })
  }
  for (const edge of chain.edges) {
    const from = positions.get(edge.from)
    const to = positions.get(edge.to)
    if (from === undefined || to === undefined) continue
    parts.push(`<line x1="${from.x + 260}" y1="${from.y + 23}" x2="${to.x}" y2="${to.y + 23}" stroke="#94a3b8" marker-end="url(#arrow)"/>`)
  }
  parts.push('</svg>')
  return `${parts.join('\n')}\n`
}

const FIGURE_LINE = /\d[\d,.]*\s*(?:%|％|亿元|万元|万|亿|元|美元|吨|台|人|家|倍|个|项|股|年|月)?/

/** Extract bounded figure-candidate lines with their 1-based line numbers. */
export function scanFigures(text, limit = 40) {
  const figures = []
  const lines = text.split(/\r?\n/)
  for (const [index, line] of lines.entries()) {
    const trimmed = line.trim()
    if (trimmed.length === 0 || trimmed.length > 400) continue
    if (!FIGURE_LINE.test(trimmed)) continue
    figures.push({ line: index + 1, text: trimmed })
    if (figures.length >= limit) break
  }
  return figures
}

/** Markdown headings become the outline of a scanned file. */
export function scanOutline(text, limit = 30) {
  const headings = []
  for (const line of text.split(/\r?\n/)) {
    const match = /^(#{1,4})\s+(.+)$/.exec(line.trim())
    if (match !== null) headings.push({ level: match[1].length, text: match[2].trim() })
    if (headings.length >= limit) break
  }
  return headings
}

/** Validate company metrics: every value needs a source and asOf. */
export function validateMetrics(metrics) {
  const problems = []
  const clean = []
  for (const [index, metric] of (metrics ?? []).entries()) {
    const key = typeof metric?.key === 'string' ? metric.key.trim() : ''
    if (key.length === 0) {
      problems.push(`metrics[${index}].key 不能为空`)
      continue
    }
    const value = metric.value
    if (value === undefined || value === null || `${value}`.trim() === '') {
      problems.push(`metrics[${index}]（${key}）缺少数值`)
      continue
    }
    if (typeof metric.source !== 'string' || metric.source.trim() === '') {
      problems.push(`metrics[${index}]（${key}）缺少来源（禁止无来源数字）`)
      continue
    }
    if (!isIsoDate(metric.asOf)) {
      problems.push(`metrics[${index}]（${key}）的 asOf 不是 ISO 日期`)
      continue
    }
    clean.push({
      key,
      value: typeof value === 'number' ? value : String(value).trim(),
      ...(typeof metric.unit === 'string' && metric.unit.trim() !== '' ? { unit: metric.unit.trim() } : {}),
      asOf: metric.asOf,
      source: metric.source.trim(),
    })
  }
  return { problems, metrics: clean }
}

/** Validate the optional ticker against the accepted formats. */
export function validateTicker(ticker) {
  if (ticker === undefined) return null
  const value = String(ticker).trim()
  if (!/^(?:\d{6}|[A-Z]{1,5}(?:\.[A-Z]{1,3})?|\d{4,5}\.HK)$/.test(value)) return `ticker "${value}" 不是可识别格式（如 600519 / AAPL / 600519.SH / 0700.HK）`
  return null
}

/** Markdown card rendering with business / figures / risks sections. */
export function cardMarkdown(card) {
  const lines = [
    `# ${card.name} 公司速览卡`,
    '',
    `生成时间：${card.asOf}`,
    '',
    `> ${DISCLAIMER}`,
    '',
    '## 业务结构',
    '',
  ]
  if (card.outline.length === 0) lines.push('_材料中未发现标题结构：业务结构待补_')
  for (const outline of card.outline) {
    lines.push(`### 来源文件：${outline.file}`)
    for (const heading of outline.headings) lines.push(`${'#'.repeat(Math.min(6, heading.level + 3))} ${heading.text}`)
    lines.push('')
  }
  lines.push('## 财务要点', '')
  if (card.metrics.length === 0 && card.figureCandidates.length === 0) lines.push('_数据文件中未发现数字行：财务要点待补_')
  for (const metric of card.metrics) {
    lines.push(`- ${metric.key}：${metric.value}${metric.unit !== undefined ? ` ${metric.unit}` : ''}（截至 ${metric.asOf}，来源 ${metric.source}）`)
  }
  for (const figure of card.figureCandidates.slice(0, 20)) {
    lines.push(`- 候选数字行（${figure.file}:${figure.line}）：${figure.text}`)
  }
  lines.push('', '## 风险点', '')
  lines.push('_仅列材料明示的风险；未提供风险章节时保留待补。_')
  lines.push('', '## 缺口与待补', '')
  if (card.gaps.length === 0) lines.push('_无_')
  for (const gap of card.gaps) lines.push(`- ${gap}`)
  lines.push('', '## 来源', '')
  for (const source of card.sources) lines.push(`- ${source.ref}：${source.origin}（${source.sha256}）`)
  lines.push('')
  return `${lines.join('\n')}\n`
}

/** Evidence rows derived from loaded artifacts; ids are stable per report. */
export function buildEvidence({ chain, timeline, cards }) {
  const evidence = []
  if (chain !== null) {
    evidence.push({ id: 'E-chain', kind: 'chain', detail: `产业链图：节点 ${chain.nodes.length}、边 ${chain.edges.length}`, gaps: chain.gaps ?? [] })
  }
  for (const entry of timeline) {
    evidence.push({ id: `E-timeline-${entry.id}`, kind: 'timeline', detail: `${entry.date ?? '日期未知'} ${entry.title}（${entry.url ?? entry.origin ?? '本地条目'}）`, gaps: [] })
  }
  for (const card of cards) {
    evidence.push({ id: `E-company-${card.slug}`, kind: 'company', detail: `公司速览卡：${card.name}`, gaps: card.gaps ?? [] })
  }
  return evidence
}

/** Mechanical draft: fixed sections that only restate loaded evidence. */
export function autoDraft({ industry, chain, timeline, cards, evidence, sections }) {
  const wanted = new Set(sections ?? ['overview', 'chain', 'policy', 'companies', 'gaps', 'sources'])
  const draft = []
  const claims = []
  if (wanted.has('overview')) {
    draft.push({ heading: '概览', body: `本研究覆盖行业「${industry}」，登记证据 ${evidence.length} 条：产业链 ${chain !== null ? '有' : '无'}，时间线 ${timeline.length} 条，公司速览卡 ${cards.length} 张。` })
  }
  if (wanted.has('chain')) {
    const body = chain === null
      ? '尚未建立产业链结构图；请先调用 industry_map 落盘 chain.json。'
      : `产业链图节点 ${chain.nodes.length} 个、边 ${chain.edges.length} 条；缺口 ${chain.gaps.length} 项。`
    draft.push({ heading: '产业链结构', body })
    if (chain !== null) claims.push({ text: `产业链图共 ${chain.nodes.length} 个节点、${chain.edges.length} 条边。`, evidenceIds: ['E-chain'] })
  }
  if (wanted.has('policy')) {
    draft.push({ heading: '政策与动态', body: timeline.length === 0 ? '时间线暂无条目。' : `时间线共 ${timeline.length} 条，最新：${timeline[0].title}（${timeline[0].date ?? '日期未知'}）。` })
  }
  if (wanted.has('companies')) {
    draft.push({ heading: '公司速览', body: cards.length === 0 ? '尚未生成公司速览卡。' : cards.map(card => `${card.name}：见 companies/${card.slug}/card.md`).join('；') })
  }
  if (wanted.has('gaps')) {
    const gaps = [
      ...(chain?.gaps ?? []),
      ...cards.flatMap(card => card.gaps.map(gap => `${card.name}：${gap}`)),
      ...(chain === null ? ['产业链结构图未建立'] : []),
      ...(timeline.length === 0 ? ['时间线暂无可核查条目'] : []),
    ]
    draft.push({ heading: '缺口与待补', body: gaps.length === 0 ? '无显式缺口。' : gaps.map(gap => `- ${gap}`).join('\n') })
  }
  if (wanted.has('sources')) {
    draft.push({ heading: '来源回溯', body: evidence.map(item => `- ${item.id}：${item.detail}`).join('\n') })
  }
  return { sections: draft, claims }
}

/** Render the report Markdown with disclaimer, gap list and source appendix. */
export function reportMarkdown({ industry, generatedAt, engine, draft, evidence, gaps }) {
  const lines = [`# ${industry} 行业研究报告`, '', `生成时间：${generatedAt}`, `engine：${engine}`, '', `> ${DISCLAIMER}`, '']
  for (const section of draft.sections) lines.push(`## ${section.heading}`, '', section.body, '')
  lines.push('## 结论与声明', '')
  for (const claim of draft.claims) lines.push(`- ${claim.text}（证据：${claim.evidenceIds.join(', ')}；builtin-fallback 路径标记 unverified）`)
  lines.push('', '## 缺口与待补', '')
  lines.push(gaps.length === 0 ? '- 无显式缺口' : gaps.map(gap => `- ${gap}`).join('\n'))
  lines.push('', '## 来源回溯表', '')
  lines.push(evidence.length === 0 ? '- 无登记证据' : evidence.map(item => `| ${item.id} | ${item.kind} | ${item.detail} |`).join('\n'))
  lines.push('', `> ${DISCLAIMER}`, '')
  return `${lines.join('\n')}\n`
}
