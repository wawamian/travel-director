import test from 'node:test'
import assert from 'node:assert/strict'
import type { StaticMapProvider, StaticMapPoint } from '../src/providers/amap-static.js'
import {
  createPostgresContext,
  createTrip,
  createUserWithSession,
  dayWithActivity,
  postgresTestOptions,
  withTestApp,
} from './integration-support.js'
import { TestMailer } from './mailer-support.js'

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z3k8AAAAASUVORK5CYII=', 'base64')

test('static map proxy authorization, validation and binary responses on real PostgreSQL', postgresTestOptions, async (suite) => {
  const context = await createPostgresContext()
  suite.after(context.cleanup)

  await suite.test('members receive private PNG responses, outsiders fail, and missing coordinates never return demo images', async () => {
    const calls: StaticMapPoint[][] = []
    const provider: StaticMapProvider = {
      renderPng: async (points) => { calls.push(points); return png },
    }
    await withTestApp(context, async (app) => {
      const owner = await createUserWithSession(app, context.pool, 'Map Owner')
      const outsider = await createUserWithSession(app, context.pool, 'Map Outsider')
      const days: any[] = dayWithActivity()
      days[0].activities[0].longitude = 118.1
      days[0].activities[0].latitude = 25.1
      days[0].activities.push({
        ...days[0].activities[0], id: 'second-map-activity', time: '11:30', position: 1,
        longitude: 118.2, latitude: 25.2,
      })
      const trip = (await createTrip(app, owner.cookie, days)).json().trip
      const dayId = days[0].id
      const response = await app.inject({
        method: 'GET', url: `/api/trips/${trip.id}/map.png?dayId=${encodeURIComponent(dayId)}&revision=4`, headers: { cookie: owner.cookie },
      })
      assert.equal(response.statusCode, 200)
      assert.match(response.headers['content-type'] ?? '', /image\/png/)
      assert.equal(response.headers['cache-control'], 'private, max-age=60')
      assert.equal(response.rawPayload.subarray(0, 4).toString('hex'), '89504e47')
      assert.equal(calls.length, 1)
      assert.deepEqual(calls[0]!.map((point) => point.position), [1, 2])
      assert.equal((await app.inject({
        method: 'GET', url: `/api/trips/${trip.id}/map.png?dayId=${encodeURIComponent(dayId)}`, headers: { cookie: outsider.cookie },
      })).statusCode, 404)
      assert.equal((await app.inject({
        method: 'GET', url: `/api/trips/${trip.id}/map.png?dayId=missing-day`, headers: { cookie: owner.cookie },
      })).statusCode, 404)

      const noCoordinateDays = dayWithActivity()
      const emptyTrip = (await createTrip(app, owner.cookie, noCoordinateDays)).json().trip
      const noCoordinates = await app.inject({
        method: 'GET', url: `/api/trips/${emptyTrip.id}/map.png?dayId=${encodeURIComponent(noCoordinateDays[0]!.id)}`, headers: { cookie: owner.cookie },
      })
      assert.equal(noCoordinates.statusCode, 422)
      assert.equal(noCoordinates.json().error.code, 'MAP_NO_COORDINATES')
      assert.equal(calls.length, 1)
    }, new TestMailer(), {}, provider)
  })

  await suite.test('missing AMap configuration returns an explicit 503', async () => {
    await withTestApp(context, async (app) => {
      const owner = await createUserWithSession(app, context.pool, 'Unconfigured Map Owner')
      const days: any[] = dayWithActivity()
      days[0].activities[0].longitude = 118.1
      days[0].activities[0].latitude = 25.1
      const trip = (await createTrip(app, owner.cookie, days)).json().trip
      const response = await app.inject({
        method: 'GET', url: `/api/trips/${trip.id}/map.png?dayId=${encodeURIComponent(days[0].id)}`, headers: { cookie: owner.cookie },
      })
      assert.equal(response.statusCode, 503)
      assert.equal(response.json().error.code, 'MAP_STATIC_NOT_CONFIGURED')
    })
  })
})
