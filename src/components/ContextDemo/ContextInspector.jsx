import { useUIStore } from '../../store/uiStore.js'
import { useReducedMotion } from '../Feedback/FeedbackPrimitives.jsx'
import { attentionBreath } from '../../view/ChromeMath.js'
import { STORY_TABS } from '../../view/StoryTabs.js'
import { rangeWords } from '../../view/RangeWords.js'
import { Mark } from '../Chrome/Mark.jsx'

/**
 * ContextInspector — what the requirements say at the current step of the guided story
 * (ADR-047), beside the story's own words in the one panel at the bottom (`StoryPanel`).
 *
 * The tab follows the story step but stays clickable. A row pressed lights up what came of
 * it in 3D, through the trace. The tab names are the real screen's (`view/StoryTabs`): a
 * tutorial teaches the real screen (ADR-106 D2).
 */

const STATUS_COLORS = {
  measured: '#22C55E',
  asserted: '#4fc3f7',
  assumed:  '#f59e0b',
  unknown:  '#f43f5e',
}

export function ContextInspector() {
  const demo      = useUIStore(s => s.demo)
  const callbacks = useUIStore(s => s.callbacks)
  const setTab    = useUIStore(s => s.actions.demoSetTab)
  const select = (ref) => callbacks.onDemoItemSelect?.(ref)
  const badges = { openQuestions: demo.openQuestions.length, acceptance: demo.blockedChecks.length }

  return (
    <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
      <div data-story-tabs style={{ display: 'flex', borderBottom: '1px solid #3a3a3a', overflowX: 'auto', flexShrink: 0, scrollbarWidth: 'thin' }}>
        {STORY_TABS.map(tab => {
          const active = demo.inspectorTab === tab.id
          return (
            <button
              key={tab.id}
              onClick={() => setTab(tab.id)}
              style={{
                padding: '8px 14px 6px', background: 'transparent', border: 'none',
                borderBottom: active ? '2px solid #3a7bd5' : '2px solid transparent',
                color: active ? '#5a9bf5' : '#999', cursor: 'pointer', fontSize: '11px',
                fontFamily: 'inherit', whiteSpace: 'nowrap',
              }}
            >
              {tab.label}
              {badges[tab.id] > 0 && (
                <span style={{ marginLeft: '3px', background: '#7a3030', color: '#fff', borderRadius: '7px', padding: '0 4px', fontSize: '9px' }}>
                  {badges[tab.id]}
                </span>
              )}
            </button>
          )
        })}
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: '6px 8px' }}>
        {demo.inspectorTab === null            && <div style={{ color: '#999', fontSize: '11px' }}>Nothing is written down yet.</div>}
        {demo.inspectorTab === 'facts'         && <FactsTab demo={demo} select={select} />}
        {demo.inspectorTab === 'openQuestions' && <OpenQuestionsTab demo={demo} select={select} />}
        {demo.inspectorTab === 'decisions'     && <DecisionsTab demo={demo} select={select} />}
        {demo.inspectorTab === 'trace'         && <TraceTab demo={demo} select={select} />}
        {demo.inspectorTab === 'acceptance'    && <AcceptanceTab demo={demo} />}
      </div>
    </div>
  )
}

// ── Shared row primitives ───────────────────────────────────────────────────

export function Row({ onClick, selected, children }) {
  return (
    <div
      onClick={onClick}
      style={{
        padding: '6px 7px', marginBottom: '4px', borderRadius: '4px',
        background: selected ? '#2c3a4e' : '#262626',
        border: `1px solid ${selected ? '#3a7bd5' : '#333'}`,
        cursor: onClick ? 'pointer' : 'default',
        lineHeight: '1.5',
      }}
    >
      {children}
    </div>
  )
}

/**
 * A small status badge. `pulse` names the badge's IDENTITY (the conflict ref,
 * the variable, the attribute…) when it asks for attention — a breath phased
 * by that identity (`attentionBreath`, ADR-166 M4c), so N unsettled badges in
 * one panel never blink together. Absent → a static badge.
 *
 * Reduced motion: no breath — the badge stays at full opacity, so the "needs
 * attention" marker is still shown, just static (ADR-064 Phase 4). The hook
 * must run unconditionally: `pulse` flips at runtime (a caller passes the
 * ref only while unresolved), and short-circuiting the hook behind it would
 * change the hook count between renders and throw.
 */
export function Badge({ color, children, pulse = null }) {
  const reduced = useReducedMotion()
  return (
    <span style={{
      display: 'inline-block', padding: '0 5px', borderRadius: '3px',
      border: `1px solid ${color}`, color, fontSize: '9px', marginLeft: '5px',
      verticalAlign: 'middle',
      ...(pulse ? attentionBreath(pulse, reduced) : {}),
    }}>
      {children}
    </span>
  )
}

export function Ref({ children }) {
  return <span style={{ fontFamily: 'monospace', fontSize: '10px', color: '#888' }}>{children}</span>
}

// ── Tabs ────────────────────────────────────────────────────────────────────

