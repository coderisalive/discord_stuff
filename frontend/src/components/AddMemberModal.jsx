import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';

const AddMemberModal = ({ group, onClose, onSuccess }) => {
  const { addGroupMember } = useAuth();
  const [emailInput, setEmailInput] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [searchSuccess, setSearchSuccess] = useState('');

  if (!group) return null;

  const handleAddByEmail = async (e) => {
    e.preventDefault();
    if (!emailInput.trim()) return;
    setIsSearching(true);
    setSearchError('');
    setSearchSuccess('');

    try {
      const res = await addGroupMember(group.id, { chatId: emailInput.trim() });
      if (res) {
        const addedName = res.addedUser?.name || emailInput.trim();
        setSearchSuccess(`Successfully added ${addedName} to the group!`);
        setEmailInput('');
        if (onSuccess) onSuccess();
        setTimeout(() => {
          onClose();
        }, 900);
      } else {
        setSearchError('Could not add user. Verify the Chat ID and privacy settings.');
      }
    } catch (err) {
      setSearchError(err?.message || 'Error adding member.');
    } finally {
      setIsSearching(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" style={{ maxWidth: '420px' }} onClick={e => e.stopPropagation()}>
        <h2>Add Member to Group</h2>
        <p style={{ color: 'var(--text-secondary)', marginBottom: '20px' }}>
          Enter the Chat ID of the person you'd like to add to <strong>{group.name}</strong>.
        </p>

        <form onSubmit={handleAddByEmail}>
          <div className="form-group">
            <label>Chat ID</label>
            <input 
              type="text" 
              placeholder="name@1234" 
              value={emailInput}
              onChange={(e) => { setEmailInput(e.target.value); setSearchError(''); setSearchSuccess(''); }}
              required
            />
          </div>
          {searchError && <div style={{ color: 'var(--status-err)', fontSize: '13px', marginBottom: '15px' }}>{searchError}</div>}
          {searchSuccess && <div style={{ color: 'var(--status-ok)', fontSize: '13px', marginBottom: '15px' }}>{searchSuccess}</div>}

          <div style={{ display: 'flex', gap: '12px', marginTop: '10px' }}>
            <button
              type="button"
              className="btn-secondary"
              style={{ flex: 1 }}
              onClick={onClose}
            >
              Cancel
            </button>
            <button 
              type="submit" 
              className="btn-primary" 
              disabled={isSearching || !emailInput.trim()}
              style={{ flex: 2 }}
            >
              {isSearching ? 'Adding...' : 'Add Member'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default AddMemberModal;
