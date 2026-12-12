const formatLastMessagePreview = ({
  text,
  isEncrypted,
  messageType,
  imageUrl,
  audioUrl,
}) => {
  if (isEncrypted) return '🔐 Encrypted Message';
  if (messageType === 'sticker') return '🎨 Sticker';
  if (messageType === 'gif') return '🎬 GIF';
  if (imageUrl) return '📷 Image';
  if (audioUrl) return '🎤 Voice Note';
  return text || 'New message';
};

module.exports = { formatLastMessagePreview };
