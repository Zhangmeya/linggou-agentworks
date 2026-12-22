import { useState } from 'react'
import { Plus } from 'lucide-react'
import { categories } from '../domain/constants.ts'
import type { Role, RoleInput } from '../domain/model.ts'
import { useWorkspace, upload } from './workspace'
import {
  AddButton,
  Avatar,
  Badge,
  Choice,
  Confirm,
  Field,
  Modal,
  PageTitle,
  Panel,
  RoleAvatar,
  SearchBox,
  Skills,
  Tabs,
} from './ui'
import { Table } from './Lists'

export function RoleForm({
  role,
  close,
  saved,
}: {
  role?: Role
  close: () => void
  saved?: (id: string, data: RoleInput) => void
}) {
  const { w, commit, toast } = useWorkspace()
  const [form, setForm] = useState<RoleInput>(
    role || { name: '', avatar: 0, image: '', category: '设计', desc: '', skills: [] },
  )
  const [sending, setSending] = useState(false)
  function patch(item: Partial<RoleInput>) {
    setForm((prev) => ({ ...prev, ...item }))
  }
  async function save() {
    if (sending) return toast('头像还在上传', true)
    if (!form.name.trim()) return toast('请填写角色名称', true)
    const id = await commit({ type: 'role.save', id: role?.id, data: form }, '角色已保存')
    if (id) {
      saved?.(id, form)
      close()
    }
  }
  async function avatar(file?: File) {
    if (!file) return
    if (!/\.(png|jpe?g|webp)$/i.test(file.name) || file.size > 2 * 1024 * 1024)
      return toast('请选择 2 MB 以内的 PNG、JPG 或 WebP 图片', true)
    setSending(true)
    try {
      const f = await upload(file)
      patch({ image: f.id })
    } catch (e) {
      toast((e as Error).message, true)
    } finally {
      setSending(false)
    }
  }
  return (
    <Modal
      title={role ? '编辑角色' : '新增角色'}
      close={close}
      save={save}
      record={w.roles.find((r) => r.id === role?.id)}
    >
      <Field label="角色名称" required>
        <input
          required
          maxLength={100}
          value={form.name}
          placeholder="如：摄影师、文案策划"
          onChange={(e) => patch({ name: e.target.value })}
        />
      </Field>
      <div className="field">
        <span className="label">
          角色头像<i> *</i>
        </span>
        <div className="avatar-choices">
          <label className="add-avatar" title="上传头像">
            {form.image ? <Avatar image={form.image} /> : <Plus size={17} />}
            <input
              type="file"
              aria-label="上传头像"
              accept="image/png,image/jpeg,image/webp"
              disabled={sending}
              onChange={(e) => void avatar(e.target.files?.[0])}
            />
          </label>
          {Array.from({ length: 8 }, (_, i) => (
            <button
              type="button"
              key={i}
              aria-label={'头像 ' + (i + 1)}
              aria-pressed={i === form.avatar && !form.image}
              onClick={() => patch({ avatar: i, image: '' })}
            >
              <Avatar index={i} size={38} />
            </button>
          ))}
        </div>
      </div>
      <Field label="角色分类" required>
        <Choice
          value={form.category}
          onChange={(v) => patch({ category: v as Role['category'] })}
          items={categories}
        />
      </Field>
      <Field label="角色描述">
        <input
          maxLength={250}
          placeholder="描述该角色的主要职责和工作内容"
          value={form.desc}
          onChange={(e) => patch({ desc: e.target.value })}
        />
      </Field>
      <div className="field">
        <span className="label">技能标签</span>
        <Skills value={form.skills} onChange={(skills) => patch({ skills })} items={w.skills} />
      </div>
    </Modal>
  )
}
export function Roles() {
  const { w, commit } = useWorkspace()
  const [tab, setTab] = useState('全部角色')
  const [q, setQ] = useState('')
  const [edit, setEdit] = useState<Role | 'new'>()
  const [remove, setRemove] = useState<Role>()
  const items = w.roles.filter(
    (r) =>
      (tab === '全部角色' || r.own === (tab === '我的角色')) &&
      r.name.toLowerCase().includes(q.trim().toLowerCase()),
  )
  return (
    <>
      <PageTitle
        title="任务角色"
        sub="配置企业可用的任务角色，发布任务时将从这里选择"
        actions={<AddButton onClick={() => setEdit('new')}>新增角色</AddButton>}
      />
      <Panel className="list-panel" title="任务角色列表">
        <div className="tools">
          <Tabs tabs={['全部角色', '平台角色', '我的角色']} value={tab} onChange={setTab} />
          <SearchBox value={q} onChange={setQ} placeholder="搜索角色名称" />
        </div>
        <Table
          kind="role-table"
          headers={['角色头像', '角色名称', '角色描述', '角色分类', '技能标签', '操作']}
          rows={items.map((role) => ({
            id: role.id,
            cells: [
              <RoleAvatar role={role} />,
              role.name,
              role.desc || '—',
              role.category,
              <div className="tag-list">
                {role.skills.map((s) => (
                  <Badge key={s} color="green">
                    {s}
                  </Badge>
                ))}
              </div>,
              <div className="row-actions">
                <button className="link" onClick={() => setEdit(role)}>
                  编辑
                </button>
                <button className="link danger" onClick={() => setRemove(role)}>
                  删除
                </button>
              </div>,
            ],
          }))}
        />
      </Panel>
      {edit && (
        <RoleForm
          role={edit === 'new' ? undefined : edit}
          close={() => setEdit(undefined)}
          saved={() => {
            setTab('全部角色')
            setQ('')
          }}
        />
      )}
      {remove && (
        <Confirm
          title="删除角色"
          close={() => setRemove(undefined)}
          danger
          submit="确认删除"
          confirm={async () => {
            if ((await commit({ type: 'role.remove', id: remove.id }, '角色已删除')) !== null) setRemove(undefined)
          }}
        >
          确定从角色列表删除「{remove.name}」吗？已被任务引用的角色将保留。
        </Confirm>
      )}
    </>
  )
}
