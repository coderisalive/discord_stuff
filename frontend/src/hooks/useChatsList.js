import { useState, useEffect, useCallback } from 'react';
import { collection, query, onSnapshot } from 'firebase/firestore';
import { firestore } from '../config/firebaseConfig';

/**
 * Subscribes to user's contacts and groups via Firestore snapshots and Socket.IO events.
 */
export const useChatsList = ({ user, socket, getContacts, getGroups }) => {
  const [allChats, setAllChats] = useState([]);
  const uid = user?.uid || user?.firebaseUID;

  const loadFromApi = useCallback(async () => {
    if (!uid) return;
    try {
      const [contacts, groups] = await Promise.all([getContacts(), getGroups()]);
      const allMap = new Map();

      (contacts || []).forEach((c) => {
        const id = c.uid || c.id;
        allMap.set(id, {
          ...c,
          id,
          avatar: c.avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${c.email || c.id}`,
        });
      });

      (groups || []).forEach((g) => {
        const id = g.id;
        allMap.set(id, {
          ...g,
          id,
          isGroup: true,
          avatar: g.avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${g.name || g.id}`,
        });
      });

      const sorted = Array.from(allMap.values()).sort(
        (a, b) => (b.lastMessageTime || 0) - (a.lastMessageTime || 0),
      );
      setAllChats(sorted);
    } catch {
      // Keep prior state on transient error
    }
  }, [uid, getContacts, getGroups]);

  useEffect(() => {
    if (!uid) return undefined;

    const unsubscribeContacts = firestore
      ? onSnapshot(
          query(collection(firestore, 'users', uid, 'contacts')),
          () => {
            loadFromApi();
          },
          () => {
            // Fall back silently to REST + Socket.IO updates if client Firestore rules block snapshot
          },
        )
      : () => {};

    const handleProfileUpdate = (data) => {
      if (!data?.uid) return;
      setAllChats((prev) =>
        prev.map((chat) =>
          chat.uid === data.uid || chat.id === data.uid
            ? { ...chat, name: data.name || chat.name, avatar: data.avatar || chat.avatar }
            : chat,
        ),
      );
    };

    if (socket) {
      socket.on('contacts_updated', loadFromApi);
      socket.on('groups_updated', loadFromApi);
      socket.on('profile_updated', handleProfileUpdate);
    }

    const initialFetch = setTimeout(() => {
      void loadFromApi();
    }, 0);

    return () => {
      clearTimeout(initialFetch);
      unsubscribeContacts();
      if (socket) {
        socket.off('contacts_updated', loadFromApi);
        socket.off('groups_updated', loadFromApi);
        socket.off('profile_updated', handleProfileUpdate);
      }
    };
  }, [uid, socket, loadFromApi]);

  return { allChats, setAllChats, refreshChats: loadFromApi };
};
