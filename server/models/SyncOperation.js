const mongoose = require('mongoose');

const syncOperationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    clientOperationId: {
      type: String,
      required: true,
      trim: true,
      maxlength: 128,
    },
    method: {
      type: String,
      required: true,
    },
    path: {
      type: String,
      required: true,
    },
    state: {
      type: String,
      enum: ['processing', 'completed'],
      default: 'processing',
    },
    statusCode: {
      type: Number,
    },
    responseBody: {
      type: mongoose.Schema.Types.Mixed,
    },
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    },
  },
  { timestamps: true }
);

syncOperationSchema.index({ userId: 1, clientOperationId: 1 }, { unique: true });
syncOperationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('SyncOperation', syncOperationSchema);
