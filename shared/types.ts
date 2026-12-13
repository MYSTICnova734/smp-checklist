export type Profile = {
  id: string
  username: string
  display_name: string
  role: 'club_head' | 'domain_head'
  domain_id: string | null
}
export type Domain = { id: string; name: string }
export type TaskFields = { title: string; description: string; deadline: string; notes: string }
export type Task = TaskFields & {
  id: string
  domain_id: string
  updated_at: string
  is_completed: boolean
  completed_by_name: string | null
}
export type Workspace = { profile: Profile; domains: Domain[]; tasks: Task[] }
export type SourceTask = Pick<Task, 'id' | 'title' | 'description' | 'notes'>
export type Source = Array<Domain & { tasks: SourceTask[] }>
export type Section = { heading: string; text: string }
export type Chapter = Domain & { tasks: Array<{ id: string; title: string; sections: Section[] }> }
export type Guide = { chapters: Chapter[]; mode: 'ai' | 'direct'; reason?: string }
