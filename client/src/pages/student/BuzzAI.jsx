import { useState, useRef, useEffect } from 'react';
import { motion } from 'framer-motion';
import api from '../../services/api';
import { useTheme } from '../../context/ThemeContext';
import { useNetworkStatus } from '../../hooks/useNetworkStatus';
import buzzImg from '../../img/buzz.webp';
import bgImg from '../../img/bg.webp';
import '../../assets/styles/pages/games.css';

function BuzzAI() {
  const { isDark } = useTheme();
  const net = useNetworkStatus();
  const isOnline = net.browserOnline && net.serverReachable;
  const [messages, setMessages] = useState([
    { role: 'assistant', content: 'Anant se bhi aage! Hi there space ranger! I am Buzz Lightyear. What would you like to learn about today?' }
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const focusInput = () => {
    inputRef.current?.focus({ preventScroll: true });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!input.trim() || loading) {
      focusInput();
      return;
    }

    if (!isOnline) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: '[OFFLINE] Buzz AI requires an active internet connection to contact Star Command.',
        },
      ]);
      focusInput();
      return;
    }

    const userMessage = { role: 'user', content: input };
    setMessages((prev) => [...prev, userMessage]);
    setInput('');
    setLoading(true);
    focusInput();

    try {
      // Send chat history to backend
      const response = await api.post('/chat', {
        messages: [...messages, userMessage]
      });
      
      setMessages((prev) => [...prev, { role: 'assistant', content: response.data.reply }]);
    } catch (error) {
      let errorMsg = error.response?.data?.error || 'Star Command is currently offline. Please try again later!';
      
      if (errorMsg === 'inappropriate_content') {
        errorMsg = 'Whoa there, Space Ranger! That kind of language is strictly prohibited by Star Command!';
      }
      
      setMessages((prev) => [...prev, { role: 'assistant', content: `[SYSTEM ALERT] ${errorMsg}` }]);
      console.error("Chat error:", error);
    } finally {
      setLoading(false);
      requestAnimationFrame(() => {
        if (document.activeElement === document.body) {
          focusInput();
        }
      });
    }
  };

  return (
    <div className="buzz-page">
      <div className="buzz-header">
        <div
          className="buzz-avatar"
          style={{ backgroundImage: `url("${buzzImg}")` }}
        />
        <div>
          <h1 className="buzz-title">Buzz AI</h1>
          <p className="buzz-subtitle">Star Command Educational Assistant</p>
        </div>
      </div>

      <div
        className="buzz-chat-box"
        style={{
          backgroundImage: isDark
            ? `linear-gradient(rgba(15, 23, 42, 0.82), rgba(15, 23, 42, 0.82)), url("${bgImg}")`
            : `linear-gradient(rgba(255, 255, 255, 0.40), rgba(255, 255, 255, 0.40)), url("${bgImg}")`,
        }}
      >
        {/* Messages Area */}
        <div className="buzz-messages">
          {messages.map((msg, index) => (
            <motion.div
              key={index}
              initial={{ opacity: 0, y: 20, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.3 }}
              style={{
                display: 'flex',
                justifyContent: msg.role === 'user' ? 'flex-end' : 'flex-start',
                width: '100%',
                gap: '10px'
              }}
            >
              {msg.role === 'assistant' && (
                <div style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '50%',
                  backgroundColor: 'var(--color-surface)',
                  backgroundImage: `url("${buzzImg}")`,
                  backgroundSize: 'cover',
                  backgroundPosition: 'top center',
                  border: '2px solid #6200ea',
                  flexShrink: 0
                }} />
              )}
              <div
                className="buzz-bubble"
                style={{
                  borderRadius: msg.role === 'user' ? '20px 20px 0 20px' : '20px 20px 20px 0',
                  backgroundColor: msg.role === 'user' ? '#6200ea' : 'var(--color-surface)',
                  color: msg.role === 'user' ? '#ffffff' : 'var(--color-text)',
                  border: msg.role === 'assistant' ? '2px solid #aeea00' : 'none',
                  position: 'relative'
                }}
              >
                {msg.content}
              </div>
            </motion.div>
          ))}
          {loading && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              style={{ display: 'flex', justifyContent: 'flex-start', gap: '10px' }}
            >
              <div style={{
                width: '36px',
                height: '36px',
                borderRadius: '50%',
                backgroundColor: 'var(--color-surface)',
                backgroundImage: `url("${buzzImg}")`,
                backgroundSize: 'cover',
                backgroundPosition: 'top center',
                border: '2px solid #6200ea',
                flexShrink: 0
              }} />
              <div style={{ padding: '12px 20px', borderRadius: '20px 20px 20px 0', backgroundColor: 'var(--color-surface)', border: '2px solid #aeea00', color: 'var(--color-text-secondary)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                <motion.span animate={{ y: [0, -5, 0] }} transition={{ repeat: Infinity, duration: 0.6, delay: 0 }} style={{ width: '6px', height: '6px', backgroundColor: 'var(--color-accent)', borderRadius: '50%' }} />
                <motion.span animate={{ y: [0, -5, 0] }} transition={{ repeat: Infinity, duration: 0.6, delay: 0.2 }} style={{ width: '6px', height: '6px', backgroundColor: 'var(--color-accent)', borderRadius: '50%' }} />
                <motion.span animate={{ y: [0, -5, 0] }} transition={{ repeat: Infinity, duration: 0.6, delay: 0.4 }} style={{ width: '6px', height: '6px', backgroundColor: 'var(--color-accent)', borderRadius: '50%' }} />
              </div>
            </motion.div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Input Area */}
        <div className="buzz-input-bar">
          <form onSubmit={handleSubmit} className="buzz-input-form">
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask Star Command..."
              className="buzz-input"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              onMouseDown={(e) => e.preventDefault()}
              className="buzz-send-btn"
              style={{
                cursor: loading || !input.trim() ? 'not-allowed' : 'pointer',
                opacity: loading || !input.trim() ? 0.7 : 1,
              }}
            >
              Send 🚀
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

export default BuzzAI;
