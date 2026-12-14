const express = require('express')
const mongoose = require('mongoose')
const Placement = require('../models/Placement')
const { protect, authorize } = require('../middleware/auth')

const router = express.Router()
const staff = [protect, authorize('admin', 'moderator')]
const fields = ['title', 'company', 'location', 'package', 'type', 'category',
  'description', 'requirements', 'deadline', 'applicationUrl', 'status']

function validateInput(req, res, next) {
  const input = Object.fromEntries(fields.filter((field) => Object.hasOwn(req.body ?? {}, field))
    .map((field) => [field, req.body[field]]))
  for (const [field, value] of Object.entries(input)) {
    const valid = field === 'requirements'
      ? Array.isArray(value) && value.every((item) => typeof item === 'string')
      : typeof value === 'string'
    if (!valid) return res.status(400).json({ success: false, message: `Invalid ${field}` })
  }

  req.placementInput = input
  next()
}

router.use((req, res, next) => {
  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({ success: false, message: 'Placement opportunities are temporarily unavailable.' })
  }
  next()
})

router.get('/', async (req, res) => {
  const { company, category, search, sort, limit } = req.query
  const filter = {}
  if (typeof company === 'string' && company) filter.company = company
  if (typeof category === 'string' && category) filter.category = category
  if (typeof search === 'string' && search.trim()) {
    const term = new RegExp(search.trim().slice(0, 120).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')
    filter.$or = [{ title: term }, { company: term }, { description: term }]
  }
  const news = await Placement.find(filter)
    .sort({ createdAt: sort === 'createdAt' ? 1 : -1 })
    .limit(Math.max(1, Math.min(100, Number.parseInt(limit, 10) || 100)))

  res.json({ success: true, news })
})

router.post('/', ...staff, validateInput, async (req, res) => {
  const news = await Placement.create({ ...req.placementInput, publishedBy: req.user._id })
  res.status(201).json({ success: true, news })
})

router.get('/stats', async (req, res) => {
  const [totalPlacements, companies] = await Promise.all([
    Placement.countDocuments(),
    Placement.distinct('company')
  ])
  res.json({
    success: true,
    stats: { totalPlacements, totalCompanies: companies.length, averagePackage: null, highestPackage: null }
  })
})

router.get('/:id', async (req, res) => {
  const news = await Placement.findById(req.params.id)
  if (!news) return res.status(404).json({ success: false, message: 'Opportunity not found' })
  res.json({ success: true, news })
})

router.put('/:id', ...staff, validateInput, async (req, res) => {
  const news = await Placement.findByIdAndUpdate(req.params.id, { $set: req.placementInput },
    { new: true, runValidators: true })
  if (!news) return res.status(404).json({ success: false, message: 'Opportunity not found' })
  res.json({ success: true, news })
})

router.delete('/:id', ...staff, async (req, res) => {
  const news = await Placement.findByIdAndDelete(req.params.id)
  if (!news) return res.status(404).json({ success: false, message: 'Opportunity not found' })
  res.json({ success: true, message: 'Opportunity deleted' })
})

module.exports = router
