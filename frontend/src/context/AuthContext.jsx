import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithCustomToken,
  createUserWithEmailAndPassword,
  signOut,
  updateProfile as updateFirebaseProfile,
} from 'firebase/auth';
import { auth } from '../config/firebaseConfig';
import {
  authApi,
  userApi,
  chatApi,
  groupApi,
  uploadApi,
  chatIdApi,
  privacyApi,
  conversationApi,
  messageRequestApi,
} from '../services/api';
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

  const signupWithE2EE = useCallback(
    async (
      emailOrPayload,
      passwordArg,
      nameArg,
      recoveryPassphraseArg,
    ) => {
      const payload =
        typeof emailOrPayload === 'object' && emailOrPayload !== null
          ? emailOrPayload
          : {
              email: emailOrPayload,
              password: passwordArg,
              fullName: nameArg,
              recoveryPassphrase: recoveryPassphraseArg,
            };

      const {
        email,
        password,
        fullName,
        mobileNumber = '',
        recoveryPassphrase,
        profilePictureFile = null,
      } = payload;

      const authClient = requireAuthClient();
      const userCredential = await createUserWithEmailAndPassword(authClient, email, password);
      await updateFirebaseProfile(userCredential.user, { displayName: fullName });

      let profilePicture = null;
      let avatarFileId = null;
      if (profilePictureFile) {
        try {
          const uploaded = await uploadApi.uploadMedia(profilePictureFile, { skipTrack: true });
          profilePicture = uploaded?.url || null;
          avatarFileId = uploaded?.fileId || null;
        } catch {
          // Optional avatar upload failure must not block account creation
        }
      }

      const { publicKey, encryptedPrivateKey } = await keyManagerRef.current.initializeIdentity(
        userCredential.user.uid,
        recoveryPassphrase,
      );

      const synced = await authApi.syncUser({
        publicKey,
        encryptedPrivateKey,
        fullName,
        mobileNumber: mobileNumber || undefined,
        ...(profilePicture ? { profilePicture } : {}),
        ...(avatarFileId ? { avatarFileId } : {}),
      });
      setUser({
        ...userCredential.user,
        ...synced,
        uid: userCredential.user.uid,
        firebaseUID: synced.firebaseUID || userCredential.user.uid,
      });
      setRecoveryStatus('ready');
      return userCredential.user;
    },
    [],
  );

  const login = useCallback(async (identifier, password) => {
    const authClient = requireAuthClient();
    const trimmed = String(identifier || '').trim();
    if (trimmed.includes('@')) {
      return signInWithEmailAndPassword(authClient, trimmed.toLowerCase(), password);
    }
    const result = await authApi.loginWithChatId({ identifier: trimmed, password });
    return signInWithCustomToken(authClient, result.customToken);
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
    async (groupId, targetInput) => {
      try {
        const isObj = typeof targetInput === 'object' && targetInput !== null;
        const newMemberUid = isObj ? targetInput.uid : targetInput;
        const chatId = isObj ? targetInput.chatId : undefined;
        let wrappedKey = null;
        if (newMemberUid) {
          wrappedKey = await keyManagerRef.current.wrapGroupKeyForMember(
            groupId,
            newMemberUid,
            currentUid,
          );
        }
        return await groupApi.addMember(groupId, {
          ...(newMemberUid ? { newMemberUid } : {}),
          ...(chatId ? { chatId } : {}),
          wrappedKey,
        });
      } catch {
        return null;
      }
    },
    [currentUid],
  );

  const requestSignupOtps = useCallback((payload) => authApi.requestSignupOtps(payload), []);
  const verifySignupEmailOtp = useCallback(
    (payload) => authApi.verifySignupEmailOtp(payload),
    [],
  );
  const verifySignupMobileOtp = useCallback(
    (payload) => authApi.verifySignupMobileOtp(payload),
    [],
  );
  const resendSignupOtp = useCallback((payload) => authApi.resendSignupOtp(payload), []);

  const completeVerifiedSignup = useCallback(
    async ({ sessionId, password, recoveryPassphrase }) => {
      const authClient = requireAuthClient();
      const completed = await authApi.completeVerifiedSignup({ sessionId, password });
      if (!completed?.customToken || !completed?.uid) {
        throw new Error('Could not establish authenticated session');
      }

      const credential = await signInWithCustomToken(authClient, completed.customToken);
      const { publicKey, encryptedPrivateKey } = await keyManagerRef.current.initializeIdentity(
        credential.user.uid,
        recoveryPassphrase,
      );

      const synced = await authApi.syncUser({ publicKey, encryptedPrivateKey });
      setUser({
        ...credential.user,
        ...synced,
        uid: credential.user.uid,
        firebaseUID: synced.firebaseUID || credential.user.uid,
      });
      setRecoveryStatus('ready');
      return credential.user;
    },
    [],
  );

  const changePassword = useCallback(async (oldPassword, newPassword, confirmPassword) => {
    try {
      const data = await authApi.changePassword({ oldPassword, newPassword, confirmPassword });
      return { success: true, message: data.message };
    } catch (err) {
      return { success: false, message: err.message || 'Failed to update password' };
    }
  }, []);

  const searchUsers = useCallback(
    (qOrParams, options) =>
      userApi.searchByChatId(qOrParams, options).catch((err) => {
        if (err?.status === 429 || err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') {
          throw err;
        }
        return [];
      }),
    [],
  );
  const refreshUserProfile = useCallback(async () => {
    try {
      const fresh = await authApi.getMe();
      setUser((prev) => (prev ? { ...prev, ...fresh } : fresh));
      return fresh;
    } catch {
      return null;
    }
  }, []);
  const checkChatIdAvailability = useCallback((chatId) => chatIdApi.checkAvailability(chatId), []);
  const changeChatId = useCallback(async (newChatId) => {
    const res = await chatIdApi.changeChatId(newChatId);
    setUser((prev) => (prev ? { ...prev, ...res } : prev));
    return res;
  }, []);
  const getPrivacySettings = useCallback(() => privacyApi.getPrivacy(), []);
  const updatePrivacySettings = useCallback(async (updates) => {
    const res = await privacyApi.updatePrivacy(updates);
    setUser((prev) => (prev ? { ...prev, ...res } : prev));
    return res;
  }, []);
  const listBlockedUsers = useCallback(() => privacyApi.listBlocked(), []);
  const blockUser = useCallback((payload) => privacyApi.blockUser(payload), []);
  const unblockUser = useCallback((targetUid) => privacyApi.unblockUser(targetUid), []);
  const startDirectConversation = useCallback((payload) => conversationApi.startDirect(payload), []);
  const listMessageRequests = useCallback((params) => messageRequestApi.listRequests(params), []);
  const sendMessageRequest = useCallback((payload) => messageRequestApi.sendRequest(payload), []);
  const respondMessageRequest = useCallback(
    (requestId, action) => messageRequestApi.respond(requestId, action),
    [],
  );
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
      requestSignupOtps,
      verifySignupEmailOtp,
      verifySignupMobileOtp,
      resendSignupOtp,
      completeVerifiedSignup,
      login,
      logout,
      recoverAccount,
      updateProfile,
      uploadProfilePicture,
      refreshUserProfile,
      checkChatIdAvailability,
      changeChatId,
      getPrivacySettings,
      updatePrivacySettings,
      listBlockedUsers,
      blockUser,
      unblockUser,
      startDirectConversation,
      listMessageRequests,
      sendMessageRequest,
      respondMessageRequest,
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
      requestSignupOtps,
      verifySignupEmailOtp,
      verifySignupMobileOtp,
      resendSignupOtp,
      completeVerifiedSignup,
      login,
      logout,
      recoverAccount,
      updateProfile,
      uploadProfilePicture,
      refreshUserProfile,
      checkChatIdAvailability,
      changeChatId,
      getPrivacySettings,
      updatePrivacySettings,
      listBlockedUsers,
      blockUser,
      unblockUser,
      startDirectConversation,
      listMessageRequests,
      sendMessageRequest,
      respondMessageRequest,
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
