import { admin } from './model.ts'
import type {
  Workspace,
  Worker,
  Role,
  Template,
  Project,
  Task,
  TaskState,
  LogEntry,
  Point,
  Notice,
} from './model.ts'
import { day, useTemplate } from './helpers.ts'

export function seed(): Workspace {
  const ago = (days = 0, minutes = 0) => new Date(Date.now() - 86400000 * days - 60000 * minutes).toISOString()
  const groups = ['运营商', '军工', '政企', '设计组', '交付组']
  const roleData: [string, Role['category'], string, string[], number][] = [
    ['测试工程师', '测试', '产品测试', ['功能测试', '测试用例'], 0],
    ['设计师', '设计', '平面设计、UI设计', ['Figma', 'C4D', 'Photoshop'], 7],
    ['需求分析师', '产品', '产品分析', ['需求分析', 'Axure'], 1],
    ['项目经理', '项目管理', '项目经理', ['交付管理', '项目计划'], 2],
    ['实施工程师', '实施', '现场实施', ['系统部署', '联调测试'], 5],
    ['后端开发工程师', '开发', '后端工程师', ['Node.js', 'Java'], 3],
    ['前端开发工程师', '开发', '前端开发', ['React', 'TypeScript'], 6],
    ['文案策划', '文案', '品牌策划与脚本创作', ['品牌策划', '文案写作'], 4],
    ['视频剪辑师', '视频', '短视频制作与剪辑', ['Premiere', 'After Effects'], 2],
    ['品牌设计师', '设计', '品牌与视觉设计', ['Illustrator', 'Photoshop'], 7],
  ]
  const roles: Role[] = roleData.map(([name, category, desc, skills, avatar], i) => ({
    id: 'r' + i,
    name,
    category,
    desc,
    skills,
    avatar,
    own: i >= 7,
  }))
  const skills = [...new Set(roles.flatMap((r) => r.skills)), 'Blender', '三维建模', 'Python', 'Vue', '摄影']
  const templates: Template[] = [
    [
      '品牌视觉设计',
      '设计',
      '风格确认,方案审核,源文件交付',
      '情绪板与参考风格,提供3个版本的标志设计稿,品牌视觉规范及源文件',
    ],
    ['企业宣传片制作', '视频', '脚本确认,初稿审核,成片验收', '分镜脚本与文案,脚本初稿及配音样片,成片及封面'],
    ['网站开发', '开发', '需求确认,功能测试,上线交付', '功能清单与原型,测试报告,源代码及操作手册'],
    ['界面交互设计', '设计', '原型评审,视觉确认,设计交接', '关键流程原型,高保真设计稿,组件库及标注'],
    ['短视频制作', '视频', '选题确认,粗剪审核,成片交付', '选题方案,粗剪样片,高清成片'],
    ['软件测试', '测试', '方案确认,用例执行,报告验收', '测试方案,缺陷清单,验收报告'],
  ].map(([name, kind, steps, outputs], i) => ({
    id: 'tpl' + i,
    name,
    category: kind as Template['category'],
    own: i === 0,
    points: steps.split(',').map((title, j): Point => ({
      name: title,
      percent: [25, 60, 100][j],
      type: j === 2 ? '最终验收' : j === 1 ? '交付审核' : '进度确认',
      deliverable: outputs.split(',')[j],
      format: kind === '设计' ? 'jpg/png/pdf' : kind === '视频' && j > 0 ? 'mp4/mov' : 'pdf/docx/zip',
      date: '',
      description: ['确认工作范围和交付标准', '按确认的方向提交初版并记录反馈', '交付最终成果和可编辑源文件'][j],
    })),
  }))
  const names =
    '陈晓,张俊,王强,陈晓红,张强,杨月,刘嘉宁,周明,林夏,谢奕,徐思远,郑子航,李清,何薇,叶慧,吴一然,孔维,程宁,宋佳,苏晨,孙然,冯文,徐子浩,唐莉,刘宇,彭凯,郭丽,曹小满,方子墨,江城,周芮,张安,马昕,袁林,胡乐'.split(
      ',',
    )
  const cities = ['北京', '成都', '成都', '杭州', '上海', '武汉', '深圳', '南京', '广州', '重庆']
  const workers: Worker[] = names.map((name, i) => {
    const role = roles[[7, 9, 9, 1, 1, 8, 2, 5, 6, 0, 3, 4, 8, 7][i % 14]]
    return {
      id: 'w' + i,
      name,
      role: role.name,
      bio: ['品牌文案与宣传片脚本策划', '擅长品牌视觉设计', '用户体验与交互UI设计'][i] ?? role.desc,
      city: cities[i % cities.length],
      avatar: [4, 2, 6, 7, 0, 5, 1, 3][i % 8],
      level: i % 4 === 3 ? '普通会员' : '高级会员',
      rating: [4.9, 4.9, 4.8, 4.9, 4.7, 4.6, 4.8][i % 7],
      completion: [98, 98, 96, 97, 94, 92, 97][i % 7],
      count: [15, 18, 7, 2, 8, 11, 6, 17][i % 8],
      works: role.skills.slice(0, 2).map((s, n) => ['城市文化节', '未来办公空间'][n] + ' · ' + s),
      joinedOn: day(-Math.floor((i * i) / 6)),
      invited: i < 2,
    }
  })
  const owners = [admin, '张强', '李清', '林夏']
  const projects: Project[] = [
    'CN003515P-某校园可视化安保系统项目',
    '品牌内容制作',
    '企业官网改版',
    '年度产品手册',
    '展厅交互体验优化',
    '城市形象短片',
    '移动端界面升级',
    '春季品牌活动',
  ].map((name, i) => ({
    id: 'p' + i,
    name,
    code: 'PRJ-' + (20260714 + i),
    owner: owners[(i + 1) % 4],
    province: ['北京市', '四川省', '上海市'][i % 3],
    city: ['北京', '成都', '上海'][i % 3],
    desc:
      [
        '统一展示校园安保态势和重点区域的设备信息。',
        '整理品牌叙事，形成企业宣传片与媒体素材。',
        '更新产品介绍、案例库与咨询服务入口。',
      ][i] ?? '阶段交付及验收资料已整理。',
    group: groups[i % groups.length],
    due: day(i < 3 ? 8 + i * 9 : -10 - i * 7),
    status: i === 0 ? '进行中' : i < 3 ? '规划中' : '已完成',
    priority: i === 0 ? '高' : '中',
    archived: false,
    milestones: ['需求范围确认', '原型与方案评审', '功能联调', '成果交付与验收'].map((title, j) => ({
      id: 'm' + i + '-' + j,
      name: title,
      desc: ['确认需求清单和分工', '汇总评审意见并确认修改项', '核对功能清单和使用体验', '交付源文件及使用说明'][
        j
      ],
      date: day((i >= 3 ? -10 - i * 7 : 8 + i * 9) - (3 - j) * 5),
      done: i >= 3 || (i === 0 && j === 0),
    })),
  }))
  const items: [string, number, number, number, TaskState, number[], number][] = [
    ['企业宣传片脚本策划', 7, 1, 6000, '招募中', [0, 13], 1],
    ['企业宣传视频制作', 8, 1, 6000, '招募中', [5], 1],
    ['官网首页交互设计', 1, 2, 6800, '进行中', [3], 3],
    ['安保可视化原型设计', 1, 0, 5000, '进行中', [4], 0],
    ['校园告警联动测试', 0, 0, 3500, '进行中', [9], 5],
    ['校园安防设备图标绘制', 9, 0, 2400, '进行中', [2], 0],
    ['产品介绍页前端开发', 6, 2, 8500, '进行中', [8], 2],
    ['品牌形象海报设计', 9, 1, 3200, '进行中', [1], 0],
    ['案例库接口联调', 5, 2, 4800, '进行中', [7], 2],
    ['宣传片分镜设计', 1, 1, 3800, '进行中', [17], 3],
    ['网站需求调研', 2, 2, 3000, '进行中', [6], 2],
    ['品牌活动短片剪辑', 8, 1, 4500, '进行中', [12], 4],
    ['产品演示视频制作', 8, 1, 5000, '进行中', [19], 1],
    ['企业宣传片样片制作', 8, 1, 6000, '待付款', [5], 1],
    ['官网横幅设计', 1, 2, 1500, '待付款', [4], 0],
    ['产品手册封面设计', 9, 3, 2000, '已完成', [2], 0],
    ['展厅交互脚本梳理', 7, 4, 3600, '已完成', [13], 1],
    ['城市短片调色', 8, 5, 4200, '已完成', [12], 4],
    ['移动端主页设计', 1, 6, 5800, '已完成', [3], 3],
    ['活动平面物料制作', 9, 7, 1800, '已完成', [1], 0],
  ]
  const tasks: Task[] = items.map(([name, role, proj, budget, state, people, tpl], i) => {
    const complete = state === '已完成' || state === '待付款'
    const assigned = state === '招募中' ? [] : people.map((n) => 'w' + n)
    const start = day(complete ? -25 : i < 2 ? 1 : -5),
      due = day(complete ? -3 : i === 4 ? -1 : 5 + (i % 7))
    const points = useTemplate(templates[tpl].points, start, due)
    const done = complete ? points.length : assigned.length ? i % 3 : 0
    const logs: LogEntry[] = [{ at: ago(complete ? 26 : 7), text: '任务已发布，开始招募。' }]
    if (assigned.length)
      logs.unshift({ at: ago(complete ? 25 : 5), text: '确认执行人 ' + workers[people[0]].name })
    if (done) logs.unshift({ at: ago(complete ? 5 : 1), text: '已确认「' + points[done - 1].name + '」' })
    if (complete) logs.unshift({ at: ago(3), text: '交付物已通过验收。' })
    return {
      id: 't' + i,
      code: 'TSK-20261126-' + String(i + 1).padStart(3, '0'),
      name,
      mode: '人天',
      budget,
      priority: i < 5 ? '高' : '中',
      projectId: projects[proj].id,
      milestoneId: projects[proj].milestones[1].id,
      group: projects[proj].group,
      desc: '完成「' + name + '」，按检查点提交阶段成果，最终交付可编辑源文件。',
      start,
      due,
      location: '居家办公',
      city: '',
      files: [],
      roleId: 'r' + role,
      people: 1,
      fee: budget,
      duration: 5,
      skills: roles[role].skills,
      requirements: roles[role].desc,
      templateId: templates[tpl].id,
      points,
      creator: admin,
      archived: false,
      state,
      applicants: state === '招募中' ? people.map((n) => 'w' + n) : [],
      assigned,
      done,
      logs,
      punches: [],
      risk: i === 4 ? '高' : i === 8 ? '中' : '低',
      created: ago(complete ? 26 : 7),
    }
  })
  const notices: Notice[] = [
    {
      id: 'n0',
      title: '漫剧创作/短视频制作与剪辑',
      text: '品牌内容制作 · 内容策划',
      url: '/tasks/t1',
      at: ago(0, 20),
      kind: '待',
      read: false,
    },
    {
      id: 'n1',
      title: '企业宣传片脚本策划',
      text: '品牌内容制作 · 收到新的报名',
      url: '/tasks/t0',
      at: ago(1),
      kind: '审',
      read: false,
    },
    {
      id: 'n2',
      title: '企业宣传片样片制作',
      text: '已通过验收，等待结算',
      url: '/tasks/t13',
      at: ago(3),
      kind: '付',
      read: true,
    },
  ]
  return {
    projects,
    roles,
    tasks,
    workers,
    templates,
    groups,
    skills,
    notices,
    balance: 5464000,
    disputes: [],
    chats: [],
    dashboard: 'classic',
    invoices: [],
    payments: tasks
      .filter((t) => t.state === '已完成')
      .map((t, i) => ({
        id: 'tx' + i,
        taskId: t.id,
        amount: t.budget,
        at: ago(i + 4),
        name: t.name,
        person: workers.find((p) => p.id === t.assigned[0])!.name,
      })),
    members: owners.map((name, i) => ({
      id: 'user' + i,
      name,
      group: groups[i],
      role: i ? '项目负责人' : '企业管理员',
    })),
    settings: [
      {
        id: 's0',
        type: 'agent',
        name: '交付助手',
        desc: '按任务、项目和人员数据回答问题，提供工作入口。',
        enabled: true,
      },
      {
        id: 's1',
        type: 'model',
        name: '本地规则引擎',
        desc: '根据工作区记录检索和统计，不调用外部模型。',
        enabled: true,
      },
      { id: 's2', type: 'api', name: '本机工作区', desc: '/api/workspace', enabled: true },
    ],
  }
}
