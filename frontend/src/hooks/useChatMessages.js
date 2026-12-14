import { useState, useEffect, useCallback, useRef } from 'react';
import { encryptMessage, decryptMessage } from '../utils/crypto';
import { chatApi, groupApi, uploadApi } from '../services/api';
import toast from 'react-hot-toast';

const formatMsgTime = (timestamp) =>
  timestamp
    ? new Date(timestamp)
        .toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true })
        .toLowerCase()
    : 'just now';

/**
 * Manages message history (with cursor pagination), E2EE encryption/decryption
 * for both 1:1 and group chats, real-time Socket.IO events, and idempotent sends.
 */
export const useChatMessages = ({
  chat,
  user,
  socket,
  getChatId,
  getSharedKeyForUser,
  getGroupKey,
}) => {
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [nextCursor, setNextCursor] = useState(null);
  const [isUploading, setIsUploading] = useState(false);

  const isGroup = Boolean(chat?.isGroup);
  const currentUid = user?.firebaseUID || user?.uid;
  const targetUid = chat?.firebaseUID || chat?.uid || chat?.id;
  const activeChatId = !chat || !currentUid ? null : isGroup ? chat.id : getChatId(currentUid, targetUid);

  const chatId = chat?.id;

  const decryptItem = useCallback(
    async (msg) => {
      if (!msg?.isEncrypted || !msg?.encryptedText || !msg?.iv) return msg;
      try {
        const key = isGroup
          ? await getGroupKey(chatId)
          : await getSharedKeyForUser(targetUid);
        if (!key) return { ...msg, text: '🔐 [Encrypted - Key Missing]' };
        const text = await decryptMessage({ ciphertext: msg.encryptedText, iv: msg.iv }, key);
        return { ...msg, text };
      } catch {
        return { ...msg, text: '📩 [Decryption Failed]' };
      }
    },
    [isGroup, chatId, targetUid, getGroupKey, getSharedKeyForUser],
  );

  const decryptList = useCallback(
    async (items) => Promise.all((items || []).map((m) => decryptItem(m))),
    [decryptItem],
  );

  const markRead = useCallback(() => {
    if (!socket || !chat || isGroup || !activeChatId || !targetUid) return;
    socket.emit('mark_read', { chatId: activeChatId, senderUid: targetUid });
    setMessages((prev) =>
      prev.map((m) => (m.senderId !== currentUid ? { ...m, seen: true } : m)),
    );
  }, [socket, chat, isGroup, activeChatId, targetUid, currentUid]);

  // Initial load + room join
  useEffect(() => {
    if (!user || !chatId || !activeChatId) return undefined;
    let cancelled = false;

    const loadHistory = async () => {
      setLoading(true);
      setNextCursor(null);
      try {
        const res = isGroup
          ? await groupApi.getMessages(chatId, { limit: 50 })
          : await chatApi.getMessages(activeChatId, { limit: 50 });

        if (socket) {
          socket.emit(isGroup ? 'join_group' : 'join_chat_room', activeChatId);
        }

        const decrypted = await decryptList(res.data);
        if (cancelled) return;

        const formatted = decrypted
          .map((m) => ({ ...m, time: formatMsgTime(m.timestamp) }))
          .sort((a, b) => a.timestamp - b.timestamp);

        setMessages(formatted);
        setNextCursor(res.meta?.nextCursor || null);
      } catch {
        if (!cancelled) toast.error('Failed to load message history');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadHistory();
    return () => {
      cancelled = true;
    };
  }, [user, chatId, activeChatId, isGroup, socket, decryptList]);

  useEffect(() => {
    if (chatId && !isGroup && socket) {
      markRead();
    }
  }, [chatId, isGroup, socket, markRead]);

  const loadOlderMessages = useCallback(async () => {
    if (!nextCursor || loadingOlder || !activeChatId) return;
    setLoadingOlder(true);
    try {
      const res = isGroup
        ? await groupApi.getMessages(chatId, { limit: 50, before: nextCursor })
        : await chatApi.getMessages(activeChatId, { limit: 50, before: nextCursor });
      const decrypted = await decryptList(res.data);
      const formatted = decrypted.map((m) => ({ ...m, time: formatMsgTime(m.timestamp) }));

      setMessages((prev) => {
        const existingIds = new Set(prev.map((m) => m.id));
        const merged = [...formatted.filter((m) => !existingIds.has(m.id)), ...prev];
        return merged.sort((a, b) => a.timestamp - b.timestamp);
      });
      setNextCursor(res.meta?.nextCursor || null);
    } catch {
      toast.error('Failed to load older messages');
    } finally {
      setLoadingOlder(false);
    }
  }, [nextCursor, loadingOlder, activeChatId, isGroup, chatId, decryptList]);

  // Real-time socket subscriptions
  const markReadRef = useRef(markRead);
  useEffect(() => {
    markReadRef.current = markRead;
  }, [markRead]);

  useEffect(() => {
    if (!socket || !chatId || !activeChatId) return undefined;

    const addLiveMessage = async (data) => {
      const decoded = await decryptItem(data);
      const newMessage = {
        ...decoded,
        id: decoded.id || `live-${Date.now()}`,
        senderId: decoded.senderId || decoded.senderUid,
        timestamp: decoded.timestamp || Date.now(),
        time: formatMsgTime(decoded.timestamp || Date.now()),
      };

      setMessages((prev) => {
        const exists = prev.some(
          (m) =>
            m.id === newMessage.id ||
            (newMessage.clientMessageId && m.clientMessageId === newMessage.clientMessageId) ||
            (newMessage.clientMessageId && m.id === newMessage.clientMessageId),
        );
        if (exists) return prev;

        if (!isGroup && String(newMessage.senderId) === String(targetUid)) {
          markReadRef.current();
        }
        return [...prev, newMessage].sort((a, b) => a.timestamp - b.timestamp);
      });
    };

    const onPrivate = (data) => {
      if (isGroup) return;
      const incomingUid = data.senderUid || data.senderId;
      if (data.chatId === activeChatId || incomingUid === targetUid || incomingUid === currentUid) {
        addLiveMessage(data);
      }
    };

    const onGroup = (data) => {
      if (isGroup && String(data.groupId) === String(chatId)) {
        addLiveMessage(data);
      }
    };

    const onPersistSuccess = ({ tempId, realId }) => {
      setMessages((prev) => prev.map((m) => (m.id === tempId ? { ...m, id: realId } : m)));
    };

    const onDeleted = ({ messageId }) => {
      setMessages((prev) => prev.filter((m) => m.id !== messageId));
    };

    const onRead = ({ chatId: readChatId }) => {
      if (readChatId && readChatId !== activeChatId) return;
      setMessages((prev) =>
        prev.map((m) => (m.senderId === currentUid ? { ...m, seen: true } : m)),
      );
    };

    const onOpened = ({ messageId }) => {
      setMessages((prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, isOpened: true, imageUrl: null } : m)),
      );
    };

    const onGameCreated = ({ message: msgData }) => {
      if (!msgData) return;
      setMessages((prev) => {
        if (prev.some((m) => m.id === msgData.id)) return prev;
        return [
          ...prev,
          {
            ...msgData,
            senderId: msgData.senderId || msgData.senderUid,
            time: formatMsgTime(msgData.timestamp),
          },
        ].sort((a, b) => a.timestamp - b.timestamp);
      });
    };

    socket.on('receive_message', onPrivate);
    socket.on('receive_group_message', onGroup);
    socket.on('message_persistence_success', onPersistSuccess);
    socket.on('message_deleted', onDeleted);
    socket.on('messages_read', onRead);
    socket.on('message_opened', onOpened);
    socket.on('game_created', onGameCreated);

    return () => {
      socket.off('receive_message', onPrivate);
      socket.off('receive_group_message', onGroup);
      socket.off('message_persistence_success', onPersistSuccess);
      socket.off('message_deleted', onDeleted);
      socket.off('messages_read', onRead);
      socket.off('message_opened', onOpened);
      socket.off('game_created', onGameCreated);
    };
  }, [socket, chatId, activeChatId, isGroup, targetUid, currentUid, decryptItem]);

  const sendMessage = useCallback(
    async ({
      text = '',
      imageUrl = null,
      audioUrl = null,
      stickerData = null,
      gifUrl = null,
      isViewOnce = false,
      type = undefined,
      roomId = undefined,
      roomCode = undefined,
    }) => {
      if ((!text.trim() && !imageUrl && !audioUrl && !stickerData && !gifUrl) || !socket) return false;

      const timestamp = Date.now();
      const clientMessageId =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? `msg-${crypto.randomUUID()}`
          : `temp-${timestamp}-${Math.random().toString(36).slice(2, 8)}`;

      const messageType = stickerData
        ? 'sticker'
        : gifUrl
          ? 'gif'
          : imageUrl
            ? 'image'
            : audioUrl
              ? 'audio'
              : 'text';

      let encryptedPayload = { encryptedText: null, iv: null };
      if (text.trim() && messageType === 'text' && !type) {
        try {
          const sharedKey = isGroup
            ? await getGroupKey(chatId)
            : await getSharedKeyForUser(targetUid);
          if (sharedKey) {
            const encrypted = await encryptMessage(text, sharedKey);
            encryptedPayload = { encryptedText: encrypted.ciphertext, iv: encrypted.iv };
          }
        } catch {
          toast.error('Failed to encrypt message.');
          return false;
        }
      }

      const payload = {
        tempId: clientMessageId,
        clientMessageId,
        text: encryptedPayload.encryptedText ? null : text,
        encryptedText: encryptedPayload.encryptedText,
        iv: encryptedPayload.iv,
        imageUrl,
        audioUrl,
        stickerUrl: stickerData?.url || gifUrl || null,
        animationType: stickerData?.type || (gifUrl ? 'gif' : 'static'),
        messageType,
        ...(type ? { type } : {}),
        ...(roomId ? { roomId } : {}),
        ...(roomCode ? { roomCode } : {}),
        senderName: user?.name,
        senderEmail: user?.email?.toLowerCase() || '',
        isViewOnce,
      };

      if (isGroup) {
        socket.emit('send_group_message', { groupId: chatId, ...payload });
      } else {
        socket.emit('send_message', {
          targetUid,
          to: chat?.email?.toLowerCase() || '',
          targetName: chat?.name,
          ...payload,
        });
      }

      setMessages((prev) => [
        ...prev,
        {
          id: clientMessageId,
          clientMessageId,
          text,
          imageUrl,
          audioUrl,
          stickerUrl: payload.stickerUrl,
          animationType: payload.animationType,
          messageType,
          ...(type ? { type } : {}),
          ...(roomId ? { roomId } : {}),
          ...(roomCode ? { roomCode } : {}),
          senderId: currentUid,
          senderName: user?.name,
          timestamp,
          isViewOnce,
          isOpened: false,
          isEncrypted: Boolean(encryptedPayload.encryptedText),
          time: formatMsgTime(timestamp),
        },
      ]);

      return true;
    },
    [socket, isGroup, chat, chatId, targetUid, currentUid, user, getGroupKey, getSharedKeyForUser],
  );

  const uploadAndSendMedia = useCallback(
    async (fileOrBlob, { isAudio = false, isViewOnce = false } = {}) => {
      setIsUploading(true);
      try {
        const res = await uploadApi.uploadMedia(fileOrBlob, {
          fileName: isAudio ? `voice_note_${Date.now()}.webm` : undefined,
        });
        await sendMessage({
          imageUrl: isAudio ? null : res.url,
          audioUrl: isAudio ? res.url : null,
          isViewOnce,
        });
        return true;
      } catch (err) {
        toast.error(err.message || 'Failed to upload media');
        return false;
      } finally {
        setIsUploading(false);
      }
    },
    [sendMessage],
  );

  const deleteMsg = useCallback(
    async (messageId, type) => {
      if (!activeChatId) return false;
      try {
        if (isGroup) {
          await groupApi.deleteMessage(chat.id, messageId, type);
        } else {
          await chatApi.deleteMessage(activeChatId, messageId, type);
        }
        setMessages((prev) => prev.filter((m) => m.id !== messageId));
        return true;
      } catch (err) {
        toast.error(err.message || 'Failed to delete message');
        return false;
      }
    },
    [activeChatId, isGroup, chat?.id],
  );

  const clearHistory = useCallback(async () => {
    if (!activeChatId) return false;
    try {
      if (isGroup) {
        await groupApi.clearMessages(chat.id);
      } else {
        await chatApi.clearChat(activeChatId);
      }
      setMessages([]);
      return true;
    } catch (err) {
      toast.error(err.message || 'Failed to clear chat');
      return false;
    }
  }, [activeChatId, isGroup, chat?.id]);

  const markMessageOpened = useCallback(
    (messageId) => {
      if (!socket || !activeChatId) return;
      socket.emit('mark_opened', { chatId: activeChatId, messageId, isGroup });
      setMessages((prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, isOpened: true, imageUrl: null } : m)),
      );
    },
    [socket, activeChatId, isGroup],
  );

  return {
    messages,
    loading,
    loadingOlder,
    hasOlder: Boolean(nextCursor),
    isUploading,
    activeChatId,
    sendMessage,
    uploadAndSendMedia,
    deleteMsg,
    clearHistory,
    loadOlderMessages,
    markMessageOpened,
  };
};
