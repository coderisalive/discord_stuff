import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  updateProfile as updateFirebaseProfile,
} from 'firebase/auth';
import { auth } from '../config/firebaseConfig';
import { authApi, userApi, chatApi, groupApi, uploadApi } from '../services/api';
import { createKeyManager } from '../services/cryptoService';
import { SocketProvider, useSocket } from './SocketContext';

const AuthContext = createContext(null);

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  const socketState = useSocket();
  return { ...ctx, ...(socketState || {}) };
};

export const getChatId = (uid1, uid2) => (uid1 < uid2 ? `${uid1}_${uid2}` : `${uid2}_${uid1}`);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(Boolean(auth));
  const [recoveryStatus, setRecoveryStatus] = useState('loading');
  const keyManagerRef = useRef(createKeyManager());

  useEffect(() => {
    if (!auth) {
      return undefined;
    }
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser) {
        try {
          const synced = await authApi.syncUser({});
          setUser({
            ...firebaseUser,
            ...synced,
            uid: firebaseUser.uid,
            firebaseUID: synced.firebaseUID || firebaseUser.uid,
          });

          const hasPk = await keyManagerRef.current.hasIdentityKey(firebaseUser.uid);
          if (!hasPk && synced.encryptedPrivateKey) {
            setRecoveryStatus('needs_recovery');
          } else {
            setRecoveryStatus('ready');
          }
        } catch {
          setUser(firebaseUser);
          setRecoveryStatus('ready');
        }
      } else {
        keyManagerRef.current.clearCaches();
        setUser(null);
        setRecoveryStatus('loading');
      }
      setLoading(false);
    });

    return unsubscribe;
  }, []);

  const currentUid = user?.firebaseUID || user?.uid || null;

  const requireAuthClient = () => {
    if (!auth) {
      throw new Error(
        'Firebase client is not configured. Create frontend/.env from frontend/.env.example with your VITE_FIREBASE_* credentials.',
      );
    }
    return auth;
  };

  const signupWithE2EE = useCallback(async (email, password, name, recoveryPassphrase) => {
    const authClient = requireAuthClient();
    const userCredential = await createUserWithEmailAndPassword(authClient, email, password);
    await updateFirebaseProfile(userCredential.user, { displayName: name });

    const { publicKey, encryptedPrivateKey } = await keyManagerRef.current.initializeIdentity(
      userCredential.user.uid,
      recoveryPassphrase,
    );

    const synced = await authApi.syncUser({ publicKey, encryptedPrivateKey });
    setUser({
      ...userCredential.user,
      ...synced,
      uid: userCredential.user.uid,
      firebaseUID: synced.firebaseUID || userCredential.user.uid,
    });
    setRecoveryStatus('ready');
    return userCredential.user;
  }, []);

  const login = useCallback(async (identifier, password) => {
    const authClient = requireAuthClient();
    let email = identifier;
    try {
      const resolved = await authApi.resolveIdentifier(identifier);
      if (resolved?.email) email = resolved.email;
    } catch {
      // Fallback to treating identifier as email directly
    }
    return signInWithEmailAndPassword(authClient, email, password);
  }, []);

  const recoverAccount = useCallback(
    async (passphrase) => {
      if (!user?.encryptedPrivateKey || !currentUid) {
        return { success: false, message: 'No backup found on server' };
      }
      try {
        await keyManagerRef.current.recoverIdentity(user.encryptedPrivateKey, passphrase, currentUid);
        setRecoveryStatus('ready');
        return { success: true };
      } catch {
        return { success: false, message: 'Invalid recovery passphrase' };
      }
    },
    [user, currentUid],
  );

  const logout = useCallback(async () => {
    keyManagerRef.current.clearCaches();
    if (auth) {
      await signOut(auth);
    }
  }, []);

  const updateProfile = useCallback(async (newName, newAvatar = null, newAvatarFileId = null) => {
    try {
      const updates = {};
      if (newName) updates.name = newName;
      if (newAvatar) updates.avatar = newAvatar;
      if (newAvatarFileId) updates.avatarFileId = newAvatarFileId;

      const updated = await userApi.updateProfile(updates);
      setUser((prev) => ({
        ...prev,
        name: updated.name || prev.name,
        avatar: updated.avatar || prev.avatar,
        avatarFileId: updated.avatarFileId || prev.avatarFileId,
      }));
      return updated;
    } catch {
      return null;
    }
  }, []);

  const uploadProfilePicture = useCallback(async (file) => {
    try {
      return await uploadApi.uploadMedia(file, { skipTrack: true });
    } catch {
      return null;
    }
  }, []);

  const createGroup = useCallback(
    async (name, members) => {
      try {
        const uniqueMembers = [...new Set([...members, currentUid].filter(Boolean))];
        const { groupKey, keyMap } = await keyManagerRef.current.createWrappedGroupKeys(
          uniqueMembers,
          currentUid,
        );
        const { group } = await groupApi.createGroup({ name, members: uniqueMembers, keyMap });
        if (group) {
          keyManagerRef.current.cacheGroupKey(group.id, currentUid, groupKey);
        }
        return group;
      } catch {
        return null;
      }
    },
    [currentUid],
  );

  const addGroupMember = useCallback(
    async (groupId, newMemberUid) => {
      try {
        const wrappedKey = await keyManagerRef.current.wrapGroupKeyForMember(
          groupId,
          newMemberUid,
          currentUid,
        );
        return await groupApi.addMember(groupId, { newMemberUid, wrappedKey });
      } catch {
        return null;
      }
    },
    [currentUid],
  );

  const changePassword = useCallback(async (oldPassword, newPassword, confirmPassword) => {
    try {
      const data = await authApi.changePassword({ oldPassword, newPassword, confirmPassword });
      return { success: true, message: data.message };
    } catch (err) {
      return { success: false, message: err.message || 'Failed to update password' };
    }
  }, []);

  const searchUsers = useCallback((q) => userApi.searchByChatId(q).catch(() => []), []);
  const getContacts = useCallback(() => userApi.getContacts().catch(() => []), []);
  const addContact = useCallback(
    (contact) => userApi.addContact(contact).then(() => true).catch(() => false),
    [],
  );
  const removeContact = useCallback(
    (uid) => userApi.removeContact(uid).then(() => true).catch(() => false),
    [],
  );
  const getGroups = useCallback(() => groupApi.getGroups().catch(() => []), []);
  const getGroupMessages = useCallback(
    (groupId, opts) => groupApi.getMessages(groupId, opts).then((r) => r.data).catch(() => []),
    [],
  );
  const getGroupMembers = useCallback((groupId) => groupApi.getMembers(groupId).catch(() => []), []);
  const clearChatMessages = useCallback(
    (chatId) => chatApi.clearChat(chatId).then(() => true).catch(() => false),
    [],
  );
  const clearGroupMessages = useCallback(
    (groupId) => groupApi.clearMessages(groupId).then(() => true).catch(() => false),
    [],
  );
  const deleteMessage = useCallback(
    (chatId, messageId, type, isGroup) =>
      (isGroup
        ? groupApi.deleteMessage(chatId, messageId, type)
        : chatApi.deleteMessage(chatId, messageId, type)
      )
        .then(() => true)
        .catch(() => false),
    [],
  );
  const getMessages = useCallback(
    (chatId, opts) => chatApi.getMessages(chatId, opts).then((r) => r.data).catch(() => []),
    [],
  );
  const resetUnread = useCallback(
    (contactId) => chatApi.resetUnread(contactId).then(() => true).catch(() => false),
    [],
  );
  const getSharedKeyForUser = useCallback(
    (recipientUid) => keyManagerRef.current.getSharedKeyForUser(recipientUid, currentUid),
    [currentUid],
  );
  const getGroupKey = useCallback(
    (groupId) => keyManagerRef.current.getGroupKey(groupId, currentUid),
    [currentUid],
  );

  const value = useMemo(
    () => ({
      user,
      loading,
      recoveryStatus,
      signupWithE2EE,
      login,
      logout,
      recoverAccount,
      updateProfile,
      uploadProfilePicture,
      searchUsers,
      getContacts,
      addContact,
      removeContact,
      createGroup,
      getGroups,
      getGroupMessages,
      getGroupMembers,
      addGroupMember,
      clearChatMessages,
      clearGroupMessages,
      deleteMessage,
      getMessages,
      resetUnread,
      changePassword,
      getChatId,
      getSharedKeyForUser,
      getGroupKey,
    }),
    [
      user,
      loading,
      recoveryStatus,
      signupWithE2EE,
      login,
      logout,
      recoverAccount,
      updateProfile,
      uploadProfilePicture,
      searchUsers,
      getContacts,
      addContact,
      removeContact,
      createGroup,
      getGroups,
      getGroupMessages,
      getGroupMembers,
      addGroupMember,
      clearChatMessages,
      clearGroupMessages,
      deleteMessage,
      getMessages,
      resetUnread,
      changePassword,
      getSharedKeyForUser,
      getGroupKey,
    ],
  );

  return (
    <AuthContext.Provider value={value}>
      <SocketProvider user={user}>{!loading && children}</SocketProvider>
    </AuthContext.Provider>
  );
};
