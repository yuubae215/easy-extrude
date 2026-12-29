/** ADR-228: how long a move takes, and a jaw. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DRIVE } from '../domain/robotHand.js'
import { letGoTime, paceOf, pressTime, SETTLED, timeAt, travelTime, wayAfter } from './cycleTiming.js'

const near = (a, b, by = 1e-9) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`)

test('a long move reaches its speed, a short one turns round halfway', () => {
  near(paceOf(90, 60, 80).seconds, 90 / 60 + 60 / 80)
  assert.deepEqual(paceOf(20, 60, 80), { seconds: 1, ramp: 0.5 })
  assert.deepEqual(paceOf(0, 60, 80), { seconds: 0, ramp: 0 })
  near(paceOf(45, 60, 80).ramp, 0.5)   // exactly where the one becomes the other
})

test('the way over the time is the speed profile added up, and is read both ways', () => {
  for (const [distance, speed, acceleration] of [[90, 60, 80], [20, 60, 80]]) {
    const { seconds, ramp } = paceOf(distance, speed, acceleration)
    let way = 0
    const steps = 20000
    for (let i = 0; i < steps; i++) {
      const t = (i + 0.5) / steps * seconds
      way += Math.min(speed, acceleration * t, acceleration * (seconds - t)) * seconds / steps
      if (i % 4000 === 3999) near(wayAfter((i + 1) / steps, ramp), way / distance, 1e-4)
    }
  }
  for (const ramp of [0.1, 0.35, 0.5]) for (const way of [0, 0.05, 0.4, 0.5, 0.8, 1]) near(wayAfter(timeAt(way, ramp), ramp), way)
})

test('air: the fingers travel at their speed, the force comes up with the time constant of the pressure', () => {
  const drive = { kind: DRIVE.PNEUMATIC, timeConstant: 0.1, delay: 0.03, speed: 100 }
  near(travelTime(drive, 20), 0.03 + 0.2)
  near(pressTime(drive, 100, 100 * (1 - Math.exp(-1))), 0.1)   // after one time constant, 63 %
  assert.ok(pressTime(drive, 200, 50) < pressTime(drive, 100, 50), 'a stronger grip is there sooner')
  near(pressTime(drive, 100, 400), pressTime(drive, 100, 100 * SETTLED))   // more than it has is not waited for
  near(letGoTime(drive, 20), pressTime(drive, 1, SETTLED) + 0.23)
})

test('a motor: it also needs its time constant to come up to speed', () => {
  const drive = { kind: DRIVE.ELECTRIC, timeConstant: 0.1, delay: 0, speed: 100 }
  const t = travelTime(drive, 20)
  let way = 0
  for (let i = 0; i < 20000; i++) way += 100 * (1 - Math.exp(-(i + 0.5) / 20000 * t / 0.1)) * t / 20000
  near(way, 20, 1e-4)
  assert.ok(t > 0.2 && t < 0.3)
  assert.equal(travelTime(drive, 0), 0)
})
