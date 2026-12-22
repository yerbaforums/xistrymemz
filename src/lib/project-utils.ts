export interface ProjectGoal {
  id: string
  text: string
  description?: string
  order: number
  status: 'active' | 'completed' | 'cancelled'
}

export interface ProjectMilestone {
  id: string
  title: string
  description?: string
  dueDate?: string | null
  order: number
  completed: boolean
  priority?: 'low' | 'medium' | 'high' | 'critical'
}

export type ResourceType = 'LINK' | 'DOC' | 'CHECKLIST' | 'REFERENCE' | 'FILE'

export interface ProjectResource {
  id: string
  title: string
  url?: string
  type: ResourceType
  description?: string
  order: number
  completed: boolean
  fileUrl?: string | null
  mimeType?: string | null
}

export interface ProjectContribution {
  id: string
  amount: number
  message: string | null
  projectId: string
  userId: string
  user: { id: string; name: string | null; email: string }
  createdAt: string
}

export interface ProjectJoiner {
  id: string
  projectId: string
  userId: string
  role: string
  message?: string | null
  joinedAt: string
  user: { id: string; name: string | null; email: string; skills?: string | null; interests?: string | null }
}

export interface ProjectJoinerFull extends ProjectJoiner {
  user: ProjectJoiner['user'] & {
    bio?: string | null
    userClass?: string | null
  }
}

let _idCounter = 0
function uid(): string {
  return `p_${Date.now()}_${++_idCounter}_${Math.random().toString(36).slice(2, 6)}`
}

function parseOldFormat(text: string): { id: string; text: string; order: number; status: 'active' }[] {
  return text
    .split('\n')
    .map(line => line.trim().replace(/^[-•]\s*/, ''))
    .filter(Boolean)
    .map((text, i) => ({ id: uid(), text, order: i, status: 'active' as const }))
}

const GOAL_STATUSES: ProjectGoal['status'][] = ['active', 'completed', 'cancelled']

/** Normalize any stored goal entry (string, partial object, legacy line) to a full ProjectGoal. */
export function normalizeGoal(entry: unknown, index: number): ProjectGoal | null {
  if (typeof entry === 'string') {
    const text = entry.trim().replace(/^[-•]\s*/, '')
    return text ? { id: uid(), text, order: index, status: 'active' } : null
  }
  if (entry && typeof entry === 'object') {
    const g = entry as Partial<ProjectGoal> & { title?: string }
    const text = (g.text || g.title || '').trim().replace(/^[-•]\s*/, '')
    if (!text) return null
    return {
      id: typeof g.id === 'string' && g.id ? g.id : uid(),
      text,
      description: g.description,
      order: typeof g.order === 'number' ? g.order : index,
      status: GOAL_STATUSES.includes(g.status as ProjectGoal['status']) ? (g.status as ProjectGoal['status']) : 'active',
    }
  }
  return null
}

export function parseGoals(raw: string | null | undefined): ProjectGoal[] {
  if (!raw) return []
  const trimmed = raw.trim()
  if (!trimmed) return []
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed)
      if (Array.isArray(parsed)) {
        return parsed
          .map((entry, i) => normalizeGoal(entry, i))
          .filter((g): g is ProjectGoal => g !== null)
      }
    } catch {}
  }
  return parseOldFormat(trimmed)
}

export function parseMilestones(raw: string | null | undefined, milepostStatus?: string | null): ProjectMilestone[] {
  if (!raw) return []
  const trimmed = raw.trim()
  if (!trimmed) return []
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed)
      if (Array.isArray(parsed)) {
        const statusMapEarly: Record<string, boolean> = {}
        if (milepostStatus) {
          try {
            const st = JSON.parse(milepostStatus)
            if (Array.isArray(st)) st.forEach((s: { id?: string; completed?: boolean }) => { if (s.id) statusMapEarly[s.id] = s.completed ?? false })
          } catch {}
        }
        return parsed
          .map((entry, i): ProjectMilestone | null => {
            if (typeof entry === 'string') {
              const title = entry.trim()
              return title ? { id: uid(), title, order: i, completed: false } : null
            }
            if (entry && typeof entry === 'object') {
              const m = entry as Partial<ProjectMilestone> & { text?: string }
              const title = (m.title || m.text || '').trim()
              if (!title) return null
              const id = typeof m.id === 'string' && m.id ? m.id : uid()
              return {
                id,
                title,
                description: m.description,
                dueDate: m.dueDate ?? null,
                order: typeof m.order === 'number' ? m.order : i,
                completed: typeof m.completed === 'boolean' ? m.completed : (statusMapEarly[id] ?? false),
                priority: m.priority,
              }
            }
            return null
          })
          .filter((m): m is ProjectMilestone => m !== null)
      }
    } catch {}
  }
  const statusMap: Record<string, boolean> = {}
  if (milepostStatus) {
    try {
      const st = JSON.parse(milepostStatus)
      if (Array.isArray(st)) {
        st.forEach((s: { id?: string; completed?: boolean }) => {
          if (s.id) statusMap[s.id] = s.completed ?? false
        })
      }
    } catch {}
  }
  return trimmed.split('\n').map(line => line.trim()).filter(Boolean).map((title, i) => {
    const id = uid()
    return { id, title, order: i, completed: statusMap[id] ?? false }
  })
}

export function parseResources(raw: string | null | undefined): ProjectResource[] {
  if (!raw) return []
  const trimmed = raw.trim()
  if (!trimmed) return []
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed)
      if (Array.isArray(parsed)) return parsed as ProjectResource[]
    } catch {}
  }
  return []
}

export function stringifyGoals(goals: ProjectGoal[]): string {
  return JSON.stringify(goals)
}

export function stringifyMilestones(milestones: ProjectMilestone[]): string {
  return JSON.stringify(milestones)
}

export function stringifyResources(resources: ProjectResource[]): string {
  return JSON.stringify(resources)
}
