import { createRoot } from 'react-dom/client'
import { AccessGate } from './Access'
import { AccountManagement } from './Accounts'
import { WorkerPortal } from './WorkerPortal'
import { useRoute, useWorkspace } from './workspace'
import { TaskDetail } from './Details'
import { TaskCenter, ArchiveList } from './Lists'
import { Shell } from './Shell'
import { Dashboard } from './Dashboard'
import { Workers } from './Workers'
import { Join } from './Invitation'
import { Roles } from './Roles'
import { TemplateLibrary } from './Templates'
import { Publish } from './Publish'
import { Projects } from './Projects'
import { Chat } from './Chat'
import { Notices, Disputes, Finance, Invoices } from './Operations'
import { Terms, Members, Settings } from './Settings'
import { Empty } from './ui'
import './base.css'
import './components.css'
import './lists.css'
import './details.css'
import './people.css'
import './dashboard.css'
import './forms.css'
import './projects.css'
import './chat.css'
import './access.css'

function Pages() {
  const { section, id, href } = useRoute()
  const { w, viewer } = useWorkspace()
  if (viewer.role === '零工') return <WorkerPortal />
  if (viewer.role === '财务专员') return section === 'invoices' ? <Invoices /> : <Finance />
  if (
    viewer.role === '项目负责人' &&
    ['members', 'accounts', 'groups', 'agents', 'models', 'api', 'finance', 'invoices'].includes(section)
  )
    return (
      <Empty
        action={
          <a href="#/" className="link">
            返回工作台
          </a>
        }
      >
        当前账号没有该页面的访问权限
      </Empty>
    )
  if (section === 'accounts' && viewer.mode === 'trial') return <AccountManagement />
  const task = w.tasks.find((t) => t.id === id)
  if (id && ['tasks', 'publish'].includes(section) && !task)
    return (
      <Empty
        action={
          <a className="link" href="#/tasks">
            返回任务中心
          </a>
        }
      >
        找不到此任务
      </Empty>
    )
  if (task?.archived && (section === 'publish' || (section === 'tasks' && task.state === '草稿')))
    return (
      <Empty
        action={
          <a className="link" href="#/archive">
            查看归档记录
          </a>
        }
      >
        任务已归档，恢复后可再次编辑
      </Empty>
    )
  if (section === 'publish' && task && !['草稿', '招募中', '进行中'].includes(task.state))
    return (
      <Empty
        action={
          <a className="link" href={'#/tasks/' + task.id}>
            查看任务详情
          </a>
        }
      >
        任务已进入{task.state}阶段，不能继续编辑
      </Empty>
    )
  if (section === 'tasks' && task?.state === '草稿') return <Publish task={task} />
  if (section === 'tasks' && task) return <TaskDetail task={task} />
  if (section === 'tasks') return <TaskCenter />
  if (section === 'workers') return <Workers key={href} />
  if (section === 'projects') return <Projects />
  if (section === 'chat') return <Chat />
  if (section === 'roles') return <Roles />
  if (section === 'templates') return <TemplateLibrary />
  if (section === 'publish') return <Publish task={task} key={href} />
  if (section === 'archive') return <ArchiveList />
  if (section === 'disputes') return <Disputes />
  if (section === 'notifications') return <Notices />
  if (section === 'finance') return <Finance />
  if (section === 'invoices') return <Invoices />
  if (section === 'members') return <Members />
  if (section === 'skills' || section === 'groups') return <Terms entity={section} />
  if (section === 'agents' || section === 'models' || section === 'api')
    return <Settings kind={section === 'agents' ? 'agent' : section === 'models' ? 'model' : 'api'} />
  return section ? (
    <Empty
      action={
        <a className="link" href="#/">
          返回工作台
        </a>
      }
    >
      找不到此页面
    </Empty>
  ) : (
    <Dashboard />
  )
}
function App() {
  const { path, href } = useRoute()
  if (path === '/join') return <Join key={href} />
  return (
    <Shell>
      <Pages key={path} />
    </Shell>
  )
}
export const root = createRoot(document.getElementById('root')!)
root.render(
  <AccessGate>
    <App />
  </AccessGate>,
)
