const { randomUUID } = require('node:crypto')
const express = require('express')
const jwt = require('jsonwebtoken')
const mongoose = require('mongoose')
const request = require('supertest')
require('express-async-errors')

const placementRoutes = require('../routes/placement')
const errorHandler = require('../middleware/errorHandler')
const Placement = require('../models/Placement')
const User = require('../models/User')

const app = express()
app.use(express.json())
app.use('/api/placement', placementRoutes)
app.use(errorHandler)

const endpoint = '/api/placement'
const dbName = `campus_buddy_test_${randomUUID().replaceAll('-', '')}`
const sample = {
  title: 'Backend Developer',
  company: 'Example Labs',
  deadline: '2099-12-31',
  description: 'Build and maintain student-facing APIs.',
  requirements: ['Node.js', 'MongoDB'],
  applicationUrl: 'https://example.org/apply'
}
let staffToken
let studentToken

beforeAll(async () => {
  process.env.JWT_SECRET = randomUUID()
  await mongoose.connect(process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017', {
    dbName,
    serverSelectionTimeoutMS: 4000
  })
  const accounts = ['admin', 'student'].map(role => ({
    _id: new mongoose.Types.ObjectId(),
    email: `${role}@example.invalid`,
    studentId: `TEST-${role.toUpperCase()}`,
    role,
    isActive: true
  }))
  await User.collection.insertMany(accounts)
  staffToken = jwt.sign({ id: accounts[0]._id }, process.env.JWT_SECRET)
  studentToken = jwt.sign({ id: accounts[1]._id }, process.env.JWT_SECRET)
})

afterAll(async () => {
  if (mongoose.connection.readyState === 1) await mongoose.connection.dropDatabase()
  await mongoose.disconnect()
})

test('only authenticated staff can publish an opportunity', async () => {
  await request(app).post(endpoint).send(sample).expect(401)
  await request(app).post(endpoint).auth(studentToken, { type: 'bearer' }).send(sample).expect(403)
  expect(await Placement.countDocuments()).toBe(0)
})

test.each([
  { applicationUrl: 'javascript:alert(1)' },
  { applicationUrl: 'https:example.org/apply' },
  { deadline: '2099-02-30' },
  { requirements: ['  '] },
  { title: {} },
  { description: '   ' }
])('rejects invalid opportunity fields %j', async (fields) => {
  await request(app).post(endpoint).auth(staffToken, { type: 'bearer' })
    .send({ ...sample, ...fields }).expect(400)
})

test('publishes, retrieves, updates and deletes the persisted opportunity', async () => {
  const created = await request(app).post(endpoint).auth(staffToken, { type: 'bearer' })
    .send({ ...sample, publishedBy: new mongoose.Types.ObjectId() }).expect(201)
  const { _id } = created.body.news
  const itemUrl = `${endpoint}/${_id}`

  const stored = await Placement.findById(_id).select('+publishedBy')
  expect(String(stored.publishedBy)).toBe(jwt.decode(staffToken).id)
  expect(created.body.news).not.toHaveProperty('publishedBy')

  const list = await request(app).get(endpoint).expect(200)
  expect(list.body.news).toEqual([expect.objectContaining({ ...sample, _id })])

  const detail = await request(app).get(itemUrl).expect(200)
  expect(detail.body.news).toMatchObject({ ...sample, status: 'open' })
  await request(app).put(itemUrl).auth(studentToken, { type: 'bearer' })
    .send({ status: 'closed' }).expect(403)

  const updated = await request(app).put(itemUrl).auth(staffToken, { type: 'bearer' })
    .send({ deadline: '2000-01-01' }).expect(200)
  expect(updated.body.news.status).toBe('closed')

  await request(app).delete(itemUrl).auth(studentToken, { type: 'bearer' }).expect(403)
  await request(app).delete(itemUrl).auth(staffToken, { type: 'bearer' }).expect(200)
  await request(app).get(itemUrl).expect(404)
})
