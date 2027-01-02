import { COLOR } from '../../theme/tokens.js'
import { inOrder, PLAN_ORDERS } from '../../context/PlanOrder.js'
import { sameValues } from '../../context/ValueSets.js'
import { changesWords } from '../../view/ManyTrialWords.js'
import { ORDER_WORDS, orderStopped, planNumbers, plansWords, tightWords } from '../../view/PlanWords.js'
import { press } from './ValueBarShell.jsx'

const small = { fontSize: '11px', color: COLOR.textSecondary }

/** What comes first, in the row of the kept sets: the plans under it need every line a phone has. */
export function PlanOrders({ bar: { plans, order }, narrow, onOrder }) {
  return (
    <div role="group" aria-label="What comes first" style={{ flex: 1, minWidth: 0, maxWidth: '420px', display: 'flex', gap: '3px' }}>
      {PLAN_ORDERS.map(o => {
        const stopped = orderStopped(plans, o), on = o === order
        return (
          <button key={o} type="button" data-plan-order={o} aria-pressed={on} disabled={stopped !== null} title={stopped ?? `${ORDER_WORDS[o].name} first. Kept in the file.`} onClick={() => onOrder(o)}
            style={{ ...press(stopped === null), flex: 1, minWidth: 0, minHeight: narrow ? '36px' : '26px', padding: 0, fontSize: '12px', lineHeight: 1.15, background: on ? COLOR.surfaceSunken : 'transparent', borderColor: on ? COLOR.textPrimary : COLOR.border }}>{ORDER_WORDS[o].name}</button>
        )
      })}
    </div>
  )
}

/**
 * The plans that pass, where the sliders stand (ADR-273), one line each: pressed, it is tried. Three stand under
 * one another on a phone without scrolling, so what the tried one changes is said in the place for words.
 */
export function Plans({ bar, narrow, onTake }) {
  const { plans, order, values } = bar
  const reason = PLAN_ORDERS.map(o => orderStopped(plans, o)).find(Boolean)
  return (
    <section data-plans={plans.looking ? 'looking' : 'told'} aria-label="Plans that make every answer yes" style={{ maxWidth: '640px', paddingTop: '1px' }}>
      {inOrder(plans.list, order).map(plan => {
        const tried = sameValues(plan.values, values), told = planNumbers(plan)
        return (
          <button key={JSON.stringify(plan.values)} type="button" data-plan aria-pressed={tried} onClick={() => onTake(plan)}
            style={{ ...press(true), display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', alignItems: 'center', width: '100%', minHeight: narrow ? '31px' : '28px', marginBottom: '2px', padding: '0 2px', fontVariantNumeric: 'tabular-nums', borderColor: tried ? COLOR.textPrimary : COLOR.border, background: tried ? COLOR.surfaceSunken : COLOR.surfaceRaised }}>
            {PLAN_ORDERS.map(o => <span key={o} data-plan-number={o} style={{ fontWeight: o === order ? 700 : 400 }}>{told[o]}</span>)}
          </button>
        )
      })}
      {reason && <div data-order-stopped style={small}>{reason}.</div>}
      {plans.list.length > 0 && <div style={{ ...small, padding: '2px 0 8px' }}>{plansWords(bar)} Room: how far the tightest value may be off before an answer turns to no, as a share of its slider. Seconds: one part.</div>}
    </section>
  )
}

/** What the tried plan changes, and which of its values may be off the least. */
export function PlanSays({ plan, bar }) {
  const changes = changesWords(plan, bar.plans.from, bar.knobs)
  return (
    <div data-plan-says style={{ flex: 1, minWidth: 0, maxHeight: '100%', overflowY: 'auto', fontSize: '12px' }}>
      {changes.length ? <b>{changes.map((c, i) => <span key={c}>{i > 0 && ' · '}<span style={{ whiteSpace: 'nowrap' }}>{c}</span></span>)}</b> : 'These values pass as they are.'}
      <div style={{ color: COLOR.textSecondary }}>{tightWords(plan, bar.knobs)}</div>
    </div>
  )
}
