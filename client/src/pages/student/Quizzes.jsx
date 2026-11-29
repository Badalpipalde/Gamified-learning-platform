import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../services/api';
import { fetchWithOfflineCache } from '../../services/offlineApi';
import {
  getOfflineQuizAttempts,
  getOfflineQuizIds,
  prefetchSubjectQuizzes,
} from '../../offline/offlineStorage';
import { getActiveOwnerId } from '../../offline/db';
import { getCached, setCached } from '../../utils/cache';
import '../../assets/styles/pages/quiz.css';

function LevelDots({ level }) {
  return (
    <div className="level-dots">
      {[1, 2, 3, 4, 5].map((d) => (
        <span key={d} className={`level-dot ${d <= level ? 'filled' : ''}`} />
      ))}
    </div>
  );
}

function Quizzes() {
  const cachedSubjects = getCached('quizzes:subjects', 120_000);
  const cachedSelected = getCached('quizzes:selectedSubject', 120_000)?.data || null;
  const initialQuizzes = cachedSelected
    ? getCached(`quizzes:list:${cachedSelected.slug}`, 60_000)?.data || []
    : [];

  const [subjects, setSubjects] = useState(cachedSubjects?.data || []);
  const [selectedSubject, setSelectedSubject] = useState(cachedSelected);
  const [quizzes, setQuizzes] = useState(initialQuizzes);
  const [offlineIds, setOfflineIds] = useState(() => new Set());
  const [pendingQuizIds, setPendingQuizIds] = useState(() => new Set());
  const [loading, setLoading] = useState(!cachedSubjects?.data);
  const [quizLoading, setQuizLoading] = useState(false);
  const navigate = useNavigate();

  const refreshOfflineBadges = useCallback(async (quizList) => {
    const ownerId = getActiveOwnerId();
    if (!ownerId || !Array.isArray(quizList) || quizList.length === 0) return;

    const [readySet, localAttempts] = await Promise.all([
      getOfflineQuizIds(
        quizList.map((q) => q._id),
        ownerId
      ),
      getOfflineQuizAttempts(ownerId),
    ]);
    setOfflineIds(readySet);
    setPendingQuizIds(
      new Set(localAttempts.filter((a) => a.syncStatus === 'pending').map((a) => a.quizId))
    );
  }, []);

  const loadQuizzesForSubject = useCallback(
    async (subject, showSpinner = false) => {
      const cacheKey = `quizzes:list:${subject.slug}`;
      if (showSpinner && !getCached(cacheKey, 60_000)?.data) {
        setQuizLoading(true);
      }

      try {
        const result = await fetchWithOfflineCache(cacheKey, `/quizzes?subject=${subject.slug}`, {
          entityType: 'quizList',
          onHydrate: (cachedList) => {
            setQuizzes(cachedList);
            setQuizLoading(false);
          },
        });
        setQuizzes(result.data);
        await refreshOfflineBadges(result.data);

        // Gently prefetch uncached quiz questions for offline airplane-mode play
        if (!result.offline && navigator.onLine && Array.isArray(result.data)) {
          void prefetchSubjectQuizzes(result.data, (id) =>
            api.get(`/quizzes/${id}`).then((r) => r.data)
          ).then(() => refreshOfflineBadges(result.data));
        }
      } catch (err) {
        console.error('Failed to load quizzes:', err);
      } finally {
        setQuizLoading(false);
      }
    },
    [refreshOfflineBadges]
  );

  useEffect(() => {
    let active = true;

    const init = async () => {
      try {
        const res = await fetchWithOfflineCache('quizzes:subjects', '/quizzes/subjects', {
          entityType: 'subjectList',
          maxAgeMs: 120_000,
          onHydrate: (cachedData) => {
            if (active) {
              setSubjects(cachedData);
              setLoading(false);
            }
          },
        });
        if (active) setSubjects(res.data);
      } catch (err) {
        console.error('Failed to load subjects:', err);
      } finally {
        if (active) setLoading(false);
      }

      if (selectedSubject && active) {
        await loadQuizzesForSubject(selectedSubject, false);
      }
    };

    const t = setTimeout(() => {
      if (active) void init();
    }, 0);

    const onSynced = () => {
      if (selectedSubject) {
        void loadQuizzesForSubject(selectedSubject, false);
      }
    };
    window.addEventListener('vq:sync-updated', onSynced);
    return () => {
      active = false;
      clearTimeout(t);
      window.removeEventListener('vq:sync-updated', onSynced);
    };
  }, [selectedSubject, loadQuizzesForSubject]);

  const selectSubject = async (subject) => {
    setSelectedSubject(subject);
    setCached('quizzes:selectedSubject', subject);
    await loadQuizzesForSubject(subject, true);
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
        <h1>Quizzes</h1>
        <p>Pick a subject and test your knowledge — saved quizzes work offline too.</p>
      </div>

      {/* Subject cards */}
      <div className="subjects-grid">
        {subjects.map((s) => (
          <button
            key={s._id}
            className={`subject-card ${selectedSubject?._id === s._id ? 'active' : ''}`}
            onClick={() => selectSubject(s)}
          >
            <div className="subject-card-icon">{s.icon}</div>
            <div className="subject-card-name">{s.name.en}</div>
          </button>
        ))}
      </div>

      {/* Quiz list */}
      {selectedSubject && (
        <div style={{ marginTop: 'var(--space-8)' }}>
          <h2 style={{ marginBottom: 'var(--space-4)' }}>
            {selectedSubject.icon} {selectedSubject.name.en}
          </h2>

          {quizLoading ? (
            <div className="loader">
              <div className="spinner"></div>
            </div>
          ) : quizzes.length === 0 ? (
            <div className="empty-state">
              <p>No quizzes available for this subject yet.</p>
            </div>
          ) : (
            <div className="quiz-list">
              {quizzes.map((q) => {
                const isOfflineReady = offlineIds.has(q._id);
                const hasPendingAttempt = pendingQuizIds.has(q._id);
                return (
                  <div className="quiz-row" key={q._id}>
                    <div className="quiz-row-info">
                      <div className="quiz-row-title" style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span>{q.title.en}</span>
                        {isOfflineReady && (
                          <span className="pwa-sync-badge-inline pwa-sync-badge-inline--offline">
                            Offline Ready ✓
                          </span>
                        )}
                        {hasPendingAttempt && (
                          <span className="pwa-sync-badge-inline pwa-sync-badge-inline--pending">
                            Pending Sync
                          </span>
                        )}
                      </div>
                      <div className="quiz-row-meta">
                        <LevelDots level={q.level} />
                        <span>Level {q.level}</span>
                        <span>·</span>
                        <span>{q.questionCount} questions</span>
                      </div>
                    </div>
                    <div className="quiz-row-score">
                      {q.attempted && (
                        <div className="score-text">
                          Best: {q.bestScore}/{q.bestTotal}
                        </div>
                      )}
                      <button
                        className="btn btn-primary btn-sm"
                        onClick={() => navigate(`/student/quiz/${q._id}`)}
                      >
                        {q.attempted ? 'Retry' : 'Start'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default Quizzes;
