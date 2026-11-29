import { useState, useEffect, useCallback } from 'react';
import { fetchWithOfflineCache, mutateOfflineFirst } from '../../services/offlineApi';
import { getCached } from '../../utils/cache';

function makeTempId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `temp_subj_${crypto.randomUUID()}`;
  }
  return `temp_subj_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function SubjectManagement() {
  const cached = getCached('admin:subjects', 60_000);
  const [subjects, setSubjects] = useState(cached?.data || []);
  const [loading, setLoading] = useState(!cached?.data);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [formData, setFormData] = useState({
    nameEn: '',
    nameHi: '',
    slug: '',
    icon: '📚',
  });

  const fetchSubjects = useCallback(async () => {
    try {
      const res = await fetchWithOfflineCache('admin:subjects', '/admin/subjects', {
        entityType: 'subjectList',
        onHydrate: (cachedData) => setSubjects(cachedData),
      });
      setSubjects(res.data);
    } catch (err) {
      console.error('Failed to load subjects', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void fetchSubjects(), 0);
    const onSynced = () => void fetchSubjects();
    window.addEventListener('vq:sync-updated', onSynced);
    return () => {
      clearTimeout(t);
      window.removeEventListener('vq:sync-updated', onSynced);
    };
  }, [fetchSubjects]);

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    const payload = {
      name: {
        en: formData.nameEn.trim(),
        hi: formData.nameHi.trim(),
      },
      slug: formData.slug.trim().toLowerCase(),
      icon: formData.icon.trim() || '📚',
    };

    const tempId = makeTempId();
    const optimisticSubject = {
      _id: tempId,
      _tempId: tempId,
      _syncStatus: 'pending',
      ...payload,
    };

    try {
      const res = await mutateOfflineFirst({
        entityType: 'subject',
        actionLabel: `Create Subject: ${payload.name.en}`,
        method: 'POST',
        url: '/admin/subjects',
        payload,
        tempId,
        cacheKey: 'admin:subjects',
        invalidatePrefixes: ['quizzes:subjects', 'dashboard:admin'],
        defaultCacheValue: subjects,
        optimisticUpdate: (prev) => [...(Array.isArray(prev) ? prev : []), optimisticSubject],
      });

      if (Array.isArray(res.data)) setSubjects(res.data);
      setSuccess(
        res.queued
          ? 'Subject saved offline — will sync automatically when connected!'
          : 'Subject created successfully!'
      );
      setFormData({ nameEn: '', nameHi: '', slug: '', icon: '📚' });
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Failed to create subject');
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
    <div className="page-container">
      <div className="page-header">
        <h1>Subject Management</h1>
        <p>Add and manage subjects for the curriculum.</p>
      </div>

      <div className="dash-grid">
        {/* Create Subject Form */}
        <div className="card">
          <h3 style={{ marginBottom: 'var(--space-4)' }}>Create New Subject</h3>
          <form onSubmit={handleSubmit}>
            <div className="form-group">
              <label className="form-label" htmlFor="nameEn">
                Name (English)
              </label>
              <input
                type="text"
                id="nameEn"
                name="nameEn"
                className="form-input"
                value={formData.nameEn}
                onChange={handleChange}
                required
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="nameHi">
                Name (Hindi)
              </label>
              <input
                type="text"
                id="nameHi"
                name="nameHi"
                className="form-input"
                value={formData.nameHi}
                onChange={handleChange}
                required
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="slug">
                Slug (e.g., science)
              </label>
              <input
                type="text"
                id="slug"
                name="slug"
                className="form-input"
                value={formData.slug}
                onChange={handleChange}
                required
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="icon">
                Emoji Icon
              </label>
              <input
                type="text"
                id="icon"
                name="icon"
                className="form-input"
                value={formData.icon}
                onChange={handleChange}
                required
              />
            </div>

            {error && <div className="auth-error">{error}</div>}
            {success && (
              <div
                style={{
                  color: 'var(--color-success)',
                  marginBottom: 'var(--space-4)',
                  fontSize: 'var(--font-size-sm)',
                }}
              >
                {success}
              </div>
            )}

            <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>
              Create Subject
            </button>
          </form>
        </div>

        {/* Subject List */}
        <div className="card">
          <h3 style={{ marginBottom: 'var(--space-4)' }}>Existing Subjects</h3>
          {subjects.length === 0 ? (
            <p style={{ color: 'var(--color-text-muted)' }}>No subjects found.</p>
          ) : (
            <div className="activity-list">
              {subjects.map((s) => (
                <div className="activity-item" key={s._id}>
                  <div className="activity-icon">{s.icon}</div>
                  <div className="activity-info">
                    <div className="activity-title">
                      {s.name?.en} / {s.name?.hi}{' '}
                      {s._syncStatus === 'pending' && (
                        <span className="pwa-sync-badge-inline pwa-sync-badge-inline--pending">
                          Pending
                        </span>
                      )}
                    </div>
                    <div className="activity-meta">Slug: {s.slug}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default SubjectManagement;
