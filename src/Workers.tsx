import { useState } from 'react'
import { Download } from 'lucide-react'
import type { Worker } from '../domain/model.ts'
import { downloadCSV, useRoute, useWorkspace } from './workspace'
import { AddButton, Badge, Button, Choice, PageTitle, Panel, SearchBox, Stats } from './ui'
import { Table } from './Lists'
import { Profile } from './Details'
import { Invite } from './Invitation'
export function Workers() {
  const { w } = useWorkspace()
  const { params } = useRoute()
  const [q, setQ] = useState(params.get('name') || '')
  const [city, setCity] = useState(params.get('city') || '')
  const [role, setRole] = useState(params.get('role') || '')
  const [level, setLevel] = useState('')
  const [invite, setInvite] = useState(params.has('invite'))
  const [profile, setProfile] = useState<Worker>()
  const rows = w.workers.filter(
    (p) =>
      (p.name + ' ' + p.bio).toLowerCase().includes(q.trim().toLowerCase()) &&
      (!city || city === p.city) &&
      (!role || p.role === role) &&
      (!level || p.level === level),
  )
  function avg(k: 'rating' | 'completion') {
    const rated = w.workers.filter((p) => (k === 'rating' ? p.rating > 0 : p.count > 0))
    return rated.reduce((s, p) => s + p[k], 0) / Math.max(1, rated.length)
  }
  const unique = (k: 'city' | 'role') => [...new Set(w.workers.map((p) => p[k]))]
  const premium = w.workers.filter((p) => p.level === '高级会员')
  function exportRows() {
    const headers = ['姓名', '简介', '城市', '角色', '等级', '评分', '完成率', '已完成任务']
    downloadCSV('零工库', [
      headers,
      ...rows.map((p) => [
        p.name,
        p.bio,
        p.city,
        p.role,
        p.level,
        p.rating || '—',
        p.count ? p.completion + '%' : '—',
        p.count,
      ]),
    ])
  }
  return (
    <>
      <PageTitle
        title="零工库"
        sub="本企业零工库 · 运营分派 + 历史邀约 · 一键邀约上岗"
        actions={<AddButton onClick={() => setInvite(true)}>邀请零工</AddButton>}
      />
      <div className="slim">
        <Stats
          items={[
            {
              label: '在库零工',
              value: w.workers.length,
              onClick: () => {
                setQ('')
                setCity('')
                setRole('')
                setLevel('')
              },
            },
            { label: '平均评分', value: avg('rating').toFixed(1) },
            { label: '平均完成率', value: avg('completion').toFixed(0) + ' %' },
            { label: '高级会员', value: premium.length, onClick: () => setLevel('高级会员') },
          ]}
        />
      </div>
      <Panel title="零工列表" className="list-panel">
        <div className="tools">
          <div className="filters">
            <SearchBox value={q} onChange={setQ} placeholder="搜索姓名/简介" />
            <Choice value={city} onChange={setCity} placeholder="全部城市" items={unique('city')} />
            <Choice value={role} onChange={setRole} placeholder="全部角色" items={unique('role')} />
            <Choice value={level} onChange={setLevel} placeholder="全部等级" items={['高级会员', '普通会员']} />
          </div>
          <Button size="sm" className="rect" onClick={exportRows} disabled={!rows.length}>
            <Download size={16} />
            {rows.length === w.workers.length ? '导出全部' : '导出筛选结果'}
          </Button>
        </div>
        <Table
          kind="worker-table"
          headers={['姓名/简介', '城市', '角色', '等级', '评分', '完成率']}
          rows={rows.map((p) => ({
            id: p.id,
            click: () => setProfile(p),
            cells: [
              <button className="profile-cell" onClick={() => setProfile(p)}>
                <span className="initial">{p.name[0]}</span>
                <span>
                  <strong>{p.name}</strong>
                  <small>{p.bio || '暂无简介'}</small>
                </span>
              </button>,
              p.city,
              p.role,
              <Badge color={p.level === '高级会员' ? 'gold' : ''}>{p.level}</Badge>,
              p.rating || '—',
              p.count ? p.completion + '%' : '—',
            ],
          }))}
        />
      </Panel>
      {invite && <Invite close={() => setInvite(false)} />}
      {profile && <Profile worker={profile} close={() => setProfile(undefined)} />}
    </>
  )
}
