import { useOfflineQuery } from '../../hooks/useOfflineQuery';

function AdminDashboard() {
  const { data, loading, error } = useOfflineQuery('dashboard:admin', '/dashboard/admin', {
    entityType: 'dashboard',
  });

  if (loading) {
    return <div className="loader"><div className="spinner"></div></div>;
  }

  if (error || !data) {
    return (
      <div className="page-container">
        <div className="empty-state">
          <p>{error || 'Admin statistics are not cached offline yet.'}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="page-container">
      <div className="page-header">
        <h1>Admin Dashboard</h1>
        <p>Platform overview and statistics.</p>
      </div>
      
      <div className="dash-grid">
        <div className="card">
          <h3>👥 Users</h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-4)', justifyContent: 'space-around', marginTop: 'var(--space-4)' }}>
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: '2rem', fontWeight: 'bold', color: 'var(--color-primary)' }}>{data.users.students}</div>
              <div style={{ color: 'var(--color-text-muted)' }}>Students</div>
            </div>
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: '2rem', fontWeight: 'bold', color: 'var(--color-primary-dark)' }}>{data.users.teachers}</div>
              <div style={{ color: 'var(--color-text-muted)' }}>Teachers</div>
            </div>
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: '2rem', fontWeight: 'bold', color: 'var(--color-accent-dark)' }}>{data.users.parents}</div>
              <div style={{ color: 'var(--color-text-muted)' }}>Parents</div>
            </div>
          </div>
        </div>

        <div className="card">
          <h3>📚 Content</h3>
          <div style={{ display: 'flex', justifyContent: 'center', marginTop: 'var(--space-4)' }}>
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: '2rem', fontWeight: 'bold', color: 'var(--color-primary)' }}>{data.content.classes}</div>
              <div style={{ color: 'var(--color-text-muted)' }}>Classes</div>
            </div>
          </div>
        </div>

        <div className="card">
          <h3>📈 Engagement</h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-4)', justifyContent: 'space-around', marginTop: 'var(--space-4)' }}>
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: '2rem', fontWeight: 'bold', color: 'var(--color-accent)' }}>{data.engagement.platformPoints}</div>
              <div style={{ color: 'var(--color-text-muted)' }}>Total Points Earned</div>
            </div>
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: '2rem', fontWeight: 'bold', color: 'var(--color-success)' }}>{data.engagement.recentAttempts}</div>
              <div style={{ color: 'var(--color-text-muted)' }}>Quizzes (30 Days)</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default AdminDashboard;
