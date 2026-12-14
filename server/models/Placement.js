const mongoose = require('mongoose')

const placementSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 120 },
  company: { type: String, required: true, trim: true, maxlength: 120 },
  location: { type: String, trim: true, maxlength: 120, default: '' },
  package: { type: String, trim: true, maxlength: 80, default: '' },
  type: { type: String, enum: ['Full-time', 'Internship', 'Contract'], default: 'Full-time' },
  category: { type: String, enum: ['software', 'data', 'management', 'devops', 'general'], default: 'general' },
  description: { type: String, required: true, trim: true, maxlength: 5000 },
  requirements: {
    type: [{ type: String, trim: true, required: true, maxlength: 200 }],
    validate: { validator: (items) => items.length <= 20, message: 'Enter up to 20 requirements' }
  },
  deadline: {
    type: String,
    required: true,
    validate: {
      validator(value) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
        const date = new Date(value)
        return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
      },
      message: 'Enter a valid deadline in YYYY-MM-DD format'
    }
  },
  applicationUrl: {
    type: String,
    required: true,
    trim: true,
    maxlength: 2048,
    validate: {
      validator(value) {
        if (!/^https:\/\//i.test(value)) return false
        try {
          const url = new URL(value)
          return url.protocol === 'https:' && !url.username && !url.password
        } catch {
          return false
        }
      },
      message: 'Enter an HTTPS application link'
    }
  },
  status: { type: String, enum: ['open', 'closed'], default: 'open' },
  publishedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, select: false }
}, {
  timestamps: true,
  toJSON: {
    versionKey: false,
    transform(_document, result) {
      delete result.publishedBy
      if (result.deadline < new Date().toISOString().slice(0, 10)) result.status = 'closed'
      return result
    }
  }
})

placementSchema.index({ createdAt: -1 })

module.exports = mongoose.model('Placement', placementSchema)
