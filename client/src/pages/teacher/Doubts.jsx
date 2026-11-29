import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../../context/AuthContext';
import { fetchWithOfflineCache, mutateOfflineFirst } from '../../services/offlineApi';
import { getCached } from '../../utils/cache';
import '../../assets/styles/pages/doubts.css';

function makeTempId(prefix = 'temp_reply') {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function TeacherDoubts() {
  const { user } = useAuth();
  const cached = getCached('doubts:teacher', 60_000);
  const [doubts, setDoubts] = useState(cached?.data || []);
  const [loading, setLoading] = useState(!cached?.data);
  const [infoMsg, setInfoMsg] = useState('');

  // Reply state (doubtId -> text)
  const [replyText, setReplyText] = useState({});
  const [replyingTo, setReplyingTo] = useState(null);

  const fetchDoubts = useCallback(async () => {
    try {
      const res = await fetchWithOfflineCache('doubts:teacher', '/doubts/teacher', {
        entityType: 'doubtList',
        onHydrate: (cachedData) => {
          setDoubts(cachedData);
          setLoading(false);
        },
      });
      setDoubts(res.data);
    } catch (err) {
      console.error('Failed to fetch doubts', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void fetchDoubts(), 0);
    const onSynced = () => void fetchDoubts();
    window.addEventListener('vq:sync-updated', onSynced);
    return () => {
      clearTimeout(t);
      window.removeEventListener('vq:sync-updated', onSynced);
    };
  }, [fetchDoubts]);

  const handleReply = async (doubt) => {
    const doubtId = doubt._id;
    const text = replyText[doubtId];
    if (!text || !text.trim()) return;

    const cleanText = text.trim();
    const tempReplyId = makeTempId();
    setReplyingTo(doubtId);
    setInfoMsg('');

    try {
      const optimisticReply = {
        _id: tempReplyId,
        _tempId: tempReplyId,
        _syncStatus: 'pending',
        userId: { _id: user?._id, name: user?.name || 'You', role: 'teacher' },
        text: cleanText,
        createdAt: new Date().toISOString(),
      };

      const res = await mutateOfflineFirst({
        entityType: 'doubt_reply',
        actionLabel: `Teacher Reply: ${doubt.title.slice(0, 28)}`,
        method: 'POST',
        url: `/doubts/${doubtId}/replies`,
        payload: { text: cleanText },
        tempId: tempReplyId,
        tempIdRef: doubtId,
        cacheKey: 'doubts:teacher',
        invalidatePrefixes: ['doubts:'],
        defaultCacheValue: doubts,
        optimisticUpdate: (prev) =>
          (Array.isArray(prev) ? prev : []).map((d) =>
            d._id === doubtId
              ? {
                  ...d,
                  status: 'answered',
                  _syncStatus: 'pending',
                  replies: [...(d.replies || []), optimisticReply],
                }
              : d
          ),
      });

      if (Array.isArray(res.data)) setDoubts(res.data);
      setReplyText((prev) => ({ ...prev, [doubtId]: '' }));
      if (res.queued) {
        setInfoMsg('Reply saved locally — will sync automatically.');
      }
    } catch (err) {
      alert(err.response?.data?.message || err.message || 'Failed to send reply');
    } finally {
      setReplyingTo(null);
    }
  };

  const handleStatusChange = async (doubt, newStatus) => {
    setInfoMsg('');
    try {
      const res = await mutateOfflineFirst({
        entityType: 'doubt_status',
        actionLabel: `Update Doubt Status (${newStatus}): ${doubt.title.slice(0, 24)}`,
        method: 'PATCH',
        url: `/doubts/${doubt._id}/status`,
        payload: { status: newStatus },
        expectedUpdatedAt: doubt._syncStatus ? null : doubt.updatedAt,
        tempIdRef: doubt._id,
        cacheKey: 'doubts:teacher',
        invalidatePrefixes: ['doubts:'],
        defaultCacheValue: doubts,
        optimisticUpdate: (prev) =>
          (Array.isArray(prev) ? prev : []).map((d) =>
            d._id === doubt._id ? { ...d, status: newStatus, _syncStatus: 'pending' } : d
          ),
      });

      if (Array.isArray(res.data)) setDoubts(res.data);
      if (res.queued) {
        setInfoMsg('Status change saved offline — queued for sync.');
      }
    } catch (err) {
      alert(err.response?.data?.message || err.message || 'Failed to update status');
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
      <div className="page-header">
        <h1>Student Doubts</h1>
        <p>Answer questions from students in your classes.</p>
      </div>

      {infoMsg && (
        <div className="badge badge-warning" style={{ marginBottom: 'var(--space-4)', width: '100%' }}>
          {infoMsg}
        </div>
      )}

      {doubts.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">👍</div>
          <p>No doubts to answer! Your students are doing great.</p>
        </div>
      ) : (
        <div className="doubts-container">
          {doubts.map((doubt) => (
            <div className="doubt-card" key={doubt._id}>
              <div className="doubt-header">
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <h3 className="doubt-title" style={{ marginBottom: 0 }}>
                      {doubt.title}
                    </h3>
                    {doubt._syncStatus === 'pending' && (
                      <span className="pwa-sync-badge-inline pwa-sync-badge-inline--pending">
                        Pending Sync
                      </span>
                    )}
                  </div>
                  <div className="doubt-meta" style={{ marginTop: '4px' }}>
                    <span style={{ fontWeight: '500', color: 'var(--color-text)' }}>
                      {doubt.studentId?.name}{' '}
                      {doubt.studentId?.rollNo ? `(Roll: ${doubt.studentId.rollNo})` : ''}
                    </span>
                    <span>·</span>
                    {doubt.subjectId && (
                      <span>
                        {doubt.subjectId.icon} {doubt.subjectId.name?.en}
                      </span>
                    )}
                    {doubt.subjectId && <span>·</span>}
                    <span>{new Date(doubt.createdAt).toLocaleDateString()}</span>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
                  <select
                    className="form-input"
                    style={{
                      padding: '4px 8px',
                      fontSize: 'var(--font-size-sm)',
                      minHeight: 'unset',
                      width: 'auto',
                    }}
                    value={doubt.status}
                    onChange={(e) => void handleStatusChange(doubt, e.target.value)}
                  >
                    <option value="open">Open</option>
                    <option value="answered">Answered</option>
                    <option value="closed">Closed</option>
                  </select>
                </div>
              </div>

              <div className="doubt-desc">{doubt.description}</div>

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
                        {reply.userId?.role === 'teacher' && '(You)'}{' '}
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
                      placeholder="Type your answer..."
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
          ))}
        </div>
      )}
    </div>
  );
}

export default TeacherDoubts;
