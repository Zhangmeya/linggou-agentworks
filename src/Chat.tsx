import { useEffect, useRef, useState } from 'react'
import { ArrowUp, ArrowUpRight, History, Plus } from 'lucide-react'
import { go, useWorkspace, useRoute } from './workspace'
import { Button, Modal } from './ui'
import { assistantEnabled } from '../domain/helpers.ts'

const quick = [
  ['发布任务', '/publish'],
  ['创建项目', '/projects?new=1'],
  ['零工管理', '/workers'],
]
export function Chat() {
  const { w, commit, busy } = useWorkspace()
  const enabled = assistantEnabled(w)
  const { id } = useRoute()
  const [text, setText] = useState('')
  const [history, setHistory] = useState(false)
  const thread = w.chats.find((t) => t.id === id)
  const input = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (thread) {
      const main = document.getElementById('workspace')
      if (main) main.scrollTo(0, main.scrollHeight)
    }
  }, [thread])
  async function send() {
    if (!text.trim() || busy || !enabled) return
    const key = await commit({ type: 'chat', id: thread?.id, text: text.trim() })
    if (key) {
      setText('')
      if (!thread) go('/chat/' + key)
    }
  }
  function start() {
    setText('')
    go('/chat')
    input.current?.focus()
  }
  return (
    <div className={'chat' + (thread ? ' chatting' : '')}>
      <div className="chat-tools">
        {w.chats.length > 0 && (
          <Button size="sm" onClick={() => setHistory(true)}>
            <History size={15} />
            历史对话
          </Button>
        )}
        <Button size="sm" onClick={start}>
          <Plus size={15} />
          新建对话
        </Button>
      </div>
      {!thread ? (
        <div className="chat-start">
          <img width={64} src="/spark.svg" alt="" />
          <h1>今天，有什么需要一起推进？</h1>
          <p>发布任务、寻找零工、确认验收，让每一步交付更清晰。</p>
          <div className="quick">
            {quick.map(([name, target]) => (
              <a href={'#' + target} key={name}>
                {name}
                <ArrowUpRight size={15} />
              </a>
            ))}
          </div>
        </div>
      ) : (
        <div className="messages">
          {thread.messages.map((m, i) => (
            <article key={i}>
              <div className="question">{m.question}</div>
              <div className="answer">
                <img src="/brand.svg" width={38} alt="交付助手" />
                <div>
                  <p>{m.answer}</p>
                  <div className="quick">
                    {m.links.map((l) => (
                      <a key={l.url} href={'#' + l.url}>
                        {l.label}
                        <ArrowUpRight size={15} />
                      </a>
                    ))}
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
      <div className="composer">
        <div className="chat-box">
          <textarea
            ref={input}
            aria-label="描述你的问题或想完成的工作"
            placeholder={enabled ? '描述你的问题或想完成的工作…' : '本地助手已停用，请联系企业管理员'}
            disabled={!enabled}
            value={text}
            maxLength={3000}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                void send()
              }
            }}
          />
          <Button
            tone="primary"
            disabled={busy || !enabled}
            onClick={() => (text.trim() ? void send() : input.current?.focus())}
          >
            发送
            <ArrowUp size={16} />
          </Button>
        </div>
        <small>工作区规则问答 · 仅查询本平台数据，请核实重要信息。</small>
      </div>
      {history && (
        <Modal title="历史对话" close={() => setHistory(false)} width={510}>
          <div className="history-list">
            {w.chats.map((c) => (
              <a href={'#/chat/' + c.id} key={c.id} onClick={() => setHistory(false)}>
                <strong className="clip">{c.name}</strong>
                <small>{c.messages.length} 条问答</small>
              </a>
            ))}
          </div>
        </Modal>
      )}
    </div>
  )
}
