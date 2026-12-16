import React, { useState, useRef } from 'react';
import toast from 'react-hot-toast';
import ChatIdSettingsSection from './ChatIdSettingsSection';

const ProfileDrawer = ({
  user,
  socket,
  onClose,
  onLogout,
  onUpdateProfile,
  onUploadAvatar,
  onChangePassword,
  onCheckChatIdAvailability,
  onChangeChatId,
  onOpenPrivacy,
}) => {
  const [isEditingName, setIsEditingName] = useState(false);
  const [newName, setNewName] = useState(user?.name || '');
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [passwords, setPasswords] = useState({ old: '', new: '', confirm: '' });
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const fileInputRef = useRef(null);

  const handleUpdateName = async () => {
    const updated = await onUpdateProfile(newName);
    if (updated) {
      setIsEditingName(false);
      socket?.emit('update_profile', { name: updated.name, avatar: updated.avatar });
    }
  };

  const handleAvatarChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      toast.error('Image is too large. Max 2MB allowed.');
      return;
    }

    setIsUploadingAvatar(true);
    const result = await onUploadAvatar(file);
    if (result?.url) {
      const updated = await onUpdateProfile(null, result.url, result.fileId);
      if (updated) {
        socket?.emit('update_profile', { name: updated.name, avatar: updated.avatar });
        toast.success('Profile picture updated');
      } else {
        toast.error('Failed to update profile picture.');
      }
    } else {
      toast.error('Failed to upload image.');
    }
    setIsUploadingAvatar(false);
  };

  const handlePasswordChange = async () => {
    const { old, new: nextPw, confirm } = passwords;
    if (!old || !nextPw || !confirm) {
      toast.error('All fields are required');
      return;
    }
    if (nextPw !== confirm) {
      toast.error('New passwords do not match');
      return;
    }
    if (nextPw.length < 6) {
      toast.error('New password must be at least 6 characters');
      return;
    }

    setIsChangingPassword(true);
    const result = await onChangePassword(old, nextPw, confirm);
    if (result.success) {
      toast.success('Password updated successfully!');
      setPasswords({ old: '', new: '', confirm: '' });
      setShowChangePassword(false);
    } else {
      toast.error(result.message);
    }
    setIsChangingPassword(false);
  };

  return (
    <div className="sidebar profile-sidebar">
      <div className="profile-header">
        <button type="button" className="icon-btn" onClick={onClose}>
          <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor">
            <path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z" />
          </svg>
        </button>
        <h2>Profile</h2>
      </div>

      <div className="profile-content">
        <div className="profile-picture-container" onClick={() => fileInputRef.current?.click()}>
          <img
            src={
              user?.avatar ||
              `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(user?.name || 'User')}`
            }
            alt="Avatar"
          />
          <div className="avatar-overlay">
            {isUploadingAvatar ? (
              <div className="upload-spinner-small" />
            ) : (
              <svg viewBox="0 0 24 24" width="24" height="24" fill="white">
                <path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z" />
              </svg>
            )}
          </div>
          <input
            type="file"
            ref={fileInputRef}
            hidden
            accept="image/jpeg,image/png,image/webp,image/gif"
            onChange={handleAvatarChange}
          />
        </div>

        <div className="profile-info-section">
          <label>Your Name</label>
          <div className="info-val">
            {isEditingName ? (
              <div className="edit-name-wrapper">
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  autoFocus
                />
                <button type="button" className="icon-btn" onClick={handleUpdateName}>
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="var(--accent)">
                    <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" />
                  </svg>
                </button>
              </div>
            ) : (
              <>
                <span>{user?.name || 'User'}</span>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => {
                    setIsEditingName(true);
                    setNewName(user?.name || '');
                  }}
                >
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
                    <path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z" />
                  </svg>
                </button>
              </>
            )}
          </div>
          <p className="info-desc">This name will be visible to your FreindsFlow contacts.</p>
        </div>

        <ChatIdSettingsSection
          user={user}
          checkChatIdAvailability={onCheckChatIdAvailability}
          changeChatId={onChangeChatId}
        />

        <div className="profile-info-section">
          <div className="privacy-section-head">
            <label>Account Visibility</label>
            <span className={`visibility-pill ${user?.accountVisibility === 'private' ? 'private' : 'public'}`}>
              {user?.accountVisibility === 'private' ? 'Private' : 'Public'}
            </span>
          </div>
          <p className="info-desc" style={{ marginTop: 0, marginBottom: '10px' }}>
            {user?.accountVisibility === 'private'
              ? 'Only people with your exact ChatID or name and ChatID can find you.'
              : 'Anyone can discover your account via enabled search methods.'}
          </p>
          {onOpenPrivacy && (
            <button
              type="button"
              className="btn-secondary"
              style={{ width: '100%' }}
              onClick={onOpenPrivacy}
            >
              Manage Privacy &amp; Discovery
            </button>
          )}
        </div>

        <div className="profile-info-section">
          <label>Email</label>
          <div className="info-val">
            <span>{user?.email || 'No email provided'}</span>
          </div>
        </div>

        {user?.mobileNumber && (
          <div className="profile-info-section">
            <label>Mobile Number</label>
            <div className="info-val">
              <span className="mono-text">{user.mobileNumber}</span>
            </div>
          </div>
        )}

        <div className="profile-info-section">
          <div
            className="password-toggle-header"
            onClick={() => setShowChangePassword((p) => !p)}
          >
            <label
              style={{
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                color: showChangePassword ? 'var(--accent)' : 'inherit',
              }}
            >
              Change Password
            </label>
            <svg
              viewBox="0 0 24 24"
              width="20"
              height="20"
              fill="currentColor"
              style={{
                transform: showChangePassword ? 'rotate(180deg)' : 'none',
                transition: 'transform 0.3s',
              }}
            >
              <path d="M7 10l5 5 5-5z" />
            </svg>
          </div>

          {showChangePassword && (
            <div className="password-change-form">
              <div className="pw-input-group">
                <input
                  type="password"
                  placeholder="Old Password"
                  value={passwords.old}
                  onChange={(e) => setPasswords({ ...passwords, old: e.target.value })}
                />
              </div>
              <div className="pw-input-group">
                <input
                  type="password"
                  placeholder="New Password"
                  value={passwords.new}
                  onChange={(e) => setPasswords({ ...passwords, new: e.target.value })}
                />
              </div>
              <div className="pw-input-group">
                <input
                  type="password"
                  placeholder="Confirm New Password"
                  value={passwords.confirm}
                  onChange={(e) => setPasswords({ ...passwords, confirm: e.target.value })}
                />
              </div>
              <button
                type="button"
                className="update-pw-btn"
                disabled={isChangingPassword}
                onClick={handlePasswordChange}
              >
                {isChangingPassword ? 'Updating...' : 'Update Password'}
              </button>
            </div>
          )}
        </div>

        <div className="profile-actions">
          <button type="button" className="logout-btn" onClick={onLogout}>
            Log out
          </button>
        </div>
      </div>
    </div>
  );
};

export default ProfileDrawer;
