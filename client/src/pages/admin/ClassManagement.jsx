import { useState, useEffect, useCallback } from 'react';
import { fetchWithOfflineCache, mutateOfflineFirst } from '../../services/offlineApi';
import { getCached } from '../../utils/cache';
import '../../assets/styles/pages/manage.css';

function makeTempId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `temp_class_${crypto.randomUUID()}`;
  }
  return `temp_class_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function ClassManagement() {
  const cachedClasses = getCached('admin:classes', 60_000);
  const cachedTeachers = getCached('admin:teachers', 60_000);

  const [classes, setClasses] = useState(cachedClasses?.data || []);
  const [teachers, setTeachers] = useState(cachedTeachers?.data || []);
  const [loading, setLoading] = useState(!cachedClasses?.data || !cachedTeachers?.data);
  const [showForm, setShowForm] = useState(false);
  const [editingClass, setEditingClass] = useState(null);
  const [form, setForm] = useState({
    name: '',
    section: '',
    teacherId: '',
    school: '',
  });
  const [formError, setFormError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const fetchData = useCallback(async () => {
    try {
      const [classesRes, teachersRes] = await Promise.all([
        fetchWithOfflineCache('admin:classes', '/admin/classes', {
          entityType: 'classList',
          onHydrate: (cachedData) => setClasses(cachedData),
        }),
        fetchWithOfflineCache('admin:teachers', '/admin/teachers', {
          entityType: 'teacherList',
          onHydrate: (cachedData) => setTeachers(cachedData),
        }),
      ]);
      setClasses(classesRes.data);
      setTeachers(teachersRes.data);
    } catch (err) {
      console.error('Failed to fetch data:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void fetchData(), 0);
    const onSynced = () => void fetchData();
    window.addEventListener('vq:sync-updated', onSynced);
    return () => {
      clearTimeout(t);
      window.removeEventListener('vq:sync-updated', onSynced);
    };
  }, [fetchData]);

  const openCreateForm = () => {
    setEditingClass(null);
    setForm({ name: '', section: '', teacherId: '', school: '' });
    setFormError('');
    setShowForm(!showForm || Boolean(editingClass));
  };

  const openEditForm = (cls) => {
    setEditingClass(cls);
    setForm({
      name: cls.name || '',
      section: cls.section || '',
      teacherId: cls.teacherId?._id || cls.teacherId || '',
      school: cls.school || '',
    });
    setFormError('');
    setShowForm(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');
    setInfoMsg('');
    setSubmitting(true);

    const matchedTeacher = teachers.find((t) => t._id === form.teacherId);

    try {
      if (editingClass) {
        const res = await mutateOfflineFirst({
          entityType: 'class',
          actionLabel: `Update Class: ${form.name}`,
          method: 'PUT',
          url: `/admin/classes/${editingClass._id}`,
          payload: form,
          expectedUpdatedAt: editingClass._syncStatus ? null : editingClass.updatedAt,
          tempIdRef: editingClass._tempId || editingClass._id,
          cacheKey: 'admin:classes',
          invalidatePrefixes: ['dashboard:admin'],
          defaultCacheValue: classes,
          optimisticUpdate: (prev) =>
            (Array.isArray(prev) ? prev : []).map((c) =>
              c._id === editingClass._id
                ? {
                    ...c,
                    ...form,
                    teacherId: matchedTeacher
                      ? { _id: matchedTeacher._id, name: matchedTeacher.name, email: matchedTeacher.email }
                      : c.teacherId,
                    _syncStatus: 'pending',
                  }
                : c
            ),
        });
        if (Array.isArray(res.data)) setClasses(res.data);
        if (res.queued) {
          setInfoMsg('Class update saved offline — will sync automatically.');
        }
      } else {
        const tempId = makeTempId();
        const optimisticClass = {
          _id: tempId,
          _tempId: tempId,
          _syncStatus: 'pending',
          name: form.name,
          section: form.section,
          school: form.school,
          teacherId: matchedTeacher
            ? { _id: matchedTeacher._id, name: matchedTeacher.name, email: matchedTeacher.email }
            : null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };

        const res = await mutateOfflineFirst({
          entityType: 'class',
          actionLabel: `Create Class: ${form.name}`,
          method: 'POST',
          url: '/admin/classes',
          payload: form,
          tempId,
          cacheKey: 'admin:classes',
          invalidatePrefixes: ['dashboard:admin'],
          defaultCacheValue: classes,
          optimisticUpdate: (prev) => [...(Array.isArray(prev) ? prev : []), optimisticClass],
        });
        if (Array.isArray(res.data)) setClasses(res.data);
        if (res.queued) {
          setInfoMsg('New class saved offline — will sync automatically when connected.');
        }
      }

      setForm({ name: '', section: '', teacherId: '', school: '' });
      setEditingClass(null);
      setShowForm(false);
    } catch (err) {
      setFormError(err.response?.data?.message || err.message || 'Failed to save class');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (cls) => {
    if (!window.confirm('Delete this class? Students will be unassigned.')) {
      return;
    }
    setInfoMsg('');
    try {
      const res = await mutateOfflineFirst({
        entityType: 'class',
        actionLabel: `Delete Class: ${cls.name}`,
        method: 'DELETE',
        url: `/admin/classes/${cls._id}`,
        tempIdRef: cls._tempId || cls._id,
        cacheKey: 'admin:classes',
        invalidatePrefixes: ['dashboard:admin'],
        defaultCacheValue: classes,
        optimisticUpdate: (prev) =>
          (Array.isArray(prev) ? prev : []).filter((c) => c._id !== cls._id),
      });
      if (Array.isArray(res.data)) setClasses(res.data);
      if (res.queued) {
        setInfoMsg('Class deletion queued offline.');
      }
    } catch (err) {
      alert(err.response?.data?.message || err.message || 'Failed to delete class');
    }
  };

  if (loading) {
    return (
      <div className="loader">
        <div className="spinner"></div>
      </div>
    );
  }

  return (
    <div className="page-container manage-page">
      <div className="page-header">
        <h1>Classes</h1>
        <p>Create and manage classes, assign teachers.</p>
      </div>

      {infoMsg && (
        <div className="badge badge-warning" style={{ marginBottom: 'var(--space-4)', width: '100%' }}>
          {infoMsg}
        </div>
      )}

      <div className="actions-bar">
        <div className="stat-card">
          <div className="stat-card-value">{classes.length}</div>
          <div className="stat-card-label">Total classes</div>
        </div>
        <button className="btn btn-primary" onClick={openCreateForm}>
          {showForm && !editingClass ? '✕ Cancel' : '+ Add Class'}
        </button>
      </div>

      {showForm && (
        <div className="card" style={{ marginBottom: 'var(--space-6)' }}>
          <h3 style={{ marginBottom: 'var(--space-4)' }}>
            {editingClass ? `Edit Class: ${editingClass.name}` : 'New Class'}
          </h3>
          {formError && <div className="auth-error">{formError}</div>}
          <form onSubmit={handleSubmit}>
            <div className="form-grid-2">
              <div className="form-group">
                <label className="form-label" htmlFor="class-name">
                  Class Name
                </label>
                <input
                  id="class-name"
                  className="form-input"
                  type="text"
                  placeholder="e.g. Class 5"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  required
                />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="class-section">
                  Section
                </label>
                <input
                  id="class-section"
                  className="form-input"
                  type="text"
                  placeholder="e.g. A"
                  value={form.section}
                  onChange={(e) => setForm({ ...form, section: e.target.value })}
                />
              </div>
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="class-teacher">
                Assign Teacher
              </label>
              <select
                id="class-teacher"
                className="form-select"
                value={form.teacherId}
                onChange={(e) => setForm({ ...form, teacherId: e.target.value })}
                required
              >
                <option value="">Select a teacher</option>
                {teachers.map((t) => (
                  <option key={t._id} value={t._id}>
                    {t.name} ({t.email})
                  </option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="class-school">
                School
              </label>
              <input
                id="class-school"
                className="form-input"
                type="text"
                placeholder="e.g. Vidya Public School"
                value={form.school}
                onChange={(e) => setForm({ ...form, school: e.target.value })}
              />
            </div>
            <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                {submitting ? 'Saving...' : editingClass ? 'Save Changes' : 'Create Class'}
              </button>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => {
                  setShowForm(false);
                  setEditingClass(null);
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {classes.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">🏫</div>
          <p>No classes yet. Add your first class above.</p>
        </div>
      ) : (
        <div className="table-container">
          <table>
            <thead>
              <tr>
                <th>Class</th>
                <th>Section</th>
                <th>Teacher</th>
                <th>School</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {classes.map((c) => (
                <tr key={c._id}>
                  <td style={{ fontWeight: 'var(--font-weight-medium)' }}>
                    {c.name}{' '}
                    {c._syncStatus === 'pending' && (
                      <span className="pwa-sync-badge-inline pwa-sync-badge-inline--pending">
                        Pending
                      </span>
                    )}
                  </td>
                  <td>{c.section || '—'}</td>
                  <td>{c.teacherId?.name || '—'}</td>
                  <td>{c.school || '—'}</td>
                  <td>
                    <div className="actions-cell" style={{ display: 'flex', gap: '6px' }}>
                      <button
                        className="btn btn-outline btn-sm"
                        onClick={() => openEditForm(c)}
                        title="Edit class"
                      >
                        Edit
                      </button>
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={() => void handleDelete(c)}
                        title="Delete class"
                        style={{ color: 'var(--color-danger)' }}
                      >
                        🗑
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

export default ClassManagement;
