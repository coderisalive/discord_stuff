import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';

export default function MessageRequestsDrawer({
  listMessageRequests,
  respondMessageRequest,
  blockUser,
  listBlockedUsers,
  unblockUser,
  onAcceptedChat,
  onClose,
}) {
  const [tab, setTab] = useState('incoming');
  const [statusFilter, setStatusFilter] = useState('all');
  const [requests, setRequests] = useState([]);
  const [blockedUsers, setBlockedUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      if (tab === 'blocked') {
        const blocked = await listBlockedUsers();
        setBlockedUsers(blocked || []);
      } else {
        const rows = await listMessageRequests({
          direction: tab,
          status: statusFilter,
        });
        setRequests(rows || []);
      }
    } catch (err) {
      toast.error(err?.message || 'Failed to load requests');
    } finally {
      setLoading(false);
    }
  }, [tab, statusFilter, listMessageRequests, listBlockedUsers]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadData();
    }, 0);
    return () => clearTimeout(t);
  }, [loadData]);

  const handleRespond = async (request, action) => {
    setBusyId(request.id);
    try {
      const updated = await respondMessageRequest(request.id, action);
      setRequests((prev) =>
        prev.map((r) => (r.id === request.id ? { ...r, status: updated.status } : r)),
      );
      if (action === 'accept') {
        toast.success(`Accepted request from ${request.peer?.name || 'user'}`);
        onAcceptedChat?.();
      } else {
        toast('Message request declined');
      }
    } catch (err) {
      toast.error(err?.message || 'Could not respond to request');
    } finally {
      setBusyId(null);
    }
  };

  const handleBlock = async (request) => {
    const targetChatId = request.peer?.chatId;
    if (!targetChatId) return;
    setBusyId(request.id);
    try {
      await blockUser({ targetChatId, requestId: request.id });
      setRequests((prev) =>
        prev.map((r) => (r.id === request.id ? { ...r, status: 'blocked' } : r)),
      );
      toast.success('User blocked');
    } catch (err) {
      toast.error(err?.message || 'Could not block user');
    } finally {
      setBusyId(null);
    }
  };

  const handleUnblock = async (blockedUid) => {
    setBusyId(blockedUid);
    try {
      await unblockUser(blockedUid);
      setBlockedUsers((prev) => prev.filter((b) => b.blockedUid !== blockedUid));
      toast.success('User unblocked');
    } catch (err) {
      toast.error(err?.message || 'Failed to unblock');
    } finally {
      setBusyId(null);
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
        <h2>Message Requests</h2>
      </div>

      <div className="sidebar-header" style={{ paddingTop: '10px' }}>
        <div className="filter-chips">
          {['incoming', 'outgoing', 'blocked'].map((t) => (
            <button
              key={t}
              type="button"
              className={`chip ${tab === t ? 'active' : ''}`}
              onClick={() => setTab(t)}
            >
              {t === 'incoming' ? 'Incoming' : t === 'outgoing' ? 'Outgoing' : 'Blocked'}
            </button>
          ))}
        </div>

        {tab !== 'blocked' && (
          <div className="filter-chips" style={{ marginTop: '8px' }}>
            {['all', 'pending', 'accepted', 'declined'].map((st) => (
              <button
                key={st}
                type="button"
                className={`chip ${statusFilter === st ? 'active' : ''}`}
                onClick={() => setStatusFilter(st)}
              >
                {st[0].toUpperCase() + st.slice(1)}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="profile-content">
        {loading ? (
          <div className="no-chats-msg">Loading...</div>
        ) : tab === 'blocked' ? (
          blockedUsers.length === 0 ? (
            <div className="no-chats-msg">You have not blocked anyone.</div>
          ) : (
            <div className="requests-list">
              {blockedUsers.map((b) => (
                <div key={b.blockedUid} className="request-card">
                  <div className="request-card-head">
                    <img
                      src={
                        b.blockedAvatar ||
                        `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(b.blockedName || 'User')}`
                      }
                      alt={b.blockedName}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="chat-name">{b.blockedName}</div>
                      {b.blockedChatId && <div className="mono-text wp-hint-text">{b.blockedChatId}</div>}
                    </div>
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={busyId === b.blockedUid}
                      onClick={() => handleUnblock(b.blockedUid)}
                    >
                      Unblock
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : requests.length === 0 ? (
          <div className="no-chats-msg">No {tab} message requests.</div>
        ) : (
          <div className="requests-list">
            {requests.map((req) => (
              <div key={req.id} className="request-card">
                <div className="request-card-head">
                  <img
                    src={
                      req.peer?.avatar ||
                      `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(req.peer?.name || 'User')}`
                    }
                    alt={req.peer?.name || 'User'}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="chat-name">{req.peer?.name || 'User'}</div>
                    <div className="mono-text wp-hint-text">{req.peer?.chatId}</div>
                  </div>
                  <span className={`request-status-pill ${req.status}`}>{req.status}</span>
                </div>

                {req.introMessage && <p className="request-intro-msg">{req.introMessage}</p>}

                {tab === 'incoming' && req.status === 'pending' && (
                  <div className="request-card-actions">
                    <button
                      type="button"
                      className="btn-primary"
                      style={{ flex: 1, padding: '7px 10px', fontSize: '13px' }}
                      disabled={busyId === req.id}
                      onClick={() => handleRespond(req, 'accept')}
                    >
                      Accept
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ flex: 1, padding: '7px 10px', fontSize: '13px' }}
                      disabled={busyId === req.id}
                      onClick={() => handleRespond(req, 'decline')}
                    >
                      Decline
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ padding: '7px 10px', fontSize: '13px', color: 'var(--status-err)' }}
                      disabled={busyId === req.id}
                      onClick={() => handleBlock(req)}
                    >
                      Block
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
