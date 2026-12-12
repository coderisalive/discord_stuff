import { useEffect, useRef } from 'react';

/**
 * Burns seen view-once messages ONLY when leaving the chat or hiding the tab.
 * Uses refs for messages so incoming messages never trigger premature cleanup.
 */
export const useViewOnceBurn = ({ socket, chatId, isGroup, currentUid, messages }) => {
  const messagesRef = useRef(messages);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    if (!socket || !chatId || !currentUid) return undefined;

    const burnSeenViewOnce = () => {
      messagesRef.current.forEach((m) => {
        if (m.isViewOnce && !m.isOpened && m.senderId !== currentUid && m.seen) {
          socket.emit('mark_opened', { chatId, messageId: m.id, isGroup });
        }
      });
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        burnSeenViewOnce();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      burnSeenViewOnce();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [socket, chatId, isGroup, currentUid]);
};
