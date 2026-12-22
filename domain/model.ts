import { z } from 'zod'

import { taskStates, projectStates, categories, priorities, modes, stations, pointTypes } from './constants.ts'
export * from './constants.ts'

export type TaskState = (typeof taskStates)[number]
export type ProjectState = (typeof projectStates)[number]
export type Risk = '低' | '中' | '高'
const name = z.string().trim().min(1, '请填写名称').max(100, '名称最多 100 个字符')
const short = z.string().trim().max(250)
const note = z.string().trim().max(5000, '描述最多 5000 个字符')
const ref = z.string().max(80)
const id = ref.min(1)
const date = z.string().date('日期格式有误').or(z.literal(''))
const amount = z
  .number()
  .finite()
  .min(0)
  .max(999999999)
  .refine((n) => Math.abs(Math.round(n * 100) - n * 100) < 0.0001, '金额最多保留两位小数')
const list = z.array(name).max(10, '最多选择 10 个技能标签')
const attachments = z
  .array(
    z.object({
      id,
      name: short,
      size: z
        .number()
        .int()
        .min(0)
        .max(50 * 1024 * 1024),
    }),
  )
  .max(20)
export type Attachment = z.infer<typeof attachments>[number]
const pointInput = z.object({
  name: short,
  type: z.enum(pointTypes),
  percent: z.number().int().min(0).max(100),
  date,
  deliverable: short,
  format: short,
  description: note,
})
export type Point = z.infer<typeof pointInput>
const templateInput = z.object({ name, category: z.enum(categories), points: z.array(pointInput).min(1).max(50) })
export type TemplateInput = z.infer<typeof templateInput>
export type Template = TemplateInput & { id: string; own: boolean }
const roleInput = z.object({
  name,
  avatar: z.number().int().min(0).max(7),
  image: ref.optional(),
  category: z.enum(categories),
  desc: short,
  skills: list,
})
export type RoleInput = z.infer<typeof roleInput>
export type Role = RoleInput & { id: string; own: boolean }
const projectInput = z.object({
  name,
  owner: name,
  province: name,
  city: name,
  desc: note,
  group: short,
  due: date,
  status: z.enum(projectStates),
  priority: z.enum(priorities),
})
export type ProjectInput = z.infer<typeof projectInput>
const milestoneInput = z.object({ name, date: z.string().date(), desc: short })
export type MilestoneInput = z.infer<typeof milestoneInput>
export type Milestone = MilestoneInput & { id: string; done: boolean }
export type Project = ProjectInput & { id: string; code: string; archived: boolean; milestones: Milestone[] }
const taskInput = z.object({
  name: z.string().trim().max(100, '任务名称最多 100 个字符'),
  mode: z.enum(modes).or(z.literal('')),
  budget: amount,
  priority: z.enum(priorities),
  projectId: ref,
  milestoneId: ref,
  group: short,
  desc: note,
  start: date,
  due: date,
  location: z.enum(stations).or(z.literal('')),
  city: short,
  files: attachments,
  roleId: ref,
  people: z.number().int().min(1).max(100),
  fee: amount,
  duration: z.number().int().min(1).max(365),
  skills: list,
  requirements: note,
  templateId: ref,
  points: z.array(pointInput).max(50),
})
export type TaskInput = z.infer<typeof taskInput>
export type LogEntry = {
  at: string
  text: string
  files?: Attachment[]
  actor?: string
  actorId?: string
  kind?: string
}
export type Task = TaskInput & {
  id: string
  code: string
  creator: string
  archived: boolean
  state: TaskState
  applicants: string[]
  assigned: string[]
  done: number
  logs: LogEntry[]
  punches: LogEntry[]
  risk: Risk
  created: string
}
export const workerInput = z.object({ name, bio: short, city: name, role: name, samples: attachments.optional() })
export type WorkerInput = z.infer<typeof workerInput>
export type Worker = WorkerInput & {
  id: string
  level: '高级会员' | '普通会员'
  rating: number
  completion: number
  count: number
  avatar: number
  works: string[]
  joinedOn?: string
  invited: boolean
}
export type Notice = {
  id: string
  title: string
  text: string
  url: string
  read: boolean
  at: string
  kind: '待' | '审' | '新' | '付'
}
export type Transaction = { id: string; name: string; taskId: string; amount: number; at: string; person: string }
export type Credit = { id: string; amount: number; at: string; person: string }
export type Dispute = { id: string; taskId: string; reason: string; at: string; result: string }
export type Member = { id: string; name: string; group: string; role: string }
export type UserRole = '企业管理员' | '项目负责人' | '财务专员' | '零工'
export type Viewer = {
  id: string
  name: string
  role: UserRole
  company: string
  mode: 'trial' | 'demo'
  username?: string
}
export type Account = {
  id: string
  role: UserRole
  name: string
  username: string
  disabled: boolean
  lastLogin: string | null
}
export type Invitation = {
  id: string
  label: string
  expires: number
  scope: string
  memberId: string
  taskId: string
  createdBy: string
}
export type InvitePreview = {
  company: string
  member?: Pick<Member, 'name' | 'role'>
  roles: string[]
  task?: Pick<Task, 'name' | 'id' | 'start' | 'due' | 'desc' | 'requirements' | 'fee' | 'city' | 'location'> & {
    role: string
  }
}
export type AuditEntry = { id: number; at: string; actor: string; action: string; target: string }
export type Setting = { id: string; type: 'agent' | 'model' | 'api'; name: string; desc: string; enabled: boolean }
export type Invoice = { id: string; title: string; txId: string; at: string; state: '草稿' | '已登记' }
export type Conversation = {
  id: string
  name: string
  messages: { question: string; answer: string; links: { url: string; label: string }[] }[]
}
export type Workspace = {
  projects: Project[]
  roles: Role[]
  tasks: Task[]
  workers: Worker[]
  templates: Template[]
  groups: string[]
  skills: string[]
  notices: Notice[]
  payments: Transaction[]
  credits?: Credit[]
  balance: number
  disputes: Dispute[]
  members: Member[]
  settings: Setting[]
  invoices: Invoice[]
  chats: Conversation[]
  dashboard: 'classic' | 'trend'
}
export const commandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('project.save'), id: ref.optional(), data: projectInput }),
  z.object({ type: z.literal('milestone.save'), projectId: id, id: ref.optional(), data: milestoneInput }),
  z.object({ type: z.literal('milestone.toggle'), projectId: id, id }),
  z.object({ type: z.literal('archive'), entity: z.enum(['project', 'task']), id, archived: z.boolean() }),
  z.object({ type: z.literal('task.save'), id: ref.optional(), data: taskInput, draft: z.boolean() }),
  z.object({ type: z.literal('task.assign'), id, workerId: id }),
  z.object({
    type: z.literal('task.action'),
    id,
    action: z.enum(['point', 'submit', 'approve', 'return', 'pay', 'log', 'punch']),
    text: note,
    files: attachments.optional(),
  }),
  z.object({ type: z.literal('role.save'), id: ref.optional(), data: roleInput }),
  z.object({ type: z.literal('role.remove'), id }),
  z.object({ type: z.literal('template.save'), id: ref.optional(), data: templateInput }),
  z.object({ type: z.literal('worker.join'), code: name, data: workerInput, taskId: id.optional() }),
  z.object({ type: z.literal('task.apply'), code: name, workerId: id, taskId: id }),
  z.object({ type: z.literal('worker.profile'), data: workerInput.omit({ name: true }) }),
  z.object({ type: z.literal('notice.read'), id: ref.optional() }),
  z.object({ type: z.literal('dashboard'), value: z.enum(['classic', 'trend']) }),
  z.object({ type: z.literal('chat'), id: ref.optional(), text: note.min(1) }),
  z.object({ type: z.literal('term'), entity: z.enum(['groups', 'skills']), name, remove: z.boolean() }),
  z.object({ type: z.literal('member.save'), id: ref.optional(), name, role: name, group: name }),
  z.object({
    type: z.literal('setting.save'),
    id: ref.optional(),
    kind: z.enum(['agent', 'model', 'api']),
    name,
    desc: note,
    enabled: z.boolean(),
  }),
  z.object({ type: z.literal('invoice.save'), id: ref.optional(), txId: id, title: name, register: z.boolean() }),
  z.object({ type: z.literal('fund.credit'), amount }),
  z.object({ type: z.literal('dispute.create'), taskId: id, reason: note.min(1) }),
  z.object({ type: z.literal('dispute.resolve'), id, result: note.min(1) }),
])
export type Command = z.infer<typeof commandSchema>
export type Snapshot = {
  revision: number
  preferencesRevision?: number
  data: Workspace
  id?: string
  viewer: Viewer
}
