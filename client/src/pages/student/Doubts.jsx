import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../../context/AuthContext';
import { fetchWithOfflineCache, mutateOfflineFirst } from '../../services/offlineApi';
import { getActiveOwnerId } from '../../offline/db';
import { getCached } from '../../utils/cache';
import '../../assets/styles/pages/doubts.css';

function makeTempId(prefix = 'temp') {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function Doubts() {
  const { user } = useAuth();
  const cachedDoubts = getCached('doubts:student', 60_000);
  const cachedSubjects = getCached('quizzes:subjects', 120_000);

  const [doubts, setDoubts] = useState(cachedDoubts?.data || []);
  const [subjects, setSubjects] = useState(cachedSubjects?.data || []);
  const [loading, setLoading] = useState(!cachedDoubts?.data);
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  // New doubt form state
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Edit existing open doubt state
  const [editingId, setEditingId] = useState(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');

  // Reply state (doubtId -> text)
  const [replyText, setReplyText] = useState({});
  const [replyingTo, setReplyingTo] = useState(null);

  const fetchAll = useCallback(async () => {
    try {
      const [doubtsRes, subjRes] = await Promise.all([
        fetchWithOfflineCache('doubts:student', '/doubts/student', {
          entityType: 'doubtList',
          onHydrate: (cached) => {
            setDoubts(cached);
            setLoading(false);
          },
        }),
        fetchWithOfflineCache('quizzes:subjects', '/quizzes/subjects', {
          entityType: 'subjectList',
          maxAgeMs: 120_000,
          onHydrate: (cached) => setSubjects(cached),
        }).catch(() => null),
      ]);
      if (doubtsRes?.data) setDoubts(doubtsRes.data);
      if (subjRes?.data) setSubjects(subjRes.data);
    } catch (err) {
      console.error('Failed to load doubts/subjects', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void fetchAll(), 0);
    const onSynced = () => void fetchAll();
    window.addEventListener('vq:sync-updated', onSynced);
    return () => {
      clearTimeout(t);
      window.removeEventListener('vq:sync-updated', onSynced);
    };
  }, [fetchAll]);

  const handleSubmitDoubt = async (e) => {
    e.preventDefault();
    if (!title.trim() || !description.trim()) {
      setError('Title and description are required');
      return;
    }

    if (!user?.classId) {
      setError('You must be assigned to a class to ask doubts');
      return;
    }

    setSubmitting(true);
    setError('');
    setInfoMsg('');

    const ownerId = getActiveOwnerId();
    const tempId = makeTempId('temp_doubt');
    const matchedSubject = subjects.find((s) => s._id === subjectId) || null;
    const nowIso = new Date().toISOString();

    const optimisticDoubt = {
      _id: tempId,
      _tempId: tempId,
      _syncStatus: 'pending',
      studentId: ownerId,
      title: title.trim(),
      description: description.trim(),
      subjectId: matchedSubject ? { _id: matchedSubject._id, name: matchedSubject.name, icon: matchedSubject.icon } : null,
      status: 'open',
      replies: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    try {
      const result = await mutateOfflineFirst({
        ownerId,
        entityType: 'doubt',
        actionLabel: `Ask Doubt: ${title.trim().slice(0, 32)}`,
        method: 'POST',
        url: '/doubts',
        payload: {
          title: title.trim(),
          description: description.trim(),
          subjectId: subjectId || undefined,
        },
        tempId,
        cacheKey: 'doubts:student',
        invalidatePrefixes: ['doubts:'],
        defaultCacheValue: [],
        optimisticUpdate: (prev) => [optimisticDoubt, ...(Array.isArray(prev) ? prev : [])],
      });

      if (Array.isArray(result.data)) setDoubts(result.data);
      setShowForm(false);
      setTitle('');
      setDescription('');
      setSubjectId('');
      if (result.queued) {
        setInfoMsg('Doubt saved offline and will sync automatically when connected.');
      }
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Failed to submit doubt');
    } finally {
      setSubmitting(false);
    }
  };

  const startEdit = (doubt) => {
    setEditingId(doubt._id);
    setEditTitle(doubt.title);
    setEditDescription(doubt.description);
    setError('');
  };

  const handleSaveEdit = async (doubt) => {
    if (!editTitle.trim() || !editDescription.trim()) {
      setError('Title and description are required');
      return;
    }

    setError('');
    setInfoMsg('');
    const nextTitle = editTitle.trim();
    const nextDesc = editDescription.trim();

    try {
      const result = await mutateOfflineFirst({
        entityType: 'doubt',
        actionLabel: `Edit Doubt: ${nextTitle.slice(0, 30)}`,
        method: 'PATCH',
        url: `/doubts/${doubt._id}`,
        payload: { title: nextTitle, description: nextDesc },
        expectedUpdatedAt: doubt._syncStatus ? null : doubt.updatedAt,
        tempIdRef: doubt._tempId || doubt._id,
        cacheKey: 'doubts:student',
        invalidatePrefixes: ['doubts:'],
        defaultCacheValue: doubts,
        optimisticUpdate: (prev) =>
          (Array.isArray(prev) ? prev : []).map((d) =>
            d._id === doubt._id
              ? { ...d, title: nextTitle, description: nextDesc, _syncStatus: 'pending' }
              : d
          ),
      });

      if (Array.isArray(result.data)) setDoubts(result.data);
      setEditingId(null);
      if (result.queued) {
        setInfoMsg('Doubt edit saved offline — pending sync.');
      }
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Failed to update doubt');
    }
  };

  const handleDeleteDoubt = async (doubt) => {
    if (!window.confirm('Delete this doubt?')) return;

    setError('');
    setInfoMsg('');
    try {
      const result = await mutateOfflineFirst({
        entityType: 'doubt',
        actionLabel: `Delete Doubt: ${doubt.title.slice(0, 30)}`,
        method: 'DELETE',
        url: `/doubts/${doubt._id}`,
        expectedUpdatedAt: doubt._syncStatus ? null : doubt.updatedAt,
        tempIdRef: doubt._tempId || doubt._id,
        cacheKey: 'doubts:student',
        invalidatePrefixes: ['doubts:'],
        defaultCacheValue: doubts,
        optimisticUpdate: (prev) =>
          (Array.isArray(prev) ? prev : []).filter((d) => d._id !== doubt._id),
      });

      if (Array.isArray(result.data)) setDoubts(result.data);
      if (result.queued) {
        setInfoMsg('Deletion queued offline — will sync automatically.');
      }
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Failed to delete doubt');
    }
  };

  const handleReply = async (doubt) => {
    const doubtId = doubt._id;
    const text = replyText[doubtId];
    if (!text || !text.trim()) return;

    const cleanText = text.trim();
    const tempReplyId = makeTempId('temp_reply');
    const nowIso = new Date().toISOString();
    setReplyingTo(doubtId);
    setInfoMsg('');

    try {
      const optimisticReply = {
        _id: tempReplyId,
        _tempId: tempReplyId,
        _syncStatus: 'pending',
        userId: { _id: user?._id, name: user?.name || 'You', role: 'student' },
        text: cleanText,
        createdAt: nowIso,
      };

      const result = await mutateOfflineFirst({
        entityType: 'doubt_reply',
        actionLabel: `Reply to Doubt: ${doubt.title.slice(0, 28)}`,
        method: 'POST',
        url: `/doubts/${doubtId}/replies`,
        payload: { text: cleanText },
        tempId: tempReplyId,
        tempIdRef: doubt._tempId || doubtId,
        cacheKey: 'doubts:student',
        invalidatePrefixes: ['doubts:'],
        defaultCacheValue: doubts,
        optimisticUpdate: (prev) =>
          (Array.isArray(prev) ? prev : []).map((d) =>
            d._id === doubtId
              ? { ...d, replies: [...(d.replies || []), optimisticReply] }
              : d
          ),
      });

      if (Array.isArray(result.data)) setDoubts(result.data);
      setReplyText((prev) => ({ ...prev, [doubtId]: '' }));
      if (result.queued) {
        setInfoMsg('Reply saved locally and queued for sync.');
      }
    } catch (err) {
      alert(err.response?.data?.message || err.message || 'Failed to send reply');
    } finally {
      setReplyingTo(null);
    }
  };

  if (loading) {
    return (
      <div className="page-container">
        <div className="loader">
          <div className="spinner"></div>
        </div>
      </div>
    );
  }

  return (
    <div className="page-container">
      <div className="page-header page-header-row">
        <div>
          <h1>My Doubts</h1>
          <p>Ask questions and get help from your teachers — works offline too.</p>
        </div>
        <button className="btn btn-primary" onClick={() => setShowForm(!showForm)}>
          {showForm ? 'Cancel' : 'Ask a Doubt'}
        </button>
      </div>

      {infoMsg && (
        <div className="badge badge-warning" style={{ marginBottom: 'var(--space-4)', width: '100%' }}>
          {infoMsg}
        </div>
      )}
      {error && !showForm && <div className="auth-error">{error}</div>}

      {showForm && (
        <div className="card" style={{ marginBottom: 'var(--space-6)' }}>
          <h3 style={{ marginBottom: 'var(--space-4)' }}>Ask a New Doubt</h3>
          <form onSubmit={handleSubmitDoubt}>
            <div className="form-group">
              <label className="form-label" htmlFor="subject">
                Subject (Optional)
              </label>
              <select
                id="subject"
                className="form-input"
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
              >
                <option value="">-- Select Subject --</option>
                {subjects.map((s) => (
                  <option key={s._id} value={s._id}>
                    {s.name.en}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="title">
                Title / Summary
              </label>
              <input
                type="text"
                id="title"
                className="form-input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="E.g., How does photosynthesis work?"
                maxLength={200}
              />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="desc">
                Description
              </label>
              <textarea
                id="desc"
                className="form-input"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Explain what you are struggling with..."
                rows="4"
                maxLength={2000}
              ></textarea>
            </div>

            {error && <div className="auth-error">{error}</div>}

            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? 'Saving...' : 'Post Doubt'}
            </button>
          </form>
        </div>
      )}

      {doubts.length === 0 && !showForm ? (
        <div className="empty-state">
          <div className="empty-state-icon">❓</div>
          <p>You haven&apos;t asked any doubts yet.</p>
        </div>
      ) : (
        <div className="doubts-container">
          {doubts.map((doubt) => {
            const isEditing = editingId === doubt._id;
            const canDelete = doubt.status === 'open' && (!doubt.replies || doubt.replies.length === 0);

            return (
              <div className="doubt-card" key={doubt._id}>
                <div className="doubt-header">
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <h3 className="doubt-title" style={{ marginBottom: 0 }}>
                        {doubt.title}
                      </h3>
                      {doubt._syncStatus === 'pending' && (
                        <span className="pwa-sync-badge-inline pwa-sync-badge-inline--pending">
                          Saved Locally · Pending Sync
                        </span>
                      )}
                    </div>
                    <div className="doubt-meta" style={{ marginTop: '4px' }}>
                      {doubt.subjectId && (
                        <span>
                          {doubt.subjectId.icon} {doubt.subjectId.name?.en}
                        </span>
                      )}
                      {doubt.subjectId && <span>·</span>}
                      <span>{new Date(doubt.createdAt).toLocaleDateString()}</span>
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <span className={`doubt-status ${doubt.status}`}>{doubt.status}</span>
                    {doubt.status !== 'closed' && !isEditing && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => startEdit(doubt)}
                      >
                        Edit
                      </button>
                    )}
                    {canDelete && !isEditing && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ color: 'var(--color-danger)' }}
                        onClick={() => void handleDeleteDoubt(doubt)}
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </div>

                {isEditing ? (
                  <div style={{ marginBottom: 'var(--space-4)' }}>
                    <div className="form-group">
                      <input
                        type="text"
                        className="form-input"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        maxLength={200}
                      />
                    </div>
                    <div className="form-group">
                      <textarea
                        className="form-input"
                        rows="3"
                        value={editDescription}
                        onChange={(e) => setEditDescription(e.target.value)}
                        maxLength={2000}
                      />
                    </div>
                    <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => void handleSaveEdit(doubt)}
                      >
                        Save Changes
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => setEditingId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="doubt-desc">{doubt.description}</div>
                )}

                {/* Replies */}
                <div className="replies-section">
                  {(doubt.replies || []).map((reply) => (
                    <div
                      className={`reply-item ${reply.userId?.role === 'teacher' ? 'teacher' : ''}`}
                      key={reply._id}
                    >
                      <div className="reply-header">
                        <span className={`reply-author ${reply.userId?.role === 'teacher' ? 'teacher' : ''}`}>
                          {reply.userId?.name || 'User'}{' '}
                          {reply.userId?.role === 'teacher' && '(Teacher)'}{' '}
                          {reply._syncStatus === 'pending' && (
                            <span className="pwa-sync-badge-inline pwa-sync-badge-inline--pending">
                              Pending
                            </span>
                          )}
                        </span>
                        <span className="reply-time">
                          {new Date(reply.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <div className="reply-text">{reply.text}</div>
                    </div>
                  ))}

                  {doubt.status !== 'closed' && (
                    <div className="reply-form">
                      <input
                        type="text"
                        className="form-input reply-input"
                        placeholder="Add a reply..."
                        value={replyText[doubt._id] || ''}
                        onChange={(e) => setReplyText({ ...replyText, [doubt._id]: e.target.value })}
                      />
                      <button
                        className="btn btn-primary"
                        onClick={() => void handleReply(doubt)}
                        disabled={replyingTo === doubt._id || !replyText[doubt._id]?.trim()}
                      >
                        Reply
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default Doubts;
