import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import Confetti from 'react-confetti';
import api from '../../services/api';
import { fetchWithOfflineCache, isNetworkOfflineError } from '../../services/offlineApi';
import { saveOfflineQuizAttempt } from '../../offline/offlineStorage';
import { enqueueOperation } from '../../offline/syncQueue';
import { getActiveOwnerId } from '../../offline/db';
import { markServerUnreachable } from '../../offline/networkStatus';
import { invalidateCache } from '../../utils/cache';
import OfflineFallback from '../../components/pwa/OfflineFallback';
import '../../assets/styles/pages/quiz.css';

const LETTERS = ['A', 'B', 'C', 'D'];

function useViewportSize() {
  const [size, setSize] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 375,
    height: typeof window !== 'undefined' ? window.innerHeight : 667,
  }));

  useEffect(() => {
    const onResize = () => setSize({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  return size;
}

function QuizPlay() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { width, height } = useViewportSize();

  const [quiz, setQuiz] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [offlineMissing, setOfflineMissing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [results, setResults] = useState(null);
  const [queuedResults, setQueuedResults] = useState(null);
  const [startTime] = useState(() => Date.now());

  useEffect(() => {
    let active = true;
    const fetchQuiz = async () => {
      try {
        const res = await fetchWithOfflineCache(`quiz:${id}`, `/quizzes/${id}`, {
          entityType: 'quizDetail',
          maxAgeMs: 5 * 60_000,
          onHydrate: (cachedData) => {
            if (!active || !cachedData) return;
            setQuiz(cachedData.quiz);
            setQuestions(cachedData.questions || []);
            setAnswers((prev) =>
              prev.length === (cachedData.questions || []).length
                ? prev
                : new Array((cachedData.questions || []).length).fill(-1)
            );
            setLoading(false);
          },
        });
        if (!active) return;
        setQuiz(res.data.quiz);
        setQuestions(res.data.questions || []);
        setAnswers((prev) =>
          prev.length === (res.data.questions || []).length
            ? prev
            : new Array((res.data.questions || []).length).fill(-1)
        );
        setOfflineMissing(false);
      } catch (err) {
        console.error('Failed to fetch quiz:', err);
        if (active && isNetworkOfflineError(err)) {
          setOfflineMissing(true);
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void fetchQuiz();
    return () => {
      active = false;
    };
  }, [id]);

  const selectOption = (optionIdx) => {
    const updated = [...answers];
    updated[currentIdx] = optionIdx;
    setAnswers(updated);
  };

  const queueAttemptOffline = async (timeTaken) => {
    const ownerId = getActiveOwnerId();
    const localId = `attempt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    await saveOfflineQuizAttempt(
      {
        localId,
        quizId: id,
        quizTitle: quiz?.title?.en || 'Quiz',
        answers,
        timeTaken,
        syncStatus: 'pending',
      },
      ownerId
    );

    await enqueueOperation({
      ownerId,
      entityType: 'attempt',
      actionLabel: `Submit Quiz: ${quiz?.title?.en || id}`,
      method: 'POST',
      url: '/attempts',
      payload: { quizId: id, answers, timeTaken },
      tempId: localId,
      invalidatePrefixes: ['dashboard:', 'quizzes:list:', 'leaderboard:'],
    });

    invalidateCache('dashboard:');
    invalidateCache('quizzes:list:');

    setQueuedResults({
      localId,
      quizTitle: quiz?.title?.en || 'Quiz',
      totalQuestions: questions.length,
      answeredCount: answers.filter((a) => a >= 0).length,
      timeTaken,
      answers: [...answers],
    });
  };

  const handleSubmit = async () => {
    const unanswered = answers.filter((a) => a === -1).length;
    if (unanswered > 0) {
      if (!window.confirm(`You have ${unanswered} unanswered question(s). Submit anyway?`)) {
        return;
      }
    }

    setSubmitting(true);
    const timeTaken = Math.floor((Date.now() - startTime) / 1000);

    try {
      if (!navigator.onLine) {
        await queueAttemptOffline(timeTaken);
        return;
      }

      const opKey =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `op_${Date.now()}`;

      const { data } = await api.post(
        '/attempts',
        { quizId: id, answers, timeTaken },
        { headers: { 'X-Idempotency-Key': opKey }, skipAuthRedirect: true }
      );
      invalidateCache('dashboard:');
      invalidateCache('quizzes:list:');
      invalidateCache('leaderboard:');
      setResults(data);
    } catch (err) {
      if (isNetworkOfflineError(err) || err.response?.status >= 500) {
        markServerUnreachable();
        await queueAttemptOffline(timeTaken);
      } else if (err.response?.status === 401) {
        // Token expired while user was taking the quiz -> queue attempt locally so answers aren't lost!
        await queueAttemptOffline(timeTaken);
      } else {
        alert(err.response?.data?.message || 'Failed to submit quiz');
      }
    } finally {
      setSubmitting(false);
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

  if (offlineMissing) {
    return (
      <OfflineFallback
        title="Quiz not downloaded for offline use"
        message="Open a subject in Quizzes while online once to download its questions onto this device."
        onRetry={() => window.location.reload()}
      />
    );
  }

  if (!quiz || questions.length === 0) {
    return (
      <div className="page-container">
        <div className="empty-state">
          <p>Quiz not found or has no questions.</p>
          <button className="btn btn-primary" onClick={() => navigate('/student/quizzes')}>
            Back to Quizzes
          </button>
        </div>
      </div>
    );
  }

  // ---- OFFLINE QUEUED VIEW ----
  if (queuedResults) {
    return (
      <div className="page-container quiz-play">
        <div className="results-card">
          <div className="badge badge-warning" style={{ marginBottom: 'var(--space-4)' }}>
            Saved Locally · Waiting for Sync
          </div>
          <h2 style={{ marginBottom: 'var(--space-2)' }}>{queuedResults.quizTitle}</h2>
          <p style={{ color: 'var(--color-text-secondary)', marginBottom: 'var(--space-5)' }}>
            Your answers ({queuedResults.answeredCount}/{queuedResults.totalQuestions}) are safely
            stored in this device&apos;s offline queue. When you reconnect, VidyaQuest will
            automatically grade your attempt, award points, and update streaks.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)', justifyContent: 'center' }}>
            <button className="btn btn-primary" onClick={() => navigate('/student/quizzes')}>
              Back to Quizzes
            </button>
            <button className="btn btn-outline" onClick={() => navigate('/student')}>
              Dashboard
            </button>
          </div>
        </div>

        <div className="results-review">
          <h3 style={{ marginBottom: 'var(--space-4)' }}>Submitted Selections</h3>
          {questions.map((q, i) => (
            <div className="review-item" key={q._id || i}>
              <div className="review-question">
                {i + 1}. {q.text?.en || 'Question'}
              </div>
              <div className="review-answer">
                Selected:{' '}
                {queuedResults.answers[i] >= 0
                  ? `${LETTERS[queuedResults.answers[i]]}. ${q.options?.[queuedResults.answers[i]]?.en || ''}`
                  : 'Unanswered'}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // ---- ONLINE GRADED RESULTS VIEW ----
  if (results) {
    const { attempt, results: reviewItems, streak, streakBonus, totalPoints, level, newBadges } = results;
    const pct = Math.round((attempt.score / attempt.totalQuestions) * 100);
    const ringClass = pct >= 80 ? 'good' : pct >= 50 ? 'ok' : 'poor';

    return (
      <div className="page-container quiz-play">
        <Confetti width={width} height={height} recycle={false} numberOfPieces={500} gravity={0.15} />
        <div className="results-card">
          <div className={`results-score-ring ${ringClass}`}>
            <span className="results-score-value">{pct}%</span>
          </div>
          <div className="results-score-label">
            {attempt.score} out of {attempt.totalQuestions} correct
          </div>

          <div className="results-stats">
            <div>
              <div className="results-stat-value" style={{ color: 'var(--color-accent-dark)' }}>
                +{attempt.pointsEarned}
              </div>
              <div className="results-stat-label">Points earned</div>
            </div>
            <div>
              <div className="results-stat-value">{streak}</div>
              <div className="results-stat-label">Day streak</div>
            </div>
            <div>
              <div className="results-stat-value">Lv.{level}</div>
              <div className="results-stat-label">{totalPoints} pts total</div>
            </div>
          </div>

          {streakBonus > 0 && (
            <div className="badge badge-accent" style={{ marginBottom: 'var(--space-4)' }}>
              🔥 Streak bonus: +{streakBonus} points!
            </div>
          )}

          {newBadges && newBadges.length > 0 && (
            <div className="results-badges">
              {newBadges.map((b) => (
                <div className="results-badge" key={b._id}>
                  {b.icon} {b.name.en}
                </div>
              ))}
            </div>
          )}

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)', justifyContent: 'center' }}>
            <button className="btn btn-primary" onClick={() => navigate('/student/quizzes')}>
              More Quizzes
            </button>
            <button className="btn btn-outline" onClick={() => navigate('/student/leaderboard')}>
              Leaderboard
            </button>
          </div>
        </div>

        {/* Review answers */}
        <div className="results-review">
          <h3 style={{ marginBottom: 'var(--space-4)' }}>Review Answers</h3>
          {reviewItems.map((r, i) => (
            <div className={`review-item ${r.correct ? 'correct' : 'wrong'}`} key={i}>
              <div className="review-question">
                {i + 1}. {questions[i]?.text?.en || 'Question'}
              </div>
              <div className="review-answer">
                Your answer: {LETTERS[r.selected] || '—'}{' '}
                {r.correct ? '✓' : `✗ (Correct: ${LETTERS[r.correctIndex]})`}
              </div>
              {r.explanation?.en && (
                <div className="review-answer" style={{ marginTop: 'var(--space-1)', fontStyle: 'italic' }}>
                  {r.explanation.en}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  }

  // ---- QUIZ PLAY VIEW ----
  const question = questions[currentIdx];
  const progress = ((currentIdx + 1) / questions.length) * 100;

  return (
    <div className="page-container quiz-play">
      <div className="quiz-play-header">
        <button className="btn btn-ghost btn-sm" onClick={() => navigate('/student/quizzes')}>
          ← Back
        </button>
        <span style={{ fontSize: 'var(--font-size-sm)', color: 'var(--color-text-muted)' }}>
          {quiz.title.en}
        </span>
      </div>

      <div className="quiz-play-progress">
        <div className="quiz-play-progress-bar" style={{ width: `${progress}%` }} />
      </div>

      <div className="quiz-play-question-num">
        Question {currentIdx + 1} of {questions.length}
      </div>

      <div className="quiz-play-question-text">{question.text.en}</div>

      <div className="quiz-play-options">
        {question.options.map((opt, i) => (
          <button
            key={i}
            className={`quiz-option ${answers[currentIdx] === i ? 'selected' : ''}`}
            onClick={() => selectOption(i)}
          >
            <span className="quiz-option-letter">{LETTERS[i]}</span>
            <span>{opt.en}</span>
          </button>
        ))}
      </div>

      <div className="quiz-play-nav">
        <button
          className="btn btn-ghost"
          disabled={currentIdx === 0}
          onClick={() => setCurrentIdx(currentIdx - 1)}
        >
          ← Previous
        </button>

        {currentIdx < questions.length - 1 ? (
          <button className="btn btn-primary" onClick={() => setCurrentIdx(currentIdx + 1)}>
            Next →
          </button>
        ) : (
          <button className="btn btn-accent" onClick={handleSubmit} disabled={submitting}>
            {submitting ? 'Submitting...' : 'Submit Quiz'}
          </button>
        )}
      </div>
    </div>
  );
}

export default QuizPlay;
