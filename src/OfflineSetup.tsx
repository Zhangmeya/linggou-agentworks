import { useEffect, useState } from 'react'
import { ArrowRight, ArrowUpRight, Monitor, Eye, EyeOff } from 'lucide-react'
import { Brand } from './Shell'
import { Button, Field, Panel } from './ui'
import { authenticate } from './client'

export function OfflineSetup({ other }: { other: string }) {
  const [company, setCompany] = useState('灵构智能')
  const [name, setName] = useState('企业管理员')
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [show, setShow] = useState(false)
  const [waiting, setWaiting] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    document.title = '开通本机工作区 · 灵构智能'
  }, [])
  async function setup() {
    if (waiting) return
    if (!company.trim() || !name.trim()) return setError('请填写企业名称和管理员姓名')
    if (password !== again) return setError('两次输入的密码不同')
    if (new Set(password).size < 5) return setError('密码至少要包含 5 种不同字符')
    setError('')
    setWaiting(true)
    try {
      await authenticate('offline/setup', { company: company.trim(), name: name.trim(), password })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setWaiting(false)
    }
  }
  return (
    <main className="access offline-start">
      <div className="offline-container">
        <section className="offline-intro">
          <Brand />
          <div className="offline-copy">
            <div className="offline-badge">
              <Monitor size={15} /> 本机离线版
            </div>
            <h2>灵构智能灵工平台</h2>
            <p>
              从任务发布到交付验收，
              <br />
              在一个工作区里管理项目、零工和结算。
            </p>
          </div>
          <a className="offline-explore" href={other}>
            <img src="/spark.svg" alt="" width="34" height="34" />
            <span>
              <b>进入体验样例</b>
              <small>无需账号，样例和工作区数据独立保存</small>
            </span>
            <ArrowUpRight size={20} />
          </a>
        </section>
        <Panel className="access-panel offline-create">
          <header>
            <h1>开通本机工作区</h1>
            <p>
              管理员登录账号为 <strong lang="en">admin</strong>，请设置密码。
            </p>
          </header>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              void setup()
            }}
          >
            <Field label="企业名称">
              <input
                required
                maxLength={80}
                autoComplete="organization"
                value={company}
                onChange={(e) => setCompany(e.target.value)}
              />
            </Field>
            <Field label="管理员姓名">
              <input
                required
                maxLength={80}
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <input type="hidden" autoComplete="username" value="admin" readOnly />
            <div className="offline-password">
              <Field label="管理员密码">
                <input
                  required
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={128}
                  placeholder="12 至 128 位，至少 5 种不同字符"
                  type={show ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </Field>
              <button
                type="button"
                aria-label={show ? '隐藏密码' : '显示密码'}
                aria-pressed={show}
                onClick={() => setShow(!show)}
              >
                {show ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            <Field label="确认密码">
              <input
                required
                autoComplete="new-password"
                placeholder="再次输入管理员密码"
                maxLength={128}
                type={show ? 'text' : 'password'}
                value={again}
                onChange={(e) => setAgain(e.target.value)}
              />
            </Field>
            {error && (
              <div role="alert" className="form-error">
                {error}
              </div>
            )}
            <Button disabled={waiting} type="submit" tone="primary">
              {waiting ? '正在创建…' : '创建并进入工作区'}
              <ArrowRight size={16} />
            </Button>
          </form>
          <small>数据仅保存在这台电脑上，可在账号菜单中备份。</small>
        </Panel>
      </div>
    </main>
  )
}
