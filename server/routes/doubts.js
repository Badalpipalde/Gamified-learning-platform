const express = require('express');
const { body } = require('express-validator');
const protect = require('../middleware/auth');
const authorize = require('../middleware/roles');
const validate = require('../middleware/validate');
const idempotency = require('../middleware/idempotency');
const {
  createDoubt,
  getStudentDoubts,
  getTeacherDoubts,
  getParentDoubts,
  updateDoubt,
  deleteDoubt,
  addReply,
  changeStatus,
} = require('../controllers/doubtController');

const router = express.Router();

router.use(protect);

// Student creates doubt
router.post(
  '/',
  authorize('student'),
  [
    body('title').trim().notEmpty().withMessage('Title is required'),
    body('description').trim().notEmpty().withMessage('Description is required'),
  ],
  validate,
  idempotency,
  createDoubt
);

// Get doubts by role
router.get('/student', authorize('student'), getStudentDoubts);
router.get('/teacher', authorize('teacher'), getTeacherDoubts);
router.get('/parent', authorize('parent'), getParentDoubts);

// Student edits own doubt
router.patch(
  '/:id',
  authorize('student'),
  [
    body('title').optional().trim().notEmpty().withMessage('Title cannot be empty'),
    body('description').optional().trim().notEmpty().withMessage('Description cannot be empty'),
  ],
  validate,
  idempotency,
  updateDoubt
);

// Student deletes own open doubt (no replies)
router.delete('/:id', authorize('student'), idempotency, deleteDoubt);

// Add reply
router.post(
  '/:id/replies',
  authorize('student', 'teacher'),
  [body('text').trim().notEmpty().withMessage('Reply text cannot be empty')],
  validate,
  idempotency,
  addReply
);

// Change status
router.patch(
  '/:id/status',
  authorize('teacher'),
  [body('status').isIn(['open', 'answered', 'closed']).withMessage('Invalid status')],
  validate,
  idempotency,
  changeStatus
);

module.exports = router;