function FactsTab({ demo, select }) {
  return demo.facts.map(fact => {
    const unknownAttrs = Object.entries(fact.attrs ?? {}).filter(([, v]) => v === 'unknown')
    return (
      <Row key={fact.ref} onClick={() => select(fact.ref)} selected={demo.selectedItemRef === fact.ref}>
        <div>
          {fact.subject}
          <Badge color={STATUS_COLORS[fact.status] ?? '#888'}>{fact.status}</Badge>
        </div>
        {fact.quantity?.interval && (
          <div style={{ color: '#d5a23a', fontFamily: 'monospace', fontSize: '11px' }}>
            {rangeWords(fact.quantity.interval, fact.quantity.unit)}
          </div>
        )}
        {unknownAttrs.map(([key]) => (
          <div key={key} style={{ fontSize: '10px' }}>
            <Badge color="#f43f5e" pulse={`${fact.ref}:${key}`}>unknown</Badge>
            <span style={{ color: '#aaa', marginLeft: '4px' }}>{key}</span>
          </div>
        ))}
        <Ref>{fact.ref}</Ref>
      </Row>
    )
  })
}

function OpenQuestionsTab({ demo, select }) {
  return (
    <>
      <div style={{ color: '#999', marginBottom: '6px', fontSize: '11px' }}>
        Found by the tool from what was written down. Nobody typed these.
      </div>
      {demo.openQuestions.map(oq => (
        <Row key={oq.ref} onClick={() => select(oq.ref)} selected={demo.selectedItemRef === oq.ref}>
          <div>
            <span>{oq.summary}</span>
          </div>
          <Ref>{oq.ref}</Ref>
        </Row>
      ))}
      <div style={{ color: '#999', margin: '8px 0 4px', fontSize: '11px' }}>
        Checks that wait for an answer: {demo.blockedChecks.length}
      </div>
      {demo.blockedChecks.map(b => (
        <Row key={b.check}>
          <span style={{ color: '#f43f5e' }}><Mark name="blocked" /> {demo.acceptance.find(a => a.ref === b.check)?.predicate ?? b.check}</span>
          <div style={{ fontSize: '10px', color: '#888' }}>waits for: {b.blockedBy.map(ref => demo.openQuestions.find(q => q.ref === ref)?.summary ?? ref).join(' · ')}</div>
        </Row>
      ))}
    </>
  )
}

function DecisionsTab({ demo, select }) {
  return demo.decisions.map(d => {
    const approved = !!demo.approvedDecisions[d.ref]
    const fact = demo.facts.find(f => f.ref === d.resolves)
    return (
      <Row key={d.ref} onClick={() => select(d.ref)} selected={demo.selectedItemRef === d.ref}>
        <div>
          {fact?.subject ?? d.resolves}
          <Badge color={approved ? '#22C55E' : '#f59e0b'}>{approved ? 'agreed' : d.status}</Badge>
        </div>
        {fact?.quantity?.interval && (
          <div style={{ fontFamily: 'monospace', fontSize: '11px', color: '#d5a23a' }}>
            {rangeWords(fact.quantity.interval, fact.quantity.unit)}
            <span style={{ color: '#5a9bf5' }}> → {d.nominal}</span>
          </div>
        )}
        <div style={{ color: '#999', fontSize: '10px' }}>{d.rationale}</div>
        <Ref>{d.ref} · decided by {d.decidedBy}</Ref>
      </Row>
    )
  })
}

function TraceTab({ demo, select }) {
  return (
    <>
      <div style={{ color: '#999', marginBottom: '6px', fontSize: '11px' }}>
        Everything in the scene is there because of something that was said. Click a row to light it up in 3D.
      </div>
      {demo.trace.map((link, i) => (
        <Row key={i} onClick={() => select(link.from)}>
          <Ref>{link.from}</Ref>
          <span style={{ color: '#666', margin: '0 4px' }}>—{link.kind}→</span>
          <Ref>{link.to}</Ref>
        </Row>
      ))}
    </>
  )
}

function AcceptanceTab({ demo }) {
  const blockedByCheck = new Map(demo.blockedChecks.map(b => [b.check, b.blockedBy]))
  return demo.acceptance.map(check => {
    const blockedBy = blockedByCheck.get(check.ref)
    return (
      <Row key={check.ref}>
        <div>
          <span style={{ color: blockedBy ? '#f43f5e' : '#22C55E' }}>
            {blockedBy ? <Mark name="blocked" label="blocked" /> : '✓'}
          </span>
          <span style={{ marginLeft: '5px' }}>
            {typeof check.predicate === 'object' ? check.predicate.kind : check.predicate}
          </span>
          <Badge color={check.mode === 'static' ? '#4fc3f7' : '#a78bfa'}>{check.mode}</Badge>
        </div>
        {blockedBy && (
          <div style={{ fontSize: '10px', color: '#f43f5e' }}>
            waits for: {blockedBy.map(ref => demo.openQuestions.find(q => q.ref === ref)?.summary ?? ref).join(' · ')}
          </div>
        )}
        <Ref>{check.ref}</Ref>
      </Row>
    )
  })
}
