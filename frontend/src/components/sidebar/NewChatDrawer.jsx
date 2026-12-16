import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';

const SEARCH_MODES = [
  { id: 'auto', label: 'All' },
  { id: 'chatId', label: 'ChatID' },
  { id: 'name', label: 'Name' },
  { id: 'nameChatId', label: 'Name + ChatID' },
  { id: 'email', label: 'Email' },
  { id: 'phone', label: 'Phone' },
];

const NewChatDrawer = ({
  searchUsers,
  onStartDirectChat,
  onSendMessageRequest,
  onClose,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [mode, setMode] = useState('auto');
  const [nameFilter, setNameFilter] = useState('');
  const [chatIdFilter, setChatIdFilter] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searchError, setSearchError] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);

  const [requestTarget, setRequestTarget] = useState(null);
  const [introMessage, setIntroMessage] = useState('');
  const [submittingActionId, setSubmittingActionId] = useState(null);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    const hasCombo = mode === 'nameChatId' && nameFilter.trim() && chatIdFilter.trim();
    if (!hasCombo && trimmed.length < 2) {
      setSearchResults([]);
      setHasSearched(false);
      setSearchError('');
      return undefined;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setIsSearching(true);
      setSearchError('');
      try {
        const params =
          mode === 'nameChatId'
            ? { mode, name: nameFilter.trim(), chatId: chatIdFilter.trim() }
            : { q: trimmed, mode };
        const results = await searchUsers(params, { signal: controller.signal });
        if (!controller.signal.aborted) {
          setSearchResults(Array.isArray(results) ? results : []);
          setHasSearched(true);
        }
      } catch (err) {
        if (err?.name === 'CanceledError' || err?.name === 'AbortError' || err?.code === 'ERR_CANCELED') {
          return;
        }
        if (err?.status === 429) {
          setSearchError('Too many search requests. Please wait a few seconds and try again.');
        } else {
          setSearchError(err?.message || 'Unable to search users right now.');
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsSearching(false);
        }
      }
    }, 380);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery, mode, nameFilter, chatIdFilter, searchUsers]);

  const handleDirectMessage = async (candidate) => {
    setSubmittingActionId(candidate.chatId);
    try {
      await onStartDirectChat(candidate);
    } catch (err) {
      toast.error(err?.message || 'Unable to start conversation');
    } finally {
      setSubmittingActionId(null);
    }
  };

  const handleSubmitRequest = async (e) => {
    e.preventDefault();
    if (!requestTarget || !introMessage.trim()) return;
    setSubmittingActionId(requestTarget.chatId);
    try {
      await onSendMessageRequest({
        recipientChatId: requestTarget.chatId,
        introMessage: introMessage.trim(),
      });
      setSearchResults((prev) =>
        prev.map((item) =>
          item.chatId === requestTarget.chatId
            ? { ...item, relationshipStatus: 'pending_outgoing', canSendRequest: false }
            : item,
        ),
      );
      toast.success(`Message request sent to ${requestTarget.name}`);
      setRequestTarget(null);
      setIntroMessage('');
    } catch (err) {
      toast.error(err?.message || 'Could not send message request');
    } finally {
      setSubmittingActionId(null);
    }
  };

  return (
    <div className="sidebar profile-sidebar">
      <div className="profile-header">
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Back">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor">
            <path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z" />
          </svg>
        </button>
        <h2>Find People</h2>
      </div>

      <div className="sidebar-header">
        {mode === 'nameChatId' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '10px' }}>
            <input
              type="text"
              className="form-control"
              placeholder="Exact full name"
              value={nameFilter}
              onChange={(e) => setNameFilter(e.target.value)}
            />
            <input
              type="text"
              className="form-control mono-text"
              placeholder="Exact ChatID (e.g. alex_73182)"
              value={chatIdFilter}
              onChange={(e) => setChatIdFilter(e.target.value)}
            />
          </div>
        ) : (
          <div className="search-bar">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
              <path d="M15.5 14h-.79l-.28-.27A6.471 6.471 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z" />
            </svg>
            <input
              type="text"
              placeholder="Search ChatID, name, email, or phone"
              value={searchQuery}
              onChange={(e) => {
                const nextVal = e.target.value;
                setSearchQuery(nextVal);
                if (nextVal.trim().length < 2) {
                  setSearchResults([]);
                  setHasSearched(false);
                }
              }}
            />
          </div>
        )}

        <div className="filter-chips" role="tablist" aria-label="Search method">
          {SEARCH_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              className={`chip ${mode === m.id ? 'active' : ''}`}
              onClick={() => {
                setMode(m.id);
                setSearchResults([]);
                setHasSearched(false);
              }}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {requestTarget && (
        <form className="request-composer-box" onSubmit={handleSubmitRequest}>
          <div className="privacy-section-head">
            <strong>Request to {requestTarget.name}</strong>
            <button
              type="button"
              className="btn-secondary"
              style={{ padding: '2px 8px', fontSize: '12px' }}
              onClick={() => {
                setRequestTarget(null);
                setIntroMessage('');
              }}
            >
              Cancel
            </button>
          </div>
          <p className="wp-hint-text" style={{ margin: '4px 0 8px' }}>
            Private account. Add a short intro message for {requestTarget.chatId}.
          </p>
          <textarea
            className="form-control"
            rows="2"
            maxLength={500}
            placeholder="Introduce yourself..."
            value={introMessage}
            onChange={(e) => setIntroMessage(e.target.value)}
            required
          />
          <button
            type="submit"
            className="btn-primary"
            style={{ marginTop: '8px', padding: '8px 12px', fontSize: '13px' }}
            disabled={!introMessage.trim() || submittingActionId === requestTarget.chatId}
          >
            {submittingActionId === requestTarget.chatId ? 'Sending...' : 'Send Request'}
          </button>
        </form>
      )}

      <div className="chat-list">
        {searchError ? (
          <div className="no-chats-msg" style={{ color: 'var(--status-error, #e55353)' }}>
            {searchError}
          </div>
        ) : isSearching ? (
          <div className="no-chats-msg">Searching...</div>
        ) : searchResults.length > 0 ? (
          searchResults.map((u) => {
            const isPrivate = u.accountVisibility === 'private';
            const isPending = u.relationshipStatus === 'pending_outgoing';
            const canDirect =
              !isPrivate ||
              u.relationshipStatus === 'connected' ||
              u.relationshipStatus === 'accepted';

            return (
              <div key={u.chatId} className="discovery-result-card">
                <div className="avatar">
                  <img
                    src={
                      u.avatar ||
                      `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(u.name || u.chatId)}`
                    }
                    alt={u.name}
                  />
                </div>
                <div className="chat-info">
                  <div className="chat-info-top">
                    <span className="chat-name">{u.name}</span>
                    <span className={`visibility-pill ${isPrivate ? 'private' : 'public'}`}>
                      {isPrivate ? 'Private' : 'Public'}
                    </span>
                  </div>
                  <div className="mono-text wp-hint-text">{u.chatId}</div>
                  {u.mutualFriendsCount > 0 && (
                    <div className="wp-hint-text">
                      {u.mutualFriendsCount} mutual contact{u.mutualFriendsCount === 1 ? '' : 's'}
                    </div>
                  )}
                </div>

                {isPending ? (
                  <span className="request-status-pill pending">Pending</span>
                ) : canDirect ? (
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ width: 'auto', padding: '6px 12px', fontSize: '12.5px' }}
                    disabled={submittingActionId === u.chatId}
                    onClick={() => handleDirectMessage(u)}
                  >
                    Message
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: '6px 10px', fontSize: '12px' }}
                    onClick={() => {
                      setRequestTarget(u);
                      setIntroMessage('');
                    }}
                  >
                    Send Message Request
                  </button>
                )}
              </div>
            );
          })
        ) : hasSearched ? (
          <div className="no-chats-msg">No matching discoverable users found.</div>
        ) : (
          <div className="no-chats-msg">
            Search by ChatID, name, or enabled email/phone. Private accounts only match exact ChatID
            or Name + ChatID.
          </div>
        )}
      </div>
    </div>
  );
};

export default NewChatDrawer;
