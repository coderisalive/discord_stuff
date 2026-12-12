const { generateUniqueChatId } = require('../domain/chatId');
const {
  NotFoundError,
  UnauthorizedError,
  ValidationError,
  ServiceUnavailableError,
} = require('../domain/errors');

const createAuthService = ({ userRepository, getAuth, httpClient, firebaseApiKey }) => {
  return {
    syncUser: async (authUser, { publicKey, encryptedPrivateKey } = {}) => {
      const { uid, email, name, picture } = authUser;
      const existing = await userRepository.findByUid(uid);

      if (!existing) {
        const chatId = await generateUniqueChatId(
          (candidate) => userRepository.chatIdExists(candidate),
          name,
          email,
        );

        const newUser = {
          name: name || 'User',
          email: email ? email.toLowerCase() : '',
          avatar: picture || '',
          chatId,
          firebaseUID: uid,
          publicKey: publicKey || null,
          encryptedPrivateKey: encryptedPrivateKey || null,
          createdAt: new Date().toISOString(),
        };

        await userRepository.create(uid, newUser);
        return { user: newUser, created: true };
      }

      const updates = {};
      if (!existing.chatId) {
        updates.chatId = await generateUniqueChatId(
          (candidate) => userRepository.chatIdExists(candidate),
          existing.name,
          existing.email,
        );
      }
      if (publicKey && !existing.publicKey) {
        updates.publicKey = publicKey;
      }
      if (encryptedPrivateKey && !existing.encryptedPrivateKey) {
        updates.encryptedPrivateKey = encryptedPrivateKey;
      }

      if (Object.keys(updates).length > 0) {
        await userRepository.update(uid, updates);
        Object.assign(existing, updates);
      }

      return { user: existing, created: false };
    },

    getMe: async (uid) => {
      const user = await userRepository.findByUid(uid);
      if (!user) throw new NotFoundError('User not found');
      return user;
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
      return { message: 'Password updated successfully' };
    },

    resolveIdentifier: async (identifier) => {
      const idStr = identifier.trim();
      if (idStr.includes('@') && idStr.includes('.')) {
        // Distinguish email vs chatId: emails have a TLD after '@'
        const afterAt = idStr.split('@')[1] || '';
        if (afterAt.includes('.')) {
          return { email: idStr.toLowerCase() };
        }
      }

      const user = await userRepository.findByChatId(idStr.toLowerCase());
      if (!user || !user.email) {
        throw new NotFoundError('No user found with this Chat ID');
      }
      return { email: user.email };
    },
  };
};

module.exports = { createAuthService };
