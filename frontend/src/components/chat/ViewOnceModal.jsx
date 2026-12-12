import React from 'react';

const ViewOnceModal = ({ viewingPhoto, onClose }) => {
  if (!viewingPhoto) return null;

  return (
    <div className="view-once-modal-overlay">
      <div className="view-once-modal-content">
        <button type="button" className="modal-close-btn" onClick={onClose} title="Close">
          <svg viewBox="0 0 24 24" width="24" height="24" fill="white">
            <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
          </svg>
        </button>
        <img src={viewingPhoto.url} alt="View Once" className="view-once-full-img" />
      </div>
    </div>
  );
};

export default ViewOnceModal;
