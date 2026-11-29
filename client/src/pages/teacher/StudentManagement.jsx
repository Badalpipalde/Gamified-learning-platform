import { useState, useEffect, useCallback } from 'react';
import api from '../../services/api';
import { fetchWithOfflineCache, mutateOfflineFirst } from '../../services/offlineApi';
import { useNetworkStatus } from '../../hooks/useNetworkStatus';
import { getCached } from '../../utils/cache';
import '../../assets/styles/pages/manage.css';

function StudentManagement() {
  const net = useNetworkStatus();
  const isOnline = net.browserOnline && net.serverReachable;

  const cachedClasses = getCached('teacher:classes', 120_000);
  const initialClassId = cachedClasses?.data?.[0]?._id || '';
  const cachedStudents = initialClassId
    ? getCached(`teacher:students:${initialClassId}`, 60_000)?.data || []
    : [];

  const [classes, setClasses] = useState(cachedClasses?.data || []);
  const [selectedClass, setSelectedClass] = useState(initialClassId);
  const [students, setStudents] = useState(cachedStudents);
  const [loading, setLoading] = useState(!cachedClasses?.data);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    rollNo: '',
  });
  const [formError, setFormError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const fetchClasses = useCallback(async () => {
    try {
      const res = await fetchWithOfflineCache('teacher:classes', '/classes/my', {
        entityType: 'classList',
        maxAgeMs: 120_000,
        onHydrate: (cachedData) => {
          setClasses(cachedData);
          if (cachedData.length > 0 && !selectedClass) {
            setSelectedClass(cachedData[0]._id);
          }
          setLoading(false);
        },
      });
      setClasses(res.data);
      if (res.data.length > 0 && !selectedClass) {
        setSelectedClass(res.data[0]._id);
      }
    } catch (err) {
      console.error('Failed to fetch classes:', err);
    } finally {
      setLoading(false);
    }
  }, [selectedClass]);

  const fetchStudents = useCallback(async (classId) => {
    if (!classId) return;
    try {
      const res = await fetchWithOfflineCache(
        `teacher:students:${classId}`,
        `/classes/${classId}/students`,
        {
          entityType: 'studentList',
          onHydrate: (cachedData) => setStudents(cachedData),
        }
      );
      setStudents(res.data);
    } catch (err) {
      console.error('Failed to fetch students:', err);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void fetchClasses(), 0);
    return () => clearTimeout(t);
  }, [fetchClasses]);

  useEffect(() => {
    if (!selectedClass) return;
    const t = setTimeout(() => void fetchStudents(selectedClass), 0);
    return () => clearTimeout(t);
  }, [selectedClass, fetchStudents]);

  useEffect(() => {
    const onSynced = () => {
      if (selectedClass) void fetchStudents(selectedClass);
    };
    window.addEventListener('vq:sync-updated', onSynced);
    return () => window.removeEventListener('vq:sync-updated', onSynced);
  }, [selectedClass, fetchStudents]);

  // Creating an account sends a password -> intentionally online-only so passwords are never persisted in IndexedDB
  const handleAddStudent = async (e) => {
    e.preventDefault();
    if (!isOnline) {
      setFormError('Adding a new student account requires an active internet connection (passwords are never saved offline).');
      return;
    }

    setFormError('');
    setSubmitting(true);

    try {
      await api.post(`/students/class/${selectedClass}/students`, form);
      setForm({ name: '', email: '', password: '', rollNo: '' });
      setShowForm(false);
      await fetchStudents(selectedClass);
    } catch (err) {
      setFormError(err.response?.data?.message || 'Failed to add student');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (student) => {
    const action = student.active ? 'deactivate' : 'activate';
    const confirmMsg = student.active
      ? 'Deactivate this student? They will lose access and parent links will be revoked.'
      : 'Reactivate this student?';

    if (!window.confirm(confirmMsg)) return;
    setInfoMsg('');

    try {
      const res = await mutateOfflineFirst({
        entityType: 'student_status',
        actionLabel: `${student.active ? 'Deactivate' : 'Activate'} ${student.name}`,
        method: 'PATCH',
        url: `/students/${student._id}/${action}`,
        expectedUpdatedAt: student._syncStatus ? null : student.updatedAt,
        cacheKey: `teacher:students:${selectedClass}`,
        invalidatePrefixes: ['dashboard:teacher'],
        defaultCacheValue: students,
        optimisticUpdate: (prev) =>
          (Array.isArray(prev) ? prev : []).map((s) =>
            s._id === student._id ? { ...s, active: !student.active, _syncStatus: 'pending' } : s
          ),
      });
      if (Array.isArray(res.data)) setStudents(res.data);
      if (res.queued) {
        setInfoMsg('Student status update saved locally and queued for sync.');
      }
    } catch (err) {
      alert(err.response?.data?.message || err.message || `Failed to ${action} student`);
    }
  };

  // Password updates are online-only for security
  const handleChangePassword = async (studentId, studentName) => {
    if (!isOnline) {
      alert('Changing passwords requires an active internet connection so passwords are never saved in offline storage.');
      return;
    }

    const newPassword = window.prompt(`Enter new password for ${studentName} (min 6 characters):`);
    if (!newPassword) return;
    if (newPassword.length < 6) {
      alert('Password must be at least 6 characters long.');
      return;
    }

    try {
      await api.patch(`/students/${studentId}/password`, { password: newPassword });
      alert('Password updated successfully');
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to update password');
    }
  };

  const handleRemoveStudent = async (student) => {
    if (!window.confirm('Are you sure you want to permanently remove this student?')) return;
    setInfoMsg('');

    try {
      const res = await mutateOfflineFirst({
        entityType: 'student',
        actionLabel: `Remove Student: ${student.name}`,
        method: 'DELETE',
        url: `/students/${student._id}`,
        cacheKey: `teacher:students:${selectedClass}`,
        invalidatePrefixes: ['dashboard:teacher'],
        defaultCacheValue: students,
        optimisticUpdate: (prev) =>
          (Array.isArray(prev) ? prev : []).filter((s) => s._id !== student._id),
      });
      if (Array.isArray(res.data)) setStudents(res.data);
      if (res.queued) {
        setInfoMsg('Removal queued offline — will sync automatically when connected.');
      }
    } catch (err) {
      alert(err.response?.data?.message || err.message || 'Failed to remove student');
    }
  };

  if (loading) {
    return (
      <div className="loader">
        <div className="spinner"></div>
      </div>
    );
  }

  if (classes.length === 0) {
    return (
      <div className="page-container">
        <div className="page-header">
          <h1>Students</h1>
        </div>
        <div className="empty-state">
          <div className="empty-state-icon">🏫</div>
          <p>No class assigned yet. Ask your admin to assign you a class.</p>
        </div>
      </div>
    );
  }

  const activeCount = students.filter((s) => s.active).length;
  const inactiveCount = students.filter((s) => !s.active).length;

  return (
    <div className="page-container manage-page">
      <div className="page-header">
        <h1>Students</h1>
        <p>Manage students in your class.</p>
      </div>

      {infoMsg && (
        <div className="badge badge-warning" style={{ marginBottom: 'var(--space-4)', width: '100%' }}>
          {infoMsg}
        </div>
      )}

      {/* Class selector */}
      {classes.length > 1 && (
        <div className="form-group" style={{ maxWidth: '280px', marginBottom: 'var(--space-6)' }}>
          <label className="form-label">Select Class</label>
          <select
            className="form-select"
            value={selectedClass}
            onChange={(e) => setSelectedClass(e.target.value)}
          >
            {classes.map((c) => (
              <option key={c._id} value={c._id}>
                {c.name} {c.section ? `- ${c.section}` : ''}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="actions-bar">
        <div style={{ display: 'flex', gap: 'var(--space-4)' }}>
          <div className="stat-card">
            <div className="stat-card-value">{activeCount}</div>
            <div className="stat-card-label">Active</div>
          </div>
          <div className="stat-card">
            <div className="stat-card-value">{inactiveCount}</div>
            <div className="stat-card-label">Inactive</div>
          </div>
        </div>
        <button className="btn btn-primary" onClick={() => setShowForm(!showForm)}>
          {showForm ? '✕ Cancel' : '+ Add Student'}
        </button>
      </div>

      {showForm && (
        <div className="card" style={{ marginBottom: 'var(--space-6)' }}>
          <h3 style={{ marginBottom: 'var(--space-4)' }}>New Student</h3>
          {!isOnline && (
            <div className="auth-error">
              Creating student accounts requires internet access (passwords cannot be stored offline).
            </div>
          )}
          {formError && <div className="auth-error">{formError}</div>}
          <form onSubmit={handleAddStudent}>
            <div className="form-grid-2">
              <div className="form-group">
                <label className="form-label" htmlFor="student-name">
                  Full Name
                </label>
                <input
                  id="student-name"
                  className="form-input"
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  required
                />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="student-rollno">
                  Roll No
                </label>
                <input
                  id="student-rollno"
                  className="form-input"
                  type="text"
                  placeholder="e.g. 5A-01"
                  value={form.rollNo}
                  onChange={(e) => setForm({ ...form, rollNo: e.target.value })}
                />
              </div>
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="student-email">
                Email
              </label>
              <input
                id="student-email"
                className="form-input"
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                required
              />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="student-password">
                Password
              </label>
              <input
                id="student-password"
                className="form-input"
                type="password"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                minLength={6}
                required
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={submitting || !isOnline}>
              {submitting ? 'Adding...' : 'Add Student'}
            </button>
          </form>
        </div>
      )}

      {students.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">👥</div>
          <p>No students in this class yet.</p>
        </div>
      ) : (
        <div className="table-container">
          <table>
            <thead>
              <tr>
                <th>Roll No</th>
                <th>Name</th>
                <th>Email</th>
                <th>Status</th>
                <th>Points</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {students.map((s) => (
                <tr key={s._id}>
                  <td>{s.rollNo || '—'}</td>
                  <td style={{ fontWeight: 'var(--font-weight-medium)' }}>
                    {s.name}{' '}
                    {s._syncStatus === 'pending' && (
                      <span className="pwa-sync-badge-inline pwa-sync-badge-inline--pending">
                        Pending
                      </span>
                    )}
                  </td>
                  <td>{s.email}</td>
                  <td>
                    <span className={`badge ${s.active ? 'badge-success' : 'badge-danger'}`}>
                      <span
                        className={`status-dot ${s.active ? 'active' : 'inactive'}`}
                        style={{ marginRight: '6px' }}
                      ></span>
                      {s.active ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td>
                    <span className="badge badge-accent">{s.totalPoints || 0} pts</span>
                  </td>
                  <td>
                    <div className="actions-cell" style={{ display: 'flex', gap: '8px' }}>
                      <button
                        className={`btn btn-sm ${s.active ? 'btn-danger' : 'btn-primary'}`}
                        onClick={() => void handleToggleActive(s)}
                      >
                        {s.active ? 'Deactivate' : 'Activate'}
                      </button>
                      <button
                        className="btn btn-sm"
                        style={{ backgroundColor: 'var(--color-accent)', color: 'white', border: 'none' }}
                        onClick={() => void handleChangePassword(s._id, s.name)}
                      >
                        Password
                      </button>
                      <button
                        className="btn btn-sm btn-danger"
                        onClick={() => void handleRemoveStudent(s)}
                      >
                        Remove
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default StudentManagement;
