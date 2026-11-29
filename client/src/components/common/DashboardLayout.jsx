import { useState } from 'react';
import { NavLink, Outlet, useNavigate, useLocation } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import ErrorBoundary from './ErrorBoundary';
import NetworkIndicator from '../pwa/NetworkIndicator';
import OfflineBanner from '../pwa/OfflineBanner';
import SyncIndicator from '../pwa/SyncIndicator';
import { InstallAppButton } from '../pwa/InstallPrompt';
import logo from '../../img/logo.png';
import '../../assets/styles/components/pwa.css';
import {
  LayoutDashboard,
  FileEdit,
  Gamepad2,
  Bot,
  Trophy,
  HelpCircle,
  Link as LinkIcon,
  Code,
  Users,
  GraduationCap,
  School,
  BookOpen,
  Sun,
  Moon,
  X,
} from 'lucide-react';

// Navigation configs per role (aligned strictly with registered routes in App.jsx)
const navConfig = {
  student: [
    { label: 'Dashboard', path: '/student', icon: <LayoutDashboard size={20} />, end: true },
    { label: 'Quizzes', path: '/student/quizzes', icon: <FileEdit size={20} /> },
    { label: 'Coding', path: '/student/coding', icon: <Code size={20} /> },
    { label: 'Mini Games', path: '/student/games', icon: <Gamepad2 size={20} /> },
    { label: 'Buzz AI', path: '/student/buzz-ai', icon: <Bot size={20} /> },
    { label: 'Leaderboard', path: '/student/leaderboard', icon: <Trophy size={20} /> },
    { label: 'Messages', path: '/student/doubts', icon: <HelpCircle size={20} /> },
    { label: 'Link Parent', path: '/student/link', icon: <LinkIcon size={20} /> },
  ],
  parent: [
    { label: 'Dashboard', path: '/parent', icon: <LayoutDashboard size={20} />, end: true },
    { label: 'Messages', path: '/parent/doubts', icon: <HelpCircle size={20} /> },
    { label: 'Link Child', path: '/parent/link', icon: <LinkIcon size={20} /> },
  ],
  teacher: [
    { label: 'Dashboard', path: '/teacher', icon: <LayoutDashboard size={20} />, end: true },
    { label: 'Students', path: '/teacher/students', icon: <Users size={20} /> },
    { label: 'Doubts', path: '/teacher/doubts', icon: <HelpCircle size={20} /> },
  ],
  admin: [
    { label: 'Dashboard', path: '/admin', icon: <LayoutDashboard size={20} />, end: true },
    { label: 'Teachers', path: '/admin/teachers', icon: <GraduationCap size={20} /> },
    { label: 'Classes', path: '/admin/classes', icon: <School size={20} /> },
    { label: 'Subjects', path: '/admin/subjects', icon: <BookOpen size={20} /> },
    { label: 'Quizzes', path: '/admin/quizzes', icon: <FileEdit size={20} /> },
  ],
};

