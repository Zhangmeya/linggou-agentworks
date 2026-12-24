import { useState, useEffect, useCallback } from 'react'
import { TrialInvite } from './Accounts'
import { offlineInfo, request } from './client'
import { go } from './workspace'
import type { Member, Setting } from '../domain/model.ts'
import { useWorkspace } from './workspace'
import { AddButton, Badge, Button, Choice, Confirm, Field, Group, Modal, PageTitle, Panel, SearchBox } from './ui'
import { Table } from './Lists'

export function Terms({ entity }: { entity: 'skills' | 'groups' }) {
  const { w, commit } = useWorkspace()
  const skills = entity === 'skills'
  const label = skills ? '技能标签' : '用户分组'
  const [q, setQ] = useState('')
  const [add, setAdd] = useState(false)
  const [name, setName] = useState('')
  const [remove, setRemove] = useState('')
  const items = w[entity].filter((v) => v.toLowerCase().includes(q.toLowerCase().trim()))
  async function save() {
    const id = await commit(
      { type: 'term', entity, name: remove || name, remove: !!remove },
      remove ? '已删除' : '已添加' + label,
    )
    if (id !== null) {
      setName('')
      setRemove('')
      setQ('')
      setAdd(false)
    }
  }
  return (
    <>
      <PageTitle
        title={label}
        sub={skills ? '维护角色和任务可选用的技能。' : '管理成员、项目和任务使用的用户组。'}
        actions={<AddButton onClick={() => setAdd(true)}>新增{label}</AddButton>}
      />
      <Panel title={label + '列表'} className="list-panel">
        <div className="tools">
          <SearchBox value={q} onChange={setQ} placeholder={'搜索' + label} />
        </div>
        <Table
          headers={
            skills
              ? ['标签名称', '关联角色', '关联任务数', '操作']
              : ['用户组名称', '成员数', '项目数', '任务数', '操作']
          }
          rows={items.map((n) => {
            const roles = w.roles.filter((r) => r.skills.includes(n))
            const cells = skills
              ? [
                  <Badge color="green">{n}</Badge>,
                  roles.map((r) => r.name).join('、') || '—',
                  w.tasks.filter((t) => t.skills.includes(n)).length,
                ]
              : [
                  <Group value={n} />,
                  w.members.filter((m) => m.group === n).length,
                  w.projects.filter((p) => p.group === n).length,
                  w.tasks.filter((t) => t.group === n).length,
                ]
            return {
              id: n,
              cells: [
                ...cells,
                <button className="link danger" onClick={() => setRemove(n)}>
                  删除
                </button>,
              ],
            }
          })}
        />
      </Panel>
      {add && (
        <Modal title={'新增' + label} width={450} close={() => setAdd(false)} save={save}>
          <Field label={label + '名称'} required>
            <input
              required
              value={name}
              maxLength={32}
              onChange={(e) => setName(e.target.value)}
              placeholder={'请输入' + label + '名称'}
            />
          </Field>
        </Modal>
      )}
      {remove && (
        <Confirm title={'删除' + label} close={() => setRemove('')} confirm={save} danger submit="确认删除">
          确认删除「{remove}」？已被引用的{label}将保留。
        </Confirm>
      )}
    </>
  )
}
export function Members() {
  const { w, commit, viewer } = useWorkspace()
  const trial = viewer.mode === 'trial'
  const [editor, setEditor] = useState<Member>()
  const [invite, setInvite] = useState<Member>()
  const [activated, setActivated] = useState<Set<string>>()
  const refresh = useCallback(async () => {
    if (!trial) return
    try {
      const res = await request<{ accounts: Array<{ id: string }> }>('accounts')
      setActivated(new Set(res.accounts.map((a) => a.id)))
    } catch {
      setActivated(undefined)
    }
  }, [trial])
  useEffect(() => {
    void refresh()
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [refresh, w.members.length])
  const [q, setQ] = useState('')
  const [group, setGroup] = useState('')
  const members = w.members.filter((m) => m.name.includes(q.trim()) && (!group || m.group === group))
  const fixed = editor?.id === 'user0' || editor?.id === viewer.id
  async function save() {
    if (!editor) return
    const id = await commit({ type: 'member.save', ...editor }, '成员资料已保存')
    if (id) {
      if (!editor.id) {
        setQ('')
        setGroup('')
      }
      setEditor(undefined)
    }
  }
  return (
    <>
      <PageTitle
        title="成员与权限"
        sub={
          trial
            ? offlineInfo()
              ? '邀请仅限本机使用。可在这台电脑的另一浏览器或隐私窗口打开邀请，体验不同角色。'
              : '添加成员并选择角色，生成一次性邀请后，将链接单独发给本人。'
            : '维护项目负责人和用户组。角色仅作工作分工记录，本机版未启用账号授权。'
        }
        actions={
          <>
            {trial && <Button onClick={() => go('/accounts')}>账号管理</Button>}
            <AddButton
              onClick={() => setEditor({ id: '', name: '', role: '项目负责人', group: w.groups[0] || '' })}
            >
              新增成员
            </AddButton>
          </>
        }
      />
      <Panel title="成员列表" className="list-panel">
        <div className="tools">
          <div className="filters">
            <SearchBox value={q} onChange={setQ} placeholder="搜索成员姓名" />
            <Choice items={w.groups} value={group} onChange={setGroup} placeholder="全部用户组" />
          </div>
        </div>
        <Table
          headers={['姓名', '角色', '所属用户组', '负责项目数', '操作']}
          rows={members.map((m) => ({
            id: m.id,
            cells: [
              <div className="profile-cell">
                <span className="initial">{m.name[0]}</span>
                {m.name}
              </div>,
              m.role,
              <Group value={m.group} />,
              w.projects.filter((p) => p.owner === m.name).length,
              <div className="row-actions">
                {activated && !activated.has(m.id) && (
                  <button className="link" onClick={() => setInvite(m)}>
                    生成邀请
                  </button>
                )}
                <button className="link" onClick={() => setEditor(m)}>
                  编辑
                </button>
              </div>,
            ],
          }))}
        />
      </Panel>
      {invite && (
        <TrialInvite
          member={invite}
          close={() => {
            setInvite(undefined)
            void refresh()
          }}
        />
      )}
      {editor && (
        <Modal
          title={editor.id ? '编辑成员' : '新增成员'}
          record={w.members.find((m) => m.id === editor.id)}
          width={500}
          close={() => setEditor(undefined)}
          save={save}
        >
          <Field label="姓名" required>
            <input
              required
              maxLength={50}
              value={editor.name}
              disabled={fixed}
              onChange={(e) => setEditor({ ...editor, name: e.target.value })}
            />
          </Field>
          <Field label="分工角色">
            <Choice
              value={editor.role}
              disabled={fixed}
              onChange={(role) => setEditor({ ...editor, role })}
              items={['企业管理员', '项目负责人', '财务专员', ...(trial ? [] : ['普通成员'])]}
            />
          </Field>
          <Field label="所属用户组">
            <Choice
              required
              value={editor.group}
              onChange={(group) => setEditor({ ...editor, group })}
              items={w.groups}
            />
          </Field>
        </Modal>
      )}
    </>
  )
}
const settings = {
  agent: ['智能体管理', '智能体', '交付助手可查询工作区数据。新增条目仅保存用途说明，不会调用外部智能体。'],
  model: ['模型配置', '模型', '当前对话使用本地规则。其他模型仅登记名称与用途，未接入模型服务。'],
  api: ['API接入', '接口', '工作区接口按登录权限提供数据。其他接口只保存配置说明，不发起网络请求。'],
}
export function Settings({ kind }: { kind: Setting['type'] }) {
  const { w, commit } = useWorkspace()
  const [title, label, sub] = settings[kind]
  const [editor, setEditor] = useState<Setting>()
  const [q, setQ] = useState('')
  const builtin = (i: Setting) => ['s0', 's1', 's2'].includes(i.id)
  const items = w.settings.filter((s) => s.type === kind && s.name.toLowerCase().includes(q.toLowerCase().trim()))
  async function save(s: Setting) {
    const id = await commit(
      { type: 'setting.save', kind, name: s.name, desc: s.desc, id: s.id, enabled: s.enabled },
      '配置已保存',
    )
    if (id) setEditor(undefined)
  }
  return (
    <>
      <PageTitle
        title={title}
        sub={sub}
        actions={
          <AddButton onClick={() => setEditor({ id: '', type: kind, name: '', desc: '', enabled: false })}>
            登记{label}
          </AddButton>
        }
      />
      <Panel title={label + '列表'} className="list-panel">
        <div className="tools">
          <SearchBox value={q} onChange={setQ} placeholder={'搜索' + label + '名称'} />
        </div>
        <Table
          headers={[label + '名称', '说明', '状态', '操作']}
          rows={items.map((s) => ({
            id: s.id,
            cells: [
              s.name,
              s.desc || '—',
              <Badge color={s.enabled ? 'green' : ''}>
                {builtin(s) ? (s.enabled ? '已启用' : '已停用') : '已登记'}
              </Badge>,
              <div className="row-actions">
                {s.id === 's2' ? (
                  <a href="/api/health" className="link" target="_blank" rel="noreferrer">
                    查看服务状态
                  </a>
                ) : builtin(s) ? (
                  <Button size="xs" onClick={() => void save({ ...s, enabled: !s.enabled })}>
                    {s.enabled ? '停用' : '启用'}
                  </Button>
                ) : (
                  <button className="link" onClick={() => setEditor(s)}>
                    编辑
                  </button>
                )}
              </div>,
            ],
          }))}
        />
      </Panel>
      {editor && (
        <Modal
          title={(editor.id ? '编辑' : '登记') + label}
          record={w.settings.find((s) => s.id === editor.id)}
          close={() => setEditor(undefined)}
          save={() => void save(editor)}
          width={500}
        >
          <Field label={label + '名称'} required>
            <input
              required
              maxLength={100}
              value={editor.name}
              onChange={(e) => setEditor({ ...editor, name: e.target.value })}
            />
          </Field>
          <Field label="用途说明">
            <textarea
              value={editor.desc}
              maxLength={1000}
              placeholder="请填写用途，不要输入密钥、令牌或密码"
              onChange={(e) => setEditor({ ...editor, desc: e.target.value })}
            />
          </Field>
        </Modal>
      )}
    </>
  )
}
