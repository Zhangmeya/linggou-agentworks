import { useState } from 'react'
import { Download } from 'lucide-react'
import { TaskModal } from './Details'
import type { Dispute, Invoice } from '../domain/model.ts'
import {
  activeTasks,
  metrics,
  money,
  paid,
  pendingPayments,
  settlement,
  stamp,
  waiting,
} from '../domain/helpers.ts'
import { downloadCSV, go, useWorkspace } from './workspace'
import {
  AddButton,
  Badge,
  Button,
  Choice,
  Empty,
  Field,
  Modal,
  PageTitle,
  Panel,
  SearchBox,
  Stats,
  Tabs,
} from './ui'
import { Table } from './Lists'
import { CreditButton, NoticeRow } from './Dashboard'

export function Notices() {
  const { w, commit } = useWorkspace()
  const [tab, setTab] = useState('全部')
  const list = w.notices.filter((n) => tab === '全部' || !n.read)
  return (
    <>
      <PageTitle
        title="待办与通知"
        back="/"
        actions={
          <Button
            disabled={!w.notices.some((n) => !n.read)}
            onClick={() => void commit({ type: 'notice.read' }, '全部已读')}
          >
            全部已读
          </Button>
        }
      />
      <Panel className="notice-panel">
        <Tabs tabs={['全部', '未读']} value={tab} onChange={setTab} />
        {list.map((n) => (
          <NoticeRow key={n.id} item={n} showRead />
        ))}
        {!list.length && <Empty>没有未读通知</Empty>}
      </Panel>
    </>
  )
}
export function Disputes() {
  const { w, commit } = useWorkspace()
  const [tab, setTab] = useState('全部')
  const [selected, setSelected] = useState<Dispute | 'new'>()
  const [tid, setTid] = useState('')
  const [desc, setDesc] = useState('')
  const list = w.disputes.filter((d) => tab === '全部' || (tab === '已解决') === !!d.result)
  const task = (id: string) => w.tasks.find((t) => t.id === id)
  const create = selected === 'new'
  const close = () => {
    setSelected(undefined)
    setDesc('')
    setTid('')
  }
  async function save() {
    if (!selected) return
    const id = await commit(
      create
        ? { type: 'dispute.create', taskId: tid, reason: desc }
        : { type: 'dispute.resolve', id: selected.id, result: desc },
      create ? '已发起争议' : '处理结果已登记',
    )
    if (id) {
      setTab('全部')
      close()
    }
  }
  return (
    <>
      <PageTitle
        title="争议管理"
        sub="记录交付分歧和处理结果，争议解决前暂停该任务的验收通过与结算。"
        actions={<AddButton onClick={() => setSelected('new')}>发起争议</AddButton>}
      />
      <Panel title="争议列表" className="list-panel">
        <div className="tools">
          <Tabs value={tab} onChange={setTab} tabs={['全部', '待处理', '已解决']} />
        </div>
        <Table
          headers={['关联任务', '争议说明', '发起时间', '状态', '处理结果', '操作']}
          rows={list.map((d) => ({
            id: d.id,
            cells: [
              <a href={'#/tasks/' + d.taskId}>{task(d.taskId)?.name}</a>,
              d.reason,
              stamp(d.at),
              <Badge color={d.result ? 'green' : 'orange'}>{d.result ? '已解决' : '待处理'}</Badge>,
              d.result || '—',
              <div className="row-actions">
                {!d.result && (
                  <button className="link" onClick={() => setSelected(d)}>
                    处理
                  </button>
                )}
                <a href={'#/tasks/' + d.taskId} className="link">
                  查看任务
                </a>
              </div>,
            ],
          }))}
        />
      </Panel>
      {selected && (
        <Modal
          title={create ? '发起争议' : '处理争议'}
          close={close}
          save={save}
          submit={create ? '发起争议' : '确认解决'}
        >
          {create ? (
            <Field label="关联任务" required>
              <Choice
                value={tid}
                onChange={setTid}
                required
                placeholder="请选择任务"
                options={activeTasks(w)
                  .filter((t) => !w.disputes.some((d) => d.taskId === t.id && !d.result))
                  .map((t) => [t.id, t.name])}
              />
            </Field>
          ) : (
            <>
              <h3>{task(selected.taskId)?.name}</h3>
              <p className="explain">{selected.reason}</p>
            </>
          )}
          <Field label={create ? '争议说明' : '处理结果'} required>
            <textarea
              required
              maxLength={5000}
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
              placeholder={create ? '说明交付争议及期望的处理方式' : '请记录双方已确认的处理结果'}
            />
          </Field>
        </Modal>
      )}
    </>
  )
}
export function Finance() {
  const { w, viewer } = useWorkspace()
  const [payId, setPayId] = useState('')
  const paymentTask = w.tasks.find((t) => t.id === payId && t.state === '待付款')
  const limited = viewer.role === '财务专员'
  const [q, setQ] = useState('')
  const [tab, setTab] = useState('资金流水')
  const pending = tab === '待结算'
  const credit = tab === '充值记录'
  const rows = credit
    ? (w.credits || []).map((c) => ({ ...c, name: '模拟充值', taskId: '' }))
    : pending
      ? pendingPayments(w).map((t) => ({
          id: t.id,
          taskId: t.id,
          name: t.name + (t.archived ? '（已归档）' : ''),
          at: t.logs.find((l) => l.text.startsWith('验收通过'))?.at || t.logs[0]?.at || t.created,
          amount: settlement(t),
          person: t.assigned.map((id) => w.workers.find((p) => p.id === id)?.name).join('、'),
        }))
      : w.payments
  const items = rows.filter((i) => (i.name + ' ' + i.person).toLowerCase().includes(q.trim().toLowerCase()))
  function exportList() {
    downloadCSV(tab, [
      [credit ? '摘要' : '任务名称', credit ? '操作人' : '收款人', '金额（元）', '时间', '状态', '类型'],
      ...items.map((t) => [
        t.name,
        t.person,
        t.amount,
        new Date(t.at).toLocaleString('zh-CN'),
        pending ? '待结算' : '已完成',
        '模拟',
      ]),
    ])
  }
  return (
    <>
      <PageTitle
        title="财务中心"
        sub="资金概览与任务结算。模拟账目，不产生真实交易。"
        actions={
          <>
            <Button onClick={() => go('/invoices')}>发票管理</Button>
            <CreditButton
              onSaved={() => {
                setQ('')
                setTab('充值记录')
              }}
            />
          </>
        }
      />
      <Stats
        items={[
          { label: '可用余额', value: money(w.balance, 2) },
          { label: '托管资金', value: money(metrics(w).escrow, 2) },
          { label: '待结算', value: money(waiting(w), 2), onClick: () => setTab('待结算') },
          { label: '累计支出', value: money(paid(w), 2), onClick: () => setTab('资金流水') },
        ]}
      />
      <Panel className="list-panel">
        <div className="tools">
          <Tabs
            tabs={['资金流水', '待结算', '充值记录']}
            value={tab}
            onChange={(value) => {
              setQ('')
              setTab(value)
            }}
          />
          <div className="filters">
            <SearchBox value={q} onChange={setQ} placeholder={credit ? '搜索操作人' : '搜索任务 / 收款人'} />
            <Button size="sm" className="rect" disabled={!items.length} onClick={exportList}>
              <Download size={16} />
              导出明细
            </Button>
          </div>
        </div>
        <Table
          headers={[
            credit ? '摘要' : '关联任务',
            credit ? '操作人' : '收款人',
            '时间',
            '金额',
            '状态',
            credit ? '类型' : '操作',
          ]}
          rows={items.map((tx) => ({
            id: tx.id,
            target: limited || credit ? undefined : '/tasks/' + tx.taskId,
            cells: [
              limited || credit ? tx.name : <a href={'#/tasks/' + tx.taskId}>{tx.name}</a>,
              tx.person,
              stamp(tx.at),
              <strong>
                {credit ? '+' : pending ? '' : '−'}
                {money(tx.amount, 2)}
              </strong>,
              <Badge color={pending ? 'orange' : 'green'}>{pending ? '待结算' : '已完成'}</Badge>,
              credit ? (
                '模拟'
              ) : limited ? (
                pending ? (
                  w.tasks.find((t) => t.id === tx.taskId)?.archived ? (
                    '待恢复'
                  ) : w.disputes.some((d) => d.taskId === tx.taskId && !d.result) ? (
                    '争议处理中'
                  ) : (
                    <button className="link" onClick={() => setPayId(tx.taskId)}>
                      查看并结算
                    </button>
                  )
                ) : (
                  <a className="link" href="#/invoices">
                    发票管理
                  </a>
                )
              ) : (
                <a className="link" href={'#/tasks/' + tx.taskId}>
                  {pending && !w.tasks.find((t) => t.id === tx.taskId)?.archived ? '查看并结算' : '查看任务'}
                </a>
              ),
            ],
          }))}
        />
      </Panel>
      {paymentTask && <TaskModal t={paymentTask} op="pay" close={() => setPayId('')} />}
    </>
  )
}
export function Invoices() {
  const {
    w,
    commit,
    toast,
    viewer: { company, role },
  } = useWorkspace()
  const [tab, setTab] = useState('全部')
  const [editor, setEditor] = useState<Invoice | 'new'>()
  const [title, setTitle] = useState(company)
  const [tx, setTx] = useState('')
  const available = w.payments.filter(
    (p) => !w.invoices.some((i) => i.txId === p.id) || (typeof editor === 'object' && editor.txId === p.id),
  )
  const payment = w.payments.find((p) => p.id === tx)
  const [register, setRegister] = useState(false)
  const filtered = w.invoices.filter((i) => tab === '全部' || i.state === tab)
  function open(item?: Invoice) {
    if (!available.length && !item) return toast('当前没有可登记的结算记录', true)
    setEditor(item || 'new')
    setTitle(item?.title || company)
    setTx(item?.txId || '')
    setRegister(false)
  }
  async function save() {
    const id = await commit(
      { type: 'invoice.save', id: typeof editor === 'object' ? editor.id : undefined, title, txId: tx, register },
      register ? '已登记' : '草稿已保存',
    )
    if (id) {
      setEditor(undefined)
      setTab('全部')
    }
  }
  return (
    <>
      <PageTitle
        title="发票管理"
        sub="按结算流水登记发票信息，仅作工作区记录，不提交开票申请。"
        actions={<AddButton onClick={() => open()}>新增登记</AddButton>}
      />
      <Panel title="发票记录" className="list-panel">
        <div className="tools">
          <Tabs value={tab} onChange={setTab} tabs={['全部', '草稿', '已登记']} />
        </div>
        <Table
          headers={['发票抬头', '关联任务', '金额', '登记时间', '状态', '操作']}
          rows={filtered.map((i) => {
            const p = w.payments.find((p) => p.id === i.txId)!
            return {
              id: i.id,
              cells: [
                i.title,
                p.name,
                money(p.amount, 2),
                stamp(i.at),
                <Badge color={i.state === '草稿' ? '' : 'green'}>{i.state}</Badge>,
                i.state === '草稿' ? (
                  <button className="link" onClick={() => open(i)}>
                    编辑
                  </button>
                ) : role === '财务专员' ? (
                  <a className="link" href="#/finance">
                    查看流水
                  </a>
                ) : (
                  <a className="link" href={'#/tasks/' + p.taskId}>
                    查看任务
                  </a>
                ),
              ],
            }
          })}
        />
      </Panel>
      {editor && (
        <Modal
          title="发票登记"
          record={editor === 'new' ? undefined : w.invoices.find((i) => i.id === editor.id)}
          close={() => setEditor(undefined)}
          save={save}
          submit={register ? '确认登记' : '保存草稿'}
        >
          <Field label="发票抬头" required>
            <input required value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} />
          </Field>
          <Field label="结算流水" required>
            <Choice
              value={tx}
              required
              onChange={setTx}
              placeholder="选择已结算任务"
              options={available.map((p) => [p.id, p.name + ' · ' + money(p.amount, 2)])}
            />
          </Field>
          {payment && (
            <small>
              收款人　{payment.person}　　　结算金额　{money(payment.amount, 2)}
            </small>
          )}
          <label className="checkline">
            <input type="checkbox" checked={register} onChange={(e) => setRegister(e.target.checked)} />
            标记为已登记
          </label>
        </Modal>
      )}
    </>
  )
}