function DashboardLayout() {
  const { user, logout } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [syncModalOpen, setSyncModalOpen] = useState(false);

  const links = navConfig[user?.role] || [];
  const initials = user?.name
    ? user.name
        .split(' ')
        .map((w) => w[0])
        .join('')
        .toUpperCase()
        .slice(0, 2)
    : '?';

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const closeSidebar = () => setSidebarOpen(false);

  return (
    <div className="layout">
      {/* Mobile overlay */}
      <div
        className={`sidebar-overlay ${sidebarOpen ? 'visible' : ''}`}
        onClick={closeSidebar}
      />

      {/* Sidebar */}
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="sidebar-mobile-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <div className="sidebar-brand-logo">
              <img src={logo} alt="VidyaQuest" decoding="async" width="34" height="34" />
            </div>
            <span className="sidebar-brand-name">VidyaQuest</span>
          </div>
          <button
            className="sidebar-close-btn"
            onClick={closeSidebar}
            aria-label="Close sidebar"
          >
            <X size={20} />
          </button>
        </div>

        <nav className="sidebar-nav">
          <div className="sidebar-section-label">Main Menu</div>
          {links.map((link) => (
            <NavLink
              key={link.path}
              to={link.path}
              end={link.end}
              className={({ isActive }) =>
                `sidebar-link ${isActive ? 'active' : ''}`
              }
              onClick={closeSidebar}
            >
              <span className="sidebar-link-icon">{link.icon}</span>
              {link.label}
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-footer" style={{ display: 'none' }} />
      </aside>

      {/* Top navbar */}
      <header className="navbar">
        <div className="navbar-left">
          <button
            className="navbar-toggle"
            onClick={() => setSidebarOpen(!sidebarOpen)}
            aria-label="Toggle sidebar"
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="4" x2="20" y1="12" y2="12"/><line x1="4" x2="20" y1="6" y2="6"/><line x1="4" x2="20" y1="18" y2="18"/></svg>
          </button>

          <div className="sidebar-brand-logo">
            <img src={logo} alt="VidyaQuest" decoding="async" width="34" height="34" />
          </div>
          <span className="sidebar-brand-name">VidyaQuest</span>
        </div>

        <div className="navbar-actions">
          <InstallAppButton compact />
          <NetworkIndicator onOpenSync={() => setSyncModalOpen(true)} />

          <button
            type="button"
            className="navbar-theme-btn"
            onClick={toggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {isDark ? <Sun size={18} /> : <Moon size={18} />}
          </button>

          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <button
              onClick={() => setProfileOpen(!profileOpen)}
              className="navbar-profile-btn"
              aria-label="Account menu"
            >
              <div className="sidebar-avatar">{initials}</div>
              <div className="navbar-user-meta">
                <span className="navbar-user-name">{user?.name || 'User'}</span>
                <span className="navbar-user-email">{user?.email || ''}</span>
              </div>
            </button>

            {profileOpen && (
              <div className="navbar-profile-dropdown">
                <div style={{ padding: 'var(--space-2) var(--space-3)', borderBottom: '1px solid var(--color-border-light)', marginBottom: 'var(--space-2)' }}>
                  <div style={{ fontWeight: 'var(--font-weight-semibold)', fontSize: 'var(--font-size-sm)' }}>{user?.name}</div>
                  <div style={{ fontSize: '12px', color: 'var(--color-text-muted)', wordBreak: 'break-all' }}>{user?.email}</div>
                </div>
                {user?.role === 'student' && (
                  <button
                    onClick={() => { setProfileOpen(false); navigate('/student/profile'); }}
                    style={{ width: '100%', textAlign: 'left', padding: 'var(--space-2) var(--space-3)', background: 'none', border: 'none', cursor: 'pointer', fontSize: 'var(--font-size-sm)', borderRadius: 'var(--radius-sm)' }}
                    onMouseOver={(e) => e.currentTarget.style.backgroundColor = 'var(--color-surface-raised)'}
                    onMouseOut={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                  >
                    Your Profile
                  </button>
                )}
                <button
                  onClick={handleLogout}
                  style={{ width: '100%', textAlign: 'left', padding: 'var(--space-2) var(--space-3)', background: 'none', border: 'none', cursor: 'pointer', fontSize: 'var(--font-size-sm)', borderRadius: 'var(--radius-sm)', color: 'var(--color-danger)' }}
                  onMouseOver={(e) => e.currentTarget.style.backgroundColor = 'var(--color-danger-bg)'}
                  onMouseOut={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                >
                  Sign Out
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main content */}
      <main className="layout-main">
        <OfflineBanner onOpenSync={() => setSyncModalOpen(true)} />

        <div className="layout-content-card">
          <ErrorBoundary key={`eb:${location.pathname}`}>
            <AnimatePresence mode="wait">
              <motion.div
                key={location.pathname}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.2 }}
                style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}
              >
                <div style={{ flex: 1, overflowY: 'auto' }}>
                  <Outlet />
                </div>
              </motion.div>
            </AnimatePresence>
          </ErrorBoundary>
        </div>
      </main>

      <SyncIndicator isOpen={syncModalOpen} onClose={() => setSyncModalOpen(false)} />
    </div>
  );
}

export default DashboardLayout;
