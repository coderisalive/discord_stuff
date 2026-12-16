import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';

export default function ChatIdSettingsSection({
  user,
  checkChatIdAvailability,
  changeChatId,
}) {
  const [isEditing, setIsEditing] = useState(false);
  const [draftChatId, setDraftChatId] = useState('');
  const [checking, setChecking] = useState(false);
  const [availability, setAvailability] = useState(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const chatIdChanged = Boolean(user?.chatIdChanged);

  useEffect(() => {
    if (!isEditing || chatIdChanged) return undefined;
    const trimmed = draftChatId.trim();
    if (trimmed.length < 2) {
      return undefined;
    }

    const timer = setTimeout(async () => {
      setChecking(true);
      setErrorMsg('');
      try {
        const res = await checkChatIdAvailability(trimmed);
        setAvailability(res);
      } catch (err) {
        setAvailability({ available: false, reason: err?.message || 'Check failed' });
      } finally {
        setChecking(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [draftChatId, isEditing, chatIdChanged, checkChatIdAvailability]);

  const handleConfirmChange = async () => {
    if (!availability?.available || submitting) return;
    setSubmitting(true);
    setErrorMsg('');
    try {
      await changeChatId(availability.normalizedChatId || draftChatId.trim());
      toast.success('ChatID updated permanently');
      setIsEditing(false);
      setConfirmOpen(false);
      setDraftChatId('');
      setAvailability(null);
    } catch (err) {
      setErrorMsg(err?.message || 'Could not update ChatID');
      setConfirmOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="profile-info-section">
      <div className="privacy-section-head">
        <label>Chat ID</label>
        <span className={`privacy-badge ${chatIdChanged ? 'used' : 'available'}`}>
          {chatIdChanged ? 'Permanent' : '1 change left'}
        </span>
      </div>

      <div className="info-val" style={{ gap: '8px' }}>
        <span className="mono-text" style={{ color: 'var(--accent)', fontWeight: 700 }}>
          {user?.chatId || 'Generating...'}
        </span>
        <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
          <button
            type="button"
            className="icon-btn"
            title="Copy Chat ID"
            aria-label="Copy Chat ID"
            onClick={() => {
              if (user?.chatId) {
                navigator.clipboard?.writeText(user.chatId);
                toast.success('Chat ID copied');
              }
            }}
          >
            <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
              <path d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z" />
            </svg>
          </button>
          {!chatIdChanged && !isEditing && (
            <button
              type="button"
              className="btn-secondary"
              style={{ padding: '4px 10px', fontSize: '12px' }}
              onClick={() => {
                setIsEditing(true);
                setDraftChatId('');
                setAvailability(null);
                setErrorMsg('');
              }}
            >
              Edit
            </button>
          )}
        </div>
      </div>

      {chatIdChanged ? (
        <p className="info-desc">Your one-time ChatID change has been used.</p>
      ) : (
        <p className="info-desc">
          Share this ChatID with others. You can customize it once in your account lifetime.
        </p>
      )}

      {isEditing && !chatIdChanged && (
        <div className="chatid-editor-box">
          <input
            type="text"
            className="form-control mono-text"
            placeholder="e.g. alex_92741"
            value={draftChatId}
            onChange={(e) => {
              const val = e.target.value;
              setDraftChatId(val);
              setConfirmOpen(false);
              if (val.trim().length < 2) setAvailability(null);
            }}
            aria-label="New ChatID"
          />

          {checking && <div className="wp-hint-text">Checking availability...</div>}

          {!checking && availability && (
            <div className={`chatid-status ${availability.available ? 'ok' : 'err'}`}>
              {availability.available
                ? `✓ ${availability.normalizedChatId} is available.`
                : `✗ ${availability.normalizedChatId || draftChatId.trim()} — ${availability.reason || 'already taken'}`}
            </div>
          )}

          {!checking && availability?.suggestions?.length > 0 && (
            <div className="chatid-suggestions">
              <span className="wp-hint-text">Try:</span>
              {availability.suggestions.map((s) => (
                <button
                  key={s}
                  type="button"
                  className="chip"
                  onClick={() => setDraftChatId(s)}
                >
                  {s}
                </button>
              ))}
            </div>
          )}

          {errorMsg && <div className="wp-alert-text">{errorMsg}</div>}

          {confirmOpen ? (
            <div className="chatid-confirm-box">
              <p className="wp-hint-text" style={{ color: 'var(--text-main)' }}>
                This is your single lifetime ChatID change. Your old ChatID ({user?.chatId}) will
                be permanently retired and never reused.
              </p>
              <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ flex: 1 }}
                  disabled={submitting}
                  onClick={() => setConfirmOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  style={{ flex: 1, padding: '8px 12px' }}
                  disabled={submitting}
                  onClick={handleConfirmChange}
                >
                  {submitting ? 'Saving...' : 'Confirm Change'}
                </button>
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
              <button
                type="button"
                className="btn-secondary"
                style={{ flex: 1 }}
                onClick={() => setIsEditing(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary"
                style={{ flex: 1, padding: '8px 12px' }}
                disabled={checking || !availability?.available}
                onClick={() => setConfirmOpen(true)}
              >
                Save ChatID
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
