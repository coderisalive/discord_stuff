import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import ChatIdSettingsSection from './ChatIdSettingsSection';

export default function PrivacySettingsPanel({
  user,
  getPrivacySettings,
  updatePrivacySettings,
  checkChatIdAvailability,
  changeChatId,
  listBlockedUsers,
  unblockUser,
  onOpenRequests,
  onClose,
}) {
  const [settings, setSettings] = useState({
    accountVisibility: user?.accountVisibility || 'public',
    emailDiscoverable: Boolean(user?.emailDiscoverable),
    phoneDiscoverable: Boolean(user?.phoneDiscoverable),
  });
  const [blockedUsers, setBlockedUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [priv, blocked] = await Promise.all([getPrivacySettings(), listBlockedUsers()]);
      if (priv) {
        setSettings({
          accountVisibility: priv.accountVisibility || 'public',
          emailDiscoverable: Boolean(priv.emailDiscoverable),
          phoneDiscoverable: Boolean(priv.phoneDiscoverable),
        });
      }
      setBlockedUsers(blocked || []);
    } catch (err) {
      toast.error(err?.message || 'Failed to load privacy settings');
    } finally {
      setLoading(false);
    }
  }, [getPrivacySettings, listBlockedUsers]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadData();
    }, 0);
    return () => clearTimeout(t);
  }, [loadData]);

  const applyUpdate = async (patch) => {
    setSaving(true);
    const previous = settings;
    const optimistic = { ...settings, ...patch };
    setSettings(optimistic);
    try {
      const saved = await updatePrivacySettings(patch);
      setSettings({
        accountVisibility: saved.accountVisibility,
        emailDiscoverable: saved.emailDiscoverable,
        phoneDiscoverable: saved.phoneDiscoverable,
      });
      toast.success('Privacy settings updated');
    } catch (err) {
      setSettings(previous);
      toast.error(err?.message || 'Failed to save privacy settings');
    } finally {
      setSaving(false);
    }
  };

  const handleUnblock = async (blockedUid) => {
    try {
      await unblockUser(blockedUid);
      setBlockedUsers((prev) => prev.filter((b) => b.blockedUid !== blockedUid));
      toast.success('User unblocked');
    } catch (err) {
      toast.error(err?.message || 'Could not unblock user');
    }
  };

  const isPublic = settings.accountVisibility === 'public';

  return (
    <div className="sidebar profile-sidebar">
      <div className="profile-header">
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Back">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor">
            <path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z" />
          </svg>
        </button>
        <h2>Privacy &amp; Discovery</h2>
      </div>

      <div className="profile-content">
        <ChatIdSettingsSection
          user={user}
          checkChatIdAvailability={checkChatIdAvailability}
          changeChatId={changeChatId}
        />

        <div className="profile-info-section">
          <label>Account Visibility</label>
          <div className="visibility-options" role="radiogroup" aria-label="Account Visibility">
            <button
              type="button"
              role="radio"
              aria-checked={isPublic}
              disabled={saving || loading}
              className={`visibility-card ${isPublic ? 'active' : ''}`}
              onClick={() => applyUpdate({ accountVisibility: 'public' })}
            >
              <div className="visibility-card-title">Public Account</div>
              <p>Anyone can discover your account using your enabled search methods.</p>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={!isPublic}
              disabled={saving || loading}
              className={`visibility-card ${!isPublic ? 'active' : ''}`}
              onClick={() => applyUpdate({ accountVisibility: 'private' })}
            >
              <div className="visibility-card-title">Private Account</div>
              <p>Only people with your exact ChatID or your name and ChatID can discover you.</p>
            </button>
          </div>
        </div>

        <div className="profile-info-section">
          <label>Discovery Toggles</label>
          {!isPublic && (
            <p className="info-desc" style={{ marginTop: 0, marginBottom: '10px' }}>
              Email and phone discovery are disabled while your account is Private.
            </p>
          )}

          <label className="privacy-toggle-row">
            <div>
              <div className="privacy-toggle-title">Email Discovery</div>
              <div className="wp-hint-text">Allow people to find me using my email address.</div>
            </div>
            <input
              type="checkbox"
              checked={settings.emailDiscoverable}
              disabled={!isPublic || saving || loading}
              onChange={(e) => applyUpdate({ emailDiscoverable: e.target.checked })}
            />
          </label>

          <label className="privacy-toggle-row">
            <div>
              <div className="privacy-toggle-title">Phone Discovery</div>
              <div className="wp-hint-text">Allow people to find me using my mobile number.</div>
            </div>
            <input
              type="checkbox"
              checked={settings.phoneDiscoverable}
              disabled={!isPublic || saving || loading}
              onChange={(e) => applyUpdate({ phoneDiscoverable: e.target.checked })}
            />
          </label>
        </div>

        <div className="profile-info-section">
          <div className="privacy-section-head">
            <label>Message Requests</label>
            <button
              type="button"
              className="btn-secondary"
              style={{ padding: '4px 10px', fontSize: '12px' }}
              onClick={onOpenRequests}
            >
              Open Requests
            </button>
          </div>
          <p className="info-desc" style={{ marginTop: 0 }}>
            Private accounts require request acceptance before normal messaging starts.
          </p>
        </div>

        <div className="profile-info-section">
          <label>Blocked Users ({blockedUsers.length})</label>
          {loading ? (
            <p className="wp-hint-text">Loading blocked list...</p>
          ) : blockedUsers.length === 0 ? (
            <p className="wp-hint-text">No blocked accounts.</p>
          ) : (
            <div className="blocked-list">
              {blockedUsers.map((b) => (
                <div key={b.blockedUid} className="blocked-row">
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '14px', fontWeight: 600 }}>{b.blockedName}</div>
                    {b.blockedChatId && (
                      <div className="mono-text wp-hint-text">{b.blockedChatId}</div>
                    )}
                  </div>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: '5px 10px', fontSize: '12px' }}
                    onClick={() => handleUnblock(b.blockedUid)}
                  >
                    Unblock
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
