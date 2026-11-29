const Doubt = require('../models/Doubt');
const Class = require('../models/Class');
const ParentLink = require('../models/ParentLink');
const { getExpectedTimestamp, hasVersionConflict } = require('../utils/conflictCheck');

async function getPopulatedDoubt(id) {
  return Doubt.findById(id)
    .populate('studentId', 'name rollNo')
    .populate('subjectId', 'name icon')
    .populate('replies.userId', 'name role')
    .lean();
}

// @desc    Create a new doubt
// @route   POST /api/doubts
// @access  Private/Student
const createDoubt = async (req, res) => {
  try {
    const { subjectId, title, description } = req.body;
    const studentId = req.user._id;

    if (!req.user.classId) {
      return res.status(400).json({ message: 'You must be assigned to a class to ask doubts' });
    }

    const doubt = await Doubt.create({
      studentId,
      classId: req.user.classId,
      subjectId: subjectId || undefined,
      title,
      description,
    });

    const populated = await getPopulatedDoubt(doubt._id);
    res.status(201).json(populated);
  } catch (err) {
    console.error('CreateDoubt error:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// @desc    Get doubts for a student
// @route   GET /api/doubts/student
// @access  Private/Student
const getStudentDoubts = async (req, res) => {
  try {
    const doubts = await Doubt.find({ studentId: req.user._id })
      .populate('subjectId', 'name icon')
      .populate('replies.userId', 'name role')
      .sort({ createdAt: -1 })
      .lean();

    res.json(doubts);
  } catch (err) {
    console.error('GetStudentDoubts error:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// @desc    Get doubts for a teacher's classes
// @route   GET /api/doubts/teacher
// @access  Private/Teacher
const getTeacherDoubts = async (req, res) => {
  try {
    const classes = await Class.find({ teacherId: req.user._id }).select('_id').lean();
    const classIds = classes.map((c) => c._id);

    if (classIds.length === 0) {
      return res.json([]);
    }

    const doubts = await Doubt.find({ classId: { $in: classIds } })
      .populate('studentId', 'name rollNo')
      .populate('subjectId', 'name icon')
      .populate('replies.userId', 'name role')
      .sort({ createdAt: -1 })
      .lean();

    res.json(doubts);
  } catch (err) {
    console.error('GetTeacherDoubts error:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// @desc    Get doubts for a parent's linked children (read-only)
// @route   GET /api/doubts/parent
// @access  Private/Parent
const getParentDoubts = async (req, res) => {
  try {
    const links = await ParentLink.find({ parentId: req.user._id, active: true })
      .select('studentId')
      .lean();
    const studentIds = links.map((l) => l.studentId);

    if (studentIds.length === 0) {
      return res.json([]);
    }

    const doubts = await Doubt.find({ studentId: { $in: studentIds } })
      .populate('studentId', 'name')
      .populate('subjectId', 'name icon')
      .populate('replies.userId', 'name role')
      .sort({ createdAt: -1 })
      .lean();

    res.json(doubts);
  } catch (err) {
    console.error('GetParentDoubts error:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// @desc    Update own doubt (Student only, conflict-aware)
// @route   PATCH /api/doubts/:id
// @access  Private/Student
const updateDoubt = async (req, res) => {
  try {
    const { title, description, subjectId } = req.body;
    const doubt = await Doubt.findById(req.params.id);

    if (!doubt) {
      return res.status(404).json({ message: 'Doubt was deleted on the server', code: 'DELETED_CONFLICT' });
    }

    if (doubt.studentId.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'Not authorized' });
    }

    if (doubt.status === 'closed') {
      return res.status(409).json({
        message: 'Doubt was closed by teacher and cannot be edited',
        code: 'CONFLICT_CLOSED',
        serverRecord: await getPopulatedDoubt(doubt._id),
      });
    }

    const expectedTs = getExpectedTimestamp(req);
    if (hasVersionConflict(doubt.updatedAt, expectedTs)) {
      return res.status(409).json({
        message: 'This doubt was modified elsewhere on the server',
        code: 'VERSION_CONFLICT',
        serverRecord: await getPopulatedDoubt(doubt._id),
      });
    }

    if (title !== undefined) doubt.title = title;
    if (description !== undefined) doubt.description = description;
    if (subjectId !== undefined) doubt.subjectId = subjectId || undefined;

    await doubt.save();
    res.json(await getPopulatedDoubt(doubt._id));
  } catch (err) {
    console.error('UpdateDoubt error:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// @desc    Delete own open doubt without replies (Student only)
// @route   DELETE /api/doubts/:id
// @access  Private/Student
const deleteDoubt = async (req, res) => {
  try {
    const doubt = await Doubt.findById(req.params.id);
    if (!doubt) {
      return res.status(404).json({ message: 'Doubt already deleted on the server', code: 'DELETED_CONFLICT' });
    }

    if (doubt.studentId.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'Not authorized' });
    }

    if (doubt.status !== 'open' || doubt.replies.length > 0) {
      return res.status(409).json({
        message: 'Cannot delete a doubt after replies or status updates',
        code: 'VERSION_CONFLICT',
        serverRecord: await getPopulatedDoubt(doubt._id),
      });
    }

    const expectedTs = getExpectedTimestamp(req);
    if (hasVersionConflict(doubt.updatedAt, expectedTs)) {
      return res.status(409).json({
        message: 'Doubt changed on the server',
        code: 'VERSION_CONFLICT',
        serverRecord: await getPopulatedDoubt(doubt._id),
      });
    }

    await Doubt.deleteOne({ _id: doubt._id });
    res.json({ message: 'Doubt deleted', _id: doubt._id });
  } catch (err) {
    console.error('DeleteDoubt error:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// @desc    Add a reply to a doubt (Student or Teacher)
// @route   POST /api/doubts/:id/replies
// @access  Private/Student,Teacher
const addReply = async (req, res) => {
  try {
    const { text } = req.body;
    const doubt = await Doubt.findById(req.params.id);

    if (!doubt) {
      return res.status(404).json({ message: 'Doubt no longer exists on the server', code: 'DELETED_CONFLICT' });
    }

    if (req.user.role === 'student' && doubt.studentId.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'Not authorized' });
    }

    if (req.user.role === 'teacher') {
      const isTeacherOfClass = await Class.exists({ _id: doubt.classId, teacherId: req.user._id });
      if (!isTeacherOfClass) {
        return res.status(403).json({ message: 'Not authorized' });
      }
    }

    if (doubt.status === 'closed') {
      return res.status(409).json({
        message: 'Doubt was closed before this offline reply could sync',
        code: 'CONFLICT_CLOSED',
        serverRecord: await getPopulatedDoubt(doubt._id),
      });
    }

    doubt.replies.push({
      userId: req.user._id,
      text,
    });

    if (req.user.role === 'teacher') {
      doubt.status = 'answered';
    }

    await doubt.save();
    const updatedDoubt = await getPopulatedDoubt(req.params.id);
    res.status(201).json(updatedDoubt);
  } catch (err) {
    console.error('AddReply error:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// @desc    Change doubt status (Teacher only)
// @route   PATCH /api/doubts/:id/status
// @access  Private/Teacher
const changeStatus = async (req, res) => {
  try {
    const { status } = req.body;
    const doubt = await Doubt.findById(req.params.id);

    if (!doubt) {
      return res.status(404).json({ message: 'Doubt no longer exists on the server', code: 'DELETED_CONFLICT' });
    }

    const isTeacherOfClass = await Class.exists({ _id: doubt.classId, teacherId: req.user._id });
    if (!isTeacherOfClass) {
      return res.status(403).json({ message: 'Not authorized' });
    }

    const expectedTs = getExpectedTimestamp(req);
    if (hasVersionConflict(doubt.updatedAt, expectedTs)) {
      return res.status(409).json({
        message: 'Doubt was modified by another update on the server',
        code: 'VERSION_CONFLICT',
        serverRecord: await getPopulatedDoubt(doubt._id),
      });
    }

    doubt.status = status;
    await doubt.save();

    res.json(await getPopulatedDoubt(doubt._id));
  } catch (err) {
    console.error('ChangeStatus error:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

module.exports = {
  createDoubt,
  getStudentDoubts,
  getTeacherDoubts,
  getParentDoubts,
  updateDoubt,
  deleteDoubt,
  addReply,
  changeStatus,
};
