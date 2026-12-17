const {
  generateUniqueAutoChatId,
  normalizeChatId,
  normalizeEmail,
  normalizePhone,
} = require('../domain/chatId');
const {
  NotFoundError,
  UnauthorizedError,
  ForbiddenError,
  ConflictError,
  ValidationError,
  ServiceUnavailableError,
} = require('../domain/errors');

const createAuthService = ({ userRepository, chatIdService, getAuth, httpClient, firebaseApiKey }) => {
  const pickUniqueAutoChatId = async (name, email) => {
    if (chatIdService?.generateInitialChatId) {
      return chatIdService.generateInitialChatId(name, email);
    }
    const checkTaken = (candidate) =>
      userRepository.isChatIdReservedOrHistorical
        ? userRepository.isChatIdReservedOrHistorical(normalizeChatId(candidate))
        : userRepository.chatIdExists(candidate);
    return generateUniqueAutoChatId(checkTaken, name, email);
  };

  return {
    syncUser: async (
      authUser,
      {
        publicKey,
        encryptedPrivateKey,
        fullName,
        name: bodyName,
        mobileNumber,
        profilePicture,
        avatar,
        avatarFileId,
      } = {},
    ) => {
      const { uid, email, name, picture } = authUser;
      const existing = await userRepository.findByUid(uid);

      if (!existing) {
        const resolvedName = (fullName || bodyName || name || 'User').trim();
        const normEmail = normalizeEmail(email || '');
        const verifiedPhone = authUser.phone_number ? normalizePhone(authUser.phone_number) : '';
        const normPhone = verifiedPhone || normalizePhone(mobileNumber || '');
        if (normPhone && userRepository.phoneExists && (await userRepository.phoneExists(normPhone))) {
          throw new ConflictError('An account with this mobile number already exists');
        }
        const resolvedAvatar = profilePicture || avatar || picture || '';
        const chatId = await pickUniqueAutoChatId(resolvedName, normEmail);
        const normalizedChatId = normalizeChatId(chatId);
        const nowIso = new Date().toISOString();

        const newUser = {
          uid,
          firebaseUID: uid,
          fullName: resolvedName,
          name: resolvedName,
          email: normEmail,
          normalizedEmail: normEmail,
          mobileNumber: normPhone,
          normalizedPhone: normPhone,
          phoneVerified: Boolean(verifiedPhone),
          profilePicture: resolvedAvatar,
          avatar: resolvedAvatar,
          ...(avatarFileId ? { avatarFileId } : {}),
          chatId,
          normalizedChatId,
          accountVisibility: 'public',
          emailDiscoverable: false,
          phoneDiscoverable: false,
          chatIdChanged: false,
          chatIdChangedAt: null,
          publicKey: publicKey || null,
          encryptedPrivateKey: encryptedPrivateKey || null,
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        const searchIndex = chatIdService?.buildSearchIndex
          ? chatIdService.buildSearchIndex(newUser)
          : null;

        if (userRepository.createWithChatId) {
          await userRepository.createWithChatId({
            uid,
            userData: newUser,
            normalizedChatId,
            searchIndex,
          });
        } else {
          await userRepository.create(uid, newUser);
        }
        return { user: newUser, created: true };
      }

      const updates = {};
      if (!existing.uid) updates.uid = uid;
      if (!existing.fullName && (fullName || bodyName || existing.name || name)) {
        updates.fullName = (fullName || bodyName || existing.name || name).trim();
      }
      if (!existing.mobileNumber && authUser.phone_number) {
        const normPhone = normalizePhone(authUser.phone_number);
        updates.mobileNumber = normPhone;
        updates.normalizedPhone = normPhone;
      }
      if ((profilePicture || avatar) && !existing.avatar) {
        const pic = profilePicture || avatar;
        updates.avatar = pic;
        updates.profilePicture = pic;
      }
      if (avatarFileId && !existing.avatarFileId) {
        updates.avatarFileId = avatarFileId;
      }
      if (!existing.normalizedEmail && (existing.email || email)) {
        updates.normalizedEmail = normalizeEmail(existing.email || email);
      }
      if (!existing.chatId) {
        const chatId = await pickUniqueAutoChatId(existing.fullName || existing.name, existing.email);
        updates.chatId = chatId;
        updates.normalizedChatId = normalizeChatId(chatId);
        if (userRepository.reserveChatIdIfMissing) {
          await userRepository.reserveChatIdIfMissing({
            uid,
            chatId,
            normalizedChatId: updates.normalizedChatId,
          });
        }
      } else if (!existing.normalizedChatId) {
        updates.normalizedChatId = normalizeChatId(existing.chatId);
      }
      if (!existing.accountVisibility) updates.accountVisibility = 'public';
      if (typeof existing.emailDiscoverable !== 'boolean') updates.emailDiscoverable = false;
      if (typeof existing.phoneDiscoverable !== 'boolean') updates.phoneDiscoverable = false;
      if (typeof existing.chatIdChanged !== 'boolean') updates.chatIdChanged = false;
      if (publicKey && !existing.publicKey) updates.publicKey = publicKey;
      if (encryptedPrivateKey && !existing.encryptedPrivateKey) {
        updates.encryptedPrivateKey = encryptedPrivateKey;
      }

      if (Object.keys(updates).length > 0) {
        updates.updatedAt = new Date().toISOString();
        await userRepository.update(uid, updates);
        Object.assign(existing, updates);
      }
      if (userRepository.upsertSearchIndex && chatIdService?.buildSearchIndex) {
        await userRepository.upsertSearchIndex(uid, chatIdService.buildSearchIndex(existing));
      }

      return { user: existing, created: false };
    },

    getMe: async (uid) => {
      const user = await userRepository.findByUid(uid);
      if (!user) throw new NotFoundError('User not found');
      return {
        ...user,
        uid: user.uid || uid,
        firebaseUID: user.firebaseUID || uid,
        fullName: user.fullName || user.name || 'User',
        accountVisibility: user.accountVisibility === 'private' ? 'private' : 'public',
        emailDiscoverable: Boolean(user.emailDiscoverable),
        phoneDiscoverable: Boolean(user.phoneDiscoverable),
        chatIdChanged: Boolean(user.chatIdChanged),
        chatIdChangedAt: user.chatIdChangedAt || null,
      };
    },

    changePassword: async ({ uid, email }, { oldPassword, newPassword, confirmPassword }) => {
      if (newPassword !== confirmPassword) {
        throw new ValidationError('New passwords do not match');
      }
      if (!firebaseApiKey) {
        throw new ServiceUnavailableError('Password verification is not configured');
      }

      const authClient = getAuth();
      if (!authClient) {
        throw new ServiceUnavailableError('Authentication service is not configured');
      }

      try {
        const verifyUrl = `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${firebaseApiKey}`;
        await httpClient.post(verifyUrl, {
          email,
          password: oldPassword,
          returnSecureToken: true,
        });
      } catch {
        throw new UnauthorizedError('Incorrect old password');
      }

      await authClient.updateUser(uid, { password: newPassword });
      if (typeof authClient.revokeRefreshTokens === 'function') {
        await authClient.revokeRefreshTokens(uid);
      }
      return { message: 'Password updated successfully' };
    },

    resolveIdentifier: async (identifier) => {
      const idStr = identifier.trim();
      if (idStr.includes('@') && idStr.includes('.')) {
        const afterAt = idStr.split('@')[1] || '';
        if (afterAt.includes('.')) {
          return { email: idStr.toLowerCase() };
        }
      }

      throw new ForbiddenError('Use /auth/login-with-chatid to sign in with a Chat ID');
    },

    loginWithChatId: async ({ identifier, password }) => {
      const idStr = identifier.trim().toLowerCase();
      if (!firebaseApiKey) {
        throw new ServiceUnavailableError('Password authentication is not configured');
      }
      const authClient = getAuth();
      if (!authClient || typeof authClient.createCustomToken !== 'function') {
        throw new ServiceUnavailableError('Authentication service is not configured');
      }

      const user = await userRepository.findByChatId(idStr);
      if (!user || !user.email) {
        throw new UnauthorizedError('Invalid Chat ID or password');
      }

      try {
        const verifyUrl = `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${firebaseApiKey}`;
        await httpClient.post(verifyUrl, {
          email: user.email,
          password,
          returnSecureToken: true,
        });
      } catch {
        throw new UnauthorizedError('Invalid Chat ID or password');
      }

      const targetUid = user.uid || user.firebaseUID;
      const customToken = await authClient.createCustomToken(targetUid);
      return { customToken };
    },
  };
};

module.exports = { createAuthService };
